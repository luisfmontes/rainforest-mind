#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — exige forma minima na mensagem de `git commit` (Bash e
 * PowerShell, janela principal e subagente).
 *
 * Origem: analise de um plugin de dados de terceiro — 25 trailers
 * `Co-Authored-By` e commits sem corpo num repo que bania os dois por
 * CLAUDE.md (docs/rainforest/design/2026-09-12-absorver-plugin-terceiro.md, D2).
 * Regra que so vive em texto se viola; a metade que faltava neste plugin era
 * a MENSAGEM — `gate-staging-total.cjs` ja obriga `git add` por caminho, e
 * "por partes" ja e um commit por tarefa do plano.
 *
 * REGRA: assunto (primeira linha da mensagem) nao pode ser vazio, tem que
 * caber em 72 colunas e nao pode terminar em ponto final. Corpo (linha em
 * branco seguida de ao menos uma linha que NAO seja trailer, forma
 * `^[A-Za-z-]+: `) e obrigatorio quando o diff em stage do repositorio do
 * cwd toca MAIS de 3 arquivos OU MAIS de 150 linhas somadas
 * (`git diff --cached --numstat`, adicoes + remocoes). Commit pequeno
 * (ate 3 arquivos e ate 150 linhas) continua passando so com assunto —
 * o gate nao pode virar friccao no commit que ele quer incentivar.
 *
 * MENSAGEM. Vem de `-m`/`--message` (cada ocorrencia e um paragrafo; a
 * segunda em diante ja conta como corpo, exceto se for so trailer) ou de
 * `-F`/`--file <arquivo>` (le o arquivo: primeira linha e assunto, resto e
 * corpo). `-F -` so e lido quando a mensagem vem de um heredoc CITADO
 * (`<<'EOF'` ou `<<"EOF"`) no proprio comando, com a linha de fechamento
 * presente: o gate le o corpo do texto de `tool_input.command`, sem executar
 * nada (gates-sem-ruido D4; a semana medida teve 38 bloqueios desse caso).
 * Qualquer outra forma de `-F -` (heredoc sem aspas, here-string, pipe,
 * heredoc antes do commit ou separado por `;`) segue NAO RESOLVIVEL e barra
 * com exit 2 pedindo `-F <arquivo>`.
 * Sem nenhuma fonte de mensagem (nem `-m`, nem `-F`, nem flag de reuso)
 * tambem e nao-resolvivel. `--amend`, `--no-edit`, `-C <rev>` (reusa
 * mensagem) e `-c <rev>` (reusa e edita) pulam a checagem so sem mensagem
 * nova (sem `-m` nem `-F`): a mensagem ja existe em outro commit. Com `-m` ou
 * `-F`, a mensagem nova e lida e conferida (enxertos-fork D4).
 *
 * ESCOPO/DETECCAO: reaproveita `hooks/lib/tokens-comando.cjs` e
 * `hooks/lib/cwd-efetivo.cjs` (os mesmos modulos de `gate-staging-total.cjs`)
 * para segmentar a linha por `;`/`&&`/`||`/`|`/quebra de linha respeitando
 * aspas, achar a POSICAO DE COMANDO pulando wrapper de prefixo (`env`,
 * `sudo`, ...) e desempacotar wrapper de STRING (`bash -c "..."`, `eval
 * "..."`, `Invoke-Expression`/`iex`, `pwsh -Command`, `cmd /c`) — a mesma
 * extracao que `hooks/gate-git-verificacao.cjs` documenta para achar `git
 * commit` escondido, sem copiar aquele arquivo (ele e so-Bash; aqui precisa
 * valer para PowerShell tambem).
 *
 * Protege contra: `git commit` direto ou dentro de wrapper conhecido
 * (bash -c, eval, Invoke-Expression/iex, pwsh -Command, cmd /c) com assunto
 * vazio, longo demais, terminando em ponto, ou sem corpo num diff grande;
 * e mensagem que este gate nao consegue ler (`-F -` fora do heredoc citado,
 * nem `-m` nem `-F`). Isso inclui `git commit` PELADO, que abriria o editor — o harness
 * nao tem editor, e o commit que fecha um merge com conflito resolvido cai
 * aqui: o gesto e `git commit -F .git/MERGE_MSG` (achado da revisao,
 * 2026-09-12).
 * Não protege contra: indirecao por variavel (`M="$msg"; git commit -m
 * "$M"` — o valor so existe apos expansao do shell, que roda depois deste
 * gate ler `tool_input.command`); ofuscacao desenhada de proposito para
 * escapar deste parser escrito a mao (mesma ressalva de
 * `gate-git-verificacao.cjs`: isto e um quebra-molas contra o atalho por
 * conveniencia, nao uma fronteira contra evasao deliberada); `-F <arquivo>`
 * cujo arquivo nao pode ser lido (fail-open, ver `main()`).
 *
 * Saidas de emergencia: nenhuma alem do fail-open acima — nao ha
 * `RAINFOREST_GATE_OFF` (nem o arquivo de desligar, retirado em #417) aqui de proposito: a
 * pior consequencia de bloqueio e "use -F <arquivo>" ou "escreva um corpo",
 * nunca perda de trabalho, entao nao ha necessidade de escape dedicado.
 */

const fs = require("node:fs");
const path = require("node:path");
const { gitDeHook } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { acharGitAcima } = require(path.join(__dirname, "lib", "caminho-real.cjs"));
const {
  segmentosComAspas, dialetoDoWrapper, emLeituraAntiga, cwdPorSegmento, normalizarMsys,
  CD, PUSHD, SET_LOCATION, PUSH_LOCATION,
} = require("./lib/cwd-efetivo.cjs");
const {
  tokensComAspas, ehComando, posicaoDeComando, textoAPartir, desempacotarWrapperDeString,
} = require("./lib/tokens-comando.cjs");
const { mascararCorposDeHeredoc, tetoDoAnalisado, mensagemDoTeto } = require("./lib/heredoc.cjs");

// Flags globais do git (antes do subcomando) que consomem o token seguinte.
const FLAG_GLOBAL_COM_VALOR = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix",
]);

const TRAILER = /^[A-Za-z-]+: /;
const LIMITE_ASSUNTO = 72;
const LIMITE_ARQUIVOS = 3;
const LIMITE_LINHAS = 150;

// `gitDeHook`: o repositorio medido vem do `cd` do comando (enxertos-fork D5), e a config dele nao
// pode rodar programa dentro do hook, antes da aprovacao do comando.
const git = gitDeHook;

// O `main` roda duas vezes por comando liberado (duas-leituras): o aviso sai uma vez so.
let avisouInativo = false;
function avisaInativo(texto) {
  if (!avisouInativo) process.stderr.write(`[gate-mensagem-commit] ${texto} — gate INATIVO nesta chamada.\n`);
  avisouInativo = true;
}

/**
 * `null` se o segmento tokenizado nao e uma chamada `git commit`; senao os
 * tokens (com aspas preservadas, ver `tokensComAspas`) depois do subcomando.
 */
function analisaGitCommit(toks) {
  const pos = posicaoDeComando(toks);
  if (pos === null || !ehComando(toks[pos], "git", true)) return null;
  let i = pos + 1;
  while (i < toks.length && !toks[i].q && toks[i].v.startsWith("-")) {
    const v = toks[i].v;
    i += (FLAG_GLOBAL_COM_VALOR.has(v) && !v.includes("=")) ? 2 : 1;
  }
  if (i >= toks.length || toks[i].v !== "commit") return null;
  return { argsToks: toks.slice(i + 1) };
}

/**
 * `analisaGitCommit` mais o desempacotamento de wrapper de STRING (mesma
 * extracao usada por `gate-staging-total.cjs`) — acha `git commit` dentro de
 * `bash -c "..."`, `eval "..."`, `Invoke-Expression`/`iex`, `pwsh -Command`,
 * `cmd /c`. `{ incerto: true }` quando o conteudo do wrapper nao e legivel
 * (substituicao de comando, variavel) — tratado como "nao achei nada aqui",
 * nao como bloqueio: este gate e sobre FORMA de mensagem, nao sobre evasao.
 */
// #736 (D3): o interno do wrapper se segmenta no dialeto do wrapper.
function analisaSegmentoCommit(segTexto, ferramenta, dialeto = ferramenta === "PowerShell" ? "powershell" : "bash") {
  const toks = tokensComAspas(segTexto);
  const g = analisaGitCommit(toks);
  if (g) return g;
  const pos = posicaoDeComando(toks);
  if (pos === null) return null;
  const { interno, ilegivel } = desempacotarWrapperDeString(textoAPartir(toks, pos), { ferramenta });
  if (ilegivel || interno === null) return null;
  const dInterno = dialetoDoWrapper(toks[pos].v, dialeto);
  for (const sub of segmentosComAspas(interno, dInterno === "powershell" && !emLeituraAntiga(), { dialeto: dInterno })) {
    const r = analisaSegmentoCommit(sub, ferramenta, dInterno);
    if (r) return r;
  }
  return null;
}

/** Acha o primeiro `git commit` em qualquer segmento do comando bruto. */
function achaGitCommit(cmd, ferramenta) {
  // Na leitura antiga (D4), sem o PowerShell, como a base.
  for (const seg of segmentosComAspas(cmd, ferramenta === "PowerShell" && !emLeituraAntiga())) {
    const g = analisaSegmentoCommit(seg, ferramenta);
    if (g) return { ...g, seg };
  }
  return null;
}

/**
 * enxertos-fork D5: o cwd EFETIVO do segmento do `git commit` (o `cd` que vem antes
 * na cadeia vale), para o `diff --cached` e para o `-F <arquivo>` relativo. Mesma
 * conta de `hooks/gate-fechar-issue.cjs` (`cwdPorSegmento`). Destino incerto, ou
 * segmento que o mapa nao acha, mantem o cwd do evento (o comportamento de antes).
 * Chama `cwdPorSegmento` direto, sem o embrulho de `hooks/gate-fechar-issue.cjs`:
 * o `rodarComDuasLeituras(main)` do fim do arquivo ja cobre as duas leituras.
 */
function cwdDoCommit(cmdParaAnalise, seg, ferramenta, cwdDoEvento) {
  const ps = ferramenta === "PowerShell";
  const mapa = ps
    ? cwdPorSegmento(cmdParaAnalise, cwdDoEvento, false, { ferramentaPowerShell: true })
    : cwdPorSegmento(cmdParaAnalise, cwdDoEvento, undefined, { noclobber: true });
  const alvo = seg.trim();
  const k = mapa.findIndex((e) => e.seg.trim() === alvo);
  if (k < 0) return cwdDoEvento;
  // enxertos-fork D5: `cd` que só roda sob condição não é efetivo. Os
  // separadores vêm de `fins` (o `segmentosComAspas` da mesma leitura de `cwdPorSegmento`),
  // onde `e` é `&&` ou `||`.
  if (cdCondicionalAntes(cmdParaAnalise, ps, mapa, k)) return cwdDoEvento;
  const entrada = mapa[k];
  return !entrada.incerto ? entrada.cwd : cwdDoEvento;
}

const MOVEDORES_DE_DIRETORIO = [CD, PUSHD, SET_LOCATION, PUSH_LOCATION];
const ehMovedorDeDiretorio = (texto) => MOVEDORES_DE_DIRETORIO.some((re) => re.test(texto));

/**
 * enxertos-fork D5: `true` se algum `cd`/`pushd`/`Set-Location`/`Push-Location`
 * antes do commit (segmento `k` do mapa) esta separado do commit por `;` ou quebra de linha,
 * ou se o comando tem `||`. Nesses casos o commit pode rodar sem o `cd` ter dado certo, o
 * destino e incerto e quem chama usa o cwd do evento (o comportamento da base). Com `&&` do
 * `cd` ate o commit (`git status && cd y && git commit`), o `cd` e efetivo.
 */
function cdCondicionalAntes(cmd, ps, mapa, k) {
  const fins = segmentosComAspas(cmd, false, { ferramentaPowerShell: ps, noclobber: !ps }).fins || [];
  // enxertos-fork D5: `cd` separado do commit por `;` ou quebra de linha
  // (fins ";") só roda sob condição. Com `&&` depois do `cd` o commit só roda se o `cd` deu
  // certo, então o `cd` é efetivo. Desvio: `fins` não distingue `&&` de `||` (os dois são
  // "e"), então qualquer `||` no comando torna o `cd` incerto (`true || cd x && git commit`
  // roda o commit no cwd do evento, se o `true` der certo).
  const temOu = cmd.includes("||");
  for (let j = 0; j < k; j += 1) {
    if (!ehMovedorDeDiretorio(mapa[j].seg)) continue;
    if (temOu) return true;
    for (let t = j; t < k; t += 1) if (fins[t] === ";") return true;
  }
  return false;
}

/**
 * Desmonta flag curta AGRUPADA (`-am`, `-qm`, `-qam`) e flag curta com valor
 * COLADO (`-mtexto`) em tokens separados, antes de `leFlagsCommit` — Issue
 * #263: `-am "x"`/`-qm "x"`/`-qam "x"` eram lidos como um token so, que nunca
 * batia em `-m`/`--message`, e o gate bloqueava com "nenhuma mensagem
 * resolvivel" mesmo com a mensagem ali.
 *
 * So mexe em token NAO CITADO (`!tok.q`) que casa `/^-([aq]*)([mF])(.*)$/`:
 * zero ou mais letras `-a`/`-q` (uma por token, na ordem em que apareceram),
 * seguidas de `-m` ou `-F`, seguidas do restante colado — se nao vazio, vira
 * um token de valor novo. `-m`/`-F` isolados (resto vazio, sem `a`/`q`)
 * produzem so o proprio token, identico a hoje — nao regride. `-a` sozinho
 * (sem `m`/`F` logo depois) nao casa e sai inalterado, continua barrando por
 * falta de mensagem.
 */
function desmontarFlagsCurtas(argsToks) {
  const out = [];
  for (const tok of argsToks) {
    if (tok.q) { out.push(tok); continue; }
    const m = /^-([aq]*)([mF])(.*)$/.exec(tok.v);
    if (!m) { out.push(tok); continue; }
    const [, letras, mf, resto] = m;
    for (const letra of letras) out.push({ v: `-${letra}`, q: false });
    out.push({ v: `-${mf}`, q: false });
    if (resto) out.push({ v: resto, q: false });
  }
  return out;
}

/**
 * Le as flags de mensagem/reuso do `git commit`. Devolve
 * `{ mParts, fFile, reusaMensagem }`. `reusaMensagem` e true com
 * `--amend`, `--no-edit`, `-C <rev>` ou `-c <rev>` — qualquer um ja basta
 * para pular toda checagem de forma.
 */
function leFlagsCommit(argsToks) {
  const mParts = [];
  let fFile = null;
  let reusaMensagem = false;
  let i = 0;
  while (i < argsToks.length) {
    const tok = argsToks[i];
    const v = tok.v;
    if (!tok.q && (v === "-m" || v === "--message")) {
      if (i + 1 < argsToks.length) { mParts.push(argsToks[i + 1].v); i += 2; } else i += 1;
      continue;
    }
    if (!tok.q && v.startsWith("--message=")) { mParts.push(v.slice("--message=".length)); i += 1; continue; }
    if (!tok.q && (v === "-F" || v === "--file")) {
      if (i + 1 < argsToks.length) { fFile = argsToks[i + 1].v; i += 2; } else i += 1;
      continue;
    }
    if (!tok.q && v.startsWith("--file=")) { fFile = v.slice("--file=".length); i += 1; continue; }
    if (!tok.q && (v === "--amend" || v === "--no-edit")) { reusaMensagem = true; i += 1; continue; }
    if (!tok.q && (v === "-C" || v === "--reuse-message" || v === "-c" || v === "--reedit-message")) {
      reusaMensagem = true;
      i += (i + 1 < argsToks.length) ? 2 : 1;
      continue;
    }
    i += 1;
  }
  return { mParts, fFile, reusaMensagem };
}

// Lista branca da primeira linha de um commit por heredoc (gates-sem-ruido D4,
// rodada 4 do revisar; enxertos-fork D3 acrescenta as formas inertes). Palavra
// literal: simples (sem `$`, crase, `\`, `;`, `|`, `<`, `>`) ou entre aspas
// duplas sem `"`, `$`, crase, `\` nem quebra de linha; o delimitador e um nome
// simples entre aspas simples.
const PALAVRA_SIMPLES = "[A-Za-z0-9_.@+,~%/:=-]+";
// enxertos-fork D3: palavra entre aspas nunca começa com `-`, em nenhum
// lugar da lista branca. O shell tira as aspas, e `"--receive-pack=x"` chegaria ao git
// como opção (`git push origin "--receive-pack=touch x"` passava).
const PALAVRA_ASPAS = "\"(?!-)[^\"$`\\\\\\n]*\"";
const PALAVRA_LITERAL = "(?:" + PALAVRA_SIMPLES + "|" + PALAVRA_ASPAS + ")";
// enxertos-fork D3: opção de leitura do git (segmento `git rev-parse|log|status|diff|show`
// antes do commit) só passa se casar EXATAMENTE com esta lista branca, tirada das leituras
// medidas. Lista branca e não de proibidas: o git aceita abreviação de opção longa
// (`--outp=x` é `--output=x`), e `--output` grava arquivo, `--ext-diff` e `--textconv`
// rodam programa. Cada entrada casa a palavra inteira (o espaço ou o ` && ` depois dela
// é exigido pela regex de fora).
const OPCOES_DE_LEITURA = [
  "-[0-9]+", `--format=${PALAVRA_LITERAL}`, `--pretty=${PALAVRA_LITERAL}`,
  "--oneline", "--short", "--porcelain", "--porcelain=v[12]", "--show-toplevel",
  "--abbrev-ref", "--stat", "--cached", "--staged", "--name-only", "--name-status",
  "--ignore-cr-at-eol", "--",
];
// Palavra de leitura: opção da lista branca, ou palavra sem `-` na frente (literal). Entre
// aspas vale o `(?!-)` de `PALAVRA_ASPAS` (`"--output=x"` chegaria ao git como `--output=x`).
const PALAVRA_DE_LEITURA = `(?:${OPCOES_DE_LEITURA.join("|")}|(?!-)${PALAVRA_SIMPLES}|${PALAVRA_ASPAS})`;
// enxertos-fork D3: opções do `git commit` antes do `-F -`. Lista branca
// (o git aceita abreviação de opção longa: `--fix=HEAD` é `--fixup=HEAD`), então o que não
// está aqui barra. `--trailer`, `--squash`, `--fixup`, `--template`, `--cleanup` e
// `--no-verify` mudam ou pulam a checagem da mensagem; por isso ficam de fora.
const OPCOES_DE_COMMIT = [
  "-q", "--quiet", "-s", "--signoff", "-a", "--all", "--allow-empty", `--author=${PALAVRA_SIMPLES}`,
  "--amend", "--no-edit", "-S", "--gpg-sign", "--no-gpg-sign", "-v", "--verbose", "--no-post-rewrite",
];
// enxertos-fork D3: argumentos do `&& git push` no fim do comando. Palavra
// sem `-` na frente, ou exatamente `-u`, `--set-upstream`, `--force-with-lease`, `--tags` e `-q`.
// Palavra com `+` na frente é refspec de push forçado e barra. Entre aspas vale a mesma
// regra: `(?![-+])` no lugar do `(?!-)` de `PALAVRA_ASPAS`.
const ARGS_DE_PUSH = "(?:-u|--set-upstream|--force-with-lease|--tags|-q|(?![-+])" + PALAVRA_SIMPLES +
  "|\"(?![-+])[^\"$`\\\\\\n]*\")";
const LINHA0_HEREDOC = new RegExp(
  `^(?:(?:cd ${PALAVRA_LITERAL}|git add ${PALAVRA_LITERAL}(?: ${PALAVRA_LITERAL})*|` +
  `git (?:rev-parse|log|status|diff|show)(?: ${PALAVRA_DE_LEITURA})*|git branch --show-current) && )*` +
  `git commit(?: (?:${OPCOES_DE_COMMIT.join("|")}))* -F - <<(-?)(?:'([A-Za-z_][A-Za-z0-9_]*)'|"([A-Za-z_][A-Za-z0-9_]*)")` +
  `(?: && git push(?: ${ARGS_DE_PUSH})*)?$`
);

/**
 * Mensagem de `git commit -F -` quando o stdin e um heredoc CITADO (D4).
 * Devolve a string da mensagem ou `null` (o gate entao barra como antes).
 * So a forma literal: a PRIMEIRA linha do comando casa `LINHA0_HEREDOC`, e o
 * corpo sao as linhas seguintes ate a primeira igual ao delimitador (com `<<-`,
 * sem as tabulacoes a esquerda, como no bash). Com o commit na primeira linha,
 * nenhum heredoc anterior existe; com aspa dupla so em volta de palavra literal, e
 * sem `$`, crase nem `\` na linha (`<`, `>`, `;`, `|` e `&` so dentro dessa aspa), nada
 * toma o stdin nem estende a linha. Rodadas 2 a 4 do revisar mostraram que
 * ler heredoc generico (lista negra de formas) sempre deixava vizinha aberta.
 */
function mensagemDeHeredoc(cmd) {
  if (typeof cmd !== "string" || cmd.includes("\r")) return null;
  const linhas = cmd.split("\n");
  const m = LINHA0_HEREDOC.exec(linhas[0]);
  if (!m) return null;
  const delim = m[2] || m[3];
  const tira = (l) => (m[1] === "-" ? l.replace(/^\t+/, "") : l);
  for (let i = 1; i < linhas.length; i += 1) {
    if (tira(linhas[i]) === delim) return linhas.slice(1, i).map(tira).join("\n");
  }
  return null;
}

/**
 * `true` se, depois da primeira linha em branco em `linhasResto`, existe ao
 * menos uma linha nao-vazia que NAO seja trailer (`^[A-Za-z-]+: `).
 */
function temCorpo(linhasResto) {
  let viuBranco = false;
  for (const l of linhasResto) {
    if (!viuBranco) {
      if (l.trim() === "") viuBranco = true;
      continue;
    }
    if (l.trim() === "") continue;
    if (TRAILER.test(l)) continue;
    return true;
  }
  return false;
}

/** `{arquivos, linhas}` a partir da saida crua de `git diff --cached --numstat`. */
function contaDiff(numstatRaw) {
  const linhasBrutas = numstatRaw.split(/\r?\n/).filter((l) => l.trim() !== "");
  let linhas = 0;
  for (const l of linhasBrutas) {
    const [add, rem] = l.split("\t");
    linhas += (/^\d+$/.test(add) ? parseInt(add, 10) : 0) + (/^\d+$/.test(rem) ? parseInt(rem, 10) : 0);
  }
  return { arquivos: linhasBrutas.length, linhas };
}

const FORMA_ESPERADA =
  `Forma esperada da mensagem de commit:\n` +
  `  Assunto ate ${LIMITE_ASSUNTO} colunas, sem ponto final\n` +
  `  <linha em branco>\n` +
  `  Corpo explicando o PORQUE da mudanca (trailer como Co-Authored-By nao conta como corpo)\n\n` +
  `Use -m "Assunto" -m "corpo que explica o porque", ou -F <arquivo> com a mensagem completa.\n`;

function bloqueia(motivo) {
  process.stderr.write(
    `BLOQUEADO pelo gate de mensagem de commit do rainforest-mind.\n\n` +
    `Motivo: ${motivo}\n\n` +
    FORMA_ESPERADA
  );
  process.exit(2);
}

/**
 * Ramo separado (nao passa por `bloqueia()`) para o corpo obrigatorio
 * ausente — mantido como ponto de saida proprio de proposito, para a
 * mutacao de prova (Objetivo 4) poder trocar SO este `process.exit(2)`,
 * sem afetar a validacao de assunto nem a de mensagem nao-resolvivel.
 */
function bloqueiaCorpoAusente(arquivos, linhas) {
  process.stderr.write(
    `BLOQUEADO pelo gate de mensagem de commit do rainforest-mind.\n\n` +
    `Motivo: ${arquivos} arquivo(s), ${linhas} linha(s) em stage — acima do limiar ` +
    `(${LIMITE_ARQUIVOS} arquivos ou ${LIMITE_LINHAS} linhas), corpo e obrigatorio\n\n` +
    FORMA_ESPERADA
  );
  process.exit(2);
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0); // payload ilegivel nunca trava o trabalho do usuario
  }

  if (ev.tool_name !== "Bash" && ev.tool_name !== "PowerShell") process.exit(0);
  const cmd = (ev.tool_input || {}).command;
  if (typeof cmd !== "string") process.exit(0);
  if (ev.tool_name === "Bash") {
    // D14: corpo de heredoc analisado acima do teto barra antes de qualquer segmentacao.
    const tetoHeredoc = tetoDoAnalisado(cmd);
    if (tetoHeredoc.excede) {
      process.stderr.write("BLOQUEADO pelo gate de mensagem de commit do rainforest-mind.\n\n" + mensagemDoTeto(tetoHeredoc));
      process.exit(2);
    }
  }

  // Issue #263: corpo de heredoc nao e comando, e nao pode ser varrido em
  // busca de `git commit` — mesma mascara que `gate-staging-total.cjs` usa.
  const cmdParaAnalise = mascararCorposDeHeredoc(cmd);
  const achado = achaGitCommit(cmdParaAnalise, ev.tool_name);
  if (!achado) process.exit(0); // comando sem `git commit`

  const { mParts, fFile, reusaMensagem } = leFlagsCommit(desmontarFlagsCurtas(achado.argsToks));
  // enxertos-fork D4: reuso de mensagem pula a checagem so sem mensagem nova (`-m` ou `-F`).
  // --amend/--no-edit/-C/-c sem mensagem nova saem aqui.
  const temMensagemNova = mParts.length > 0 || fFile !== null;
  if (reusaMensagem && !temMensagemNova) process.exit(0);

  // `-F -<<EOF` colado vira o arquivo `-<<EOF`, que nao existe, e o gate saia
  // INATIVO (rodada 4 do revisar): stdin disfarcado de arquivo barra.
  if (typeof fFile === "string" && fFile.startsWith("-<")) {
    bloqueia("mensagem via `-F -` (stdin) ou heredoc nao e resolvivel por este gate — use -F <arquivo>");
  }
  const mensagemHeredoc = fFile === "-" ? mensagemDeHeredoc(cmd) : null;
  if (fFile === "-" && mensagemHeredoc === null) {
    bloqueia("mensagem via `-F -` (stdin) ou heredoc nao e resolvivel por este gate — use -F <arquivo>");
  }

  const cwdDoEvento = ev.cwd || process.cwd();
  // enxertos-fork D5: o repositório do commit é o do `cd` da cadeia, não o do evento.
  const cwdDoRepo = cwdDoCommit(cmdParaAnalise, achado.seg, ev.tool_name, cwdDoEvento);
  const partes = [...mParts];
  if (fFile !== null && fFile !== "-") {
    const arquivo = normalizarMsys(fFile); // `/c/x` do Git Bash: o Node leria `C:\c\x`
    const caminho = path.isAbsolute(arquivo) ? arquivo : path.join(cwdDoRepo, arquivo);
    let conteudo;
    try {
      conteudo = fs.readFileSync(caminho, "utf8");
    } catch {
      avisaInativo(`nao consegui ler '${caminho}' (para a mensagem ser conferida, grave o arquivo num comando anterior e passe o caminho absoluto, sem variavel e fora de /tmp)`);
      process.exit(0);
    }
    partes.push(conteudo);
  }
  if (mensagemHeredoc !== null) partes.push(mensagemHeredoc);

  if (partes.length === 0) {
    bloqueia("nenhuma mensagem resolvivel (sem -m, sem -F, sem flag de reuso) — use -F <arquivo>; fechando merge, -F .git/MERGE_MSG");
  }

  const linhas = partes.join("\n\n").split(/\r?\n/);
  const assunto = linhas[0] || "";
  if (assunto === "") bloqueia("assunto vazio");
  if (assunto.length > LIMITE_ASSUNTO) {
    bloqueia(`assunto com ${assunto.length} colunas, acima do limite de ${LIMITE_ASSUNTO}`);
  }
  if (assunto.endsWith(".")) bloqueia("assunto termina em ponto final");

  let falha = null;
  const numstatRaw = git(cwdDoRepo, ["diff", "--cached", "--numstat"], { aoFalhar: (f) => { falha = f; } });
  if (numstatRaw === null) {
    // Sem resposta do git: ou o proprio git esta quebrado, ou so este diff falhou num
    // repositorio (#849), e nos dois avisa e libera; ou o cwd nao e repo, e nao ha o que
    // avisar. Quem diz se e repo e o disco: o git ja falhou aqui.
    if (git(cwdDoRepo, ["--version"]) === null && git(process.cwd(), ["--version"]) === null) {
      avisaInativo(`git nao respondeu para '${cwdDoRepo}'`);
    } else if (fs.existsSync(cwdDoRepo) && acharGitAcima(cwdDoRepo)) {
      avisaInativo(`nao consegui medir o stage de '${cwdDoRepo}' (etapa ${falha.etapa}, status ${falha.status}, sinal ${falha.sinal}, erro ${falha.erro})`);
    }
    process.exit(0);
  }

  const { arquivos, linhas: numLinhas } = contaDiff(numstatRaw);
  if (arquivos > LIMITE_ARQUIVOS || numLinhas > LIMITE_LINHAS) {
    if (!temCorpo(linhas.slice(1))) {
      bloqueiaCorpoAusente(arquivos, numLinhas);
    }
  }

  process.exit(0);
}

// #736 (D4): a leitura nova e a antiga do segmentador; barra se qualquer uma barrar.
require("./lib/duas-leituras.cjs").rodarComDuasLeituras(main);
