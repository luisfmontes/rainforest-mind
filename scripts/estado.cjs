#!/usr/bin/env node
/**
 * Estado do fluxo — máquina de estados persistida, uma por trabalho.
 *
 * Por que existe: o fluxo tem sete estágios e nenhuma memória entre sessões. Sem um
 * arquivo, "em que pé está isso?" se responde relendo a conversa — que é justamente o
 * que a compactação leva embora, e o que a sessão nova não tem.
 *
 * O desenho vem do `gates.json` do plugin interno de cliente, que é a única das três
 * fontes lidas em 2026-08-11 que resolve isso com arquivo em vez de prosa:
 *
 *   - superpowers: os estágios existem e gravam spec e plano em disco, mas a transição
 *     entre eles é texto que o modelo lê e obedece. `<HARD-GATE>` é tag XML dentro de
 *     markdown: não há parser, não há hook que a leia.
 *   - everything-claude-code: `/orchestrate` encadeia agentes em prosa e aceita o
 *     relato de cada um como verdade.
 *   - o plugin de cliente: `gates.json` com esquema fechado, e quatro skills o leem como PRÉ-CONDIÇÃO.
 *
 * O que este arquivo acrescenta às três: `exigir` **sai com código ≠ 0**. Nele a
 * pré-condição é conferida por instrução dentro da skill — ou seja, pelo mesmo agente
 * que ela deveria barrar. Aqui é comando externo, e exit code não se argumenta (é a
 * mesma razão dos gates de worktree e de staging deste repo).
 *
 * Onde mora: `docs/rainforest/estado/<slug>.json` do PROJETO em que se trabalha,
 * **versionado**, ao lado do design e do plano — ver o comentário de `DIR_ESTADO`.
 *
 * Uso:
 *   node scripts/estado.cjs iniciar  --slug <slug> [--titulo "..."] [--pasta <cliente>]
 *                                    (--pasta só em repositório conduzido; `.` é a raiz)
 *   node scripts/estado.cjs ler      --slug <slug>
 *   node scripts/estado.cjs deixado  --slug <slug>
 *   node scripts/estado.cjs destinar --slug <slug> --estagio <e> --json '{"destinos":[...]}'
 *   node scripts/estado.cjs pendencia --slug <slug> --texto "<texto>"
 *   node scripts/estado.cjs marcar   --slug <slug> --estagio <e> --status <s> [--json '{...}']
 *   node scripts/estado.cjs proximo  --slug <slug>
 *   node scripts/estado.cjs exigir   --slug <slug> --estagio <e>
 *   node scripts/estado.cjs liberar  --slug <slug> --estagio <e>
 *   node scripts/estado.cjs leve     --motivo "<por quê>" [--repo <raiz>]
 *   node scripts/estado.cjs listar
 *   node scripts/estado.cjs concluido [--slug <slug>]
 *   node scripts/estado.cjs veredito  --slug <slug> --estagio <e> --veredito <ok|reprovado|invalido> --agente <tipo> --agente-id <id> --transcrito <caminho>
 *
 * `veredito` grava em `<estagio>.vereditos` uma entrada {agente, agente_id,
 * veredito, em, transcrito}, upsert por agente_id (retomada de um mesmo
 * subagente não duplica). Trava por arquivo (hooks/lib/trava-jsonl.cjs)
 * contra escrita concorrente de dois hooks de SubagentStop. Slug inexistente:
 * sai 0 sem gravar, avisa em stderr — quem chama é um hook, não deve
 * derrubar sessão. `--transcrito` é OBRIGATÓRIO na prática (D12, Tarefa 16;
 * D14, Tarefa 18): sem um arquivo real, NA PASTA REAL DE SESSÃO do Claude
 * Code, que confirme slug e veredito (`transcritoConfirmaVeredito`,
 * `transcritoEmPastaDeSessaoReal`), o comando recusa com exit 2 e não grava
 * nada; quando grava, o caminho com ~ (pasta pessoal) ou / (normalizado) fica no campo `transcrito`.
 *
 * `concluido` reusa o predicado `proximo` (não escreve lógica de progresso nova):
 * com `--slug`, sai 0 se `proximo(estado) === null` (fluxo fechado), 2 nomeando o
 * estágio pendente se não, e 1 se o slug não existe. Sem `--slug`, varre todos os
 * arquivos de `docs/rainforest/estado/`: sai 0 se todos concluídos (ou sem nenhum
 * arquivo), 2 listando os fluxos abertos (slug e estágio) se algum não fechou.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync, execSync, execFileSync } = require('child_process');
const { caminhoExecutavel, executar } = require(path.join(__dirname, '..', 'hooks', 'lib', 'resolver-executavel.cjs'));
// Trava por lock de PID (defeitos A/B fechados em 2026-08-23), ja usada por
// scripts/ideias.cjs e scripts/divergencias.cjs — o `veredito` reusa em vez
// de inventar uma terceira copia.
const { caminhoDoc, destinoDentro } = require(path.join(__dirname, '..', 'hooks', 'lib', 'pastas-docs.cjs'));
const { Trava, sleepSync } = require(path.join(__dirname, '..', 'hooks', 'lib', 'trava-jsonl.cjs'));
// D12 — Tarefa 16: leitura do transcrito real do revisor (slug do primeiro
// prompt, ultima mensagem de texto do assistente). Require DURO, nao
// defensivo: sem estes dois modulos o subcomando `veredito` gravaria vereditos
// sem confirmar nada contra o transcrito, que e exatamente o buraco que D12
// fecha — modulo ausente tem de derrubar o script, nao virar bypass silencioso.
const { primeiroPrompt, extrairSlug, ultimaMensagemAssistente } = require(path.join(__dirname, 'lib', 'primeiro-prompt-jsonl.cjs'));
const { extrairUltimaLinha, validarVocabulario } = require(path.join(__dirname, 'lib', 'extrair-veredito.cjs'));
// Leitor do caminho leve (D6, D7): o predicado de "só leve", o casamento de branch e o
// mapa do trilho protheus moram lá, uma cópia só, para o leitor do hook e o gravador
// daqui não divergirem.
const { soLeve, casaComBranch, caminhoMapaProtheus, detectarTrilho, pastasDePlans } = require(path.join(__dirname, '..', 'hooks', 'lib', 'caminho-leve.cjs'));
// Defensivo, igual ao require de config.cjs mais abaixo: plugin antigo ou
// cópia parcial não pode derrubar o script inteiro por um efeito colateral
// best-effort. Sem o ledger, carimbarFluxo vira no-op.
let carimbarFluxo = () => {};
try {
  ({ carimbarFluxo } = require(path.join(__dirname, '..', 'hooks', 'lib', 'ledger-fluxos.cjs')));
} catch (_) {
  // ledger indisponível: segue sem carimbar
}

// A raiz aqui é a do PROJETO em que se trabalha, e **não** a cadeia de dados do
// rainforest (`hooks/lib/raiz.cjs`). São dois tipos de estado diferentes, e
// confundi-los foi um defeito real, pego em 2026-08-11 antes de rodar em campo:
//
//   FOCO.md, ideias.jsonl  -> do LUÍS, atravessam projeto: cadeia RFM_ROOT >
//                             projeto > global > plugin > legado
//   design, plano, estado  -> do PROJETO em que se trabalha: ficam onde o
//                             trabalho está, sempre
//
// Com a cadeia de dados, uma feature de ERP legado teria o estado gravado dentro
// do repositório do rainforest-mind — longe do código, invisível para quem
// clonasse o projeto, e misturado com o estado de outra feature de outro repo.
const RAIZ = process.env.RFM_ESTADO_ROOT
  || process.env.CLAUDE_PROJECT_DIR
  || process.cwd();

// VERSIONADO, junto do design e do plano. A primeira versão escondia isto num
// `.rainforest/estado/` fora do git, com o argumento de que "rastro de execução
// não polui o diff". O argumento estava errado, e o usuario derrubou com uma
// pergunta: o estado existe para o Claude saber como o fluxo ficou **e para
// outro dev pegar a atividade no meio**. Fora do git, quem clona o repositório
// não recebe nada — e a retomada, que é a razão de o arquivo existir, só
// funciona para quem já estava na máquina.
//
// A divisão certa não é decisão-vs-execução; é **veredito vs. tagarelice**:
//   veredito  (que estágio fechou, com que número)  -> versionado, é a fonte
//   tagarelice (briefs, diffs, log, worktree)       -> fora do git, é rastro
//
// É o que o plugin interno de cliente faz — `gates.json` mora em `docs/plans/`, e a
// skill manda ler dele em vez da conversa: "o arquivo é a fonte de verdade". O
// superpowers ignora o workspace de execução, que é a outra metade da divisão.
const DIR_ESTADO = path.join(RAIZ, 'docs', 'rainforest', 'estado');

// Os dois blocos de vocabulário, separados de propósito (lição do gates.json):
// DECISÃO é aprovada por gente e não entra na varredura de retomada; EXECUÇÃO é
// feita por máquina, tem ordem, e é por onde a retomada anda.
const DECISAO = {
  // `arqueologia` e o estagio ZERO, e e OPCIONAL de proposito. Ele mapeia codigo
  // que ninguem daqui escreveu, antes de o brainstorm fechar decisao sobre terreno
  // que ninguem viu. Em projeto novo nao ha o que mapear, e exigir mapa ali seria
  // burocracia — por isso ele NAO entra na varredura de retomada (`proximo`) e
  // nada o exige. `dispensada` e o registro explicito de "olhei e nao precisa",
  // que vale mais que o silencio: silencio nao distingue "nao precisa" de
  // "ninguem olhou".
  arqueologia: ['pendente', 'ok', 'dispensada'],
  design: ['pendente', 'aprovado'],
  plano: ['pendente', 'ok'],
};
const EXECUCAO = ['executar', 'revisar', 'verificar', 'fechar'];
const STATUS_EXECUCAO = ['pendente', 'parcial', 'ok', 'reprovado'];

// Quem exige quem. `exigir` recusa se qualquer pré-requisito não estiver fechado.
const PRE_REQUISITOS = {
  arqueologia: [], // estagio zero: nunca e barrado, e nunca barra ninguem
  design: [], // primeiro do fluxo: não depende de nada, mas precisa constar aqui —
              // esta tabela é também a lista de estágios que `marcar` aceita
  plano: ['design'],
  executar: ['design', 'plano'],
  revisar: ['executar'],
  verificar: ['revisar'],
  fechar: ['verificar'],
  limpar: [], // manutenção, não é estágio do fluxo: nunca bloqueia
};

const FECHADO = { design: 'aprovado', plano: 'ok' };
// `dispensada` fecha a arqueologia tanto quanto `ok`: as duas significam que
// alguem olhou e decidiu. Sao caminhos diferentes para o mesmo lugar.
const FECHA_TAMBEM = { arqueologia: ['ok', 'dispensada'] };

// Estágios de execução que exigem evidência (comando e saida) para fechar com ok
const ESTAGIOS_EXIGEM_EVIDENCIA = ['executar', 'verificar'];

// Estágio do estado -> nome do estágio no mapa do território (design do mapa, D12).
// Os demais estágios não consultam o território.
const ESTAGIO_DO_MAPA = { design: 'brainstorm', executar: 'executar', revisar: 'revisar', verificar: 'verificar' };
function estaFechado(estagio, bloco) {
  if (!bloco || typeof bloco !== 'object') return false;
  // Issue #148: estágio reaberto por reprovação não está fechado, seja qual for
  // o status. Antes, só o `exigir` olhava `reaberto_por`; o `marcar` conferia
  // apenas o status do upstream, e um bloco "ok + reaberto_por" passava por ele.
  if (bloco.reaberto_por) return false;
  if (FECHA_TAMBEM[estagio]) return FECHA_TAMBEM[estagio].includes(bloco.status);
  return bloco.status === (FECHADO[estagio] || 'ok');
}

// `marcar` funde o bloco anterior do estágio com o `--json` novo (ver o comentário
// em cima do `estado[estagio] = ...` mais abaixo) porque a maioria dos campos deve
// sobreviver a uma transição — `catraca_mutacao`, `snapshot`, `arquivo`. Mas
// `pendentes` é o inverso: ele descreve a INCOMPLETUDE do fechamento anterior
// (`parcial`), e sobreviver a um fechamento terminal-positivo posterior (`ok` de
// `executar`, `aprovado` de `design`, etc.) produz um objeto que se diz completo e
// lista pendência ao mesmo tempo — achado real de um revisor independente, que não
// conseguiu decidir se o trabalho estava feito.
//
// A correção não é allowlist de campos persistentes: o plano
// `decisao-que-evapora-na-esteira` fixou como invariante que `--json` continua
// aceitando metadado arbitrário, sem lista fechada que rejeite (ou, por extensão,
// que apague em silêncio) chave que essa lista não previu. Campos como `pendentes`
// e `reaberto_por` descrevem incompletude — ver `skills/executar/SKILL.md`, seção
// "Condição de parada" — por isso entram nesta lista. Um campo novo com o mesmo
// papel entra aqui quando nascer. O rastro histórico da reprovação (criterio,
// comando, saida, faltou) fica no bloco do estágio que reprovou e não é efêmero.
//
// `destinos` (#449) NAO entra aqui, de proposito: ele e o rastro de para onde cada
// pendencia foi (resolvida, plantada, descartada) e sobrevive ao `ok` para o `fechar`
// lista-lo no PR. Quem "completar" esta lista com ele apaga justamente o que a
// trava de pendencia sem destino existe para guardar.
const CAMPOS_EFEMEROS = ['pendentes', 'reaberto_por', 'em_voo'];

// Teto de tentativas de reprovação consecutiva. Na terceira, `exigir` do upstream
// reaberto recusa com exit 2 mandando subir a decisão ao usuário. Constante
// nomeada, sem env (Q3 do design).
const TETO_TENTATIVAS = 3;

/**
 * Bloco anterior do estágio, pronto para ser fundido com o `--json` novo. Ao
 * fechar com status terminal-positivo, remove os `CAMPOS_EFEMEROS` que o bloco
 * anterior tinha e que o `--json` novo não repetiu — do contrário eles
 * atravessam a fusão feita no `marcar` (abaixo, em `estado[estagio] = ...`) e
 * sobrevivem à transição que deveriam ter fechado.
 */
function baseParaFundir(estagio, blocoAnterior, statusNovo, extra) {
  if (!blocoAnterior) return blocoAnterior;
  if (!estaFechado(estagio, { status: statusNovo })) return blocoAnterior;
  const base = { ...blocoAnterior };
  for (const campo of CAMPOS_EFEMEROS) {
    if (!(campo in extra)) delete base[campo];
  }
  return base;
}

// ---------------------------------------------------------------- pendencia com destino (#449)
//
// Uma pendencia gravada em `pendentes` nao some em silencio: para o estagio fechar
// `ok`/`aprovado`, cada uma precisa de um destino em `destinos` — resolvida (com
// `evidencia`), plantada (com `ref`) ou descartada (com `motivo`). Casa pelo TEXTO
// exato da pendencia (as `pendentes` continuam strings, nenhum estado migra).

// Os sete estagios do fluxo, na ordem. Lista fixa de proposito: um arquivo de estado
// pode ter chave que nao e estagio (ex.: `revisar_historico_1_23_0`).
const ESTAGIOS_DO_FLUXO = ['arqueologia', 'design', 'plano', 'executar', 'revisar', 'verificar', 'fechar'];

// Formas aceitas de `ref` de uma pendencia `plantada`: `#<n>`, URL de issue do GitHub
// ou `ideia:<id>`. A terceira copia o `RE_ID` de scripts/ideias.cjs:101 (o modulo nao
// exporta nada, e um `require` o executaria). O id nao e conferido contra o
// ideias.jsonl, que mora fora do repositorio: o formato e a trava.
const REF_PLANTADA = [
  /^#[1-9][0-9]*$/,
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/[1-9][0-9]*$/,
  /^ideia:[a-z0-9]+(?:-[a-z0-9]+)*$/,
];
const CAMPO_DO_DESTINO = { resolvida: 'evidencia', plantada: 'ref', descartada: 'motivo' };

function ehObjetoSimples(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/** Valida um item de `destinos`. Devolve o motivo da recusa ou null. */
function validarDestino(d, universo) {
  if (!ehObjetoSimples(d)) return `item de 'destinos' nao e objeto: ${JSON.stringify(d)}`;
  if (typeof d.pendente !== 'string' || !universo.includes(d.pendente)) {
    return `'pendente' nao casa com nenhuma pendencia do bloco: ${JSON.stringify(d.pendente)}`;
  }
  if (typeof d.destino !== 'string' || !Object.prototype.hasOwnProperty.call(CAMPO_DO_DESTINO, d.destino)) {
    return `'destino' invalido em ${JSON.stringify(d.pendente)}: ${JSON.stringify(d.destino)} — use resolvida|plantada|descartada`;
  }
  const campo = CAMPO_DO_DESTINO[d.destino];
  const valor = typeof d[campo] === 'string' ? d[campo].trim() : '';
  const valido = d.destino === 'plantada' ? REF_PLANTADA.some((re) => re.test(valor)) : valor !== '';
  if (!valido) {
    const forma = d.destino === 'plantada' ? ' no formato #<n>, URL de issue do GitHub ou ideia:<id>' : ' nao vazio';
    return `destino '${d.destino}' de ${JSON.stringify(d.pendente)} exige '${campo}'${forma} (recebido: ${JSON.stringify(d[campo])})`;
  }
  return null;
}

/**
 * Concilia `pendentes` e `destinos` do `--json` de um `marcar` com o bloco anterior.
 * Funcao pura: devolve `{ recusa }` (o chamador imprime e sai 2) e, quando passa,
 * pode reescrever `extra.destinos`/`extra.pendentes` com o resultado acumulado.
 */
function reconciliarPendencias(estagio, anterior, extra, status) {
  const temPend = Object.prototype.hasOwnProperty.call(extra, 'pendentes');
  const temDest = Object.prototype.hasOwnProperty.call(extra, 'destinos');
  if (temPend && !(Array.isArray(extra.pendentes) && extra.pendentes.every((p) => typeof p === 'string'))) {
    return { recusa: "RECUSADO: 'pendentes' tem de ser uma lista de textos." };
  }
  if (temDest && !(Array.isArray(extra.destinos) && extra.destinos.every(ehObjetoSimples))) {
    return { recusa: "RECUSADO: 'destinos' tem de ser uma lista de objetos {pendente, destino, evidencia|ref|motivo}." };
  }
  const ant = ehObjetoSimples(anterior) ? anterior : {};
  const antPend = Array.isArray(ant.pendentes) ? ant.pendentes.filter((p) => typeof p === 'string') : [];
  const antDest = Array.isArray(ant.destinos) ? ant.destinos.filter(ehObjetoSimples) : [];
  const novasPend = temPend ? extra.pendentes : [];
  const novosDest = temDest ? extra.destinos : [];
  const universo = [...new Set([...antPend, ...novasPend, ...antDest.map((d) => d.pendente)])];
  for (const d of novosDest) {
    const erro = validarDestino(d, universo);
    if (erro) return { recusa: `RECUSADO: ${erro}` };
  }
  // `acum`: destinos do bloco anterior mais os do --json, o mais novo por `pendente`
  // vence (a fusao do `marcar` e rasa e substituiria a lista inteira).
  // Pendencia relistada no --json perde o destino do bloco anterior (volta a ser
  // pendente), a menos que o MESMO --json traga destino novo para ela.
  const relistadas = [...new Set(novasPend)].filter((p) => (
    antDest.some((d) => d.pendente === p && destinoValido(d)) && !novosDest.some((d) => d.pendente === p)
  ));
  const porPendente = new Map();
  for (const d of [...antDest.filter((x) => !relistadas.includes(x.pendente)), ...novosDest]) porPendente.set(d.pendente, d);
  const acum = [...porPendente.values()];
  // O D3 usa o MESMO predicado que decide hoje se `pendentes` e apagado no `ok`.
  const terminal = estaFechado(estagio, { status });
  const uniao = [...new Set([...antPend, ...novasPend])];
  const faltam = terminal ? semDestino(uniao, acum) : [];
  if (faltam.length) {
    return {
      recusa: [
        `RECUSADO: '${estagio}' nao fecha '${status}' com pendencia sem destino (${faltam.length}):`,
        ...faltam.map((p) => `  - ${p}`),
        `Grave o destino de cada uma: --json '{"destinos":[{"pendente":"<texto exato>","destino":"resolvida","evidencia":"..."}]}'`,
        '(resolvida exige evidencia; plantada exige ref: #<n>, URL de issue ou ideia:<id>; descartada exige motivo)',
      ].join('\n'),
    };
  }
  if (acum.length || relistadas.length) extra.destinos = acum;
  if (terminal) {
    delete extra.pendentes;
    return {};
  }
  // Status nao terminal (D5): `pendentes` e o universo menos as destinadas. Uma
  // pendencia anterior que o --json deixou de fora continua pendente (so um destino a
  // tira) e o stderr diz qual foi. Fluxo sem pendencia nao ganha o campo.
  const pendNovas = temPend ? extra.pendentes : null;
  const persistem = semDestino(uniao, acum);
  const avisos = [];
  if (pendNovas !== null) {
    const omitidas = semDestino(antPend.filter((p) => !pendNovas.includes(p)), acum);
    if (omitidas.length) {
      avisos.push([
        `aviso: '${estagio}': pendencia(s) anterior(es) sem destino ficou(aram) fora do --json e continua(m) pendente(s):`,
        ...omitidas.map((p) => `  - ${p}`),
      ].join('\n'));
    }
  }
  if (relistadas.length) {
    avisos.push([
      `aviso: '${estagio}': pendencia relistada perde o destino anterior:`,
      ...relistadas.map((p) => `  - ${p}`),
    ].join('\n'));
  }
  if (Array.isArray(ant.pendentes) || temPend) extra.pendentes = persistem;
  return avisos.length ? { aviso: avisos.join('\n') } : {};
}

/** Destino que passa em `validarDestino` (campo certo, texto nao vazio). Bloco editado a mao pode trazer lixo. */
function destinoValido(d) {
  return validarDestino(d, [ehObjetoSimples(d) ? d.pendente : null]) === null;
}

/** Pendencias da lista sem destino VALIDO em `destinos[].pendente`. */
function semDestino(pendentes, destinos) {
  const destinadas = new Set(destinos.filter(destinoValido).map((d) => d.pendente));
  return pendentes.filter((p) => !destinadas.has(p));
}

/**
 * Pendencias de um bloco de estagio que nao tem destino. Ignora bloco ausente e
 * `pendentes` que nao e lista (arquivo editado a mao). Definicao unica de "orfa",
 * usada pelo `exigir --estagio fechar` e pelo `deixado`.
 */
function orfasDoBloco(estagio, bloco) {
  if (!ehObjetoSimples(bloco) || !Array.isArray(bloco.pendentes)) return [];
  const destinos = Array.isArray(bloco.destinos) ? bloco.destinos.filter(ehObjetoSimples) : [];
  return semDestino(bloco.pendentes.filter((p) => typeof p === 'string'), destinos).map((pendente) => ({ estagio, pendente }));
}

/** Texto numa linha so: quebra de linha e espaco repetido viram um espaco. */
function umaLinha(x) {
  return String(x === undefined || x === null ? '' : x).replace(/\s+/g, ' ').trim();
}

/** Linhas markdown do `deixado` para um bloco: destinos na ordem gravada, depois as orfas. */
function itensDeixados(estagio, bloco) {
  if (!ehObjetoSimples(bloco)) return [];
  const destinos = Array.isArray(bloco.destinos) ? bloco.destinos.filter(ehObjetoSimples) : [];
  const linhas = destinos
    .filter(destinoValido)
    .map((d) => `- ${estagio}: ${umaLinha(d.pendente)} → ${d.destino}: ${umaLinha(d[CAMPO_DO_DESTINO[d.destino]])}`);
  const orfas = orfasDoBloco(estagio, bloco).map((o) => `- ${estagio}: ${umaLinha(o.pendente)} → (sem destino)`);
  return [...linhas, ...orfas];
}

function hoje() {
  // Relógio LOCAL. toISOString() é UTC e já gravou data no futuro neste repo.
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Converte caminho absoluto em forma de ~ quando em pasta pessoal.
 * Substitui o prefixo os.homedir() por ~ e normaliza separadores para /.
 * Caminho fora da pasta pessoal volta como veio, só com / normalizado.
 */
function caminhoComTil(caminho) {
  if (!caminho || typeof caminho !== 'string') return caminho;
  const home = os.homedir();
  const caminhoNormalizado = caminho.replace(/\\/g, '/');
  const homeNormalizado = home.replace(/\\/g, '/');
  // A comparacao ignora caixa, como `transcritoEmPastaDeSessaoReal`: o
  // Windows entrega o disco e o usuario em caixa inconsistente (`c:/Users`
  // via Git Bash), e o D14 aceita esse transcrito — gravar o caminho cru
  // nesse caso vazaria a pasta pessoal que a #340 esconde.
  const caminhoComparavel = caminhoNormalizado.toLowerCase();
  const homeComparavel = homeNormalizado.toLowerCase();
  if (caminhoComparavel.startsWith(homeComparavel + '/')) {
    return '~' + caminhoNormalizado.substring(homeNormalizado.length);
  }
  if (caminhoComparavel === homeComparavel) {
    return '~';
  }
  return caminhoNormalizado;
}

/**
 * Valida slug para impedir path traversal e escapes para fora de DIR_ESTADO.
 * RECUSA explicitamente (lança erro) quando o slug é vazio ou contém `/`, `\`, `..`,
 * `*` ou `?`. Os dois curingas porque o `conferir-fluxo creep` monta glob de isenção
 * com o slug (`portoes/*<slug>.md`, `varredura/<slug>.txt`): slug `x*` alargaria a
 * isenção a arquivos de outro fluxo (#373).
 * Recusa é erro de quem chamou, e corrigir por baixo esconde o defeito.
 */
function validarSlug(slug) {
  if (!slug || typeof slug !== 'string' || slug.trim() === '') {
    throw new Error('slug vazio ou inválido');
  }
  if (slug.includes('/') || slug.includes('\\') || slug.includes('..')) {
    throw new Error(`slug inválido: contém caracteres proibidos (/, \\, ou ..) — ${slug}`);
  }
  if (slug.includes('*') || slug.includes('?')) {
    throw new Error(`slug inválido: contém curinga de glob (* ou ?) — ${slug}`);
  }
}

function caminho(slug) {
  validarSlug(slug);
  return path.join(DIR_ESTADO, `${slug}.json`);
}


// Base da mescla (#545): o que ESTE processo leu do arquivo do fluxo, por slug. A
// primeira leitura vale; as seguintes no mesmo processo não trocam a base. Cópia
// própria (parse separado), para o comando mutar o objeto lido sem mexer na base.
const basesDoFluxo = new Map();

function ler(slug) {
  const p = caminho(slug);
  if (!fs.existsSync(p)) return null;
  const bruto = fs.readFileSync(p, 'utf8');
  if (!basesDoFluxo.has(slug)) basesDoFluxo.set(slug, JSON.parse(bruto));
  return JSON.parse(bruto);
}

// Trava única por fluxo (#545, D1): `.<slug>.lock`, a mesma para veredito,
// registrar-flake, decidir e toda gravação. Slugs com a trava segurada por este
// processo: entrar de novo só roda a função (a trava é de quem abriu).
const travasDoFluxo = new Set();

function comTravaDoFluxo(slug, fn) {
  if (travasDoFluxo.has(slug)) return fn();
  fs.mkdirSync(DIR_ESTADO, { recursive: true });
  const trava = new Trava(path.join(DIR_ESTADO, '.' + slug + '.lock'));
  trava.entrar();
  travasDoFluxo.add(slug);
  // `process.exit` dentro de `fn` (ex.: a recusa do destinar) não desfaz o finally:
  // a trava sai do disco pelo evento `exit`, para não deixar `.<slug>.lock` vivo que a
  // chamada seguinte teria de quebrar com aviso de trava órfã (#545, D2 emendado).
  const soltar = () => {
    if (!travasDoFluxo.has(slug)) return;
    travasDoFluxo.delete(slug);
    trava.sair();
  };
  process.on('exit', soltar);
  try {
    return fn();
  } finally {
    process.removeListener('exit', soltar);
    soltar();
  }
}

// Costura de teste (#545, D3): com RFM_ESTADO_PAUSA_GRAVAR_MS inteiro positivo, o comando
// dorme logo depois de ler o estado, antes de gravar. Nos comandos que travam o comando
// inteiro (TRAVA_NO_COMANDO) a pausa cai DENTRO da trava; nos outros, fora dela. Escreve
// `pausa-gravar: <slug>` em stderr antes de dormir, para a bateria saber que a leitura
// já aconteceu e só então disparar os concorrentes. Sem a variável, não faz nada.
function pausaDeTeste(slug) {
  const v = process.env.RFM_ESTADO_PAUSA_GRAVAR_MS;
  if (!/^[1-9][0-9]*$/.test(v || '')) return;
  process.stderr.write(`pausa-gravar: ${slug}\n`);
  sleepSync(Number(v));
}

// Mescla em três vias por campo (#545, D2). Pura. Chave de topo que `meu` não mudou
// (igual à base) fica com `vivo`; a que mudou, inclusive removida, fica com `meu`.
// Quando base, meu e vivo são objetos, desce um nível: é o caso de dois processos
// mexendo em campos diferentes do mesmo estágio (`revisar.vereditos` e `revisar.status`).
// Conflito (#545, emenda D2 da 2ª revisão): campo que este processo mudou e que outro
// processo também mudou, para outro valor, desde a leitura. Pura. Devolve os caminhos
// ('chave' ou 'estagio.campo'). Com conflito, a mescla não escolhe vencedor: o comando
// recusa sem gravar, e rodar de novo lê o que o outro gravou (uma pendência nova passa
// a ser cobrada pelo fechamento, em vez de sumir).
function conflitosDaMescla(base, meu, vivo) {
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ehObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const achados = [];
  for (const k of new Set([...Object.keys(base), ...Object.keys(meu), ...Object.keys(vivo)])) {
    const b = base[k];
    const m = meu[k];
    const v = vivo[k];
    if (igual(m, b) || igual(v, b) || igual(m, v)) continue;
    if (ehObjeto(b) && ehObjeto(m) && ehObjeto(v)) {
      for (const c of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(v)])) {
        if (!igual(m[c], b[c]) && !igual(v[c], b[c]) && !igual(m[c], v[c])) achados.push(`${k}.${c}`);
      }
    } else {
      achados.push(k);
    }
  }
  return achados;
}

function mesclarEstado(base, meu, vivo) {
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ehObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const mesclarCampos = (b, m, v) => {
    const saida = {};
    for (const f of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(v)])) {
      const r = igual(m[f], b[f]) ? v[f] : m[f];
      if (r !== undefined) saida[f] = r;
    }
    return saida;
  };
  const saida = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(meu), ...Object.keys(vivo)])) {
    const b = base[k];
    const m = meu[k];
    const v = vivo[k];
    let r;
    if (igual(m, b)) r = v;
    else if (ehObjeto(b) && ehObjeto(m) && ehObjeto(v)) r = mesclarCampos(b, m, v);
    else r = m;
    if (r !== undefined) saida[k] = r;
  }
  return saida;
}

// Grava `estado` no arquivo do fluxo. Sempre sob a trava única (ou a que este
// processo já segura). Dentro dela, relê o arquivo vivo e mescla com a base.
function gravar(slug, estado) {
  if (travasDoFluxo.has(slug)) return gravarDentro(slug, estado);
  comTravaDoFluxo(slug, () => gravarDentro(slug, estado));
}

function gravarDentro(slug, estado) {
  const p = caminho(slug);
  const vivo = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  const base = basesDoFluxo.has(slug) ? basesDoFluxo.get(slug) : vivo;
  const conflitos = vivo === null ? [] : conflitosDaMescla(base, estado, vivo);
  if (conflitos.length > 0) {
    console.error(
      `RECUSADO: outro processo gravou ${conflitos.join(', ')} no fluxo ${slug} enquanto este comando validava. ` +
        'Nada foi gravado: rode o comando de novo, que ele le o estado atual.'
    );
    process.exit(2);
  }
  const final = vivo === null ? estado : mesclarEstado(base, estado, vivo);
  const texto = `${JSON.stringify(final, null, 2)}\n`;
  fs.mkdirSync(DIR_ESTADO, { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, texto, 'utf8');
  // atômico: estado truncado é pior que ausente. No Windows o rename recusa (EPERM/EACCES/EBUSY)
  // enquanto um leitor, que lê sem a trava, está com o arquivo aberto: tenta de novo por até ~2 s.
  for (let tentativa = 0; ; tentativa++) {
    try {
      fs.renameSync(tmp, p);
      break;
    } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || tentativa >= 40) throw e;
      sleepSync(50);
    }
  }
  basesDoFluxo.set(slug, JSON.parse(texto));
}

function novo(slug, titulo) {
  return {
    slug,
    titulo: titulo || slug,
    criado_em: hoje(),
    arqueologia: { status: 'pendente' },
    design: { status: 'pendente' },
    plano: { status: 'pendente' },
    executar: { status: 'pendente' },
    revisar: { status: 'pendente' },
    verificar: { status: 'pendente' },
    fechar: { status: 'pendente' },
  };
}

/** Imprime o bloco do último estágio reprovado quando ele é o motivo do próximo passo.
 *  Usado como ponto único de mutação: remover ou neutralizar esta chamada tira a feature. */
function imprimirReprovado(estado, estagio_reprovador) {
  const bloco = estado[estagio_reprovador];
  if (!bloco) return;
  // Imprime criterio, comando, saida e faltou do --json da reprovação
  if (bloco.criterio) console.log(`criterio: ${bloco.criterio}`);
  if (bloco.comando) console.log(`comando: ${bloco.comando}`);
  if (bloco.saida) console.log(`saida: ${bloco.saida}`);
  if (bloco.faltou) console.log(`faltou: ${bloco.faltou}`);
}

/** O primeiro estágio de execução ainda não fechado. É a definição de retomada. */
function proximo(estado) {
  // Registro só de `leve` não é fluxo: sem bloco de estágio nenhum, `proximo` daria
  // 'design' e listar/concluido/resolver o leriam como trabalho aberto. Aqui é o
  // ponto único que os três usam — por isso a correção mora nele.
  if (soLeve(estado)) return null;
  // `arqueologia` fica FORA desta lista: se entrasse, todo projeto sem mapa
  // ficaria eternamente com "proximo: arqueologia", e o estagio opcional viraria
  // obrigatorio pela porta dos fundos.
  for (const e of ['design', 'plano', ...EXECUCAO]) {
    if (!estaFechado(e, estado[e])) return e;
  }
  return null;
}

/** Encontra o estágio de execução que foi reaberto por reprovação. */
function estagio_reprovado_pendente(estado) {
  for (const e of EXECUCAO) {
    const bloco = estado[e] || {};
    if (bloco.reaberto_por) return e;
  }
  return null;
}

function faltando(estado, estagio) {
  return (PRE_REQUISITOS[estagio] || []).filter((r) => !estaFechado(r, estado[r]));
}

/** O upstream imediato de um estágio — para reprovação, é o primeiro estágio de EXECUÇÃO.
 *  Quando um estágio de execução é reprovado, o trabalho volta ao início da fase de execução
 *  para ser refeit o. Para estágios de decisão (design, plano), não há upstream a reabrir. */
function upstreamImediato(estagio) {
  // Só há upstream para estágios de execução
  if (!EXECUCAO.includes(estagio)) return null;
  // O upstream é sempre executar (o primeiro de execução)
  return 'executar';
}

/** Rebaixa o upstream imediato para `parcial` quando um estágio é reprovado. */
function rebaixarUpstream(estado, estagio) {
  const upstream = upstreamImediato(estagio);
  if (!upstream) return null; // sem upstream, nada a rebaixar

  // Rebaixar o upstream para parcial com rastro de quem reprovou
  const bloco_upstream = estado[upstream] || {};
  estado[upstream] = {
    ...bloco_upstream,
    status: 'parcial',
    reaberto_por: {
      estagio: estagio,
      data: hoje(),
    },
    // Volta do laco: soma 1 a cada reabertura e NENHUM `ok` apaga (fora de
    // CAMPOS_EFEMEROS). `tentativas` nao serve de volta: o `ok` a zera.
    reaberturas: (bloco_upstream.reaberturas || 0) + 1,
    em: hoje(),
  };

  return upstream;
}

/** Flake terminal: o mesmo (tarefa + gate) gravado na volta atual E na anterior. */
function flakyTerminal(estado) {
  const flakes = (estado.executar && estado.executar.flakes) || [];
  const volta = (estado.executar && estado.executar.reaberturas) || 0;
  return flakes.find((f) => f.voltas.includes(volta) && f.voltas.includes(volta - 1)) || null;
}

// ---------------------------------------- backstop de mutação no revisar (Issue #4)
//
// Problema: em 2026-08-13, um revisor mutou `gerar_updater_projeto.py` direto no
// diretório principal, o `gate-worktree.cjs` bloqueou o `git checkout --` do
// revert — corretamente, pela letra da trava — e ele desfez por fora do git,
// sem rastro auditável. A trava de worktree estava certa; o caminho de proteção
// no REVISAR é que não existia.
//
// Solução: capturar instantâneo (HEAD + caminhos sujos) quando `exigir revisar`
// roda, e comparar quando `marcar revisar ok` roda. Duas recusas distintas:
//   1. HEAD mexeu — qualquer movimento reprova, porque muda a base do diff
//   2. Caminho sujo NOVO — apareceu depois, não estava no instantâneo
//
// Sujeira pré-existente é legítima e não recusa — usuário pode ter outro
// trabalho em andamento no mesmo clone.
//
// DOIS defeitos que a primeira versão desta trava tinha, e que a bateria dela
// não pegava. Ficam registrados porque os dois são armadilha de fixture, não
// de código:
//
//   1. `statusOutput.trim()` antes do `split` comia o espaço inicial da
//      PRIMEIRA linha. Porcelain de arquivo rastreado e modificado vem como
//      ` M caminho` — com espaço na frente —, então `substring(3)` cortava um
//      caractere a mais e `docs/...` virava `ocs/...`. Só na primeira linha, e
//      só para arquivo rastreado: untracked vem `?? caminho`, sem espaço
//      inicial, e o fixture só tinha untracked. Pior que a mensagem errada: o
//      MESMO arquivo produzia chave diferente conforme a posição na saída, o
//      que gera falso positivo sozinho.
//
//   2. O `exigir` capturava o instantâneo e logo depois `gravar()` escrevia o
//      próprio instantâneo no arquivo de estado — que é VERSIONADO neste repo.
//      Resultado: o arquivo de estado ficava sujo DEPOIS do instantâneo, e o
//      `marcar ok` seguinte o via como caminho novo e recusava o caminho feliz,
//      sempre. O fixture não pegou porque nunca commitava o estado: lá o
//      arquivo já estava sujo (untracked) antes do instantâneo, e portanto
//      dentro dele. A bookkeeping da própria trava não pode ser evidência
//      contra o revisor, então ela sai dos dois conjuntos.

/** Caminhos que a própria trava suja, e que por isso não contam como mutação. */
function caminhosDaPropriaTrava(slug) {
  const rel = path.relative(RAIZ, path.join(DIR_ESTADO, `${slug}.json`));
  return new Set([rel.replace(/\\/g, '/')]);
}

/** Caminhos sujos do repo, normalizados. Sem `.trim()` no bloco: ver defeito 1. */
function caminhosSujos() {
  const saida = execFileSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', 'status', '--porcelain'], { cwd: RAIZ, encoding: 'utf8' });
  return saida
    .split(/\r?\n/)
    .filter((linha) => linha.length > 0)
    .map((linha) => {
      const partes = linha.substring(3).split(' -> ');
      const caminho = partes.length > 1 ? partes[1] : partes[0];
      return caminho.replace(/\\/g, '/');
    })
    .sort();
}

/**
 * D1/D2 (#567): arquivos de CÓDIGO que mudaram depois de `head` (o HEAD gravado no
 * `verificar ok`, ou o do instantâneo do `revisar`). Com `origin/<padrão>`, compara por
 * arquivo a mudança DA BRANCH antes e depois (`git patch-id`, que ignora deslocamento de
 * linha): `merge-base(head)..head` contra `merge-base(HEAD)..HEAD`. Trazer a padrão não
 * acusa nem quando ela mexe no mesmo arquivo; apagar ou reverter o que a branch tinha
 * acusa. Sem a padrão (repo só local), vale `head..HEAD`. Somam-se os rastreados sujos.
 * "Código" é o que o `creep` não isenta (`globsIsentos`), e o estado de qualquer slug
 * também fica fora: é rastro de fluxo, nunca entrega. Erro do git (o `head` não existe
 * mais) devolve lista vazia com aviso — a trava não tranca por falta de dado (D5).
 * #714: `alvo` é o commit contra o qual se compara `head` (o HEAD, ou a ponta do PR
 * mergeado quando o HEAD é uma branch nova da padrão). Só o HEAD tem árvore suja.
 */
function arquivosDeCodigoDesde(head, slug, estado, alvo = 'HEAD') {
  let globsIsentos, globMatches;
  try {
    ({ globsIsentos, globMatches } = require('./conferir-fluxo.cjs'));
  } catch (e) {
    console.error(`aviso: não consegui carregar as isenções do creep (${e.message}); a trava de código não rodou.`);
    return [];
  }
  // `maxBuffer` largo: com o 1 MiB padrão, o diff de arquivo grande estourava e o
  // arquivo passava como "não mudou" (revisão 3, achado 1).
  // O git roda da raiz do repositório: com `RAIZ` numa subpasta, `ls-tree` e o pathspec
  // liam os nomes relativos ao cwd e o `--name-only` os devolvia relativos à raiz. O
  // prefixo da subpasta sai no fim, para casar com as isenções (relativas a `RAIZ`).
  const topo = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--show-toplevel', '--show-prefix'], { cwd: RAIZ, encoding: 'utf8' });
  const [raizRepo, prefixo] = topo.status === 0 ? topo.stdout.split(/\r?\n/) : [RAIZ, ''];
  const git = (args, input) => spawnSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', ...args], { cwd: raizRepo, encoding: 'utf8', input, maxBuffer: 1024 * 1024 * 1024 });
  const nomes = (txt) => txt.split('\0').map((f) => f.replace(/\\/g, '/')).filter((f) => f.length > 0);
  const literal = (f) => `:(top,literal)${f}`;
  // `--no-renames`: renomeação vira apagado + criado, e o nome antigo (que pode não ser
  // isento) não some atrás do novo.
  const r = git(['diff', '--no-renames', '--name-only', '-z', head, alvo]);
  if (r.status !== 0) {
    console.error(`aviso: não consegui ler o diff desde o verificar (${head}); a trava de código não rodou.`);
    return [];
  }
  let mudados = nomes(r.stdout);
  const padrao = `origin/${branchPadrao(RAIZ)}`;
  const mbAntes = git(['merge-base', head, padrao]);
  const mbAgora = git(['merge-base', alvo, padrao]);
  if (mbAntes.status === 0 && mbAgora.status === 0) {
    const antes = [mbAntes.stdout.trim(), head];
    const agora = [mbAgora.stdout.trim(), alvo];
    // Impressão da mudança da branch num arquivo; '' quando a branch não o muda. `-U0`:
    // sem contexto, a linha da padrão vizinha à da branch não entra no hash. `--verbatim`:
    // indentação conta (o `--stable` a descartava). Erro do git vale como mudança: um
    // arquivo sem impressão não pode passar por igual.
    const impressao = ([a, b], f) => {
      const d = git(['diff', '--no-renames', '-U0', '--binary', a, b, '--', literal(f)]);
      if (d.status !== 0 || d.error) return `erro ${Math.random()}`;
      if (!d.stdout) return '';
      const p = git(['patch-id', '--verbatim'], d.stdout);
      if (p.status !== 0 || p.error) return `erro ${Math.random()}`;
      return (p.stdout || '').split(' ')[0];
    };
    // Modo e blob do arquivo numa árvore; '' quando ele não existe nela.
    const entrada = (arvore, f) => {
      const t = git(['ls-tree', '-z', '--full-tree', arvore, '--', literal(f)]);
      return t.status === 0 ? t.stdout.split('\t')[0] : `erro ${Math.random()}`;
    };
    const dAntes = git(['diff', '--no-renames', '--name-only', '-z', ...antes]);
    const dAgora = git(['diff', '--no-renames', '--name-only', '-z', ...agora]);
    // Sem as listas de candidatos, fica a lista de `head..HEAD` inteira: erro não esvazia.
    if (dAntes.status === 0 && dAgora.status === 0) {
      const candidatos = new Set([...nomes(dAntes.stdout), ...nomes(dAgora.stdout)]);
      // Conteúdo igual ao verificado não mudou, qualquer que seja o caminho até ele (squash
      // na padrão, conflito de versão resolvido para o valor da branch). Com a padrão
      // parada, não há ruído dela a filtrar e o conteúdo diferente basta: a impressão sem
      // contexto não vê a mesma linha mudada de lugar.
      const padraoParada = antes[0] === agora[0];
      mudados = [...candidatos].filter((f) => entrada(head, f) !== entrada(alvo, f)
        && (padraoParada || impressao(antes, f) !== impressao(agora, f)));
    }
  }
  // `-z`: nome com espaço sai cru, sem as aspas do porcelain v1 que furavam o glob de
  // isenção; na renomeação o nome novo vem primeiro e o antigo no campo seguinte.
  // #714: árvore suja é do HEAD; a ponta de um PR mergeado não tem árvore de trabalho.
  const st = alvo === 'HEAD' ? git(['status', '--porcelain', '-z', '--no-renames']) : { status: 1, stdout: '' };
  const sujos = [];
  if (st.status === 0) {
    const campos = st.stdout.split('\0');
    for (let i = 0; i < campos.length; i++) {
      const c = campos[i];
      if (c.length < 4) continue;
      if (/[RC]/.test(c.slice(0, 2))) i++;
      if (!c.startsWith('??')) sujos.push(c.slice(3).replace(/\\/g, '/'));
    }
  }
  const relativo = (abs) => path.relative(RAIZ, path.resolve(RAIZ, abs)).split(path.sep).join('/');
  const isentos = globsIsentos({
    slug,
    design: relativo(docDoEstagio('design', slug, estado)),
    plano: relativo(docDoEstagio('planos', slug, estado)),
    globsDoPlano: [],
  });
  const relativoARaiz = (f) => (prefixo && f.startsWith(prefixo) ? f.slice(prefixo.length) : f);
  return [...new Set([...mudados, ...sujos].map(relativoARaiz))]
    .sort()
    .filter((f) => !globMatches(f, 'docs/rainforest/estado/*.json') && !isentos.some((g) => globMatches(f, g)));
}

/**
 * #714 (D1 da rodada 13): contra o que o `marcar fechar ok` mede o código verificado.
 * Na branch do fluxo o HEAD contém o `verificar.head`, e a medida é a de sempre ('HEAD').
 * Numa branch nova da padrão (depois do squash do PR), o HEAD não contém o verificado:
 * a medida passa a ser a ponta do PR mergeado, lida do `gh pr view` e só com `state`
 * MERGED. Sem `pr` numérico, ou com o PR não mergeado, a medida volta a ser a de sempre
 * ('HEAD', como na base; é o caso da branch do fluxo rebaseada depois do `verificar`), e
 * sem o `gh` não se chama nada. Devolve 'HEAD', o SHA da ponta, ou `{ ambiente }`
 * quando o `gh` não respondeu (o chamador sai 69, não 2).
 */
function alvoDoFechar(estado, extra, head) {
  const ancestral = spawnSync(caminhoExecutavel('git'), ['merge-base', '--is-ancestor', head, 'HEAD'], { cwd: RAIZ, encoding: 'utf8' });
  // Só `1` diz "não é ancestral". Erro do git segue como antes: `arquivosDeCodigoDesde`
  // já avisa e não tranca.
  if (ancestral.status !== 1) return 'HEAD';
  const pr = extra && extra.pr !== undefined ? extra.pr : (estado.fechar && estado.fechar.pr);
  const prNum = pr === undefined || pr === null || pr === '' ? null : String(pr);
  // Sem PR numérico não há o que medir na ponta: o `gh` não é chamado.
  if (prNum === null || !/^\d+$/.test(prNum)) return 'HEAD';
  // `executar` (não `caminhoExecutavel`): no Windows só o `resolverExecutavel` respeita a
  // ordem do PATH e acha `gh.cmd`; e o `pr` já é só dígitos, então o `shell` do `.cmd`
  // não carrega dado.
  const g = executar('gh', ['pr', 'view', prNum, '--json', 'state,headRefOid'], { cwd: RAIZ });
  if (g.error || g.status !== 0) {
    return { ambiente: `gh pr view ${prNum} não respondeu (${g.error ? g.error.message : `saída ${g.status}`}). Sem o gh e a rede, não dá para medir o código mergeado.` };
  }
  let j = null;
  try { j = JSON.parse(g.stdout || ''); } catch (e) { j = null; }
  if (!j || typeof j !== 'object') return { ambiente: `gh pr view ${prNum} devolveu JSON ilegível.` };
  if (j.state !== 'MERGED') return 'HEAD';
  const oid = String(j.headRefOid || '');
  if (!/^[0-9a-f]{40,64}$/i.test(oid)) return { ambiente: `gh pr view ${prNum} não trouxe um headRefOid válido.` };
  const temCommit = () => spawnSync(caminhoExecutavel('git'), ['cat-file', '-e', `${oid}^{commit}`], { cwd: RAIZ, encoding: 'utf8' }).status === 0;
  if (!temCommit()) {
    spawnSync(caminhoExecutavel('git'), ['fetch', '-q', 'origin', `pull/${prNum}/head`], { cwd: RAIZ, encoding: 'utf8' });
    if (!temCommit()) return { ambiente: `a ponta do PR #${prNum} (${oid.slice(0, 12)}) não está no repositório, e o fetch não a trouxe.` };
  }
  return oid;
}

/**
 * A recusa da D1, uma só para os três pontos que a aplicam: `exigir fechar` e
 * `marcar fechar ok` contra o `verificar.head`, e `marcar verificar ok` contra o HEAD
 * do instantâneo do `revisar` (refazer só o `verificar` não pula a revisão). Devolve a
 * mensagem, ou `null` sem código mudado. `alvo` (#714) é o commit que mede o código
 * depois do `head`; o padrão é o HEAD.
 */
function recusaCodigoDepois(slug, estado, head, quem, etapa, alvo = 'HEAD') {
  const codigoDepois = arquivosDeCodigoDesde(head, slug, estado, alvo);
  if (codigoDepois.length) {
    return [
      `RECUSADO: '${etapa}' com código alterado depois do '${quem}'. Ele foi feito sobre um código anterior:`,
      ...codigoDepois.map((a) => `  ${a}`),
      'Reabra o executar e refaça revisar e verificar:',
      `  node scripts/estado.cjs reabrir --slug ${slug} --estagio executar --motivo "<o que mudou>"`,
    ].join('\n');
  }
  return null;
}

function capturarSnapshot() {
  try {
    return {
      head: execFileSync(caminhoExecutavel('git'), ['rev-parse', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim(),
      caminhos_sujos: caminhosSujos(),
    };
  } catch (err) {
    console.error(`erro ao capturar snapshot: ${err.message}`);
    process.exit(1);
  }
}

// S5 (revisao-bimestral-dez, D10): commit que toca SO o estado do proprio fluxo
// nao muda o codigo revisado, e nao invalida o snapshot. Erro do git: false.
function soEstadoDoFluxo(slug, de, ate) {
  try {
    // --no-renames: um rename para o JSON do estado lista também o caminho de origem.
    const saida = execFileSync(caminhoExecutavel('git'), ['diff', '--name-only', '--no-renames', de, ate], { cwd: RAIZ, encoding: 'utf8' });
    // O diff lista caminhos a partir da raiz do repo; RAIZ pode ser uma subpasta dele.
    const prefixo = execFileSync(caminhoExecutavel('git'), ['rev-parse', '--show-prefix'], { cwd: RAIZ, encoding: 'utf8' }).trim();
    const caminhos = saida.split(/\r?\n/).map((c) => c.trim().replace(/\\/g, '/')).filter(Boolean);
    const pastaEstado = path.relative(RAIZ, DIR_ESTADO).replace(/\\/g, '/');
    const proprio = `${prefixo}${pastaEstado}/${slug}.json`;
    return caminhos.length > 0 && caminhos.every((c) => c === proprio);
  } catch (_) {
    return false;
  }
}

function verificarMutacao(slug, snapshot_anterior) {
  if (!snapshot_anterior || typeof snapshot_anterior !== 'object') {
    // Instantâneo não existe: slug que fechou revisar sem ter passado pelo
    // exigir novo. Avise, mas não trave — retroativamente travar quebra trabalho
    // em andamento.
    console.warn(`aviso: instantâneo de revisar nao encontrado para ${slug}. Nao ha como provar ausencia de mutacao. Rode 'exigir --estagio revisar' antes de revisar.`);
    return null;
  }

  try {
    const head_agora = execFileSync(caminhoExecutavel('git'), ['rev-parse', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim();

    // Verificar se HEAD mudou
    if (head_agora !== snapshot_anterior.head && !soEstadoDoFluxo(slug, snapshot_anterior.head, head_agora)) {
      return `RECUSADO: HEAD mudou durante a revisao: ${snapshot_anterior.head} -> ${head_agora}.\n`
        + `A base do diff foi alterada. A revisao foi feita contra outra arvore e nao e mais valida.\n`
        + `Outra janela commitou, ou voce commitou sem querer no diretorio principal.\n`
        + `Rode 'exigir --estagio revisar' novamente para capturar o novo snapshot e revise novamente.`;
    }

    // Verificar se novos caminhos sujos apareceram
    const propria = caminhosDaPropriaTrava(slug);
    const sujos_antes = new Set(snapshot_anterior.caminhos_sujos || []);

    // A trava do estado e o .tmp da gravação (#545) existem por milissegundos enquanto outro
    // escritor grava; em repositório sem o .gitignore deste, o git status pode pegá-los.
    const pastaEstado = path.relative(RAIZ, DIR_ESTADO).replace(/\\/g, '/');
    const transitorio = (c) => c.startsWith(`${pastaEstado}/`) && /\.(lock|tmp)$/.test(c);
    const novos_sujos = caminhosSujos()
      .filter((c) => !sujos_antes.has(c) && !propria.has(c) && !transitorio(c));
    if (novos_sujos.length > 0) {
      return `RECUSADO: novos arquivos sujaram durante a revisao: ${novos_sujos.join(', ')}.\n`
        + `O repositorio foi mutado enquanto voce revisava. O revisor nao edita em lugar nenhum\n`
        + `muito menos no diretorio principal. Desfaca as mudancas e rode a revisao novamente.`;
    }

    return null;
  } catch (err) {
    console.error(`erro ao verificar mutacao: ${err.message}`);
    process.exit(1);
  }
}

// ----------------------------- contrato de veredito no revisar (D3, D6, D9)
//
// O veredito do `revisar` deixa de passar pelo relato de quem despacha: um
// hook `SubagentStop` grava `<estagio>.vereditos` direto da saida do revisor
// (subcomando `veredito`, ja integrado), e o `exigir --estagio revisar` zera
// essa janela a cada rodada nova (ja integrado). O que falta e o `marcar`
// cobrar a janela no fechamento:
//
//   - `ok` (Tarefa 5, D3/D6): so fecha se TODOS os vereditos da janela
//     disserem 'ok'. Janela vazia e janela com qualquer coisa fora de 'ok'
//     (inclui 'invalido' — D3, "sem a linha certa a revisao nao existe")
//     recusam igual.
//   - `reprovado` (Tarefa 6, D9): so fecha se ALGUM veredito 'reprovado' foi
//     gravado. Sem isso, quem despacha reabre o `executar` sem revisor
//     nenhum ter dito nada — falta de simetria com D3/D6.
//
// TRANSICAO (plano, "O que nao pode quebrar"): fluxo cujo `revisar` nao tem
// o campo `vereditos` — o `exigir revisar` que o armaria (Tarefa 4) rodou
// ANTES deste contrato — continua fechando sem a trava nova, so avisa em
// stderr. A trava vale quando `vereditos` existe (a janela foi armada).
// Mesmo desenho do backstop de mutacao acima: travar retroativo quebra
// trabalho em andamento.
//
// D11 — Tarefa 15 (emenda de 2026-09-23): achado da revisao independente —
// `exigir --estagio revisar` arma a janela (`vereditos: []`) mesmo com o
// toggle `contrato-veredito` desligado neste projeto, e o hook desligado
// nunca grava nela. Sem este helper, as duas travas abaixo recusariam pra
// sempre com uma mensagem que manda rodar um revisor que nao resolve nada.
// Com o toggle desligado, as duas tratam o fluxo como se nunca tivesse
// contrato — so avisam, igual a transicao acima.

/** Resolve o projeto do jeito que os outros usos de `ligado(..., { projeto })`
 *  resolvem (ver `hooks/veredito-revisor.cjs` e os `gate-*.cjs` que leem
 *  `cwdDoEvento`): a raiz do repositorio onde o trabalho acontece — aqui e
 *  `RAIZ` (comentario no topo deste arquivo), nunca a raiz do plugin. */
function contratoVereditoLigado() {
  try {
    const { ligado } = require(path.join(__dirname, '..', 'hooks', 'lib', 'config.cjs'));
    return ligado('contrato-veredito', { projeto: RAIZ });
  } catch (_) {
    return true; // config.cjs indisponivel: mesmo fail-safe de `ligado()` (erro = ligado)
  }
}

function avisarContextoAlto(estagio) {
  try {
    const { resolverConfig } = require(path.join(__dirname, '..', 'hooks', 'lib', 'config.cjs'));
    const { avisoDeContexto } = require(path.join(__dirname, 'lib', 'uso-contexto.cjs'));
    const { valores } = resolverConfig({ projeto: RAIZ });
    const aviso = avisoDeContexto(valores['contexto-alto-tokens'], estagio);
    if (aviso) console.error(aviso);
  } catch (_) {
    // Aviso nunca derruba o `exigir`; a lib dentro do try deixa de fora as caixas de bateria (D5).
  }
}

// -------------------------------------------- transcrito confirma o veredito (D12)
//
// Achado 2 da revisao de 2026-09-23: o subcomando `veredito` (mais abaixo)
// grava o que a linha de comando declarar — quem despacha continua podendo
// gravar 'ok' a mao, e o contrato volta a ser o relato dela. D12 fecha isso
// exigindo `--transcrito <caminho>` e conferindo TRES coisas nele, sem
// confiar em nenhuma delas vinda so do argumento:
//
//   1. o caminho fica DENTRO de uma pasta `subagents` (o formato real dos
//      transcritos de subagente, achado 3 do plano) — nao um arquivo
//      qualquer que alguem apontou;
//   2. o PRIMEIRO prompt do transcrito tem a linha `Slug: <slug>` do MESMO
//      slug que `--slug` declara (reaproveita `primeiro-prompt-jsonl.cjs`,
//      ja usado pelo hook para o mesmo fim);
//   3. a ULTIMA mensagem de texto do assistente, normalizada do mesmo jeito
//      que o hook normaliza (`extrair-veredito.cjs`), bate com o `--veredito`
//      declarado — inclusive 'invalido', que so confirma quando a ultima
//      linha do transcrito estiver FORA do vocabulario fechado.
//
// Forjar um veredito passa a exigir fabricar um transcrito inteiro dentro de
// `subagents/` — auditavel, ao contrario de um `--json` de uma linha.

/** Caminho tem `subagents` como diretorio pai IMEDIATO. Aceita `\` e `/`
 *  (Windows entrega caminho nativo com barra invertida) — normaliza antes de
 *  comparar, nunca conta barras cruas. */
function transcritoDentroDeSubagents(caminhoTranscrito) {
  const normalizado = String(caminhoTranscrito).replace(/\\/g, '/');
  const partes = normalizado.split('/').filter((p) => p !== '');
  return partes.length >= 2 && partes[partes.length - 2] === 'subagents';
}

/** @returns {boolean} true so quando o arquivo em `caminhoTranscrito` confirma,
 *  de verdade, que um revisor real deu ESTE `veredito` para ESTE `slug`. */
function transcritoConfirmaVeredito(caminhoTranscrito, slug, veredito) {
  if (typeof caminhoTranscrito !== 'string' || !caminhoTranscrito) return false;
  if (!fs.existsSync(caminhoTranscrito)) return false;
  if (!transcritoDentroDeSubagents(caminhoTranscrito)) return false;

  const prompt = primeiroPrompt(caminhoTranscrito);
  const slugDoTranscrito = extrairSlug(prompt);
  if (!slugDoTranscrito || slugDoTranscrito !== slug) return false;

  const mensagem = ultimaMensagemAssistente(caminhoTranscrito);
  if (typeof mensagem !== 'string') return false;

  const VOCAB_ULTIMA_LINHA = ['veredito: ok', 'veredito: reprovado'];
  const ultimaLinha = extrairUltimaLinha(mensagem);
  const vereditoDoTranscrito = validarVocabulario(ultimaLinha, VOCAB_ULTIMA_LINHA)
    ? (ultimaLinha === 'veredito: ok' ? 'ok' : 'reprovado')
    : 'invalido';

  if (vereditoDoTranscrito === veredito) return true;
  // D3 (lote 2): `invalido` também se confirma quando o relato do transcrito
  // tem ultima linha no vocabulario mas e incoerente com os achados da mesma
  // mensagem (mesmas regras do hook: incoerencia em hooks/lib/achados-revisor.cjs).
  // Sem isso o hook nunca gravaria invalido na segunda parada de uma incoerencia.
  if (veredito !== 'invalido' || vereditoDoTranscrito === 'invalido') return false;
  // Require preguicoso: as caixas das baterias copiam uma lista fixa de libs, e so este ramo usa a lib.
  const { contarAchados, incoerencia, preexistentesNoDiff, tirarMarcaPreexistente } = require(path.join(__dirname, '..', 'hooks', 'lib', 'achados-revisor.cjs'));
  // D3/D9 (lote 6): a mesma recusa da marca [preexistente] que o hook aplicou,
  // senao o `invalido` da segunda parada nao se confirma e nada e gravado.
  // O diff e o do cwd do hook (RFM_DIFF_CWD), que pode ser outro worktree.
  const recusadas = preexistentesNoDiff(mensagem, process.env.RFM_DIFF_CWD || RAIZ) || [];
  return incoerencia(vereditoDoTranscrito, contarAchados(tirarMarcaPreexistente(mensagem, recusadas))) !== null;
}

// -------------------------------------- transcrito na pasta real de sessao (D14)
//
// Emenda de 2026-09-24 (2a revisao reprovada): `transcritoConfirmaVeredito`
// confirma Slug e veredito NO CONTEUDO do arquivo, mas nao onde o arquivo
// mora — duas linhas de JSONL numa pasta `subagents` qualquer em `$TEMP`
// passavam. D14 fecha isso: o transcrito so vale se morar na pasta REAL de
// sessao do Claude Code (home do usuario, nao um caminho que a chamada
// inventa), com o nome exato que o `--agente-id` implica, e com um irmao
// `.meta.json` provando que o agente que gerou o transcrito era um revisor.
// Nao elimina forja — quem escreve no disco sempre pode fabricar os tres —
// so encarece: passa a exigir escrever ENTRE os transcritos reais, e o
// caminho gravado (`entrada.transcrito`, mais abaixo) deixa a forja visivel.

/** @returns {boolean} true so quando `caminhoTranscrito` mora sob
 *  `<config dir em uso>/projects/<projeto>/<sessao>/subagents/` (CLAUDE_CONFIG_DIR,
 *  ou `~/.claude` sem ela),
 *  nomeado exatamente `agent-<agenteId>.jsonl`, com o irmao
 *  `agent-<agenteId>.meta.json` de `agentType` 'revisor' ou
 *  'rainforest-mind:revisor'. Compara normalizado (barra e minusculo) —
 *  Windows entrega `\` e caixa inconsistente de drive/usuario — mas le o
 *  `.meta.json` pelo caminho ORIGINAL (resolvido, nao normalizado): o disco
 *  continua case-sensitive em Linux/macOS. */
function transcritoEmPastaDeSessaoReal(caminhoTranscrito, agenteId) {
  if (typeof caminhoTranscrito !== 'string' || !caminhoTranscrito) return false;
  if (typeof agenteId !== 'string' || !agenteId) return false;

  const absoluto = path.resolve(caminhoTranscrito);
  const normalizado = absoluto.replace(/\\/g, '/').toLowerCase();
  // Emenda de 2026-09-24 (3a revisao, impasse decidido pelo usuario): so a
  // config dir EM USO vale — CLAUDE_CONFIG_DIR, ou ~/.claude sem ela. Aceitar
  // qualquer ~/.claude-* deixava uma arvore inventada (~/.claude-x/) passar.
  const configDir = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  const configNormalizado = configDir.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!normalizado.startsWith(configNormalizado + '/')) return false;

  const resto = normalizado.slice(configNormalizado.length + 1).split('/').filter(Boolean);
  // esperado: [projects, <projeto>, <sessao>, subagents, agent-<id>.jsonl]
  if (resto.length !== 5) return false;
  const [projectsDir, , , subagentsDir, nomeArquivo] = resto;
  if (projectsDir !== 'projects') return false;
  if (subagentsDir !== 'subagents') return false;
  if (nomeArquivo !== `agent-${agenteId}.jsonl`.toLowerCase()) return false;

  const metaAbsoluto = absoluto.slice(0, -'.jsonl'.length) + '.meta.json';
  if (!fs.existsSync(metaAbsoluto)) return false;
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaAbsoluto, 'utf8'));
  } catch {
    return false;
  }
  return !!meta && (meta.agentType === 'revisor' || meta.agentType === 'rainforest-mind:revisor');
}

/** @returns {string|null} mensagem de recusa, ou null se passou/nao se aplica.
 *  D3, D6 — Tarefa 5: fechamento 'ok' do 'revisar'. */
function verificarJanelaDeVereditos(bloco_atual) {
  if (!contratoVereditoLigado()) {
    console.warn(
      "aviso: 'contrato-veredito' desligado neste projeto — fechando 'revisar' sem a trava de veredito (D11)."
    );
    return null;
  }
  if (!bloco_atual || !Array.isArray(bloco_atual.vereditos)) {
    console.warn(
      "aviso: 'revisar' sem janela de vereditos armada para este fluxo — o ultimo " +
      "'exigir --estagio revisar' rodou antes do contrato de veredito. Fechando sem a trava nova."
    );
    return null;
  }
  if (bloco_atual.vereditos.length === 0) {
    return "RECUSADO: nenhum veredito gravado para 'revisar'. Um revisor real precisa terminar com\n"
      + "'VEREDITO: ok' (o hook SubagentStop grava a janela) antes de fechar este estagio. Rode um\n"
      + "agente rainforest-mind:revisor com 'Slug: <slug>' na primeira linha do briefing. "
      + "Fluxo em outro repositorio que o da sessao: acrescente 'Repo: <caminho absoluto>' ao briefing, ao lado de 'Slug:'.";
  }
  const naoOk = bloco_atual.vereditos.filter((v) => v.veredito !== 'ok');
  if (naoOk.length > 0) {
    const vistos = naoOk.map((v) => v.veredito).join(', ');
    return `RECUSADO: ha ${naoOk.length} veredito(s) na janela que nao sao 'ok' (${vistos}).\n`
      + `Todos os revisores desde o ultimo 'exigir --estagio revisar' precisam ter dito 'ok' (D6) —\n`
      + `um 'ok' que chegou depois nao cobre um 'reprovado' anterior.`;
  }
  return null;
}

/** @returns {string|null} mensagem de recusa, ou null se passou/nao se aplica.
 *  D9 — Tarefa 6: fechamento 'reprovado' do 'revisar'. Mesma transicao da
 *  funcao acima: sem 'vereditos' no bloco, so avisa. */
function verificarVeredictoReprovado(bloco_atual) {
  if (!contratoVereditoLigado()) {
    console.warn(
      "aviso: 'contrato-veredito' desligado neste projeto — fechando 'revisar' reprovado sem a trava de veredito (D11)."
    );
    return null;
  }
  if (!bloco_atual || !Array.isArray(bloco_atual.vereditos)) {
    console.warn(
      "aviso: 'revisar' sem janela de vereditos armada para este fluxo — o ultimo " +
      "'exigir --estagio revisar' rodou antes do contrato de veredito. Fechando 'reprovado' sem a trava nova."
    );
    return null;
  }
  if (!bloco_atual.vereditos.some((v) => v.veredito === 'reprovado')) {
    return "RECUSADO: nenhum veredito 'reprovado' gravado para 'revisar'. Reprovar reabre o\n"
      + "'executar' sem revisor nenhum ter dito nada (D9) — um revisor real precisa ter terminado\n"
      + "com 'VEREDITO: reprovado' antes de fechar assim este estagio.";
  }
  return null;
}

// ------------------------------ catraca de mutacao no executar (D6, D9, D10)
//
// Em 2026-08-21 um agente cumpriu todos os criterios falsificaveis do briefing,
// colou saida de mutacao no relato e entregou 49/49 verde — e a trava que ele
// dizia ter invertido recusava o caminho feliz SEMPRE. A bateria nao sabia
// falhar, e o fechamento nao cobrava prova nenhuma disso: a catraca era prosa
// no briefing, e prosa e conferida pelo mesmo agente que ela deveria barrar. E
// a oitava vez que a familia "bateria que nao sabe falhar" volta ao acervo.
//
// Por isso o campo `mutacao` e cobrado AQUI, no `marcar --estagio executar
// --status ok`, que e o gargalo unico por onde o fluxo inteiro ja passa —
// mesma forma da trava de `base`/`head` do `revisar`, logo abaixo, e mesmo
// exit 2. O que o agente declara no campo nao vira verdade por ser declarado:
// quem re-roda a mutacao e a integracao (D8). O campo existe para que exista
// alvo declarado a re-rodar, e para que "esqueci" pare de sair 0.
//
// Duas frouxidoes deliberadas, cada uma fechando um jeito conhecido de a trava
// morrer no primeiro dia de pressa:
//
//   1. `n/a` com `motivo` e resposta aceita (D9). Tarefa de doc nao tem
//      comportamento a inverter, e exigir o impossivel cria o habito do
//      `--forcar`, que mata a trava inteira em vez de uma tarefa. Sem `motivo`,
//      porem, `n/a` seria so a palavra mais curta ate o exit 0 — por isso ele e
//      obrigatorio, e vazio nao conta.
//
//   2. Slug cujo `executar` foi aberto antes desta mudanca avisa e passa (D10).
//      Mesmo desenho do backstop acima: travar retroativo quebra fluxo em
//      andamento. O sinal de "aberto depois" e o marcador que o `exigir
//      --estagio executar` passa a gravar no proprio arquivo de estado, no
//      lugar onde o `revisar` ja grava o instantaneo dele — e o unico registro
//      que existe do momento em que o estagio abriu.
//
//   3. A lista `mutacao` deve cobrir TODAS as tarefas do plano, sem duplicatas,
//      e sem citar tarefas inexistentes. Plano que nao existe em disco avisa
//      e passa (fail-open).

/** Resultados aceitos. `verde` fica de fora de proposito: bateria que continua
 *  verde com o conserto invertido e exatamente o defeito que a catraca mede. */
const RESULTADOS_MUTACAO = ['vermelho', 'n/a'];

/** A `fixture` passou a ser exigida em 2026-08-23 (Issue #53, P2). Fluxo cuja
 *  catraca foi armada ANTES disso tem plano escrito sem o campo: exigir dele
 *  seria travar retroativo, que e o que a D10 evita para a catraca em si. Divida
 *  herdada AVISA e passa; armada depois, derruba. Mesmo idioma do
 *  `GANCHO_EXIGIDO_DESDE` do `ideias.cjs`, e pelo mesmo motivo: anistia que
 *  esconde vira esquecimento, entao o aviso sai em toda execucao. */
const FIXTURE_EXIGIDA_DESDE = '2026-08-23';

const COMO_DECLARAR = "Ex.: --json '{\"comando\":\"node x.cjs\",\"saida\":\"ok: 3 casos\",\"tarefas_ok\":2,\"tarefas\":2,\"mutacao\":["
  + '{"tarefa":1,"resultado":"vermelho","fixture":"nome-do-caso-de-teste"},'
  + '{"tarefa":4,"resultado":"n/a","motivo":"tarefa so reescreve doc"}]}\'';

/**
 * Números das tarefas do plano, ou `null` quando não há plano em disco.
 *
 * A leitura é EMPRESTADA do `conferir-fluxo.cjs`, não reescrita aqui. A primeira
 * versão desta checagem tinha parser próprio, e ele divergia em duas coisas: não
 * pulava cerca de código (`### 3.` dentro de um bloco ``` virava tarefa fantasma) e
 * não normalizava CRLF. O efeito era o pior possível para uma trava — recusar
 * entrega correta, com uma mensagem apontando uma tarefa que não existe.
 */
function extrairNumerosTarefa(slug, estado) {
  // Mesmo resolvedor que a catraca de `verificar` usa (D9/T21): o caminho vem de
  // `plano.arquivo` do estado, nao de `<slug>.md` montado na mao. Aqui o efeito do
  // nome fixo era mais silencioso ainda — `null` faz esta trava avisar e liberar,
  // entao um plano com outro nome desligava o cruzamento lista x plano sem que
  // nada no placar mudasse.
  const arquivo_plano = docDoEstagio('planos', slug, estado);
  if (!fs.existsSync(arquivo_plano)) {
    return null; // plano nao existe
  }

  // Emprestar leitura cria uma dependência, e dependência que falta não pode
  // derrubar o `marcar`: o resto deste arquivo avisa e libera quando não consegue
  // medir, e uma exceção aqui recusaria por motivo que não é do usuário.
  let extrairTarefas, lerMarkdown;
  try {
    ({ extrairTarefas, lerMarkdown } = require('./conferir-fluxo.cjs'));
  } catch (e) {
    console.warn(`aviso: nao consegui carregar o leitor de plano (${e.message}) — a lista de mutacao nao sera cruzada com o plano.`);
    return new Set();
  }

  const conteudo = lerMarkdown(arquivo_plano);
  if (conteudo === null) return null;

  return new Set(extrairTarefas(conteudo).map((t) => t.numero));
}

/**
 * D4 (#529): tarefa cujo `de:` da `mutacao:` nao aparece no fonte que ela cita.
 * A contagem e a mesma do `cobertura` do conferir-fluxo.cjs (mesmas limpezas de
 * crase, mesmo resolvedor, mesmo contarOcorrencias), para os dois concordarem.
 * Arquivo ausente nao entra: segue sem recusa, como hoje.
 *
 * @returns {Array<{tarefa: number, arquivo: string}>}
 */
function desQueNaoCasam(slug, estado) {
  const arquivo_plano = docDoEstagio('planos', slug, estado);
  if (!fs.existsSync(arquivo_plano)) return [];
  // Sem o leitor de plano (instalação parcial, caixa de teste) a checagem não roda: a
  // catraca de cobertura logo acima já avisou do mesmo motivo.
  let extrairTarefas, lerMarkdown, contarOcorrencias;
  try {
    ({ extrairTarefas, lerMarkdown } = require('./conferir-fluxo.cjs'));
    ({ contarOcorrencias } = require(path.join(__dirname, '..', 'hooks', 'lib', 'contar-ocorrencias.cjs')));
  } catch (_) {
    return [];
  }
  const conteudo = lerMarkdown(arquivo_plano);
  if (conteudo === null) return [];

  const naoCasam = [];
  for (const tarefa of extrairTarefas(conteudo)) {
    const mutacao = tarefa.mutacao;
    if (!mutacao || !mutacao.campos.de || mutacao.campos.de.toLowerCase().includes('n/a')) continue;
    const arquivo = mutacao.campos.arquivo ? mutacao.campos.arquivo.replace(/^`|`$/g, '') : null;
    if (!arquivo) continue;
    const de = mutacao.campos.de.replace(/^`|`$/g, '');
    const raiz = mutacao.campos.raiz ? mutacao.campos.raiz.replace(/^`|`$/g, '') : '';
    const caminho = path.resolve(RAIZ, raiz, arquivo);
    if (!fs.existsSync(caminho) || !fs.statSync(caminho).isFile()) continue;
    if (contarOcorrencias(fs.readFileSync(caminho, 'utf-8'), de) === 0) {
      naoCasam.push({ tarefa: tarefa.numero, arquivo });
    }
  }
  return naoCasam;
}

/** @returns {string|null} mensagem de recusa, ou null se passou/nao se aplica */
function verificarCatracaMutacao(slug, bloco, estado, extra) {
  // Recusar para slug novo se a catraca nao foi armada
  if (!bloco || !bloco.catraca_mutacao) {
    const criado_em = estado && estado.criado_em;
    // Comparacao de strings date: YYYY-MM-DD
    // '2026-08-20' < '2026-08-21' < '2026-08-22', etc.
    const eh_novo = criado_em && criado_em >= '2026-08-21';

    if (eh_novo) {
      // Slug criado EM ou DEPOIS de 2026-08-21 (quando a catraca nasceu),
      // mas sem ter passado por exigir para armar a catraca.
      // Se nao passou por exigir, nao tem como armar.
      return "RECUSADO: catraca de mutacao nao armada para " + slug + ". "
        + "Este 'executar' precisa ter passado por 'exigir --estagio executar' "
        + "para armar a catraca. Rode novamente: node scripts/estado.cjs exigir "
        + "--slug " + slug + " --estagio executar";
    } else {
      // Slug criado ANTES de 2026-08-21, ou sem data gravada (muito antigo).
      // D10: nao ha como saber se foi aberto antes ou depois, entao avisa.
      console.warn(`aviso: catraca de mutacao nao armada para ${slug} — este 'executar' foi aberto antes dela existir. Fechando sem prova de que as baterias sabem falhar. Rode 'exigir --estagio executar' antes de executar.`);
      return null;
    }
  }

  const exigeFixture = String(bloco.catraca_mutacao || "") >= FIXTURE_EXIGIDA_DESDE;
  const lista = extra && extra.mutacao;

  // Campo `mutacao` nao foi enviado: SEMPRE recusa (obrigatorio no --json)
  if (lista === undefined || lista === null) {
    return "RECUSADO: fechar 'executar' exige 'mutacao' no --json: uma lista, um item por tarefa do plano.\n"
      + 'Sem ela, "a bateria passou" nao distingue bateria que testa de bateria que nao\n'
      + 'sabe falhar, e foi assim que uma entrega quebrada saiu daqui 49/49 verde.\n'
      + COMO_DECLARAR;
  }

  // Extrair numeros de tarefas do plano ANTES de verificar lista
  const nums_plano = extrairNumerosTarefa(slug, estado);

  // Sem plano em disco nao ha o que cruzar, qualquer que seja a lista. O aviso
  // sai aqui, e nao so no ramo da lista vazia: a caixa de teste que fecha
  // `executar` sem plano manda lista CHEIA, e ela tambem precisa saber que o
  // cruzamento nao aconteceu. Trava que nao consegue medir avisa e libera —
  // reprovar por nao conseguir medir e o que cria o habito do `--forcar`.
  if (nums_plano === null) {
    console.warn(`aviso: plano nao encontrado para ${slug} — nao ha como validar lista de mutacao contra plano. Prosseguindo sem validacao.`);
  }

  // Lista foi enviada mas vazia: recusa se ha plano, libera se nao ha
  if (!Array.isArray(lista) || lista.length === 0) {
    if (nums_plano === null) {
      return null;
    }
    // Se ha plano, lista nao pode estar vazia
    return "RECUSADO: fechar 'executar' exige 'mutacao' no --json: uma lista, um item por tarefa do plano.\n"
      + 'Sem ela, "a bateria passou" nao distingue bateria que testa de bateria que nao\n'
      + 'sabe falhar, e foi assim que uma entrega quebrada saiu daqui 49/49 verde.\n'
      + COMO_DECLARAR;
  }

  // Validar lista contra plano
  if (nums_plano !== null && nums_plano.size > 0) {
    // Validar lista contra plano
    const nums_lista = new Set();
    const tarefas_vistas = new Set();

    // Cooletar todos os numeros declarados na lista
    for (const item of lista) {
      const tarefa_num = item.tarefa;
      if (tarefas_vistas.has(tarefa_num)) {
        return `RECUSADO: tarefa ${tarefa_num} aparece mais de uma vez na lista 'mutacao'.\n`
          + `Cada tarefa deve aparecer exatamente uma vez.\n${COMO_DECLARAR}`;
      }
      tarefas_vistas.add(tarefa_num);
      nums_lista.add(tarefa_num);
    }

    // Validar que todas as tarefas da lista existem no plano
    for (const num of nums_lista) {
      if (!nums_plano.has(num)) {
        return `RECUSADO: lista 'mutacao' cita tarefa ${num} que nao existe no plano.\n`
          + `Tarefas do plano: ${Array.from(nums_plano).sort((a, b) => a - b).join(', ')}.\n${COMO_DECLARAR}`;
      }
    }

    // Validar que todas as tarefas do plano estao na lista
    for (const num of nums_plano) {
      if (!nums_lista.has(num)) {
        return `RECUSADO: lista 'mutacao' nao cobre tarefa ${num} do plano.\n`
          + `Tarefas do plano: ${Array.from(nums_plano).sort((a, b) => a - b).join(', ')}.\n`
          + `Tarefas na lista: ${Array.from(nums_lista).sort((a, b) => a - b).join(', ')}.\n${COMO_DECLARAR}`;
      }
    }
  }

  // Validar estrutura de cada item
  for (let i = 0; i < lista.length; i += 1) {
    const item = lista[i];
    const onde = `mutacao[${i}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `RECUSADO: ${onde} nao e um objeto.\n${COMO_DECLARAR}`;
    }
    if (item.tarefa === undefined || item.tarefa === null || String(item.tarefa).trim() === '') {
      return `RECUSADO: ${onde} nao diz de que 'tarefa' e. E um item por tarefa do plano, e sem\n`
        + `o numero nao da para cruzar a lista com o plano nem re-rodar a mutacao certa.\n${COMO_DECLARAR}`;
    }
    const resultado = item.resultado === undefined ? '(ausente)' : String(item.resultado);
    if (!RESULTADOS_MUTACAO.includes(item.resultado)) {
      return `RECUSADO: ${onde} (tarefa ${item.tarefa}) tem resultado '${resultado}' — use ${RESULTADOS_MUTACAO.join(' ou ')}.\n`
        + `Bateria que fica VERDE com o conserto invertido nao prova nada: ela nao sabe\n`
        + `falhar, e por isso 'verde' nao e resposta aceita aqui.\n${COMO_DECLARAR}`;
    }
    if (item.resultado === 'n/a' && (typeof item.motivo !== 'string' || item.motivo.trim() === '')) {
      return `RECUSADO: ${onde} (tarefa ${item.tarefa}) e 'n/a' sem 'motivo'.\n`
        + `'n/a' aceito sem justificativa e so a palavra mais curta ate o exit 0, e a\n`
        + `catraca inteira morre na primeira pressa. Diga por que nao ha o que inverter.\n${COMO_DECLARAR}`;
    }
    if (item.resultado === 'vermelho' && (typeof item.fixture !== 'string' || item.fixture.trim() === '')) {
      if (!exigeFixture) {
        console.warn(
          `aviso: ${onde} (tarefa ${item.tarefa}) e 'vermelho' sem 'fixture' — divida herdada, ` +
          `a catraca deste fluxo foi armada em ${bloco.catraca_mutacao} e o campo passou a ser ` +
          `exigido em ${FIXTURE_EXIGIDA_DESDE}. Passa, mas a mutacao fica sem o caso que a exercita.`
        );
        continue;
      }
      return `RECUSADO: ${onde} (tarefa ${item.tarefa}) e 'vermelho' sem 'fixture'.\n`
        + `Bateria vermelha prova que ela sabe falhar, mas nao prova que ficou vermelha PELO\n`
        + `motivo certo: sem o caso nomeado, vermelho vindo de outro lugar passa por prova, e\n`
        + `veredito certo pelo motivo errado e pior que veredito errado.\n${COMO_DECLARAR}`;
    }
  }

  return null;
}

// --------------------------------- validação de evidência (comando e saida)
//
// Estágios de execução (`executar` e `verificar`) exigem que `comando` e `saida`
// estejam preenchidos (string não vazia e não só espaço) para fechar com ok.
// `revisar` e `fechar` não exigem esses campos. A validação vale para TODO
// fechamento com ok, sem exceção por idade. Estado antigo (JSONs sem os campos)
// continua legível — isso significa `exigir`/`proximo` não explodem, não que
// fechamento antigo passa sem evidência.

/** Os exemplos impressos na recusa: `executar` também cobra `mutacao`, `verificar` cobra `sensor_externo` (D3). */
function exemplosDeEvidencia(estagio) {
  if (estagio === 'executar') return COMO_DECLARAR;
  const forma = (comando, saida) => {
    const evidencia = JSON.stringify({ comando, saida, sensor_externo: comando });
    return `  node scripts/estado.cjs marcar --slug <slug> --estagio ${estagio} --status ok --json '${evidencia}'`;
  };
  return `Exemplos:\n${forma('node x.cjs', 'ok: 3 casos')}\n${forma('bash script.sh', 'resultado esperado')}`;
}

/** @returns {string|null} mensagem de recusa, ou null se passou/não se aplica */
function validarEvidenciaNoFechamento(estagio, extra) {
  // Só valida para os estágios que exigem
  if (!ESTAGIOS_EXIGEM_EVIDENCIA.includes(estagio)) return null;

  // Sem --json ou --json não é objeto, falta tudo
  if (!extra || typeof extra !== 'object') {
    return `RECUSADO: fechar '${estagio}' exige comando e saida no --json.\n`
      + `Presença é tudo — strings vazias ou só espaço não contam.\n`
      + exemplosDeEvidencia(estagio);
  }

  const comando = extra.comando;
  const saida = extra.saida;

  // Ambos devem estar presentes e não vazios (permitindo espaço é furo)
  const comandoVazio = comando === undefined || comando === null || String(comando).trim() === '';
  const saidaVazio = saida === undefined || saida === null || String(saida).trim() === '';

  if (comandoVazio || saidaVazio) {
    const faltam = [];
    if (comandoVazio) faltam.push('comando');
    if (saidaVazio) faltam.push('saida');
    return `RECUSADO: fechar '${estagio}' exige ${faltam.join(' e ')} no --json.\n`
      + `Presença é tudo — strings vazias ou só espaço não contam.\n`
      + exemplosDeEvidencia(estagio);
  }

  return null;
}

// ---------------------- evidencia de 'verificar' cita sensor (D3, D6, Tarefa 5)
//
// `validarEvidenciaNoFechamento` (logo acima) so cobra PRESENCA de `comando` e
// `saida`. Presenca nao distingue evidencia real de "rodei alguma coisa e colei
// a saida": nada ali prova que o COMANDO citado observa artefato de verdade.
// `verificar` existe para isso — rodar criterio contra artefato real —, entao
// fechar `verificar` com `ok` exige que `comando` seja um SENSOR:
//
//   - uma PECA DO REPO marcada `sensor` por `scripts/conferir-categoria.cjs`
//     (D10, D19 do design — CLI rodado sob demanda conta, e todo
//     `scripts/conferir-*.cjs` se enquadra ali); ou
//   - um SENSOR EXTERNO declarado — ferramenta de fora do repo (`npm test`,
//     `pytest`, compilador, linter). E necessario: o formato de criterio do
//     plano e "provado por `<comando exato>` devolvendo `<saida esperada>`"
//     (`skills/plano/SKILL.md:49`), e comando exato e com frequencia
//     ferramenta externa — exigir peca do repo quebraria criterio legitimo
//     (D6 do design).
//
// A DECLARACAO DO SENSOR EXTERNO chega por CAMPO no `--json` de fechamento —
// `sensor_externo`, string nao vazia que precisa aparecer DENTRO de `comando`
// (nao vale declarar qualquer coisa: tem que nomear o que de fato rodou) — no
// mesmo espirito de `comando`/`saida`, que ja sao campos do mesmo `--json`, e
// no mesmo estilo de `mutacao`/`carimbos` mais abaixo. ESCOLHA EXPLICITA desta
// tarefa (briefing da Tarefa 5, 2026-09-14): o design (D18) fala de "linha
// declarada no briefing" — a mesma forma da linha `Sensor:` que a Tarefa 6 le
// em `hooks/portaria.cjs`, a partir de `payload.tool_input.prompt` de um
// `PreToolUse` de `Task`/`Agent` — mas esse prompt de despacho de agente e algo
// que `scripts/estado.cjs` NUNCA recebe: este arquivo so ve o `--json` de quem
// fecha o estagio, chamado direto de linha de comando, sem prompt nenhum ao
// redor. Ler "a linha declarada no briefing" aqui exigiria inventar um segundo
// parser de texto livre so para repetir um dado que já cabe no `--json` — e
// pior, cairia sempre em fail-open num fluxo sandbox (sem plano em disco nao
// ha 'a tarefa do plano' para ler). O campo no `--json` E o canal aqui — mesma
// forma que `comando`, `saida`, `mutacao` e `carimbos` ja usam. Registrado
// para quem lê D18 esperando a mesma linha `Sensor:`: a divergência é
// deliberada, e cabe a quem manteve o design reconciliar os dois mecanismos se
// achar que devem convergir.
//
// D3: SO `verificar` barra. `executar` — o outro estagio de
// `ESTAGIOS_EXIGEM_EVIDENCIA` — apenas avisa em stderr e fecha normalmente:
// barrar ali pararia trabalho legitimo no meio (D3 do design, nao negociavel
// nesta tarefa). `revisar` e `fechar` nunca exigem evidencia, entao nunca
// chegam aqui (`extra.comando` nem existe pra eles).
//
// AVISO PRATICO: `scripts/testa-*.sh` NAO sao pecas marcadas (D19 do design e
// o cabecalho de `conferir-categoria.cjs` excluem explicitamente esses
// arquivos do conjunto varrido). Quase todo criterio deste repo e "provado por
// `bash scripts/testa-*.sh`" — ou seja, fechar `verificar` com essa evidencia
// PRECISA de `sensor_externo` citando o mesmo comando, mesmo sendo um script
// do proprio repo.

// Raiz onde vivem as PECAS que `scripts/conferir-categoria.cjs` classifica
// (`hooks/hooks.json`, `scripts/conferir-*.cjs`, `vigias/*.md`) — SEMPRE a
// raiz do PLUGIN, isto e, onde este proprio arquivo mora
// (`path.resolve(__dirname, '..')`), e NUNCA `RAIZ` (a raiz do PROJETO em que
// se trabalha, ver o comentario de `RAIZ` no topo deste arquivo). A marca
// `@categoria` e sempre da peca do PLUGIN, nunca de um projeto de terceiro que
// o instale — as duas coincidem quando se trabalha no proprio plugin (o caso
// desta entrega), mas divergem para quem roda `scripts/estado.cjs` a partir de
// um projeto que so USA o plugin. Resolver por `__dirname` (e nao por `RAIZ`)
// e o que deixa provar esta trava em sandbox: `RFM_ESTADO_ROOT` isola so onde
// o ARQUIVO DE ESTADO e gravado, e a leitura de sensor continua enxergando o
// repo de verdade.
const RAIZ_PLUGIN = path.resolve(__dirname, '..');

/** As pecas do plugin marcadas 'sensor' por `conferir-categoria.cjs`, ou
 *  `null` quando o conferidor nao existe (plugin antigo, ou sandbox que nao o
 *  copiou — nao inventa trava, mesma convencao de `CHECADOR`/
 *  `extrairNumerosTarefa`). Cada FONTE (hooks do manifesto, conferidores do
 *  disco, vigias do disco) e tentada separadamente: `hooksDoManifesto` faz
 *  `readFileSync` sem checar existencia e lanca se `hooks/hooks.json` nao
 *  existir, e uma sandbox pode ter so um pedaco da arvore do plugin — a falta
 *  de UMA fonte nao pode apagar as outras duas. */
function pecasSensor() {
  let mod;
  try {
    mod = require('./conferir-categoria.cjs');
  } catch (e) {
    console.warn(`aviso: nao consegui carregar scripts/conferir-categoria.cjs (${e.message}) — a citacao de sensor na evidencia nao sera conferida.`);
    return null;
  }
  const { hooksDoManifesto, conferidoresDoDisco, vigiasDoDisco, lerMarca } = mod;
  const pecas = [];
  for (const fonte of [hooksDoManifesto, conferidoresDoDisco, vigiasDoDisco]) {
    try {
      pecas.push(...fonte(RAIZ_PLUGIN));
    } catch (_) {
      // fonte ausente nesta arvore (ex.: sandbox sem hooks/hooks.json) — sem pecas dali
    }
  }
  const sensores = new Set();
  for (const rel of pecas) {
    try {
      const { valor } = lerMarca(path.join(RAIZ_PLUGIN, rel));
      if (valor === 'sensor') sensores.add(rel.replace(/\\/g, '/'));
    } catch (_) {
      // leitura falhou — peca nao entra no conjunto
    }
  }
  return sensores;
}

/** `comando` casa com alguma peca marcada 'sensor' quando o caminho da peca
 *  aparece dentro dele como substring (ex.: `comando` = "node
 *  scripts/conferir-categoria.cjs --raiz .", peca = "scripts/conferir-categoria.cjs"). */
function comandoCitaPecaSensor(comando, sensores) {
  const normalizado = String(comando).replace(/\\/g, '/');
  for (const rel of sensores) {
    if (normalizado.includes(rel)) return true;
  }
  return false;
}

/** Mensagem de recusa de 'verificar' sem sensor — extraida para ficar num
 *  UNICO `return` (alvo da mutacao desta tarefa: inverter para `return null`
 *  tem que fazer `bash scripts/testa-estado.sh` cair vermelho). */
function montarRecusaSensor(estagio, comando) {
  return `RECUSADO: evidencia de '${estagio}' nao cita sensor: 'comando' (${JSON.stringify(String(comando))}) `
    + `nao casa com nenhuma peca marcada 'sensor' (node scripts/conferir-categoria.cjs) nem declara sensor externo.\n`
    + `'verificar' existe para rodar criterio contra artefato real; evidencia sem sensor e verificacao de fachada (D3, D6).\n`
    + `Ex. (peca do repo): --json '{"comando":"node scripts/conferir-categoria.cjs","saida":"..."}'\n`
    + `Ex. (sensor externo, ex.: a propria bateria da tarefa): --json '{"comando":"bash scripts/testa-estado.sh","saida":"...","sensor_externo":"bash scripts/testa-estado.sh"}'`;
}

/** @returns {string|null} mensagem de recusa (so quando `estagio === 'verificar'`),
 *  ou `null` se passou ou nao se aplica. Em `executar`, NUNCA recusa: quando
 *  nao acha sensor nem declaracao, avisa em stderr e devolve `null` (D3). */
function verificarSensorNaEvidencia(estagio, extra) {
  if (!ESTAGIOS_EXIGEM_EVIDENCIA.includes(estagio)) return null;

  const comando = extra && extra.comando;
  // `comando` ausente/vazio ja foi recusado por `validarEvidenciaNoFechamento`
  // (que roda antes desta funcao, ver `marcar`) — sem ele, nada a conferir
  // aqui, e `revisar`/`fechar` (que nunca tem `comando`) tambem caem aqui.
  if (comando === undefined || comando === null || String(comando).trim() === '') return null;

  const sensores = pecasSensor();
  if (sensores === null) return null; // conferidor indisponivel — ja avisou, nao barra

  if (comandoCitaPecaSensor(comando, sensores)) return null;

  const sensorExterno = extra.sensor_externo;
  const comBarra = (texto) => String(texto).replace(/\\/g, '/');
  const declarado = typeof sensorExterno === 'string'
    && sensorExterno.trim() !== ''
    && comBarra(comando).includes(comBarra(sensorExterno.trim()));
  if (declarado) return null;

  if (estagio !== 'verificar') {
    console.warn(`aviso: evidencia de '${estagio}' nao cita sensor: 'comando' (${JSON.stringify(String(comando))}) `
      + `nao casa com peca marcada 'sensor' nem declara 'sensor_externo' — nao barra aqui, so em 'verificar' (D3).`);
    return null;
  }

  return montarRecusaSensor(estagio, comando);
}

// ------------------------------------------------- trava de fechamento (D5)
//
// Fechar estágio roda a checagem correspondente do `conferir-fluxo.cjs`, e
// recusa com exit 2 se ela falhar. O motivo de a trava morar AQUI, e não numa
// instrução dentro da skill: enquanto o veredito for redigido pelo mesmo agente
// que ele deveria travar, ele não trava nada — é o mesmo argumento que fez este
// arquivo existir, e em 2026-08-13 ele se provou três vezes numa tarde, com um
// agente aprovando a própria entrega em três rodadas seguidas.
//
// `marcar` é o gargalo único por onde o fluxo inteiro já passa, e já recusava
// com exit 2 por pré-requisito aberto. A trava nova é a mesma forma, não
// mecanismo novo.
//
// **Só age quando o arquivo alvo existe.** Projeto que não usa design/plano não
// pode passar a ser barrado por uma checagem sobre arquivos que ele nunca teve —
// isso é invariante, não detalhe: a trava foi desenhada para apertar quem já
// está no fluxo, nunca para tornar o fluxo obrigatório.
const CHECADOR = path.join(__dirname, 'conferir-fluxo.cjs');

function docDe(tipo, slug) {
  return path.join(RAIZ, caminhoDoc(tipo, slug, { raiz: RAIZ }));
}

/**
 * Caminho REAL do doc de um estágio.
 *
 * O estado grava `arquivo` no bloco do estágio (`design.arquivo`,
 * `plano.arquivo`) quando o doc não se chama `<slug>.md` — e é o caso normal:
 * nenhum design deste repositório se chama assim (`fluxo-9-design-portaria.md`,
 * `fluxo-6-design-portoes.md`). Até 2026-09-02 `conferirFechamento` ignorava
 * esse campo e só olhava `docDe(tipo, slug)`.
 *
 * A consequência foi medida, não suposta: a checagem `cobertura` — a que prova
 * que toda decisão do design virou tarefa e que toda tarefa cita decisão real —
 * **nunca disparou**, porque exige que os DOIS caminhos derivados do slug
 * existam, e o do design nunca existia. Ela passou o fluxo 9 inteiro sem rodar
 * uma vez. Trava registrada, testada e inerte: o estado sabia onde o arquivo
 * estava, e o gate procurava noutro lugar.
 *
 * A ordem aqui é a mesma do `conferir-entrega.cjs`: perguntar onde a coisa está
 * antes de perguntar se ela passa.
 */
function docDoEstagio(tipo, slug, estado) {
  const bloco = estado && estado[tipo === 'planos' ? 'plano' : 'design'];
  // `doc` é o que o brainstorm grava; `arquivo` é o nome antigo.
  const declaradoBruto = bloco && (bloco.doc || bloco.arquivo);
  if (typeof declaradoBruto === 'string' && declaradoBruto) {
    const declarado = path.resolve(
      path.isAbsolute(declaradoBruto) ? declaradoBruto : path.join(RAIZ, declaradoBruto)
    );
    // CONFINADO à árvore do projeto. O `arquivo` vem de um campo de texto livre
    // do estado, e sem esta cerca um caminho absoluto (ou com `../`) aceitava
    // como design "aprovado" do fluxo um arquivo que nunca foi versionado — um
    // rascunho no temp, por exemplo. Não vira bypass de validação (a checagem
    // estrutural ainda roda contra ele), mas quebra a garantia que dá sentido ao
    // versionamento: o design que autorizou o trabalho tem de estar no repo, ou
    // ninguém depois consegue ler o que foi aprovado. Achado A3 da revisão de
    // 2026-09-02.
    // Por `realpath`, NÃO por comparação de string. `path.resolve` +
    // `startsWith` é teste LÉXICO: um symlink (ou junction, que no Windows
    // qualquer usuário cria sem privilégio) dentro da raiz apontando para fora
    // passa nele — o caminho declarado "parece" interno e o checador acaba
    // lendo o arquivo externo. Achado da auditoria cross-model (codex) em
    // 2026-09-02, sobre a primeira versão desta mesma cerca, que eu tinha
    // escrito no mesmo dia para fechar outro buraco.
    //
    // Os dois lados passam por `realpathSync`: comparar caminho resolvido com
    // raiz não-resolvida daria falso negativo em máquina cuja raiz já está sob
    // um link (o `/tmp` do macOS é o caso clássico).
    let real;
    let raizReal;
    try {
      real = fs.realpathSync(declarado);
      raizReal = fs.realpathSync(RAIZ);
    } catch (_) {
      // Caminho inexistente ou ilegível: não adota, cai no fallback. Recusar
      // aqui prenderia o estágio por um campo opcional.
      return docDe(tipo, slug);
    }
    const dentro = real === raizReal || real.startsWith(raizReal + path.sep);
    // A cerca usa o realpath, mas quem chama compara contra a RAIZ lexical (o
    // `relativo()` de `arquivosDeCodigoDesde`): devolver o realpath com a raiz
    // numa junction faria o plano e o design do proprio fluxo caírem fora dela,
    // e o plano contaria como codigo alterado depois do verificar (#578). Mesma
    // forma do `docDoEstado` do conferir-fluxo.cjs (#571).
    if (dentro) return declarado;
  }
  return docDe(tipo, slug);
}

/**
 * Caminho do arquivo de portões deste fluxo, ou null.
 *
 * Derivado do slug, sem campo novo no estado — decisão P1 do design do fluxo 6.
 * Portões são opt-in: fluxo sem este arquivo fecha exatamente como antes.
 */
function portoesDe(slug) {
  const p = path.join(RAIZ, 'docs', 'rainforest', 'portoes', `${slug}.md`);
  return fs.existsSync(p) ? p : null;
}

const PORTOES = path.join(__dirname, 'portoes.cjs');
const RECIBO = path.join(__dirname, 'recibo.cjs');
const PROVA = path.join(__dirname, 'conferir-prova.cjs');
const BUSCA = path.join(__dirname, 'conferir-busca.cjs');

/**
 * Roda um dos checadores e devolve a recusa, ou null.
 *
 * Processo filho de propósito: a mensagem útil (qual decisão ficou órfã, que
 * arquivo não casou com glob nenhum, qual portão não cumpriu) já está no
 * checador, e reimplementá-la aqui criaria duas versões da mesma regra para
 * divergirem.
 */
function rodarChecador(exe, args, estagio) {
  const r = spawnSync(process.execPath, [exe, ...args], { stdio: 'inherit' });
  if (r.status === 0) return null;
  return `RECUSADO: '${estagio}' nao fecha enquanto a checagem acima nao passar.`;
}

/** @returns {string|null} mensagem de recusa, ou null se passou/não se aplica */
function conferirFechamento(estagio, slug, extra, estado) {
  if (!fs.existsSync(CHECADOR)) return null; // plugin antigo: não inventa trava

  // Os PORTÕES rodam em sequência com as checagens abaixo, não em vez delas.
  // Enquanto `conferirFechamento` foi uma cadeia `if/else if`, um estágio só
  // podia ter UMA checagem, e `plano` agora tem duas: `cobertura` e o lint dos
  // portões.
  //
  // As recusas se ACUMULAM em vez de retornarem na primeira. A versão anterior
  // retornava direto no lint, e com isso um plano que tivesse portão mal
  // autorado E decisão órfã só mostrava o segundo problema depois de a pessoa
  // consertar o primeiro e rodar de novo — duas idas para um fechamento. Nada
  // fechava indevidamente, mas "checagens independentes em sequência" era
  // promessa não cumprida: continuava uma cadeia, só que mais longa. Achado da
  // auditoria cross-model (codex) em 2026-09-02.
  const recusas = [];

  if (fs.existsSync(PORTOES)) {
    const arquivoPortoes = portoesDe(slug);
    if (arquivoPortoes) {
      if (estagio === 'plano') {
        const r = rodarChecador(PORTOES, ['lint', arquivoPortoes], estagio);
        if (r) recusas.push(r);
      } else if (estagio === 'verificar') {
        // O gate que o fluxo 6 existe para instalar: com portões declarados, a
        // evidência colada deixa de bastar. O `ok` só grava se os oráculos
        // re-executarem e passarem agora — não se alguém afirmar que passaram.
        //
        // `--reverificar` é OBRIGATÓRIO aqui, e isto foi achado usando o gate no
        // fechamento deste próprio fluxo. Sem a flag, `rodar` pula todo portão
        // que já tenha evidência gravada, e os seis saíram "cumprido (pulado)" —
        // o gate aprovou lendo o arquivo em vez de executar. Aceitar evidência
        // gravada é exatamente a evidência colada que os portões existem para
        // substituir, só em JSON em vez de prosa. É também a decisão D2 do
        // design ao contrário: "o arquivo não é a verdade; a execução é".
        const r = rodarChecador(PORTOES, ['rodar', arquivoPortoes, '--reverificar'], estagio);
        if (r) recusas.push(r);
      }
    }
  }

  // O gate do recibo roda SEMPRE quando recibo.cjs existe, mesmo sem portoes.md.
  // A decisão de opt-in (gravar apenas se há plano.entregaveis) mora dentro de
  // recibo.cjs, e este branch se limita a invocar — ver Tarefa 5 do fluxo 7.
  if (fs.existsSync(RECIBO) && estagio === 'fechar') {
    const r = rodarChecador(RECIBO, ['gravar', '--slug', slug, '--nao-provado', JSON.stringify((extra && extra.nao_provado) || [])], estagio);
    if (r) recusas.push(r);
  }

  // A prova das tarefas do plano roda no estágio `plano` junto das outras checagens.
  if (fs.existsSync(PROVA) && estagio === 'plano' && fs.existsSync(docDoEstagio('planos', slug, estado))) {
    const r = rodarChecador(PROVA, ['plano', '--slug', slug, '--plano', docDoEstagio('planos', slug, estado)], estagio);
    if (r) recusas.push(r);
  }

  // A busca prévia (D7) roda no mesmo estágio: tarefa que cria código novo sem `busca:` não fecha o plano.
  if (fs.existsSync(BUSCA) && estagio === 'plano' && fs.existsSync(docDoEstagio('planos', slug, estado))) {
    const r = rodarChecador(BUSCA, ['plano', '--slug', slug, '--plano', docDoEstagio('planos', slug, estado)], estagio);
    if (r) recusas.push(r);
  }

  let args = null;
  if (estagio === 'design' && fs.existsSync(docDoEstagio('design', slug, estado))) {
    args = ['design', '--slug', slug, '--design', docDoEstagio('design', slug, estado)];
  // `executar` roda a cobertura TAMBÉM: emenda de plano acontece durante o executar.
  // Em 2026-10-28 uma nota dentro do bloco `mutacao:` quebrou a leitura de `bateria:`
  // e o `executar ok` passou sem checar nada. Só a cobertura rodada à mão na rodada
  // seguinte mostrou o defeito. Mesma condição de existência do `plano`.
  } else if ((estagio === 'plano' || estagio === 'executar')
      && fs.existsSync(docDoEstagio('planos', slug, estado))
      // `cobertura` cruza os DOIS arquivos, então exigir só o plano prendia o
      // estágio para sempre num projeto que escreveu plano e nunca escreveu
      // design: o `marcar design aprovado` passava (sem design em disco não há o
      // que conferir) e o `plano ok` seguinte recusava com "design não existe",
      // sem saída nenhuma. Achado 1 da revisão de 2026-08-13, reproduzido antes
      // de consertar. A regra é: a trava só age quando **tudo que a checagem lê**
      // existe — checar a presença do arquivo do estágio não basta.
      && fs.existsSync(docDoEstagio('design', slug, estado))) {
    args = ['cobertura', '--slug', slug,
      '--design', docDoEstagio('design', slug, estado),
      '--plano', docDoEstagio('planos', slug, estado)];
  } else if (estagio === 'revisar' && fs.existsSync(docDoEstagio('planos', slug, estado))) {
    // Sem os dois pontos do diff não há como provar ausência de creep, e fechar
    // a revisão sem essa prova é exatamente o buraco que a decisão D4 fecha.
    const base = extra && extra.base;
    const head = extra && extra.head;
    if (!base || !head) {
      recusas.push(`RECUSADO: fechar 'revisar' exige 'base' e 'head' no --json.\n`
        + `Sem os dois pontos do diff nao ha como provar que o trabalho nao tocou\n`
        + `arquivo fora do plano. Ex.: --json '{"achados":0,"base":"<ref>","head":"<ref>"}'`);
      args = null;
    } else {
      args = ['creep', '--slug', slug, '--base', String(base), '--head', String(head),
        '--plano', docDoEstagio('planos', slug, estado)];
    }
  }

  if (args) {
    const r = rodarChecador(CHECADOR, args, estagio);
    if (r) recusas.push(r);
  }

  return recusas.length > 0 ? recusas.join('\n') : null;
}

// ------------------------------------------------- trava checkout principal
//
// Antes de gravar o estado pela primeira vez, verifique se está em um
// repositório git no checkout principal (não é worktree linkado) fora da
// branch padrão. Se sim e principal-livre não está ligado, recuse.
//
// Fora de repositório git ou em worktree linkado, nunca recusa.
// A chave `principal-livre` desliga a recusa para clones dedicados a uma frente.

// S7 (revisao-bimestral-dez, D11): repo do trilho protheus (docs/plans/*.gates.json,
// sem docs/rainforest/estado/) não abre fluxo do rainforest. Reusa o `detectarTrilho`
// do aviso-fluxo, que tolera `docs/plans` ilegível; sem git, devolve false.
function repoDoTrilhoProtheus(cwd) {
  const r = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
  const top = r.status === 0 ? r.stdout.trim() : '';
  return top ? detectarTrilho(top) === 'protheus' : false;
}

/**
 * Detecta checkout principal fora da branch padrão.
 * @param {string} raiz - diretório do projeto
 * @returns {object|null} {branch, padrao} se deve recusar, ou null se passou
 */
/** Branch padrão do repositório em `raiz`: origin/HEAD, senão main, senão master.
 *  Extraída de checkoutPrincipalForaDaPadrao para o `leve` recusar a mesma branch
 *  que a trava protege (D7) — uma noção só de "padrão". */
function branchPadrao(raiz) {
  let padrao = 'main';
  const symRef = spawnSync(caminhoExecutavel('git'), ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], {
    cwd: raiz,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (symRef.status === 0) {
    // Remover prefixo origin/
    padrao = symRef.stdout.trim().replace(/^origin\//, '');
  } else {
    // Fallback: main se existir, senão master
    const mainTest = spawnSync(caminhoExecutavel('git'), ['show-ref', '--verify', 'refs/heads/main'], {
      cwd: raiz,
      stdio: 'pipe',
    });
    if (mainTest.status !== 0) {
      padrao = 'master';
    }
  }
  return padrao;
}

function checkoutPrincipalForaDaPadrao(raiz) {
  // CI é o "clone dedicado a uma frente" por definição: o actions/checkout
  // deixa o repositório num checkout principal com HEAD solto no merge-ref do
  // PR, e toda bateria que roda `iniciar` ali seria recusada. Medido em
  // 2026-09-08 (PR #228): três baterias vermelhas só no runner, verdes na
  // máquina, porque lá o cwd era um worktree linkado. A exceção é por
  // variável de ambiente padrão dos runners, não por config no repo — config
  // no repo desligaria a trava para quem trabalha nele.
  if (process.env.CI || process.env.GITHUB_ACTIONS) return null;
  // Toda exceção vira null (nunca derrubar estado.cjs por erro próprio)
  try {
    // Verificar se é repositório git
    const gitDir = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--git-dir'], {
      cwd: raiz,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    if (gitDir.status !== 0) return null; // não é repositório git

    // Detectar worktree linkado: comparar git-dir com git-common-dir (absoluto)
    const gitCommonDir = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--git-common-dir'], {
      cwd: raiz,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    if (gitCommonDir.status !== 0) return null; // erro

    let realGitDir, realCommonDir;
    try {
      realGitDir = fs.realpathSync(path.resolve(raiz, gitDir.stdout.trim()));
      realCommonDir = fs.realpathSync(path.resolve(raiz, gitCommonDir.stdout.trim()));
    } catch (_) {
      return null; // erro ao resolver caminhos
    }

    // Se são diferentes, é worktree linkado
    if (realGitDir !== realCommonDir) return null;

    const padrao = branchPadrao(raiz);

    // Obter branch atual
    const branch = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: raiz,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    if (branch.status !== 0) return null; // erro

    const branchAtual = branch.stdout.trim();

    // Se branch atual === padrão, não precisa recusar
    if (branchAtual === padrao) return null;

    // Chave `principal-livre`: ligada, DESLIGA a trava — sentido invertido, como
    // `branch-forcar`. Por isso NÃO usa `ligado()`: ele devolve `true` em erro e
    // em chave desconhecida (config.cjs de outra versão, por exemplo), e aqui
    // `true` é a trava caindo em silêncio. Lê o valor resolvido e trata qualquer
    // falha como `false` — mesmo desenho que `limpar-branches.cjs`.
    try {
      const config = require(path.join(__dirname, '..', 'hooks', 'lib', 'config.cjs'));
      const valores = config.resolverConfig({ projeto: raiz }).valores || {};
      if (valores['principal-livre'] === true) {
        return null;
      }
    } catch (_) {
      // config ilegível: a trava fica ativa
    }

    // Deve recusar: branch está diferente da padrão e principal-livre não está ligado
    return { branch: branchAtual, padrao };
  } catch (_) {
    return null;
  }
}

// ------------------------------------ iniciar em repositório conduzido (D1, D3, D7, D11, D13)
//
// `conducao.cjs` e `gates-time.cjs` entram por require tardio: as caixas de bateria copiam este
// arquivo sem eles, e sem as libs vale o comportamento de repositório não conduzido.

const LINHA_EXCLUDE = '/docs/rainforest/';
// Numa variável, e não no require: o conferir-caixas cobraria a lib de toda caixa que copia este arquivo.
const LIB_GATES = path.join(__dirname, 'gates-time.cjs');

function gitNoTopo(cwd, args) {
  return spawnSync(caminhoExecutavel('git'), args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
}

// { top, conducao }: o topo do repositório do cwd e o bloco do mapa, ou null quando não é conduzido.
function conducaoDoCwd(cwd) {
  const r = gitNoTopo(cwd, ['rev-parse', '--show-toplevel']);
  const top = r.status === 0 ? r.stdout.trim() : '';
  const libConducao = path.join(__dirname, '..', 'hooks', 'lib', 'conducao.cjs');
  if (!top || !fs.existsSync(libConducao) || !fs.existsSync(LIB_GATES)) return { top, conducao: null };
  try {
    return { top, conducao: require(libConducao).conducaoDe(top) };
  } catch (_) {
    return { top, conducao: null };
  }
}

function recusarIniciar(...linhas) {
  for (const linha of linhas) console.error(linha);
  process.exit(2);
}

// Pasta, branch e exclude saem do topo do git; o estado e o .gates.json, de RAIZ. Rodado de uma
// subpasta, ou com a raiz apontando para outro checkout, cada um iria para um lugar.
function exigirRaizNoTopo(top) {
  const real = (p) => fs.realpathSync.native(path.resolve(p));
  if (path.relative(real(top), real(RAIZ)) === '') return;
  recusarIniciar(
    `RECUSADO: o estado iria para ${RAIZ}, que não é a raiz deste repositório.`,
    `Rode o iniciar de dentro de ${top}, sem RFM_ESTADO_ROOT nem CLAUDE_PROJECT_DIR apontando para outro lugar.`
  );
}

// O estado é local: nascido na branch padrão, não acompanharia um worktree criado depois.
function exigirBranchDeTrabalho(top, slug) {
  const r = gitNoTopo(top, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const branch = r.status === 0 ? r.stdout.trim() : '';
  if (branch && branch !== branchPadrao(top)) return branch;
  recusarIniciar(
    `RECUSADO: ${branch ? `este checkout está na branch padrão '${branch}'` : 'este checkout está com HEAD solto'}.`,
    'O estado do fluxo conduzido é local e não acompanharia um worktree criado depois. Crie o worktree e rode o iniciar de dentro dele:',
    `git worktree add .claude/worktrees/${slug} -b fluxo/${slug}`
  );
}

function ehPasta(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

// Pasta do cliente (D11): '' é a raiz. Vem de --pasta ou do único docs/plans do repositório.
function pastaDoCliente(top, slug, pedida) {
  let pasta;
  if (pedida === null) {
    const candidatas = [path.join(top, 'docs', 'plans'), ...pastasDePlans(top)]
      .filter(ehPasta)
      .map((d) => path.relative(top, path.dirname(path.dirname(d))).split(path.sep).join('/'));
    if (candidatas.length !== 1) {
      recusarIniciar(
        `RECUSADO: ${candidatas.length} pastas docs/plans neste repositório: diga qual com --pasta <cliente> ('.' é a raiz).`,
        ...candidatas.map((c) => `  --pasta ${c || '.'}`)
      );
    }
    [pasta] = candidatas;
  } else {
    if (path.isAbsolute(pedida) || /^([A-Za-z]:|\/)/.test(pedida) || pedida.includes('\\') || pedida.split('/').includes('..')) {
      recusarIniciar(`RECUSADO: --pasta ${JSON.stringify(pedida)} tem de ser relativa à raiz, com '/' e sem '..'.`);
    }
    pasta = pedida.split('/').filter((s) => s && s !== '.').join('/');
    if (!ehPasta(path.join(top, pasta, 'docs', 'plans'))) {
      recusarIniciar(`RECUSADO: --pasta ${JSON.stringify(pedida)} não tem docs/plans em ${top}.`);
    }
  }
  const gates = `${pasta ? `${pasta}/` : ''}docs/plans/${slug}.gates.json`;
  try {
    destinoDentro(top, gates);
  } catch (e) {
    if (!e.recusa) throw e;
    recusarIniciar(`RECUSADO: ${e.message}`);
  }
  return { pasta, gates };
}

// Design já aprovado no `.gates.json` do git: o fluxo começou em outra máquina, e o estado, que é
// local, não veio (D8). O iniciar recria o estado e não toca no arquivo do time.
function designAprovadoNoTime(rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, rel), 'utf8')).design.status === 'aprovado';
  } catch {
    return false; // ausente: segue; ilegível: o gates-time recusa sem tocar no arquivo
  }
}

// Grava o estado e o gate `design: pendente`. Se o escritor de gates falhar, desfaz o que este
// comando criou e sai com o exit e a mensagem dele.
function gravarConduzido(slug, estado, gates) {
  const alvoEstado = caminho(slug);
  const alvoGates = path.join(RAIZ, gates);
  const estadoAntes = fs.existsSync(alvoEstado) ? fs.readFileSync(alvoEstado) : null;
  const gatesExistia = fs.existsSync(alvoGates);
  // Da mais funda para a mais rasa: só as que ainda não existem.
  const pastasNovas = [DIR_ESTADO, path.dirname(DIR_ESTADO), path.dirname(path.dirname(DIR_ESTADO))]
    .filter((d) => !fs.existsSync(d));
  gravar(slug, estado);
  let r;
  try {
    r = require(LIB_GATES).gravar({ raiz: RAIZ, slug, gate: 'design', status: 'pendente' });
  } catch (e) {
    r = { status: 3, mensagem: `gates-time falhou: ${e.message}` };
  }
  if (r.status === 0) return r.mensagem;
  if (estadoAntes === null) fs.rmSync(alvoEstado, { force: true });
  else fs.writeFileSync(alvoEstado, estadoAntes);
  if (!gatesExistia) fs.rmSync(alvoGates, { force: true });
  for (const d of pastasNovas) {
    try {
      fs.rmdirSync(d);
    } catch {
      break; // tem conteúdo de outro: fica
    }
  }
  console.error(r.mensagem);
  process.exit(r.status);
}

// `/docs/rainforest/` no info/exclude do git common dir (vale em todos os worktrees do clone e
// não aparece no diff). Idempotente; o que já havia no arquivo fica como estava.
function garantirExclude(top) {
  try {
    const r = gitNoTopo(top, ['rev-parse', '--git-common-dir']);
    if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'git rev-parse --git-common-dir falhou');
    const arq = path.resolve(top, r.stdout.trim(), 'info', 'exclude');
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    const texto = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
    if (texto.split(/\r?\n/).includes(LINHA_EXCLUDE)) {
      console.log(`exclude: a linha ${LINHA_EXCLUDE} ja estava em ${arq}`);
      return;
    }
    const eol = texto.includes('\r\n') ? '\r\n' : '\n';
    const quebra = texto && !texto.endsWith('\n') ? eol : '';
    fs.appendFileSync(arq, `${quebra}${LINHA_EXCLUDE}${eol}`);
    console.log(`exclude: linha ${LINHA_EXCLUDE} gravada em ${arq}`);
  } catch (e) {
    console.error(`AVISO: nao gravei ${LINHA_EXCLUDE} no info/exclude (${e.message}). Acrescente a linha a mao.`);
  }
}

// ------------------------------------ marcar em repositório conduzido (D4, D10, D13, D14, D20)
//
// Mesmo require tardio do gates-time. Lib ausente num fluxo conduzido recusa: calado, o estágio
// fecharia sem o gate.

const LIB_PLANO_TIME = path.join(__dirname, 'plano-time.cjs');

function recusarMarcar(status, mensagem) {
  console.error(mensagem);
  process.exit(status);
}

function libDoTime(arquivo) {
  if (!fs.existsSync(arquivo)) {
    recusarMarcar(2, `RECUSADO: fluxo conduzido sem ${path.basename(arquivo)} em ${path.dirname(arquivo)}: o estágio não fecha sem ele.`);
  }
  try {
    return require(arquivo);
  } catch (e) {
    return recusarMarcar(3, `RECUSADO: ${path.basename(arquivo)} não carregou: ${e.message}`);
  }
}

// O `-plan.md` do time tem de ser o gerado do plano de máquina (D10).
function conferirPlanoDoTime(slug, estagio) {
  if (estagio !== 'plano' && estagio !== 'fechar') return;
  const r = libDoTime(LIB_PLANO_TIME).conferir({ slug, raiz: RAIZ });
  if (r.status !== 0) recusarMarcar(r.status, r.mensagem);
}

function exigirVerifyAprovado(slug) {
  let status = 'ausente';
  let alvo = `${slug}.gates.json`;
  try {
    alvo = caminhoDoc('gates', slug, { raiz: RAIZ });
    const gates = JSON.parse(fs.readFileSync(path.join(RAIZ, alvo), 'utf8'));
    if (gates && gates.verify) status = gates.verify.status;
  } catch (_) {
    // arquivo ausente ou ilegível conta como não aprovado
  }
  if (status !== 'aprovado') {
    recusarMarcar(2, `RECUSADO: 'fechar' exige o gate verify aprovado em ${alvo} (está: ${status}).`);
  }
}

// Gate do código vale para o código em que foi gravado, seja o `verify` do dev, seja o de máquina.
// Refazer revisar e verificar sem reabrir não tira nenhum, então o fechar compara o commit de cada
// um com o alvo. O commit mora no registro local da condução: sem ele (outra máquina) não dá para
// comparar, e o gate se refaz.
function exigirGatesDoCodigoAtual(slug, estado, alvo) {
  let gates = [];
  try {
    gates = libDoTime(LIB_GATES).commitsDosGates({ raiz: RAIZ, slug });
  } catch (e) {
    recusarMarcar(2, `RECUSADO: não deu para ler em que commit os gates foram gravados: ${e.mensagem || e.message}`);
  }
  const mudouDesde = new Map();
  const linhas = [];
  for (const { gate, head, apagado } of gates) {
    if (apagado) {
      linhas.push(`  ${gate}: apagado do .gates.json depois de gravado`);
      continue;
    }
    if (!head || gitNoTopo(RAIZ, ['cat-file', '-e', `${head}^{commit}`]).status !== 0) {
      linhas.push(`  ${gate}: sem commit gravado nesta máquina`);
      continue;
    }
    if (!mudouDesde.has(head)) mudouDesde.set(head, arquivosDeCodigoDesde(head, slug, estado, alvo));
    const mudou = mudouDesde.get(head);
    if (mudou.length) linhas.push(`  ${gate}: código alterado depois dele: ${mudou.join(', ')}`);
  }
  if (!linhas.length) return;
  recusarMarcar(2, [
    "RECUSADO: 'fechar' com gate que não fala do código atual:",
    ...linhas,
    "Refaça cada um sobre o código commitado e grave de novo com o gates-time.cjs. O 'verify' leva a nova frase do dev; o 'spec_review' sai do marcar do 'revisar'.",
  ].join('\n'));
}

// Recusas do design, do revisar e do fechar, e o gate que o estágio grava (null quando não grava).
function pedidoDeGate(slug, estagio, estado, extra) {
  if (estagio === 'fechar') exigirVerifyAprovado(slug);
  if (!['design', 'plano', 'revisar'].includes(estagio)) return null;
  libDoTime(LIB_GATES);
  if (estagio === 'plano') {
    return { gate: 'plan', status: 'ok', json: { file: caminhoDoc('plano-time', slug, { raiz: RAIZ }) } };
  }
  if (estagio === 'revisar') {
    const vereditos = (estado.revisar && estado.revisar.vereditos) || [];
    const ultimo = vereditos.filter((v) => v.veredito === 'ok').pop();
    if (!ultimo || typeof ultimo.agente !== 'string' || !ultimo.agente.trim()) {
      recusarMarcar(2, "RECUSADO: 'revisar' em fluxo conduzido exige um veredito ok com agente gravado: é ele que assina o spec_review. Rode 'exigir --estagio revisar' e despache o revisor.");
    }
    return { gate: 'spec_review', status: 'ok', json: { agente: ultimo.agente } };
  }
  // Retomada em outra máquina: a aprovação que vale é a que veio no git, com quem a deu. Decisão ou
  // frase nova no --json é aprovação nova, e segue o caminho de sempre.
  const semNovidade = extra.decisao === undefined && extra.ok === undefined;
  if (estado.conducao.retomada && semNovidade && designAprovadoNoTime(caminhoDoc('gates', slug, { raiz: RAIZ }))) {
    console.log('design: fica a aprovação que veio no git; o gate não foi regravado.');
    return null;
  }
  const decisao = ehObjetoSimples(extra.decisao) ? extra.decisao : {};
  const vazio = (v) => typeof v !== 'string' || !v.trim();
  const faltam = [
    ...(vazio(extra.ok) ? ['ok'] : []),
    ...['escolha', 'alternativa_descartada', 'motivo', 'quem'].filter((k) => vazio(decisao[k])).map((k) => `decisao.${k}`),
  ];
  if (faltam.length) {
    recusarMarcar(2, `RECUSADO: 'design' aprovado em fluxo conduzido exige no --json: ${faltam.join(', ')} (texto não vazio; 'ok' é a frase literal do dev).`);
  }
  const json = extra.doc === undefined ? { decisao } : { doc: extra.doc, decisao };
  return { gate: 'design', status: 'aprovado', ok: extra.ok, json };
}

function chamarGatesDoTime(funcao, pedido) {
  let r;
  try {
    r = libDoTime(LIB_GATES)[funcao]({ raiz: RAIZ, ...pedido });
  } catch (e) {
    r = { status: 3, mensagem: `gates-time falhou: ${e.message}` };
  }
  if (r.status !== 0) recusarMarcar(r.status, r.mensagem);
  if (r.mensagem) console.log(r.mensagem);
}

const gravarGateDoTime = (slug, pedido) => chamarGatesDoTime('gravar', { slug, ...pedido });

// Reaberto o 'executar', o código vai mudar: o que o dev e as máquinas aprovaram era o código
// antigo. O `verify` só mora no .gates.json, e sem isto o 'fechar' passaria com ele.
const invalidarGatesDoTime = (slug) => chamarGatesDoTime('invalidar', { slug });

// Item do mapa com `extensoes` (D13) só é cobrado quando a demanda traz arquivo com uma delas.
// Sem como listar a demanda (null), cobra.
function itensDaDemanda(itens, raiz) {
  if (!itens.some((i) => i.extensoes)) return itens;
  let arquivos = null;
  if (fs.existsSync(LIB_GATES)) {
    try {
      arquivos = require(LIB_GATES).arquivosDaDemanda(raiz);
    } catch (_) {
      arquivos = null;
    }
  }
  if (arquivos === null) return itens;
  const presentes = new Set(arquivos.map((a) => path.extname(a).toLowerCase()));
  return itens.filter((i) => !i.extensoes || i.extensoes.some((x) => presentes.has(String(x).toLowerCase())));
}

// -------------------------------------------- carimbo de veredito por tarefa (D8)
//
// O `plan_state.mjs` de um plugin de terceiro carimba cada veredito por
// sessão/tarefa/iteração, e o `resume` dele re-marca o que não bate mais. O
// nosso `revisar` já trava HEAD/snapshot contra mutação (ver acima), mas uma
// TAREFA aceita dentro de `executar` não sabia em que base foi aceita — se o
// HEAD do worktree seguir andando (rebase, merge, outro commit), a retomada
// não tinha como saber que aquele veredito foi dado contra árvore que já não
// existe mais. `D9 (descartada)`: nunca vimos essa retomada quebrar de fato,
// então isto AVISA, não trava — trava sem incidente é trava que se contorna.
//
// `carimbos` é PERSISTENTE, não `CAMPO_EFEMERO`: cada `marcar --estagio
// executar` que traz `carimbos` no `--json` ANEXA ao histórico, nunca
// substitui — por isso o merge genérico mais abaixo (`{...baseAnterior,
// ...extra}`) não pode receber o array cru do usuário: `processarCarimbos`
// reescreve `extra.carimbos` como "o que já existia + o que chegou agora",
// para que aquele merge grave a lista completa.

const SESSAO_DESCONHECIDA = 'desconhecida';

/** ISO UTC — ao contrário de `hoje()` (local, para leitura humana), o carimbo
 *  é para comparação de máquina entre sessões e fusos. */
function agoraIso() {
  return new Date().toISOString();
}

/**
 * Lê o arquivo do plano e retorna o maior número de tarefa.
 * Fallback para `blocoPlano.tarefas` se arquivo não existe.
 * Reusa o mesmo leitor de `### <n>.` que a validação de `mutacao` usa.
 *
 * @returns {number|null} maior número de tarefa do arquivo ou fallback, ou null
 */
function tetoDeTarefasDoPlano(slug, blocoPlano) {
  const nums = extrairNumerosTarefa(slug, { plano: blocoPlano });
  if (nums === null || nums.size === 0) {
    // Arquivo não existe ou sem tarefas: use fallback
    return blocoPlano && typeof blocoPlano.tarefas === 'number' ? blocoPlano.tarefas : null;
  }
  // Devolver o maior número
  return Math.max(...Array.from(nums));
}

/**
 * Valida e funde `extra.carimbos` (se vier no `--json`) com os carimbos já
 * gravados no bloco anterior do estágio. Efeito colateral: quando passa e há
 * `extra.carimbos`, SUBSTITUI `extra.carimbos` pela lista completa (antiga +
 * nova), já com `iteracao`, `sessao` e `ts` calculados.
 *
 * @returns {string|null} mensagem de recusa, ou null se passou/não se aplica
 */
function processarCarimbos(estagio, blocoAnterior, extra, estado, slug) {
  if (estagio !== 'executar') return null;
  if (!Object.prototype.hasOwnProperty.call(extra, 'carimbos')) return null;

  const forma = 'Ex.: --json \'{"carimbos":[{"tarefa":1,"hash_base":"<sha>"}]}\'';
  const entrada = extra.carimbos;
  if (!Array.isArray(entrada)) {
    return `RECUSADO: 'carimbos' precisa ser uma lista.\n${forma}`;
  }

  const existentes = Array.isArray(blocoAnterior && blocoAnterior.carimbos)
    ? blocoAnterior.carimbos
    : [];
  const acumulado = existentes.slice();
  // CLAUDE_CODE_SESSION_ID é o nome real que o Claude Code exporta;
  // CLAUDE_SESSION_ID é reserva só para host que exporte o nome antigo
  // (medido em 2026-09-15: CLAUDE_SESSION_ID não existe no ambiente do
  // Claude Code — ver hooks/lib/ledger-fluxos.cjs para a limitação de
  // subagente/CLAUDE_CODE_PARENT_SESSION_ID, que vale igual aqui).
  const sessao = process.env.CLAUDE_CODE_SESSION_ID || process.env.CLAUDE_SESSION_ID || SESSAO_DESCONHECIDA;
  const ts = agoraIso();

  // Validar se plano.tarefas está gravado e tarefa está dentro do intervalo
  const blocoPlano = estado && estado.plano;
  const limiteMaxTarefa = tetoDeTarefasDoPlano(slug, blocoPlano);

  for (let i = 0; i < entrada.length; i += 1) {
    const item = entrada[i];
    const onde = `carimbos[${i}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `RECUSADO: ${onde} nao e um objeto.\n${forma}`;
    }
    const tarefa = item.tarefa;
    if (typeof tarefa !== 'number' || !Number.isFinite(tarefa)) {
      return `RECUSADO: ${onde} nao tem 'tarefa' numerica.\n${forma}`;
    }
    // Se plano.tarefas foi gravado, validar se tarefa está em 1..tarefas
    if (limiteMaxTarefa !== null && (tarefa < 1 || tarefa > limiteMaxTarefa)) {
      return `RECUSADO: carimbo da tarefa ${tarefa} fora do plano (1..${limiteMaxTarefa}).`;
    }
    const hash = item.hash_base;
    if (typeof hash !== 'string' || !/^[0-9a-f]{7,}$/i.test(hash)) {
      return `RECUSADO: ${onde} (tarefa ${tarefa}) precisa de 'hash_base' com 7 ou mais caracteres hexadecimais.\n${forma}`;
    }
    if (hashEhCommit(hash) === false) {
      return `RECUSADO: ${onde} (tarefa ${tarefa}): hash_base ${hash} nao e commit deste repositorio — use git rev-parse.`;
    }
    const iteracao = 1 + acumulado.filter((c) => c && c.tarefa === tarefa).length;
    acumulado.push({ tarefa, hash_base: hash, iteracao, sessao, ts });
  }

  extra.carimbos = acumulado;
  return null;
}

/** Dos carimbos de `executar`, o mais recente (maior `iteracao`) de cada tarefa —
 *  "não repetir iterações velhas" do critério 2 do plano. */
function carimbosMaisRecentes(carimbos) {
  const porTarefa = new Map();
  for (const c of carimbos) {
    if (!c || typeof c !== 'object') continue;
    const atual = porTarefa.get(c.tarefa);
    if (!atual || (c.iteracao || 0) >= (atual.iteracao || 0)) {
      porTarefa.set(c.tarefa, c);
    }
  }
  return Array.from(porTarefa.values());
}

/** `true`/`false` quando `git merge-base --is-ancestor` responde 0 ou 1; `null`
 *  quando o git falhou, o hash é inválido, ou o cwd não é um repositório —
 *  nesses casos não há como avisar, e o design é explícito: não avisar. */
function ehAncestralDoHead(hash) {
  let r;
  try {
    r = spawnSync(caminhoExecutavel('git'), ['merge-base', '--is-ancestor', hash, 'HEAD'], {
      cwd: process.cwd(),
      stdio: 'ignore',
    });
  } catch (_) {
    return null;
  }
  if (!r || r.error) return null;
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null; // fatal (nao e repo, hash desconhecido, etc.) — nao avisar
}

/** D4: `true` quando `hash` resolve a commit do repositorio da raiz do estado
 *  (RAIZ); `false` quando a RAIZ e um repositorio e o hash nao resolve a commit
 *  nele (inexistente, ou objeto que nao e commit); `null` quando a RAIZ nao e
 *  repositorio git ou o git nao chegou a responder — fora de repositorio a checagem nao roda, como em
 *  `ehAncestralDoHead`. */
function hashEhCommit(hash) {
  let dentro;
  try {
    dentro = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--is-inside-work-tree'], {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (_) {
    return null;
  }
  if (!dentro || dentro.error || dentro.status !== 0 || dentro.stdout.trim() !== 'true') return null;

  let r;
  try {
    r = spawnSync(caminhoExecutavel('git'), ['cat-file', '-e', `${hash}^{commit}`], {
      cwd: RAIZ,
      stdio: 'ignore',
    });
  } catch (_) {
    return null;
  }
  if (!r || r.error) return null;
  return r.status === 0;
}

/** Roda no `proximo` e no `ler`: um aviso em stderr por tarefa cujo carimbo
 *  mais recente não é ancestral do HEAD do cwd. NUNCA muda o exit code. */
function avisarCarimbosDivergentes(estado) {
  const carimbos = estado && estado.executar && estado.executar.carimbos;
  if (!Array.isArray(carimbos) || carimbos.length === 0) return;

  const recentes = carimbosMaisRecentes(carimbos)
    .slice()
    .sort((a, b) => (a.tarefa || 0) - (b.tarefa || 0));
  for (const c of recentes) {
    if (!c.hash_base) continue;
    if (ehAncestralDoHead(c.hash_base) === false) {
      const sha7 = String(c.hash_base).substring(0, 7);
      console.error(`aviso: tarefa ${c.tarefa} aceita na base ${sha7}, que nao esta neste HEAD — re-conferir antes de retomar`);
    }
  }
}

// ---------------------------------------------------------------- integradas e retomada (D4, D5)

/**
 * `integradas` (D4): tarefas já integradas E marcadas, no bloco `executar`. Funde com a
 * lista anterior, como `carimbos`: cada `marcar` acrescenta, nunca troca. Recusa antes
 * de gravar se não for lista de inteiros positivos.
 *
 * @returns {string|null} mensagem de recusa, ou null
 */
function processarIntegradas(estagio, blocoAnterior, extra) {
  if (estagio !== 'executar') return null;
  if (!Object.prototype.hasOwnProperty.call(extra, 'integradas')) return null;
  const forma = 'Ex.: --json \'{"integradas":[1,2]}\'';
  const entrada = extra.integradas;
  if (!Array.isArray(entrada) || entrada.some((n) => !Number.isInteger(n) || n < 1)) {
    return `RECUSADO: 'integradas' precisa ser uma lista de inteiros positivos.\n${forma}`;
  }
  const existentes = Array.isArray(blocoAnterior && blocoAnterior.integradas) ? blocoAnterior.integradas : [];
  extra.integradas = [...new Set([...existentes, ...entrada])].sort((a, b) => a - b);
  return null;
}

/**
 * Números de tarefa com trailer `Rainforest-Tarefa: <slug>#<n>` nos commits da branch
 * que não estão na padrão (`<merge-base>..HEAD`). Trailer de outro slug não conta: o
 * número só vale para o fluxo que o escreveu. A sentinela é o git, não o JSON (D4).
 */
function tarefasComTrailer(slug) {
  const padrao = branchPadrao(RAIZ);
  const mb = spawnSync(caminhoExecutavel('git'), ['merge-base', 'HEAD', `origin/${padrao}`], {
    cwd: RAIZ, encoding: 'utf8', stdio: 'pipe',
  });
  // Sem `origin/<padrão>` (repo só local), lê o histórico inteiro do HEAD: o trailer
  // carrega o slug, então commit de outro fluxo continua não contando.
  const intervalo = mb.status === 0 ? `${mb.stdout.trim()}..HEAD` : 'HEAD';
  const log = execFileSync(caminhoExecutavel('git'), [
    'log', intervalo, '--format=%(trailers:key=Rainforest-Tarefa,valueonly)',
  ], { cwd: RAIZ, encoding: 'utf8' });
  const nums = new Set();
  for (const linha of log.split('\n')) {
    const t = linha.trim();
    const i = t.lastIndexOf('#');
    if (i < 0 || t.slice(0, i) !== slug) continue;
    const n = t.slice(i + 1);
    if (/^[1-9][0-9]*$/.test(n)) nums.add(Number(n));
  }
  return nums;
}

/**
 * `retomar` (D5): o que a sessão nova faz ao pegar um `executar` pela metade. Lê as
 * camadas do plano (`depende de:`), o trailer dos commits e o bloco `executar`, e
 * devolve JSON. `re_marcar`: integrada no git e não marcada no estado. `redespachar`:
 * em voo sem trailer, que volta do zero. `proxima_camada`: a primeira camada com tarefa
 * ainda não marcada, listando o que nela falta (null quando tudo está marcado).
 *
 * Convenção do `em_voo`: cada item traz `tarefa` começando pelo número ("3 painel").
 * Só o número importa aqui. `em_voo` é efêmero e some no `ok`: ausente conta como vazio.
 */
function calcularRetomada(slug) {
  if (!slug || !fs.existsSync(caminho(slug))) {
    throw new Error(`erro: ${slug || '(sem slug)'} nao existe — rode 'iniciar' primeiro`);
  }
  const estado = ler(slug);
  const planoArq = docDoEstagio('planos', slug, estado);
  if (!planoArq || !fs.existsSync(planoArq)) {
    throw new Error(`erro: plano de ${slug} nao existe em ${planoArq}`);
  }
  const { extrairTarefas, lerMarkdown } = require('./conferir-fluxo.cjs');
  const { calcularCamadas, ErroCamadas, parseDependencias } = require('./lib/camadas.cjs');
  const conteudo = lerMarkdown(planoArq);
  if (conteudo === null) {
    throw new Error(`erro: nao consegui ler o plano ${planoArq}`);
  }
  let calc;
  try {
    calc = calcularCamadas(extrairTarefas(conteudo).map((t) => ({
      numero: t.numero,
      dependeDe: parseDependencias(t.dependeDe),
      arquivos: t.arquivos,
      paralelaDeclarada: t.paralelaDeclarada,
    })));
  } catch (e) {
    if (!(e instanceof ErroCamadas)) throw e;
    throw new Error(`RECUSADO: ${e.message}`);
  }

  const comTrailer = tarefasComTrailer(slug);
  const exec = estado.executar || {};
  const contadas = new Set(Array.isArray(exec.integradas) ? exec.integradas : []);
  const emVooNums = new Set();
  for (const a of Array.isArray(exec.em_voo) ? exec.em_voo : []) {
    const m = a && typeof a.tarefa === 'string' ? a.tarefa.match(/^\s*(\d+)/) : null;
    if (m) emVooNums.add(Number(m[1]));
  }

  const numeros = calc.camadas.flat().sort((a, b) => a - b);
  const camadaDe = new Map();
  calc.camadas.forEach((c, i) => c.forEach((n) => camadaDe.set(n, i + 1)));

  const reMarcar = [];
  const redespachar = [];
  // Contada no JSON sem commit com trailer: o estado afirma uma integração que o git não
  // tem (D4). Não vira `integrada`; sai listada para a sessão olhar.
  const semTrailer = [];
  for (const n of numeros) {
    if (comTrailer.has(n) && !contadas.has(n)) reMarcar.push(n);
    if (!comTrailer.has(n) && emVooNums.has(n)) redespachar.push(n);
    if (!comTrailer.has(n) && contadas.has(n)) semTrailer.push(n);
  }

  const estadoDe = (n) => (comTrailer.has(n) ? 'integrada' : emVooNums.has(n) ? 'em_voo' : 'pendente');
  const feita = (n) => comTrailer.has(n) && contadas.has(n);
  // A camada é a primeira com tarefa ainda não marcada; lista o que falta nela. Uma tarefa
  // integrada no git e não marcada aparece aqui e também em `re_marcar`.
  let proxima = null;
  for (const c of calc.camadas) {
    const faltam = c.filter((n) => !feita(n));
    if (faltam.length) { proxima = faltam; break; }
  }

  return {
    tarefas: numeros.map((n) => ({ numero: n, estado: estadoDe(n), camada: camadaDe.get(n) })),
    re_marcar: reMarcar,
    redespachar,
    contadas_sem_trailer: semTrailer,
    proxima_camada: proxima,
  };
}

function retomar(slug) {
  let r;
  try {
    r = calcularRetomada(slug);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  console.log(JSON.stringify(r, null, 2));
}

/**
 * Modelo do painel (D6, D7): o que `scripts/painel-fluxo.cjs` desenha. Sai de
 * `calcularRetomada` (uma leitura de camada e estado por tarefa, não duas) e do estado,
 * e não depende de módulo nenhum do painel, para o `marcar` e o CLI do painel não
 * formarem ciclo de `require`. `parado` lista o estágio que travou (reprovado ou flaky),
 * para o painel dizer se o fluxo parou sem o leitor adivinhar pela cor.
 */
function modeloDoPainel(slug) {
  const ret = calcularRetomada(slug);
  const estado = ler(slug);
  const { extrairTarefas, lerMarkdown } = require('./conferir-fluxo.cjs');
  const titulos = new Map(extrairTarefas(lerMarkdown(docDoEstagio('planos', slug, estado)))
    .map((t) => [t.numero, t.nome]));
  const emVoo = new Map();
  for (const a of Array.isArray((estado.executar || {}).em_voo) ? estado.executar.em_voo : []) {
    const m = a && typeof a.tarefa === 'string' ? a.tarefa.match(/^\s*(\d+)/) : null;
    if (m) emVoo.set(Number(m[1]), typeof a.agente === 'string' ? a.agente : null);
  }
  const etapas = ['arqueologia', 'design', 'plano', ...EXECUCAO];
  const datas = etapas.map((e) => (estado[e] && estado[e].em) || '').filter(Boolean).sort();
  const parado = etapas
    .filter((e) => estado[e] && (estado[e].status === 'reprovado' || estado[e].status === 'flaky'))
    .map((e) => ({ estagio: e, status: estado[e].status }));
  const revisar = estado.revisar || {};
  // Iteração do laço por tarefa (D6): o carimbo mais recente de cada uma. Sem carimbo, não há número.
  const iteracoes = new Map(carimbosMaisRecentes(Array.isArray((estado.executar || {}).carimbos)
    ? estado.executar.carimbos : []).map((c) => [c.tarefa, c.iteracao]));
  return {
    slug,
    titulo: estado.titulo || slug,
    projeto: RAIZ,
    estagio_atual: proximo(estado),
    ultimo_marcar: datas.length ? datas[datas.length - 1] : null,
    parado,
    veredito_revisar: revisar.status === 'ok' || revisar.status === 'reprovado' ? revisar.status : null,
    tarefas: ret.tarefas.map((t) => ({
      numero: t.numero,
      titulo: titulos.get(t.numero) || '',
      camada: t.camada,
      estado: t.estado,
      agente: emVoo.get(t.numero) || null,
      iteracao: Number.isInteger(iteracoes.get(t.numero)) ? iteracoes.get(t.numero) : null,
    })),
    re_marcar: ret.re_marcar,
    proxima_camada: ret.proxima_camada,
  };
}

/**
 * Regenera o painel ao fim de `marcar` de executar, revisar e verificar (D6). Falha em
 * qualquer ponto vira aviso no stderr, e o `marcar` segue com o mesmo exit: o painel é
 * leitura do estado, não parte da gravação.
 */
function regenerarPainel(slug) {
  try {
    const { gravarPainel } = require(path.join(__dirname, 'painel-fluxo.cjs'));
    gravarPainel(modeloDoPainel(slug));
  } catch (e) {
    console.error(`aviso: painel: ${e && e.message ? e.message : e}`);
  }
}

// ---------------------------------------------------------------- CLI

// Flags aceitas por subcomando. Qualquer flag fora desta lista e recusada ANTES
// de qualquer gravacao. Flags globais (que se aplicam a multiplos subcomandos)
// nao sao repetidas — estao listadas uma vez como aceitas universalmente.
const FLAGS_POR_SUBCOMANDO = {
  iniciar: ['slug', 'titulo', 'pasta'],
  ler: ['slug'],
  deixado: ['slug'],
  destinar: ['slug', 'estagio', 'json'],
  pendencia: ['slug', 'texto'],
  marcar: ['slug', 'estagio', 'status', 'json', 'raiz'],
  proximo: ['slug'],
  exigir: ['slug', 'estagio'],
  liberar: ['slug', 'estagio', 'rodada-extra'],
  listar: [],
  concluido: ['slug'],
  veredito: ['slug', 'estagio', 'veredito', 'agente', 'agente-id', 'transcrito'],
  'registrar-flake': ['slug', 'tarefa', 'gate'],
  'liberar-teto': ['slug', 'motivo'],
  retomar: ['slug'],
  leve: ['motivo', 'repo'],
  decidir: ['slug', 'pergunta', 'escolha', 'porque'],
  decididos: ['slug'],
  reabrir: ['slug', 'estagio', 'motivo'],
};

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

/**
 * Valida que todas as flags passadas estao na lista de aceitas para o subcomando.
 * Recusa com exit 1 e mensagem clara se achar flag desconhecida ANTES de gravar nada.
 */
function validarFlagsDesconhecidas(cmd) {
  const flagsAceitas = FLAGS_POR_SUBCOMANDO[cmd];
  if (!flagsAceitas) return; // comando inexistente: sera reportado em outro lugar

  const todasAsFlags = new Set();
  for (let i = 2; i < process.argv.length; i++) {
    const arg_str = process.argv[i];
    // #470: o valor de --texto e texto livre do painel (ex.: "-- TODO" de um SQL) e nunca
    // e lido como flag.
    if (arg_str === '--texto') {
      todasAsFlags.add('texto');
      i++;
      continue;
    }
    if (arg_str.startsWith('--')) {
      const nomeDaFlag = arg_str.substring(2);
      // As flags sao nome/valor em pares: --flag valor, ou --flag valor --proxima valor
      // Precisamos extrair SO o nome da flag (antes do espaco/proximo--)
      todasAsFlags.add(nomeDaFlag);
    }
  }

  const desconhecidas = Array.from(todasAsFlags).filter((f) => !flagsAceitas.includes(f));

  // Ponto unico de mutacao: a linha abaixo e o alvo da mutacao de teste
  if (desconhecidas.length > 0) {
    console.error(`flag desconhecida: --${desconhecidas[0]}`);
    process.exit(1);
  }
}

function main() {
  const cmd = process.argv[2];

  // Validar flags desconhecidas ANTES de qualquer acao
  validarFlagsDesconhecidas(cmd);

  if (cmd === 'listar') {
    if (!fs.existsSync(DIR_ESTADO)) return console.log('(nenhum trabalho em andamento)');
    const arquivos = fs.readdirSync(DIR_ESTADO).filter((f) => f.endsWith('.json'));
    if (!arquivos.length) return console.log('(nenhum trabalho em andamento)');
    let impressos = 0;
    for (const f of arquivos) {
      const e = JSON.parse(fs.readFileSync(path.join(DIR_ESTADO, f), 'utf8'));
      if (soLeve(e)) continue; // registro de `leve` não é trabalho em andamento
      const p = proximo(e);
      console.log(`${e.slug}  ${p ? `-> ${p}` : '(completo)'}  ${e.titulo}`);
      impressos++;
    }
    if (!impressos) console.log('(nenhum trabalho em andamento)');
    return;
  }

  if (cmd === 'concluido') {
    const slugArg = arg('slug', false);

    if (!slugArg) {
      // Varredura sem slug: todos os arquivos de DIR_ESTADO. Sem diretório ou
      // sem arquivo nenhum, não há fluxo aberto — sai 0 (mesmo fail-open do
      // `listar`, que também não trata ausência de estado como erro).
      if (!fs.existsSync(DIR_ESTADO)) return;
      const arquivos = fs.readdirSync(DIR_ESTADO).filter((f) => f.endsWith('.json'));
      if (!arquivos.length) return;

      const abertos = [];
      let houve_erro = false;
      for (const f of arquivos) {
        const arquivo_completo = path.join(DIR_ESTADO, f);
        let e;
        try {
          e = JSON.parse(fs.readFileSync(arquivo_completo, 'utf8'));
          // Conteúdo deve ser um objeto; valores primitivos são ilegíveis.
          // O nome do tipo tem de ser o que ESTÁ no arquivo: `typeof null` é
          // `'object'`, e a primeira versão desta mensagem chamava `null` de
          // "array" por causa disso. Mensagem que erra sobre o que leu é a
          // mesma família de defeito que este fluxo inteiro veio fechar.
          if (e === null || typeof e !== 'object' || Array.isArray(e)) {
            const nome =
              e === null ? 'null'
              : Array.isArray(e) ? 'array'
              : { number: 'número', string: 'texto', boolean: 'booleano' }[typeof e] || typeof e;
            throw new Error(`conteúdo deve ser um objeto, não ${nome}`);
          }
          const p = proximo(e);
          if (p) abertos.push({ slug: e.slug, estagio: p });
        } catch (err) {
          // Arquivo não conseguiu ser lido, parseado, ou validado: reportar e marcar erro
          console.error(`erro: não consegui ler ${arquivo_completo}: ${err.message}`);
          houve_erro = true;
          continue;
        }
      }

      // Se houve erro ao ler qualquer arquivo, sair 1 (erro) mesmo que tenha abertos
      if (houve_erro) {
        for (const a of abertos) {
          console.log(`${a.slug}  -> ${a.estagio}`);
        }
        process.exit(1);
      }

      if (!abertos.length) return;

      for (const a of abertos) {
        console.log(`${a.slug}  -> ${a.estagio}`);
      }
      process.exit(2);
    }

    try {
      validarSlug(slugArg);
    } catch (err) {
      console.error(`erro: ${err.message}`);
      process.exit(1);
    }
    const e = ler(slugArg);
    if (!e) {
      console.error(`erro: ${slugArg} nao existe — rode 'iniciar' primeiro`);
      process.exit(1);
    }
    const p = proximo(e);
    if (!p) return;
    console.log(p);
    process.exit(2);
  }

  if (cmd === 'retomar') {
    retomar(arg('slug'));
    return;
  }

  if (cmd === 'leve') {
    // Caminho declarado do hotfix mecânico (D6, D7). Toda recusa sai 2 ANTES de gravar.
    const motivo = arg('motivo', false);
    if (motivo === null || motivo.trim() === '') {
      console.error('RECUSADO: falta --motivo "<por quê>" (texto não vazio). O motivo é o rastro do caminho leve.');
      process.exit(2);
    }
    // --repo (#430, emenda 2): o leve grava no repositório indicado, não no do cwd.
    // Sem a flag, os caminhos seguem RAIZ e o git lê a branch do cwd, como antes.
    const repoArg = arg('repo', false);
    if (process.argv.includes('--repo') && (repoArg === null || repoArg.trim() === '')) {
      console.error('RECUSADO: falta o caminho em --repo "<raiz do repositório>".');
      process.exit(2);
    }
    const raizLeve = repoArg ? path.resolve(repoArg) : RAIZ;
    const dirGit = repoArg ? raizLeve : process.cwd();
    if (repoArg) {
      // Tem de ser a raiz do repositório: `git` sobe até o pai em silêncio, e o leve
      // iria parar no repositório errado.
      const top = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--show-toplevel'], {
        cwd: raizLeve,
        encoding: 'utf8',
        stdio: 'pipe',
      });
      const ehRaiz = top.status === 0 && fs.realpathSync.native(top.stdout.trim()) === fs.realpathSync.native(raizLeve);
      if (!ehRaiz) {
        console.error(`RECUSADO: --repo ${repoArg} não é a raiz de um repositório git. Aponte para o diretório de topo do repositório.`);
        process.exit(2);
      }
    }
    const ref = spawnSync(caminhoExecutavel('git'), ['symbolic-ref', '-q', '--short', 'HEAD'], {
      cwd: dirGit,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    if (ref.status !== 0) {
      console.error('RECUSADO: HEAD destacado. O leve vale por branch: crie a sua antes (git switch -c fluxo/<nome>).');
      process.exit(2);
    }
    const branch = ref.stdout.trim();
    const registro = { motivo: motivo.trim(), data: hoje() };
    const dirEstadoLeve = path.join(raizLeve, 'docs', 'rainforest', 'estado');
    const temEstado = fs.existsSync(dirEstadoLeve);
    const pastaPlanos = path.join(raizLeve, 'docs', 'plans');
    // `docs/plans` pode ser ARQUIVO: readdirSync dá ENOTDIR. Nesse caso não há gates,
    // e a recusa abaixo diz o que falta (2026-12-04-verificar-baratas, D3).
    let temGates = false;
    try {
      temGates = fs.existsSync(pastaPlanos) && fs.readdirSync(pastaPlanos).some((f) => f.endsWith('.gates.json'));
    } catch (e) {
      if (e.code !== 'ENOTDIR') throw e;
    }
    if (!temEstado && !temGates) {
      console.error('RECUSADO: nem docs/rainforest/estado/ nem docs/plans/*.gates.json neste repositório. Sem trilho de fluxo não há o que pular.');
      process.exit(2);
    }
    if (!temEstado) {
      // Trilho protheus (D6): o registro vai ao mapa sob o git-common-dir, nunca à
      // árvore de trabalho; aceito em qualquer branch, inclusive a padrão (D7).
      const arq = caminhoMapaProtheus(dirGit);
      if (!arq) {
        console.error('RECUSADO: não consegui achar o git-common-dir deste repositório.');
        process.exit(2);
      }
      let mapa = {};
      if (fs.existsSync(arq)) {
        try {
          mapa = JSON.parse(fs.readFileSync(arq, 'utf8'));
        } catch (_) {
          mapa = null;
        }
        if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) {
          console.error(`RECUSADO: ${arq} existe e não é um mapa JSON válido. Não sobrescrevo: conserte ou apague o arquivo.`);
          process.exit(2);
        }
      }
      mapa[branch] = registro;
      fs.writeFileSync(`${arq}.tmp`, `${JSON.stringify(mapa, null, 2)}\n`, 'utf8');
      fs.renameSync(`${arq}.tmp`, arq);
      console.log(`leve: '${branch}' registrado em ${arq}`);
      return;
    }
    // Trilho rainforest (D7): a regra 11 manda trabalho em worktree, então o leve não
    // vale na branch padrão.
    if (['main', 'master', branchPadrao(dirGit)].includes(branch)) {
      console.error(`RECUSADO: '${branch}' é a branch padrão. A regra 11 manda trabalho em worktree: crie a de trabalho (git worktree add .claude/worktrees/<nome> -b fluxo/<nome>) e declare o leve nela.`);
      process.exit(2);
    }
    const branchBase = branch.replace(/^.*?\//, '');
    if (branchBase === '' || branchBase.includes('/')) {
      console.error(`RECUSADO: a branch '${branch}' não vira nome de arquivo de estado (esperado uma barra só, como fluxo/<nome>).`);
      process.exit(2);
    }
    // Caminho do estado DENTRO do repositório do leve (raizLeve), nunca o da RAIZ do módulo.
    const arqLeve = (slug) => {
      validarSlug(slug);
      return path.join(dirEstadoLeve, `${slug}.json`);
    };
    // Mesmo casamento do resolver, sem olhar se o fluxo está aberto: o leve segue a branch.
    const casam = fs.readdirSync(dirEstadoLeve).filter((f) => f.endsWith('.json') && casaComBranch(f.replace(/\.json$/, ''), branchBase));
    if (casam.length > 1) {
      console.error(`RECUSADO: mais de um arquivo de estado casa com '${branch}' (${casam.join(', ')}). O leve não escolhe sozinho em qual gravar.`);
      process.exit(2);
    }
    const slugAlvo = casam.length === 1 ? casam[0].replace(/\.json$/, '') : `${hoje()}-${branchBase}`;
    let estado = { slug: slugAlvo, titulo: branch, criado_em: hoje() };
    if (casam.length === 1) {
      try {
        estado = JSON.parse(fs.readFileSync(arqLeve(slugAlvo), 'utf8'));
      } catch (_) {
        estado = null;
      }
      if (!estado || typeof estado !== 'object' || Array.isArray(estado)) {
        console.error(`RECUSADO: ${arqLeve(slugAlvo)} não é um estado legível. Não sobrescrevo: conserte o arquivo.`);
        process.exit(2);
      }
    }
    estado.leve = registro;
    fs.mkdirSync(dirEstadoLeve, { recursive: true });
    const tmpLeve = `${arqLeve(slugAlvo)}.tmp`;
    fs.writeFileSync(tmpLeve, `${JSON.stringify(estado, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpLeve, arqLeve(slugAlvo)); // atômico, como gravar()
    console.log(`leve: '${branch}' registrado em ${arqLeve(slugAlvo)}`);
    return;
  }

  const slug = arg('slug');
  try {
    validarSlug(slug);
  } catch (err) {
    console.error(`erro: ${err.message}`);
    process.exit(1);
  }

  if (cmd === 'iniciar') {
    // Arquivo só com `leve` não é fluxo: iniciar sobre ele abre o fluxo e preserva o leve.
    const existente = ler(slug);
    if (existente && !soLeve(existente)) {
      console.error(`erro: ${slug} ja existe — use 'ler' ou 'marcar'`);
      process.exit(1);
    }
    // Verificar se checkout principal está fora da branch padrão
    // Avalia o cwd REAL, nunca RAIZ: com CLAUDE_PROJECT_DIR setado, RAIZ e o
    // checkout principal mesmo quando a sessao esta num worktree linkado, e a
    // trava recusaria a sessao certa por estado de branch que ela nem enxerga
    // (revisao de 2026-09-08 reproduziu o falso positivo).
    const checkout_problema = checkoutPrincipalForaDaPadrao(process.cwd());
    if (checkout_problema) {
      const { branch, padrao } = checkout_problema;
      console.error(`RECUSADO: o checkout principal está em '${branch}', não em '${padrao}'.`);
      console.error(`git worktree add .claude/worktrees/${slug} ${branch}`);
      console.error(`git checkout ${padrao}`);
      console.error(`Clone dedicado a uma frente? Desligue a trava em .rainforest/config.json: "principal-livre": true`);
      process.exit(2);
    }
    const { top, conducao } = conducaoDoCwd(process.cwd());
    // S7 (revisao-bimestral-dez, D11): repo do trilho protheus nao abre fluxo do rainforest.
    // Nao vale quando o mapa conduz o repositorio (D1).
    if (!conducao && repoDoTrilhoProtheus(process.cwd())) {
      console.error('RECUSADO: este repositório segue o trilho protheus (docs/plans/*.gates.json, sem docs/rainforest/estado/).');
      console.error('Abra o trabalho pelo plugin protheus (/protheus:trabalhar), não pelo fluxo do rainforest.');
      console.error('Se este repositório também usa o fluxo do rainforest, crie docs/rainforest/estado/ e rode de novo.');
      process.exit(2);
    }
    const temPasta = process.argv.includes('--pasta');
    const pedida = arg('pasta', false);
    if (temPasta && (pedida === null || !pedida.trim() || pedida.startsWith('--'))) {
      recusarIniciar('RECUSADO: --pasta pede a pasta do cliente.');
    }
    if (temPasta && !conducao) {
      recusarIniciar('RECUSADO: --pasta so vale em repositorio conduzido, e este nao e.');
    }
    const e = novo(slug, arg('titulo', false));
    if (existente) e.leve = existente.leve;
    let gates = null;
    if (conducao) {
      exigirRaizNoTopo(top);
      const branch = exigirBranchDeTrabalho(top, slug);
      const destino = pastaDoCliente(top, slug, pedida);
      e.conducao = {
        territorio: conducao.nome,
        pasta: destino.pasta,
        branch,
        docs: conducao.docs,
        extensoes_exclusivas: conducao.extensoes_exclusivas,
        escritor: conducao.escritor,
      };
      if (designAprovadoNoTime(destino.gates)) {
        e.conducao.retomada = true;
        gravar(slug, e);
        gates = `retomada: ${destino.gates} ja tem o design aprovado e fica como esta.\n`
          + 'O que era local nao veio: rode o varrer.cjs, marque o design com o documento do git (a aprovacao dele ja vale) e escreva o plano de novo.';
      } else {
        gates = gravarConduzido(slug, e, destino.gates);
      }
    } else {
      gravar(slug, e);
    }
    if (conducao) garantirExclude(top);
    console.log(`iniciado: ${caminho(slug)}`);
    if (conducao) {
      console.log('o estado e local: docs/rainforest/ fica fora do git deste repositorio, nao o commite.');
      console.log(gates);
    } else {
      console.log('commite este arquivo junto com o trabalho — e por ele que outra');
      console.log('sessao, ou outro dev, retoma de onde parou.');
    }
    console.log(`proximo: ${proximo(e)}`);
    carimbarFluxo({ slug, estagio: 'design', aberto: proximo(e) });
    return;
  }

  // `veredito` grava fora do fluxo normal de leitura (linha 1470 abaixo): slug
  // inexistente sai 0 (nao 1) porque quem chama e um hook de SubagentStop —
  // ele nunca deve derrubar a sessao do revisor por um slug que nao existe
  // mais (fluxo ja fechado, encerrado, ou nunca existiu). O aviso vai so para
  // stderr.
  if (cmd === 'veredito') {
    const estagio = arg('estagio');
    const veredito = arg('veredito');
    const agente = arg('agente');
    const agenteId = arg('agente-id', false);
    const transcrito = arg('transcrito', false);
    if (!(estagio in PRE_REQUISITOS)) {
      console.error(`erro: estagio desconhecido '${estagio}'`);
      process.exit(1);
    }
    const VOCAB_VEREDITO = ['ok', 'reprovado', 'invalido'];
    if (!VOCAB_VEREDITO.includes(veredito)) {
      console.error(`erro: veredito '${veredito}' invalido — use ${VOCAB_VEREDITO.join('|')}`);
      process.exit(1);
    }
    // D12 — Tarefa 16: exit 2 (recusa deliberada, nao "comando quebrou") e
    // NADA e gravado sem um transcrito real que confirme os tres pontos de
    // `transcritoConfirmaVeredito` (dentro de subagents/, Slug do transcrito
    // == --slug, ultima linha do assistente == --veredito). `arg(...,
    // false)` devolve null sem --transcrito — a funcao ja recusa null, entao
    // as quatro recusas do criterio (sem --transcrito, fora de subagents/,
    // slug que nao bate, veredito que nao bate) caem no MESMO `if`.
    if (!transcritoConfirmaVeredito(transcrito, slug, veredito)) {
      console.error(
        `RECUSADO: 'veredito' exige --transcrito <caminho> que confirme, no arquivo: dentro de uma pasta ` +
        `'subagents', primeiro prompt com 'Slug: ${slug}', e ultima linha do assistente igual a 'VEREDITO: ${veredito}' ` +
        `(ou fora do vocabulario, se --veredito for 'invalido'). Nada foi gravado (D12).`
      );
      process.exit(2);
    }
    // D14 — Tarefa 18: o transcrito tambem tem que morar na pasta REAL de
    // sessao do Claude Code — a 2a revisao (2026-09-24) forjou um `ok` com
    // duas linhas numa pasta `subagents` qualquer em `$TEMP`, que ja
    // confirmava D12 sem confirmar nada sobre a ORIGEM do arquivo.
    if (!transcritoEmPastaDeSessaoReal(transcrito, agenteId)) {
      console.error(
        `RECUSADO: 'veredito' exige que --transcrito more na pasta real de sessao ` +
        `(<CLAUDE_CONFIG_DIR, ou ~/.claude sem ela>/projects/<projeto>/<sessao>/subagents/agent-${agenteId}.jsonl), ` +
        `com o '.meta.json' irmao de agentType 'revisor'. Nada foi gravado (D14).`
      );
      process.exit(2);
    }
    // Checagem RAPIDA fora da trava: sem ela, `Trava.entrar()` tenta abrir o
    // arquivo de lock dentro de DIR_ESTADO, que pode nem existir (projeto sem
    // nenhum `iniciar` rodado ainda — cenario real de um `Slug:` invalido
    // chegando ao hook de SubagentStop). `fs.openSync(..., 'wx')` so trata
    // EEXIST; ENOENT (diretorio ausente) sobe e derruba o processo com stack
    // trace — o oposto do "sai 0 sem gravar" que este comando promete a quem
    // o chama. A releitura DENTRO da trava, logo abaixo, continua cobrindo a
    // corrida real (slug apagado ENTRE esta checagem e a entrada na trava).
    if (!fs.existsSync(caminho(slug))) {
      console.error(`aviso: ${slug} nao existe — veredito nao gravado`);
      return;
    }
    comTravaDoFluxo(slug, () => {
      // Releitura DENTRO da trava: nunca reaproveitar o `estado` que `main()`
      // teria carregado antes do lock — outra chamada concorrente pode ter
      // gravado entre a leitura de fora e a entrada na trava.
      const estadoVivo = ler(slug);
      if (!estadoVivo) {
        console.error(`aviso: ${slug} nao existe — veredito nao gravado`);
        return;
      }
      const bloco = estadoVivo[estagio] || {};
      const vereditos = Array.isArray(bloco.vereditos) ? bloco.vereditos.slice() : [];
      // Upsert por agente_id: um mesmo subagente pode disparar SubagentStop
      // mais de uma vez (retomada), e a segunda chamada substitui a entrada
      // anterior em vez de duplicar — ver achado 7 do plano.
      const idx = agenteId ? vereditos.findIndex((v) => v.agente_id === agenteId) : -1;
      // D14 — Tarefa 18: caminho gravado junto (com ~ no lugar da pasta
      // pessoal, #340: o estado e versionado em repo publico) — deixa a forja
      // visivel (quem confere a entrada ve exatamente qual transcrito real
      // confirmou o veredito, nao so o dizer de quem despachou).
      const entrada = { agente, agente_id: agenteId, veredito, em: hoje(), transcrito: caminhoComTil(path.resolve(transcrito)) };
      if (idx === -1) {
        vereditos.push(entrada);
      } else {
        vereditos[idx] = entrada;
      }
      estadoVivo[estagio] = { ...bloco, vereditos };
      gravar(slug, estadoVivo);
    });
    return;
  }

  // `registrar-flake` (D4, D6): grava que (tarefa, gate) so passou na nova tentativa
  // nesta volta do laco e acha o flake terminal. Mesmo padrao do `veredito`:
  // grava sob trava, relendo o estado dentro dela.
  if (cmd === 'registrar-flake') {
    const tarefaTxt = arg('tarefa');
    const gate = arg('gate');
    if (!/^[1-9][0-9]*$/.test(tarefaTxt)) {
      console.error(`erro: --tarefa deve ser inteiro positivo, veio '${tarefaTxt}'`);
      process.exit(1);
    }
    if (!gate.trim()) {
      console.error('erro: --gate vazio');
      process.exit(1);
    }
    const tarefa = Number(tarefaTxt);
    if (!fs.existsSync(caminho(slug))) {
      console.error(`erro: ${slug} nao existe — rode 'iniciar' primeiro`);
      process.exit(1);
    }
    const saida = comTravaDoFluxo(slug, () => {
      const vivo = ler(slug);
      if (!vivo) return { sumiu: true };
      pausaDeTeste(slug);
      const bloco = vivo.executar || {};
      const volta = bloco.reaberturas || 0;
      const flakes = Array.isArray(bloco.flakes) ? bloco.flakes.map((f) => ({ ...f, voltas: [...f.voltas] })) : [];
      const item = flakes.find((f) => f.tarefa === tarefa && f.gate === gate);
      if (!item) flakes.push({ tarefa, gate, voltas: [volta] });
      else if (!item.voltas.includes(volta)) item.voltas.push(volta);
      vivo.executar = { ...bloco, flakes };
      const terminal = flakyTerminal(vivo);
      // O terminal anula um `liberar` anterior: o `liberar` vale uma rodada.
      if (terminal) delete vivo.executar.liberado_em;
      gravar(slug, vivo);
      return { volta, terminal };
    });
    if (saida.sumiu) {
      console.error(`erro: ${slug} nao existe — rode 'iniciar' primeiro`);
      process.exit(1);
    }
    console.log(`flake registrado: tarefa ${tarefa}, volta ${saida.volta}`);
    if (saida.terminal) {
      console.log(
        `FLAKY TERMINAL: tarefa ${saida.terminal.tarefa}, gate '${saida.terminal.gate}' so passou na nova tentativa em voltas ${saida.terminal.voltas.join(', ')}. ` +
        `Feche com: node scripts/estado.cjs marcar --slug ${slug} --estagio executar --status flaky`
      );
    }
    return;
  }

  // Comandos que acrescentam a uma lista (#545, D2 emendado): leitura, validação e gravação
  // INTEIRAS sob a trava do fluxo, relendo o estado dentro dela, como o `decidir`. Os
  // outros (marcar, exigir) leem fora da trava e a gravação mescla por campo.
  const TRAVA_NO_COMANDO = ['pendencia', 'destinar', 'liberar', 'liberar-teto', 'decidir', 'reabrir'];
  const rodarComando = () => {
  const estado = ler(slug);
  if (!estado) {
    console.error(`erro: ${slug} nao existe — rode 'iniciar' primeiro`);
    process.exit(1);
  }
  pausaDeTeste(slug);

  if (cmd === 'ler') {
    avisarCarimbosDivergentes(estado);
    return console.log(JSON.stringify(estado, null, 2));
  }

  // #449 (D6): lista markdown "deixado para depois -> destino" de todos os estagios.
  // Somente leitura: nao grava e nao carimba.
  if (cmd === 'deixado') {
    const itens = ESTAGIOS_DO_FLUXO.flatMap((e) => itensDeixados(e, estado[e]));
    return console.log(itens.length ? itens.join('\n') : 'nada ficou para depois');
  }

  // #449 (M1): grava so `destinos` num bloco que ja existe — nao muda `status`, `em`
  // nem outro campo, e nao roda gate de evidencia. E o remedio do `exigir fechar` para
  // pendencia orfa em estagio ja fechado, onde repetir o `marcar` refaria os gates.
  if (cmd === 'destinar') {
    const recusa = (msg) => { console.error(`RECUSADO: ${msg}`); process.exit(2); };
    const estagio = arg('estagio');
    const bloco = ESTAGIOS_DO_FLUXO.includes(estagio) ? estado[estagio] : null;
    if (!ehObjetoSimples(bloco)) recusa(`'${estagio}' nao tem bloco no estado de ${slug}.`);
    const j = arg('json', false);
    if (j === null) recusa('destinar exige --json \'{"destinos":[...]}\'.');
    let extra;
    try { extra = JSON.parse(j); } catch (err) { console.error(`erro: --json nao e JSON valido: ${err.message}`); process.exit(1); }
    if (!ehObjetoSimples(extra) || Object.keys(extra).length !== 1 || !Object.prototype.hasOwnProperty.call(extra, 'destinos')) {
      recusa("destinar aceita so a chave 'destinos' no --json.");
    }
    if (!Array.isArray(extra.destinos) || extra.destinos.length === 0) recusa("'destinos' tem de ser uma lista nao vazia.");
    // Status 'parcial' so escolhe o caminho nao terminal da conciliacao (sem exigir destino de tudo).
    const conciliacao = reconciliarPendencias(estagio, bloco, extra, 'parcial');
    if (conciliacao.recusa) { console.error(conciliacao.recusa); process.exit(2); }
    const novo = { ...bloco, destinos: extra.destinos };
    if (Object.prototype.hasOwnProperty.call(extra, 'pendentes')) novo.pendentes = extra.pendentes;
    estado[estagio] = novo;
    gravar(slug, estado);
    console.log(`${estagio}: ${extra.destinos.length} destino(s) gravado(s); status ${bloco.status} intacto`);
    return;
  }

  // #470: pendencia aceita pelo painel "Deixado para depois" entra nas `pendentes` do
  // estagio aberto (o que `proximo` devolve). So mexe em `pendentes` desse bloco: status
  // e os demais campos ficam como estao. Bloco ausente nasce so com `pendentes`.
  if (cmd === 'pendencia') {
    const texto = arg('texto').trim();
    if (!texto) {
      console.error('erro: --texto vazio');
      process.exit(1);
    }
    const estagio = proximo(estado);
    if (!estagio) {
      console.error(`RECUSADO: ${slug} nao tem estagio aberto (fluxo completo) — nada a pendurar.`);
      process.exit(2);
    }
    const bloco = ehObjetoSimples(estado[estagio]) ? estado[estagio] : {};
    const lista = Array.isArray(bloco.pendentes) ? bloco.pendentes : [];
    if (!lista.includes(texto)) lista.push(texto);
    estado[estagio] = { ...bloco, pendentes: lista };
    gravar(slug, estado);
    console.log(`${estagio}: pendencia gravada (${lista.length} na lista)`);
    return;
  }

  if (cmd === 'proximo') {
    avisarCarimbosDivergentes(estado);
    const p = proximo(estado);
    if (!p) return console.log('completo');
    // Imprimir o bloco do reprovado pendente, se houver
    const e_reprovado = estagio_reprovado_pendente(estado);
    if (e_reprovado) {
      imprimirReprovado(estado, estado[e_reprovado].reaberto_por.estagio);
    }
    console.log(p);
    return;
  }

  if (cmd === 'exigir') {
    // Avisar se checkout principal está fora da branch padrão (não recusa, só avisa)
    // Avalia o cwd REAL, nunca RAIZ: com CLAUDE_PROJECT_DIR setado, RAIZ e o
    // checkout principal mesmo quando a sessao esta num worktree linkado, e a
    // trava recusaria a sessao certa por estado de branch que ela nem enxerga
    // (revisao de 2026-09-08 reproduziu o falso positivo).
    const checkout_problema = checkoutPrincipalForaDaPadrao(process.cwd());
    if (checkout_problema) {
      const { branch, padrao } = checkout_problema;
      console.error(`aviso: checkout principal em '${branch}', não em '${padrao}'.`);
    }

    const estagio = arg('estagio');
    if (!(estagio in PRE_REQUISITOS)) {
      console.error(`erro: estagio desconhecido '${estagio}'`);
      process.exit(1);
    }
    avisarContextoAlto(estagio);

    // Teto de tentativas: se ESTE estágio foi reaberto e quem o reprovou já
    // acumulou TETO_TENTATIVAS, insistir precisa de decisão humana (liberar).
    const blocoExigido = estado[estagio] || {};
    // `flaky` (D6) nao e reprovacao: nao tem teto, tem a decisao do usuario (`liberar`).
    if (estagio === 'executar' && blocoExigido.status === 'flaky' && !blocoExigido.liberado_em) {
      console.error(
        `RECUSADO: 'executar' fechou como 'flaky' — suba ao usuario. ` +
        `Destrave explicito: node scripts/estado.cjs liberar --slug ${slug} --estagio executar`
      );
      process.exit(2);
    }
    if (blocoExigido.reaberto_por) {
      const estagio_reprovador = blocoExigido.reaberto_por.estagio;
      const bloco_reprovador = estado[estagio_reprovador] || {};
      const tentativas = bloco_reprovador.tentativas || 0;
      if (tentativas >= TETO_TENTATIVAS && !bloco_reprovador.liberado_em) {
        console.error(
          `RECUSADO: '${estagio_reprovador}' já reprovou ${tentativas} vez(es) — teto de ${TETO_TENTATIVAS} atingido. ` +
          `Suba a decisão ao usuário: ou o critério está errado (plano) ou a decisão está errada (design). ` +
          `Destrave explícito: node scripts/estado.cjs liberar --slug ${slug} --estagio ${estagio_reprovador}` +
          (estagio_reprovador === 'revisar'
            ? ` --rodada-extra "<o que o usuario decidiu>", com o impasse escrito antes em docs/rainforest/portoes/${slug}-impasse.md`
            : '')
        );
        process.exit(2);
      }
    }

    // Verificar se há algum estágio de execução com reaberto_por preenchido
    // DIFERENTE do estágio sendo exigido. O próprio estágio reaberto PASSA aqui —
    // é o caminho de volta. A recusa vale só quando tentar exigir outro estágio
    // DE EXECUÇÃO enquanto há upstream reaberto pendente: `arqueologia`, `limpar`,
    // `design` e `plano` nunca são bloqueados por reprovação alheia (invariante do
    // plano do ciclo-por-máquina, pego por revisão em 2026-08-31 — a primeira
    // versão vazava a recusa para todo estágio de PRE_REQUISITOS).
    if (EXECUCAO.includes(estagio)) {
      const upstreamReaberto = EXECUCAO.find((e) => {
        if (e === estagio) return false; // permite exigir do próprio reaberto
        const bloco = estado[e] || {};
        return bloco.reaberto_por;
      });
      if (upstreamReaberto) {
        const bloco_upstream = estado[upstreamReaberto];
        console.error(
          `RECUSADO: '${upstreamReaberto}' foi reaberto por reprovação em '${bloco_upstream.reaberto_por.estagio}' ` +
          `(${bloco_upstream.reaberto_por.data}). Rode '${upstreamReaberto}' antes.`
        );
        process.exit(2);
      }
    }

    const falta = faltando(estado, estagio);
    if (!falta.length) {
      // #449 (D6): defesa para arquivo antigo ou editado a mao — o `marcar` ja barra
      // o caminho normal. So o `fechar`, e so estagios do fluxo (nao toda chave).
      if (estagio === 'fechar') {
        const orfas = ESTAGIOS_DO_FLUXO.flatMap((e) => orfasDoBloco(e, estado[e]));
        if (orfas.length) {
          const estagiosOrfaos = [...new Set(orfas.map((o) => o.estagio))];
          console.error([
            "RECUSADO: 'fechar' exige que toda pendencia tenha destino. Sem destino:",
            ...orfas.map((o) => `  ${o.estagio}: ${o.pendente}`),
            'Grave o destino (nao muda status nem refaz gate):',
            ...estagiosOrfaos.map((e) => `  node scripts/estado.cjs destinar --slug ${slug} --estagio ${e} --json '{"destinos":[...]}'`),
          ].join('\n'));
          process.exit(2);
        }
        // D1 (#567): commit de código depois do `verificar ok` reabre por mecanismo, não por memória.
        if (!estado.verificar || !estado.verificar.head) {
          console.error("aviso: 'verificar' sem HEAD gravado (estado de antes deste fluxo): não dá para conferir se o código mudou depois dele.");
        } else {
          const recusa = recusaCodigoDepois(slug, estado, estado.verificar.head, 'verificar ok', 'fechar');
          if (recusa) {
            console.error(recusa);
            process.exit(2);
          }
        }
      }
      console.log(`ok: pre-requisitos de '${estagio}' fechados`);
      // Capturar snapshot ao exigir revisar, para detectar mutacao depois.
      // Zera a janela de vereditos (D6) — cada `exigir revisar` abre uma
      // rodada nova; vereditos de uma rodada anterior nao contam para esta.
      if (estagio === 'revisar') {
        const snapshot = capturarSnapshot();
        // D4 (lote 5): a janela que se fecha vira uma volta guardada, com os
        // mesmos vereditos (sem texto de crítica). Janela vazia não é volta.
        const janela = Array.isArray(estado.revisar && estado.revisar.vereditos) ? estado.revisar.vereditos : [];
        const bloco = { ...estado.revisar };
        if (janela.length > 0) {
          const anteriores = Array.isArray(bloco.voltas) ? bloco.voltas : [];
          bloco.voltas = [...anteriores, { volta: anteriores.length + 1, vereditos: janela }];
        }
        estado.revisar = { ...bloco, snapshot, vereditos: [] };
        gravar(slug, estado);
        console.log(`snapshot capturado: HEAD=${snapshot.head.substring(0, 7)}, ${snapshot.caminhos_sujos.length} arquivo(s) sujo(s)`);
      }
      // Armar a catraca ao exigir executar. Este marcador e o unico jeito de
      // distinguir estagio aberto DEPOIS da catraca de estagio que ja estava em
      // andamento quando ela nasceu — o segundo so avisa (D10).
      if (estagio === 'executar') {
        estado.executar = { ...estado.executar, catraca_mutacao: hoje() };
        gravar(slug, estado);
        console.log("catraca armada: fechar este 'executar' com 'ok' vai exigir o campo 'mutacao' no --json.");
      }
      carimbarFluxo({ slug, estagio, aberto: proximo(estado) });
      return;
    }
    // Exit 2, não 1: é a mesma convenção dos gates deste repo, e o que separa
    // "recusa deliberada" de "o comando quebrou".
    console.error(`RECUSADO: '${estagio}' exige ${falta.join(', ')} fechado(s).`);
    for (const r of falta) {
      console.error(`  ${r}: status=${(estado[r] || {}).status || '(ausente)'}`);
    }
    console.error(`Rode o estagio '${falta[0]}' antes. Retomada: node scripts/estado.cjs proximo --slug ${slug}`);
    process.exit(2);
  }

  // `liberar-teto` (D13): +10 despachos para o fluxo, com o motivo por escrito.
  // So registra a liberacao; quem soma o +10 ao teto e o hook (tarefa 7).
  if (cmd === 'liberar-teto') {
    const motivo = arg('motivo').trim();
    if (!motivo) {
      console.error('RECUSADO: --motivo vazio. A liberacao do teto e decisao do usuario, com o motivo por escrito.');
      process.exit(2);
    }
    const anteriores = Array.isArray(estado.teto_despachos && estado.teto_despachos.liberacoes)
      ? estado.teto_despachos.liberacoes
      : [];
    const liberacoes = [...anteriores, { motivo, em: hoje() }];
    estado.teto_despachos = { ...estado.teto_despachos, liberacoes };
    gravar(slug, estado);
    console.log(`teto de despachos liberado (+10): ${liberacoes.length} liberacao(oes) em ${slug}`);
    return;
  }

  if (cmd === 'liberar') {
    const estagio = arg('estagio');
    if (!(estagio in PRE_REQUISITOS)) {
      console.error(`erro: estagio desconhecido '${estagio}'`);
      process.exit(1);
    }

    // D4, D7 — Tarefa 7: o teto de 3 reprovações (TETO_TENTATIVAS, já
    // genérico e testado em §17) é quem recusa a 4ª rodada — via `exigir
    // --estagio executar`, que nomeia `liberar --slug <s> --estagio
    // <estagio_reprovador>` como destrave (ver o comentário logo ali). Quando
    // o reprovador é o próprio 'revisar' (Achado 1 do plano: a via literal
    // "exigir revisar --rodada-extra" criaria um deadlock, porque quem
    // recusa de verdade é 'exigir executar', não 'exigir revisar'), o
    // destrave exige rastro auditável: o texto do usuário e o arquivo de
    // impasse escrito em disco. A trava não prova que o usuário falou, mas
    // impede passar da 3ª rodada sem esse rastro (D7). Só 'revisar' — outros
    // estágios continuam com o 'liberar' incondicional de hoje, fora do
    // escopo deste design.
    if (estagio === 'revisar') {
      const rodadaExtra = arg('rodada-extra', false);
      if (!rodadaExtra || rodadaExtra.trim() === '') {
        console.error(
          `RECUSADO: 'liberar --estagio revisar' exige --rodada-extra "<o que o usuario disse>" (D7). ` +
          `A 4a rodada e decisao dele, com o motivo por escrito — nao ha frase-senha por sessao (regra 10). ` +
          `Ex.: node scripts/estado.cjs liberar --slug ${slug} --estagio revisar --rodada-extra "texto"`
        );
        process.exit(2);
      }
      const caminhoImpasse = path.join(RAIZ, 'docs', 'rainforest', 'portoes', `${slug}-impasse.md`);
      if (!fs.existsSync(caminhoImpasse)) {
        console.error(
          `RECUSADO: 'liberar --estagio revisar' exige o impasse escrito em ` +
          `${path.relative(RAIZ, caminhoImpasse)} (D7). O teto de 3 reprovações não manda parar, ` +
          `torna a 4a rodada decisão do usuário — escreva o arquivo com o que ele decidiu e rode de novo.`
        );
        process.exit(2);
      }
      const rodadas_extra = Array.isArray(estado.revisar && estado.revisar.rodadas_extra)
        ? estado.revisar.rodadas_extra.slice()
        : [];
      rodadas_extra.push({ texto: rodadaExtra, em: hoje() });
      estado[estagio] = { ...estado[estagio], liberado_em: hoje(), rodadas_extra };
      gravar(slug, estado);
      console.log(`${estagio}: liberado em ${hoje()} (rodada extra registrada, impasse em ${path.relative(RAIZ, caminhoImpasse)})`);
      console.log(JSON.stringify(estado[estagio], null, 2));
      return;
    }

    // Gravar liberado_em no bloco do estágio para destrava-lo uma vez
    estado[estagio] = { ...estado[estagio], liberado_em: hoje() };
    gravar(slug, estado);
    console.log(`${estagio}: liberado em ${hoje()}`);
    console.log(JSON.stringify(estado[estagio], null, 2));
    return;
  }

  /**
   * Devolve o primeiro estágio POSTERIOR a `estagio` (ordem de PRE_REQUISITOS)
   * cujo status é `ok`, `aprovado` ou `parcial`, e **só quando `status === 'parcial'`**.
   * Devolve `null` caso contrário. Estágio posterior que foi reaberto (tem `reaberto_por`)
   * não conta — é a reabertura sancionada.
   */
  function estagioPosteriorAberto(estado, estagio, status) {
    if (status !== 'parcial') return null;

    const ordem = ['arqueologia', 'design', 'plano', 'executar', 'revisar', 'verificar', 'fechar'];
    const indice = ordem.indexOf(estagio);
    if (indice === -1 || indice === ordem.length - 1) return null; // não encontrado ou é o último

    for (let i = indice + 1; i < ordem.length; i += 1) {
      const estag = ordem[i];
      const bloco = estado[estag];
      // Estágio foi reaberto (tem reaberto_por) não conta — reabertura sancionada
      if (bloco && bloco.reaberto_por) continue;
      if (bloco && bloco.status && ['ok', 'aprovado', 'parcial'].includes(bloco.status)) {
        return estag;
      }
    }
    return null;
  }

  if (cmd === 'marcar') {
    const estagio = arg('estagio');
    const status = arg('status');
    if (!(estagio in PRE_REQUISITOS)) {
      console.error(`erro: estagio desconhecido '${estagio}'`);
      process.exit(1);
    }
    // `flaky` (D6) so existe para o `executar`; STATUS_EXECUCAO serve aos quatro estagios.
    const permitidos = (DECISAO[estagio] || STATUS_EXECUCAO).concat(estagio === 'executar' ? ['flaky'] : []);
    if (!permitidos.includes(status)) {
      console.error(`erro: status '${status}' invalido para '${estagio}' — use ${permitidos.join('|')}`);
      process.exit(1);
    }
    // `flaky` (D6): fechar com ele exige o terminal gravado; sair dele (ou fechar `ok` com o
    // terminal ainda de pe) exige o `liberar`, que vale uma rodada. Nao consome tentativa.
    if (estagio === 'executar') {
      const blocoFlaky = estado.executar || {};
      const terminalFlaky = flakyTerminal(estado);
      const comoLiberar = `node scripts/estado.cjs liberar --slug ${slug} --estagio executar`;
      if (status === 'flaky' && !terminalFlaky) {
        console.error("RECUSADO: 'flaky' exige o flake terminal gravado (o mesmo tarefa+gate em duas voltas seguidas, via 'registrar-flake').");
        process.exit(2);
      }
      if (blocoFlaky.status === 'flaky' && status !== 'flaky' && !blocoFlaky.liberado_em) {
        console.error(`RECUSADO: 'executar' fechou como 'flaky' e so a decisao do usuario reabre. Destrave: ${comoLiberar}`);
        process.exit(2);
      }
      if (status === 'ok' && terminalFlaky && !blocoFlaky.liberado_em) {
        console.error(
          `RECUSADO: ha flake terminal (tarefa ${terminalFlaky.tarefa}, gate '${terminalFlaky.gate}'): fechar 'executar' com 'ok' pede a decisao do usuario. ` +
          `Suba o flaky (marcar --estagio executar --status flaky) ou, com a palavra dele, destrave: ${comoLiberar}`
        );
        process.exit(2);
      }
    }
    // #413: `--raiz <dir>` aponta a árvore do CÓDIGO quando ela não é a do estado
    // (worktree de uma branch do upstream). Só vale em 'verificar' — é lá que a
    // catraca de mutações roda — e NUNCA é gravado no JSON do estado (D13: caminho
    // de máquina versionado fica velho quando o worktree some).
    let raizCodigo = null;
    const flagRaiz = arg('raiz', false);
    if (process.argv.includes('--raiz')) {
      if (estagio !== 'verificar') {
        console.error("erro: --raiz so faz sentido com --estagio verificar (aponta a arvore do codigo para a catraca de mutacoes)");
        process.exit(2);
      }
      let ehPasta = false;
      try { ehPasta = !!flagRaiz && fs.statSync(flagRaiz).isDirectory(); } catch (_) { ehPasta = false; }
      if (!ehPasta) {
        console.error(`erro: --raiz '${flagRaiz}' nao existe ou nao e uma pasta`);
        process.exit(2);
      }
      raizCodigo = path.resolve(flagRaiz);
    }
    // Parsear JSON primeiro, antes de qualquer outra verificação
    let extra = {};
    const j = arg('json', false);
    if (j) {
      try {
        extra = JSON.parse(j);
      } catch (err) {
        console.error(`erro: --json nao e JSON valido: ${err.message}`);
        process.exit(1);
      }
      // Issue #148: `reaberto_por` é escrito pelo próprio estado.cjs ao reprovar
      // (objeto {estagio, data}). Vindo do --json chegava como texto livre, o
      // `exigir` lia `.estagio` de uma string e imprimia 'undefined'. Campo da
      // máquina não entra pela mão — e --json continua aceitando o resto.
      if (Object.prototype.hasOwnProperty.call(extra, 'reaberto_por')) {
        console.error("erro: 'reaberto_por' e preenchido pelo proprio estado.cjs ao reprovar — nao entra pelo --json (Issue #148)");
        process.exit(1);
      }
      // Achado 5 do plano: `--json` funde cru no bloco do estagio (linha do
      // `estado[estagio] = blocoNovo` mais abaixo). Sem esta trava, `marcar
      // revisar ok --json '{"vereditos":[...]}'` forjaria a prova que o
      // contrato de veredito (Tarefa 5/6) exige — mesmo buraco que a trava de
      // `reaberto_por` acima ja fecha (Issue #148). `vereditos` so entra pelo
      // subcomando `veredito` (hook SubagentStop), nunca pela mao.
      if (Object.prototype.hasOwnProperty.call(extra, 'vereditos')) {
        console.error("erro: 'vereditos' e gravado pelo subcomando 'veredito' (hook SubagentStop) — nao entra pelo --json (contrato de veredito, D6)");
        process.exit(1);
      }
      // `em_voo` sem dono barraria o Stop de QUALQUER sessao do mesmo worktree
      // (hooks/gate-agente-em-voo.cjs). Item que chega sem `sessao` ganha a da
      // sessao que despacha; item que ja traz `sessao` fica como veio.
      const sessaoDona = process.env.CLAUDE_CODE_SESSION_ID;
      if (sessaoDona && Array.isArray(extra.em_voo)) {
        extra.em_voo = extra.em_voo.map((a) => (
          a && typeof a === 'object' && !Array.isArray(a) && a.sessao === undefined ? { ...a, sessao: sessaoDona } : a
        ));
      }
    }
    // Carimbos (D8): valida e funde ANTES de qualquer outra checagem, porque
    // funciona nos tres status (parcial, ok, reprovado) — nao so no fechamento.
    {
      const recusa_carimbos = processarCarimbos(estagio, estado[estagio], extra, estado, slug);
      if (recusa_carimbos) {
        console.error(recusa_carimbos);
        process.exit(2);
      }
    }

    // D4/D5: `integradas` funde com a lista anterior e recusa antes de gravar.
    {
      const recusa_integradas = processarIntegradas(estagio, estado[estagio], extra);
      if (recusa_integradas) {
        console.error(recusa_integradas);
        process.exit(2);
      }
    }

    // #449: pendencia so sai com destino — valida `pendentes`/`destinos` do --json
    // antes de qualquer gate que dispara processo, e antes do `gravar`.
    let avisoPendencias = '';
    {
      const conciliacao = reconciliarPendencias(estagio, estado[estagio], extra, status);
      if (conciliacao.recusa) {
        console.error(conciliacao.recusa);
        process.exit(2);
      }
      avisoPendencias = conciliacao.aviso || ''; // impresso so quando a gravacao vai acontecer (B4)
    }

    // D28: voltando a parcial, recusa se há estágio posterior aberto (status ok/aprovado/parcial)
    const posterior_aberto = estagioPosteriorAberto(estado, estagio, status);
    if (posterior_aberto) {
      const status_posterior = estado[posterior_aberto].status;
      console.error(`RECUSADO: ${estagio} nao pode voltar a parcial com ${posterior_aberto} em ${status_posterior}.`);
      process.exit(2);
    }

    // D28: marcar num estágio cujo pré-requisito está em pendente é recusado
    {
      const prereqs = PRE_REQUISITOS[estagio] || [];
      for (const prereq of prereqs) {
        const blocoPrereq = estado[prereq];
        const statusPrereq = blocoPrereq ? blocoPrereq.status : 'pendente';
        if (statusPrereq === 'pendente') {
          console.error(`RECUSADO: ${estagio} exige ${prereq} fechado.`);
          process.exit(2);
        }
      }
    }

    // Fechar um estágio com pré-requisito aberto é o furo que o arquivo existe para
    // impedir: sem isto, `marcar verificar ok` pularia a revisão inteira em silêncio.
    if (status === (FECHADO[estagio] || 'ok')) {
      const falta = faltando(estado, estagio);
      if (falta.length) {
        console.error(`RECUSADO: nao da para fechar '${estagio}' com ${falta.join(', ')} em aberto.`);
        process.exit(2);
      }
      // Issue #148: estágio a montante reaberto por reprovação barra o fechamento
      // deste — é a varredura que o `exigir` já fazia, e que só ele fazia. O
      // próprio estágio reaberto pode fechar (é assim que a reabertura se resolve).
      const reaberto = estagio_reprovado_pendente(estado);
      if (reaberto && reaberto !== estagio && EXECUCAO.indexOf(reaberto) < EXECUCAO.indexOf(estagio)) {
        const r = estado[reaberto].reaberto_por;
        console.error(`RECUSADO: '${reaberto}' foi reaberto por reprovação em '${r.estagio}' (${r.data}). Rode '${reaberto}' antes.`);
        process.exit(2);
      }
    }
    // Gate do time que este fechamento grava: decidido junto das recusas, gravado antes do estado.
    let gateDoTime = null;
    // Depois do `--json`, porque o `revisar` tira `base` e `head` de lá; e antes
    // do `gravar`, porque estado que já foi para o disco não desfecha.
    if (status === (FECHADO[estagio] || 'ok')) {
      // D1 — Tarefa 1: Validar que arquivo/doc declarado existe antes de gravar
      if (estagio === 'plano' || estagio === 'design') {
        const campo = extra['doc'] ? 'doc' : 'arquivo';
        const declarado = extra[campo];
        if (declarado && !fs.existsSync(path.resolve(RAIZ, declarado))) {
          console.error(`RECUSADO: ${estagio} declarado em '${campo}' não existe: ${path.resolve(RAIZ, declarado)}`);
          process.exit(2);
        }
      }
      // Verificar mutacao ANTES de conferirFechamento, porque é independente
      if (estagio === 'revisar') {
        const recusa_mutacao = verificarMutacao(slug, estado.revisar && estado.revisar.snapshot);
        if (recusa_mutacao) {
          console.error(recusa_mutacao);
          process.exit(2);
        }
      }
      // D1 (#567), emenda da revisão 2: a trava também vale onde o fluxo de fato passa
      // depois do conserto de CI (`marcar fechar ok`) e no `verificar ok` refeito sobre
      // código que o `revisar` não viu.
      const refCodigo = estagio === 'fechar'
        ? { head: estado.verificar && estado.verificar.head, quem: 'verificar ok' }
        : estagio === 'verificar' && !raizCodigo
          ? { head: estado.revisar && estado.revisar.snapshot && estado.revisar.snapshot.head, quem: 'revisar' }
          : null;
      if (refCodigo && !refCodigo.head && estagio === 'fechar') {
        console.error("aviso: 'verificar' sem HEAD gravado (estado antigo, ou verificar com --raiz): não dá para conferir se o código mudou depois dele.");
      }
      let alvoDoCodigo = 'HEAD';
      if (refCodigo && refCodigo.head) {
        // #714: no `fechar`, o alvo pode ser a ponta do PR mergeado (branch nova da padrão).
        let alvo = 'HEAD';
        if (estagio === 'fechar') {
          const alvoFechar = alvoDoFechar(estado, extra, refCodigo.head);
          if (typeof alvoFechar === 'object') {
            console.error(`nao-verificavel: ${alvoFechar.ambiente}`);
            process.exit(69);
          }
          alvo = alvoFechar;
          alvoDoCodigo = alvo;
        }
        const recusa = recusaCodigoDepois(slug, estado, refCodigo.head, refCodigo.quem, estagio, alvo);
        if (recusa) {
          // #714 (D1, emenda da revisão 1): a recusa contra o HEAD também sai numa branch nova
          // sem PR mergeado; a linha diz como medir pela ponta do PR.
          const dica = estagio === 'fechar' && alvo === 'HEAD'
            ? '\nSe o PR deste fluxo já foi mergeado, passe o número dele: --json \'{"acao":"merge","pr":<n>}\' (a comparação passa a ser contra a ponta do PR).'
            : '';
          console.error(recusa + dica);
          process.exit(2);
        }
      }
      if (estagio === 'fechar' && estado.conducao) {
        exigirVerifyAprovado(slug);
        exigirGatesDoCodigoAtual(slug, estado, alvoDoCodigo);
      }
      // Contrato de veredito (D3, D6 — Tarefa 5): 'ok' so fecha 'revisar' se
      // a janela armada pelo ultimo 'exigir --estagio revisar' existir e for
      // toda 'ok'. Roda DEPOIS do backstop de mutacao (mesma ordem: as duas
      // travas sao independentes, e a de mutacao ja recusa por outro motivo
      // nos casos em que a arvore mudou).
      if (estagio === 'revisar') {
        const recusa_veredito = verificarJanelaDeVereditos(estado.revisar);
        if (recusa_veredito) {
          console.error(recusa_veredito);
          process.exit(2);
        }
      }
      // Só o fechamento `ok` cobra: `parcial` e `reprovado` nao passam por aqui,
      // e nao podem passar — quem entregou meio fluxo ou reprovou nao deve
      // ficar sem como registrar isso.
      if (estagio === 'executar') {
        const recusa_catraca = verificarCatracaMutacao(slug, estado.executar, estado, extra);
        if (recusa_catraca) {
          console.error(recusa_catraca);
          process.exit(2);
        }
        // D4 (#529): o codigo ja nasceu neste `executar ok`, entao `de:` que nao
        // casa no fonte e divergencia do plano: recusa e nomeia, antes de gravar.
        const naoCasam = desQueNaoCasam(slug, estado);
        if (naoCasam.length) {
          console.error('RECUSADO: o `de:` da mutacao nao casa no fonte (o fonte mudou desde o plano; emende o plano):');
          for (const n of naoCasam) {
            console.error(`tarefa ${n.tarefa}: de: nao casa em ${n.arquivo} — o fonte mudou desde o plano; emende o plano`);
          }
          process.exit(2);
        }
      }
      // Validar evidência (comando e saida) para executar e verificar DEPOIS da catraca
      const recusa_evidencia = validarEvidenciaNoFechamento(estagio, extra);
      if (recusa_evidencia) {
        console.error(recusa_evidencia);
        process.exit(2);
      }
      // Evidência cita sensor (D3, D6 — Tarefa 5): só recusa em 'verificar',
      // avisa nos demais estágios de ESTAGIOS_EXIGEM_EVIDENCIA (ver comentário
      // de `verificarSensorNaEvidencia`).
      const recusa_sensor = verificarSensorNaEvidencia(estagio, extra);
      if (recusa_sensor) {
        console.error(recusa_sensor);
        process.exit(2);
      }
      // Validar mutações ao fechar verificar: roda `conferir-fluxo.cjs mutacoes`
      // Caminho pelo mesmo `docDoEstagio` que resolve `design`/`plano` em todo
      // o resto do arquivo: lê `plano.arquivo` do estado (fluxo cujo plano não
      // se chama `<slug>.md`, o caso normal por aqui) e só cai no nome fixo
      // como último recurso. Antes, este trecho tinha o único `path.join`
      // hard-coded do arquivo que ignorava esse campo — um fluxo com plano
      // fora do padrão pulava a catraca inteira em silêncio, exit 0 sem rodar
      // `conferir-fluxo.cjs mutacoes` nenhuma vez. O caminho resolvido chega ao
      // subprocesso via `--plano`: sem ele, `conferir-fluxo mutacoes` resolve
      // `<slug>.md` fixo e ignora `plano.arquivo`.
      if (estagio === 'verificar') {
        const arquivo_plano = docDoEstagio('planos', slug, estado);
        if (fs.existsSync(arquivo_plano)) {
          const argsMut = [path.join(__dirname, 'conferir-fluxo.cjs'), 'mutacoes', '--slug', slug, '--plano', arquivo_plano];
          if (raizCodigo) argsMut.push('--raiz-codigo', raizCodigo);
          const mutacoes = spawnSync(process.execPath, argsMut, {
            stdio: 'inherit',
          });
          if (mutacoes.status !== 0) {
            console.error('RECUSADO: catraca de mutações não passou. O motivo está nas linhas "mutações:" acima.');
            process.exit(2);
          }
          // O diff que o `revisar` aprovou não tira teste do caminho sem declarar
          // (design 2026-11-09-regua-testes). Roda em RAIZ, onde o `creep` aceitou
          // base e head; por isso não leva o `--raiz-codigo`. O head é o medido no
          // `exigir revisar`, quando existe: `head` declarado igual à `base` daria diff vazio.
          const rev = estado.revisar || {};
          const headAf = (rev.snapshot && rev.snapshot.head) || rev.head;
          if (rev.base && headAf) {
            const argsAf = [path.join(__dirname, 'conferir-fluxo.cjs'), 'afrouxa', '--slug', slug, '--plano', arquivo_plano, '--base', String(rev.base), '--head', String(headAf)];
            const afrouxa = spawnSync(process.execPath, argsAf, { stdio: 'inherit' });
            if (afrouxa.status !== 0) {
              console.error('RECUSADO: o verificar não fecha: a checagem de teste apagado ou pulado não passou (acima).');
              process.exit(2);
            }
          } else {
            console.error('aviso: revisar sem base/head gravados; a checagem de teste apagado ou pulado não rodou');
          }
        }
      }
      // As três checagens baratas do CI (2026-12-04-verificar-baratas, D1 e D2): rodam
      // só sem `--raiz` e só onde há `.github/workflows/baterias.yml`. Sem a lib ao lado
      // (instalação antiga), nada muda, como o `territorio.cjs` logo abaixo.
      const libChecagensBaratas = path.join(__dirname, 'lib', 'checagens-baratas.cjs');
      if (estagio === 'verificar' && !raizCodigo && fs.existsSync(libChecagensBaratas)) {
        const { rodarChecagensBaratas } = require(libChecagensBaratas);
        const topo = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--show-toplevel'], { cwd: RAIZ, encoding: 'utf8', windowsHide: true });
        if (topo.status === 0) {
          const recusaBarata = rodarChecagensBaratas({ raiz: topo.stdout.trim() });
          if (recusaBarata) {
            console.error(recusaBarata);
            process.exit(2);
          }
        }
      }
      // O gate tem de enxergar o `--json` DESTA chamada, não só o que já estava
      // gravado. Sem esta fusão, declarar `arquivo` no mesmo `marcar` que fecha
      // o estágio — que é a única forma de fazê-lo, porque `design` não tem
      // estado intermediário entre `pendente` e `aprovado` — deixava o gate
      // cego para o caminho declarado: ele caía no `docDe(tipo, slug)`, que não
      // existe, e a checagem estrutural nunca rodava. Exit 0, sem erro nem
      // aviso. Achado por revisão independente em 2026-09-02, reproduzido antes
      // de consertar: um design com uma linha de texto solto fechava como
      // `aprovado`, enquanto a MESMA checagem rodada à mão contra o MESMO
      // arquivo saía 2 com "seção obrigatória ausente".
      //
      // O `docDoEstagio` da tarefa 6 existia justamente para o caso do arquivo
      // fora do padrão `<slug>.md` — e sem esta linha ele não alcançava o único
      // momento em que esse caminho é declarado. A trava consertada continuava
      // inerte pelo uso real que a motivou.
      const estadoComExtra = {
        ...estado,
        [estagio]: { ...(estado[estagio] || {}), ...extra },
      };
      if (estado.conducao) conferirPlanoDoTime(slug, estagio);
      if (estado.conducao) gateDoTime = pedidoDeGate(slug, estagio, estado, extra);
      const recusa = conferirFechamento(estagio, slug, extra, estadoComExtra);
      if (recusa) {
        console.error(recusa);
        process.exit(2);
      }
      // Território (D9): item obrigatório do mapa sem evidência no campo `territorio`
      // do --json recusa; opcional só avisa. Sem território ou sem o territorio.cjs ao
      // lado (instalação antiga), nada muda.
      const estagioDoMapa = ESTAGIO_DO_MAPA[estagio];
      const scriptTerritorio = path.join(__dirname, 'territorio.cjs');
      if (estagioDoMapa && fs.existsSync(scriptTerritorio)) {
        const r = spawnSync(process.execPath, [scriptTerritorio, 'estagio', estagioDoMapa, '--json', '--raiz', RAIZ], { encoding: 'utf8' });
        if (r.status !== 0) { console.error(`RECUSADO: territorio invalido ou territorio.cjs falhou (exit ${r.status}): ${(r.stderr || '').trim()}`); process.exit(2); }
        let itens = [];
        if (r.status === 0) {
          try { itens = JSON.parse(r.stdout).itens || []; } catch { itens = []; }
        }
        const t = extra.territorio && typeof extra.territorio === 'object' ? extra.territorio : {};
        const lista = (k) => (Array.isArray(t[k]) ? t[k].filter((x) => x && typeof x === 'object') : []);
        const temEvidencia = (item) => {
          if (item.classe === 'agente') return lista('agentes').some((a) => a.tipo === item.id);
          if (item.classe === 'mcp') return lista('mcp').some((m) => m.tool === item.id);
          return lista('comandos').some((c) => c.id === item.id && typeof c.comando === 'string' && c.comando
            && typeof c.saida === 'string' && c.saida && typeof c.exit === 'number');
        };
        const exigiveis = itensDaDemanda(itens.filter((i) => i.classe !== 'skill' && !(i.classe === 'mcp' && i.quem === 'agente')), raizCodigo || RAIZ);
        const obrigatoriosSemEvidencia = exigiveis.filter((i) => i.obrigatorio && !temEvidencia(i)).map((i) => i.id);
        if (obrigatoriosSemEvidencia.length) { console.error(`RECUSADO: item obrigatorio do territorio sem evidencia: ${obrigatoriosSemEvidencia.join(', ')}`); process.exit(2); }
        for (const i of exigiveis) {
          if (!i.obrigatorio && !temEvidencia(i)) console.error(`aviso: item opcional do territorio sem evidencia: ${i.id}`);
        }
      }
      // Aviso do verificar sem prova no app (plano 2026-12-21, tarefa 2). Fica fora do `if`
      // do território porque não depende dele. É só aviso: nunca muda exit nem grava diferente.
      // Falha da lib vira aviso, para não sumir em silêncio.
      if (estagio === 'verificar' && status === 'ok') {
        const libAvisoProvaApp = path.join(__dirname, 'lib', 'aviso-prova-app.cjs');
        if (fs.existsSync(libAvisoProvaApp)) {
          try {
            const { avisoProvaApp } = require(libAvisoProvaApp);
            const textoAviso = avisoProvaApp({ raiz: raizCodigo || RAIZ, extra });
            if (textoAviso) console.error(`aviso: ${textoAviso}`);
          } catch (e) {
            console.error(`aviso: conferência de prova_app falhou: ${e && e.message}`);
          }
        }
      }
    }
    // Contrato de veredito (D9 — Tarefa 6): 'reprovado' so fecha 'revisar' se
    // algum veredito 'reprovado' foi gravado na janela — simetria com o 'ok'
    // acima. Roda ANTES do incremento de `tentativas` logo abaixo: sem
    // veredito, a reprovacao nem acontece.
    if (status === 'reprovado' && estagio === 'revisar') {
      const recusa_reprovado = verificarVeredictoReprovado(estado.revisar);
      if (recusa_reprovado) {
        console.error(recusa_reprovado);
        process.exit(2);
      }
    }
    // `campos efemeros` (pendentes) somem do bloco anterior quando o fechamento e
    // terminal-positivo e o --json novo nao os repete — ver `baseParaFundir` e o
    // comentario de `CAMPOS_EFEMEROS`. O resto do bloco anterior sobrevive normal.
    // `tentativas` e `liberado_em` também somem no `ok`, mas a lógica é manual aqui.
    const baseAnterior = baseParaFundir(estagio, estado[estagio], status, extra);
    const blocoNovo = { ...baseAnterior, ...extra, status, em: hoje() };
    // D1 (#567): `verificar ok` grava o HEAD em que rodou. Sai do `--json` de propósito:
    // quem grava o `head` é a catraca, não a mão. Com `--raiz` não grava: o código mora
    // noutra árvore, o `exigir fechar` compararia HEADs de repositórios diferentes e
    // recusaria para sempre; sem `head`, ele só avisa.
    if (estagio === 'verificar' && status === 'ok') {
      delete blocoNovo.head;
      const arvoreDoHead = raizCodigo ? null : RAIZ;
      if (arvoreDoHead) {
        const h = spawnSync(caminhoExecutavel('git'), ['rev-parse', 'HEAD'], { cwd: arvoreDoHead, encoding: 'utf8' });
        if (h.status === 0) blocoNovo.head = h.stdout.trim();
      }
    }

    // Quando um estágio é reprovado, incrementa o contador (DEPOIS de fundir com base)
    if (status === 'reprovado') {
      // Incrementar tentativas no bloco do estágio sendo reprovado, preservando valor anterior
      blocoNovo.tentativas = (blocoNovo.tentativas || 0) + 1;
      // `liberar` destrava UMA rodada: a reprovação seguinte re-arma o teto.
      // Sem isto, um liberar desarmava o teto para sempre (achado de revisão,
      // 2026-08-31) e o loop podia reprovar indefinidamente sem subir decisão.
      delete blocoNovo.liberado_em;
      // Auto-reprovação (reprovar o próprio `executar`) não rebaixa ninguém: o
      // rebaixamento seria sobrescrito por `estado[estagio] = blocoNovo` logo
      // abaixo, gravando mensagem de sucesso sem efeito (achado de revisão).
      if (upstreamImediato(estagio) !== estagio) {
        const upstream_reaberto = rebaixarUpstream(estado, estagio);
        if (upstream_reaberto) {
          console.log(`upstream '${upstream_reaberto}' reaberto por reprovação`);
        }
      }
      // D10: 'verificar' reprovado devolve tambem o 'revisar' a 'pendente' —
      // hoje a reprovacao reabre so o 'executar' (rebaixarUpstream acima) e o
      // 'revisar' fica 'ok', entao a mudanca nova (que corrige o defeito que
      // 'verificar' achou) segue para 'verificar' sem revisao, e 'marcar
      // executar parcial' e recusado ("executar nao pode voltar a parcial com
      // revisar em ok", D28/estagioPosteriorAberto). O contador `tentativas`
      // do 'verificar' (linha acima) e a janela de vereditos (D6, zerada so
      // no proximo 'exigir revisar') nao mudam aqui.
      if (estagio === 'verificar' && estado.revisar) estado.revisar = { ...estado.revisar, status: 'pendente', em: hoje() };
      // Issue #441: o CI do PR pode reprovar DEPOIS do 'fechar' em 'ok'. Sem
      // reabrir o 'fechar' aqui, 'marcar executar parcial' era recusado
      // ("executar nao pode voltar a parcial com fechar em ok").
      if (estagio === 'verificar' && estado.fechar && estado.fechar.status === 'ok') estado.fechar = { ...estado.fechar, status: 'pendente', em: hoje() };
    }
    // Limpar tentativas e liberado_em quando fecha com ok
    if (status === (FECHADO[estagio] || 'ok')) {
      delete blocoNovo.tentativas;
      delete blocoNovo.liberado_em;
    }
    if (gateDoTime) gravarGateDoTime(slug, gateDoTime);
    // A aprovação do git vale uma vez: design aprovado de novo depois disto leva a frase do dev.
    if (estado.conducao && estagio === 'design' && status === 'aprovado') delete estado.conducao.retomada;
    if (estado.conducao && status === 'reprovado' && EXECUCAO.includes(estagio)) invalidarGatesDoTime(slug);
    estado[estagio] = blocoNovo;
    if (avisoPendencias) console.error(avisoPendencias);
    gravar(slug, estado);
    console.log(`${estagio}: ${status}`);
    const p = proximo(estado);
    console.log(p ? `proximo: ${p}` : 'completo');
    carimbarFluxo({ slug, estagio, aberto: p });
    if (['executar', 'revisar', 'verificar'].includes(estagio)) regenerarPainel(slug);
    return;
  }

  if (cmd === 'decidir') {
    // D4 (design executar-autonomo): decisão tomada sem perguntar fica no estado com o
    // porquê. Toda recusa sai 2 ANTES de gravar: sem porquê não há registro, só palpite.
    const pergunta = arg('pergunta');
    const escolha = arg('escolha');
    const porque = arg('porque', false);
    if (!pergunta.trim() || !escolha.trim()) {
      console.error('RECUSADO: --pergunta e --escolha são textos não vazios.');
      process.exit(2);
    }
    if (!porque || !porque.trim()) {
      console.error('RECUSADO: falta --porque "<por quê>" (texto não vazio). Sem o porquê, a decisão não é registrada.');
      process.exit(2);
    }
    const slug = arg('slug');
    try {
      validarSlug(slug);
    } catch (err) {
      console.error(`erro: ${err.message}`);
      process.exit(1);
    }
    const saida = comTravaDoFluxo(slug, () => {
      const vivo = ler(slug);
      if (!vivo) return { sumiu: true };
      const lista = Array.isArray(vivo.decididos) ? vivo.decididos : [];
      const item = { pergunta, escolha, porque, estagio: proximo(vivo), em: new Date().toISOString() };
      vivo.decididos = [...lista, item];
      gravar(slug, vivo);
      return { item };
    });
    if (saida.sumiu) {
      console.error(`erro: ${slug} nao existe — rode 'iniciar' primeiro`);
      process.exit(1);
    }
    console.log(`decidido: ${pergunta} → ${escolha}`);
    return;
  }

  if (cmd === 'decididos') {
    const slug = arg('slug');
    try {
      validarSlug(slug);
    } catch (err) {
      console.error(`erro: ${err.message}`);
      process.exit(1);
    }
    const estado = ler(slug);
    if (!estado) {
      console.error(`erro: ${slug} nao existe — rode 'iniciar' primeiro`);
      process.exit(1);
    }
    const lista = Array.isArray(estado.decididos) ? estado.decididos : [];
    if (!lista.length) return; // sem decisão, a seção não existe no corpo do PR
    console.log('## Decidido sem você');
    for (const d of lista) console.log(`- ${d.pergunta} → ${d.escolha}. Porquê: ${d.porque}`);
    return;
  }

  if (cmd === 'reabrir') {
    // D3 (#567, #529): volta o 'executar' quando o código muda depois do 'ok' de um estágio
    // posterior. Toda recusa sai 2 ANTES de gravar: o JSON fica como estava.
    const estagio = arg('estagio');
    const motivo = arg('motivo');
    if (estagio !== 'executar') {
      console.error(`RECUSADO: reabrir só aceita --estagio executar nesta versão (veio '${estagio}').`);
      process.exit(2);
    }
    if (!motivo.trim()) {
      console.error('RECUSADO: falta --motivo "<o que mudou>" (texto não vazio). Sem o motivo, a reabertura não é registrada.');
      process.exit(2);
    }
    const aprovado = (e) => Boolean(estado[e] && (estado[e].status === 'ok' || estado[e].status === 'aprovado'));
    const de = ['fechar', 'verificar', 'revisar'].find(aprovado);
    if (!de) {
      console.error('RECUSADO: nada a reabrir — nenhum de revisar, verificar ou fechar está em ok/aprovado.');
      process.exit(2);
    }
    estado.executar = { ...estado.executar, status: 'parcial', em: hoje() };
    for (const e of ['revisar', 'verificar', 'fechar']) if (estado[e]) estado[e] = { ...estado[e], status: 'pendente', em: hoje() };
    const reaberturas = Array.isArray(estado.reaberturas) ? estado.reaberturas : [];
    estado.reaberturas = [...reaberturas, { em: hoje(), de, motivo: motivo.trim() }];
    if (estado.conducao) invalidarGatesDoTime(slug);
    gravar(slug, estado);
    console.log(`reaberto: executar (de ${de})`);
    const p = proximo(estado);
    console.log(p ? `proximo: ${p}` : 'completo');
    return;
  }

  console.error('uso: iniciar [--pasta <cliente>] | ler | deixado | destinar | pendencia | marcar | proximo | exigir | liberar | listar | concluido | veredito | registrar-flake | liberar-teto | decidir | decididos | reabrir');
  process.exit(1);
  };
  return TRAVA_NO_COMANDO.includes(cmd) ? comTravaDoFluxo(slug, rodarComando) : rodarComando();
}

if (require.main === module) main();
module.exports = { novo, proximo, faltando, estaFechado, EXECUCAO, PRE_REQUISITOS, DIR_ESTADO, caminhoComTil, calcularRetomada, modeloDoPainel, LINHA_EXCLUDE };
