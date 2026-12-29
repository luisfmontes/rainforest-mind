#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — consulta catálogo de ferramentas antes de tentar usar uma.
 *
 * Atende D8, D10, D12, D14 do design de #76 (docs/rainforest/design/2026-08-25-catalogo-de-ferramentas.md):
 *   D8 — Entrada presente: confia (zero subprocesso, lê em processo).
 *   D10 — Anuncia e deixa passar; nunca barra (exit 0 sempre).
 *   D12 — Entrada ausente: uma checagem barata, anunciando resultado real.
 *   D14 — Só escreve quando executável ainda não está no ledger.
 *
 * Fluxo:
 *   1. Lê payload JSON do stdin (PreToolUse do Bash).
 *   2. Extrai primeiro executável da linha de comando.
 *   3. Lê ledger em processo (sem subprocess).
 *   4. Se entrada existe no ledger:
 *      → Silêncio, sai 0 (D8).
 *   5. Se não existe no ledger:
 *      → Roda UMA sonda barata (which/command -v) do executável.
 *      → Se acha: anuncia que está disponível, grava no ledger (D14), sai 0.
 *      → Se não acha: anuncia bloqueio (regra 14), sai 0.
 *      → Se não consegue checar: anuncia incerteza, sai 0.
 *   6. Erro no ledger, leitura falha, raiz inacessível: silêncio, sai 0 (D10).
 *
 * Recorte de extração de executável (D9): o primeiro comando da linha que não é do
 *   shell. O detalhe está em `extrairExecutavel`.
 *
 * Incidente 2026-08-19: payload montado via `node argv`, nunca `printf`.
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/**
 * Resolve RAIZ do ledger ferramentas.jsonl.
 * Segue a mesma cadeia do ideias.cjs e scripts/ferramentas.cjs.
 */
function resolverRaiz(cwd) {
  try {
    const { resolverRaiz: fn } = require("./lib/raiz.cjs");
    const r = fn({ plugin: cwd });
    return r.raiz || cwd;
  } catch {
    return cwd;
  }
}

/**
 * Obtém timeout de sonda em milissegundos a partir de RFM_FERRAMENTAS_TIMEOUT_MS.
 * - Lê variável de ambiente
 * - Valida como inteiro > 0
 * - Retorna default 2000 se inválido ou ausente
 */
function obterTimeoutMs() {
  const env = process.env.RFM_FERRAMENTAS_TIMEOUT_MS;
  if (!env) return 2000;
  const valor = parseInt(env, 10);
  return (Number.isInteger(valor) && valor > 0) ? valor : 2000;
}

// O que o proprio shell resolve: palavra reservada e builtin. Nao ha executavel a conferir.
// Lista FECHADA de proposito: o que nao esta aqui e tratado como comando de verdade.
const DO_SHELL = new Set([
  "for", "case", "select", "function", "in", "do", "done", "fi", "esac", "then", "else", "elif",
  "if", "while", "until", "time", "coproc", "[[", "]]", "{", "}", "!",
  "cd", "export", "set", "unset", "source", ".", "pushd", "popd", "umask", "alias", "unalias",
  "shift", "eval", "exec", "read", "echo", ":", "exit", "return", "break", "continue", "wait",
  "trap", "local", "declare", "typeset", "readonly", "let", "type", "hash", "command", "builtin",
  "jobs", "fg", "bg", "disown", "kill", "shopt", "getopts", "mapfile", "readarray", "ulimit",
  "dirs", "history", "enable", "test", "[", "printf", "true", "false", "pwd",
]);
const NOME_DE_COMANDO = /^[0-9]*[A-Za-z_][A-Za-z0-9_.+-]*$/; // `7z` e `2to3` sim, numero puro nao
// Os lexers crescem ao quadrado em linha artificial; acima disto (sem os heredocs) o hook se cala.
const TETO_DA_LINHA = 8000;

/**
 * Tira o corpo de todo heredoc fechado. A mascara dos gates (`mascararCorposDeHeredoc`)
 * nao serve aqui: ela preserva o corpo quando nao tem certeza de que e so dado, e
 * `read -d '' X <<EOF` passaria a primeira palavra do texto por comando.
 */
function semCorposDeHeredoc(comando) {
  const { posicoesDeOperadorHeredoc, corpoDeHeredoc, fimDaLinhaLogica } = require("./lib/heredoc.cjs");
  let cmd = comando;
  let posicoes = posicoesDeOperadorHeredoc(cmd);
  // Cada `<<` sem fecho custa uma leitura ate o fim da linha: 50 passam de qualquer comando real.
  for (let n = 0; n < 50 && posicoes.length > 0; n++) {
    const p = posicoes.shift();
    const h = corpoDeHeredoc(cmd, p);
    if (!h || !h.fechado) continue;
    cmd = cmd.slice(0, fimDaLinhaLogica(cmd, p) + 1) + cmd.slice(h.fim);
    posicoes = posicoesDeOperadorHeredoc(cmd).filter((x) => x > p); // aspas do corpo mudavam a conta
  }
  return cmd;
}

/** Indice do segmento que fecha o parentese aberto em `k`; sem fecho, o ultimo. */
function fechoDoParentese(segmentos, k) {
  let nivel = 0;
  for (let j = k; j < segmentos.length; j++) {
    if (segmentos[j] === "(") nivel++;
    else if (segmentos[j] === ")" && --nivel === 0) return j;
  }
  return segmentos.length - 1;
}

/**
 * Extrai o primeiro executável de fora do shell que a linha de comando vai rodar.
 *
 * Quem separa a linha sao os mesmos lexers dos gates: aspas, heredoc, wrapper (`sudo`,
 * `timeout`) e atribuicao de env ja vem resolvidos. Aqui se pula o que nao e comando:
 * palavra do shell, funcao definida na propria linha e, inteiros ate o fecho, `((...))`,
 * `[[ ... ]]` e lista `a=(...)`. Subshell dentro de subshell se confunde com `((` e sai calado.
 * `case` encerra a busca: os padroes dele (`a) ...`) se confundem com comando.
 *
 * O extrator anterior separava por espaco e dava `for`, `n=1;` e o corpo do heredoc como
 * executavel que nao existe: 1.637 avisos falsos em 21.065 comandos de 7 dias (#853).
 */
function extrairExecutavel(comando) {
  if (!comando || typeof comando !== "string") return null;
  let segmentos, tokensComAspas, posicaoDeComando;
  try {
    ({ tokensComAspas, posicaoDeComando } = require("./lib/tokens-comando.cjs"));
    const { segmentosComAspas } = require("./lib/cwd-efetivo.cjs");
    // `${x%/}` vira `$_`: a chave dela partiria a palavra, e o resto pareceria comando.
    const semExpansao = (s) => s.replace(/(?<!\\)\$\{[^{}"'\n]*\}/g, "$$_");
    const linha = semExpansao(semExpansao(semCorposDeHeredoc(comando))); // duas: `${a:-${b}}`
    if (linha.length > TETO_DA_LINHA) return null;
    segmentos = segmentosComAspas(linha).map((s) => s.trim());
  } catch {
    return null; // D10: sem as libs, ou com linha que elas nao leem, o hook fica calado
  }

  const funcoes = new Set();
  segmentos.forEach((s, k) => {
    if (segmentos[k + 1] === "(" && segmentos[k + 2] === ")") funcoes.add(s);
    const m = /^function\s+(\S+)/.exec(s);
    if (m) funcoes.add(m[1]);
  });

  for (let k = 0; k < segmentos.length; k++) {
    const [antes, atual] = [segmentos[k - 1] || "", segmentos[k]];
    if (atual === "(" && (segmentos[k + 1] === "(" || /[\w\]]\+?=$/.test(antes))) { // ((n+1)), a=(x y)
      k = fechoDoParentese(segmentos, k);
      continue;
    }

    // `A="x y" cmd`: o token tem aspas, mas o `NOME=` esta fora delas, e e atribuicao.
    const tokens = tokensComAspas(atual, { contrabarra: true })
      .map((t) => (t.q && /^[A-Za-z_]\w*\+?=/.test(atual.slice(t.ini, t.fim)) ? { ...t, q: false } : t));
    const i = posicaoDeComando(tokens);
    if (i === null) continue;
    const alvo = tokens[i].v;
    if (alvo === "case" && !tokens[i].q) return null;
    if (alvo === "[[") { // `&&`, `||` e `(` partem o teste em varios segmentos
      while (k < segmentos.length && !/(^|\s)\]\](\s|$)/.test(segmentos[k])) k++;
      continue;
    }
    if (DO_SHELL.has(alvo) || funcoes.has(alvo)) continue;
    if (/[\/\\]/.test(alvo) ? /[$`*?{}]/.test(alvo) : !NOME_DE_COMANDO.test(alvo)) continue;
    return alvo;
  }
  return null;
}

/** true so para caminho absoluto que nao esta no disco; o relativo nunca e dado por ausente. */
function caminhoAusente(alvo) {
  const { normalizarMsys } = require("./lib/cwd-efetivo.cjs");
  const caminho = normalizarMsys(alvo.replace(/^~(?=[\/\\])/, os.homedir()));
  const absoluto = process.platform === "win32" ? /^[A-Za-z]:[\/\\]/.test(caminho) : path.isAbsolute(caminho);
  return absoluto && !["", ".exe", ".cmd", ".bat"].some((ext) => fs.existsSync(caminho + ext));
}

/**
 * Lê o ledger ferramentas.jsonl em processo (sem subprocess).
 * Retorna array de objetos {nome, receita, descoberto, data}.
 * Se arquivo não existe ou erro: retorna [].
 */
function lerLedger(raiz) {
  const alvo = path.join(raiz, "ferramentas.jsonl");
  try {
    const conteudo = fs.readFileSync(alvo, "utf8");
    const linhas = conteudo.split("\n").filter((l) => l.trim().length > 0);
    const objs = [];
    for (const linha of linhas) {
      try {
        objs.push(JSON.parse(linha));
      } catch {
        // linha malformada: ignora
      }
    }
    return objs;
  } catch {
    // arquivo não existe ou erro de leitura
    return [];
  }
}

/**
 * Consulta o ledger e retorna a entrada se existe.
 */
function consultarLedger(raiz, executavel) {
  if (!executavel) return null;
  const ledger = lerLedger(raiz);
  return ledger.find((o) => o.nome === executavel) || null;
}

/**
 * Sonda barata do executável: which (ou command -v em bash).
 * Retorna {achado: true/false, caminho?: string}.
 * O caminho achado NAO vira receita: a sonda prova existencia, nao invocacao.
 */
function sondarExecutavel(executavel) {
  try {
    // Argumentos em ARRAY, nunca string de shell interpolada. O nome do
    // executavel vem da linha de comando que a janela montou — valor de fora —
    // e monta-lo numa string de shell e a Issue #100 outra vez, fechada neste
    // repo em 2026-08-25.
    //
    // `command -v` e builtin, entao no Unix precisa de shell: o valor vai como
    // ARGUMENTO POSICIONAL (`"$1"`), nunca dentro do script.
    const timeoutMs = obterTimeoutMs();
    const saida = process.platform === "win32"
      ? execFileSync("where", [executavel], { encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "ignore"] })
      : execFileSync("sh", ["-c", 'command -v -- "$1"', "sh", executavel], { encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "ignore"] });

    // O `where` devolve UMA LINHA POR OCORRENCIA. Isso e resultado de busca, nao
    // receita — e nao vai para o ledger (D11). Fica so como sinal de que achou.
    return { achado: Boolean(saida.trim()) };
  } catch (e) {
    // NAO ACHAR e NAO CONSEGUIR CHECAR sao coisas diferentes, e colapsar as duas
    // era o cabecalho deste arquivo prometendo um terceiro caminho que o codigo
    // nao tinha (achado da revisao de 2026-08-25). O `where`/`command -v` sai
    // com codigo != 0 quando NAO ACHA — isso e resposta. Timeout, falta do
    // proprio `where`, ou erro de spawn nao sao resposta nenhuma: afirmar
    // ausencia a partir dali seria a mesma mentira que a D2 existe para impedir.
    //
    // Prazo estourado pode vir com `status: 0` e sem sinal: em Linux o `sh` as vezes
    // termina sozinho antes de o SIGTERM chegar. Quem denuncia e o `code` (ETIMEDOUT),
    // que so existe quando o spawn falhou, nunca quando a sonda respondeu.
    const respondeu = typeof e.status === "number" && !e.signal && !e.code;
    return respondeu ? { achado: false } : { achado: false, incerto: true };
  }
}


/**
 * Grava o fato positivo no ledger, pela porta unica.
 * Formato: {nome, descoberto, data} — SEM receita (D11).
 * Retorna {ok: true/false}.
 */
function gravarNoLedger(raiz, executavel, _caminhoDaSonda) {
  try {
    const script = path.join(__dirname, "..", "scripts", "ferramentas.cjs");

    // SEM `receita`, e o parametro da sonda entra aqui so para ficar explicito
    // que ele NAO e usado (D11). A sonda prova que o executavel existe; ela nao
    // sabe como invoca-lo. Em 2026-08-25 a primeira versao gravou a saida crua
    // do `where` como receita — dois caminhos concatenados, com um CR no meio —
    // e receita inventada custa mais que receita ausente. A receita entra
    // depois, pelo `registrar` explicito, quando alguem souber a invocacao.
    const entrada = {
      nome: executavel,
      descoberto: "sonda-consulta",
      data: new Date().toISOString().split("T")[0],
    };

    // `execFileSync` com argumentos em array, nunca `execSync` com o caminho
    // interpolado numa string de shell: e a regressao exata da Issue #100,
    // fechada neste repo em 2026-08-25.
    execFileSync(process.execPath, [script, "registrar", "--json"], {
      input: JSON.stringify(entrada),
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 5000,
      cwd: raiz,
      encoding: "utf8",
    });

    return { ok: true };
  } catch {
    // Falha de escrita nao derruba nada (D10)
    return { ok: false };
  }
}


/**
 * Anuncia ferramenta conforme o resultado da sonda.
 * Regra 14: uma linha, com efeito prático nomeado.
 */
function anunciar(tipo, executavel) {
  if (tipo === "disponivel") {
    process.stderr.write(
      `[ferramentas-consulta] '${executavel}' descoberta e registrada.\n`
    );
  } else if (tipo === "bloqueio") {
    process.stderr.write(
      `[ferramentas-consulta] executável não encontrado: '${executavel}' — task vai falhar ao tentar usá-la.\n`
    );
  } else if (tipo === "incerto") {
    process.stderr.write(
      `[ferramentas-consulta] não consegui conferir '${executavel}' — prossigo sem garantia.\n`
    );
  }
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    // Payload ilegível — D10, nunca recusa
    process.exit(0);
  }

  // Só age em Bash
  if (ev.tool_name !== "Bash") {
    process.exit(0);
  }

  const comando = (ev.tool_input || {}).command;
  const cwd = ev.cwd || process.cwd();

  if (typeof comando !== "string") {
    process.exit(0);
  }

  // Extrai executável
  const executavel = extrairExecutavel(comando);
  if (!executavel) {
    process.exit(0);
  }

  // Caminho se confere no disco: o `where` nao responde por caminho, e o relativo
  // depende de um `cd` que este hook nao segue.
  if (/[\/\\]/.test(executavel)) {
    if (caminhoAusente(executavel)) anunciar("bloqueio", executavel);
    process.exit(0);
  }

  // Resolve raiz
  const raiz = resolverRaiz(cwd);

  // Consulta ledger (sem subprocess)
  const entrada = consultarLedger(raiz, executavel);

  // D8 — Se está no ledger, confia e sai
  if (entrada) {
    process.exit(0);
  }

  // D12 — Não está no ledger: roda sonda de verdade
  const sonda = sondarExecutavel(executavel);

  if (sonda.achado) {
    // Acha a ferramenta — grava e anuncia
    gravarNoLedger(raiz, executavel, sonda.caminho);
    anunciar("disponivel", executavel);
  } else {
    // Não acha — anuncia bloqueio
    anunciar(sonda.incerto ? "incerto" : "bloqueio", executavel);
  }

  // D10 — sempre sai 0
  process.exit(0);
}

if (require.main === module) main();
