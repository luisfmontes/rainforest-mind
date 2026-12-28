#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — barra `gh issue close` direto, palavras-chave falsas (português), e `gh pr create/edit/merge` sem evidência.
 * Protege contra: gh issue close direto / gh pr merge/create sem marcador de evidência
 * Não protege contra: gh commands de leitura (issue view, pr view)
 *
 * Decisões D15, D16, D17 (2026-09-04): fechar Issue sem o marcador de evidência é bloqueado, e palavras-chave falsas em português são impedidas.
 * - `gh issue close <n>` direto → exit 2, stderr aponta para scripts/fechar-issue.cjs
 * - `gh pr create`/`gh pr edit`/`gh issue create`/`gh issue comment` com corpo citando palavras-chave falsas (português): `fecha`, `encerra`, `conclui`, `corrige`, `resolvida`, etc. → exit 2 com instruções
 * - `gh pr create`/`gh pr edit`/`gh pr merge` com corpo citando `closes #N` para Issue sem marcador → exit 2
 * - `gh pr merge`: lê a descrição real via `gh pr view <ref> --json body` e verifica as
 *   Issues citadas ali. Leitura falhou (exit ≠ 0, JSON inválido, sem rede) → bloqueia.
 *   O `--body`/`--subject`/`--body-file` do merge (mensagem do commit de merge, que
 *   também fecha Issue na branch padrão) é verificado à parte. Só passa a forma da
 *   lista de formas permitidas (`analisarPrMerge`, #496).
 * - `gh api` que mergeia PR (`PUT pulls/N/merge`) ou fecha Issue (`state=closed`,
 *   `closeIssue`, `mergePullRequest`) → exit 2. Corpo vindo de `--input` fica de fora.
 * - Corpo ilegível (editor interativo) → exit 2 dizendo isso
 * - Saídas de emergência: `RAINFOREST_GATE_OFF=1` e a chave do config (o arquivo `.rainforest-gate-off` deixou de ser lido, #417)
 *
 * O gate só LÊ via `gh issue view --json comments` e `gh pr view --json body`; nunca escreve.
 *
 * D15 (15ª revisão, 2026-09-04): `gh pr create --body "wip"` (0) → `gh pr edit 5
 * --body "Closes #12"` (0, `pr edit` não era gatilho) → `gh pr merge 5 --squash
 * --body "msg"` (0, checava o `--body` do MERGE, não a descrição do PR) — a Issue
 * #12 fechava no merge sem nunca passar pela checagem do marcador. `pr edit` virou
 * gatilho como `pr create`; `pr merge` passou a ler a descrição real do PR.
 */

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { MARCADOR } = require("./lib/marcador-evidencia.cjs");
const { caminhoExecutavel, executar } = require("./lib/resolver-executavel.cjs");
const {
  tokensComAspas, posicaoDeComando, textoAPartir, WRAPPERS_QUE_REPASSAM,
  WRAPPERS_DE_COMANDO, desempacotarWrapperDeString, OPERADORES_DE_DOIS,
  colapsaContinuacaoDeLinhaNoTopo, semContrabarra, reduzEscapeAspasDuplas, contemConstrucaoIlegivel,
} = require("./lib/tokens-comando.cjs");
const { cwdPorSegmento: cwdPorSegmentoDaLib, normalizarMsys, comLeituraAntiga, pipeDeNoclobber } = require("./lib/cwd-efetivo.cjs");
// #736: o mapa de cwd sai da leitura antiga, a mesma do `segmentosParaGate` deste gate.
const cwdPorSegmento = (...a) => comLeituraAntiga(() => cwdPorSegmentoDaLib(...a));
const { corpoDeHeredoc, linhaDoHeredocTemInterpretador, fimDaLinhaLogica, restoDepoisDoHeredoc, mascararCorposDeHeredoc, classificarDestinoDoHeredoc, tetoDoAnalisado, mensagemDoTeto } = require("./lib/heredoc.cjs");

/**
 * Normaliza o nome de um executável: remove caminho, extensão e aspas.
 * Exemplos: `gh`, `gh.exe`, `gh.cmd`, `"gh"`, `C:\x\gh.exe` → `gh`
 */
function normalizarExecutavel(nome) {
  let sem_aspas = nome.replace(/^["']|["']$/g, "");
  sem_aspas = path.basename(sem_aspas);
  sem_aspas = sem_aspas.replace(/\.(exe|cmd|bat)$/i, "");
  return sem_aspas.toLowerCase();
}

/**
 * Verifica se os subcomandos contêm uma sequência específica (case-insensitive).
 */
function temSubcomando(subcomandos, padrao) {
  return indiceSequencia(subcomandos, padrao) !== -1;
}

/**
 * Índice da primeira ocorrência de `padrao` como sub-sequência CONTÍGUA
 * (case-insensitive) em `tokens`, ou -1 se não achar.
 *
 * #339: a contrabarra sai do token antes de comparar. Fora de aspas o bash
 * remove `\` de qualquer caractere (`gh issue \close 12` roda `gh issue close
 * 12`), e é isso que sobra de `bash -c "gh issue \\\<quebra>close 12"` depois
 * da primeira passada. Nenhum padrão tem contrabarra, então a comparação só
 * fica mais larga: `"\close"` citado (que o bash manteria) passa a barrar, e
 * esse comando o `gh` recusaria de qualquer jeito.
 */
// Revisão 1 (zerar-issues-10): aspas ANSI-C também escondiam o subcomando —
// `gh issue $'close' 12` e `gh issue $'clo\x73e' 12` rodam `gh issue close
// 12`, e o token chegava como `$close`/`$clo\x73e`. O `$` da frente sai (o
// mesmo desconto de `ehComando`, A4) e os escapes numéricos do ANSI-C viram o
// caractere antes de tirar as contrabarras. Aplicado a qualquer token, a
// decodificação só alarga a comparação, como a contrabarra acima.
//
// `semContrabarra` mudou-se para `hooks/lib/tokens-comando.cjs` (tarefa 1 do
// plano `gate-subagente-sem-gh`, 2026-09-28): `hooks/gate-subagente-sem-gh.cjs`
// precisa da MESMA normalização para comparar subcomando de `gh`, e duas
// cópias divergiriam num escape novo aprendido só numa delas.
function indiceSequencia(tokens, padrao) {
  for (let i = 0; i <= tokens.length - padrao.length; i++) {
    if (
      tokens
        .slice(i, i + padrao.length)
        .every((s, idx) => semContrabarra(s).toLowerCase() === padrao[idx].toLowerCase())
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Extrai o corpo de um heredoc a partir da posição `i`.
 * Recebe `cmd[i..]` começando por `<<` ou `<<-` seguido de delimitador
 * (nu, entre aspas simples ou duplas).
 * Retorna `{ fim, corpo, comando }` ou `null` se não há heredoc.
 *
 * `fim` = índice logo após a linha do delimitador de fechamento
 * `corpo` = texto entre a linha do `<<` e a linha de fechamento
 * `comando` = primeiro token (nome executável normalizado, minúsculo) do comando
 *
 * Se o delimitador nunca aparece, trata todo o resto como corpo.
 */
// Corpos de heredoc tratados como DADO nesta invocação. A estrutura deles
// não é comando (é isso que a D1 conserta — `).` em prosa não é subshell
// mais `source`), mas o TEXTO ainda é varrido pelos padrões diretos do gate
// (`gh issue close`, `gh pr merge`…) em `verificarTextosDeHeredoc`: sétima
// revisão do zerar-issues-3 (2026-09-13) mostrou que o corpo pode acabar
// executado por caminhos que nenhuma leitura lexical rastreia — gravado em
// arquivo e rodado na linha seguinte, `while read -r l; do $l; done <<EOF`,
// `mapfile` + `${a[0]}`, interpretador em variável (`$I <<EOF`). A cf1ad768
// barrava todos esses por ver a linha `gh issue close 12` do corpo; este
// gate não pode ser pior que ela.
const TEXTOS_DE_HEREDOC = [];

// Fim de toda recusa do corpo do PR: a única saída que passa em todos os casos.
// Os comandos de exemplo saem de `join`: linha do fonte com o subcomando de
// escrita do gh por extenso faz o gate-subagente-sem-gh barrar subagente que
// roda este gate, que é como ele se mede (revisão 3).
const EXEMPLO_PR_CREATE = ["gh pr", "create"].join(" ");
const EXEMPLO_PR_EDIT = ["gh pr", "edit"].join(" ");
const RECEITA_CORPO_PR =
  `Receita que passa:\n` +
  `  1. Grave o corpo antes, com a ferramenta de escrita (Write), num caminho absoluto literal do Windows, por exemplo o scratchpad da sessão;\n` +
  `  2. num comando que só tem o gh: ${EXEMPLO_PR_CREATE} --title "<título>" --body-file "<caminho literal>" (ou ${EXEMPLO_PR_EDIT} <n> --body-file "<caminho literal>").\n` +
  `Comando barrado não roda nenhuma parte: o arquivo que ele criaria não existe.\n`;

// #407: o comando inteiro desta chamada. O `--body-file` é lido no PreToolUse,
// ANTES de o comando rodar — quando a mesma linha cria o arquivo por heredoc
// (`cat > corpo.md <<'EOF' ... EOF` e depois `gh pr create --body-file
// corpo.md`), o arquivo ainda não existe, e o corpo está no próprio comando.
let COMANDO_INTEIRO = "";

/**
 * Corpo do heredoc que, neste mesmo comando, é redirecionado para `caminho`
 * (`cat > P <<`, `cat >| P <<`, `tee P <<`), ou `null`. `P` relativo resolve
 * contra o cwd do segmento do `gh` — o mesmo contra o qual o `--body-file` foi
 * resolvido.
 */
function corpoDeHeredocQueCria(comando, caminho, cwdSegmento) {
  const igual = (a, b) => process.platform === "win32"
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);
  // `>>` e `tee -a` acrescentam; vários heredocs ao mesmo arquivo: o gh lê o
  // que sobrar, então o gate soma TODOS os corpos (o último escritor e os
  // acréscimos entram). Corpo com expansão (`$N`, crase) em heredoc de
  // delimitador nu não se lê sem rodar o shell: ilegível.
  const reCat = /\bcat\s+>[>|]?\s*("[^"]+"|'[^']+'|[^\s<>;&|]+)\s*$/;
  const corpos = [];
  const reTee = /\btee\s+(?:-a\s+)?("[^"]+"|'[^']+'|[^\s<>;&|]+)\s*$/;
  for (let i = comando.indexOf("<<"); i !== -1; i = comando.indexOf("<<", i + 2)) {
    const heredoc = corpoDeHeredoc(comando, i);
    if (!heredoc) continue;
    const antes = comando.slice(comando.lastIndexOf("\n", i) + 1, i);
    const m = reCat.exec(antes) || reTee.exec(antes);
    if (!m) continue;
    const alvo = normalizarMsys(m[1].replace(/^["']|["']$/g, ""));
    if (/[$\x60]/.test(alvo)) continue;
    const alvoResolvido = path.isAbsolute(alvo)
      ? alvo
      : (cwdSegmento == null ? null : path.resolve(cwdSegmento, alvo));
    if (alvoResolvido && igual(alvoResolvido, caminho)) {
      if (!heredoc.delimitadorQuotado && /[$\x60]/.test(heredoc.corpo)) return { legivel: false };
      corpos.push(heredoc.corpo);
    }
  }
  return corpos.length ? { legivel: true, corpo: corpos.join("\n") } : null;
}

/**
 * Separa um comando em segmentos, respeitando aspas simples/duplas.
 * Delimitadores fora de aspas: `;`, `&&`, `||`, `|`, quebra de linha — e
 * também `(`, `)`, `{`, `}` (subshell, grupo, ou o `(` de uma substituição
 * `$(...)`), que aqui SEMPRE fecham o segmento corrente e abrem um novo: o
 * conteúdo de dentro vira segmento próprio, verificável como qualquer outro.
 *
 * É deliberadamente mais agressivo que a função homônima de
 * `lib/cwd-efetivo.cjs` (que só MARCA incerto, porque ali importa rastrear
 * o cwd através do subshell — dividir mudaria essa semântica). Aqui o
 * objetivo é só garantir que um `gh ...` escondido lá dentro apareça como
 * segmento verificável; não precisa entender a sintaxe do subshell/grupo.
 */
// Caractere em `i` escapado: numero impar de contrabarras logo antes (D5 de
// docs/rainforest/design/gate-crase.md).
function escapadaPorContrabarra(s, i) {
  let n = 0;
  for (let k = i - 1; k >= 0 && s[k] === "\\"; k -= 1) n += 1;
  return n % 2 === 1;
}

// `$'` so abre ANSI-C quando a sequencia de `$` colada na aspa e impar: `$$'a\'` e o PID
// seguido de aspa simples, onde a contrabarra e literal (revisao 4 de gate-segmentador).
function abreAnsiC(s, i) {
  let n = 0;
  let k = i - 1;
  for (; k >= 0 && s[k] === "$"; k -= 1) n += 1;
  if (n > 0 && escapadaPorContrabarra(s, k + 1)) n -= 1;
  return n % 2 !== 0;
}

// Orcamento de caracteres varridos pelo segmentosParaGate por evento, somados em
// todas as recursoes (D4d da rodada 14; antes era um teto de chamadas, D7 de
// docs/rainforest/design/gate-crase.md). A recursao em crase e em $(...) percorre
// o texto de dentro mais de uma vez; aninhamento fundo cresceria sem limite e
// estouraria o tempo do hook. Conta caracteres, nao relogio: a mesma entrada
// estoura sempre no mesmo ponto. Estourado, barra SEMPRE (falha fechada): duas
// revisoes de seguranca seguidas acharam um gh que a procura do estouro nao via
// (`gh issue -R o/r close`, `gh issue {close,}`, `/usr/bin/gh`), e o custo de barrar
// e so o comando que pede mais de 2 milhoes de caracteres varridos.
const ORCAMENTO_VARREDURA = 2000000;
let caracteresVarridos = 0;
function gastarVarredura(n) {
  caracteresVarridos += n;
  if (caracteresVarridos <= ORCAMENTO_VARREDURA) return;
  bloqueia(
    "BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n" +
    "Razão: o comando é grande ou aninhado demais (crase ou $(...)) para o gate ler com segurança.\n\n" +
    "Divida o comando, ou rode o 'gh' direto, sem aninhar.\n"
  );
}

// D3 (rodada 14, #694; emenda da revisao 1 da rodada 14): o bash divide a palavra
// no $IFS, e o gate lia `gh$IFS` como uma palavra so. `$IFS` e `${IFS}` viram um
// espaco no comando inteiro, sem rastrear aspas: rastrear aspa aqui nao conhece
// heredoc nem comentario, e uma aspa solta no corpo de um heredoc escondia o
// `gh${IFS}` da linha seguinte. Falha fechada: a troca so vale na copia que o gate
// analisa. `$IFSx` e outra variavel e nao troca.
function trocarIfsPorEspaco(s) {
  // Colado num `#`, o `$IFS` vira espaco + contrabarra: o bash le o `#` no meio
  // da palavra (o comentario e decidido antes da expansao), e o espaco sozinho
  // faria o gate ver um comentario que esconde o resto da linha (`a$IFS#; gh ...`,
  // revisao do commit 18ecb4bf). O espaco continua separando as palavras: `_`
  // colava `close$IFS#12` em `close_#12`, e o gh aceita `#12` (revisao do 4fb5da84).
  const trocado = s.replace(/(\$\{IFS\}|\$IFS(?![A-Za-z0-9_]))(?=(#?))/g, (m, ifs, cerquilha) => (cerquilha ? " \\" : " "));
  return trocado;
}
// D2 (gate-segmentador, Issue #689): dentro de aspas duplas a contrabarra so
// escapa `"`, `\`, `$` e crase; em aspas ANSI-C ($'...') escapa qualquer um.
const ESCAPAVEIS_EM_ASPAS_DUPLAS = new Set(['"', "\\", "$", "`"]);
function escapaDentroDaAspa(aspa, proximo) {
  return aspa === "$'" || (aspa === '"' && ESCAPAVEIS_EM_ASPAS_DUPLAS.has(proximo));
}
// D6 (gate-segmentador, Issue #689): "$(cat <<'DELIM'\n...\nDELIM\n)" tem fim
// exato (o bash fecha o heredoc na primeira linha igual ao delimitador) e o
// corpo de heredoc citado e literal. Essa forma e opaca para o laco de fora e
// fica fora do D3.
const HEREDOC_CANONICO = /\$\(cat <<'([A-Za-z_][A-Za-z0-9_]*)'\n[\s\S]*?\n\1\n\)/y;
// D3 (gate-segmentador, Issue #689): interior de "$(...)" cujo fim a contagem
// de parenteses nao acha com seguranca (aspa, crase, comentario, heredoc,
// contrabarra, case).
const INTERIOR_COMPLEXO = /['"`#<\\]|\bcase\b/;

function segmentosParaGate(cmd) {
  gastarVarredura(cmd.length);
  // D3 (rodada 14): a copia que o gate analisa ja tem `$IFS` como espaco.
  cmd = trocarIfsPorEspaco(cmd);
  // Tarefa 13 (#309, revisao 2): colapsa contrabarra+LF/CRLF de nivel
  // superior (nao citada em aspas simples) ANTES de fatiar em segmentos —
  // senao o `\n` cru vira fronteira de segmento incondicional (abaixo) e
  // parte `gh issue \<LF>close 12` em dois pedaços que isolados nao
  // bloqueiam. Ver docblock de `colapsaContinuacaoDeLinhaNoTopo`.
  // Linha com `#` que termina em contrabarra tem duas leituras possiveis. Se o
  // `#` abre comentario, a contrabarra nao continua nada (`echo hi #x\` + quebra
  // + `gh ...` roda o gh); se o `#` esta citado ou escapado (`echo "a #b"; g\` +
  // quebra + `h issue close 12`), o bash junta as linhas SEM espaco. O gate
  // acompanha as aspas desde o inicio do comando (comentario pulado ate a quebra)
  // e escolhe a leitura principal pelo que ve: `#` fora de aspas divide (a
  // contrabarra sai), `#` citado junta. A outra leitura vira segmento extra,
  // julgado pelo gate normal, porque o rastreio de aspas e simples (heredoc,
  // `$(...)` com aspas dentro) e pode errar: so barra quando uma das leituras e
  // escrita de verdade. Assim `gh issue comment 5 --body "ver #3" \` + quebra +
  // `--repo o/r` e `gh pr create --title "Fix #12" \` + quebra + `--body-file b.md`
  // passam como na base. A juncao segue enquanto a linha de baixo terminar em
  // contrabarra (inclusive linha vazia), e a linha de baixo vai em lookahead para
  // tambem ser examinada. O `#` conta depois de qualquer inicio de palavra
  // nao escapado (parentese, chave, redirecao, crase). Revisoes de seguranca da
  // zerar-issues-14 (commits 4fb5da84 a 9f85ee5b).
  const leiturasExtras = [];
  let varrido = 0;
  let aspaAberta = null;
  const varreAspas = (texto, ate, pararNoComentario) => {
    let k = varrido;
    let escapadoEm = -1;
    for (; k < ate; k++) {
      const ch = texto[k];
      if (aspaAberta === "'") { if (ch === "'") aspaAberta = null; continue; }
      if (aspaAberta === "$'" || aspaAberta === '"') {
        if (ch === "\\") { k++; continue; }
        if (ch === (aspaAberta === '"' ? '"' : "'")) aspaAberta = null;
        continue;
      }
      if (ch === "\\") { k++; escapadoEm = k; continue; }
      if (ch === "'") { aspaAberta = k > 0 && texto[k - 1] === "$" ? "$'" : "'"; continue; }
      if (ch === '"') { aspaAberta = '"'; continue; }
      if (ch === "#" && (k === 0 || (escapadoEm !== k - 1 && /[\s;&|(){}<>`]/.test(texto[k - 1])))) {
        if (pararNoComentario) { varrido = k; return k; }
        const nl = texto.indexOf("\n", k);
        k = (nl < 0 ? texto.length : nl) - 1;
      }
    }
    varrido = Math.max(k, ate);
    return -1;
  };
  cmd = cmd.replace(/^((?:[^\n]*[\s;&|(){}<>`])?#[^\n]*?)\\+(?=(\r?\n)([^\n]*))/gm, (m, linha, quebra, seguinte, offset, texto) => {
    let pos = offset + m.length + quebra.length;
    let continuacao = "";
    // Sem teto de linhas: o orcamento de varredura (D4d) cobra cada linha lida
    // e barra o comando gigante (revisao 3: o teto de 64 barrava comando legitimo).
    for (;;) {
      const fim = texto.indexOf("\n", pos);
      const prox = texto.slice(pos, fim < 0 ? undefined : fim).replace(/\r$/, "");
      gastarVarredura(prox.length + 1);
      if (fim >= 0 && /\\$/.test(prox)) {
        continuacao += prox.replace(/\\+$/, "");
        pos = fim + 1;
        continue;
      }
      continuacao += prox;
      break;
    }
    if (offset > varrido) gastarVarredura(offset - varrido);
    gastarVarredura(linha.length);
    varreAspas(texto, offset, false);
    if (aspaAberta === null && varreAspas(texto, offset + linha.length, true) >= 0) {
      // `#` fora de aspas: leitura principal dividida, a juntada vai de extra.
      varrido = offset + m.length;
      leiturasExtras.push(linha + continuacao);
      return linha;
    }
    // `#` citado (ou linha que comeca dentro de aspa): a contrabarra continua
    // a linha. Na outra leitura (o `#` era comentario) as linhas de baixo
    // continuam umas nas outras, entao vao de extra JUNTADAS como o bash junta
    // (`g\` + quebra + `h issue close 12`; revisao do commit 39c15107).
    leiturasExtras.push(continuacao);
    return m;
  });
  cmd = colapsaContinuacaoDeLinhaNoTopo(cmd);
  const segmentos = [];
  let atual = "";
  let aspa = null;

  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];

    // Crase (Issue #685, D1 de docs/rainforest/design/gate-crase.md): fora de
    // aspas simples, a crase executa o que esta dentro, como o `$(...)` do P4.
    // `echo `gh issue close 12`` fecha a Issue de verdade. O texto de dentro
    // vira segmento adicional (verificado recursivamente); o texto bruto da
    // crase entra inteiro em `atual`, pelo mesmo motivo do P4 (`gh pr create
    // --body`). O conteudo da crase e opaco para o rastreio de aspas de fora
    // (D4): sem isso, `echo `echo "`; gh issue close 12` deixava a aspa de
    // dentro aberta e escondia o `; gh issue close` como texto citado.
    // Crase sem par vai ate o fim do comando. Escapada so com numero IMPAR de
    // contrabarras antes (\\+crase e contrabarra literal + crase viva, D5). O
    // texto de dentro e desescapado como o bash faz (\+crase, \\, \$) antes
    // de recursar: crase aninhada com \+crase e crase viva (D5). A crase e
    // conferida tambem dentro de $(...) entre aspas, alem da recursao do P4
    // (D7): pular a regiao do $(...) dependia de achar o fim dele contando
    // parenteses sem entender aspas nem heredoc, e isso abria bypass.
    // D4c (rodada 14): no PowerShell a crase escapa o caractere seguinte: `" e
    // `t sao literais e nao abrem substituicao. Dentro de aspas simples nao escapa.
    if (FERRAMENTA === "PowerShell" && c === "`" && aspa !== "'" && i + 1 < cmd.length) {
      atual += c + cmd[i + 1];
      i += 1;
      continue;
    }
    if (c === "`" && aspa !== "'" && aspa !== "$'" && !escapadaPorContrabarra(cmd, i)) {
      let j = i + 1;
      let internoCrase = "";
      while (j < cmd.length && !(cmd[j] === "`" && !escapadaPorContrabarra(cmd, j))) {
        internoCrase += cmd[j];
        j += 1;
      }
      if (internoCrase.trim()) {
        for (const sub of segmentosParaGate(internoCrase.replace(/\\([\\`$])/g, "$1"))) {
          if (sub.trim()) segmentos.push(sub);
        }
      }
      atual += cmd.slice(i, Math.min(j + 1, cmd.length));
      i = j;
      continue;
    }

    // D2 (gate-segmentador, Issue #689): no Bash, contrabarra fora de aspas
    // escapa o caractere seguinte (`echo \"; gh issue close 12` executa o gh).
    // No PowerShell a contrabarra e literal.
    if (FERRAMENTA !== "PowerShell" && aspa === null && c === "\\" && i + 1 < cmd.length) {
      atual += c + cmd[i + 1];
      i += 1;
      continue;
    }

    // Comentario (revisao 1 da zerar-issues-14): no Bash, fora de aspas, `#` no
    // comeco de palavra vai ate o fim da linha, e aspa dentro dele nao abre nada.
    // Sem isto, `echo hi # don't` + quebra + `gh issue close 12` lia o resto como
    // citado. Comentario CERTO (`#` no comeco, depois de espaco nao escapado, `;`,
    // `&` ou `|`, fora de `${`) pode citar `gh` e passa (W2: `ls # gh pr merge 7`).
    // Comentario DUVIDOSO (`$(true)#`, `a\ #`, `${x:-a #b}`), em que o bash pode nao
    // ver comentario nenhum: `gh` como palavra no texto barra (falha fechada;
    // revisao de seguranca do commit b0bf62d2). O texto e achatado sem aspas,
    // contrabarra, crase, `$`, parenteses e chaves (`g$()h`). No PowerShell vale
    // o mesmo, e `<#` abre bloco ate `#>`.
    const abreBlocoPs = FERRAMENTA === "PowerShell" && c === "<" && cmd[i + 1] === "#";
    if (aspa === null && (abreBlocoPs || (c === "#" && (i === 0 || /[\s;&|()]/.test(cmd[i - 1]))))) {
      // Qualquer `${` antes do `#`, em qualquer linha, deixa o comentario duvidoso:
      // `${x:-` + quebra + `a #b}; gh ...` fecha a chave na linha de baixo e o gh
      // roda, e chave aninhada (`${x:-${y}` ...) engana contagem por ultima ocorrencia
      // (revisao de seguranca do commit 6207a501). Falha fechada.
      // O mesmo vale para `((` (aritmetica): `(( 1 # 2 )); gh ...` roda o gh, e o
      // bash nao le comentario dentro dele (revisao 2).
      // Qualquer `((` antes do `#` deixa o comentario duvidoso, mesmo ja fechado:
      // contar `((` contra `))` sem rastrear aspas e aninhamento foi enganado duas
      // vezes (`(( $((1)) # 2 ))`, `))` citado). Custo aceito, como o do `${`:
      // `$(( n + 1 )) # nota sobre gh` barra (revisoes de seguranca de 6fed0986 e 58bd9ab5).
      const antesDoHash = cmd.slice(0, i);
      // `$[` (aritmetica antiga) e `[[` tambem leem o `#` como texto (revisao do 34b57328).
      const dentroDeChaves = ["${", "((", "$[", "[["].some((abre) => antesDoHash.includes(abre));
      // Espaco escapado antes do `#`: contrabarra no Bash, crase no PowerShell
      // (revisao de seguranca do commit 18ecb4bf).
      const escapeDoShell = FERRAMENTA === "PowerShell" ? "`" : "\\";
      let escapes = 0;
      for (let k = i - 2; k >= 0 && cmd[k] === escapeDoShell; k -= 1) escapes += 1;
      const espacoEscapado = i > 0 && escapes % 2 === 1;
      const comentarioCerto = abreBlocoPs || ((i === 0 || /[\s;&|]/.test(cmd[i - 1])) && !espacoEscapado && !dentroDeChaves);
      let fimComentario;
      if (abreBlocoPs) {
        const fechaBloco = cmd.indexOf("#>", i + 2);
        fimComentario = fechaBloco === -1 ? cmd.length : fechaBloco + 2;
      } else {
        const fimLinha = cmd.indexOf("\n", i);
        fimComentario = fimLinha === -1 ? cmd.length : fimLinha;
      }
      const palavrasDoComentario = cmd.slice(i, fimComentario).replace(/["'`\\$(){}]/g, "").split(/[\s;&|<>#]+/);
      if (!comentarioCerto && palavrasDoComentario.some((p) => p !== "" && normalizarExecutavel(p) === "gh")) {
        bloqueia(
          "BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n" +
          "Razão: há um 'gh' depois de um '#' que o gate não sabe se é comentário.\n\n" +
          "Tire o 'gh' do comentário, ou rode o comando 'gh' sem '#' na mesma linha.\n"
        );
      }
      // O bloco `<# ... #>` do PowerShell sai do segmento como espaco: deixado
      // no texto, o token `#>` cortava o resto como comentario de linha
      // (`<# nota #> gh issue close 12`; revisao 2, preexistente).
      atual += abreBlocoPs ? " " : cmd.slice(i, fimComentario);
      i = fimComentario - 1;
      continue;
    }

    if (aspa) {
      if (FERRAMENTA !== "PowerShell" && c === "\\" && i + 1 < cmd.length && escapaDentroDaAspa(aspa, cmd[i + 1])) {
        atual += c + cmd[i + 1];
        i += 1;
        continue;
      }
      // P4 (rodada 8, lote 3, 2026-09-04): `$(...)` DENTRO de aspas DUPLAS
      // e executado pelo bash mesmo citado — `echo "$(gh issue close 42)"`
      // fecha a Issue de verdade. Ate aqui `segmentosParaGate` so descia em
      // `(`/`)` FORA de aspas; dentro de aspas simples/duplas eram so
      // caracteres do texto, entao o `gh issue close` la dentro nunca virava
      // segmento verificavel. Aspas SIMPLES ficam de fora de proposito — o
      // bash NAO expande `$(...)` dentro delas.
      //
      // O extra aqui e um PUSH ADICIONAL, sem tocar em `atual`/`aspa`/`i`:
      // o texto original continua intacto e vira o MESMO segmento de
      // sempre (importa para `gh pr create --body "$(...)"`, que precisa
      // continuar batendo no corpo INTEIRO para a checagem de legibilidade
      // ver o `$(` e bloquear por ilegivel — cortar o texto ali quebraria
      // essa checagem). O conteudo interno so GANHA verificacao a mais.
      if (aspa === '"' && c === "$" && cmd[i + 1] === "(") {
        // D6 (gate-segmentador): forma canonica do heredoc citado vai inteira
        // para `atual` e o interior e recursado; o corpo nao entra no laco.
        // A regex varre ate achar o delimitador: so roda com o prefixo, e cobra
        // o resto do comando ANTES (sem fechamento, ela iria ate o fim a cada `"$(`).
        const prefixoCanonico = cmd.startsWith("$(cat <<'", i);
        if (prefixoCanonico) gastarVarredura(cmd.length - i);
        HEREDOC_CANONICO.lastIndex = i;
        const canonico = prefixoCanonico ? HEREDOC_CANONICO.exec(cmd) : null;
        // A primeira linha igual ao delimitador tem de ser a que vem antes do
        // `)`: um DELIM anterior fecha o heredoc no bash, e o resto executa
        // (revisao 1 do gate-segmentador).
        const fimExato = canonico !== null && canonico[0].indexOf("\n" + canonico[1] + "\n") === canonico[0].length - canonico[1].length - 3;
        if (fimExato) {
          for (const sub of segmentosParaGate(canonico[0].slice(2, -1))) {
            if (sub.trim()) segmentos.push(sub);
          }
          atual += canonico[0];
          i += canonico[0].length - 1;
          continue;
        }
        let profundidade = 1;
        let j = i + 2;
        let interno = "";
        while (j < cmd.length && profundidade > 0) {
          // D4a (rodada 14, #692): a expansao ${...} inteira, com as chaves
          // balanceadas, sai da contagem; o ')' dentro dela nao fecha o $(.
          if (cmd[j] === "$" && cmd[j + 1] === "{") {
            let chaves = 0;
            let k = j + 1;
            for (; k < cmd.length; k += 1) {
              if (cmd[k] === "{") chaves += 1;
              else if (cmd[k] === "}") {
                chaves -= 1;
                if (chaves === 0) break;
              }
            }
            const fimExpansao = Math.min(k + 1, cmd.length);
            interno += cmd.slice(j, fimExpansao);
            j = fimExpansao;
            continue;
          }
          if (cmd[j] === "(") profundidade += 1;
          else if (cmd[j] === ")") {
            profundidade -= 1;
            if (profundidade === 0) break;
          }
          interno += cmd[j];
          j += 1;
        }
        gastarVarredura(j - i);
        // D3 (gate-segmentador): o fim do $(...) sai da contagem de parenteses,
        // que nao entende aspas; com interior complexo o laco de fora pode
        // reler o resto com o estado de aspas errado. Com gh de escrita do $(
        // em diante, barra (falha fechada). Gatilho booleano: nao conta gh.
        if (INTERIOR_COMPLEXO.test(interno) && temGhLiteralQueEscreve(cmd.slice(i))) {
          bloqueia(
            "BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n" +
            "Razão: o comando tem \"$(...)\" com aspa, crase, comentário, heredoc ou case dentro, e um 'gh' que escreve depois dele;\n" +
            "o gate não acha o fim da substituição com segurança.\n\n" +
            "Rode o 'gh' em comando separado. Texto de corpo vai por --body-file ou git commit -F <arquivo>.\n"
          );
        }
        // A recursao (e nao o push cru) desce em crase e heredoc la dentro (D6).
        if (interno.trim()) {
          for (const sub of segmentosParaGate(interno)) {
            if (sub.trim()) segmentos.push(sub);
          }
        }
      }
      if (c === aspa || (aspa === "$'" && c === "'")) aspa = null;
      atual += c;
      continue;
    }
    if (c === '"' || c === "'") {
      aspa = c === "'" && FERRAMENTA !== "PowerShell" && abreAnsiC(cmd, i) ? "$'" : c;
      atual += c;
      continue;
    }
    // #752: no Bash, o `|` de `>|` (noclobber) é redirecionamento e não separa. A regra é a da
    // lib (`pipeDeNoclobber`), para o texto deste segmento casar com o do mapa de cwd.
    if (FERRAMENTA !== "PowerShell" && pipeDeNoclobber(cmd, i)) {
      atual += c;
      continue;
    }
    if (c === "&" && cmd[i + 1] === "&") {
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      i++;
      continue;
    }
    if (c === "|" && cmd[i + 1] === "|") {
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      i++;
      continue;
    }
    if (OPERADORES_DE_DOIS.has(cmd[i] + (cmd[i + 1] || ""))) {
      // `|&` (#309, achado 1, revisao 2): fronteira de DOIS caracteres, como
      // `||`/`&&` acima — o `&` NAO pode sobrar para o segmento seguinte,
      // senao ele vira o primeiro token e tira `bash -c "..."` da posicao
      // de comando. Ver o comentario de `OPERADORES_DE_DOIS` em
      // `lib/tokens-comando.cjs`.
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      i++;
      continue;
    }
    if (c === ";" || c === "|" || c === "\n" || c === "(" || c === ")" || c === "{" || c === "}") {
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      continue;
    }
    if (
      c === "&" &&
      cmd[i + 1] !== "&" &&
      cmd[i + 1] !== ">" &&
      cmd[i - 1] !== ">" &&
      cmd[i - 1] !== "<" &&
      cmd[i - 1] !== "|" &&
      atual.trim() !== ""
    ) {
      // `&` simples (job em background) tambem separa (K1, rodada 6, lote
      // 3, 2026-09-03) — exceto colado em `&&` (braço acima), `&>`, ou
      // depois de `>`/`<`/`|` (`>&`, `<&`, `|&`): esses ficam no segmento.
      // Sem isto, `sudo & gh issue close 42` era UM segmento so, o `sudo`
      // (prefixo conhecido) fazia `pularPrefixos` parar em `&`, e como
      // `tokens[0]` era prefixo conhecido a rede de seguranca de wrapper
      // desconhecido (`ehPrefixoOuWrapperConhecido`) tambem pulava o
      // segmento — o `gh issue close` direto passava sem checagem nenhuma.
      //
      // R18 (auditor, 16a revisao, lote 3, 2026-09-04): so separa quando ha
      // algo ANTES do `&` no segmento corrente (`atual.trim() !== ""`) — um
      // job em background sempre tem um comando pra colocar em background;
      // `&` SOZINHO no inicio (nada acumulado, so whitespace) e o call
      // operator do PowerShell (`& fechar.ps1`), nao separador — sem esta
      // guarda o `&` era comido aqui antes de `desempacotarWrapperDeString`
      // rodar, e o caso PowerShell do achado nunca disparava.
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      continue;
    }
    if (c === "<" && cmd[i + 1] === "<" && cmd[i + 2] === "<") {
      // `<<<` é here-string: consome os três de uma vez, senão o segundo e o
      // terceiro `<` seriam lidos como um `<<` de heredoc (terceira revisão
      // do zerar-issues-3, 2026-09-13). O texto segue como qualquer palavra.
      // Quarta revisão (2026-09-13): here-string dirigido a um interpretador
      // (`bash <<<'gh issue close 12'`) É script, como o heredoc de `bash
      // <<EOF` — a string entra em `segmentosParaGate` recursivamente. Para
      // `cat` e afins continua dado.
      let k = i + 3;
      while (k < cmd.length && (cmd[k] === ' ' || cmd[k] === '\t')) k++;
      let conteudo = '';
      // A palavra inteira, como o bash a monta: trechos citados e nus colados
      // (`'echo x'"; gh issue close 12"`, `echo\ x";gh ..."`) sao UMA palavra
      // e so terminam em espaco, ; & | fora de aspas (revisao 3 do
      // gate-segmentador). Fora de aspas `\` escapa o seguinte (`gh\ issue\
      // close`, quinta revisao); entre aspas duplas escapa ", \, $ e crase.
      while (k < cmd.length && !/[\s;&|]/.test(cmd[k])) {
        // D4b (rodada 14, #692): `$'...'` e `$"..."` sao aspas do bash, nao um `$`
        // solto. O `$` sai e a palavra e lida ate a aspa que fecha; no `$'` a
        // contrabarra escapa o caractere seguinte, como no ANSI-C do bash.
        if (cmd[k] === "$" && (cmd[k + 1] === "'" || cmd[k + 1] === '"')) {
          const tipoAspa = cmd[k + 1];
          k += 2;
          while (k < cmd.length && cmd[k] !== tipoAspa) {
            if (cmd[k] === "\\" && k + 1 < cmd.length && (tipoAspa === "'" || ESCAPAVEIS_EM_ASPAS_DUPLAS.has(cmd[k + 1]))) {
              // Rodada 14, D4b: no `$'...'` o ANSI-C converte \n, \t e \r no caractere
              // real. Os outros escapes seguem como estavam (hex e octal sao D6).
              const controle = tipoAspa === "'" ? { n: "\n", t: "\t", r: "\r" }[cmd[k + 1]] : undefined;
              conteudo += controle !== undefined ? controle : cmd[k + 1];
              k += 2;
              continue;
            }
            conteudo += cmd[k]; k++;
          }
          if (k < cmd.length) k++; // fecha a aspa
          continue;
        }
        const aspaDaPalavra = cmd[k] === "'" || cmd[k] === '"' ? cmd[k] : null;
        if (aspaDaPalavra) {
          k++;
          while (k < cmd.length && cmd[k] !== aspaDaPalavra) {
            if (aspaDaPalavra === '"' && cmd[k] === '\\' && k + 1 < cmd.length && ESCAPAVEIS_EM_ASPAS_DUPLAS.has(cmd[k + 1])) { conteudo += cmd[k + 1]; k += 2; continue; }
            conteudo += cmd[k]; k++;
          }
          if (k < cmd.length) k++; // fecha a aspa
          continue;
        }
        if (cmd[k] === '\\' && k + 1 < cmd.length) { conteudo += cmd[k + 1]; k += 2; continue; }
        conteudo += cmd[k]; k++;
      }
      if (linhaDoHeredocTemInterpretador(cmd, i)) {
        for (const sub of segmentosParaGate(conteudo)) {
          if (sub.trim()) segmentos.push(sub);
        }
      } else {
        // Oitava revisão (2026-09-13): o here-string para sumidouro é dado,
        // mas o texto entra na varredura direta como o corpo de heredoc —
        // `cat <<<'gh issue close 12' > s.sh` + `bash s.sh` executa.
        TEXTOS_DE_HEREDOC.push(conteudo);
      }
      // D1 (gate-segmentador, Issue #689): o ramo consome so os tres `<`; a
      // palavra segue pelo laco, onde crase, aspas e $( tem ramo proprio.
      atual += "<<<";
      i += 2; // D1 (gate-segmentador): a palavra do here-string volta ao laco
      continue;
    }
    if (c === "<" && cmd[i + 1] === "<") {
      // D1 (zerar-issues-3): Detectar heredoc — o corpo é dado, não comando.
      // Chamar exatamente com esta linha literal (catraca de mutação do plano):
      const heredoc = corpoDeHeredoc(cmd, i);
      if (heredoc !== null) {
        // Manter o texto até o `<<` no segmento atual (sem o corpo nem o delimitador)
        atual += cmd.slice(i, i + 2); // Adiciona o `<<`
        // Encontrar o final do delimitador (incluindo aspas, se houver)
        let j = i + 2;
        if (cmd[j] === '-') j++;
        while (j < cmd.length && (cmd[j] === ' ' || cmd[j] === '\t')) j++;
        if (cmd[j] === '"' || cmd[j] === "'") {
          const tipoAspa = cmd[j];
          j++;
          while (j < cmd.length && cmd[j] !== tipoAspa) j++;
          if (j < cmd.length && cmd[j] === tipoAspa) j++;
        } else {
          while (j < cmd.length && cmd[j] !== ' ' && cmd[j] !== '\t' && cmd[j] !== '\n' && cmd[j] !== ';' && cmd[j] !== '&' && cmd[j] !== '|' && cmd[j] !== ')' && cmd[j] !== '<' && cmd[j] !== '>') {
            j++;
          }
        }
        atual += cmd.slice(i + 2, j);

        // Se o corpo vai para shell, processar o corpo recursivamente.
        // #789 (D8): quem decide é a classe do destino (#737, D1): `analisado` é
        // código; `inerte` e `naoshell` são dado e vão para a varredura direta.
        if (classificarDestinoDoHeredoc(cmd, i, heredoc, Math.min(heredoc.fim, cmd.length)).classe === "analisado") {
          for (const sub of segmentosParaGate(heredoc.corpo)) {
            if (sub.trim()) segmentos.push(sub);
          }
        }
        // O texto do corpo vai para a varredura de padrões diretos (ver TEXTOS_DE_HEREDOC).
        // Revisao 7 (D17): também o corpo analisado, como todo corpo ia na base. Assim ele nunca
        // fica mais fraco que a base (`sudo $'g'h pr merge 3` num `cat > t.sh` executado).
        TEXTOS_DE_HEREDOC.push(heredoc.corpo);

        // Revisão do fluxo zerar-issues-3 (2026-09-13): só o CORPO é dado. O
        // resto da linha do heredoc (`cat <<EOF; gh issue close 12`, `&& gh`,
        // `| gh pr create`) é comando de verdade e roda ANTES do corpo — a
        // primeira versão pulava de `<<EOF` direto para depois do delimitador
        // de fechamento e engolia esse trecho sem checar. Recorta-se o corpo
        // (da quebra de linha que o abre até o delimitador de fechamento,
        // inclusive) do texto, e a varredura segue do fim do token `<<EOF`;
        // `;`, `&&`, `|` e a quebra de linha seguinte são tratados como em
        // qualquer outra linha.
        const inicioCorpo = fimDaLinhaLogica(cmd, i);
        if (inicioCorpo !== -1 && inicioCorpo < heredoc.fim) {
          // Fechado quando o corpo NAO chega ate `fim` (a linha do delimitador
          // ficou de fora dele); sem fechamento, o corpo é tudo até o fim.
          const fechado = inicioCorpo + 1 + heredoc.corpo.length < heredoc.fim;
          const depois = fechado ? restoDepoisDoHeredoc(cmd, heredoc.fim) : '';
          cmd = cmd.slice(0, inicioCorpo) + depois;
        }
        i = j - 1;
        continue;
      }
    }
    atual += c;
  }

  if (atual.trim()) segmentos.push(atual);
  for (const juntada of leiturasExtras) {
    for (const sub of segmentosParaGate(juntada)) segmentos.push(sub);
  }
  return segmentos;
}

/**
 * Tenta rodar um comando git neste diretório. Retorna output ou null se falhar.
 */
function git(dir, args) {
  try {
    return execFileSync(caminhoExecutavel("git"), ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Palavras-chave FALSAS em português — verbos que a squad pode usar mas que o
 * GitHub NÃO reconhece. Quando encontradas antes de `#N`, indicam que a Issue
 * não vai fechar automaticamente no merge, e o gate bloqueia com instruções.
 *
 * Critério de inclusão (2026-09-04):
 * - `fecha`, `fecham`, `fechada`, `fechado`: formas diretas de "fechar" (GitHub
 *   reconhece só inglês: close/closes/closed)
 * - `encerra`, `encerrada`, `encerrado`: sinônimos comuns em português
 * - `conclui`, `concluída`, `concluído`: formas de "concluir" (frequente)
 * - `corrige`, `corrigida`, `corrigido`: formas de "corrigir" — este verbo merece
 *   atenção especial: o GitHub em inglês tem `fix/fixes/fixed`, MAS em português
 *   "corrige" pode ser referência DELIBERADA sem intenção de fechar (ex.: "Segue
 *   #73 e corrige a abordagem do #74" — referência deliberada, não fechamento).
 *   Incluímos aqui porque é frequente na squad; o gate bloqueia com a mensagem
 *   oferecendo a alternativa em inglês (`Fixes #N`) se a intenção for fechar, ou
 *   "Ver #N" se for referência deliberada.
 * - `resolvida`, `resolvido`: formas de "resolver" (GitHub tem `resolve/resolves/resolved`)
 *
 * Case-insensitive; acentos opcionais onde couberem (regex com `[eé]` etc).
 *
 * O artigo entre o verbo e o `#N` e opcional: "Fecha a #73" e portugues tao
 * comum quanto "Fecha #73", o GitHub tambem nao reconhece nenhum dos dois, e
 * sem o artigo na regex a primeira forma passava calada — a Issue ficava
 * aberta em silencio, que e exatamente o que este gate existe para evitar.
 * Achado na revisao do lote 4.
 */
const FALSA_CHAVE =
  /\b(?:fecha|fecham|fechada|fechado|encerra|encerrada|encerrado|conclui|conclu[íi]da|conclu[íi]do|corrige|corrigida|corrigido|resolvida|resolvido)\s+(?:[oa]s?\s+)?(?:(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#|https?:\/\/\S*\/issues\/)(\d+)/gi;

/**
 * Extrai a lista de Issues citadas num corpo de PR usando padrões de fechamento.
 * Padrão: close(s|d)|fix(es|ed)|resolve(s|d) seguido de `#<n>` OU da URL
 * completa da Issue (`https://github.com/org/repo/issues/<n>`).
 * Retorna array de `{ numero, repo }` sem repetir o par: `repo` é `owner/repo`
 * quando a citação traz o repo (`owner/repo#N` ou a URL), e `null` para `#N`.
 *
 * M2 (auditor, 5a revisao, 2026-09-03): o GitHub tambem fecha Issue quando o
 * corpo cita a URL completa, nao so `#N` — `Closes
 * https://github.com/org/repo/issues/42` fecha a Issue 42 do jeito que
 * `Closes #42` fecha. A forma por URL e conhecimento do GitHub (as nove
 * palavras-chave: close, closes, closed, fix, fixes, fixed, resolve,
 * resolves, resolved), nao verificado por rede nesta rodada.
 */
function extrairIssuesCitadas(corpo) {
  // Grupos: 1-2 = owner/repo de `owner/repo#N`; 3 = prefixo da URL antes de
  // `/issues/`; 4 = o número, em qualquer das formas.
  const regex =
    /\b(?:close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved)\s+(?:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#|#|(https?:\/\/\S*)\/issues\/)(\d+)/gi;
  const issues = new Map();
  let match;
  while ((match = regex.exec(corpo)) !== null) {
    const numero = parseInt(match[4], 10);
    let repo = null;
    if (match[1]) {
      repo = `${match[1]}/${match[2]}`;
    } else if (match[3]) {
      // Sem repo parseável na URL, fica null: vale o repo do comando.
      const porUrl = /^https?:\/\/[^/]+\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(match[3]);
      repo = porUrl ? `${porUrl[1]}/${porUrl[2]}` : null;
    }
    issues.set(`${repo || ""}#${numero}`, { numero, repo });
  }
  return Array.from(issues.values());
}

/**
 * Extrai Issues que foram citadas com PALAVRAS-CHAVE FALSAS (português não
 * reconhecido pelo GitHub). Retorna array de números únicos encontrados com
 * a palavra-chave falsa que os precedeu.
 */
function extrairIssuesComFalsaChave(corpo) {
  const issues = [];
  let match;
  while ((match = FALSA_CHAVE.exec(corpo)) !== null) {
    const numeroIssue = parseInt(match[1], 10);
    // Extrair a palavra-chave falsa do match completo
    const textoCompleto = match[0];
    const palavraChave = textoCompleto.split(/\s+/)[0];
    // Com `owner/repo#N` na citação, a sugestão de troca leva o repo junto.
    const repoCitado = /([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#/.exec(textoCompleto);
    const ref = repoCitado ? `${repoCitado[1]}#${numeroIssue}` : `#${numeroIssue}`;
    issues.push({ numero: numeroIssue, palavra: palavraChave.toLowerCase(), ref });
  }
  return issues;
}

/**
 * Consulta os comentários da Issue e diz se algum traz o marcador de evidência.
 * Devolve { ok: true, tem } quando a leitura deu certo, ou { ok: false, erro }
 * quando não deu: falha de leitura não é "falta de evidência" (D6, #594), e o
 * chamador bloqueia nos dois casos com mensagens distintas.
 * `repo` (o --repo/-R do próprio comando) vai como --repo; sem ele a consulta
 * roda no cwd do segmento, no molde da consulta da #496 em `verificarComandoGh`.
 */
function temMarcadorEvidencia(issueNum, repo, cwd) {
  const argsView = ["issue", "view", String(issueNum), "--json", "comments"];
  if (repo) argsView.push("--repo", repo);
  try {
    const resultado = executar("gh", argsView, cwd ? { cwd } : {});

    if (resultado.status === null || resultado.status === undefined || resultado.status !== 0) {
      // Sem stderr, o motivo pode estar em `error` (ex.: cwd que o spawn não alcança).
      const motivo = (resultado.stderr || "").trim() || (resultado.error && resultado.error.message) || "";
      return { ok: false, erro: motivo.trim() || "gh não devolveu saída de erro" };
    }

    const saida = (resultado.stdout || "").trim();
    // D6 (#594): exit 0 com stdout vazio ou não-JSON é leitura falha, não "sem marcador".
    let dados;
    try { dados = JSON.parse(saida); } catch { dados = null; }
    if (!dados || !Array.isArray(dados.comments)) {
      return { ok: false, erro: "gh devolveu saída que não é a lista de comentários em JSON" };
    }
    return { ok: true, tem: saida.includes(MARCADOR) };
  } catch (e) {
    return { ok: false, erro: String(e && e.message ? e.message : e) };
  }
}

/**
 * Repositório que o próprio comando `gh` aponta com `-R`/`--repo` (antes ou
 * depois do verbo), no mesmo formato que `semRepoGlobal` aceita. Último
 * valor vence, como o cobra do gh. Sem flag, devolve null.
 */
function repoDoGh(tokens) {
  let repo = null;
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t === "-R" || t === "--repo") { repo = tokens[i + 1] ?? null; i += 1; continue; }
    if (t.startsWith("--repo=")) { repo = t.slice("--repo=".length); continue; }
    if (/^-R./.test(t)) { repo = t.slice(2); }
  }
  return repo;
}

// Grafias que o pflag do gh aceita para o corpo do PR: `-b`/`--body` leem o
// corpo direto; `-F`/`--body-file` leem de arquivo. `-B` (--base) e `-f`
// (--fill) NÃO são corpo (design gate-pr-flag-curta, D1).
const FLAGS_CORPO_DIRETO = new Set(["--body", "-b"]);
const FLAGS_CORPO_ARQUIVO = new Set(["--body-file", "-F"]);
// Flags de valor do pr create/edit e issue create/comment (D5): o token
// seguinte é o valor delas, nunca uma flag.
const FLAGS_COM_VALOR = new Set([
  "--title", "-t", "--base", "-B", "--head", "-H", "--repo", "-R",
  "--assignee", "-a", "--label", "-l", "--milestone", "-m", "--project", "-p",
  "--reviewer", "-r", "--template", "-T", "--recover", "--attach", "--blocked-by", "--blocking", "--parent", "--type",
  "--add-assignee", "--add-label", "--add-project", "--add-reviewer",
  "--remove-assignee", "--remove-label", "--remove-project", "--remove-reviewer",
]);

/**
 * Extrai o corpo do comando `gh pr create` ou `gh pr edit` (o `--body` de
 * `gh pr merge` NÃO passa por aqui — é a mensagem do merge commit, lida à
 * parte via `gh pr view` em `verificarComandoGh`).
 * Lê `-b`/`--body` (corpo direto) e `-F`/`--body-file` (arquivo), com o valor
 * no token seguinte, depois de `=` ou colado à flag curta (`-Fx`), e pula o
 * valor das `FLAGS_COM_VALOR` (design gate-pr-flag-curta, D1, D2 e D5). Junta
 * TODAS as ocorrências (D3): legíveis, devolve { tipo, conteudo: a junção,
 * legivel: true }; havendo uma ilegível, devolve a primeira delas com
 * `conteudoLegivel` (a junção das legíveis, para a checagem de palavra falsa
 * do `issue create`/`issue comment`); sem nenhuma, { tipo: "nenhum" }.
 *
 * P3 (rodada 8, lote 3, 2026-09-04): a versao anterior usava o regex
 * `/--body\s+["']([^"']+)["']/i` sobre o texto CRU do comando — ele para no
 * PRIMEIRO apostrofo, porque `[^"']+` exclui aspas simples do meio do corpo.
 * `gh pr create --body "don't forget: closes #42"` capturava só `don`,
 * perdia o `closes #42` de vista, e o gate liberava um PR que de verdade
 * fecha a Issue #42 sem evidência — o caso mais grave, porque apostrofo em
 * prosa é rotina, não um ataque. Agora usa `tokensComAspas`: o token inteiro
 * (apostrofo incluso, se veio de dentro de aspas DUPLAS) sai intacto, sem
 * regex tentando adivinhar onde o valor termina.
 *
 * `cwdSegmento` (rodada 15, lote 3, 2026-09-04): o diretório onde ESTE
 * segmento roda de verdade, já resolvido por `cwdPorSegmento` em `main()` —
 * `null` quando não dá pra saber com segurança (segmento não achado no mapa,
 * ou marcado `incerto` por um `cd`/`pushd` que não resolve). Um caminho de
 * `--body-file` RELATIVO tem que ser lido contra ESTE cwd, não contra o do
 * processo do hook: `cd <worktree> && gh pr create --body-file corpo.txt`
 * roda o `gh` (e o shell real leria `corpo.txt`) de dentro do worktree,
 * nunca de onde o hook foi disparado. Caminho absoluto ignora `cwdSegmento`
 * por completo — não há ambiguidade a resolver.
 */
function extrairCorpoDoPR(segmento, cwdSegmento) {
  const toks = tokensComAspas(segmento);
  // D3: todas as ocorrências de corpo no segmento, não só a primeira.
  const achados = [];
  for (let i = 0; i < toks.length; i += 1) {
    const tok = toks[i].v;
    const pontoIgual = tok.indexOf("=");
    const longa = tok.startsWith("--");
    const curta = !longa && /^-[A-Za-z]/.test(tok);
    const chave = longa
      ? (pontoIgual === -1 ? tok : tok.slice(0, pontoIgual)).toLowerCase()
      : tok.slice(0, 2);
    // valor na mesma palavra: --x=v, -Fv ou -F=v (pflag)
    const colado = longa
      ? (pontoIgual === -1 ? null : tok.slice(pontoIgual + 1))
      : (curta && tok.length > 2 ? tok.slice(2).replace(/^=/, "") : null);

    if ((longa || curta) && FLAGS_COM_VALOR.has(chave)) {
      if (colado === null) i += 1;
      continue;
    }

    if ((longa || curta) && FLAGS_CORPO_DIRETO.has(chave)) {
      let corpo;
      if (colado !== null) {
        corpo = colado;
      } else if (i + 1 < toks.length) {
        corpo = toks[i + 1].v;
        i += 1;
      } else {
        continue;
      }
      // Validar se o corpo é legível: não contém $(...) nem crases.
      if (corpo.includes("$(") || corpo.includes("`")) {
        achados.push({ tipo: "direto", conteudo: corpo, legivel: false });
      } else {
        achados.push({ tipo: "direto", conteudo: corpo, legivel: true });
      }
      continue;
    }

    if ((longa || curta) && FLAGS_CORPO_ARQUIVO.has(chave)) {
      let arquivo;
      if (colado !== null) {
        arquivo = colado;
      } else if (i + 1 < toks.length) {
        arquivo = toks[i + 1].v;
        i += 1;
      } else {
        continue;
      }
      arquivo = normalizarMsys(arquivo);
      if (/[$\x60]/.test(arquivo)) {
        achados.push({ tipo: "arquivo", conteudo: null, legivel: false, variavel: true });
        continue;
      }
      if (!path.isAbsolute(arquivo) && cwdSegmento == null) {
        // Caminho relativo e não dá pra saber onde este segmento roda de
        // verdade (não achado no mapa de `cwdPorSegmento`, ou `incerto`):
        // ler contra o cwd do PROCESSO do hook seria adivinhar um lugar que
        // pode não ser onde o `gh` roda — bloqueia por segurança, igual a
        // um arquivo ilegível.
        achados.push({ tipo: "arquivo", conteudo: null, legivel: false, cwdIncerto: true });
        continue;
      }
      const caminhoResolvido = path.isAbsolute(arquivo)
        ? arquivo
        : path.resolve(cwdSegmento, arquivo);
      // #407: o heredoc do MESMO comando reescreve o arquivo antes de o `gh`
      // rodar — o corpo dele e o que o `gh` le, exista o arquivo ou nao. Ler o
      // disco primeiro decidia pelo conteudo VELHO (revisao da zerar-issues-16).
      const corpoCriado = corpoDeHeredocQueCria(COMANDO_INTEIRO, caminhoResolvido, cwdSegmento);
      if (corpoCriado !== null) {
        achados.push({ tipo: "arquivo", conteudo: corpoCriado.legivel ? corpoCriado.corpo : null, legivel: corpoCriado.legivel, heredoc: true });
        continue;
      }
      try {
        const conteudo = fs.readFileSync(caminhoResolvido, "utf8");
        achados.push({ tipo: "arquivo", conteudo, legivel: true });
      } catch (e) {
        achados.push({ tipo: "arquivo", conteudo: null, legivel: false, caminho: arquivo, resolvido: caminhoResolvido, codigo: e && e.code });
      }
      continue;
    }
  }

  if (achados.length === 0) return { tipo: "nenhum", conteudo: null, legivel: false };
  // Qualquer ocorrência ilegível decide pela recusa dela; legíveis, o
  // conteúdo checado é a junção de todas.
  const ilegivel = achados.find((a) => !a.legivel);
  if (ilegivel) return { ...ilegivel, conteudoLegivel: achados.filter((a) => a.legivel).map((a) => a.conteudo).join("\n") };
  return { ...achados[0], conteudo: achados.map((a) => a.conteudo).join("\n") };
}

function bloqueia(motivo) {
  process.stderr.write(motivo);
  process.exit(2);
}

function bloqueiaCorpo(razao) {
  const receita = RECEITA_CORPO_PR;
  bloqueia(`BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\nRazão: ${razao}\n\n${receita}`);
}

// Por que o --body-file não foi lido (D2): caminho do Git Bash que o node não
// enxerga, arquivo que não existe, ou o código do erro.
function motivoDaLeitura(caminho, resolvido, codigo) {
  if (caminho === "-") return `--body-file - lê o corpo do stdin, que o gate não vê.`;
  if (!caminho) return `--body-file veio vazio.`;
  if (process.platform === "win32" && /^\/(?![A-Za-z](\/|$)|\/)/.test(caminho)) return `${caminho} é caminho do Git Bash: o gate roda em node no Windows e não enxerga o /tmp do Git Bash; use caminho absoluto do Windows.`;
  const r = String(resolvido || "").replace(/\\/g, "/");
  const onde = r && r !== caminho.replace(/\\/g, "/") ? `${caminho} (resolvido para ${r})` : caminho;
  if (codigo === "ENOENT") return `O arquivo não existe em ${onde}.`;
  return `Erro ${codigo || "desconhecido"} ao ler ${onde}.`;
}

// `WRAPPERS_DE_COMANDO`, `desempacotarWrapper` (agora
// `desempacotarWrapperDeString`) e as funcoes auxiliares dele
// (`extrairPrimeiroToken`, `casaPrefixoDeFlag`, `desempacota`,
// `contemConstrucaoIlegivel`) moraram AQUI ate a rodada 11 (lote 3,
// 2026-09-04) — moveram para `lib/tokens-comando.cjs` (importado no topo)
// para `gate-staging-total.cjs` e `gate-worktree.cjs` compartilharem a MESMA
// implementacao: nenhum dos dois desempacotava `eval`/`bash -c`/
// `Invoke-Expression`/`iex`/`pwsh -Command`/`cmd /c`, so este gate tinha
// aprendido (R2, rodada 9). Ver o docblock de `desempacotarWrapperDeString`
// la para o comportamento completo (incluindo `-EncodedCommand`).

/**
 * #496, Q1 da revisao de seguranca (2026-10-11): `gh pr merge` so passa numa
 * forma que o gate entende por INTEIRO — lista de formas permitidas, nao de
 * formas proibidas. Tres rodadas de revisao acharam diferencial de parser
 * entre o gate e o pflag do gh (`--body -R`, `-FA 5`, `-sR`, `GH_REPO=`), e
 * cada conserto por denylist deixava a proxima (`export GH_RE""PO=x`,
 * `env -S`). A invariante: o PR que o `gh pr view` do gate le e o mesmo que
 * o `gh pr merge` mergeia. Ela so vale se o comando inteiro for o merge,
 * sozinho, sem nada antes do `gh` (atribuicao de ambiente, wrapper, flag
 * global) e sem caractere de shell que crie outro comando.
 */
const REF_URL_PR_GITHUB = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/\d+$/;
const REPO_GH_CONSERVADOR = /^(?:[A-Za-z0-9.-]+\/)?[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

/**
 * `dono/repo` da URL de um PR (`https://github.com/dono/repo/pull/n`, com ou
 * sem barra final). `null` para número, vazio ou outra forma. #594: a URL diz
 * o repo, e o `--repo` é proibido junto dela — sem isto a consulta da Issue
 * corria no repo do cwd.
 */
function repoDaUrlDoPr(ref) {
  if (typeof ref !== "string") return null;
  const m = ref.match(/^https?:\/\/github\.com\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/pull\/\d+\/?$/);
  return m ? m[1] : null;
}

// Conferido contra o manual (cli.github.com/manual/gh_pr_merge, 2026-10-10).
const BOOLEANAS_PR_MERGE = new Set([
  "--squash", "-s", "--merge", "-m", "--rebase", "-r",
  "--delete-branch", "-d", "--admin", "--auto", "--disable-auto",
]);
// O valor vai num token SEPARADO; o pflag o consome mesmo comecando com `-`.
const COM_VALOR_PR_MERGE = new Set([
  "--body", "-b", "--body-file", "-F", "--subject", "-t",
  "--author-email", "-A", "--match-head-commit",
]);
const AJUDA_PR_MERGE = new Set(["--help", "-h"]);
// Ajuda nao escreve. So `--help`/`-h` como UNICO argumento depois do verbo:
// em outra posicao pode ser valor de uma flag que o gate nao conhece (D3 de
// docs/rainforest/design/fechar-issue-pronto-e-ajuda.md). Token com `$` ou
// crase nao e ajuda: `gh help pr \`gh issue close 12\`` executa o close (D5).
const AJUDA_GH = new Set(["--help", "-h"]);
function ehAjudaDoGh(subcomandos) { return !subcomandos.some((t) => /[$`]/.test(t)) && (subcomandos[0] === "help" || (subcomandos.length === 3 && AJUDA_GH.has(subcomandos[2]))); }
const FORMA_PERMITIDA_PR_MERGE =
  "gh pr merge <número ou URL do PR> [--squash|--merge|--rebase] [--delete-branch] [--repo dono/repo]";

/**
 * O texto e um comando so, sem nada que o shell (bash ou PowerShell) leia
 * como separador, expansao, redirecionamento ou escape? Fora de aspas:
 * nenhum metacaractere; contrabarra so no primeiro token (caminho Windows do
 * gh), nunca antes de aspa ou espaco. Dentro de aspas duplas: sem `$`, crase
 * nem contrabarra (expansao e escape de aspa). Aspa tipografica e aspa para o
 * PowerShell e nao para o gate: barra.
 *
 * Segunda revisao de seguranca (2026-10-11), formas em que o PowerShell parte
 * argumentos de um jeito e o gate de outro: virgula (`x,-R,y` vira tres
 * argumentos), splatting (`@x` some), aspa colada em outra coisa (`'x'"y"` e
 * `'x'y` viram dois argumentos; no bash, um) e espaco Unicode fora de aspas
 * (NEL separa para o PowerShell e nao e `\s` no JS). Fora de aspas, so ASCII
 * visivel, espaco e tab; aspa so abre no inicio de token e so fecha no fim.
 */
function comandoUnicoSemShell(texto) {
  const t = texto.trim();
  if (/[‘-‟]/.test(t)) return false;
  let aspa = null;
  let primeiroToken = true;
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (c === "\n" || c === "\r") return false;
    if (aspa) {
      if (c === aspa) {
        aspa = null;
        if (i + 1 < t.length && t[i + 1] !== " " && t[i + 1] !== "\t") return false;
      } else if (aspa === '"' && (c === "$" || c === "`" || c === "\\")) return false;
      continue;
    }
    if (c === '"' || c === "'") {
      if (i > 0 && t[i - 1] !== " " && t[i - 1] !== "\t") return false;
      aspa = c;
      continue;
    }
    if (c === " " || c === "\t") { primeiroToken = false; continue; }
    if (c < "!" || c > "~") return false;
    // Contrabarra: no PowerShell e literal (`--body-file C:\x\m.md`); no bash
    // escapa o caractere seguinte, entao so no primeiro token (caminho do gh).
    // Antes de aspa ou espaco, nunca: junta ou parte argumento (revisao 4).
    if (c === "\\") {
      if (/["'\s]/.test(t[i + 1] || " ")) return false;
      if (!primeiroToken && FERRAMENTA !== "PowerShell") return false;
      continue;
    }
    // `@` so e splatting no comeco do token; no meio (o --author-email)
    // passa (revisao 4).
    if (c === "@" && (i === 0 || t[i - 1] === " " || t[i - 1] === "\t")) return false;
    // `~` so expande no comeco da palavra (e, no bash, depois de `=`/`:`);
    // no meio e literal, como no nome curto `RUNNER~1` do Windows.
    if (c === "~" && (i === 0 || /[ \t=:]/.test(t[i - 1]))) return false;
    if (";&|<>(){}$`#*?[]!%^,".includes(c)) return false;
  }
  return aspa === null;
}

/**
 * Indice do `gh` cujo subcomando e um dos que o gate confere, ou -1. Pula o
 * `-R`/`--repo` entre substantivo e verbo (`xyz gh issue -R x close 12`):
 * a rede de wrapper desconhecido e o varredor de heredoc exigiam o verbo
 * colado e deixavam essa forma passar (revisao de seguranca 3, #496).
 */
const VERBOS_DO_GATE = [
  ["issue", "close"], ["issue", "create"], ["issue", "comment"],
  ["pr", "create"], ["pr", "edit"], ["pr", "merge"],
];

function indiceGhComVerbo(valores) {
  for (let i = 0; i < valores.length; i += 1) {
    // `g\h` e `gh` para o bash: a contrabarra sai antes (revisao 4).
    if (normalizarExecutavel(semContrabarra(valores[i])) !== "gh") continue;
    const subs = semRepoGlobal(valores.slice(i + 1)).map((t) => t.toLowerCase());
    if (VERBOS_DO_GATE.some(([a, b]) => subs[0] === a && subs[1] === b)) return i;
  }
  return -1;
}

/**
 * Metodo que o `gh api` usa de verdade: o ULTIMO `-X`/`--method` vence
 * (`-X GET -X PATCH` e PATCH), e sem metodo explicito o gh manda POST quando
 * ha campo (-f/-F) e GET quando nao ha. Le os tokens, nao o texto: `get` no
 * corpo de um campo nao conta (revisao do commit a5386cbc).
 */
// Flags do `gh api` (manual, gh 2.96): as que levam valor consomem o token
// seguinte — `-H -XGET` e um cabecalho, nao um metodo. Flag fora da tabela
// devolve "?", e quem chama trata como escrita (revisao do commit a5386cbc).
const GH_API_COM_VALOR = new Set([
  "-H", "--header", "-q", "--jq", "-t", "--template", "-p", "--preview",
  "--cache", "--hostname", "--input",
]);
const GH_API_BOOLEANAS = new Set(["-i", "--include", "--paginate", "--silent", "--slurp", "--verbose"]);

function metodoDoGhApi(subcomandos) {
  let metodo = null;
  let temCampo = false;
  for (let i = 1; i < subcomandos.length; i += 1) {
    const t = subcomandos[i];
    if (!t.startsWith("-") || t === "-") continue;
    if (t === "-X" || t === "--method") { metodo = subcomandos[i + 1] ?? ""; i += 1; continue; }
    if (t.startsWith("--method=")) { metodo = t.slice("--method=".length); continue; }
    if (/^-X./.test(t)) { metodo = t.slice(2); continue; }
    if (/^(?:-[fF]|--field|--raw-field)$/.test(t)) { temCampo = true; i += 1; continue; }
    if (/^(?:-[fF].|--field=|--raw-field=)/.test(t)) { temCampo = true; continue; }
    if (GH_API_COM_VALOR.has(t)) { i += 1; continue; }
    const eq = t.indexOf("=");
    if (eq !== -1 && GH_API_COM_VALOR.has(t.slice(0, eq))) continue;
    if (/^-[Hqtp]./.test(t)) continue;
    if (GH_API_BOOLEANAS.has(t)) continue;
    return "?";
  }
  if (metodo === null) return temCampo ? "POST" : "GET";
  return metodo.toUpperCase();
}

/**
 * Tira o `-R`/`--repo` global de antes do verbo: `gh issue -R x close 12` e
 * `gh issue close 12` em outro repo, e `temSubcomando` exige o verbo colado
 * no substantivo (revisao 2). So mexe ate achar as duas primeiras palavras.
 */
function semRepoGlobal(subcomandos) {
  const palavras = [];
  let i = 0;
  while (i < subcomandos.length && palavras.length < 2) {
    const t = subcomandos[i];
    if (t === "-R" || t === "--repo") { i += 2; continue; }
    if (t.startsWith("--repo=") || /^-R./.test(t)) { i += 1; continue; }
    // `p\r`, `a\pi`: o bash tira a contrabarra e roda `pr`/`api` (revisao 3).
    palavras.push(t.replace(/\\/g, ""));
    i += 1;
  }
  return palavras.concat(subcomandos.slice(i));
}

function barraFormaPrMerge(razao) {
  bloqueia(
    `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
    `Razão: ${razao}\n\n` +
    `O gate só confere 'gh pr merge' numa forma que entende por inteiro, sozinho no comando:\n` +
    `  ${FORMA_PERMITIDA_PR_MERGE}\n` +
    `A URL completa do PR (https://github.com/dono/repo/pull/N) é a forma mais segura.\n`
  );
}

/**
 * gates-sem-ruido D5 (2026-11-17, tarefa 3): o `gh pr merge` e julgado pelo
 * proprio segmento quando o que vem antes e inerte (`cd D` ou `gh pr view`,
 * `checks`, `status`). Hoje a lista de formas olha o comando inteiro, e um
 * `cd D && gh pr merge 5` que nao tem nada de perigoso era barrado por
 * "nao esta sozinho" (31 bloqueios na semana medida). Devolve o texto do
 * segmento do merge (sem o ` 2>&1` final) ou `null`, e `null` cai no
 * comportamento de antes. Na duvida, `null`: a funcao so afrouxa o que cabe nas
 * formas abaixo, e tudo o mais fica como estava. Passos na ordem; qualquer
 * falha devolve `null`.
 */
const SEG_MERGE_PROIBIDO_NO_INICIO = new Set(["export", "set", "alias", "unalias", "function", "source", ".", "eval", "exec"]);
// Aperto (gates-sem-ruido D5, tarefa 6): `cd` so com caminho literal seguro, sem
// `~` inicial (o bash so expande o `~` no comeco da palavra; no meio, como no
// nome 8.3 `RUNNER~1` do CI, e literal), sem glob, sem `-` inicial (`cd -`
// troca de diretorio sem dizer qual).
const SEG_MERGE_ANTES_OK = [/^cd (?![-~])[A-Za-z0-9._\/:~-]+$/, /^gh pr (view|checks|status)( [^\s>]+)*$/];
const SEG_MERGE_E_TAIL_HEAD = /^(tail|head) -\d+$/;
function segmentoDoMerge(comando) {
  // 1. PowerShell tem outra regra de aspa e de escape: fica de fora.
  if (FERRAMENTA === "PowerShell") return null;
  if (typeof comando !== "string") return null;
  // 2. Caractere de expansao, agrupamento, redirecao ou comentario: fora.
  // ` 2>&1` e o unico `>` aceito; qualquer outro `>` barra.
  if (/[$`(){}<\\#\r]/.test(comando)) return null;
  if (comando.split(" 2>&1").join("").includes(">")) return null;
  // 3. Divide fora de aspas simples e duplas. `&&`, `||`, `|`, `;` e quebra de
  // linha separam; `&` sozinho (fora de ` 2>&1`) barra; aspa aberta barra.
  const partes = [];
  let aspa = null;
  let atual = "";
  for (let i = 0; i < comando.length; i += 1) {
    const c = comando[i];
    if (aspa) {
      if (c === aspa) aspa = null;
      atual += c;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; atual += c; continue; }
    if (comando.startsWith(" 2>&1", i)) { atual += " 2>&1"; i += 4; continue; }
    if (c === "&" && comando[i + 1] === "&") { partes.push({ texto: atual, sep: "&&" }); atual = ""; i += 1; continue; }
    if (c === "|" && comando[i + 1] === "|") { partes.push({ texto: atual, sep: "||" }); atual = ""; i += 1; continue; }
    if (c === "|") { partes.push({ texto: atual, sep: "|" }); atual = ""; continue; }
    if (c === ";" || c === "\n") { partes.push({ texto: atual, sep: ";" }); atual = ""; continue; }
    if (c === "&") return null;
    atual += c;
  }
  if (aspa) return null;
  partes.push({ texto: atual, sep: null });
  if (partes.some((p) => p.texto.trim() === "")) return null;
  // 4. Conferencia cruzada: cada parte tem de existir, aparada, na lista do
  // segmentador do gate. Assim o corte daqui nunca e um que o gate nao ve.
  const listaDoGate = segmentosParaGate(comando).map((s) => s.trim());
  if (partes.some((p) => !listaDoGate.includes(p.texto.trim()))) return null;
  // 5. Exatamente uma parte comeca por `gh pr merge`, e nenhuma outra parte
  // menciona `merge` (aperto: sem ele, `gh pr merge 5; gh.exe pr merge 6` daria
  // ao segundo merge o texto do primeiro, com a descricao do PR 5). O resto do
  // segmento do merge tem de passar na forma unica.
  const ehMerge = (t) => {
    const k = t.trim().split(/\s+/);
    return k[0] === "gh" && k[1] === "pr" && k[2] === "merge";
  };
  const indicesMerge = [];
  partes.forEach((p, k) => { if (ehMerge(p.texto)) indicesMerge.push(k); });
  if (indicesMerge.length !== 1) return null;
  const m = indicesMerge[0];
  // Leitura `gh pr view|checks|status` nao conta: `--json mergedAt` cita a palavra
  // sem ser merge (achado 6 do revisar).
  if (partes.filter((p) => p.texto.includes("merge") && !SEG_MERGE_ANTES_OK[1].test(p.texto.trim())).length !== 1) return null;
  const textoMerge = partes[m].texto.trim().replace(/ 2>&1$/, "");
  if (!comandoUnicoSemShell(textoMerge)) return null;
  // Aperto (gates-sem-ruido D5, tarefa 6): parte que nao e o merge nem leitura
  // permitida nao pode ter `gh` como primeiro token, depois de
  // tokenizada e sem contrabarra. Pega `gh pr me''rge 6` e `"gh" pr merge 6`,
  // que a checagem de substring `merge` deixava passar.
  for (let k = 0; k < partes.length; k += 1) {
    if (k === m) continue;
    const t = partes[k].texto.trim();
    // Leitura de PR passa antes e depois do merge: conferir o estado depois de
    // mergear e o padrao (achado 6 do revisar).
    if (SEG_MERGE_ANTES_OK[1].test(t)) continue;
    let toks;
    try { toks = tokensComAspas(t).map((x) => x.v); } catch { return null; }
    if (toks.length === 0 || normalizarExecutavel(semContrabarra(toks[0])) === "gh") return null;
  }
  // 6. Pipe depois do merge: so `| tail -N` ou `| head -N`, uma vez, e nada mais
  // com `|` (nem `||`) depois dele.
  const comPipe = [];
  for (let k = m; k < partes.length; k += 1) {
    if (partes[k].sep === "|" || partes[k].sep === "||") comPipe.push(k);
  }
  if (comPipe.length > 0) {
    if (comPipe.length !== 1 || comPipe[0] !== m || partes[m].sep !== "|") return null;
    const seguinte = partes[m + 1];
    if (!seguinte || !SEG_MERGE_E_TAIL_HEAD.test(seguinte.texto.trim())) return null;
  }
  // 7. Antes do merge, so `cd D` (um token literal) ou `gh pr view|checks|status`,
  // separados por `;` ou `&&` (nao `|`, nao `||`: aperto alem do plano, na duvida).
  for (let k = 0; k < m; k += 1) {
    const t = partes[k].texto.trim();
    if (!SEG_MERGE_ANTES_OK.some((re) => re.test(t))) return null;
    if (partes[k].sep !== ";" && partes[k].sep !== "&&") return null;
  }
  // 8. Nenhuma parte comeca por palavra que mexe no ambiente ou executa outra coisa,
  // nem por atribuicao (`GH_REPO=x`).
  for (const p of partes) {
    const primeiro = p.texto.trim().split(/\s+/)[0];
    if (SEG_MERGE_PROIBIDO_NO_INICIO.has(primeiro) || primeiro.includes("=")) return null;
  }
  // 9. Devolve o segmento do merge.
  return textoMerge;
}

/**
 * gates-sem-ruido D5 aperto (tarefa 6): o texto isolado so vale para o merge que
 * o gate esta julgando quando e IGUAL ao segmento desse merge. Sem a conferencia,
 * um `segmentoDoMerge` que devolve o merge de outro segmento daria a este a
 * descricao do outro PR. Aparado, sem ` 2>&1` final, nos dois lados.
 */
function segmentoConfere(isolado, segmento) {
  if (typeof isolado !== "string" || typeof segmento !== "string") return false;
  const limpa = (s) => s.trim().replace(/ 2>&1$/, "").trim();
  return limpa(isolado) === limpa(segmento);
}

/**
 * Le `gh pr merge` contra a lista de formas permitidas. Devolve
 * `{ajuda: true}` (so mostra o manual, nao mergeia) ou `{ref, repo}`; fora da
 * lista, barra. `texto` e o comando INTEIRO, nao o segmento.
 */
function analisarPrMerge(texto) {
  if (!comandoUnicoSemShell(texto)) {
    barraFormaPrMerge(
      `o 'gh pr merge' não está sozinho no comando, ou tem caractere de shell ` +
      `(; & | $ crase redirecionamento, aspa tipográfica, quebra de linha).`
    );
  }
  // PowerShell 5.1 nao escapa aspa dupla nem contrabarra dentro de aspa
  // simples ao montar a linha do .exe, e descarta argumento vazio:
  // `--body 'x " -R o/r'` chega ao gh com um -R a mais, e `--body "" 497`
  // engole o PR (revisao 3). Ali o merge so passa sem aspas.
  if (FERRAMENTA === "PowerShell" && /["']/.test(texto)) {
    barraFormaPrMerge(`no PowerShell, o 'gh pr merge' só passa sem aspas (o PowerShell 5.1 remonta os argumentos com aspas de outro jeito). Use a ferramenta Bash para --body com espaço, ou --body-file.`);
  }
  const toks = tokensComAspas(texto.trim()).map((t) => t.v);
  if (toks.length < 3 || normalizarExecutavel(toks[0]) !== "gh" || toks[1] !== "pr" || toks[2] !== "merge") {
    barraFormaPrMerge(
      `há algo antes de 'gh pr merge' (variável de ambiente como GH_REPO, flag global, wrapper).`
    );
  }
  let ref = null;
  let repo = null;
  const mensagens = [];
  const arquivos = [];
  // Neste repositório não há check obrigatório: `--auto` mergeia na hora, sem
  // esperar o CI. Trava ligada por `gate-merge-auto` (config do projeto ou do
  // usuário). O cwd é o do evento, o mesmo que o toggle do gate usa.
  const autoBarrado = require("./lib/config.cjs").ligado("gate-merge-auto", { projeto: CWD_DO_EVENTO });
  for (let i = 3; i < toks.length; i += 1) {
    const tok = toks[i];
    if (AJUDA_PR_MERGE.has(tok)) return { ajuda: true };
    if (tok === "--auto" && autoBarrado) {
      bloqueia(
        "BLOQUEADO pelo gate de merge do rainforest-mind.\n\n" +
        "Razão: neste repositório não há check obrigatório, então 'gh pr merge --auto' mergeia na hora, sem esperar o CI.\n\n" +
        "Espere o CI com 'node scripts/publicar-branch.cjs esperar-ci --pr <n>' e depois rode 'gh pr merge <n> --squash'.\n" +
        "Para desligar esta trava: chave 'gate-merge-auto' como false no .rainforest/config.json, ou RAINFOREST_GATE_OFF=1.\n"
      );
    }
    if (BOOLEANAS_PR_MERGE.has(tok)) continue;
    if (COM_VALOR_PR_MERGE.has(tok)) {
      if (i + 1 >= toks.length) barraFormaPrMerge(`'${tok}' sem valor.`);
      // A mensagem do commit de merge tambem fecha Issue (`Closes #12` no
      // --body ou no --subject entra na branch padrao): o gate le (revisao 2).
      if (tok === "--body" || tok === "-b" || tok === "--subject" || tok === "-t") mensagens.push(toks[i + 1]);
      if (tok === "--body-file" || tok === "-F") arquivos.push(toks[i + 1]);
      i += 1;
      continue;
    }
    if (tok === "--repo" || tok === "-R") {
      if (repo !== null) barraFormaPrMerge(`--repo repetido.`);
      repo = toks[i + 1] ?? "";
      if (!REPO_GH_CONSERVADOR.test(repo)) barraFormaPrMerge(`--repo fora da forma dono/repo ('${repo}').`);
      i += 1;
      continue;
    }
    if (tok.startsWith("-")) {
      barraFormaPrMerge(`'${tok}' não está na lista (flag agrupada, --x=valor e -- também não estão).`);
    }
    if (ref !== null) barraFormaPrMerge(`mais de um PR no comando ('${ref}', '${tok}').`);
    if (!/^\d+$/.test(tok) && !REF_URL_PR_GITHUB.test(tok)) {
      barraFormaPrMerge(`o PR tem de ser número ou URL completa ('${tok}').`);
    }
    ref = tok;
  }
  if (ref !== null && repo !== null && REF_URL_PR_GITHUB.test(ref)) {
    barraFormaPrMerge(`URL do PR junto de --repo: a URL já diz o repositório, tire o --repo.`);
  }
  return { ref, repo, mensagens, arquivos };
}

/**
 * Verifica um corpo de PR (já extraído de `gh pr create`/`gh pr edit`, ou
 * lido da descrição real via `gh pr view` para `gh pr merge`) contra as
 * Issues citadas e o marcador de evidência. Compartilhado pelos dois
 * caminhos abaixo.
 */
function verificarIssuesCitadas(corpo, repo, cwdSegmento) {
  const issues = extrairIssuesCitadas(corpo || "");
  for (const citada of issues) {
    const issue = citada.numero;
    const repoDaIssue = citada.repo || repo;
    // Rótulo humano e --repo dos comandos sugeridos: só quando a citação trouxe
    // o repo (owner/repo#N ou URL). Sem ele, a mensagem segue como antes (#N).
    const rotulo = citada.repo ? `${citada.repo}#${issue}` : `#${issue}`;
    const flagRepo = citada.repo ? ` --repo ${citada.repo}` : "";
    const evidencia = temMarcadorEvidencia(issue, repoDaIssue, cwdSegmento);
    if (!evidencia.ok) {
      // Falha de leitura (D6, #594): fail-closed, mas a mensagem não manda
      // comentar a evidência — ela já pode estar lá.
      bloqueia(
        `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
        `Razão: não consegui ler a Issue ${rotulo}: ${evidencia.erro}; rode de dentro do repositório ou use --repo.\n`
      );
    }
    if (!evidencia.tem) {
      bloqueia(
        `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
        `Razão: Issue ${rotulo} não tem comentário com a evidência de pronto.\n\n` +
        `O gate procura, nos comentários da Issue, a linha ${MARCADOR} — comentário sem ela não conta.\n\n` +
        `Issue que o merge deste PR vai fechar (o caso comum): comente a evidência COM o marcador, sem fechar,\n` +
        `e rode o gh pr em comando separado — o gate lê o comando inteiro antes de qualquer parte rodar:\n` +
        `  'gh issue comment ${issue}${flagRepo} --body-file <arquivo>' — 1ª linha do arquivo: ${MARCADOR}; depois, comando e saída\n\n` +
        `Issue que já deve fechar agora, antes do PR:\n` +
        `  node scripts/fechar-issue.cjs ${issue} --comando "<seu-comando>" --saida "<texto colado>" ou --saida-arquivo <caminho dentro do repo>` +
        // fechar-issue.cjs não aceita --repo: consulta o repo do cwd.
        (citada.repo ? ` (rodado de dentro de um clone de ${citada.repo})` : "") + `\n`
      );
    }
  }
}

/**
 * Verifica se um corpo contém palavras-chave FALSAS (português não reconhecido
 * pelo GitHub) antes de números de Issue. Se encontrar, bloqueia com instruções
 * sobre qual palavra usar em inglês ou se a referência é deliberada.
 */
function verificarFalsasChaves(corpo) {
  const issues = extrairIssuesComFalsaChave(corpo || "");
  if (issues.length === 0) return;

  // Tomar o primeiro caso para a mensagem
  const primeiro = issues[0];
  bloqueia(
    `BLOQUEADO: "${primeiro.palavra} ${primeiro.ref}" não é palavra-chave do GitHub — a issue fica aberta depois do merge.\n` +
    `O GitHub reconhece, em inglês: close/closes/closed, fix/fixes/fixed, resolve/resolves/resolved.\n` +
    `A palavra repete antes de cada número: "Closes #81, closes #79".\n` +
    `Troque por:  Closes ${primeiro.ref}\n` +
    `Se a referência é deliberada e NÃO deve fechar, use uma palavra neutra: "Segue ${primeiro.ref}", "Ver ${primeiro.ref}".\n`
  );
}

/**
 * Aplica as checagens D15/D16 a uma invocação de `gh` já identificada:
 * `segmento` é o texto bruto (para extrair `--body`/`--body-file`),
 * `subcomandos` são os tokens que vêm depois de `gh`, e `cwdSegmento` é o
 * diretório efetivo deste segmento (ou `null` se incerto) — ver o docblock
 * de `extrairCorpoDoPR`. `textoDoComando` e o que `gh pr merge` confere
 * contra a lista de formas permitidas: o comando inteiro, ou a linha do
 * corpo de heredoc a partir do `gh`.
 */
function verificarComandoGh(segmento, subcomandos, cwdSegmento, textoDoComando = COMANDO_INTEIRO) {
  // Antes de `semRepoGlobal`, que tira o -R/--repo de antes do verbo (#594).
  const repoDoComando = repoDoGh(subcomandos);
  subcomandos = semRepoGlobal(subcomandos);

  // Subcomando montado por variavel (`m=merge; gh pr $m 5`, `gh issue $c 12`,
  // `gh pr "$(echo merge)"`): o gate nao sabe o verbo, barra (revisao 2).
  if (subcomandos.slice(0, 2).some((t) => /[$`@]/.test(t))) {
    bloqueia(
      `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
      `Razão: o subcomando do 'gh' vem de variável ou substituição ('${subcomandos.slice(0, 2).join(" ")}'),\n` +
      `e o gate não sabe se é um merge ou um fechamento de Issue.\n\n` +
      `Escreva o subcomando por extenso (ex.: 'gh pr merge 5', 'gh issue view 12').\n`
    );
  }
  if (ehAjudaDoGh(subcomandos)) return;

  // `gh api` que mergeia PR ou fecha Issue faz pela API o que `gh pr merge` e
  // `gh issue close` fazem pela CLI, sem a checagem de evidencia (revisao 2).
  // Le o texto do segmento: corpo vindo de arquivo (`--input`) fica de fora.
  // Leitura passa: `GET pulls/5/merge` so pergunta se foi mergeado, e
  // `q=state:closed` e busca.
  if (subcomandos[0] === "api" && (
      (/pulls\/\d+\/merge/.test(segmento) && /(?:-X|--method)[\s=]*["']?put\b/i.test(segmento)) ||
      (/(?:^|\s)(?:-[fF]|--(?:raw-)?field)[\s=]+["']?state=closed/.test(segmento) &&
        metodoDoGhApi(subcomandos) !== "GET") ||
      /closeIssue|mergePullRequest/.test(segmento))) {
    bloqueia(
      `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
      `Razão: 'gh api' mergeando PR ou fechando Issue passa por fora da checagem de evidência.\n\n` +
      `Use 'gh pr merge <n>' (o gate confere a descrição) ou\n` +
      `  node scripts/fechar-issue.cjs <número> --comando "<seu-comando>" --saida "<texto colado>"\n` +
      `  node scripts/fechar-issue.cjs <número> --cancelada --motivo "<por quê>" (Issue que o usuário decidiu não fazer)\n`
    );
  }
  // Caso (a): `gh issue close <n>` → exit 2
  if (temSubcomando(subcomandos, ["issue", "close"])) {
    bloqueia(
      `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
      `Razão: 'gh issue close' direto não registra a evidência de pronto.\n\n` +
      `Use:\n` +
      `  node scripts/fechar-issue.cjs <número> --comando "<seu-comando>" --saida "<texto colado>" ou --saida-arquivo <caminho dentro do repo>\n\n` +
      `O script registra o comentário com a evidência antes de fechar.\n\n` +
      `Issue que o usuário decidiu não fazer (fecha como "not planned", sem critério de pronto):\n` +
      `  node scripts/fechar-issue.cjs <número> --cancelada --motivo "<por quê>"\n`
    );
  }

  // Caso (b): `gh pr create` ou `gh pr edit` → verificar corpo do COMANDO
  // (`pr edit` também grava a descrição do PR, exatamente como `pr create` —
  // D15, 15ª revisão: era o furo que deixava `pr edit --body "Closes #12"`
  // passar sem checagem antes do merge fechar a Issue).
  if (temSubcomando(subcomandos, ["pr", "create"]) || temSubcomando(subcomandos, ["pr", "edit"])) {
    const ehEdit = temSubcomando(subcomandos, ["pr", "edit"]);
    const corpoDoPR = extrairCorpoDoPR(segmento, cwdSegmento);

    // `pr edit` sem `--body`/`--body-file` NÃO toca a descrição do PR — ao
    // contrário de `pr create` sem `--body`, que abre editor interativo e
    // PODE escrever uma descrição nova (com "closes #N" invisível ao gate,
    // daí o bloqueio abaixo). Sem mudança de corpo, não há o que checar.
    if (ehEdit && corpoDoPR.tipo === "nenhum") {
      return;
    }

    // Corpo ilegível (não consegue ler com segurança)
    if (!corpoDoPR.legivel) {
      // Cada recusa diz a razão e termina na mesma receita (D1 de
      // docs/rainforest/design/2026-11-07-receita-corpo-pr.md): sugestões
      // diferentes por recusa levavam o agente de uma recusa a outra.
      if (corpoDoPR.tipo === "arquivo" && corpoDoPR.variavel) {
        bloqueiaCorpo(
          `--body-file contém uma variável que o gate não resolve ($, crase). ` +
          `O gate lê o arquivo antes de o 'gh' rodar e não expande variável.`
        );
      } else if (corpoDoPR.tipo === "arquivo" && corpoDoPR.cwdIncerto) {
        bloqueiaCorpo(
          `--body-file usa caminho relativo, e o diretório efetivo deste ` +
          `comando não pôde ser determinado com segurança (cd/pushd dinâmico ou ` +
          `não resolvível antes do 'gh').`
        );
      } else if (corpoDoPR.tipo === "arquivo" && corpoDoPR.heredoc) {
        bloqueiaCorpo(
          `o heredoc deste comando, que cria o --body-file, tem $ ou crase com ` +
          `delimitador sem aspas, e o gate não lê o que a substituição produz.`
        );
      } else if (corpoDoPR.tipo === "arquivo") {
        bloqueiaCorpo(
          `não consegui ler o arquivo de corpo do PR — o gate o lê ANTES de o ` +
          `comando rodar, e nada neste comando o cria por heredoc. ` +
          motivoDaLeitura(corpoDoPR.caminho, corpoDoPR.resolvido, corpoDoPR.codigo)
        );
      } else if (corpoDoPR.tipo === "direto" && (corpoDoPR.conteudo.includes("$(") || corpoDoPR.conteudo.includes("`"))) {
        bloqueiaCorpo(
          `o corpo do PR contém substituição de comando ($(...) ou backticks), não consegui ler com segurança.`
        );
      } else {
        bloqueiaCorpo(
          `o corpo do PR vem de editor interativo (sem --body ou --body-file); ` +
          `se ele citar 'closes #N', a checagem não consegue ler.`
        );
      }
    }

    // Verificar palavras-chave falsas ANTES de verificar evidência
    verificarFalsasChaves(corpoDoPR.conteudo);
    verificarIssuesCitadas(corpoDoPR.conteudo, repoDoComando, cwdSegmento);
  }

  // Caso (d): `gh issue create` → verificar corpo para palavras-chave falsas
  // (não exige evidência de pronto como PR)
  if (temSubcomando(subcomandos, ["issue", "create"])) {
    const corpoIssue = extrairCorpoDoPR(segmento, cwdSegmento);

    // Só verifica palavras-chave falsas; não precisa de `--body` explícito
    // Ilegível somado a legível: a palavra falsa dos legíveis ainda conta.
    const texto = corpoIssue.legivel ? corpoIssue.conteudo : corpoIssue.conteudoLegivel;
    if (texto) verificarFalsasChaves(texto);
  }

  // Caso (e): `gh issue comment` → verificar corpo para palavras-chave falsas
  if (temSubcomando(subcomandos, ["issue", "comment"])) {
    const corpoComentario = extrairCorpoDoPR(segmento, cwdSegmento);

    // Só verifica palavras-chave falsas; não precisa de `--body` explícito
    const texto = corpoComentario.legivel ? corpoComentario.conteudo : corpoComentario.conteudoLegivel;
    if (texto) verificarFalsasChaves(texto);
  }

  // Caso (c): `gh pr merge` → NÃO ler o `--body` (é a mensagem do merge
  // commit); ler a descrição REAL do PR via `gh pr view <ref> --json body`
  // (leitura, mesma família de `gh issue view` usada em `temMarcadorEvidencia`).
  // So `gh pr merge` de fato: `gh help pr merge` so mostra o manual (revisao 4).
  if (subcomandos[0] === "pr" && subcomandos[1] === "merge") {
    // Lista de formas permitidas (#496, Q1): fora dela, barra. Ver o docblock
    // de `analisarPrMerge`.
    const isolado = segmentoDoMerge(textoDoComando);
    const forma = analisarPrMerge(isolado !== null && segmentoConfere(isolado, segmento) ? isolado : textoDoComando);
    if (forma.ajuda) return;
    const { ref, repo, mensagens, arquivos } = forma;
    // gates-sem-ruido D5 aperto (tarefa 6): sem --repo, sem URL do PR e sem
    // diretorio resolvido, o merge nao tem repositorio certo: barra.
    if (!repo && !(typeof ref === "string" && ref.startsWith("https://")) && !cwdSegmento) {
      barraFormaPrMerge(`não sei em que repositório o merge roda (cd incerto); use --repo dono/repo ou a URL do PR.`);
    }
    const repoDaIssue = repo || repoDaUrlDoPr(ref);
    for (const arquivo of arquivos) {
      const caminho = arquivo === "-" ? null
        : path.isAbsolute(normalizarMsys(arquivo)) ? normalizarMsys(arquivo)
        : cwdSegmento ? path.resolve(cwdSegmento, normalizarMsys(arquivo)) : null;
      let conteudo = null;
      try { if (caminho) conteudo = fs.readFileSync(caminho, "utf8"); } catch { conteudo = null; }
      if (conteudo === null) {
        barraFormaPrMerge(`não consegui ler o --body-file do merge ('${arquivo}'): a mensagem do commit de merge também fecha Issue, e o gate a lê antes.`);
      }
      mensagens.push(conteudo);
    }
    for (const mensagem of mensagens) {
      verificarFalsasChaves(mensagem);
      verificarIssuesCitadas(mensagem, repoDaIssue, cwdSegmento);
    }
    if (ref === null && !cwdSegmento) {
      barraFormaPrMerge(`sem número do PR, o merge age no PR da branch do diretório, e o diretório deste comando não pôde ser determinado.`);
    }

    const args = ["pr", "view"];
    if (ref) args.push(ref);
    if (repo) args.push("--repo", repo);
    args.push("--json", "body");

    let resultado;
    try {
      resultado = executar("gh", args, cwdSegmento ? { cwd: cwdSegmento } : {});
    } catch (e) {
      resultado = null;
    }

    if (!resultado || resultado.status === null || resultado.status === undefined || resultado.status !== 0) {
      bloqueia(
        `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
        `Razão: não consegui ler a descrição real do PR ('gh pr view --json body' falhou).\n\n` +
        `Sem a descrição não dá pra saber se o merge fecha alguma Issue sem evidência.\n` +
        `Confira se o PR existe e se 'gh' tem acesso à rede/API.\n`
      );
    }

    let corpo;
    try {
      const parsed = JSON.parse((resultado.stdout || "").trim());
      corpo = parsed.body || "";
    } catch (e) {
      bloqueia(
        `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
        `Razão: 'gh pr view --json body' devolveu algo que não é JSON válido; não consegui ler a descrição do PR.\n`
      );
      return; // inalcançável (bloqueia sai do processo); documenta intenção
    }

    verificarIssuesCitadas(corpo, repoDaIssue, cwdSegmento);
  }
}

/**
 * `exe` (já normalizado) é um prefixo que sabemos que só repassa o comando
 * adiante, ou um wrapper que sabemos desempacotar? Usado só pela checagem
 * de "wrapper desconhecido" (item 4) — o efeito de um prefixo/wrapper
 * RECONHECIDO já foi resolvido por `posicaoDeComando`/`desempacotarWrapper`,
 * e não deve ganhar uma segunda chance aqui: se o mecanismo específico dele
 * falhar (ou for mutado), a bateria tem que sentir, não ser socorrida por
 * este retorno de segurança genérico.
 *
 * `WRAPPERS_QUE_REPASSAM` vem de `lib/tokens-comando.cjs` — P2 (rodada 8,
 * lote 3, 2026-09-04): este gate tinha sua PRÓPRIA lista idêntica
 * (`PREFIXOS_QUE_PASSAM_ADIANTE`) e seu próprio tokenizador/`pularPrefixos`,
 * com o MESMO furo do P1 (`env -u FOO gh issue close 12` escapava). Em vez
 * de consertar duas vezes, os três gates (`gate-worktree.cjs`,
 * `gate-staging-total.cjs` e este) agora compartilham uma implementação só.
 */
function ehPrefixoOuWrapperConhecido(exe) {
  return (
    exe === "gh" ||
    exe === "eval" ||
    exe === "invoke-expression" ||
    exe === "iex" ||
    exe === "pwsh" ||
    exe === "powershell" ||
    exe === "cmd" ||
    WRAPPERS_QUE_REPASSAM.has(exe) ||
    !!WRAPPERS_DE_COMANDO[exe]
  );
}

/**
 * Diretório efetivo de `segmento`, segundo `mapaCwd` (a saída de
 * `cwdPorSegmento(comando, cwdDoEvento)` calculada uma vez em `main()` sobre
 * a linha INTEIRA). `null` quando não dá pra saber com segurança: segmento
 * não achado (por exemplo, um sub-segmento nascido de dentro de um
 * `eval`/`bash -c`/subshell, que não tem correspondência 1:1 com a
 * segmentação de `cwdPorSegmento` — ela NÃO desce em `(`/`{`, ao contrário
 * de `segmentosParaGate`) ou marcado `incerto` (um `cd`/`pushd` com `$(...)`,
 * variável, ou destino que não resolve).
 *
 * O casamento é por TEXTO (trim), não por índice: `segmentosParaGate` e a
 * `segmentosComAspas` que `cwdPorSegmento` usa por baixo dividem `;`, `&&`,
 * `||`, `|`, quebra de linha e `&` solto DA MESMA FORMA — só `segmentosParaGate`
 * desce além disso em `(`/`)`/`{`/`}`. Quando não há subshell no meio, os
 * segmentos batem exatamente; quando há, o texto não casa e o resultado é
 * `null` (conservador), nunca um cwd errado por índice desalinhado.
 *
 * Texto repetido (o MESMO comando `gh ...` aparece mais de uma vez na linha,
 * com `cwd`s diferentes por causa de `cd`s entre as ocorrências) quebrava
 * isso: `.find` sempre devolvia a PRIMEIRA entrada de `mapaCwd` com aquele
 * texto, não importa qual ocorrência estava sendo processada agora — a
 * segunda (ou terceira) ocorrência lia o cwd da primeira (auditor, 14ª
 * revisão). Conserto: `ordem` é a contagem de quantas vezes ESSE MESMO
 * texto já apareceu antes na sequência de segmentos processados (mantida
 * pelos chamadores — o laço de `main()` e a recursão de `processarSegmento`,
 * via `contadores`) — devolve a `ordem`-ésima entrada de `mapaCwd` com esse
 * texto. Sem essa ocorrência (índice não existe, ou `mapaCwd` tem menos
 * ocorrências do que o esperado — por exemplo por causa de um subshell que
 * dessincroniza a contagem), devolve `null` (conservador, mesma postura de
 * antes).
 */
// Indice de cada mapa por texto (trim) -> entradas na ordem do mapa. Comando grande gera
// milhares de segmentos (corpo analisado linha a linha), e varrer o mapa a cada um era
// quadratico (revisao 3 do heredoc-inverter: +4,0 s com 16 corpos de 60 KB).
const INDICES_DE_MAPA = new WeakMap();
function indiceDoMapa(mapaCwd) {
  let m = INDICES_DE_MAPA.get(mapaCwd);
  if (m) return m;
  m = new Map();
  for (const entrada of mapaCwd) {
    const k = entrada.seg.trim();
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(entrada);
  }
  INDICES_DE_MAPA.set(mapaCwd, m);
  return m;
}
function cwdDoSegmento(segmento, mapaCwd, ordem) {
  if (!mapaCwd) return null;
  const alvo = segmento.trim();
  const iguais = indiceDoMapa(mapaCwd).get(alvo) || [];
  const contagem = iguais.length;
  if (ordem < contagem) {
    const entrada = iguais[ordem];
    return entrada.incerto ? null : entrada.cwd;
  }
  // #789 (D8): o mapa de cima e montado sobre o texto com os corpos de heredoc que
  // sao dado mascarados. Segmento que nao casa com NENHUMA entrada dele (o texto
  // dele vem de dentro de um corpo) procura no mapa do texto cru, com a mesma
  // ordem. Entrada que casa e esta incerta vale como esta, como na #780.
  if (contagem === 0 && mapaCwd === MAPA_CWD_MASCARADO && MAPA_CWD_CRU !== mapaCwd) {
    return cwdDoSegmento(segmento, MAPA_CWD_CRU, ordem);
  }
  return null;
}
// Os dois mapas do comando inteiro (#789): o mascarado e a reserva crua.
let MAPA_CWD_MASCARADO = null;
let MAPA_CWD_CRU = null;

// Arquivos ja lidos por `source`/`.` neste processo (corta ciclo `. a` -> `. a`).
const ARQUIVOS_SOURCE_VISTOS = new Set();
// Profundidade de leitura de arquivo carregado por `source`/`.`: dentro dela o
// veredito `ilegivel` nao barra (o limite de D16 vale para o arquivo carregado).
let LENDO_SOURCE = 0;
let CWD_DO_EVENTO = "";
// Bash ou PowerShell: o PowerShell 5.1 monta o argv do .exe a seu modo.
let FERRAMENTA = "";
// D7 (gate-segmentador, Issue #689): o texto de dentro de um wrapper segue as
// regras de aspas e escape do wrapper, nao as da ferramenta que o chamou.
const WRAPPERS_BASH = new Set(["bash", "sh", "zsh", "ksh", "dash", "eval"]);
const WRAPPERS_POWERSHELL = new Set(["pwsh", "powershell", "cmd", "invoke-expression", "iex"]);
function dialetoDoWrapper(token, atual) {
  const exe = normalizarExecutavel(token);
  if (WRAPPERS_BASH.has(exe)) return "Bash";
  if (WRAPPERS_POWERSHELL.has(exe)) return "PowerShell";
  return atual;
}
const RE_MUDA_DIRETORIO = /(?:^|[\s;&|({])(?:cd|pushd)(?=\s|$)/;

// Busca TEXTUAL de `gh [-R x|--repo x] issue close|create|comment` ou `gh ... pr
// create|edit|merge` num segmento ilegivel (aspas ignoradas, separadores de shell
// viram espaco). Serve so para nao deixar passar literal dentro de arquivo
// carregado por `.`; nao decide evidencia, so impede o atalho do ilegivel.
function temGhLiteralQueEscreve(texto) {
  // `$'..'`/`$".."` sao aspas do bash: o `$` colado na aspa sai junto com ela.
  // Aspas, crase e contrabarra SOMEM (nao viram espaco): `c''lose`, `\"close\"`
  // e `-R \"a/b\"` voltam a ser as palavras que o shell ve.
  // Sem decodificar `$'...'`: a regex que achava o span casava num `$'` falso
  // (fim de `'$'`) e `iss\ue` virava `iss`+U+000E, escondendo o `issue` que o
  // bash executa (revisao 7 de gate-segmentador; Q1 B do Luis, 2026-11-12).
  // ANSI-C escondendo o `gh` dentro de `"$(...)"` fica na Issue #694.
  const v = String(texto).replace(/\$(?=["'])/g, "").replace(/["'\x60\\]/g, "").split(/[\s;&|(){}]+/).filter(Boolean);
  const escreve = { issue: ["close", "create", "comment"], pr: ["create", "edit", "merge"] };
  for (let i = 0; i < v.length; i++) {
    if (normalizarExecutavel(v[i]) !== "gh") continue;
    let j = i + 1;
    while (j < v.length && v[j].startsWith("-")) j += (/^(-R|--repo|-h|--hostname)$/.test(v[j]) ? 2 : 1);
    const sub = escreve[v[j]];
    if (sub && sub.includes(v[j + 1])) return true;
  }
  return false;
}

function ehSourceDeArquivo(toks, pos) {
  if (pos === null) return false;
  const exe = normalizarExecutavel(toks[pos].v);
  return exe === "source" || exe === ".";
}

/**
 * Aplica as checagens D15/D16 a UM segmento do comando (já separado por
 * `;`, `&&`, `||`, `|`, `(`, `)`, `{`, `}` via `segmentosParaGate`).
 *
 * `mapaCwd` é a saída de `cwdPorSegmento(comando, cwdDoEvento)` sobre a
 * linha inteira (calculada uma vez em `main()`) — usada só para resolver
 * `--body-file` com caminho relativo contra o cwd de ONDE O `gh` RODA de
 * verdade, via `cwdDoSegmento`.
 *
 * `contadores` (Map texto → nº de vezes já visto) é compartilhado por toda
 * a árvore de chamadas — o laço de `main()` e cada recursão aqui embaixo —
 * para que `cwdDoSegmento` saiba qual OCORRÊNCIA deste texto está sendo
 * processada agora (ver docblock de `cwdDoSegmento`).
 *
 * Ordem:
 *   1. `gh` como comando efetivo — direto ou atrás de um prefixo que só
 *      repassa (`env`, `nohup`, `timeout <dur>`, `xargs`, `X=1`, ...), via
 *      `tokensComAspas`/`posicaoDeComando` (P2, compartilhado com os outros
 *      dois gates).
 *   2. Wrapper que encapsula uma string (`eval`, `bash -c`, `pwsh -Command`
 *      abreviado, `cmd /c`/`/k`) — recursiona no conteúdo interno, que pode
 *      ele mesmo ter vários segmentos encadeados.
 *   3. Wrapper DESCONHECIDO (nem `gh`, nem prefixo, nem wrapper dos itens
 *      1/2): rede de segurança final — se a sequência não citada
 *      `gh issue close`/`gh issue create`/`gh issue comment`/`gh pr create`/`gh pr edit`/`gh pr merge` aparece em qualquer
 *      posição do segmento, trata como comando mesmo assim.
 */
function processarSegmento(segmento, mapaCwd, contadores, ferramenta) {
  // Ordem desta ocorrência do texto do segmento (0 = primeira vez que este
  // texto exato é processado, 1 = segunda, ...). Contada ANTES de qualquer
  // recursão/retorno abaixo — um único `processarSegmento(segmento, ...)`
  // corresponde a uma única ocorrência na sequência, não importa qual dos
  // dois pontos abaixo acaba chamando `cwdDoSegmento`.
  const alvo = segmento.trim();
  const ordem = contadores.get(alvo) || 0;
  contadores.set(alvo, ordem + 1);

  const toksComAspas = tokensComAspas(segmento, { contrabarra: FERRAMENTA !== "PowerShell" });
  if (toksComAspas.length === 0) return;

  const pos = posicaoDeComando(toksComAspas);
  if (pos !== null && normalizarExecutavel(toksComAspas[pos].v) === "gh") {
    verificarComandoGh(
      segmento,
      toksComAspas.slice(pos + 1).map((t) => t.v),
      cwdDoSegmento(segmento, mapaCwd, ordem)
    );
    return;
  }

  // #414: `source`/`.` carrega um ARQUIVO (tipicamente `.env`). O desempacotador
  // devolve `ilegivel` sempre para os dois, o que barrava todo `. x.env` sem
  // `gh` nenhum. Aqui o arquivo e LIDO: so barra se o conteudo fecha Issue
  // (ou faz outra escrita que o gate checa); ilegivel, inexistente, caminho
  // com variavel ou cwd incerto PASSA. Modelo de ameaca (D16): protege contra
  // a janela principal fechar Issue sem a evidencia; fica fora script
  // carregado que monta o `gh` a partir de variavel (mesmo limite do
  // gate-subagente-sem-gh).
  if (ehSourceDeArquivo(toksComAspas, pos)) {
    const alvoSource = toksComAspas[pos + 1];
    if (!alvoSource || /[$\x60]/.test(alvoSource.v)) return;
    let cwdSource = cwdDoSegmento(segmento, mapaCwd, ordem);
    const arquivoSource = normalizarMsys(alvoSource.v);
    // Cwd incerto (subshell, `{ }`, `bash -c`, `eval`: sub-segmento sem
    // correspondencia no mapa): usa o cwd do EVENTO, que e onde o comando
    // comeca. So segue passando quando a linha tem `cd`/`pushd`, porque ai o
    // cwd do evento pode estar errado.
    if (cwdSource == null && !RE_MUDA_DIRETORIO.test(COMANDO_INTEIRO)) cwdSource = CWD_DO_EVENTO || null;
    if (!path.isAbsolute(arquivoSource) && cwdSource == null) return;
    const resolvidoSource = path.isAbsolute(arquivoSource) ? arquivoSource : path.resolve(cwdSource, arquivoSource);
    // Chave = arquivo + cwd: o mesmo arquivo carregado de outro cwd encadeia
    // outros arquivos (caminho relativo resolve contra o cwd), e tem de ser lido.
    // Teto: a chave com cwd nao se repete quando cada nivel faz `cd sub`, e a
    // recursao sem fim derrubaria o hook (exit != 2 = passa). Estourou, barra.
    if (LENDO_SOURCE >= 8 || ARQUIVOS_SOURCE_VISTOS.size >= 64) {
      bloqueia(
        `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
        `Razão: encadeamento de '.'/'source' fundo demais para ler com segurança ` +
        `(mais de 8 níveis ou 64 arquivos).\n`
      );
    }
    const chaveSource = resolvidoSource + "|" + (cwdSource || "");
    if (ARQUIVOS_SOURCE_VISTOS.has(chaveSource)) return;
    ARQUIVOS_SOURCE_VISTOS.add(chaveSource);
    let conteudoSource;
    try { conteudoSource = fs.readFileSync(resolvidoSource, "utf8"); } catch { return; }
    // O conteudo passa pelo MESMO caminho de um comando digitado: segmentos de
    // `segmentosParaGate` (`if ...; then gh ...`) e `processarSegmento` (`gh -R a/b
    // issue close`, wrappers, prefixos), com o cwd do proprio arquivo. O que o
    // arquivo tem de ilegivel (variavel, `$(...)`) segue passando (D16).
    const comandoAnterior = COMANDO_INTEIRO;
    COMANDO_INTEIRO = conteudoSource;
    LENDO_SOURCE += 1;
    try {
      // Caminho relativo dentro do arquivo carregado resolve contra o cwd de
      // quem carregou (`.` nao muda de diretorio), nao contra a pasta do arquivo.
      // #752: o `>|` so e redirecionamento fora do PowerShell, como no `segmentosParaGate`.
      const mapaArquivo = cwdPorSegmento(conteudoSource, cwdSource || path.dirname(resolvidoSource), undefined, { noclobber: FERRAMENTA !== "PowerShell" });
      const contadoresArquivo = new Map();
      for (const sub of segmentosParaGate(conteudoSource)) {
        processarSegmento(sub, mapaArquivo, contadoresArquivo, ferramenta);
      }
    } finally {
      LENDO_SOURCE -= 1;
      COMANDO_INTEIRO = comandoAnterior;
    }
    return;
  }

  // `desempacotarWrapperDeString` (lib/tokens-comando.cjs, movida aqui na
  // rodada 11): `ilegivel` cobre TANTO o conteudo com `$(`/crase/variavel
  // QUANTO `-EncodedCommand` (que nunca tem `interno` — so `ilegivel`
  // importa nesse caso), por isso a checagem de `ilegivel` vem ANTES da
  // checagem de `interno !== null`.
  //
  // P3 (auditor, 11a revisao, rodada 13, lote 3, 2026-09-04): desempacotava
  // sobre `segmento` CRU (posicao 0), nunca a partir da POSICAO DE COMANDO
  // ja calculada acima — `timeout 5 bash -c "gh issue close 12"` atravessava
  // com exit 0 porque `timeout` (wrapper de PREFIXO) nao e reconhecido pelo
  // desempacotador de STRING. Usa `textoAPartir(toksComAspas, pos)` quando
  // `pos` existe (o texto dali pra frente, sem o prefixo ja consumido);
  // sem posicao de comando (`pos === null`), nao ha o que desempacotar.
  // `eval` do bash junta os VALORES das palavras com espaco e reinterpreta o
  // resultado: `eval echo\ x\;gh pr merge 5` roda `echo x;gh pr merge 5`. Remontar
  // as palavras com aspas e desempacotar deixava o `;` dentro de aspa (revisao 5
  // de gate-segmentador, D8).
  const ehEvalDoBash = pos !== null && FERRAMENTA !== "PowerShell" && toksComAspas[pos].v === "eval" && pos + 1 < toksComAspas.length;
  const internoDoEval = ehEvalDoBash
    ? toksComAspas.slice(pos + 1).map((t) => (t.q && t.aspa === '"' ? reduzEscapeAspasDuplas(t.v) : t.v)).join(" ")
    : null;
  const resDesempacote = pos === null
    ? { interno: null, ilegivel: false }
    : ehEvalDoBash
      ? { interno: internoDoEval, ilegivel: contemConstrucaoIlegivel(internoDoEval) }
      : desempacotarWrapperDeString(textoAPartir(toksComAspas, pos), { ferramenta, scriptComVariavel: 'desconhecido' });
  const { interno, ilegivel } = resDesempacote;
  // #699: `bash -c` e primos (escopo "palavra") leem so a palavra do script; o
  // resto do segmento (`$0`, `$1`...) nao roda, e a checagem de aspas mistas
  // dele barrava argumento sem gh (#708). A palavra mista ja sai ilegivel do desempacotador.
  const escopoPalavra = resDesempacote.escopo === "palavra";
  // Revisao 6 de gate-segmentador (Q1 A): palavra de aspas mistas com
  // contrabarra (`"echo"' \"; gh issue close 12'`) tem a contrabarra reduzida
  // aqui pela regra da PRIMEIRA aspa, e o bash reduz cada trecho pela propria
  // aspa. Dentro de wrapper, com `gh` que escreve no texto dela, a leitura nao
  // e segura: ilegivel. Basta haver um `gh` qualquer no texto depois do wrapper:
  // procurar so o `gh` de escrita deixava passar flag entre o substantivo e o
  // verbo (`gh issue -R o/r close`) e expansao de chaves (`gh issue {close,}`),
  // que o bash executa (revisao de seguranca do commit f06775e7).
  const depois = toksComAspas.slice(pos + 1);
  // Tres revisoes de seguranca seguidas acharam um jeito de esconder o `gh` da
  // procura (flag entre substantivo e verbo, chaves, ANSI-C, glob): a palavra
  // mista com contrabarra dentro de wrapper barra SEMPRE, sem procurar `gh`,
  // como `bash -c "$x"` ja barra (falha fechada).
  // So quando o wrapper fala bash (revisao 7, Q1 B): em `cmd /c`, `pwsh -Command`,
  // `iex` e `&` a contrabarra e literal, e `-I"C:\x"` nao esconde nada. Decide o
  // dialeto do WRAPPER, nao a ferramenta: `bash -c` pelo PowerShell segue barrando.
  const exeDoWrapper = pos === null ? "" : normalizarExecutavel(toksComAspas[pos].v);
  const wrapperSemContrabarra = ["cmd", "pwsh", "powershell", "iex", "invoke-expression", "&"].includes(exeDoWrapper);
  const mistaComGh = !wrapperSemContrabarra && interno !== null && !escopoPalavra && depois.some((t) => t.mista && t.v.includes("\\"));
  if (ilegivel || mistaComGh) {
    // Dentro de arquivo carregado, ilegivel so passa quando NAO ha `gh` que
    // fecha/cria literal no texto (D16: fica fora o `gh` montado de variavel).
    // `bash -c "gh issue close 1 && echo $HOME"` tem o literal: barra.
    if (LENDO_SOURCE > 0 && !temGhLiteralQueEscreve(segmento)) return;
    bloqueia(
      `BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n` +
      (/[$\x60]/.test(segmento) || /encodedcommand|-enc\b/i.test(segmento)
        ? `Razão: comando encapsulado (eval/bash -c/sh -c/pwsh -Command/cmd /c/-EncodedCommand) contém ` +
          `variável, substituição de comando, ou está em base64; não consigo ler o que roda dentro com ` +
          `segurança (ilegível).\n\n`
        : `Razão: comando encapsulado (eval/bash -c/sh -c/pwsh -Command/cmd /c) cuja forma não consigo ler ` +
          `com segurança (ilegível), ainda que não tenha variável, substituição de comando nem base64.\n\n`) +
      // Só quando o segmento é `bash|sh $VAR` (#337; revisão: aparecia também
      // em `bash -c "$x"` e `-EncodedCommand`, onde não ajuda).
      (/(^|[\s;&|(])(bash|sh)\s+\$/.test(segmento) ?
      `Rodando um arquivo cujo caminho está numa variável? Ponha aspas: bash "$t" passa, bash $t não — sem aspas a variável se divide em palavras e pode injetar -c (ex.: CMD='-c gh\${IFS}issue\${IFS}close\${IFS}12'; bash $CMD fecha a Issue).\n\n` : ``) +
      (/[$\x60]/.test(segmento) || /encodedcommand|-enc\b/i.test(segmento)
        ? `Rode o comando 'gh' diretamente, sem encapsular, ou expanda a variável antes de chamar.\n`
        : `Rode o comando 'gh' diretamente, sem encapsular.\n`)
    );
  }
  if (interno !== null) {
    const anterior = FERRAMENTA;
    FERRAMENTA = dialetoDoWrapper(toksComAspas[pos].v, anterior);
    try {
      for (const sub of segmentosParaGate(interno)) {
        processarSegmento(sub, mapaCwd, contadores, ferramenta);
      }
    } finally {
      FERRAMENTA = anterior;
    }
    return;
  }

  // W2 (rodada 14, lote 3, 2026-09-04): esta rede de seguranca (para
  // wrapper DESCONHECIDO) procurava a sequencia `gh issue close`/`gh pr
  // create|merge` em QUALQUER posicao do segmento — inclusive dentro de um
  // COMENTARIO shell (token nao citado que comeca com "#": tudo dali ate o
  // fim do segmento e texto morto, o shell nunca roda).
  // `# gh issue close 12 is handled by fechar-issue.cjs now` virava
  // super-bloqueio (exit 2) de um comando que nem chega a existir. Conserto:
  // tokens a partir do primeiro "#" NAO CITADO saem da busca — `"closes #7"`
  // citado (marcador de evidencia) continua intacto, porque o token inteiro
  // tem `.q === true`.
  const idxComentario = toksComAspas.findIndex((t) => !t.q && t.v.startsWith("#"));
  const toksSemComentario = idxComentario === -1 ? toksComAspas : toksComAspas.slice(0, idxComentario);
  const valores = toksSemComentario.map((t) => t.v);
  const primeiro = valores.length ? normalizarExecutavel(valores[0]) : null;
  if (primeiro !== null && !ehPrefixoOuWrapperConhecido(primeiro)) {
    const idx = indiceGhComVerbo(valores);
    if (idx !== -1) {
      verificarComandoGh(segmento, valores.slice(idx + 1), cwdDoSegmento(segmento, mapaCwd, ordem));
      return;
    }
  }
}

/**
 * Varre o TEXTO dos corpos de heredoc tratados como dado pelos padrões
 * diretos do gate — a mesma busca de sequência da rede W2, linha a linha,
 * sem desempacotar wrapper e sem o veredito `ilegível` (é prosa: `).`,
 * `$(`, crase e variável são texto). Só `gh issue close`, `gh issue
 * create|comment`, `gh pr create|edit|merge` literais no corpo disparam
 * `verificarComandoGh` — que é o que a cf1ad768 fazia, por acidente, ao
 * quebrar o corpo em linhas. Comentário shell (`#` não citado) sai da
 * busca, como na W2.
 */
function verificarTextosDeHeredoc(mapaCwd, contadores, ferramenta) {
  for (const corpo of TEXTOS_DE_HEREDOC) {
    for (const linha of corpo.split('\n')) {
      if (!linha.trim()) continue;
      let toks;
      try { toks = tokensComAspas(linha, { contrabarra: FERRAMENTA !== "PowerShell" }); } catch { toks = linha.split(/\s+/).filter(Boolean).map((v) => ({ v, q: false })); }
      const idxComentario = toks.findIndex((t) => !t.q && t.v.startsWith("#"));
      const valores = (idxComentario === -1 ? toks : toks.slice(0, idxComentario)).map((t) => t.v);
      const idx = indiceGhComVerbo(valores);
      // `gh pr merge` no corpo: quando o `gh` e o COMANDO da linha
      // (`GH_REPO=x gh pr merge 5`, script rodado depois), a linha inteira
      // passa pela lista; quando e prosa (`comando: gh pr merge 5` num doc ou
      // comentario de evidencia), so a partir do `gh` (revisoes 3 e 4).
      // `export GH_REPO` numa linha de cima fica fora (limite escrito).
      if (idx !== -1) {
        // Atribuicao antes do gh (`GH_REPO=x doas gh pr merge 5`, wrapper
        // que posicaoDeComando nao conhece) tambem e comando, nao prosa.
        const ehComando = posicaoDeComando(toks) === idx ||
          toks.slice(0, idx).some((t) => !t.q && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t.v));
        verificarComandoGh(linha, valores.slice(idx + 1), cwdDoSegmento(linha, mapaCwd, contadores.get(linha.trim()) || 0), ehComando ? linha : textoAPartir(toks, idx));
      }
    }
  }
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0);
  }

  // Verificar saídas de emergência
  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);

  const cwdDoEvento = ev.cwd || process.cwd();

  // Toggle do setup
  try {
    if (!require("./lib/config.cjs").ligado("gate-fechar-issue", { projeto: cwdDoEvento })) {
      process.exit(0);
    }
  } catch {}

  // Só age em Bash/PowerShell
  const nome = ev.tool_name;
  if (nome !== "Bash" && nome !== "PowerShell") process.exit(0);

  const comando = (ev.tool_input && ev.tool_input.command) || "";
  if (!comando) process.exit(0);
  if (nome === "Bash") {
    // D14: corpo de heredoc analisado acima do teto barra antes de qualquer segmentacao.
    const tetoHeredoc = tetoDoAnalisado(comando);
    if (tetoHeredoc.excede) {
      process.stderr.write("BLOQUEADO pelo gate de fechamento de Issue do rainforest-mind.\n\n" + mensagemDoTeto(tetoHeredoc));
      process.exit(2);
    }
  }

  // Rodada 15, lote 3, 2026-09-04: cwd de CADA segmento da linha, calculado
  // uma vez sobre a linha inteira (mesma função que `gate-worktree.cjs` e
  // `gate-staging-total.cjs` usam) — resolve `--body-file` relativo contra
  // onde o `gh` roda de verdade, não contra o cwd do processo do hook. Ver
  // docblock de `cwdDoSegmento`.
  // Volta 3 do revisor (#746): no PowerShell o pipeline move, e o mapa sabe disso; sem a
  // ferramenta, `Set-Location X | Out-Null` virava incerto. No Bash o mapa segue sem dialeto,
  // e o `cd` de pipeline fica incerto: com `shopt -s lastpipe` o último elemento move de
  // verdade, e aqui errar para o lado de barrar custa pouco (revisão de segurança do 0d0e8f2b).
  const mapaCwd = nome === "PowerShell"
    ? cwdPorSegmento(comando, cwdDoEvento, false, { ferramentaPowerShell: true })
    // #752: no Bash, o `>|` é redirecionamento, e a palavra seguinte é o arquivo.
    : cwdPorSegmento(mascararCorposDeHeredoc(comando), cwdDoEvento, undefined, { noclobber: true });
  MAPA_CWD_MASCARADO = mapaCwd;
  // Sem corpo mascarado os dois textos sao o mesmo: o mapa cru e o mesmo mapa (a
  // classificacao esta em cache para este comando, e a mascara e linear).
  MAPA_CWD_CRU = nome === "PowerShell" || mascararCorposDeHeredoc(comando) === comando
    ? mapaCwd
    : cwdPorSegmento(comando, cwdDoEvento, undefined, { noclobber: true });

  // Rodada 16, lote 3, 2026-09-04: contador por texto de segmento,
  // compartilhado com toda a recursão de `processarSegmento` — resolve a
  // K-ÉSIMA ocorrência de um texto repetido, não sempre a primeira. Ver
  // docblock de `cwdDoSegmento`.
  const contadores = new Map();
  COMANDO_INTEIRO = comando;
  CWD_DO_EVENTO = cwdDoEvento;
  FERRAMENTA = nome;
  for (const segmento of segmentosParaGate(comando)) {
    processarSegmento(segmento, mapaCwd, contadores, nome);
  }
  verificarTextosDeHeredoc(mapaCwd, contadores, nome);

  process.exit(0);
}

if (require.main === module) main();
