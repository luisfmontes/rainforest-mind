#!/usr/bin/env node
// @categoria: guia
// SessionStart hook: injeta as observações residentes da memória do rainforest.
//
// Este arquivo é o ADAPTADOR: só faz I/O (ler banco, imprimir).
// A montagem do bloco de memória injetado mora em lib/memoria-sessao.cjs,
// que é puro e tem bateria própria (hooks/testa-memoria-session-start.sh).
const fs = require('fs');
const path = require('path');
const { montarMemoriaComIds, montarLegendaMemoria, avisoDePipeline, avisoDeManutencaoFalhou } = require('./lib/memoria-sessao.cjs');
const { tituloDoFocoAtivo } = require('./lib/contexto-sessao.cjs');
const { resolverRaiz } = require('./lib/raiz.cjs');
const { abrirBanco, abrirBancoSomenteLeitura, resolverCaminhos, filtroVivas } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));

// Nome canônico de projeto (#435, D3): toda comparação de `projeto` do hook passa por aqui, sem
// diferenciar caixa (caminho no Windows não diferencia, e o drive pode chegar em outra caixa).
const PROJETO_NOCASE = 'projeto COLLATE NOCASE';

// Extrai termos de busca do título do foco ativo.
// Retorna array de termos (palavras com >2 caracteres, em minúsculas).
// Tarefa 3 (D2): os termos vêm do TÍTULO do foco ativo (primeira linha em negrito).
function extrairTermosDoBuscar(titulo) {
  if (!titulo) return [];

  // Stop words em português que não agregam significado na busca
  const stopWords = new Set([
    'a', 'o', 'de', 'da', 'do', 'e', 'ou', 'é', 'são', 'um', 'uma',
    'que', 'no', 'na', 'com', 'por', 'para', 'em', 'se', 'à', 'ao',
    'os', 'as', 'dos', 'das', 'ele', 'ela', 'eles', 'elas', 'nós',
    'me', 'te', 'lhe', 'nos', 'vos', 'lhes', 'meu', 'teu', 'seu',
    'nosso', 'vosso', 'dele', 'dela', 'deles', 'delas', 'este',
    'esse', 'aquele', 'isto', 'isso', 'aquilo', 'já', 'ainda',
    'quando', 'onde', 'como', 'qual', 'quais', 'quanto', 'quantos',
  ]);

  // Quebra o título em palavras, remove stop words e palavras curtas
  const termos = titulo
    .toLowerCase()
    .split(/\s+/)
    .map(p => p.replace(/[^a-záéíóúâêôãõçñ0-9]/g, '')) // Remove pontuação
    .filter(p => p.length > 2 && !stopWords.has(p))
    .slice(0, 5); // Máximo 5 termos para não explodir a busca FTS

  return termos;
}

// Consulta o banco por observações recentes + casadas por FTS com os termos do foco.
// Tarefa 3 (D2): 9 recentes + até 5 casadas com o foco (filtrando as já-recentes por id).
// C3: EXCLUIR observações consolidadas (consolidada_em IS NOT NULL) da disputa de vagas.
// Retorna array com até 14 observações. Sem termos ou FTS indisponível: 14 recentes.
function lerObservacoesComFTS(caminhoDb, projetosList, termos) {
  try {
    if (!fs.existsSync(caminhoDb)) return [];

    const conexao = abrirBanco(caminhoDb);
    if (!conexao) return [];

    try {
      // C3: Passo 1: Buscar 9 recentes, EXCLUINDO consolidadas
      // Tarefa 3 (D3): filtroVivas() em ambos os ramos — substituída não disputa vaga.
      const queryRecentes = projetosList && projetosList.length > 0
        ? `
          SELECT id, projeto, conteudo, criada_em
          FROM observacoes
          WHERE ${PROJETO_NOCASE} IN (${projetosList.map(() => '?').join(', ')})
          AND consolidada_em IS NULL
          ${filtroVivas()}
          ORDER BY criada_em DESC
          LIMIT 9
        `
        : `
          SELECT id, projeto, conteudo, criada_em
          FROM observacoes
          WHERE consolidada_em IS NULL
          ${filtroVivas()}
          ORDER BY criada_em DESC
          LIMIT 9
        `;

      const stmtRecentes = conexao.prepare(queryRecentes);
      const recentes = projetosList && projetosList.length > 0
        ? stmtRecentes.all(...projetosList) || []
        : stmtRecentes.all() || [];

      // Passo 2: Buscar casadas por FTS (máximo 5), filtrando as já-recentes por id
      // C3: EXCLUIR consolidadas das casadas também
      // Se FTS falhar (tabela não existe ou corrompida), fazer fallback para 14 recentes
      let casadas = [];
      try {
        const idsRecentes = recentes.map(r => r.id);
        const placeholdersIds = idsRecentes.map(() => '?').join(', ');
        const termoFTS = termos.join(' OR '); // FTS5: termos separados por OR

        // #762 D2: com projetosList, a casada também é só do próprio projeto.
        const temProjetos = !!(projetosList && projetosList.length > 0);
        const placeholdersProjeto = temProjetos ? projetosList.map(() => '?').join(', ') : '';

        // A consulta FTS deve descartar as linhas que já estão em recentes
        // E também descartar consolidadas (C3) e substituídas (Tarefa 3, D3)
        const queryCasadas = `
          SELECT o.id, o.projeto, o.conteudo, o.criada_em
          FROM observacoes o
          WHERE o.consolidada_em IS NULL
          ${filtroVivas('o.')}
          AND o.id IN (
            SELECT rowid FROM observacoes_fts
            WHERE observacoes_fts MATCH ?
          )
          ${temProjetos ? `AND o.projeto COLLATE NOCASE IN (${placeholdersProjeto})` : ''}
          ${idsRecentes.length > 0 ? `AND o.id NOT IN (${placeholdersIds})` : ''}
          ORDER BY o.criada_em DESC
          LIMIT 5
        `;

        const parametrosCasadas = [termoFTS, ...(temProjetos ? projetosList : []), ...idsRecentes];
        const stmtCasadas = conexao.prepare(queryCasadas);
        casadas = stmtCasadas.all(...parametrosCasadas) || [];
      } catch (e) {
        // FTS indisponível (tabela não existe ou corrompida): fallback para 14 recentes
        // Retorna 14 recentes SEM aplicar FTS (comportamento byte-idêntico ao fallback sem foco)
        // C3: EXCLUIR consolidadas no fallback também
        // Tarefa 3 (D3): filtroVivas() nos 3 ramos de recurso — mesma exclusão
        // que os passos 1 e 2 já aplicam, sem o que o fallback vazaria substituída.
        if (projetosList && projetosList.length > 0) {
          const placeholders = projetosList.map(() => '?').join(', ');
          const queryFallback = `
            SELECT id, projeto, conteudo, criada_em
            FROM observacoes
            WHERE ${PROJETO_NOCASE} IN (${placeholders})
            AND consolidada_em IS NULL
            ${filtroVivas()}
            ORDER BY criada_em DESC
            LIMIT 14
          `;
          // #762 D2: só o próprio projeto; a vaga que sobra fica vazia, sem completar com outros.
          const stmtFallback = conexao.prepare(queryFallback);
          return stmtFallback.all(...projetosList) || [];
        } else {
          const queryFallback = `
            SELECT id, projeto, conteudo, criada_em
            FROM observacoes
            WHERE consolidada_em IS NULL
            ${filtroVivas()}
            ORDER BY criada_em DESC
            LIMIT 14
          `;
          const stmtFallback = conexao.prepare(queryFallback);
          return stmtFallback.all() || [];
        }
      }

      // Combinar: recentes + casadas (máximo 14)
      return recentes.concat(casadas);
    } finally {
      conexao.close();
    }
  } catch (e) {
    // Banco corrompido, erro ao abrir, etc.: degradação para array vazio.
    return [];
  }
}

// Lê observações recentes do banco de memória, filtrando por lista de projetos.
// Desde a #762 a abertura só a chama sem projeto resolvido (as candidatas com projeto vêm de
// `lerCandidatasRanqueadas`). O ramo com `projetosList` fica para quem a chamar com projeto:
// devolve só o próprio projeto, sem completar com outros (D2).
// C3: EXCLUIR observações consolidadas (consolidada_em IS NOT NULL) da disputa de vagas.
// Correção D13b: leitor consulta AMBAS as chaves (harness e curta) para não perder histórico.
// Banco ausente, vazio ou corrompido: retorna array vazio (degradação graceful).
// Parâmetro `projetosList`: array de strings (chaves), ou null/vazio → sem filtro.
function lerObservacoes(caminhoDb, projetosList, limiteTotal = 5) {
  try {
    // Se o banco não existe, array vazio é o resultado esperado.
    if (!fs.existsSync(caminhoDb)) {
      return [];
    }

    // Abre o banco (read-only, não cria se não existir).
    const conexao = abrirBanco(caminhoDb);
    if (!conexao) {
      return [];
    }

    try {
      // Tarefa 3 (D3): Se lista de projetos está vazia ou nula, busca sem filtro (fallback).
      // C3: EXCLUIR consolidadas
      // Tarefa 3 (D3): filtroVivas() nas 3 consultas — sem projetosList,
      // com projetosList, e no completar com outros projetos.
      if (!projetosList || projetosList.length === 0) {
        const queryTudo = `
          SELECT id, projeto, conteudo, criada_em
          FROM observacoes
          WHERE consolidada_em IS NULL
          ${filtroVivas()}
          ORDER BY criada_em DESC
          LIMIT ?
        `;
        const stmtTudo = conexao.prepare(queryTudo);
        const resultado = stmtTudo.all(limiteTotal) || [];
        return resultado;
      }

      // Tarefa 3 (D3): Busca as observações dos projetos na lista, até o limite.
      // C3: EXCLUIR consolidadas
      // Monta dinamicamente: WHERE projeto IN (?, ?, ...)
      const placeholders = projetosList.map(() => '?').join(', ');
      const queryPropio = `
        SELECT id, projeto, conteudo, criada_em
        FROM observacoes
        WHERE ${PROJETO_NOCASE} IN (${placeholders})
        AND consolidada_em IS NULL
        ${filtroVivas()}
        ORDER BY criada_em DESC
        LIMIT ?
      `;
      const stmtPropio = conexao.prepare(queryPropio);
      const obsProprio = stmtPropio.all(...projetosList, limiteTotal) || [];

      // #762 D2: só o próprio projeto entra. Com menos de `limiteTotal` observações vivas, a vaga
      // que sobra fica vazia: não se completa com linhas de outros projetos.
      return obsProprio;
    } finally {
      conexao.close();
    }
  } catch (e) {
    // Banco corrompido, erro ao abrir, etc.: degradação para array vazio.
    // A invariante do plano: memória indisponível nunca bloqueia a sessão.
    return [];
  }
}

// #762 D3 (plano memoria-ranking): a pontuação da abertura é a recência normalizada mais a nota média
// de uso da observação (`uso_memoria`, origem 'observacao', nota não nula, qualquer canal), com este
// peso. Peso 1 venceu 0,25 e 4 na avaliação offline de 584 sessões (design 2026-12-04-memoria-ranking).
const PESO_NOTA = 1;

// Ordena por pontuação: recência de 1 (a mais nova das candidatas) a 0 (a mais velha), mais a nota
// média vezes PESO_NOTA. Em empate vale a mais recente. Sem notas, a ordem é criada_em decrescente.
function ranquear(candidatas, notas) {
  const porData = candidatas.slice().sort((a, b) => (b.criada_em || '').localeCompare(a.criada_em || ''));
  const n = porData.length;
  return porData
    .map((obs, i) => ({ obs, i, pontos: (1 - i / Math.max(1, n - 1)) + (notas.get(obs.id) || 0) * PESO_NOTA }))
    .sort((a, b) => (b.pontos - a.pontos) || (a.i - b.i))
    .map((x) => x.obs);
}

function temTabela(conexao, nome) {
  return !!conexao.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome);
}

// Média da nota de uso por observação, só dos ids pedidos. Sem a tabela `uso_memoria`, ou com
// erro ao lê-la, o mapa sai vazio: o ranking cai para a ordem por data, e as recentes continuam
// entrando (achado da revisão: um erro aqui apagava a abertura inteira).
function lerNotasMedias(conexao, ids) {
  const notas = new Map();
  try {
    if (!ids.length || !temTabela(conexao, 'uso_memoria')) return notas;
    const placeholders = ids.map(() => '?').join(', ');
    const linhas = conexao.prepare(`
      SELECT ref_id, AVG(nota) AS media
      FROM uso_memoria
      WHERE origem = 'observacao' AND nota IS NOT NULL AND ref_id IN (${placeholders})
      GROUP BY ref_id
    `).all(...ids) || [];
    for (const l of linhas) notas.set(l.ref_id, l.media);
  } catch {
    notas.clear();
  }
  return notas;
}

// As candidatas com nota média maior que 0. Erro ao ler `uso_memoria` devolve lista vazia,
// pelo mesmo motivo de `lerNotasMedias`.
function lerComNota(conexao, projetosList, limite) {
  try {
    if (!temTabela(conexao, 'uso_memoria')) return [];
    const placeholders = projetosList.map(() => '?').join(', ');
    return conexao.prepare(`
      SELECT o.id, o.projeto, o.conteudo, o.criada_em
      FROM observacoes o
      JOIN (
        SELECT ref_id, AVG(nota) AS media
        FROM uso_memoria
        WHERE origem = 'observacao' AND nota IS NOT NULL
        GROUP BY ref_id
        HAVING AVG(nota) > 0
      ) m ON m.ref_id = o.id
      WHERE o.projeto COLLATE NOCASE IN (${placeholders})
      AND o.consolidada_em IS NULL
      ${filtroVivas('o.')}
      ORDER BY m.media DESC, o.criada_em DESC
      LIMIT ?
    `).all(...projetosList, limite) || [];
  } catch {
    return [];
  }
}

// Candidatas da abertura com projeto resolvido (#762 D3): as `limite` vivas mais recentes do próprio
// projeto, mais até `limite` do próprio projeto com nota média maior que 0, de qualquer idade.
// Devolve também as notas dessas candidatas. Banco ausente ou corrompido: vazio, nunca erro.
function lerCandidatasRanqueadas(caminhoDb, projetosList, limite = 20) {
  const vazio = { obs: [], notas: new Map() };
  try {
    if (!fs.existsSync(caminhoDb)) return vazio;
    const conexao = abrirBanco(caminhoDb);
    if (!conexao) return vazio;

    try {
      const placeholders = projetosList.map(() => '?').join(', ');
      const recentes = conexao.prepare(`
        SELECT id, projeto, conteudo, criada_em
        FROM observacoes
        WHERE ${PROJETO_NOCASE} IN (${placeholders})
        AND consolidada_em IS NULL
        ${filtroVivas()}
        ORDER BY criada_em DESC
        LIMIT ?
      `).all(...projetosList, limite) || [];

      const comNota = lerComNota(conexao, projetosList, limite);

      const obs = [];
      const vistos = new Set();
      for (const o of recentes.concat(comNota)) {
        if (!vistos.has(o.id)) { vistos.add(o.id); obs.push(o); }
      }
      return { obs, notas: lerNotasMedias(conexao, obs.map((o) => o.id)) };
    } finally {
      conexao.close();
    }
  } catch (e) {
    // Degradação igual à das outras leituras da abertura: a memória nunca bloqueia a sessão.
    return vazio;
  }
}

// Função auxiliar para ler arquivo com segurança
function readSafe(p) {
  try { return fs.readFileSync(p, 'utf8').trim(); } catch { return ''; }
}

// Tarefa 6 (D8): quantas horas a CAPTURA está com pendência acumulada.
// Mesma consulta, com a MESMA seleção explícita, de `scripts/saude.cjs`
// (verificação 3) — `ORDER BY processada_em ASC LIMIT 1`, nunca a ordem de
// varredura do SQLite: sem o ORDER BY explícito, a ordem segue `rowid`, que
// no banco real já divergiu de `processada_em` num par medido (ids 2515/2516,
// achado da Tarefa 14 de outro plano). Retorna 0 (sem pendência/erro/banco
// ausente) até o número de horas da pendência mais ANTIGA.
function horasDeCapturaParada(caminhoDb) {
  if (!fs.existsSync(caminhoDb)) return 0;
  const conexao = abrirBancoSomenteLeitura(caminhoDb);
  if (!conexao) return 0;
  try {
    // Sem LIMIT 1: marca cujo transcrito sumiu (worktree removido) nunca
    // avanca o offset e congelava o aviso na pendencia mais antiga.
    const marca = conexao.prepare(`
      SELECT processada_em, offset, offset_processado, arquivo
      FROM marca_dagua
      WHERE offset > COALESCE(offset_processado, 0)
        AND processada_em IS NOT NULL AND processada_em <> ''
      ORDER BY processada_em ASC
    `).all().find((m) => m.arquivo && fs.existsSync(m.arquivo));
    if (!marca) return 0;
    const decorridoMs = Date.now() - Date.parse(marca.processada_em);
    if (!Number.isFinite(decorridoMs)) return 0;
    return decorridoMs / (1000 * 60 * 60);
  } catch (e) {
    return 0;
  } finally {
    try { conexao.close(); } catch (_) {}
  }
}

// Tarefa 6 (D8): lê a última passada de manutenção registrada em
// `<raiz>/manutencao.log`. Formato documentado no topo de `cmdManutencao`
// (scripts/memoria.cjs): a linha que FECHA uma passada é
// `<ISO> manutencao: completa` ou `<ISO> manutencao: completa com falhas`, e
// é a ÚLTIMA dessas — de trás pra frente — que diz quando a passada terminou
// e se terminou limpa. Um arquivo cujo fim não é uma dessas duas linhas indica
// passada ainda em andamento (ou morta por fora) — degrada para null, como
// "sem informação", nunca como falha.
// Retorna null (log ausente/sem passada fechada) ou
// {falhou, quando, horasDesde}.
function lerUltimaManutencao(caminhoLog) {
  if (!fs.existsSync(caminhoLog)) return null;
  let conteudo;
  try {
    conteudo = fs.readFileSync(caminhoLog, 'utf8');
  } catch {
    return null;
  }
  const linhas = conteudo.split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    const linha = linhas[i].trim();
    if (!linha) continue;
    const m = linha.match(/^(\S+)\s+manutencao: completa( com falhas)?$/);
    if (m) {
      const quando = m[1];
      const decorridoMs = Date.now() - Date.parse(quando);
      return {
        falhou: !!m[2],
        quando,
        horasDesde: Number.isFinite(decorridoMs) ? decorridoMs / (1000 * 60 * 60) : 0,
      };
    }
  }
  return null;
}

// `--destino mod` (ou `--destino=mod`) escolhe o teto do modo mod; qualquer outro valor, ou
// a ausencia da flag, e o destino de sempre (SessionStart).
function destinoMod() {
  const av = process.argv.slice(2);
  const i = av.indexOf('--destino');
  return (i >= 0 && av[i + 1] === 'mod') || av.includes('--destino=mod');
}

// Resolve caminhos da raiz de dados.
const { raiz: RAIZ_RESOLVIDA } = resolverRaiz({
  plugin: path.resolve(__dirname, '..'),
});

const ROOT = RAIZ_RESOLVIDA || path.resolve(__dirname, '..');
const caminhoDb = path.join(ROOT, 'rainforest.db');

// Foco desligado (padrão desde 2026-10-24): o FOCO.md não decide a memória que a abertura serve,
// nem os termos da busca FTS (#762, D1). Mesma leitura de config que hooks/foco-session-start.cjs.
const FOCO_LIGADO = require('./lib/config.cjs').focoLigado({
  projeto: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
  ...(RAIZ_RESOLVIDA ? { dados: RAIZ_RESOLVIDA } : {}),
});

// Projeto da sessão atual para filtro (#435, D4): só o canônico (slug do repositório principal).
// Se não conseguir resolver, usa null e a consulta devolve todas.
let projetosList = null;
// Apelido de exibição: o canônico é longo; o rótulo mostra o nome curto do projeto, e o teto de
// bytes rende mais linhas. Linha de outro projeto não tem apelido: sai com o próprio nome gravado.
let apelidos = null;
try {
  const { canonico, projeto } = resolverCaminhos(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  projetosList = [canonico];
  apelidos = { [canonico]: projeto };
} catch {
  // Não conseguir resolver não é erro — continua sem filtro.
}

// C3: Busca resumos recentes para entrar na disputa de vagas.
// Retorna array de resumos formatados como pseudo-observações com prefixo distinguível.
function buscarResumosRecentes(caminhoDb, projetosList, limite = 5) {
  try {
    if (!fs.existsSync(caminhoDb)) return [];

    const conexao = abrirBanco(caminhoDb);
    if (!conexao) return [];

    try {
      const placeholders = projetosList && projetosList.length > 0
        ? `AND ${PROJETO_NOCASE} IN (${projetosList.map(() => '?').join(', ')})`
        : '';

      // D4: resumo com invalidado_em sai da abertura. Banco antigo sem a coluna (aberto em
      // somente leitura, antes de qualquer migração) serve como antes: sem o filtro.
      const temInvalidado = conexao.prepare('PRAGMA table_info(resumos)').all().some((c) => c.name === 'invalidado_em');
      const filtroInvalidado = temInvalidado ? 'AND invalidado_em IS NULL' : '';

      const query = `
        SELECT id, projeto, titulo, conteudo, criada_em
        FROM resumos
        WHERE 1=1 ${placeholders} ${filtroInvalidado}
        ORDER BY criada_em DESC
        LIMIT ?
      `;

      const stmt = conexao.prepare(query);
      const params = projetosList && projetosList.length > 0
        ? [...projetosList, limite]
        : [limite];

      const resumos = stmt.all(...params) || [];

      // Converter resumos para formato de pseudo-observação
      // com prefixo [resumo até <data>] no conteúdo para distinguir
      return resumos.map(r => ({
        id: `resumo_${r.id}`,  // ID único para resumos
        projeto: r.projeto,
        conteudo: `## [resumo até ${(r.criada_em || '').split('T')[0]}]\n\n${r.titulo}\n\n${r.conteudo}`,
        criada_em: r.criada_em,
      }));
    } finally {
      conexao.close();
    }
  } catch (e) {
    // Erro ao buscar resumos não bloqueia: degradação graceful
    return [];
  }
}

// Lê observações residentes.
// Tarefa 3 (D2): Se houver foco ativo, busca 9 recentes + até 5 casadas com os termos do foco.
// C3: Combina observações com resumos recentes; ambos disputam as 14 vagas.
// Sem foco, sem termos ou FTS indisponível: 14 recentes como hoje (fallback).
let observacoes = [];
try {
  // Extrai os termos do foco ativo para FTS
  const focoText = FOCO_LIGADO ? readSafe(path.join(ROOT, 'FOCO.md')) : '';
  const tituloFoco = tituloDoFocoAtivo(focoText);
  const termosBusca = extrairTermosDoBuscar(tituloFoco);

  // Se tem termos, usa a consulta com FTS (9 + até 5)
  // Senão, usa o fallback de 14 recentes
  let obsRecentes = [];
  let notasMedias = new Map();
  if (termosBusca && termosBusca.length > 0) {
    // Foco ligado: 9 recentes + casadas por FTS, como antes (a bateria 17 fixa essa composição).
    obsRecentes = lerObservacoesComFTS(caminhoDb, projetosList, termosBusca);
  } else if (projetosList && projetosList.length > 0) {
    // #762 D3: com projeto resolvido, a disputa é entre as 20 vivas mais recentes do próprio projeto e
    // até 20 com nota de uso; o ranking por pontuação escolhe as 14.
    const candidatas = lerCandidatasRanqueadas(caminhoDb, projetosList, 20);
    obsRecentes = candidatas.obs;
    notasMedias = candidatas.notas;
  } else {
    obsRecentes = lerObservacoes(caminhoDb, projetosList, 14);
  }

  // C3: resumos recentes disputam as 14 vagas com as observações.
  const resumosRecentes = buscarResumosRecentes(caminhoDb, projetosList, 5);

  // #762 D3: as 14 de maior pontuação, na ordem da pontuação (o corte por bytes tira da cauda).
  // Sem notas, a ordem é criada_em decrescente, como sempre foi.
  const combinado = obsRecentes.concat(resumosRecentes);
  observacoes = ranquear(combinado, notasMedias).slice(0, 14);
} catch {
  // Qualquer erro imprevisto: bloco vazio, nunca erro.
  observacoes = [];
}

// Tarefa 6 (D8): pipeline parado (captura OU manutenção) vira linha na
// abertura, além do `/saude` — o `/saude` já acusava "pipeline parado há mais
// de 48h" e ninguém viu por 13 dias (#282); aviso que só aparece quando
// alguém pergunta não é aviso. Degradação: qualquer erro aqui dentro não pode
// derrubar a abertura — os dois helpers já devolvem 0/null em vez de lançar.
//
// O aviso entra como PREFIXO FIXO do cabeçalho (parâmetro `avisos` de
// `montarMemoria`), dentro do MESMO teto de 3.000 B do corpus — nunca um
// segundo canal que só se preenche se sobrar espaço depois das observações.
// Um corpus de milhares de observações reais já enche o teto sozinho; um
// aviso que só aparecesse "se coubesse depois" não apareceria nunca em
// produção — o mesmo silêncio que o D8 existe pra matar. É a observação
// mais antiga que cede lugar quando o orçamento aperta, pelo mesmo mecanismo
// que já existe pra o aviso de CORTE (`travarOrcamentoMemoria`).
// Bloco próprio (em vez de topo do módulo) só pra não vazar `horasParada` e
// `ultimaManutencao` pro resto do arquivo depois de já terem sido consumidos.
let bloco;
let idsDoBloco = [];
{
  let horasParada = 0;
  let ultimaManutencao = null;
  try {
    horasParada = horasDeCapturaParada(caminhoDb);
  } catch {
    horasParada = 0;
  }
  try {
    ultimaManutencao = lerUltimaManutencao(path.join(ROOT, 'manutencao.log'));
  } catch {
    ultimaManutencao = null;
  }

  const linhas = [];
  if (horasParada > 48) linhas.push(avisoDePipeline(horasParada, ultimaManutencao));
  if (ultimaManutencao && ultimaManutencao.falhou) {
    linhas.push(avisoDeManutencaoFalhou(ultimaManutencao.horasDesde));
  }

  // `--destino mod`: abertura entregue como secao do system prompt, sem o teto de
  // entrega do hook. O teto vem de hooks/abertura-mod.json (via a lib) e, cabendo nele,
  // as linhas saem inteiras. Sem a flag, o teto e o de sempre e nada muda.
  const tetoMod = destinoMod() ? require('./lib/abertura-mod.cjs').carregar().memoria : undefined;
  ({ texto: bloco, ids: idsDoBloco } = montarMemoriaComIds({ observacoes, apelidos, avisos: linhas, tetoBytes: tetoMod }));
}

// JSON, não texto cru (regra 12 do hook foco-session-start).
// O harness lê `additionalContext` e o stdout ao redor não conta para o teto.
// A legenda é o MESMO corpus, outro público: `additionalContext` é o que o modelo
// recebe (14 marcas), `systemMessage` é o que o usuario VÊ (as 2 mais recentes).
// Até 2026-08-25 só existia o primeiro, e a abertura era muda para ele.
// Desde a #762 o bloco sai em ordem de pontuação; a legenda reordena por data, porque o que ela
// mostra é onde a pessoa parou, não o que pontuou mais.
const legenda = montarLegendaMemoria({
  observacoes: observacoes.slice().sort((a, b) => (b.criada_em || '').localeCompare(a.criada_em || '')),
  apelidos,
});

const saida = {
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: bloco,
  },
};
// Sem marca nenhuma, campo ausente: caixa vazia na tela é pior que tela limpa.
if (legenda) saida.systemMessage = legenda;
console.log(JSON.stringify(saida));

// D4 (design 2026-10-09-assunto-regua): grava os ids que a abertura serviu no arquivo de dedupe do
// canal do pedido (<raiz>/memoria-assunto/<session_id>.json), para a linha que a escada encurtou
// (e que o acharAlvo nao reconhece) nao ser reinjetada. Roda DEPOIS de imprimir: stdout e exit code
// ficam como sempre. O stdin e assincrono, com teto de 1 s (timer com unref) e pulado em TTY, porque
// ha chamadores que nao fecham o stdin. Gravacao em try proprio; soma aos ids que ja estavam la.
function gravarServidas(entrada) {
  const sessao = String((entrada && entrada.session_id) || '');
  if (!/^[A-Za-z0-9_-]+$/.test(sessao)) return;
  if (!RAIZ_RESOLVIDA || !idsDoBloco.length) return;
  const pasta = path.join(RAIZ_RESOLVIDA, 'memoria-assunto');
  const arquivo = path.join(pasta, sessao + '.json');
  let existentes = [];
  try {
    const dado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (Array.isArray(dado)) existentes = dado.filter((n) => Number.isInteger(n));
  } catch { /* ausente ou corrompido: parte do zero */ }
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(arquivo, JSON.stringify(Array.from(new Set([...existentes, ...idsDoBloco]))));
}

try {
  if (!process.stdin.isTTY) {
    let recebido = '';
    let feito = false;
    const concluir = () => {
      if (feito) return;
      feito = true;
      try { process.stdin.destroy(); } catch { /* melhor esforco */ }
      try { gravarServidas(JSON.parse(recebido)); } catch { /* sem dedupe nesta sessao */ }
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { recebido += c; });
    process.stdin.on('end', concluir);
    process.stdin.on('error', concluir);
    setTimeout(concluir, 1000).unref();
  }
} catch { /* stdin indisponivel: a abertura ja saiu */ }
