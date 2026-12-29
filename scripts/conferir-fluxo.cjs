#!/usr/bin/env node
// @categoria: sensor
/**
 * Conferir fluxo — validação de fechamento entre design, plano e código.
 *
 * Por que existe: o fluxo não tem checagem de fechamento entre artefatos
 * vizinhos. Decisão do design pode não virar tarefa, opção refutada não tem
 * onde morar, e código sem tarefa correspondente atravessa o revisar como se
 * fosse estilo. As três costuras fecham aqui com checagem que trava, não com
 * instrução que pede.
 *
 * Desenho: D1 (esta é a trava — não prosa), D2 (identificador D<n>), D3
 * (opção em "Avaliado e descartado"), D4 (creep reprova), D6 (arquivo → glob),
 * D7 (script único com subcomandos).
 *
 * Desenho de 2026-08-21 (gate de sessão co-locada e catraca de mutação): D7
 * (o alvo da mutação é DECLARADO pela tarefa, nunca inferido) e D9 (toda
 * tarefa declara, e `n/a` com motivo é resposta aceita) — cobrados no
 * subcomando `cobertura`.
 *
 * Uso:
 *   node scripts/conferir-fluxo.cjs design --slug <s>
 *   node scripts/conferir-fluxo.cjs cobertura --slug <s>
 *   node scripts/conferir-fluxo.cjs camadas --slug <s>
 *   node scripts/conferir-fluxo.cjs creep --slug <s> --base <ref> --head <ref>
 *
 * Exit: 0 passou, 2 recusa deliberada, 1 erro de uso, 69 nao-verificavel —
 * AMBIENTE, nao conteudo (D5, 2026-09-12): `creep` chama `git diff` e, se o
 * `git` nao estiver no PATH (`spawnSync`/`execFileSync` devolve ENOENT), a
 * ausencia de diff nao e' "sem creep" nem "creep encontrado" — e' "nao dei
 * para conferir". Primeira linha do stderr: "nao-verificavel: <motivo>".
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { caminhoExecutavel } = require(path.join(__dirname, '..', 'hooks', 'lib', 'resolver-executavel.cjs'));
const { contarOcorrencias } = require(path.join(__dirname, '..', 'hooks', 'lib', 'contar-ocorrencias.cjs'));
const { caminhoDoc, conducaoDoEstado } = require(path.join(__dirname, '..', 'hooks', 'lib', 'pastas-docs.cjs'));
const { lerTetoDeclarado, tetoPadrao } = require(path.join(__dirname, '..', 'hooks', 'lib', 'teto-despachos.cjs'));
const { calcularCamadas, ErroCamadas, parseDependencias, globMatches, acoplamentos } = require(path.join(__dirname, 'lib', 'camadas.cjs'));

// A raiz é a do PROJETO em que se trabalha, mesma cadeia do estado.cjs
const RAIZ = process.env.RFM_ESTADO_ROOT
  || process.env.CLAUDE_PROJECT_DIR
  || process.cwd();

// ================================================================ Utilitários

function arg(nome, obrigatorio = true) {
  const i = process.argv.indexOf(`--${nome}`);
  if (i === -1 || i + 1 >= process.argv.length) {
    if (obrigatorio) {
      console.error(`erro: falta --${nome}`);
      process.exit(1);
    }
    return null;
  }
  return process.argv[i + 1];
}

function recusaPlanoAusente(arquivo) {
  console.error(`RECUSADO: plano não existe: ${arquivo}`);
  console.error('  Plano com outro nome: passe --plano <caminho> (ou grave plano.doc no estado do slug).');
}

/**
 * Caminho do plano ou do design gravado no estado do slug (#571): `plano.doc`
 * (ou `plano.arquivo`, o nome antigo), como o `estado.cjs` já resolve no
 * `marcar`. Sem isso, rodado avulso como as skills mandam, o subcomando caía em
 * `<slug>.md` e recusava o plano com sufixo de marco (`<slug>-m1.md`). Confinado
 * à raiz do projeto, por realpath; fora dela, ou sem estado, devolve null e quem
 * chama cai no caminho padrão.
 */
function docDoEstado(slug, tipo) {
  if (!slug) return null;
  let estado;
  try {
    estado = JSON.parse(fs.readFileSync(path.join(RAIZ, 'docs', 'rainforest', 'estado', `${slug}.json`), 'utf8'));
  } catch {
    return null;
  }
  const bloco = estado && estado[tipo];
  const declarado = bloco && (bloco.doc || bloco.arquivo);
  if (typeof declarado !== 'string' || !declarado) return null;
  const abs = path.resolve(path.isAbsolute(declarado) ? declarado : path.join(RAIZ, declarado));
  try {
    const real = fs.realpathSync(abs);
    const raizReal = fs.realpathSync(RAIZ);
    const dentro = path.relative(raizReal, real);
    if (!dentro || dentro.startsWith('..') || path.isAbsolute(dentro)) return null;
    // A cerca usa o realpath, mas quem chama compara contra a RAIZ lexical
    // (`rel()` do creep): devolver o realpath com a raiz numa junction faria o
    // plano e o design do proprio fluxo cairem fora dela, como creep.
    return abs;
  } catch {
    return null;
  }
}

function lerMarkdown(arquivo) {
  if (!fs.existsSync(arquivo)) {
    return null;
  }
  let conteudo = fs.readFileSync(arquivo, 'utf8');
  // Remove BOM se houver (UTF-8 BOM é U+FEFF, três bytes: EF BB BF)
  if (conteudo.charCodeAt(0) === 0xFEFF) {
    conteudo = conteudo.slice(1);
  }
  // Normaliza CRLF para LF
  conteudo = conteudo.replace(/\r\n/g, '\n');
  return conteudo;
}

// ================================================================ design

/**
 * Valida a estrutura do design document.
 * Exige seções: Objetivo, Decisões fechadas, Avaliado e descartado, Fora de escopo, Em aberto.
 * Decisões são linhas `- **D<n> — <texto>**` com n sequencial, sem buraco, sem repetido.
 */
function cmdDesign() {
  const slug = arg('slug');
  const conduzido = conduzidoOuRecusa(slug);
  const arquivo = arg('design', false) || docDoEstado(slug, 'design') || path.join(RAIZ, caminhoDoc('design', slug, { raiz: RAIZ }));

  const conteudo = lerMarkdown(arquivo);
  if (!conteudo) {
    console.error(`RECUSADO: arquivo não existe: ${arquivo}`);
    process.exit(2);
  }

  if (conduzido) {
    cmdDesignConduzido(slug, conteudo);
    return;
  }

  // Verifica seções obrigatórias (como linhas exatas, não como substring)
  const secoes_obrigatorias = [
    '## Objetivo',
    '## Decisões fechadas',
    '## Avaliado e descartado',
    '## Fora de escopo',
    '## Em aberto',
    '## Varredura',
  ];

  const linhas_conteudo = conteudo.split('\n');
  const secoes_encontradas = new Set(linhas_conteudo);

  for (const secao of secoes_obrigatorias) {
    if (!secoes_encontradas.has(secao)) {
      console.error(`RECUSADO: seção obrigatória ausente: ${secao}`);
      process.exit(2);
    }
  }

  // A secao tem de citar literalmente o .txt do proprio slug (D4). So o
  // arquivo existir nao basta: secao escrita a mao, sem rodar varrer.cjs,
  // passava com um .txt qualquer ao lado.
  const iVarredura = linhas_conteudo.indexOf('## Varredura');
  const fimVarredura = linhas_conteudo.findIndex((l, i) => i > iVarredura && l.startsWith('## '));
  const corpoVarredura = linhas_conteudo.slice(iVarredura + 1, fimVarredura === -1 ? undefined : fimVarredura).join('\n');
  const citacaoVarredura = `docs/rainforest/varredura/${slug}.txt`;
  if (!corpoVarredura.includes(citacaoVarredura)) {
    console.error(`RECUSADO: seção ## Varredura não cita ${citacaoVarredura} (gere com node scripts/varrer.cjs --slug ${slug} <termos>)`);
    process.exit(2);
  }

  // Verifica se o arquivo de varredura existe e não está vazio
  const arquivoVarredura = path.join(RAIZ, 'docs', 'rainforest', 'varredura', `${slug}.txt`);
  if (!fs.existsSync(arquivoVarredura) || fs.statSync(arquivoVarredura).size === 0) {
    console.error(`RECUSADO: seção ## Varredura cita arquivo inexistente ou vazio: ${arquivoVarredura}`);
    process.exit(2);
  }

  // Extrai decisões de "Decisões fechadas"
  // Padrão: - **D<n> — <texto>** (travessão U+2014)
  const linhas = conteudo.split('\n');
  let em_decisoes = false;
  const decisoes = [];
  const decisoes_vistas = new Set();

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];

    // Marca inicio de "Decisões fechadas"
    if (linha === '## Decisões fechadas') {
      em_decisoes = true;
      continue;
    }

    // Marca fim de "Decisões fechadas" (outra seção começa)
    if (linha.startsWith('## ') && em_decisoes) {
      em_decisoes = false;
      continue;
    }

    // Se estamos em "Decisões fechadas", procura padrão D<n>
    if (em_decisoes && linha.startsWith('- **D')) {
      // Padrão: - **D<n> — <texto>**
      const match = linha.match(/^- \*\*D(\d+) — /);
      if (match) {
        const n = parseInt(match[1], 10);
        decisoes.push(n);
        decisoes_vistas.add(n);
      }
    }
  }

  // Valida seqüência: deve começar em 1, sem buraco, sem repetido
  if (decisoes.length === 0) {
    console.error('RECUSADO: nenhuma decisão encontrada no formato D<n>');
    process.exit(2);
  }

  // Ordena para checar
  const ordenadas = [...new Set(decisoes)].sort((a, b) => a - b);

  // Verifica se começa em 1
  if (ordenadas[0] !== 1) {
    console.error(`RECUSADO: decisões devem começar em D1, encontrado D${ordenadas[0]}`);
    process.exit(2);
  }

  // Verifica seqüência sem buraco
  for (let i = 0; i < ordenadas.length; i++) {
    if (ordenadas[i] !== i + 1) {
      console.error(`RECUSADO: buraco na seqüência de decisões: esperado D${i + 1}, pulou para D${ordenadas[i]}`);
      process.exit(2);
    }
  }

  // Verifica se há repetido
  if (decisoes.length !== ordenadas.length) {
    const duplicados = decisoes.filter((v, i) => decisoes.indexOf(v) !== i);
    console.error(`RECUSADO: decisão(ões) repetida(s): D${[...new Set(duplicados)].join(', D')}`);
    process.exit(2);
  }

  console.log(`ok: ${decisoes.length} decisão(ões) válida(s)`);
}

// ================================================================ cobertura

/**
 * Valida cobertura entre design e plano.
 * Decisão sem tarefa → recusa.
 * Tarefa com atende: vazio/ausente → recusa.
 * Tarefa citando D<n> inexistente → recusa.
 * Tarefa sem bloco `mutacao:` → recusa, nomeando a tarefa.
 */
function cmdCobertura() {
  const slug = arg('slug');
  const conduzido = conduzidoOuRecusa(slug);

  // Lê design
  const arquivo_design = arg('design', false) || docDoEstado(slug, 'design') || path.join(RAIZ, caminhoDoc('design', slug, { raiz: RAIZ }));
  const conteudo_design = lerMarkdown(arquivo_design);
  if (!conteudo_design) {
    console.error(`RECUSADO: design não existe: ${arquivo_design}`);
    process.exit(2);
  }

  // Lê plano
  const arquivo_plano = arg('plano', false) || docDoEstado(slug, 'plano') || path.join(RAIZ, caminhoDoc('planos', slug, { raiz: RAIZ }));
  const conteudo_plano = lerMarkdown(arquivo_plano);
  if (!conteudo_plano) {
    recusaPlanoAusente(arquivo_plano);
    process.exit(2);
  }

  // Extrai decisões do design
  const decisoes_design = extrairDecisoes(conteudo_design, { conduzido });

  // Extrai tarefas e seus atende do plano
  const tarefas = extrairTarefas(conteudo_plano);

  // Extrai D<n> mencionados em tarefas
  const decisoes_citadas = new Set();
  const erros = [];
  const tarefasDag = []; // entrada do calcularCamadas: numero, dependeDe, arquivos

  // D14: o mesmo leitor do hook gate-teto-despachos; cabeçalho ilegível recusa aqui, não só no despacho.
  // D5 do lote B: sem a linha, o padrão é o do hook, max(40, 1,5 x tarefas). Aviso (não erro) quando o declarado é menor que as tarefas.
  const tetoDeclarado = lerTetoDeclarado(conteudo_plano, tetoPadrao(tarefas.length));
  if (tetoDeclarado.erro) erros.push(`plano ${arquivo_plano}: ${tetoDeclarado.erro}`);
  else if (tetoDeclarado.teto < tarefas.length) {
    console.log(`aviso: teto-despachos: ${tetoDeclarado.teto} declarado e menor que as ${tarefas.length} tarefas do plano`);
  }

  for (const tarefa of tarefas) {
    const { numero, nome, atende, tipo, paralela, dependeDe, arquivos, mutacao } = tarefa;

    // D2 (2026-10-13): a camada sai do depende de:. paralela: só avisa quando contradiz.
    let deps = [];
    try {
      deps = parseDependencias(dependeDe);
    } catch (e) {
      erros.push(`tarefa ${numero}. ${nome} ${e.message}`);
    }
    tarefasDag.push({ numero, dependeDe: deps, arquivos, paralelaDeclarada: tarefa.paralelaDeclarada === true });
    if (paralela === 'sim' && deps.length > 0) {
      console.error(`aviso: tarefa ${numero}. ${nome} marca paralela: sim e depende de: ${dependeDe}; a camada sai do depende de:, e o paralela: é ignorado`);
    }

    // Verifica se atende está vazio/ausente
    if (!atende || atende.trim() === '') {
      erros.push(`tarefa ${numero}. ${nome} tem atende: vazio`);
      continue;
    }

    // Extrai D<n> de atende (format: "D1, D2, D3")
    const matches = atende.match(/D(\d+)/g);
    if (matches) {
      for (const match of matches) {
        const d = parseInt(match.substring(1), 10);
        decisoes_citadas.add(d);

        // Verifica se D existe
        if (!decisoes_design.has(d)) {
          erros.push(`tarefa ${numero}. ${nome} cita D${d} que não existe no design`);
        }
      }
    }

    // A catraca de mutação. Em 2026-08-21 um agente cumpriu TODOS os critérios
    // falsificáveis do briefing, colou saída de validação por mutação e entregou
    // 49/49 verde — com a trava que ele acabara de escrever recusando o caminho
    // feliz sempre. Não foi caso isolado: 10 de 18 entregas do acervo têm o mesmo
    // formato de defeito (`obs-2026-08-17-dez-baterias-que-nao-sabiam-falhar`),
    // e uma bateria só vista PASSANDO não foi verificada.
    //
    // O que faltava não era rigor de quem executa, era o alvo: sem o plano dizer
    // qual linha inverter e qual bateria tem de ficar vermelha, a integração não
    // tem o que re-rodar, e o veredito volta a ser a prosa de quem implementou —
    // exatamente o arranjo que o cabeçalho do `conferir-entrega.cjs` já condena.
    // Inferir o alvo sozinho seria outro projeto; declarar é uma linha do plano.
    const falha_mutacao = conferirBlocoMutacao(mutacao);
    if (falha_mutacao) {
      erros.push(`tarefa ${numero}. ${nome} ${falha_mutacao}`);
    }

    // D14: tipo fora da lista permitida
    const tipos_permitidos = ['implementar', 'configurar', 'pesquisar', 'pesquisa', 'teste', 'docs'];
    if (tipo && !tipos_permitidos.includes(tipo)) {
      erros.push(`tarefa ${numero}. ${nome} [tipo: ${tipo}] não está na lista permitida`);
    }

    // D14: arquivos com path absoluto ou saindo do repositório
    for (const arquivo of arquivos) {
      // `C:/x` não é absoluto para o posix: confere também a forma Windows, senão passa em Linux.
      if (path.isAbsolute(arquivo) || path.win32.isAbsolute(arquivo)) {
        erros.push(`tarefa ${numero}. ${nome} arquivos: ${arquivo} é caminho absoluto`);
      }
      if (arquivo.split(/[\\/]/).includes('..')) {
        erros.push(`tarefa ${numero}. ${nome} arquivos: ${arquivo} sai do repositório`);
      }
    }

    // D14: Campos desconhecidos na tarefa
    const { corpo, corpo_cerca } = extrairCorpoTarefa(conteudo_plano, numero);
    const campos_desconhecidos = extrairCamposDesconhecidos(corpo, corpo_cerca);
    for (const campo of campos_desconhecidos) {
      erros.push(`tarefa ${numero}. ${nome} campo desconhecido: ${campo}`);
    }

    // Campo `afrouxa:` vazio: o preço do escape é escrever por quê (design regua-testes, D4).
    if (motivoAfrouxa(conteudo_plano, numero) === '') {
      erros.push(`tarefa ${numero}. ${nome} afrouxa: sem motivo — diga por que o teste sai ou é pulado`);
    }

    // D15: Conta ocorrências de de: no arquivo da mutacao
    if (mutacao && mutacao.campos.de && !mutacao.campos.de.toLowerCase().includes('n/a')) {
      const arquivo_mutacao = mutacao.campos.arquivo ? mutacao.campos.arquivo.replace(/^`|`$/g, '') : null;
      const de = mutacao.campos.de.replace(/^`|`$/g, '');
      const raiz = mutacao.campos.raiz ? mutacao.campos.raiz.replace(/^`|`$/g, '') : '';

      if (arquivo_mutacao) {
        const caminho_arquivo = path.resolve(RAIZ, raiz || '', arquivo_mutacao);
        try {
          if (fs.existsSync(caminho_arquivo)) {
            const conteudo_arquivo = fs.readFileSync(caminho_arquivo, 'utf-8');
            const ocorrencias = contarOcorrencias(conteudo_arquivo, de);
            if (ocorrencias > 1) {
              erros.push(`tarefa ${numero}. ${nome} de: aparece ${ocorrencias} vezes em ${arquivo_mutacao}`);
            } else if (ocorrencias === 0) {
              console.log(`de: ainda nao casa em ${arquivo_mutacao} — codigo a nascer?`);
            }
          }
        } catch (_) {
          // Arquivo não existe - não é erro (D15 diz "arquivo ausente não é recusa")
        }
      }
    }
  }

  // D2/D3 (2026-10-13): a recusa é por camada. Ciclo, dependência inexistente e
  // arquivo em comum entre tarefas da mesma camada saem do calcularCamadas.
  try {
    const { camadas, recusas, avisos } = calcularCamadas(tarefasDag);
    for (const c of recusas) {
      erros.push(`tarefa ${c.a} e tarefa ${c.b} estão na mesma camada ${c.camada} e compartilham arquivos: ${c.arquivo}`);
    }
    for (const c of avisos) {
      console.error(`aviso: tarefa ${c.a} e tarefa ${c.b} estão na mesma camada ${c.camada} e compartilham arquivos: ${c.arquivo} (alguma declara paralela:, não recusa)`);
    }
    // D6 (2026-10-24): require entre tarefas da mesma camada avisa; nunca recusa nem muda o exit.
    const arquivosDeTarefas = new Map(tarefasDag.map((t) => [t.numero, t.arquivos]));
    for (const a of acoplamentos(camadas, arquivosDeTarefas, RAIZ)) {
      console.error(`aviso: tarefa ${a.b} (${a.arquivo}) faz require de ${a.alvo}, da tarefa ${a.a}, na mesma camada ${a.camada} — declare depende de: ${a.a} se a tarefa ${a.a} muda o que ${a.alvo} exporta`);
    }
  } catch (e) {
    if (!(e instanceof ErroCamadas)) throw e;
    erros.push(e.message);
  }

  // Verifica decisões sem tarefa (D que nenhuma tarefa atende)
  for (const d of decisoes_design) {
    if (!decisoes_citadas.has(d)) {
      erros.push(`decisão D${d} não tem tarefa correspondente no plano`);
    }
  }

  if (erros.length > 0) {
    console.error('RECUSADO:');
    for (const erro of erros) {
      console.error(`  ${erro}`);
    }
    process.exit(2);
  }

  console.log(`ok: cobertura válida — ${decisoes_design.size} decisão(ões), ${tarefas.length} tarefa(s)`);
}

/**
 * Marca quais linhas caem dentro de cerca de código — triplo backtick ou triplo
 * til, sempre na coluna 0. A cerca de abertura e a de fechamento contam como
 * dentro: nenhuma das duas é conteúdo do documento.
 *
 * Mora aqui, e não dentro de cada parser, porque a divergência entre parsers foi
 * o defeito: o bloco `mutacao:` já ignorava cerca, e `### 3.` dentro de cerca
 * continuava virando tarefa fantasma. Um documento tem uma leitura só.
 */
function mascaraDeCerca(linhas) {
  const dentro = new Array(linhas.length).fill(false);
  let tipo = null; // 'backtick' | 'til' | null

  for (let i = 0; i < linhas.length; i++) {
    const abre = /^`{3,}/.test(linhas[i]) ? 'backtick'
      : /^~{3,}/.test(linhas[i]) ? 'til'
        : null;

    if (tipo) {
      dentro[i] = true;
      // Cerca só fecha com o MESMO caractere que a abriu: um bloco ```
      // pode conter ~~~ como texto, e vice-versa.
      if (abre === tipo) tipo = null;
      continue;
    }
    if (abre) {
      tipo = abre;
      dentro[i] = true;
    }
  }

  return dentro;
}

/**
 * Decisões do design, nas duas formas (D9): lista `- **D<n> — <texto>**` e linha de tabela
 * `| D<n> | Ponto | Decisão | Quem |`. A tabela só vale no modo conduzido, e só dentro de
 * `## Decisões` (ou `## Decisões fechadas`); fora dessa seção, e dentro de cerca de código,
 * não conta. Devolve as ocorrências na ordem do documento, com repetição, para quem confere
 * buraco e número repetido. extrairDecisoes lê sempre por aqui; cmdDesign, só no modo
 * conduzido (no outro ele tem o laço próprio).
 */
function lerDecisoes(conteudo, { conduzido = false } = {}) {
  const linhas = conteudo.split('\n');
  const cerca = mascaraDeCerca(linhas);
  const cabecalhos = conduzido ? ['## Decisões', '## Decisões fechadas'] : ['## Decisões fechadas'];
  const decisoes = [];
  let em_decisoes = false;

  for (let i = 0; i < linhas.length; i++) {
    if (cerca[i]) continue;
    const linha = linhas[i];
    if (cabecalhos.includes(linha)) {
      em_decisoes = true;
      continue;
    }
    if (linha.startsWith('## ') && em_decisoes) {
      em_decisoes = false;
      continue;
    }
    if (!em_decisoes) continue;
    const lista = linha.match(/^- \*\*D(\d+) — (.*)$/);
    if (lista) {
      decisoes.push({ n: parseInt(lista[1], 10), decisao: lista[2].replace(/\*\*\s*$/, '').trim(), linha: i + 1 });
      continue;
    }
    if (!conduzido) continue;
    const tabela = linha.match(/^\|(.*)\|\s*$/);
    if (!tabela) continue;
    const celulas = tabela[1].split('|').map((c) => c.trim());
    const id = celulas[0].match(/^D(\d+)$/);
    if (id) decisoes.push({ n: parseInt(id[1], 10), decisao: celulas[2] || '', linha: i + 1 });
  }
  return decisoes;
}

function extrairDecisoes(conteudo, { conduzido = false } = {}) {
  return new Set(lerDecisoes(conteudo, { conduzido }).map((d) => d.n));
}

/**
 * Pergunta ao ESTADO se o fluxo é conduzido (regra comum do plano: script pergunta ao estado,
 * nunca ao mapa). Estado com `conducao` inválida sai com exit 2 e a mensagem de quem recusou.
 */
function conduzidoOuRecusa(slug) {
  try {
    return conducaoDoEstado(RAIZ, slug) !== null;
  } catch (e) {
    if (!e.recusa) throw e;
    console.error(`RECUSADO: ${e.message}`);
    process.exit(2);
  }
}

/**
 * Design do time (D9, repo conduzido): `## Objetivo`, `## Decisões` (ou `## Decisões fechadas`),
 * `## 4.1` a `## 4.6` (prefixo seguido de espaço ou fim de linha) e `## Fora do escopo`, nessa
 * ordem de checagem. Decisões em tabela ou em lista, sem buraco, sem repetida, sem célula vazia.
 * Varredura só no arquivo local, que precisa existir e não estar vazio: a citação dela no
 * design não é cobrada, porque o arquivo não está no git do time.
 */
function cmdDesignConduzido(slug, conteudo) {
  const linhas = conteudo.split('\n');
  const cerca = mascaraDeCerca(linhas);
  const fora = linhas.filter((_, i) => !cerca[i]);
  const recusaSecao = (titulo) => {
    console.error(`RECUSADO: seção obrigatória ausente: ${titulo}`);
    process.exit(2);
  };
  const temSecao = (titulo) => fora.includes(titulo);
  const temPrefixo = (prefixo) => fora.some((l) => l === prefixo || l.startsWith(`${prefixo} `));

  if (!temSecao('## Objetivo')) recusaSecao('## Objetivo');
  if (!temSecao('## Decisões') && !temSecao('## Decisões fechadas')) recusaSecao('## Decisões');
  for (let n = 1; n <= 6; n++) {
    if (!temPrefixo(`## 4.${n}`)) recusaSecao(`## 4.${n}`);
  }
  if (!temSecao('## Fora do escopo')) recusaSecao('## Fora do escopo');

  const arquivoVarredura = path.join(RAIZ, 'docs', 'rainforest', 'varredura', `${slug}.txt`);
  if (!fs.existsSync(arquivoVarredura) || fs.statSync(arquivoVarredura).size === 0) {
    console.error(`RECUSADO: varredura local ausente ou vazia: ${arquivoVarredura}`);
    process.exit(2);
  }

  const decisoes = lerDecisoes(conteudo, { conduzido: true });
  if (decisoes.length === 0) {
    console.error('RECUSADO: nenhuma decisão encontrada (lista D<n> ou tabela em ## Decisões)');
    process.exit(2);
  }
  const vazia = decisoes.find((d) => d.decisao === '');
  if (vazia) {
    console.error(`RECUSADO: decisão D${vazia.n} sem texto na decisão (linha ${vazia.linha})`);
    process.exit(2);
  }
  const numeros = decisoes.map((d) => d.n);
  const ordenadas = [...new Set(numeros)].sort((a, b) => a - b);
  if (ordenadas[0] !== 1) {
    console.error(`RECUSADO: decisões devem começar em D1, encontrado D${ordenadas[0]}`);
    process.exit(2);
  }
  for (let i = 0; i < ordenadas.length; i++) {
    if (ordenadas[i] !== i + 1) {
      console.error(`RECUSADO: buraco na seqüência de decisões: esperado D${i + 1}, pulou para D${ordenadas[i]}`);
      process.exit(2);
    }
  }
  const repetidas = [...new Set(numeros.filter((v, i) => numeros.indexOf(v) !== i))];
  if (repetidas.length > 0) {
    console.error(`RECUSADO: decisão(ões) repetida(s): D${repetidas.join(', D')}`);
    process.exit(2);
  }

  console.log(`ok: ${ordenadas.length} decisão(ões) válida(s)`);
}

function extrairTarefas(conteudo) {
  const tarefas = [];
  const linhas = conteudo.split('\n');
  const cerca = mascaraDeCerca(linhas);

  for (let i = 0; i < linhas.length; i++) {
    if (cerca[i]) continue;
    const linha = linhas[i];

    // Tarefa começa com ### <n>. <nome> [tipo: <tipo>]
    const match = linha.match(/^### (\d+)\. (.+?)(?:\s+\[tipo:\s*([^\]]*)\])?\s*$/);
    if (match) {
      const numero = parseInt(match[1], 10);
      const nome = match[2].trim();
      const tipo = (match[3] || '').trim().toLowerCase();

      // Corpo da tarefa: até a próxima tarefa ou seção — cabeçalho dentro de
      // cerca não fecha a tarefa, pelo mesmo motivo que não abre uma.
      const corpo = [];
      const corpo_cerca = [];
      for (let j = i + 1; j < linhas.length; j++) {
        if (!cerca[j] && (linhas[j].startsWith('###') || linhas[j].startsWith('##'))) {
          break;
        }
        corpo.push(linhas[j]);
        corpo_cerca.push(cerca[j]);
      }

      // Procura campo atende: no corpo (o primeiro vale)
      let atende = '';
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('atende:')) {
          atende = corpo[k].substring('atende:'.length).trim();
          break;
        }
      }

      // Procura campo prova: linha que começa com `prova:` e tem um par de crases
      let prova = null;
      let provaMalformada = false;
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('prova:')) {
          const m = corpo[k].match(/^prova:\s*`([^`]+)`\s*$/);
          if (m) {
            prova = m[1];
          } else {
            provaMalformada = true;
          }
          break;
        }
      }

      // Procura campo prova-na-base: texto após `prova-na-base:`
      let provaNaBase = null;
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('prova-na-base:')) {
          provaNaBase = corpo[k].substring('prova-na-base:'.length).trim();
          break;
        }
      }

      // Procura campo arquivos: e extrai os caminhos
      let arquivos = [];
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('arquivos:')) {
          const match = corpo[k].match(/arquivos:\s*(.+)/);
          if (match) {
            const items = match[1];
            const matches = items.match(/`([^`]+)`/g);
            if (matches) {
              for (const m of matches) {
                arquivos.push(m.replace(/`/g, ''));
              }
            }
          }
          break;
        }
      }

      // Procura campo depende de:
      let dependeDe = 'nenhuma';
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('depende de:')) {
          dependeDe = corpo[k].substring('depende de:'.length).trim();
          break;
        }
      }

      // Procura campo paralela:
      // paralelaDeclarada: `paralela: nao` explícito, a forma legada de serializar (D2 emendado: conflito com ela vira aviso; `paralela: sim` com conflito continua recusa).
      let paralela = 'nao';
      let paralelaDeclarada = false;
      for (let k = 0; k < corpo.length; k++) {
        if (!corpo_cerca[k] && corpo[k].startsWith('paralela:')) {
          paralela = corpo[k].substring('paralela:'.length).trim().toLowerCase();
          paralelaDeclarada = paralela === 'nao';
          break;
        }
      }

      tarefas.push({ numero, nome, atende, tipo, prova, provaMalformada, provaNaBase, arquivos, dependeDe, paralela, paralelaDeclarada, mutacao: extrairMutacao(corpo, corpo_cerca), busca: extrairBusca(corpo, corpo_cerca) });
    }
  }

  return tarefas;
}

/**
 * Lê o campo `busca:` de uma tarefa (D7): o cabeçalho `busca:` e as linhas
 * `- <canal> | ...` logo abaixo, e o `desfecho:` na coluna 0. Não valida nada
 * aqui; quem valida é `conferir-busca.cjs`. Devolve `presente: false` quando a
 * tarefa não declara o cabeçalho.
 */
function extrairBusca(corpo, cerca) {
  let desfecho = null;
  for (let k = 0; k < corpo.length; k++) {
    if (!cerca[k] && corpo[k].startsWith('desfecho:')) {
      desfecho = corpo[k].substring('desfecho:'.length).trim();
      break;
    }
  }
  const inicio = corpo.findIndex((linha, k) => !cerca[k] && /^busca:/.test(linha));
  if (inicio === -1) return { presente: false, linhas: [], desfecho, continuacoes: [] };
  // #709 / D2 emendada: com `desfecho:` depois do `busca:`, o bloco vai até ele. Ali dentro,
  // linha em branco não encerra o bloco, todo `- ` é item e toda outra linha não vazia é
  // continuação. Sem `desfecho:` depois, o bloco para no primeiro não-item, como antes.
  const fim = corpo.findIndex((linha, k) => k > inicio && !cerca[k] && linha.startsWith('desfecho:'));
  const comFim = fim !== -1;
  const linhas = [];
  const continuacoes = [];
  for (let k = inicio + 1; k < (comFim ? fim : corpo.length); k++) {
    if (comFim && corpo[k].trim() === '') continue;
    // #709: linha indentada, não vazia e sem hífen é continuação de item. Antes o laço
    // parava nela e o `arquivo:linha` que caía ali nunca era conferido.
    if (!cerca[k] && /^[ \t]+\S/.test(corpo[k]) && !/^\s*-\s/.test(corpo[k])) { continuacoes.push(k); continue; }
    if (!cerca[k] && /^\s*-\s/.test(corpo[k])) { linhas.push(corpo[k].replace(/^\s*-\s+/, '')); continue; }
    if (!comFim) break;
    if (corpo[k].trim() !== '') continuacoes.push(k);
  }
  return { presente: true, linhas, desfecho, continuacoes: continuacoes.map((i) => corpo[i].trim()) };
}

/**
 * Lê o bloco `mutacao:` de uma tarefa. Devolve `null` quando a tarefa não o
 * declara — que é o caso que o `cobertura` recusa.
 *
 * Forma:
 *   mutacao:
 *     arquivo: `<caminho>`
 *     de: <padrão a inverter>
 *     para: <substituto>
 *     bateria: `<comando>`
 *
 * O casamento é por INÍCIO de linha, nunca por substring: `pronto quando:` cita
 * `mutacao:` entre crases em plano que fale da própria trava, e reconhecer isso
 * como declaração daria por cumprida uma tarefa que só menciona a palavra.
 * Ignora linhas que aparecem dentro de cerca de código (triplos backticks ou tils).
 */
function extrairMutacao(corpo, cerca) {
  // A máscara vem de quem leu o documento inteiro. Recalcular aqui sobre o corpo
  // recortado daria resposta diferente quando a cerca abre antes da tarefa.
  const dentro_cerca = cerca || mascaraDeCerca(corpo);

  // Procura `mutacao:` fora de cerca de código
  const i = corpo.findIndex((l, idx) => l.startsWith('mutacao:') && !dentro_cerca[idx]);
  if (i === -1) {
    return null;
  }

  const bloco = {
    inline: corpo[i].substring('mutacao:'.length).trim(),
    campos: {},
  };

  // Subcampos são as linhas INDENTADAS logo abaixo; a primeira linha em branco
  // ou de campo de topo (`pronto quando:`) fecha o bloco.
  for (let j = i + 1; j < corpo.length; j++) {
    const sub = corpo[j];
    if (!/^\s+\S/.test(sub)) {
      break;
    }
    const campo = sub.match(/^\s+([\wÀ-ÿ-]+):\s*(.*)$/);
    if (!campo) {
      break;
    }
    bloco.campos[campo[1].toLowerCase()] = campo[2].trim();
  }

  // `motivo:` sem indentação, logo abaixo de `mutacao: n/a`, também conta. É a
  // forma que sai naturalmente da mão de quem escreve o plano, e recusá-la seria
  // falso positivo — e trava que recusa declaração legítima é trava desligada
  // pelo hábito do `--forcar`, que é o que D9 do design manda evitar.
  if (bloco.campos.motivo === undefined) {
    const solto = corpo.find((l, idx) => l.startsWith('motivo:') && !dentro_cerca[idx]);
    if (solto) {
      bloco.campos.motivo = solto.substring('motivo:'.length).trim();
    }
  }

  return bloco;
}

/**
 * Confere um bloco `mutacao:` já extraído. Devolve `null` quando está conforme,
 * ou a frase que completa "tarefa <n>. <nome> ..." na lista de erros.
 */
function conferirBlocoMutacao(bloco) {
  if (!bloco) {
    return 'não declara `mutacao:` (arquivo, de, para, bateria — ou `n/a` com `motivo:`)';
  }

  const campos = bloco.campos;
  const vazio = v => v === undefined || v.trim() === '';
  const na = v => v !== undefined && v.trim().toLowerCase() === 'n/a';

  // `n/a` nas duas formas que o plano usa: no valor de `mutacao:` ou marcando
  // `de:`/`para:`. Tarefa de doc não tem comportamento a inverter (D9), e o
  // preço do escape é o motivo escrito.
  if (na(bloco.inline) || (na(campos.de) && na(campos.para))) {
    if (vazio(campos.motivo)) {
      return 'declara `mutacao: n/a` sem `motivo:`';
    }
    return null;
  }

  for (const campo of ['arquivo', 'de', 'para', 'bateria']) {
    if (vazio(campos[campo])) {
      return `declara \`mutacao:\` sem \`${campo}:\``;
    }
  }

  // `raiz:` opcional (#379): pasta, relativa ao repositório, onde a bateria roda.
  // Apontar para pasta que não existe faria a tarefa inteira sair `pulada`.
  if (!vazio(campos.raiz)) {
    const pasta = campos.raiz.replace(/^`|`$/g, '').trim();
    let ehPasta = false;
    try { ehPasta = fs.statSync(path.resolve(RAIZ, pasta)).isDirectory(); } catch (_) { ehPasta = false; }
    if (!ehPasta) {
      return `declara \`mutacao:\` com \`raiz:\` que não é uma pasta existente: ${pasta}`;
    }
  }

  // `no-lugar:` opcional (#527, #569): o único valor é `sim`, que manda a catraca
  // medir na árvore real, sem cópia. Outro valor seria ignorado em silêncio.
  const noLugarInvalido = !vazio(campos['no-lugar']) && campos['no-lugar'].replace(/^`|`$/g, '').trim() !== 'sim';
  if (noLugarInvalido) {
    return `declara \`mutacao:\` com \`no-lugar:\` que não é \`sim\`: ${campos['no-lugar']}`;
  }

  return null;
}

/**
 * Extrai o corpo de uma tarefa específica do plano por seu número.
 */
function extrairCorpoTarefa(conteudo_plano, numero_tarefa) {
  const linhas = conteudo_plano.split('\n');
  const cerca = mascaraDeCerca(linhas);

  for (let i = 0; i < linhas.length; i++) {
    if (!cerca[i] && linhas[i].match(new RegExp(`^### ${numero_tarefa}\\.`))) {
      const corpo = [];
      const corpo_cerca = [];
      for (let j = i + 1; j < linhas.length; j++) {
        if (!cerca[j] && (linhas[j].startsWith('###') || linhas[j].startsWith('##'))) {
          break;
        }
        corpo.push(linhas[j]);
        corpo_cerca.push(cerca[j]);
      }
      return { corpo, corpo_cerca };
    }
  }
  return { corpo: [], corpo_cerca: [] };
}

/**
 * Confere campos desconhecidos no corpo de uma tarefa (D14).
 * Retorna uma lista de nomes de campos desconhecidos encontrados.
 */
function extrairCamposDesconhecidos(corpo, cerca) {
  const conhecidos_top = new Set([
    'atende', 'arquivos', 'depende de', 'paralela', 'prova',
    'prova-na-base', 'mutacao', 'motivo', 'pronto quando', 'busca', 'desfecho', 'afrouxa'
  ]);
  const conhecidos_subcampos = new Set([
    'arquivo', 'de', 'para', 'bateria', 'fixture', 'raiz', 'timeout', 'motivo', 'no-lugar'
  ]);

  const desconhecidos = [];
  let em_mutacao = false;

  for (let k = 0; k < corpo.length; k++) {
    if (cerca && cerca[k]) continue; // Pula linhas em cerca de código

    const linha = corpo[k];

    // `pronto quando:` e o ultimo campo do template; o que vem depois e prosa,
    // e prosa tem dois-pontos ("nasceu:", "emenda 2026-09-08:") sem ser campo.
    if (/^pronto quando:/.test(linha)) break;

    // Detecta bloco mutacao:
    if (linha.startsWith('mutacao:')) {
      em_mutacao = true;
      continue;
    }

    // Sai do bloco mutacao: quando encontra uma linha não-indentada que não é um subcampo
    if (em_mutacao && linha && !/^\s/.test(linha)) {
      em_mutacao = false;
    }

    // Campo = linha `chave:` na coluna 0 (ou subcampo indentado de `mutacao:`),
    // chave minuscula de ate tres palavras — frase de prosa nao vira campo.
    const match = linha.match(/^(\s*)([a-z][a-z0-9-]*(?: [a-z0-9-]+){0,2}):(.*)$/);
    if (!match) continue;

    const indentacao = match[1];
    const campo = match[2].toLowerCase();

    // Se está indentado, é subcampo de mutacao:
    if (indentacao) {
      if (em_mutacao && !conhecidos_subcampos.has(campo)) {
        desconhecidos.push(`${campo}:`);
      }
    } else {
      // Campo no topo
      if (!conhecidos_top.has(campo)) {
        desconhecidos.push(`${campo}:`);
      }
    }
  }

  return desconhecidos;
}

// ================================================================ creep

/**
 * Lista de isentos do creep. `design` e `plano` são caminhos relativos reais
 * (vieram por `--design`/`--plano`) ou null, e então caem nos nomes derivados do slug.
 */
function globsIsentos({ slug, design, plano, globsDoPlano }) {
  // Isentos: os artefatos que o PRÓPRIO fluxo escreve para ESTE trabalho.
  // Eles nunca aparecem no `arquivos:` de tarefa nenhuma — quem os escreve é o
  // brainstorm, o plano e o `estado.cjs` —, então sem isenção a checagem acusaria
  // o próprio rastro dela e nunca passaria.
  //
  // **Escopado por slug de propósito.** A primeira versão isentava
  // `docs/rainforest/design/**` inteiro, e com isso um diff que também tocasse o
  // design de OUTRA feature passava despercebido — creep de verdade, escondido
  // dentro da pasta isenta. É a mesma forma do glob largo que a decisão D6 proíbe
  // numa tarefa, só que embutida no checador, onde nenhum `revisar` a veria.
  // Achado 4 da revisão de 2026-08-13.
  // (A pasta do design e do plano vem de `caminhoDoc`, nao e fixa em
  // `docs/rainforest/design/`.)
  // Os dois primeiros saem do caminho REAL quando ele veio por `--design`/`--plano`.
  // Quase nenhum design deste repositório se chama `<slug>.md`
  // (`fluxo-9-design-portaria.md`, `fluxo-6-design-portoes.md`), e derivar do slug
  // fazia o design DO PRÓPRIO FLUXO aparecer como creep do fluxo — o arquivo que
  // autoriza o trabalho acusado de estar fora dele.
  // Condução do slug (D20): o campo `conducao` do estado. Slug com NUL ou estado sem o
  // campo não isenta nada. Estado com `conducao` inválida também não isenta, e não lança
  // daqui: esta função é chamada pela trava de código, que não captura. Sem a isenção, o
  // creep acusa os arquivos do time, e a recusa aparece ali com o nome deles.
  let conducao = null;
  try {
    conducao = conducaoDoEstado(RAIZ, slug);
  } catch (e) {
    if (!e.recusa) throw e;
  }
  const planoIsento = plano || caminhoDoc('planos', slug, { raiz: RAIZ });
  const globs_isentos = [
    design || caminhoDoc('design', slug, { raiz: RAIZ }),
    planoIsento,
    // O corpo do PR mora ao lado do plano (`<plano>.pr.md`) e é texto do
    // `fechar`, não código (#575): editá-lo depois do `verificar` não reabre nada.
    planoIsento.replace(/\.md$/, '.pr.md'),
    `docs/rainforest/estado/${slug}.json`,
    // Portão é datado no nome (`2026-09-08-aclopar-ponytail.md`) — os dois que
    // existem neste repo são, e o `recibo`/`portoes` cria assim. `${slug}.md`
    // seco não casava com nenhum, então o arquivo que REGISTRA a verificação do
    // fluxo era acusado de creep desse mesmo fluxo. É a irmã exata do defeito
    // que o comentário acima descreve para o design, e sobreviveu a ele.
    `docs/rainforest/portoes/*${slug}.md`,
    // Achado 2 do plano contrato-de-veredito: o arquivo de impasse que a
    // Tarefa 7 exige em 'liberar --estagio revisar' (D4, D7) se chama
    // `<slug>-impasse.md` — o glob acima exige o slug IMEDIATAMENTE antes de
    // `.md`, e `-impasse` depois do slug não casa nele. Sem esta entrada
    // literal, o arquivo que autoriza a 4ª rodada seria creep da própria
    // revisão que o autoriza.
    `docs/rainforest/portoes/${slug}-impasse.md`,
    'relatorios/',
    // A skill `regua` exige commitar a régua antes da 1ª rodada, e ela nunca
    // aparece em `arquivos:` de tarefa nenhuma — incondicional, igual a
    // `relatorios/` acima (Issue #279).
    'docs/rainforest/reguas/',
    // Brainstorm obriga a criar varredura; o `marcar --estagio design` a exige (Issue #368).
    'docs/rainforest/varredura/' + slug + '.txt',
  ];

  // Isenção condicional: quando uma tarefa declara `skills/<s>/SKILL.md` em
  // `arquivos:`, os `references/` dessa mesma skill ficam isentos também —
  // documentação auxiliar da skill que a tarefa já está autorizada a tocar.
  // Só entra quando o `SKILL.md` está declarado; skill nenhuma ganha glob
  // largo escondendo creep de verdade (Issue #279).
  for (const g of globsDoPlano) {
    const m = g.match(/^skills\/([^/]+)\/SKILL\.md$/);
    if (m) globs_isentos.push(`skills/${m[1]}/references/`);
  }
  // Time conduzido (D20): plano do time, gates e evidências do PRÓPRIO slug entram aqui, na
  // função que a trava de código depois do `revisar` também usa (`arquivosDeCodigoDesde`).
  if (conducao) globs_isentos.push(...globsDoTime(slug));
  return globs_isentos;
}

/**
 * Os três arquivos do time deste slug (D20): plano do time, gates e a pasta de evidências,
 * pelo `caminhoDoc`, que já sai da pasta do cliente. Só do próprio slug: o `.gates.json` de
 * outro slug na mesma pasta continua sendo creep. Chamado só com o slug conduzido.
 */
function globsDoTime(slug) {
  return ['plano-time', 'gates', 'evidencias'].map((tipo) => caminhoDoc(tipo, slug, { raiz: RAIZ }));
}

/**
 * Detecta arquivos no diff que não casam com glob de tarefa nenhuma.
 * Globs: *, **, ?
 * Isenção: só o rastro DESTE slug — design e plano nos caminhos que `caminhoDoc`
 * (hooks/lib/pastas-docs.cjs) resolve (ou `--design`/`--plano`), mais
 * `docs/rainforest/estado/<slug>.json`. Não há pasta isenta fixa.
 */
function cmdCreep() {
  const slug = arg('slug');
  const base = arg('base');
  const head = arg('head');

  // Lê plano
  const arquivo_plano = arg('plano', false) || docDoEstado(slug, 'plano') || path.join(RAIZ, caminhoDoc('planos', slug, { raiz: RAIZ }));
  const conteudo_plano = lerMarkdown(arquivo_plano);
  if (!conteudo_plano) {
    recusaPlanoAusente(arquivo_plano);
    process.exit(2);
  }

  // Extrai globs de todas as tarefas
  const tarefas = extrairTarefas(conteudo_plano);
  const globs = [];
  for (const tarefa of tarefas) {
    const gs = extrairArquivos(conteudo_plano, tarefa.numero);
    globs.push(...gs);
  }

  const rel = (abs, padrao) => (abs
    ? path.relative(RAIZ, abs).split(path.sep).join('/')
    : padrao);
  const globs_isentos = globsIsentos({
    slug,
    design: rel(arg('design', false) || docDoEstado(slug, 'design'), null),
    plano: rel(arquivo_plano, null),
    globsDoPlano: globs,
  });

  // Pega diff.
  //
  // `execFileSync` com LISTA de argumentos, e nunca `execSync` com string montada:
  // string invoca um shell de verdade, e `base`/`head` chegam aqui vindos do
  // `--json` de quem fecha o estágio `revisar`. Nome de branch aceita `;`, `` ` ``,
  // `$()`, `&` e `|` — o git só proíbe espaço e alguns símbolos no `refname` —,
  // então uma branch chamada `feature;calc` passada como `--head` fazia o shell
  // executar `calc` com os privilégios do processo do fluxo (Issue #89, achado da
  // primeira execução do `auditor-de-seguranca` contra este próprio repo).
  //
  // O mais amargo é que o caminho seguro já existia e era abandonado no último
  // passo: o valor viaja como array por `spawnSync` em `estado.cjs:552-563`, e só
  // aqui era remontado como string. `hooks/gate-worktree.cjs` já usava
  // `execFileSync` — era assimetria dentro da mesma base de código.
  let diff_arquivos = [];
  try {
    const output = execFileSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', 'diff', '--name-only', `${base}...${head}`], { cwd: RAIZ, encoding: 'utf8' });
    diff_arquivos = output.trim().split('\n').filter(f => f.length > 0);
  } catch (err) {
    if (err.code === 'ENOENT') {
      // Ambiente, nao conteudo (D5, 2026-09-12): sem `git` no PATH nao ha diff
      // nenhum para ler — nao e' "sem creep" (aprovacao por falta de dado).
      process.stderr.write('nao-verificavel: git nao encontrado no PATH\n');
      process.exit(69);
    }
    console.error(`erro ao rodar git diff: ${err.message}`);
    process.exit(1);
  }

  // Normaliza \ para / (Windows)
  diff_arquivos = diff_arquivos.map(f => f.replace(/\\/g, '/'));

  // Verifica cada arquivo do diff
  const creep = [];
  for (const arquivo of diff_arquivos) {
    // Verifica se está nos globs isentos
    let isento = false;
    for (const g of globs_isentos) {
      if (globMatches(arquivo, g)) {
        isento = true;
        break;
      }
    }
    if (isento) continue;

    // Verifica se casa com algum glob de tarefa
    let casou = false;
    for (const g of globs) {
      if (globMatches(arquivo, g)) {
        casou = true;
        break;
      }
    }

    if (!casou) {
      creep.push(arquivo);
    }
  }

  if (creep.length > 0) {
    console.error('RECUSADO: arquivo(s) no diff sem tarefa correspondente:');
    for (const arq of creep) {
      console.error(`  ${arq}`);
    }
    console.error('Emendar o plano: adicione uma tarefa com campos arquivos: que cubra este(s) arquivo(s)');
    process.exit(2);
  }

  console.log(`ok: sem creep — ${diff_arquivos.length} arquivo(s) coberto(s)`);
}

function extrairArquivos(conteudo_plano, numero_tarefa) {
  const linhas = conteudo_plano.split('\n');
  let em_tarefa = false;
  const globs = [];

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];

    // Identifica a tarefa pelo número
    if (linha.match(new RegExp(`^### ${numero_tarefa}\\.`))) {
      em_tarefa = true;
      continue;
    }

    // Sai do modo "dentro da tarefa" sem encerrar a varredura do documento
    // inteiro: uma emenda que repete `### N.` mais adiante, separada por
    // outra tarefa, ainda precisa ser alcançada (Issue #279). Numa linha só
    // de propósito — o campo `de:`/`para:` do plano só aceita uma linha.
    if (em_tarefa && (linha.startsWith('###') || linha.startsWith('##'))) { em_tarefa = false; continue; }

    // Procura "arquivos: ..."
    if (em_tarefa && linha.startsWith('arquivos:')) {
      // Formato: arquivos: `<glob>`, `<glob>`
      // ou: arquivos: `<glob>`
      const match = linha.match(/arquivos:\s*(.+)/);
      if (match) {
        const items = match[1];
        // Extrai globs entre backticks
        const matches = items.match(/`([^`]+)`/g);
        if (matches) {
          for (const m of matches) {
            globs.push(m.replace(/`/g, ''));
          }
        }
      }
    }
  }

  return globs;
}


// ================================================================ mutacoes

/**
 * Valida mutações: para cada tarefa do plano que declare `mutacao:`, executa
 * o script `conferir-mutacao.cjs` com os campos do bloco.
 *
 * Saída: uma linha por tarefa — `tarefa N: vermelho` (exit 0), `tarefa N: mutante sobreviveu`
 * (exit 2), `tarefa N: pulada (<motivo>)` para n/a, exit 3/4/5, etc.
 *
 * `--gravar-flake` (#498): repassa `--slug` e `--tarefa` ao conferir-mutacao, que grava
 * no estado do fluxo o flake da catraca (gate `catraca: <bateria>`). Só a integração
 * (`integrar-tarefa.cjs`) passa a flag; o `verificar` (`estado.cjs`) não passa, e por
 * isso não grava flake.
 *
 * Baseline uma vez por bateria (D6, #606): tarefas com a mesma `(bateria, raiz, timeout)`
 * medem o baseline só na primeira; as seguintes repassam o verde gravado (`--baseline-de`).
 * `no-lugar: sim` não entra: o fonte real é reconferido entre tarefas, então mede sempre.
 *
 * Exit: 0 se nenhum mutante sobreviveu (ou tudo foi pulado); ≠ 0 se algum sobreviveu.
 */
function cmdMutacoes() {
  const slug = arg('slug');
  // #498: só a integração pede a gravação do flake (ver o cabeçalho de `mutacoes`).
  const gravaFlake = process.argv.includes('--gravar-flake') && Boolean(slug);
  // #413: árvore do CÓDIGO, quando difere da do estado. Plano e estado seguem em RAIZ.
  const flagRaizCodigo = arg('raiz-codigo', false);
  const raizCodigo = flagRaizCodigo || RAIZ;

  // Lê plano
  const arquivo_plano = arg('plano', false) || docDoEstado(slug, 'plano') || path.join(RAIZ, caminhoDoc('planos', slug, { raiz: RAIZ }));
  const conteudo_plano = lerMarkdown(arquivo_plano);
  if (!conteudo_plano) {
    recusaPlanoAusente(arquivo_plano);
    process.exit(2);
  }

  // Extrai tarefas. `--tarefa N` mede só a tarefa N (a integração mede uma entrega
  // por vez). Sem tarefa de número N, recusa: laço vazio sairia 0, o mesmo buraco
  // do #281 descrito logo abaixo.
  const soTarefa = arg('tarefa', false);
  const tarefas = extrairTarefas(conteudo_plano).filter(t => !soTarefa || String(t.numero) === soTarefa);
  if (soTarefa && tarefas.length === 0) {
    console.error(`RECUSADO: o plano não tem a tarefa ${soTarefa}`);
    process.exit(2);
  }

  // Processa cada tarefa
  // enxertos-fork D2: uma lista por causa de recusa, em vez de booleanos. O fechamento
  // imprime uma linha por lista não vazia e o exit continua 1 se alguma tiver item.
  const sobreviventes = [];
  const semMedicao = [];
  const ambiente = [];
  // Issue #281: exit 1/3/4/5/outros (mutação não aplicada, baseline
  // não-verde, corte de shell, etc.) são "não medi", não "medi e passou".
  // Antes só exit === 2 (mutante sobreviveu de fato) recusava o subcomando;
  // qualquer outra falha de medição saía como `pulada` e não pesava no exit
  // final, então um plano com `de:` todo em prosa fechava `mutacoes` com
  // exit 0 sem ter aplicado mutação nenhuma.
  const CONFERIR_MUTACAO = path.join(__dirname, 'conferir-mutacao.cjs');
  // D6 (#606): `baselines` guarda, por chave `(bateria, raiz, timeout)`, o arquivo do baseline
  // verde já medido nesta execução. Os arquivos moram numa pasta temporária própria, que sai
  // no fim do subcomando.
  const baselines = new Map();
  const dirBaselines = fs.mkdtempSync(path.join(os.tmpdir(), 'mutacoes-baseline-'));

  for (const tarefa of tarefas) {
    const { numero, nome, mutacao } = tarefa;

    // Tarefa sem `mutacao:` é erro estrutural já capturado por `cobertura`
    if (!mutacao) {
      console.log(`tarefa ${numero}: pulada (sem bloco mutacao)`);
      continue;
    }

    const campos = mutacao.campos;
    const vazio = v => v === undefined || v.trim() === '';
    const na = v => v !== undefined && v.trim().toLowerCase() === 'n/a';

    // `n/a` nas duas formas
    if (na(mutacao.inline) || (na(campos.de) && na(campos.para))) {
      const motivo = campos.motivo || mutacao.campos.motivo || 'sem motivo declarado';
      console.log(`tarefa ${numero}: pulada (n/a — ${motivo})`);
      continue;
    }

    // Checar se campos obrigatórios estão presentes
    const campos_obrigatorios = ['arquivo', 'de', 'para', 'bateria'];
    const ausentes = campos_obrigatorios.filter(c => vazio(campos[c]));
    if (ausentes.length > 0) {
      console.log(`tarefa ${numero}: pulada (falta ${ausentes.join(', ')})`);
      continue;
    }

    // Remover crases se houver (formato do plano)
    const arquivo = campos.arquivo.replace(/^`|`$/g, '');
    const de = campos.de.replace(/^`|`$/g, '');
    const para = campos.para.replace(/^`|`$/g, '');
    // Issue #254(b): `campos.bateria` é a linha inteira depois de `bateria:`,
    // e quem escreve o plano às vezes cola uma nota humana depois da crase de
    // fechamento (`` `node x.cjs` (tarefa 6) ``). Tirar só a crase do
    // início/fim da string inteira deixava a nota colada ao comando. Extrai
    // só o PRIMEIRO trecho entre crases — mesmo padrão de `extrairArquivos`
    // (linha 625) — caindo para o valor bruto trimado se não houver crase.
    const bateriaEntreCrases = campos.bateria.match(/`([^`]+)`/);
    const bateria = bateriaEntreCrases ? bateriaEntreCrases[1] : campos.bateria.trim();
    // `timeout:` e opcional. Sem ele o conferir-mutacao usa o proprio padrao.
    // Existe porque bateria legitimamente lenta (testa-saude.sh passa dos 300 s,
    // e a catraca a roda DUAS vezes) virava `pulada (nao mensuravel)` — cobertura
    // perdida em silencio, que e o modo de falha que D9 veio fechar.
    // `raiz:` opcional (#379): em monorepo a bateria só existe relativa à pasta do
    // app. Sem o campo, a raiz do repositório, como sempre foi.
    const raizTarefa = campos.raiz ? path.resolve(raizCodigo, campos.raiz.replace(/^`|`$/g, '').trim()) : raizCodigo;
    const timeout = campos.timeout ? campos.timeout.replace(/^`|`$/g, '').trim() : '';

    // Executar conferir-mutacao.cjs via spawnSync (array de argumentos, nunca string)
    const { spawnSync } = require('child_process');
    const argumentos = [
      CONFERIR_MUTACAO,
      '--arquivo', arquivo,
      '--de', de,
      '--para', para,
      '--bateria', bateria,
      '--raiz', raizTarefa,
    ];
    if (timeout) argumentos.push('--timeout', timeout);
    // `no-lugar: sim` (#527, #569): runtime vivo sobre a árvore real (editor Unity aberto).
    const noLugar = Boolean(campos['no-lugar']) && campos['no-lugar'].replace(/^`|`$/g, '').trim() === 'sim';
    if (noLugar) argumentos.push('--no-lugar');
    // D6 (#606): a primeira tarefa de cada chave mede e grava o baseline verde; as seguintes
    // repassam o arquivo. `no-lugar` não recebe nenhuma das duas flags: mede sempre.
    let baselineDaTarefa = null;
    if (!noLugar) {
      const chaveBaseline = JSON.stringify([bateria, raizTarefa, timeout]);
      const flagBaseline = baselines.has(chaveBaseline) ? '--baseline-de' : '--baseline-para';
      const arquivoBaseline = flagBaseline === '--baseline-de'
        ? baselines.get(chaveBaseline)
        : path.join(dirBaselines, `tarefa-${numero}.json`);
      argumentos.push(flagBaseline, arquivoBaseline);
      baselineDaTarefa = { chave: chaveBaseline, arquivo: arquivoBaseline };
    }
    if (gravaFlake) argumentos.push('--slug', slug, '--tarefa', String(numero));
    // #498: o estado fica na RAIZ do fluxo, não na `--raiz` da tarefa (que pode ser `raiz: app`).
    if (gravaFlake) argumentos.push('--raiz-estado', RAIZ);
    const resultado = spawnSync(process.execPath, argumentos, {
      stdio: 'pipe',
      encoding: 'utf8',
    });
    // D6 (#606): exit 0 ou 2 só sai depois de baseline verde, e o arquivo tem de existir para
    // ser repassado. Qualquer outra saída não entra: a próxima tarefa mede de novo.
    if (baselineDaTarefa && (resultado.status === 0 || resultado.status === 2)
        && fs.existsSync(baselineDaTarefa.arquivo)) {
      baselines.set(baselineDaTarefa.chave, baselineDaTarefa.arquivo);
    }

    // A razao do conferir-mutacao vem no stderr, e `stdio: pipe` a engolia: tres
    // causas diferentes (baseline nao-verde, `--de` ambiguo, baseline estourou o
    // teto) viravam a mesma palavra `nao mensuravel`. Trava que nao diz por que
    // desistiu obriga quem le a reproduzir a mao para descobrir.
    const razao = () => {
      const LF = String.fromCharCode(10);
      const CR = String.fromCharCode(13);
      const linhas = String(resultado.stderr || '')
        .split(LF)
        .map(linha => linha.split(CR).join('').trimEnd());
      const ehRotulo = linha => {
        const t = linha.trim();
        return t.startsWith('RECUSADO') || t.startsWith('MUTACAO NAO APLICADA')
          || t.startsWith('BATERIA SEM VEREDITO')
          // Modo no lugar (#527): o fonte real ficou mutado ou editado, e a linha
          // seguinte diz onde estão os bytes originais.
          || t.startsWith('FALHA AO RESTAURAR');
      };
      let i = -1;
      for (let n = 0; n < linhas.length; n++) if (ehRotulo(linhas[n])) i = n;
      if (i < 0) {
        // Sem rótulo conhecido (stack trace, `erro: --arquivo não existe`): a primeira
        // linha que carrega uma marca de erro, para o motivo não sair vazio (#379).
        const MARCAS_ERRO = ['Error', 'erro', 'EPERM', 'EACCES'];
        const achada = linhas.find(l => MARCAS_ERRO.some(m => l.includes(m)));
        return achada ? ' — ' + achada.trim() : '';
      }
      const rotulo = linhas[i].trim();
      // `RECUSADO:` já traz o motivo na mesma linha. `MUTACAO NAO APLICADA` e
      // `BATERIA SEM VEREDITO` são só o título — o que interessa está na linha
      // indentada logo abaixo, e sem ela a razão volta a não dizer nada.
      let detalhe = '';
      if (!rotulo.startsWith('RECUSADO:')) {
        for (let n = i + 1; n < linhas.length; n++) {
          const t = linhas[n].trim();
          if (!t) continue;
          if (ehRotulo(linhas[n])) break;
          // `arquivo:` repete o que o bloco `mutacao:` do plano ja diz — nao e a
          // razao de ter pulado, e ocupava a linha inteira do motivo.
          if (t.startsWith('arquivo:')) continue;
          detalhe = t;
          break;
        }
      }
      const texto = rotulo.startsWith('RECUSADO:')
        ? rotulo.slice('RECUSADO:'.length).trim()
        : (detalhe ? rotulo + ': ' + detalhe : rotulo);
      return ' — ' + texto;
    };

    // Interpretar exit code
    const exit = resultado.status;
    if (exit === 0) {
      // Mutação casou e bateria VERMELHA
      console.log(`tarefa ${numero}: vermelho`);
    } else if (exit === 2) {
      // Bateria VERDE com mutação — mutante sobreviveu
      console.log(`tarefa ${numero}: mutante sobreviveu`);
      sobreviventes.push(numero);
    } else if (exit === 3) {
      // MUTACAO NAO APLICADA — trecho não existe. Falha de medição (#281):
      // ninguém provou que a bateria morde, então não pode fechar como se
      // tivesse medido.
      console.log(`tarefa ${numero}: pulada (de não encontrado)${razao()}`);
      semMedicao.push(numero);
    } else if (exit === 4) {
      // Não dá para medir — baseline já falha ou --de ambíguo
      console.log(`tarefa ${numero}: pulada (não mensurável)${razao()}`);
      semMedicao.push(numero);
    } else if (exit === 5) {
      // Suspeita de corte de shell
      console.log(`tarefa ${numero}: pulada (suspeita de corte de shell)${razao()}`);
      semMedicao.push(numero);
    } else if (exit === 1) {
      // Erro de uso ou bateria sem veredito
      console.log(`tarefa ${numero}: pulada (erro de execução)${razao()}`);
      semMedicao.push(numero);
    } else {
      // Qualquer outro exit (inclusive o 6 de "bateria colapsou") é a mesma
      // coisa: a catraca não conseguiu medir esta tarefa. enxertos-fork D2: se o
      // processo nem chegou a rodar (sinal, 0xC0000xxx), a causa vai na linha e a
      // tarefa vai para a lista de ambiente, não para a de sem medição.
      const causa = require(CONFERIR_MUTACAO).causaDeAmbiente(exit, resultado.signal);
      if (causa) {
        console.log(`tarefa ${numero}: pulada (ambiente: ${causa})`);
        ambiente.push(numero);
      } else {
        console.log(`tarefa ${numero}: pulada (exit ${exit})${razao()}`);
        semMedicao.push(numero);
      }
    }
  }

  // Exit code do subcomando. `semMedicao` cobre o caso que a Issue #281 registrou:
  // nove tarefas, sete com mutação declarada, nenhuma aplicada, e o exit saía 0
  // porque só `sobreviventes` (mutante realmente sobrevivendo) derrubava o subcomando.
  fs.rmSync(dirBaselines, { recursive: true, force: true });
  // O require fica aqui, e nao no topo do subcomando: plano so com `mutacao: n/a` nao usa a
  // catraca, e as caixas das baterias desse caso nao copiam o conferir-mutacao.cjs.
  if (!sobreviventes.length && !semMedicao.length && !ambiente.length) process.exit(0);
  const { fechamentoDaCatraca } = require(CONFERIR_MUTACAO);
  for (const linha of fechamentoDaCatraca({ sobreviventes, semMedicao, ambiente })) console.log(linha);
  process.exit(1);
}

// ================================================================ main

// ================================================================ camadas

/**
 * Mostra as camadas do plano (as tarefas que o `executar` despacha juntas) e
 * recusa o que o calcularCamadas recusa. Stdout: JSON {camadas, conflitos, recusas, avisos, acoplamentos}.
 * Exit 0 sem recusa (aviso de conflito com paralela: declarada não muda o exit); 2 com
 * recusa, ciclo ou dependência inexistente.
 */
function cmdCamadas() {
  const slug = arg('slug');
  const arquivo_plano = arg('plano', false) || docDoEstado(slug, 'plano') || path.join(RAIZ, caminhoDoc('planos', slug, { raiz: RAIZ }));
  const conteudo_plano = lerMarkdown(arquivo_plano);
  if (!conteudo_plano) {
    recusaPlanoAusente(arquivo_plano);
    process.exit(2);
  }

  let resultado;
  try {
    const tarefas = extrairTarefas(conteudo_plano).map((t) => ({
      numero: t.numero,
      dependeDe: parseDependencias(t.dependeDe),
      arquivos: t.arquivos,
      paralelaDeclarada: t.paralelaDeclarada === true,
    }));
    resultado = calcularCamadas(tarefas);
    resultado.acoplamentos = acoplamentos(resultado.camadas, new Map(tarefas.map((t) => [t.numero, t.arquivos])), RAIZ);
  } catch (e) {
    if (!(e instanceof ErroCamadas)) throw e;
    console.error(`RECUSADO: ${e.message}`);
    process.exit(2);
  }

  console.log(JSON.stringify(resultado));
  for (const c of resultado.avisos) {
    console.error(`aviso: tarefa ${c.a} e tarefa ${c.b} estão na mesma camada ${c.camada} e compartilham arquivos: ${c.arquivo} (alguma declara paralela:, não recusa)`);
  }
  if (resultado.recusas.length > 0) {
    for (const c of resultado.recusas) {
      console.error(`RECUSADO: tarefa ${c.a} e tarefa ${c.b} estão na mesma camada ${c.camada} e compartilham arquivos: ${c.arquivo}`);
    }
    process.exit(2);
  }
}

// ================================================================ deriva

/** Campo de mutação inteiro entre um par de crases, sem elas; qualquer outra forma não é âncora (D2). */
function literalEntreCrases(valor) {
  const m = /^`([^`]+)`$/.exec(String(valor ?? '').trim());
  return m ? m[1] : null;
}

/**
 * Último commit, em `%h %s`, do `git log` com os argumentos dados; null se nada ou se o git falhar.
 * `--first-parent -m`: a remoção que entrou por commit de merge (o histórico antigo tem muitos) só
 * aparece com o merge diferido contra o primeiro pai; sem isso o pickaxe devolvia o commit que PÔS
 * o trecho. A resposta é a mudança na linha do HEAD que tirou o trecho: commit ou merge do PR.
 */
function ultimoCommit(args) {
  try {
    const saida = execFileSync(caminhoExecutavel('git'), ['-c', 'core.quotePath=false', 'log', '-1', '--first-parent', '-m', '--format=%h %s', ...args], {
      cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    }).trim();
    return saida || null;
  } catch {
    return null;
  }
}

/** Estado de uma âncora no código atual (D3): intacta, sumiu ou arquivo sumiu, com o commit. */
function estadoDaAncora(arquivo, de) {
  let texto = null;
  try {
    texto = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
  } catch {
    texto = null;
  }
  const intacta = texto !== null && texto.includes(de);
  if (intacta) return { intacta: true, texto: 'intacta' };
  if (texto === null) return { intacta: false, texto: `arquivo sumiu em ${ultimoCommit(['--', arquivo]) || 'commit não achado'}` };
  return { intacta: false, texto: `sumiu em ${ultimoCommit([`-S${de}`, '--', arquivo]) || 'commit não achado'}` };
}

/** Decisões e âncoras de um plano: [{arquivo, de, decisoes: Set}], na ordem da primeira tarefa (D2). */
function ancorasDoPlano(conteudo) {
  const ancoras = new Map();
  const citadas = new Set();
  for (const t of extrairTarefas(conteudo)) {
    const decisoes = [...String(t.atende ?? '').matchAll(/D(\d+)/g)].map((m) => Number(m[1]));
    decisoes.forEach((d) => citadas.add(d));
    const campos = t.mutacao && t.mutacao.campos;
    const arquivo = campos && literalEntreCrases(campos.arquivo);
    const de = campos && literalEntreCrases(campos.de);
    if (!arquivo || !de) continue;
    const chave = `${arquivo}\u0000${de}`;
    if (!ancoras.has(chave)) ancoras.set(chave, { arquivo, de, decisoes: new Set() });
    decisoes.forEach((d) => ancoras.get(chave).decisoes.add(d));
  }
  return { ancoras: [...ancoras.values()], citadas };
}

function cmdDeriva() {
  const args = process.argv.slice(3);
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] !== '--slug' && args[i] !== '--arquivo') {
      console.error(`erro: opção desconhecida: ${args[i]}`);
      process.exit(1);
    }
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) {
      console.error(`erro: falta valor para ${args[i]}`);
      process.exit(1);
    }
  }
  const slug = arg('slug', false);
  const barra = (c) => String(c).split('\\').join('/');
  // Caminho do filtro relativo à raiz, como o `arquivo:` do plano: `./x`, absoluto e contrabarra
  // casam igual (revisão 1: `--arquivo ./src/b.js` dava placar zero, confiante e errado).
  const filtroDado = arg('arquivo', false);
  const filtro = filtroDado === null ? null : barra(path.relative(RAIZ, path.resolve(RAIZ, filtroDado)));
  // Pasta e nome dos planos pela configuração de pastas do projeto, como `cobertura` e `creep`.
  const modelo = caminhoDoc('planos', '\u0000', { raiz: RAIZ });
  const pasta = path.join(RAIZ, path.dirname(modelo));
  const sufixo = path.basename(modelo).slice(1);
  let nomes;
  if (slug) {
    if (!fs.existsSync(path.join(pasta, `${slug}${sufixo}`))) {
      recusaPlanoAusente(path.join(pasta, `${slug}${sufixo}`));
      process.exit(1);
    }
    nomes = [`${slug}${sufixo}`];
  } else {
    nomes = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((n) => n.endsWith(sufixo) && !n.endsWith('.pr.md')).sort() : [];
  }
  const placar = { intactas: 0, perdidas: 0, semAncora: 0 };
  let casouFiltro = false;
  for (const nome of nomes) {
    const conteudo = lerMarkdown(path.join(pasta, nome));
    if (conteudo === null) continue;
    const slugDoPlano = nome.slice(0, -sufixo.length);
    const { ancoras, citadas } = ancorasDoPlano(conteudo);
    // O caminho do design é o primeiro token da linha (entre crases ou não): 16 planos reais têm
    // prosa depois dele, e a linha inteira não era caminho.
    const linhaDesign = /^Design:\s*`?([^`\s]+)/m.exec(conteudo);
    const design = linhaDesign ? lerMarkdown(path.join(RAIZ, linhaDesign[1])) : null;
    // Design em `docs/plans/` é o do time (D9): as decisões dele moram em tabela.
    const conduzido = !!linhaDesign && /(^|\/)docs\/plans\//.test(barra(linhaDesign[1]));
    const decisoes = design ? [...extrairDecisoes(design, { conduzido })] : [...citadas];
    const perdida = new Set();
    const comAncora = new Set();
    for (const a of ancoras) {
      if (filtro !== null && barra(a.arquivo) !== filtro) continue;
      casouFiltro = true;
      const estado = estadoDaAncora(a.arquivo, a.de);
      a.decisoes.forEach((d) => comAncora.add(d));
      if (!estado.intacta) a.decisoes.forEach((d) => perdida.add(d));
      if (!estado.intacta || filtro !== null) {
        const ds = [...a.decisoes].sort((x, y) => x - y).map((d) => `D${d}`).join(', ');
        console.log(`${slugDoPlano} ${ds}: ${a.arquivo} — ${estado.texto}`);
      }
    }
    for (const d of decisoes) {
      if (perdida.has(d)) placar.perdidas++;
      else if (comAncora.has(d)) placar.intactas++;
      else if (filtro === null) placar.semAncora++;
    }
  }
  if (filtro !== null && !casouFiltro) console.error(`aviso: nenhuma âncora de plano aponta para ${filtro}`);
  const com = placar.intactas + placar.perdidas;
  console.log(`decisões: ${com} com âncora (${placar.intactas} intactas, ${placar.perdidas} com âncora perdida), ${placar.semAncora} sem âncora medível`);
}

// ================================================================ afrouxa

/**
 * Diff revisado não tira teste do caminho sem a tarefa declarar (design
 * 2026-11-09-regua-testes). O creep autoriza TOCAR um arquivo; apagar a bateria
 * ou acrescentar um marcador de pulo é outro ato, que o glob de arquivos: não
 * distingue, e a suíte continua verde porque o que não roda não falha.
 *
 * Dois sinais, só em arquivo de teste (D2): arquivo apagado, ou renomeado para um
 * nome que não é de teste, e linha adicionada com marcador de pulo ou foco. Contar asserção ficou de fora (D3).
 * O escape é o campo afrouxa: <motivo> na tarefa cujo arquivos: casa o arquivo (D4).
 * O git roda em RAIZ, onde o creep aceitou base e head: é esse o diff aprovado.
 *
 * Saídas (D5): 0 limpo ou tudo declarado; 2 recusa; 69 sem git; 1 uso ou erro do
 * git (revisão desconhecida não é "nada a declarar").
 */
const PADROES_TESTE = [
  /(^|\/)testa-[^/]*\.(sh|cjs|py)$/,
  /(^|\/)[^/]+\.(test|spec)\.[^./]+$/,
  /(^|\/)[^/]+_test\.[^./]+$/,
  /(^|\/)test_[^/]+\.py$/,
];
const MARCADOR_PULO = /\.(skip|only)(\.each)?\s*\(|\bx(it|describe|test)\s*\(|@pytest\.mark\.skip|@unittest\.skip|\bt\.Skip(f|Now)?\(|@Disabled\b|@Ignore\b/;

function ehArquivoDeTeste(caminho) {
  return PADROES_TESTE.some((r) => r.test(caminho));
}

function achadosAfrouxa(raiz, base, head) {
  const git = (args) => execFileSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', ...args], {
    cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024,
  });
  const achados = [];
  for (const linha of git(['diff', '--name-status', '-M', `${base}...${head}`]).split('\n')) {
    if (!linha.trim()) continue;
    const partes = linha.replace(/\r$/, '').split('\t');
    const status = partes[0].charAt(0);
    const caminho = partes[1] || '';
    if (status === 'D' && ehArquivoDeTeste(caminho)) achados.push({ tipo: 'apagado', arquivo: caminho });
    // Renome para fora dos padrões tira o teste da descoberta tanto quanto apagar. O
    // `arquivo` é o destino, o caminho que o `creep` exige no `arquivos:` da tarefa.
    if (status === 'R' && ehArquivoDeTeste(caminho) && !ehArquivoDeTeste(partes[2] || '')) achados.push({ tipo: 'apagado', arquivo: partes[2], de: caminho });
  }

  let atual = null;
  let nova = 0;
  let emCabecalho = false;
  // `--text`: `.gitattributes` com `-diff` não esconde o marcador. Sem ext-diff e
  // textconv, a saída é a do git, seja qual for o config de quem roda.
  const saida = git(['diff', '-U0', '--no-color', '-M', '--text', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', `${base}...${head}`]);
  for (const linha of saida.split('\n')) {
    if (linha.startsWith('diff --git ')) { emCabecalho = true; atual = null; continue; }
    if (emCabecalho && linha.startsWith('+++ ')) {
      // Nome com espaço: o git põe um TAB depois do caminho, no cabeçalho.
      atual = linha.startsWith('+++ b/') ? linha.slice(6).replace(/[\t\r]+$/, '') : null;
      continue;
    }
    const hunk = linha.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { emCabecalho = false; nova = Number(hunk[1]); continue; }
    if (emCabecalho || !linha.startsWith('+')) continue;
    if (atual && ehArquivoDeTeste(atual) && MARCADOR_PULO.test(linha.slice(1))) {
      achados.push({ tipo: 'pulo', arquivo: atual, linha: nova, trecho: linha.slice(1).trim().slice(0, 120) });
    }
    nova++;
  }
  return achados;
}

/** O texto do campo afrouxa: da tarefa ('' se vazio) ou null sem o campo. */
function motivoAfrouxa(conteudo_plano, numero) {
  const { corpo, corpo_cerca } = extrairCorpoTarefa(conteudo_plano, numero);
  for (let k = 0; k < corpo.length; k++) {
    if (corpo_cerca[k]) continue;
    if (/^pronto quando:/.test(corpo[k])) break;
    const m = corpo[k].match(/^afrouxa:([^\r\n]*)/);
    if (m) return m[1].trim();
  }
  return null;
}

function cmdAfrouxa() {
  const slug = arg('slug');
  const base = arg('base');
  const head = arg('head');
  // Valor começando com `-` viraria opção do `git diff` e esvaziaria a checagem.
  for (const ref of [base, head]) {
    if (ref.startsWith('-')) {
      console.error(`erro: revisão inválida: ${ref}`);
      process.exit(1);
    }
  }
  const arquivo_plano = arg('plano', false) || docDoEstado(slug, 'plano') || path.join(RAIZ, caminhoDoc('planos', slug, { raiz: RAIZ }));
  const conteudo_plano = lerMarkdown(arquivo_plano);
  if (!conteudo_plano) {
    recusaPlanoAusente(arquivo_plano);
    process.exit(2);
  }

  let achados;
  try {
    achados = achadosAfrouxa(RAIZ, base, head);
  } catch (err) {
    if (err.code === 'ENOENT') {
      process.stderr.write('nao-verificavel: git nao encontrado no PATH\n');
      process.exit(69);
    }
    console.error(`erro ao rodar git diff: ${err.message}`);
    process.exit(1);
  }
  if (achados.length === 0) {
    console.log('ok: nenhum teste apagado ou pulado no diff');
    return;
  }

  const autorizadas = [];
  for (const tarefa of extrairTarefas(conteudo_plano)) {
    const motivo = motivoAfrouxa(conteudo_plano, tarefa.numero);
    if (motivo) autorizadas.push({ numero: tarefa.numero, motivo, globs: extrairArquivos(conteudo_plano, tarefa.numero) });
  }

  const recusas = [];
  for (const achado of achados) {
    const descricao = achado.tipo === 'apagado'
      ? `apagado: ${achado.arquivo}${achado.de ? ` (renomeado de ${achado.de})` : ''}`
      : `pulo: ${achado.arquivo}:${achado.linha} ${achado.trecho}`;
    const autorizada = autorizadas.find((t) => t.globs.some((g) => globMatches(achado.arquivo, g)));
    if (autorizada) console.log(`afrouxa declarado: tarefa ${autorizada.numero} (${autorizada.motivo}): ${descricao}`);
    else recusas.push(descricao);
  }
  if (recusas.length > 0) {
    console.error('RECUSADO: o diff tira teste do caminho sem declarar:');
    for (const r of recusas) console.error(`  ${r}`);
    console.error('Declare na tarefa que toca o arquivo: afrouxa: <por que o teste sai ou é pulado>');
    process.exit(2);
  }
  console.log(`ok: ${achados.length} teste(s) tirado(s) do caminho, todos declarados`);
}

function main() {
  const cmd = process.argv[2];

  if (cmd === 'design') {
    return cmdDesign();
  }

  if (cmd === 'cobertura') {
    return cmdCobertura();
  }

  if (cmd === 'camadas') {
    return cmdCamadas();
  }

  if (cmd === 'creep') {
    return cmdCreep();
  }

  if (cmd === 'afrouxa') {
    return cmdAfrouxa();
  }

  if (cmd === 'mutacoes') {
    return cmdMutacoes();
  }

  if (cmd === 'deriva') {
    return cmdDeriva();
  }

  console.error('uso: design | cobertura | camadas | creep | afrouxa | mutacoes [--gravar-flake] | deriva [--slug <s>] [--arquivo <a>]');
  process.exit(1);
}

if (require.main === module) main();
// `extrairTarefas` e `lerMarkdown` saem daqui porque o `estado.cjs` precisa da MESMA
// leitura do plano para cruzar a catraca de mutação com a lista de tarefas. Um
// segundo parser divergiria — e divergiu: a primeira versão daquela checagem contava
// `### 3.` dentro de cerca como tarefa e recusava entrega correta.
module.exports = { globsIsentos, globMatches, extrairTarefas, lerMarkdown, mascaraDeCerca };
