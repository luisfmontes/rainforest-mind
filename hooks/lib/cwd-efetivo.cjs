#!/usr/bin/env node
/**
 * Resolução do diretório corrente efetivo em comandos shell com `cd` e `git -C`.
 *
 * Extraído de `hooks/gate-worktree.cjs:alvosBash()` e generalizado para servir
 * a múltiplas decisões (D1, D8 do design de 2026-09-03).
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { caminhoExecutavel } = require("./resolver-executavel.cjs");
const {
  tokensComAspas, ehComando, posicaoDeComando, OPERADORES_DE_DOIS,
  colapsaContinuacaoDeLinhaNoTopo,
} = require("./tokens-comando.cjs");
const { normalizarComando } = require("./palavra-bash.cjs");

// `cd X` isolado num segmento do encadeamento. #736 (zerar-issues-19, D1): um
// comentario no fim (`cd X #c`) faz parte da sintaxe, nos seis movedores: o `#`
// depois de espaco abre comentario no bash e no PowerShell, e sem isto a regex nao
// casava, o `cd` nao movia e o comando de baixo era julgado no cwd de antes.
// `cd a#b` segue com destino `a#b`: o destino sem aspas nao tem espaco.
// So espaco e tab antes do `#`, e nunca escapado (primeira volta do revisor do fluxo):
// `cd W\ #c` e `cd W<NBSP>#c` nao abrem comentario no bash, o `cd` falha e o cwd
// fica. Na duvida a regex nao casa, e o segmento segue nao-movedor, como antes.
// O comentario e o ULTIMO grupo de captura das seis (segunda volta do revisor do
// fluxo): `resolverMovedor` o tira antes de procurar subshell (`cd X # (x)`) e, na
// leitura antiga, marca o movedor com comentario como incerto.
const CD = /^\s*cd\s+(?:--\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))((?<![\\`])[ \t]+#.*)?\s*$/;
// `command`/`builtin` na frente do nome (`command cd X`, `builtin cd X`) e
// uma barra invertida colada no proprio nome (`\cd X`, escapa alias/funcao)
// so mudam COMO o comando seguinte e resolvido — nao criam processo novo, o
// `cd`/`pushd`/`popd` de verdade ainda roda no MESMO shell e MUDA o cwd
// dele. `sudo cd X` fica de fora de proposito: sudo cria um processo NOVO,
// entao um `cd` "dentro" dele nunca muda o cwd do shell que chamou.
// Atribuicao na frente (`A=1 cd X`) e palavra reservada (`then cd X`, `if cd X`,
// `! cd X`, `time cd X`) tambem: o `cd` roda no MESMO shell. Sem isto os dois
// passavam como "nao e movedor" (#530); antes do #514 a chave inocente de
// `echo {a,b}; A=1 cd X; ...` marcava a linha incerta e barrava por acaso.
// #530 (D4): `eval` executa o texto de novo no shell atual, entao `eval cd X`
// muda o cwd como `builtin cd X`. Redirecionamento antes do comando
// (`> "a b" cmd`, `<<<"a b" cmd`) e atribuicao com escape (`A=a\ b cmd`)
// tambem saem da frente: o bash os le como parte da linha, nao como comando.
const PREFIXO_SINTATICO_DE_BUILTIN = /^\s*(?:command\s+|builtin\s+|eval\s+|[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|(?:\\.|[^\s"';&|\\])*)\s+|(?:then|do|else|elif|if|while|until|time|!)\s+|\d*(?:<<<|>>|<<|>|<|&>)\s*(?:"[^"]*"|'[^']*'|(?:\\.|[^\s"';&|<>\\])+)\s+)/;
const BARRA_NO_NOME_DO_MOVEDOR = /^(\s*)\\(cd|pushd|popd)\b/;
// Diretorio que o proprio git recebe, e que vence o cwd do shell.
const GIT_DIR_EXPLICITO = /\bgit\b[^\n;&|]*?(?:-C|--work-tree(?:=|\s+))\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/;
// Separadores de comando. `&` simples (job em background) tambem separa
// (K1 do auditor, rodada 6, lote 3, 2026-09-03) — mas NAO quando gruda em
// `&&` (ja e alternativa propria acima), `&>` (redireciona stdout+stderr
// para arquivo), ou vem colado DEPOIS de `>`, `<` ou `|` (`>&`, `<&`, `|&`):
// esses casos sao operador de redirecionamento/pipe, nao separador de
// comando. `(?<![><|])` e `(?!&|>)` fazem essa exclusao.
const SEPARADORES = /&&|\|\||;|\n|\||(?<![><|])&(?!&|>)/;
// `pushd X`: muda o cwd corrente igual `cd X`, mas empilha o cwd de antes
// para o `popd` desfazer (H2, rodada 5 do lote 3).
const PUSHD = /^\s*pushd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))((?<![\\`])[ \t]+#.*)?\s*$/;
// `popd`: volta ao cwd de antes do ultimo `pushd`. Aceita o `-n` ("nao
// re-imprime a pilha"), que nao muda o alvo.
const POPD = /^\s*popd(?:\s+-n)?((?<![\\`])[ \t]+#.*)?\s*$/;
// Equivalentes do PowerShell a `cd`/`pushd`/`popd` (R3, rodada 9, lote 3,
// 2026-09-04): `Set-Location` (e os alias `sl`, `chdir` — `cd` ja casa no
// `CD` acima, mesma sintaxe) aceita `-Path`/`-LiteralPath` explicito ou o
// destino posicional; `Push-Location`/`Pop-Location` idem a `pushd`/`popd`.
// Case-insensitive porque cmdlet do PowerShell nao diferencia caixa.
// S1 (8a revisao, rodada 10, lote 3, 2026-09-03): `-Path:X`/`-LiteralPath:X`
// (sintaxe de dois-pontos, valida no PowerShell) tambem precisa casar, nao
// so `-Path X` com espaco — sem isso, o grupo do flag falha, o valor
// inteiro `-Path:X` cai na alternativa posicional e vira o "destino"
// literal (comeca com `-`, nunca existe em disco), fabricando um cwd
// inexistente com incerto:false.
const SET_LOCATION = /^\s*(?:Set-Location|sl|chdir)\s+(?:-(?:Path|LiteralPath)(?:\s+|:))?(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))((?<![\\`])[ \t]+#.*)?\s*$/i;
const PUSH_LOCATION = /^\s*Push-Location\s+(?:-(?:Path|LiteralPath)(?:\s+|:))?(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))((?<![\\`])[ \t]+#.*)?\s*$/i;
const POP_LOCATION = /^\s*Pop-Location((?<![\\`])[ \t]+#.*)?\s*$/i;
// #736 (zerar-issues-19, revisao de seguranca automatica do commit de313a38): o escape
// que impede o `#` de abrir comentario depende do dialeto. No PowerShell a contrabarra e
// literal (`Set-Location C:\p\ #c` move para `C:\p\`, caminho comum no Windows) e so a
// crase escapa. As constantes acima recusam as duas, o lado seguro para o bash e para
// dialeto desconhecido; estas sao a leitura do PowerShell, escolhida em `resolverMovedor`.
// #736 (zerar-issues-19, revisao de seguranca automatica do commit 28ae02cd): onde o
// comentario comeca no segmento CRU. Primeiro `#` fora de aspas, sem escape, depois de
// espaco ou tab (as mesmas condicoes das regex dos movedores). Mapear o texto
// normalizado de volta por `lastIndexOf` falhava quando a normalizacao mexia no
// comentario (`cd M # a 2>x (b)`). -1 quando nao ha.
function inicioDoComentarioCru(seg, ehPowerShell) {
  const esc = ehPowerShell ? "`" : "\\";
  let aspa = null;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (aspa === "'") { if (c === "'") aspa = null; continue; }
    if (c === esc) { i++; continue; }
    if (aspa === '"') { if (c === '"') aspa = null; continue; }
    if (c === "'" || c === '"') { aspa = c; continue; }
    if (c === "#" && i > 0 && (seg[i - 1] === " " || seg[i - 1] === "\t")) return i;
  }
  return -1;
}
// O último segmento é o `)` ou o `}` que fecha um grupo, e entre ele e o `&` só há espaço ou
// tab: o `&` põe o grupo em segundo plano (`{ cd X; } & y`, `(cd X) & y`). Com `;` ou quebra
// de linha no meio (`if ($x) { 1 }; & $g add -A`), o `&` é o call operator do PowerShell
// (revisor do fluxo, volta 2). Só vale no bash: no PowerShell o `&` depois de `}` é sempre o
// call operator, mesmo com só espaço no meio (volta 3), e quem chama nem consulta aqui.
function fechaGrupo(segmentos, cmd, fimDoGrupo, i) {
  const ultimo = segmentos[segmentos.length - 1];
  if (ultimo !== ")" && ultimo !== "}") return false;
  return fimDoGrupo >= 0 && /^[ \t]*$/.test(cmd.slice(fimDoGrupo + 1, i));
}
// #746 (D2): no bash, o destino sem aspas que termina em barra (`cd M\ `) é `M` mais o que
// vem depois da barra (espaço, tab, nada), que a regex do movedor não vê. No PowerShell a
// barra não escapa nada. Só a barra ÍMPAR do fim escapa o que vem depois: `cd M\\ ` é `M\`,
// e o bash move de verdade (revisor do fluxo, 4ª volta).
function destinoComBarraNoFim(destino, semAspas, ehPowerShell) {
  if (ehPowerShell || destino !== semAspas || typeof destino !== "string") return false;
  const barras = destino.length - destino.replace(/\\+$/, "").length;
  return barras % 2 === 1;
}

// `cd ~/x` e `cd $HOME/x` apontam para a casa. O destino continua incerto (a casa pode ter sido
// redefinida na linha), mas quem julga pelo cwd passa a ver a pasta provavel, e nao so a de antes:
// em Linux o checkout costuma morar sob a casa. O `cd` pode falhar, ou rodar num subshell, e ai o cwd
// e o de antes: por isso a leitura so vale para quem pede (`estado.lerCasa`) e le das duas formas. Quem
// usa o cwd para achar um arquivo (o gate de `gh` abre o script) fica com o de antes.
// `estado.pelaCasa` diz que o cwd de agora veio da casa; `estado.usouCasa`, que a linha passou por ela.
// O til entre aspas e literal. Null = nao e a casa.
const CASA_BASH = /^(?:(~)|\$HOME|\$\{HOME\}|\$USERPROFILE|\$\{USERPROFILE\})(?=[\\/]|$)(.*)$/;
const CASA_PS = /^(?:(~)|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME)|\$\{env:(?:USERPROFILE|HOME)\})(?=[\\/]|$)(.*)$/i;
function destinoNaCasa(destino, semAspas, estado, ehPowerShell) {
  if (!estado.lerCasa) return null;
  const lido = destino === semAspas ? semAspaParcial(destino) : destino;
  const m = lido === null ? null : (ehPowerShell ? CASA_PS : CASA_BASH).exec(lido);
  if (!m || /[$`]/.test(m[2]) || (m[1] && destino !== semAspas)) return null;
  return path.join(os.homedir(), m[2]);
}
// `"$HOME"/main` e `~/"main"`: a aspa cobre so um pedaco e o shell a tira. Null = o trecho citado e
// literal (`'$HOME'/x`, `"~"/x`, `~"/x"`).
function semAspaParcial(destino) {
  if (/'[^']*[$`][^']*'|^["']+~|^~["']/.test(destino)) return null;
  return destino.replace(/["']/g, "");
}
// `cd`/`pushd` com destino que nao se resolve. Pela casa, o cwd passa a ser o dela. Sem ela (`cd -`,
// `cd $WT`), o shell saiu de la, e o cwd volta a ser o de antes da casa.
function moveSemResolver(destino, semAspas, estado, ehPowerShell) {
  const naCasa = destinoNaCasa(destino, semAspas, estado, ehPowerShell);
  if (naCasa) {
    if (!estado.pelaCasa) estado.antesDaCasa = estado.atual;
    estado.atual = naCasa;
    estado.pelaCasa = estado.usouCasa = true;
  } else if (estado.pelaCasa) {
    estado.atual = estado.antesDaCasa;
    estado.pelaCasa = false;
  }
  estado.incerto = true;
}

// Quantas contrabarras seguidas há logo antes de `pos` (a leitura antiga não marca escape; #752).
function barrasAntesDe(cmd, pos) {
  let n = 0;
  while (pos - n - 1 >= 0 && cmd[pos - n - 1] === "\\") n += 1;
  return n;
}

// O `|` em `i` é o de um `>|` (noclobber): colado num `>` com número par de contrabarras antes.
// Os segmentadores dos gates de `gh` usam a mesma regra, para casar o texto com o desta lib (#752).
function pipeDeNoclobber(cmd, i) {
  return cmd[i] === "|" && cmd[i - 1] === ">" && barrasAntesDe(cmd, i - 1) % 2 === 0;
}
const paraPowerShell = (re) => new RegExp(re.source.split("(?<![\\\\`])").join("(?<!`)"), re.flags);
const MOVEDORES_BASH = { CD, PUSHD, POPD, SET_LOCATION, PUSH_LOCATION, POP_LOCATION };
const MOVEDORES_POWERSHELL = Object.fromEntries(Object.entries(MOVEDORES_BASH).map(([k, re]) => [k, paraPowerShell(re)]));

// Expansao de chaves no INICIO do segmento (#530, D1): `{cd,X} && ...` roda
// `cd X` no bash — a chave expande antes de o comando rodar. So vale sem espaco,
// aspa, `$`, chave, parentese ou barra invertida dentro, com pelo menos uma
// virgula, e com `}` seguido de espaco, separador ou fim. Grupo de verdade
// (`{ cmd; }`) tem espaco logo depois da chave e nao casa.
// Elemento da expansao: sem espaco nem metacaractere, ou um trecho citado sem `$`
// nem crase (`"<P>"`, `'<P>'`). Dentro de aspas o espaco entra: o bash expande
// `{cd,"a b"}` para `cd "a b"` (2a revisao do fluxo). Virgula nunca entra.
const ELEMENTO_DE_CHAVES = `(?:[^\\s'"$\`{}()\\\\;&|<>,]|"[^"$\`,]*"|'[^'$\`,]*')*`;
// `{a,b,...}` com pelo menos uma virgula, sem espaco por dentro, e fechada antes de
// separador ou fim. Grupo de verdade (`{ cmd; }`) tem espaco logo depois da chave.
const EXPANSAO_DE_CHAVES_DE_COMANDO = new RegExp(`^\\{(${ELEMENTO_DE_CHAVES}(?:,${ELEMENTO_DE_CHAVES})+)\\}(?=[\\s;&|]|$)`);
// O que pode vir ANTES da expansao sem ser o comando: atribuicao (`A=1`) e as
// palavras reservadas que o bash pula. Mesmo conjunto que `posicaoDeComando`
// (`tokens-comando.cjs`) pula, sem `time` (wrapper: fica na #552).
const PREFIXO_DE_POSICAO_DE_COMANDO = /^\s*(?:(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s"';&|]*)|!|then|do|else|elif|if|while|until)\s+)*/;
/**
 * Expansao de chaves em posicao de comando (#530, D1) — ponto unico da decisao.
 * So o Bash expande `{a,b}`: no PowerShell `{...}` e bloco de script, nao cria
 * palavras, entao a chave nao vira expansao la. Devolve o match (com `^` no
 * inicio de `texto`) ou null.
 */
function expansaoDeChavesDeComando(texto, ehPowerShell = false) {
  if (ehPowerShell) return null;
  return EXPANSAO_DE_CHAVES_DE_COMANDO.exec(texto);
}
/** `{` na posicao atual (`atual` = o que ja entrou no segmento) conta como posicao de comando? */
function ehPrefixoDePosicaoDeComando(atual) {
  return PREFIXO_DE_POSICAO_DE_COMANDO.exec(atual)[0] === atual;
}
/**
 * Troca a expansao de chaves que esta em posicao de comando do segmento pelas
 * palavras que o bash roda (D1, rodada 3): `A=1 {cd,"X"}` vira `A=1 cd X`.
 * Devolve `{texto}` ou null se nao ha expansao ali.
 */
function expandeChavesDeComandoNoSegmento(seg, ehPowerShell = false) {
  if (ehPowerShell) return null;
  const pre = PREFIXO_DE_POSICAO_DE_COMANDO.exec(seg)[0];
  const m = EXPANSAO_DE_CHAVES_DE_COMANDO.exec(seg.slice(pre.length));
  if (!m) return null;
  // As aspas ficam: `cd "a b"` e uma palavra so, e os regex de movedor leem a forma citada.
  const elementos = m[1].split(",").filter((e) => e !== "" && e !== '""' && e !== "''");
  return { texto: pre + elementos.join(" ") + seg.slice(pre.length + m[0].length) };
}

/**
 * `cmd[i]` abre uma expansao de chaves? Devolve o indice do `}` que a fecha, ou -1.
 *
 * #514 (P2) fez a chave em ARGUMENTO deixar de ser fronteira. #530 (D4) faz o
 * mesmo em POSICAO DE COMANDO: `{cd,X}` expande para `cd X` e nao pode ser
 * cortado em `{`, `cd,X`, `}` — o `cd` que o bash roda ficaria invisivel. Por
 * isso a regra nao olha a posicao: a palavra inteira `{...}` sem espaco, `$`,
 * crase, parentese, operador ou barra invertida, com `,` no nivel dela (ou
 * sequencia `x..y`), e expansao em qualquer lugar. Aspa so entra BALANCEADA, com
 * miolo sem espaco, `$`, crase, parentese ou barra invertida (ver o trecho de
 * aspas no corpo da funcao). Qualquer outra coisa continua fronteira, e portanto
 * incerta.
 *
 * Chaves aninhadas contam pelo nivel: em `{{cd,X},}` a `}` que fecha a palavra
 * e a de fora, e a virgula que conta e a do nivel de fora.
 */
function fimDaExpansaoDeChaves(cmd, i) {
  let prof = 0;
  let virgula = false;
  for (let j = i + 1; j < cmd.length; j += 1) {
    const c = cmd[j];
    // #530 (emenda): aspas BALANCEADAS dentro da palavra de chaves (`{"cd",X}`)
    // expandem como o bash: o miolo entra literal, e a virgula dentro delas nao
    // conta. Miolo com espaco, `$`, crase, parentese ou contrabarra continua
    // recusado (fronteira, portanto incerto), como antes.
    if (c === '"' || c === "'") {
      const k = cmd.indexOf(c, j + 1);
      if (k < 0 || /[\s$`()\\]/.test(cmd.slice(j + 1, k))) return -1;
      j = k;
      continue;
    }
    if (c === "{") { prof += 1; continue; }
    if (c === "}") {
      if (prof > 0) { prof -= 1; continue; }
      const dentro = cmd.slice(i + 1, j);
      if (virgula || /^[A-Za-z0-9]+\.\.[A-Za-z0-9]+(\.\.-?\d+)?$/.test(dentro)) return j;
      return -1;
    }
    if (c === "," && prof === 0) { virgula = true; continue; }
    if (/[\s'"$`(){};|&<>\\]/.test(c)) return -1;
  }
  return -1;
}

// Dialeto do texto de dentro de um wrapper de string (#736, D3 da zerar-issues-18).
// Só quando quem chamou é bash: o desempacotador (`desempacotarWrapperDeString`)
// tira as aspas pelas regras do bash, então o texto de dentro só é fiel quando a
// linha de fora é bash. Aí `bash -c`/`eval` seguem o bash, `pwsh -Command`/`iex`/`&`
// o PowerShell, e o resto (`cmd /c`, nome desconhecido) a leitura sem escape de
// antes do #736. Com o PowerShell por fora, o texto vem desaspado pelo bash
// (`'a''b'` vira `ab`, não `a'b`) e ler escape nele esconderia o que a leitura
// antiga via (`bash -c 'echo \''; git add -A'`): fica a leitura sem escape.
const WRAPPER_BASH = new Set(["bash", "sh", "zsh", "ksh", "dash", "ash", "eval"]);
const WRAPPER_POWERSHELL = new Set(["pwsh", "powershell", "iex", "invoke-expression", "&"]);
function dialetoDoWrapper(nome, dialetoDeFora) {
  if (dialetoDeFora !== "bash") return "sem-escape";
  const n = String(nome || "").replace(/^.*[\\/]/, "").toLowerCase().replace(/\.exe$/, "");
  if (WRAPPER_BASH.has(n)) return "bash";
  if (WRAPPER_POWERSHELL.has(n)) return "powershell";
  return "sem-escape";
}

/**
 * Continuação de linha como o dialeto lê (#736, D1 e D2 da zerar-issues-18):
 * no bash, contrabarra ímpar + quebra some fora de aspas e em aspas duplas; no
 * PowerShell, a crase + quebra. Não junta dentro de aspas simples, de `$'...'`
 * (bash) nem de comentário: ali a contrabarra é literal e a quebra fecha o
 * comentário (`echo hi #x\` + quebra + `git add -A` roda o `git`). O texto
 * fora das continuações sai intacto, para os segmentos continuarem casando por
 * texto com os de `gate-fechar-issue.cjs`.
 *
 * É também o único lugar que decide o que é comentário, trecho neutro e começo
 * de `$'`: devolve `classe`, uma `CLASSE` por caractere de `texto` (a quebra que
 * fecha o comentário de linha fica fora), e o segmentador só obedece.
 * Revisão de segurança do commit 8ffea4b2: `#` dentro de crase ou de `${...}`
 * não abre comentário que passe do fechamento (`` echo `echo #`; git add -A ``,
 * `echo ${x:-a #}; git add -A`), `#` colado a `)` está no meio da palavra
 * (`echo $(true)#; git add -A`), e no PowerShell `<# ... #>` fecha no `#>`, não
 * na quebra (`echo <# x #>; git add -A`). Nos quatro o shell roda o `git`.
 */
// Classe de cada caractere do texto colapsado, para o segmentador.
const CLASSE = { normal: 0, comentario: 1, neutro: 2, ansi: 3 };

function colapsaContinuacaoDoDialeto(cmd, dialeto) {
  const esc = dialeto === "powershell" ? "`" : "\\";
  let saida = "", aspa = null, dolares = 0, incerto = false;
  // Aninhamento de `${`, crase e `$(` em pilha, na ordem em que abriram: o `#`
  // obedece ao mais interno (revisão de segurança do commit 6f2abe19).
  const pilha = [];
  const topo = () => pilha[pilha.length - 1];
  // Dentro de crase o bash acha a crase de fechamento antes de olhar `$(` e `${`:
  // ela fecha tudo o que abriu depois da crase aberta (`` `echo $(echo # `; x ``
  // roda o `x`; revisão de segurança do commit 8a5bdc2c).
  const fechaCrase = () => { const k = pilha.lastIndexOf("`"); if (k >= 0) { pilha.length = k; return true; } return false; };
  const alternaCrase = () => { if (!fechaCrase()) pilha.push("`"); };
  const classe = [];
  const emite = (s, k = CLASSE.normal) => {
    saida += s;
    for (let j = 0; j < s.length; j += 1) classe.push(k);
  };
  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];
    // `$` seguidos sem escape antes deste caractere: `$$` é o PID, então o `$`
    // de `$${` ou `$$'` fecha o par e não abre `${` nem `$'` (revisão de
    // segurança do commit a0b55385).
    const dolaresAntes = dolares;
    dolares = 0;
    if (aspa === "#" || aspa === "#?") {
      if (c === "\n") { aspa = null; emite(c); continue; }
      if (aspa === "#?" && c === "`" && dialeto === "bash") alternaCrase();
      if (aspa === "#?" && c === "}" && topo() === "{") pilha.pop();
      emite(c, aspa === "#" ? CLASSE.comentario : CLASSE.neutro);
      continue;
    }
    if (aspa === "#`") {
      // comentário dentro de crase: o bash o fecha na crase sem escape, que fecha a
      // substituição; crase com contrabarra antes é literal ali dentro
      if (c === "\\" && i + 1 < cmd.length) { emite(c + cmd[i + 1], CLASSE.comentario); i += 1; continue; }
      if (c === "`") { aspa = null; fechaCrase(); emite(c); continue; }
      if (c === "\n") { aspa = null; incerto = true; emite(c); continue; }
      emite(c, CLASSE.comentario);
      continue;
    }
    if (aspa === "<#") {
      if (c === "#" && cmd[i + 1] === ">") { emite("#>", CLASSE.comentario); i += 1; aspa = null; } else emite(c, CLASSE.comentario);
      continue;
    }
    if (aspa === "'") { if (c === "'") aspa = null; emite(c); continue; }
    if (aspa === "$'") {
      if (c === "\\" && i + 1 < cmd.length) { emite(c + cmd[i + 1]); i += 1; continue; }
      if (c === "'") aspa = null;
      emite(c);
      continue;
    }
    if (c === esc && i + 1 < cmd.length) {
      const prox = cmd[i + 1];
      if (prox === "\n") { i += 1; continue; }
      if (prox === "\r" && cmd[i + 2] === "\n") { i += 2; continue; }
      emite(c + prox);
      i += 1;
      continue;
    }
    if (aspa === '"') { if (c === '"') aspa = null; emite(c); continue; }
    const dolarLivre = dolaresAntes % 2 === 0;
    if (c === '"' || c === "'") aspa = c;
    else if (c === "$" && cmd[i + 1] === "'" && dialeto === "bash" && dolarLivre) {
      aspa = "$'";
      emite("$", CLASSE.ansi);
      emite("'");
      i += 1;
      continue;
    }
    else if (c === "$" && cmd[i + 1] === "{" && dolarLivre) { pilha.push("{"); emite("${"); i += 1; continue; }
    // `$((` e `((` são aritmética: o `#` dentro é literal (revisão do fluxo, achado 3).
    else if (c === "$" && cmd[i + 1] === "(" && cmd[i + 2] === "(" && dolarLivre) { pilha.push("(("); emite("$(("); i += 2; continue; }
    else if (c === "(" && cmd[i + 1] === "(" && dialeto === "bash" && abreComentario(saida, esc)) { pilha.push("(("); emite("(("); i += 1; continue; }
    else if (c === ")" && cmd[i + 1] === ")" && topo() === "((") { pilha.pop(); emite("))"); i += 1; continue; }
    else if (c === "$" && cmd[i + 1] === "(" && dolarLivre) { pilha.push("("); emite("$("); i += 1; continue; }
    else if (c === "}" && topo() === "{") pilha.pop();
    else if (c === ")" && topo() === "(") pilha.pop();
    else if (c === "`" && dialeto === "bash") alternaCrase();
    // `<#` só abre comentário de bloco no começo de token (revisão do fluxo, achado 4)
    else if (c === "<" && cmd[i + 1] === "#" && dialeto === "powershell" && abreComentario(saida, esc)) { aspa = "<#"; emite("<#", CLASSE.comentario); i += 1; continue; }
    else if (c === "#" && !incerto && (topo() === "{" || topo() === "((")) {
      // dentro de `${...}` o `#` é literal: não abre nada, e a aspa segue contando
    }
    else if (c === "#" && abreComentario(saida, esc)) {
      // Leitura exata enquanto crase e `${` fecham na mesma linha: dentro de crase o
      // comentário fecha na crase; fora, na quebra. Quando uma quebra chega com
      // crase ou `${` abertos (construção em várias linhas, ou crase solta num
      // corpo de heredoc executado), a leitura pode ter errado o fechamento: dali
      // em diante o `#` deixa o resto da linha NEUTRO (aspa não conta, a fronteira
      // separa) e o comando sai `incerto`, para quem deduz o cwd não confiar num
      // `cd` que pode ser texto entre aspas (revisões de segurança dos commits
      // a0b55385 e bcd7e602).
      if (incerto) { aspa = "#?"; emite(c, CLASSE.neutro); continue; }
      // crase em qualquer nível manda: o comentário fecha na próxima crase sem escape
      aspa = pilha.includes("`") ? "#`" : "#";
      if (pilha.length > 1) incerto = true;
      emite(c, CLASSE.comentario);
      continue;
    }
    if (c === "\n" && pilha.length > 0) incerto = true;
    emite(c);
    if (c === "$") dolares = dolaresAntes + 1;
  }
  return { texto: saida, classe, incerto };
}

// `#` abre comentário no começo de palavra: começo do texto, ou depois de
// espaço, `;`, `&`, `|` ou `(` que não foi escapado. `a#b`, `$#`, `${#x}`, `=#`,
// `$(x)#` e `<(x)#` não abrem. Depois de `<` e `>` também não: o bash recusa a
// linha (`echo a >#x`), e na dúvida a leitura que separa é a que não esconde.
function abreComentario(antes, esc) {
  if (antes === "") return true;
  // O espaço depende do dialeto (revisão do fluxo, achado 2, medido em 2026-11-25):
  // no bash é só espaço, tab e quebra (CR, NBSP e BOM são letra); no PowerShell é o
  // \s do JavaScript mais U+0085, menos o BOM (NBSP, FF, VT, U+2003 e U+3000 contam).
  const ch = antes[antes.length - 1];
  const c0 = ch.charCodeAt(0);
  const psEspaco = (/\s/.test(ch) || c0 === 0x85) && c0 !== 0xfeff;
  const espaco = esc === "`" ? psEspaco : /[ \t\n]/.test(ch);
  if (!espaco && !/[;&|(]/.test(ch)) return false;
  // Corrida ímpar do caractere de escape antes do delimitador: ele foi escapado.
  let k = antes.length - 2, n = 0;
  while (k >= 0 && antes[k] === esc) { n += 1; k -= 1; }
  return n % 2 === 0;
}

/**
 * Quebra a linha de comando em segmentos respeitando aspas.
 *
 * Similares a `tokensComAspas`, mas opera sobre separadores de comando
 * (`;`, `&&`, `||`, `|`) em vez de espaçamento de tokens.
 * Aspas simples e duplas protegem separadores do inside.
 *
 * #736 (zerar-issues-18): lê escape, `$'...'` e comentário como o dialeto
 * (`opcoes.dialeto`: "bash", "powershell" ou "sem-escape"; sem ele, "powershell" com
 * `ehPowerShell` e "bash" sem). No bash, contrabarra escapa o caractere seguinte
 * fora de aspas e em aspas duplas, e `$'...'` é aspa em que a contrabarra escapa
 * a própria aspa; no PowerShell, a crase faz o papel da contrabarra e `$'` não é
 * aspa. Nos dois, `#` em começo de palavra abre comentário até a quebra, e aspa
 * dentro dele não conta. Antes, `echo $'\' <<'A''` + quebra + `git add -A` e
 * `echo hi # don't` + quebra + `git add -A` liam uma aspa aberta e engoliam a
 * linha de baixo, que o shell executa. O "sem-escape" mantém a leitura antiga, sem
 * escape nem comentário. O texto de cada segmento continua um trecho do comando:
 * só a fronteira muda.
 */
// Leitura forçada (D4): `lib/duas-leituras.cjs` roda o gate de novo com a leitura
// antiga ("sem-escape" em toda chamada), que é a da base de antes do #736. O gate
// barra se qualquer das duas barrar.
let leituraAntiga = false;
function definirLeituraAntiga(ligada) { leituraAntiga = ligada === true; }
// Quem chama com o PowerShell ligado onde a base chamava sem ele (os gates de staging
// e de mensagem de commit, desde a D3) consulta isto para chamar como a base na
// leitura antiga (terceira volta do revisor do fluxo, achado 1).
function emLeituraAntiga() { return leituraAntiga; }
// Roda `fn` com a leitura antiga e devolve o resultado. Para os gates fora da D4
// (`gate-fechar-issue`, `gate-subagente-sem-gh`, `gate-publicacao-destino`): eles
// segmentam a linha com o próprio segmentador, o da base, e buscam o cwd de cada
// segmento no mapa de `cwdPorSegmento`; o mapa tem de sair da mesma leitura. Com a
// nova, `<# x #>; cd X` no PowerShell lia o `#>` como comentário do bash e perdia o
// `cd` (quarta volta do revisor do fluxo, achado 1).
function comLeituraAntiga(fn) {
  const antes = leituraAntiga;
  leituraAntiga = true;
  try { return fn(); } finally { leituraAntiga = antes; }
}

function segmentosComAspas(cmd, ehPowerShell = false, opcoes = {}) {
  const dialeto = leituraAntiga ? "sem-escape" : (opcoes.dialeto || (ehPowerShell ? "powershell" : "bash"));
  // "sem-escape": a leitura de antes do #736 (continuação do bash, sem escape nem comentário).
  const leEscape = dialeto !== "sem-escape";
  const esc = dialeto === "powershell" ? "`" : "\\";
  // Tarefa 13 (#309, revisao 2): o colapso de continuacao de linha vem antes da
  // segmentacao, como em `segmentosParaGate` (gate-fechar-issue.cjs), para os
  // segmentos casarem por TEXTO (ver docblock de `cwdDoSegmento` la).
  // O colapso é quem decide o que é comentário, trecho neutro e começo de `$'`;
  // aqui só se obedece a `classe`, para as duas leituras não divergirem.
  let classe = [], leituraIncerta = false;
  if (leEscape) ({ texto: cmd, classe, incerto: leituraIncerta } = colapsaContinuacaoDoDialeto(String(cmd), dialeto));
  else cmd = colapsaContinuacaoDeLinhaNoTopo(cmd);
  const segmentos = [];
  const fins = [];
  let atual = "", aspa = null;
  // Posição do último `)` ou `}` que virou segmento (o `&` só fecha o grupo colado a ele).
  let fimDoGrupo = -1;
  // Posições que o escape tornou literais (`\>` antes de `|` é pipeline; `\\>|` não).
  const escapados = new Set();
  // A linha veio do PowerShell (no dialeto ou só na ferramenta, quando a leitura antiga segmenta
  // como o bash): ali `} & x` é o call operator, nunca segundo plano (revisor do fluxo, volta 3).
  const doPowerShell = ehPowerShell || opcoes.ferramentaPowerShell === true;
  // #752: os gates de `gh` pedem o `>|` lido como redirecionamento também na leitura antiga (fora do PowerShell).
  const noclobber = leEscape || (opcoes.noclobber === true && !doPowerShell);

  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];

    if (!leEscape) {
      // sem leitura de escape: direto para a cadeia de aspas e fronteiras abaixo
    } else if (classe[i] === CLASSE.comentario) {
      // comentário: nem aspa nem fronteira
      atual += c;
      continue;
    } else if (classe[i] === CLASSE.neutro && (c === '"' || c === "'" || c === esc || c === "$")) {
      // trecho neutro: aspa e escape não contam; fronteira segue pela cadeia abaixo
      atual += c;
      continue;
    } else if (aspa === "$'") {
      if (c === "\\" && i + 1 < cmd.length) { atual += c + cmd[i + 1]; i += 1; continue; }
      if (c === "'") aspa = null;
      atual += c;
      continue;
    } else if (c === esc && aspa !== "'" && i + 1 < cmd.length) {
      atual += c + cmd[i + 1];
      escapados.add(i + 1);
      i += 1;
      continue;
    } else if (!aspa && classe[i] === CLASSE.ansi) {
      aspa = "$'";
      atual += "$'";
      i += 1;
      continue;
    }

    if (aspa) {
      // Dentro de aspas: só sair da aspa ou adicionar caractere
      if (c === aspa) {
        aspa = null;
      }
      atual += c;
    } else if (c === '"' || c === "'") {
      // Entrar em aspa
      aspa = c;
      atual += c;
    } else if (noclobber && c === '|' && cmd[i - 1] === '>' && !escapados.has(i - 1) && (leEscape || barrasAntesDe(cmd, i - 1) % 2 === 0)) {
      // `>|` (noclobber) é redirecionamento: o `|` não separa, e a palavra seguinte é o arquivo
      // (`echo a >| cd M` grava em `cd`). `\>|` é um `>` literal seguido de pipeline
      // (revisor do fluxo, voltas 1 e 2, e revisão de segurança do commit 123a5dfb).
      // A leitura antiga continua cortando ali, como a base: `>|git add -A` barra (D4).
      atual += c;
    } else if (i + 1 < cmd.length && OPERADORES_DE_DOIS.has(c + cmd[i + 1])) {
      // `|&` (#309, achado 1, revisao 2): fronteira de DOIS caracteres — o
      // `&` NAO pode sobrar como primeiro token do segmento seguinte, senao
      // tira `bash -c "..."` da posicao de comando. Ver `OPERADORES_DE_DOIS`
      // em `tokens-comando.cjs`.
      if (atual.trim()) {
        segmentos.push(atual);
        fins.push("|");
      }
      i++;
      atual = "";
    } else if ((i + 1 < cmd.length || c === ';') && (
      // O `;` que fecha a linha também separa: em `git add -A;` ele ficava colado na opção, e o gate não a reconhecia.
      (c === '&' && cmd[i + 1] === '&') ||
      (c === '|' && cmd[i + 1] === '|') ||
      c === ';' ||
      c === '|' ||
      c === '\n'
    )) {
      // Separador encontrado fora de aspas
      if (atual.trim()) {
        segmentos.push(atual);
        fins.push(
          // O `|` de `>|` só chega aqui na leitura antiga, e ali não é pipeline (revisor, volta 1).
          // Com a opção `noclobber` (#752), só chega o de `\>|`, que é pipeline como no bash.
          (c === '&' && cmd[i + 1] === '&') || (c === '|' && cmd[i + 1] === '|') ? "e"
            : c === '|' && !(cmd[i - 1] === '>' && !escapados.has(i - 1) && !(noclobber && !leEscape)) ? "|" : ";",
        );
      }
      // Pula o separador (um ou dois caracteres)
      if (c === '&' && cmd[i + 1] === '&') i++;
      else if (c === '|' && cmd[i + 1] === '|') i++;
      atual = "";
    } else if (
      c === '&' &&
      cmd[i + 1] !== '&' &&
      cmd[i + 1] !== '>' &&
      cmd[i - 1] !== '>' &&
      cmd[i - 1] !== '<' &&
      cmd[i - 1] !== '|' &&
      (atual.trim() !== '' || (!doPowerShell && fechaGrupo(segmentos, cmd, fimDoGrupo, i)))
    ) {
      // `&` simples (job em background) tambem separa (K1) — exceto colado
      // em `&&` (branco acima), `&>`, ou depois de `>`/`<`/`|` (`>&`, `<&`,
      // `|&`), que sao operador de redirecionamento/pipe, nao separador.
      //
      // R18 (auditor, 16a revisao, lote 3, 2026-09-04): so separa quando ha
      // algo ANTES do `&` no segmento corrente (`atual.trim() !== ''`) — um
      // job em background sempre tem um comando pra colocar em background.
      // `&` SOZINHO no inicio do segmento (nada acumulado ainda, so
      // whitespace) e o call operator do PowerShell (`& x.ps1`), nao
      // separador: sem esta guarda, `desempacotarWrapperDeString` nunca via
      // o `&` — ele ja tinha sido comido aqui, ANTES do desempacotador
      // rodar, e o novo caso PowerShell do achado nunca disparava.
      if (atual.trim()) {
        segmentos.push(atual);
        fins.push("&");
      } else {
        // `{ ...; } &` e `(...) &` (revisor do fluxo, volta 1): o `&` fecha o grupo que
        // acabou de virar segmento, em vez de grudar no comando seguinte.
        fins[fins.length - 1] = "&";
      }
      atual = "";
    } else if (c === "{" && ehPrefixoDePosicaoDeComando(atual) && expansaoDeChavesDeComando(cmd.slice(i), ehPowerShell)) {
      // #530 (D1): `{cd,X}` em posicao de comando e expansao (o bash roda
      // `cd X`), nao grupo. Posicao de comando: segmento vazio, ou so atribuicao
      // e palavra reservada antes (`A=1 {cd,X}`, `then {cd,X}`, `! {cd,X}`). A
      // palavra inteira fica no segmento, para `resolverMovedor` expandir; antes a
      // chave virava fronteira e o `cd` saia partido em `cd,X`, sem reconhecimento.
      const m = expansaoDeChavesDeComando(cmd.slice(i), ehPowerShell);
      atual += m[0];
      i += m[0].length - 1;
    } else if (c === "{" && !ehPowerShell && fimDaExpansaoDeChaves(cmd, i) !== -1) {
      // #514 (P2) e #530 (D4): `a/{b,c}/d` e `{cd,X}` sao expansao de chaves,
      // em argumento ou em posicao de comando — a palavra inteira fica no
      // segmento, sem virar fronteira.
      const fim = fimDaExpansaoDeChaves(cmd, i);
      atual += cmd.slice(i, fim + 1);
      i = fim;
    } else if (c === "(" || c === ")" || c === "{" || c === "}") {
      // Rodada 19 (lote 3): `{`/`}`/`(`/`)` FORA de aspas viram fronteira de
      // segmento — sem isto, `&{git checkout main}` (call operator do
      // PowerShell colado ao scriptblock, sem espaco) ficava tudo num
      // segmento so, "&{git checkout main}", com "&" grudado em "{" e em
      // "git": nem o `&` batia como call operator nem "git" como comando.
      //
      // O caractere vira seu PROPRIO segmento de UM caractere — nao e
      // DESCARTADO, ao contrario do que `segmentosParaGate` faz em
      // `gate-fechar-issue.cjs` (que pode se dar ao luxo de descartar
      // porque so quer achar um `gh` escondido). Aqui `contemSubshellOuGrupo`
      // depende do caractere aparecer no TEXTO do segmento (`^\s*[({]` no
      // comeco, ou `)` em qualquer posicao) para marcar a travessia INCERTA
      // em `(cd <principal> && codex exec --yolo)` — descartar o caractere
      // quebraria essa deteccao (caso (j) de testa-cwd-efetivo.sh, e o teste
      // do subshell/CLI de testa-gate-worktree.sh). Como `estado.incerto`
      // nunca volta a `false` depois de marcado (ver `resolverMovedor`), o
      // segmento-de-um-caractere sozinho ja basta para contaminar o restante
      // da travessia da mesma forma que contaminava antes, grudado.
      if (atual.trim()) {
        segmentos.push(atual);
        fins.push(";");
      }
      segmentos.push(c);
      if (c === ")" || c === "}") fimDoGrupo = i;
      fins.push(";");
      atual = "";
    } else {
      atual += c;
    }
  }

  if (atual.trim()) {
    segmentos.push(atual);
    fins.push(";");
  }
  // #746 (D1): o separador que fechou cada segmento: "|" pipeline, "&" segundo plano, "e"
  // `&&`/`||`, ";" o resto (`;`, quebra de linha, parêntese, chave, fim da linha). Fora da
  // enumeração, para quem compara a lista de segmentos não ver diferença.
  Object.defineProperty(segmentos, "fins", { value: fins, enumerable: false });

  // Aspa aberta no fim, ou separador escapado no alvo de redirecionamento: esta
  // leitura pode juntar texto que o shell separa. Não há remendo aqui: quem cobre é
  // a leitura antiga, que o gate roda também (`lib/duas-leituras.cjs`, D4).

  // Leitura incerta de crase ou `${` (ver `colapsaContinuacaoDoDialeto`): quem deduz
  // cwd pelos segmentos trata a linha como incerta.
  if (leituraIncerta) segmentos.incerto = true;
  return segmentos;
}

/**
 * O segmento tem subshell ou grupo `(...)`/`{...}`?
 *
 * `(cd /principal && codex exec --yolo)` de dentro do worktree: o split por
 * `&&` quebra em `(cd /principal ` e ` codex exec --yolo)` — nenhum dos dois
 * comeca com `cd` puro, entao o `CD` regex nunca casa e o `cd` do subshell
 * passa batido, sem marcar incerto. O `cd` de dentro de `(...)` NAO PERSISTE
 * para fora dele quando o shell roda de verdade — mas dentro do subshell ele
 * vale para os comandos ali, que e exatamente o perigo. Sem tentar "resolver"
 * o subshell (isso exigiria parsear a arvore inteira), a unica leitura segura
 * e marcar o resultado INCERTO.
 *
 * Duas condicoes, cada uma suficiente:
 *   - o segmento COMECA com `(` ou `{` (abre subshell ou grupo);
 *   - o segmento contem `(` ou `)` fora de aspas que nao seja abertura `$(`
 *     de substituicao de comando (essa ja cai no `/[$\`]/` de cima).
 */
function contemSubshellOuGrupo(seg) {
  // #530 (D4): `{cd,X}` no comeco e expansao de chaves (`cd X`), nao grupo —
  // so `(`, ou `{` que nao fecha uma expansao, marcam o segmento.
  const primeiro = seg.search(/\S/);
  if (primeiro >= 0 && seg[primeiro] === "(") return true;
  if (primeiro >= 0 && seg[primeiro] === "{" && fimDaExpansaoDeChaves(seg, primeiro) === -1) return true;
  let aspa = null;
  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    if (aspa) {
      if (c === aspa) aspa = null;
      continue;
    }
    if (c === '"' || c === "'") { aspa = c; continue; }
    if (c === "(" && seg[i - 1] !== "$") return true;
    if (c === ")") return true;
  }
  return false;
}

/**
 * Extrai o ÚLTIMO diretório de `-C` num segmento de git.
 *
 * Se múltiplos `-C` aparecem, git usa o último. Exemplo:
 * `git -C /a -C /b commit` → usa `/b`.
 */
function extrairUltimoDirGit(seg) {
  // Encontra todas as ocorrências de -C ou --work-tree, menos com letra colada antes: em
  // `git commit -F /tmp/x-Cab/m` o `-C` é pedaço do nome da pasta. Qualquer outro
  // caractere na frente ainda conta, porque pode sumir antes de o git ler (aspa, inclusive a
  // tipográfica do PowerShell, escape, `${X}-C`, `$(x)-C`, `<##>-C`). Nome de variável
  // também conta (`git $X-C dir`), e membro de literal no PowerShell (`git ''.x-C dir`).
  // O `(?=` vem antes para o `(?<=` só andar para trás onde há `-C`, não a cada letra.
  const regex = /(?=-C|--work-tree)(?:(?<![\w./\-\u00C0-\u024F])|(?<=\$[^\s/\\$-]+)|(?<=["'\u2018-\u201E)}]\.[\w.]+))(?:-C|--work-tree(?:=|(?=\s)))\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g;
  let ultima = null;
  let match;

  while ((match = regex.exec(seg)) !== null) {
    ultima = match[1] || match[2] || match[3];
  }

  return ultima;
}

// Argumentos globais do git que levam o valor no token seguinte.
const GLOBAL_COM_VALOR = new Set(["-c", "--git-dir", "--namespace", "--exec-path", "--super-prefix", "--config-env", "--attr-source"]);

/** `b` a partir de `a`, como os `-C` seguidos do git: cada um parte do anterior. */
function juntaDir(a, b) {
  const dir = normalizarMsys(b);
  if (a === null || path.isAbsolute(dir) || /[$`]/.test(dir)) return dir;
  return /[$`]/.test(a) ? a : path.join(a, dir);
}

/**
 * #860: a pasta em que o git deste segmento roda, pelos argumentos globais dele (os de antes do
 * subcomando), com os `-C` compostos. `git commit -C HEAD` reusa uma mensagem e `-m "x -C y"` é
 * texto: nenhum dos dois é pasta. null = a pasta do shell. Argumento que o shell ainda troca antes de
 * o git ler (`$X-C`, `''.x-C`) não se lê assim, e a procura por `-C` no texto responde. Com aspa ou
 * espaço escapado antes do subcomando também: os argumentos saem cortados em outro lugar.
 */
function dirDoGit(seg) {
  const escape = seg.search(/\\["'\s]/);
  const toks = tokensComAspas(escape < 0 ? seg : seg.slice(0, escape));
  const pos = posicaoDeComando(toks);
  if (pos === null || !ehComando(toks[pos], "git", true)) return extrairUltimoDirGit(seg);
  let dir = null;
  for (let i = pos + 1; i < toks.length; i += 1) {
    const v = toks[i].v;
    if (/^[a-z][\w-]*$/i.test(v)) return escape >= 0 && i === toks.length - 1 ? extrairUltimoDirGit(seg) : dir;
    if (!/^-[\w-]*(?:=|$)/.test(v)) return extrairUltimoDirGit(seg);
    if (v === "-C" || v === "--work-tree") {
      i += 1;
      if (toks[i] && toks[i].v) dir = juntaDir(dir, toks[i].v);
    } else if (v.startsWith("--work-tree=")) {
      if (v.length > 12) dir = juntaDir(dir, v.slice(12));
    } else if (GLOBAL_COM_VALOR.has(v)) i += 1;
  }
  return escape < 0 ? dir : extrairUltimoDirGit(seg);
}

/**
 * O COMANDO deste segmento (na posição de comando, pulando wrappers como
 * `env`/`sudo`/`time`) é `git`?
 *
 * K2 do auditor (rodada 6, lote 3, 2026-09-03): a checagem antiga era
 * `seg.includes("git")` — substring no texto cru do segmento. Isso casava
 * "git" dentro de "gitignore" CITADO como argumento de outro comando
 * (`grep -rn -C 3 "gitignore" .`), e o `-C 3` do grep (contexto de linhas,
 * nada a ver com git) virava o cwd efetivo do segmento. Usa a MESMA noção
 * de posição de comando que `procuraCLI` (gate-worktree.cjs) já usa para
 * achar CLI que escreve, via `lib/tokens-comando.cjs` — em vez de
 * reimplementar.
 */
function comandoEhGit(seg) {
  const toks = tokensComAspas(seg);
  const i = posicaoDeComando(toks);
  if (i === null) return false;
  // `true`: `i` VEM de `posicaoDeComando`, entao `"git" -C x add -A` conta
  // (rodada 20, lote 3) — fora da posicao de comando o token citado segue fora.
  return ehComando(toks[i], "git", true);
}

/**
 * Tira os redirecionamentos FORA de aspas do segmento, para o movedor casar o
 * `cd`/`pushd`/`popd` que vem com eles: `cd X > /dev/null`, `cd X 2>/dev/null`,
 * `>/dev/null cd X`, `2>&1 cd X` (#530, emenda). Redirecionamento nao muda o
 * cwd; o destino dele continua sendo lido por `alvosBashEscrita` no segmento
 * cru. Numero colado a palavra (`dir2>x`) nao e descritor: fica como texto.
 */
function semRedirecionamentos(seg) {
  let saida = "";
  let aspa = null;
  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    if (aspa) {
      if (c === aspa) aspa = null;
      saida += c;
      continue;
    }
    if (c === "\\") { saida += seg.slice(i, i + 2); i += 1; continue; }
    if (c === '"' || c === "'") { aspa = c; saida += c; continue; }
    // `>& arquivo` (revisor do fluxo, volta 2): o `&` sem número é a forma antiga de `&>`, e o
    // destino é a palavra seguinte.
    const m = /^(?:\d+|&)?(?:>\||>>?|<<?<?)(?:&(?:\d+|-)?)?/.exec(seg.slice(i));
    const ehDescritor = /^\d/.test(m ? m[0] : "");
    if (!m || (ehDescritor && i > 0 && !/[\s;&|()]/.test(seg[i - 1]))) {
      saida += c;
      continue;
    }
    i += m[0].length - 1;
    // `>&1` / `2>&-` nao tem destino: o `&N` ja e o fim do operador.
    if (!/&(?:\d+|-)$/.test(m[0])) {
      let k = i + 1;
      while (k < seg.length && /\s/.test(seg[k])) k += 1;
      if (seg[k] === '"' || seg[k] === "'") {
        const fecha = seg.indexOf(seg[k], k + 1);
        k = fecha < 0 ? seg.length : fecha + 1;
      } else {
        while (k < seg.length && !/[\s;&|()<>]/.test(seg[k])) k += 1;
      }
      i = k - 1;
    }
    saida += " ";
  }
  return saida;
}

/**
 * Remove, do INÍCIO do segmento, prefixos que só mudam COMO o comando
 * seguinte é resolvido sem criar processo novo (`command`/`builtin`,
 * repetidos ou combinados) e uma barra invertida colada no NOME do comando
 * (`\cd`, `\pushd`, `\popd`). Devolve o segmento "normalizado" para casar
 * com `CD`/`PUSHD`/`POPD`.
 *
 * P5 (rodada 8, lote 3, 2026-09-04): `CD`/`PUSHD` só casavam no INÍCIO puro
 * do segmento (`cd X`) — `\cd X`, `command cd X`, `builtin cd X` passavam
 * batido, o cwd efetivo ficava desatualizado, e o gate liberava um
 * commit/escrita que de verdade rodava no lugar errado.
 *
 * `sudo cd X` fica de fora DE PROPÓSITO: sudo cria um processo novo, um
 * `cd` "dentro" dele nunca muda o cwd do shell que chamou — não entra nesta
 * lista, e o efeito (não casar `CD`/`PUSHD`/`POPD`) é o correto.
 */
function semPrefixoSintaticoDeBuiltin(seg) {
  let s = seg;
  // #530 (D4): tira os prefixos sintaticos sem normalizar o comando. Palavra
  // de prefixo com aspa ou escape (`"builtin" X`, `\builtin X`) sai tambem:
  // so ela e lida como o bash, para ver se e command/builtin/eval. Atribuicao
  // e palavra reservada com aspa NAO saem (`'then' X` e `'A=1' X` sao
  // comandos). A palavra de comando seguinte fica crua: quem a normaliza e o
  // `normalizarComando` de quem chama, que tambem avisa o estouro de chaves.
  for (let n = 0; n < 64; n += 1) {
    const m = PREFIXO_SINTATICO_DE_BUILTIN.exec(s);
    if (m) { s = s.slice(m[0].length); continue; }
    const p = /^(\s*)(\S+)/.exec(s);
    if (!p) break;
    if (!/^(?:command|builtin|eval)$/.test(normalizarComando(p[2]).seg)) break;
    s = s.slice(p[0].length);
  }
  return s.replace(BARRA_NO_NOME_DO_MOVEDOR, "$1$2");
}

/**
 * Normaliza caminho em forma MSYS (`/c/...`) para forma Windows (`C:/...`).
 *
 * Git Bash/MSYS2 traduz `C:\` para `/c/` na hora de montar o comando; `path.resolve`
 * do Node no Windows nao entende essa forma e produz uma quimera (`<atual>\c\Users\...`)
 * que nunca existe em disco — o `cd` virava INCERTO por caminho MAL RESOLVIDO, nao por
 * incerteza real, e o gate barrava commit legitimo no scratchpad chamando o worktree
 * linkado de "principal" (#289).
 *
 * Essa traducao MSYS só existe no Git Bash sobre Windows — fora de `win32` o caminho
 * `/c/...` já é um caminho absoluto de verdade (Linux/macOS), e convertê-lo pra
 * `c:/...` fabricaria um caminho que nunca existiu (D11).
 *
 * Só a forma `/<letra>` ou `/<letra>/resto` no INÍCIO do caminho conta — qualquer outra
 * coisa (caminho relativo, `/tmp` sem letra de unidade, `~`, etc.) volta como veio.
 *
 * @param {string} caminho
 * @param {string} [plataforma] - `process.platform` por padrão; parametrizável para teste.
 */
function normalizarMsys(caminho, plataforma = process.platform) {
  if (plataforma !== "win32") return caminho;
  const m = /^\/([A-Za-z])(\/.*|$)/.exec(caminho);
  if (!m) return caminho;
  return `${m[1]}:${m[2] || "/"}`;
}

// #743 (zerar-issues-20, D1/D2): `cd`/`pushd` com opcao antes do destino. O shell segue
// algumas opcoes com certeza (o destino e o mesmo de `cd M`, e o mapa sai igual) e outras
// nao: o resultado depende da plataforma ou do parametro, e o movedor fica INCERTO.
// Medido no main 41165e1e (tabela do design). So o PowerShell le `-L`/`-Pat` como prefixo
// de `-LiteralPath`/`-Path`; no bash o `cd` aceita so `-L`, `-P`, `-e` e `--`.
const OPCAO_CD_BASH = /^-[LPe]+$/;
const ehParametroDeCaminho = (n) => (n.length >= 1 && "literalpath".startsWith(n)) || (n.length >= 3 && "path".startsWith(n));
const NOME_COM_OPCAO = /^(\s*)(cd|pushd|Set-Location|sl|chdir|Push-Location)(\s+)/i;
const NOME_SO_POWERSHELL = /^(Set-Location|sl|chdir|Push-Location)$/i;
// Primeira volta do revisor do fluxo: o bash so separa palavra com espaco e tab (NBSP, FF e
// VT colam na palavra, e `cd -P<NBSP>M` falha com rc 2); o PowerShell separa com qualquer
// branco. E no PowerShell o travessao tambem abre parametro (`cd –L M` move), como em
// `gate-worktree.cjs`.
const PALAVRA_BASH = /^[^ \t]+/;
const BRANCO_BASH = /^[ \t]+/;
const PALAVRA_PS = /^\S+/;
const BRANCO_PS = /^\s+/;
const TRAVESSAO_PS = /^[–—―]/;
const SO_ESPACO_TAB = /^[ \t]+$/;
const BRANCO_QUE_O_BASH_NAO_CONTA = /[^\S \t\n]/;
/**
 * Tira as palavras de opcao entre o nome do movedor e o destino. Devolve `{ seg, incerto }`:
 * `seg` e o movedor sem opcao, e `incerto` marca opcao que o shell nao segue como a
 * versao sem ela. Sem destino, devolve o `seg` original intacto (`cd -P`, `pushd --`).
 */
function semOpcoesDoMovedor(seg, ehPowerShell) {
  const m = seg.match(NOME_COM_OPCAO);
  if (!m) return { seg, incerto: false };
  const nome = m[2];
  const ehPs = ehPowerShell || NOME_SO_POWERSHELL.test(nome);
  // No bash, `CD` e `Pushd` nao sao o `cd`/`pushd`: ficam como estao.
  if (!ehPs && nome !== nome.toLowerCase()) return { seg, incerto: false };
  // Segunda volta do revisor do fluxo: no bash so espaco e tab separam o nome da opcao
  // (`cd<NBSP>-P M` e comando inexistente, rc 127, e o shell fica).
  if (!ehPs && !SO_ESPACO_TAB.test(m[3])) return { seg, incerto: false };
  const minusc = nome.toLowerCase();
  const PALAVRA = ehPs ? PALAVRA_PS : PALAVRA_BASH;
  const BRANCO = ehPs ? BRANCO_PS : BRANCO_BASH;
  const lerPalavra = (r) => { const w = r.match(PALAVRA); return w ? (ehPs ? w[0].replace(TRAVESSAO_PS, "-") : w[0]) : null; };
  let resto = seg.slice(m[0].length);
  let incerto = false;
  let valorDoParametro = null;
  let caminhos = 0;
  for (;;) {
    const p = resto.match(PALAVRA);
    if (!p) break;
    const palavra = lerPalavra(resto);
    if (!palavra.startsWith("-")) break;
    const depois = resto.slice(p[0].length);
    if (palavra === "--") {
      resto = depois.replace(BRANCO, "");
      // Segunda volta do revisor do fluxo: `cd -- -- M` e `cd -P -- -x M` sao argumento
      // a mais (o bash e o PowerShell recusam e ficam). O segmento volta intacto, como na base.
      // Revisao de seguranca automatica do commit ea10bfd0: com UMA palavra so depois do
      // `--` (`cd -P -- -x`), ela e o destino (`-x` e um diretorio, e o bash move): o
      // movedor segue com esse destino e fica INCERTO, nunca o cwd de antes com certeza.
      const seguinte = lerPalavra(resto);
      if (seguinte !== null && seguinte.startsWith("-")) {
        const temOutra = /\S/.test(resto.slice(seguinte.length).replace(/^\s+#[\s\S]*$/, ""));
        if (temOutra) return { seg, incerto: false };
        return { seg: m[1] + nome + " " + resto, incerto: true };
      }
      if (caminhos > 0) incerto = true;
      break;
    }
    if (ehPs) {
      const q = palavra.match(/^-([^:]*)(?::([\s\S]*))?$/);
      if (!ehParametroDeCaminho(q[1].toLowerCase())) incerto = true;
      else {
        // Segunda volta do revisor do fluxo: o PowerShell recusa o parametro de caminho
        // repetido ou combinado (`cd -L -L M`, `cd -L -Pat M`) e fica onde estava.
        caminhos += 1;
        if (caminhos > 1) incerto = true;
        if (q[2]) { valorDoParametro = q[2] + depois; resto = ""; break; }
      }
    } else if (minusc !== "cd" || !OPCAO_CD_BASH.test(palavra)) {
      incerto = true;
    }
    resto = depois.replace(BRANCO, "");
  }
  // Primeira volta do revisor do fluxo: comentario depois das opcoes nao e destino
  // (`cd -P # c` vai para o home). O segmento volta intacto, com o incerto da base.
  if (valorDoParametro === null && resto.startsWith("#")) return { seg, incerto: false };
  const destino = valorDoParametro !== null ? valorDoParametro : resto;
  if (destino === "") return { seg, incerto: false };
  return { seg: m[1] + nome + " " + destino, incerto };
}

/** `pushd` com estas palavras falha com certeza: mais de uma pasta, ou uma que não é pasta. */
function pushdFalha(palavras, estado) {
  if (estado.incerto || palavras.some((p) => /[$`*?[{~]/.test(p) || p === "-")) return false;
  if (palavras.length > 1) return true;
  const caminho = normalizarMsys(palavras[0]);
  // `/tmp` do Git Bash não se resolve daqui.
  if (process.platform === "win32" && /^[\\/]/.test(caminho)) return false;
  try { return !fs.statSync(path.resolve(estado.atual, caminho)).isDirectory(); } catch { return true; }
}

// Número da pilha. O bash lê o que vem depois do primeiro sinal com `legal_number`, que aceita outro sinal e espaços:
// `++0` é `+0`, `-+1` é `-1`, e `+-1` é negativo e falha (#897).
const NUMERO_DA_PILHA = /^[-+]\s*[-+]?\d+\s*$/;
// Um argumento de `popd` ou `pushd`.
const PALAVRA_DA_PILHA = /[ \t]+(?:"([^"]+)"|'([^']+)'|([^\s;&|#"'][^\s;&|]*))/y;
/**
 * A pilha de pastas como o bash 5.2 a trata (#887), só para quem pede (`estado.pilhaExata`). `-n` mexe na pilha e
 * não na pasta; `popd +N` conta do alto (0 é a pasta atual) e `popd -N` do fundo; `pushd` sozinho troca a pasta
 * com o alto e `pushd +N` gira a pilha, com ou sem pasta depois; com dois números vale o último. Depois de `--` nada
 * é opção: o `popd` ignora o resto e o `pushd` o lê como pasta. Devolve false quando o segmento não é da
 * pilha ou é `pushd X`, que `resolverMovedor` já segue.
 */
function mexeNaPilha(seg, estado) {
  const m = /^\s*(?:(popd)|pushd)(?=[ \t]|$)/.exec(seg);
  if (!m) return false;
  const palavras = [];
  let fim = m[0].length;
  for (;;) {
    PALAVRA_DA_PILHA.lastIndex = fim;
    const p = PALAVRA_DA_PILHA.exec(seg);
    if (!p) break;
    palavras.push(p[1] || p[2] || p[3]);
    fim = PALAVRA_DA_PILHA.lastIndex;
  }
  if (!/^[ \t]*(?:[ \t]#.*)?$/.test(seg.slice(fim))) return false;
  let i = 0;
  while (i < palavras.length && (palavras[i] === "-n" || NUMERO_DA_PILHA.test(palavras[i]))) i += 1;
  const opcoes = palavras.slice(0, i);
  const separador = palavras[i] === "--";
  const resto = palavras.slice(separador ? i + 1 : i);
  const semMover = opcoes.includes("-n");
  const numero = opcoes.filter((o) => o !== "-n").pop();
  // Sem `--`, o `popd` falha com qualquer palavra e o `pushd` com opção que não conhece. O `pushd` falha também se
  // um dos números, mesmo o que não vale, é negativo ou passa do fundo da pilha. Com número ele ignora a pasta; com
  // `-n`, empilha a primeira sem conferir.
  const passa = (o) => o !== "-n" && !(Number(o.slice(1)) >= 0 && Number(o.slice(1)) <= estado.pilhaPushd.length);
  let falha = (!separador && resto.length > 0 && (Boolean(m[1]) || /^[-+]./.test(resto[0]))) || (!m[1] && opcoes.some(passa));
  const destino = !m[1] && !numero && resto[0];
  if (!falha && destino && !semMover) {
    if (!pushdFalha(resto, estado)) return false;
    falha = true;
  }
  if (falha) {
    estado.movimento = { tipo: m[1] ? "popd" : "pushd", soPilha: true };
    return true;
  }
  const pilha = estado.pilhaPushd;
  const n = pilha.length;
  const conta = numero ? Number(numero.slice(1)) : 0;
  const doAlto = numero && numero[0] === "-" ? n - conta : conta;
  // Cada mudança anota como se desfaz: ver `isoladorDeTrechos`.
  const anota = (volta) => { if (estado.diarioPilha) estado.diarioPilha.push(volta); };
  let vai = null;
  if (m[1]) {
    if (n > 0 && doAlto >= 0 && doAlto <= n) {
      const onde = doAlto === 0 ? n - 1 : n - doAlto;
      const [tirada] = pilha.splice(onde, 1);
      anota(() => estado.pilhaPushd.splice(onde, 0, tirada));
      if (doAlto === 0 && !semMover) vai = tirada;
    }
  } else if (destino) {
    pilha.push(destino);
    anota(null);
  } else if (n > 0 && (numero || !semMover)) {
    const giro = numero ? doAlto : 1;
    // Sem número é troca: só a pasta atual e o alto da pilha giram.
    const roda = numero ? [estado.atual, ...[...pilha].reverse()] : [estado.atual, pilha[n - 1]];
    const nova = [...roda.slice(giro), ...roda.slice(0, giro)];
    estado.pilhaPushd = [...(numero ? [] : pilha.slice(0, n - 1)), ...nova.slice(1).reverse()];
    anota(() => { estado.pilhaPushd = pilha; });
    if (!semMover) vai = nova[0];
  }
  estado.movimento = { tipo: m[1] ? "popd" : "pushd", soPilha: vai === null };
  if (vai === null) return true;
  if (/[$`]/.test(vai) || /^[~-]/.test(vai)) { estado.incerto = true; return true; }
  estado.atual = path.resolve(estado.atual, normalizarMsys(vai));
  if (!fs.existsSync(estado.atual)) estado.incerto = true;
  return true;
}

/**
 * Reconhece `cd`, `pushd`, `popd` e `env -C`/`--chdir=` num ÚNICO segmento, e
 * aplica o efeito ao `estado` da travessia (mutado in-place).
 *
 * ÚNICO lugar que sabe reconhecer estes quatro movedores de diretório —
 * nasceu da emenda do auditor à rodada 5 (lote 3, 2026-09-03): `alvosBash` e
 * `alvosBashEscrita`, em `gate-worktree.cjs`, só reconheciam `cd` (via
 * `seg.match(CD)` cru) e `git -C`, então `pushd <principal> && git commit`
 * e `env -C <principal> git commit` — o A2 do auditor aplicado ao caminho
 * mais crítico (commit/checkout/reset/merge no principal) — passavam com
 * exit 0. `cwdPorSegmento` já reconhecia os quatro só para o ramo de CLI do
 * `gate-worktree.cjs` e para `gate-staging-total.cjs`; agora os TRÊS
 * consumidores chamam este helper, em vez de cada um ter sua própria lista
 * (parcial) de movedores.
 *
 * `soMovedor: true` (cd/pushd/popd) — a regex é ANCORADA de ponta a ponta:
 * o segmento INTEIRO é o comando de mudança de diretório, nunca há outro
 * comando colado no mesmo segmento. Quem chama pode pular a checagem de
 * comando/verbo neste segmento e ir para o próximo.
 *
 * `soMovedor: false` para `env -C` (e para um segmento comum): `env -C X` é
 * um PREFIXO — o comando de verdade (git, CLI) vem depois, no MESMO
 * segmento (`env -C /principal git commit -m x`), e o cwd devolvido aqui
 * (o alvo do `-C`) é só para ESTE comando — não persiste em `estado.atual`
 * para os segmentos seguintes.
 *
 * @param {string} seg
 * @param {{atual: string, incerto: boolean, pilhaPushd: string[], estouro: boolean}} estado
 * @returns {{cwd: string, incerto: boolean, soMovedor: boolean}}
 */
function resolverMovedor(segCru, estado, ehPowerShell = false) {
  // D1 (#530): `{cd,X}` no inicio vira `cd X` antes de qualquer teste abaixo.
  // Os regex de movedor e `contemSubshellOuGrupo` veem o comando que o bash roda.
  const exp = expandeChavesDeComandoNoSegmento(segCru, ehPowerShell);
  const seg = exp ? exp.texto : segCru;
  const MOV = ehPowerShell ? MOVEDORES_POWERSHELL : MOVEDORES_BASH;
  // O movimento lido neste segmento, para `rastreadorDePastas` (#877).
  estado.movimento = null;
  // `command cd X`, `builtin cd X`, `\cd X` (P5): o comando de verdade que
  // MUDA o cwd do shell continua sendo `cd`/`pushd`/`popd` — so casa contra
  // o segmento NORMALIZADO (prefixo sintatico removido, barra do nome
  // tirada). `sudo cd X` fica de fora (a normalizacao nao mexe nele).
  // #530 (D4): a primeira palavra e lida como o bash (aspa, escape, ANSI-C e
  // expansao de chaves). Estouro do teto barra por quem chama (`estouro`).
  // #530 (emenda): o redirecionamento sai antes (`>/dev/null cd X`, `2>&1 cd X`)
  // e depois (`cd X 2>/dev/null`), porque o bash o le fora do comando.
  const normalizado = normalizarComando(semPrefixoSintaticoDeBuiltin(semRedirecionamentos(seg)));
  if (normalizado.estouro) estado.estouro = true;
  // Terceira volta do revisor do fluxo: no bash, branco que nao e espaco, tab ou quebra
  // (NBSP, FF, VT, CR, U+2003...) em QUALQUER ponto do segmento cru faz o shell ler outra
  // coisa, e as regex de movedor (`\s`) o aceitam. Sem tirar as opcoes, o segmento fica
  // como a base o lia: a entrega nao piora a base por construcao nessa familia.
  // #746 (D3): o branco dentro do comentário não conta, porque o bash não lê o comentário.
  const iComentarioCru = inicioDoComentarioCru(segCru, ehPowerShell);
  const brancoDoBash = !ehPowerShell &&
    BRANCO_QUE_O_BASH_NAO_CONTA.test(iComentarioCru >= 0 ? segCru.slice(0, iComentarioCru) : segCru);
  const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);
  const segMovedor = brancoDoBash ? normalizado.seg : op.seg;
  // #736 (zerar-issues-19, terceira volta do revisor do fluxo): linha so de comentario
  // nao e codigo. Na leitura nova o segmentador sabe onde o comentario comeca, entao o
  // segmento que abre com `#` e a linha inteira: `# nota (x)` nao marca subshell. Na
  // antiga o `;` pode ter cortado ali (`# (a); cd W`), e ela segue como antes.
  if (!leituraAntiga && /^\s*#/.test(seg)) return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
  // #736 (zerar-issues-19, segunda e terceira voltas do revisor do fluxo): o comentario
  // que a regex do movedor aceitou nao e codigo. `cd X # (x)` movia e marcava INCERTO
  // pelo `(` do comentario; o staging usa o cwd do evento no incerto, e o `git add -A`
  // de baixo era julgado onde o shell nao esta. O comentario sai do segmento NORMALIZADO
  // (`command cd X # (x)`, `cd X 2>&1 # (x)`) e e cortado do cru pelo texto dele.
  let segSemComentario = seg;
  let movedorComComentario = false;
  for (const re of Object.values(MOV)) {
    const m = segMovedor.match(re);
    const coment = m && m[m.length - 1];
    if (coment) {
      movedorComComentario = true;
      // Sem o inicio no cru, o segmento fica inteiro: o incerto de hoje, nunca um corte
      // que esconda codigo.
      const i = inicioDoComentarioCru(seg, ehPowerShell);
      if (i >= 0) segSemComentario = seg.slice(0, i);
      break;
    }
  }
  // Subshell/grupo: o `cd` de dentro dele nao persiste pra fora, mas vale
  // para os comandos dentro — a unica leitura segura e marcar INCERTO,
  // sem tentar decidir o resto deste segmento por ele.
  if (contemSubshellOuGrupo(segSemComentario)) estado.incerto = true;
  if (estado.pilhaExata && !ehPowerShell && !brancoDoBash && mexeNaPilha(normalizado.seg, estado)) {
    // Num ramo que pode não rodar, ou com o comentário que a leitura antiga corta no `;`, segue incerto.
    if (/^\s*(?:then|else|elif|do)\s/.test(seg) || (leituraAntiga && seg.includes("#"))) estado.incerto = true;
    return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
  }
  if (op.incerto) estado.incerto = true;
  const { CD, PUSHD, POPD, SET_LOCATION, PUSH_LOCATION, POP_LOCATION } = MOV;
  // #736 (zerar-issues-19, segunda volta do revisor do fluxo): a leitura antiga nao sabe
  // de comentario e corta no `;` de dentro dele (`pushd b #! ; popd` vira dois movedores,
  // e o cwd saia certo e errado). Movedor com comentario, nela, e INCERTO.
  const comentarioNaLeituraAntiga = leituraAntiga && (movedorComComentario ||
    Object.values(MOV).some((re) => { const m = segMovedor.match(re); return Boolean(m && m[m.length - 1]); }));
  if (comentarioNaLeituraAntiga) estado.incerto = true;
  // `then cd X`, `else cd X`, `do cd X`: o `cd` esta num ramo/corpo que pode nao
  // rodar (`if false; then cd <wt>; fi; echo x > f` no principal escreve no
  // principal). Movedor sim, mas INCERTO — nunca certeza (security review do #530).
  const condicional = /^\s*(?:then|else|elif|do)\s/.test(seg);
  if (condicional && segMovedor !== seg && (PUSHD.test(segMovedor) || PUSH_LOCATION.test(segMovedor) ||
      POPD.test(segMovedor) || POP_LOCATION.test(segMovedor) || CD.test(segMovedor) || SET_LOCATION.test(segMovedor))) {
    estado.incerto = true;
  }

  // `pushd X` / `Push-Location X` (PowerShell, R3) — muda o cwd corrente
  // igual `cd X`, guardando o de antes.
  const pd = segMovedor.match(PUSHD) || segMovedor.match(PUSH_LOCATION);
  if (pd) {
    const destino = pd[1] || pd[2] || pd[3];
    estado.movimento = {
      tipo: "pushd", destino, semAspas: pd[3], literal: pd[2] !== undefined,
      soPilha: !ehPowerShell && /^\s*pushd\s+-n\s/.test(normalizado.seg),
    };
    estado.pilhaPushd.push(estado.atual);
    if (estado.diarioPilha) estado.diarioPilha.push(null);
    if (destinoComBarraNoFim(destino, pd[3], ehPowerShell || estado.daFerramentaPowerShell === true)) estado.incerto = true;
    // S1: qualquer valor capturado que comece com `-` e flag nao reconhecida
    // (ou o proprio regex "escorregando" pra alternativa posicional) — nunca
    // um destino de verdade. Incerto, nao cwd fabricado.
    if (/[$`]/.test(destino) || /^~/.test(destino) || /^-/.test(destino)) {
      moveSemResolver(destino, pd[3], estado, ehPowerShell || estado.daFerramentaPowerShell === true);
    } else {
      const alvo = path.resolve(estado.atual, destino);
      estado.atual = alvo;
      // S1: destino que nao existe em disco no momento da analise nunca sai
      // como certeza — pode ser criado no mesmo comando (`mkdir x && cd x`)
      // ou ser lixo/erro de parsing; ambos os casos pedem conservadorismo.
      if (!fs.existsSync(alvo)) estado.incerto = true;
    }
    return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
  }

  // `popd` / `Pop-Location` (PowerShell, R3) — volta ao cwd de antes do
  // ultimo `pushd`/`Push-Location`. Pilha vazia (nenhum visto NESTA linha)
  // significa que o destino de verdade depende de um estado de shell que
  // este parser nao enxerga — INCERTO, nunca "supõe que nada mudou".
  if (POPD.test(segMovedor) || POP_LOCATION.test(segMovedor)) {
    // `popd -n` só mexe na pilha: o shell fica onde está (#877).
    estado.movimento = { tipo: "popd", soPilha: /^\s*popd\s+-n/.test(segMovedor) };
    if (estado.pilhaPushd.length) {
      estado.atual = estado.pilhaPushd.pop();
      if (estado.diarioPilha) estado.diarioPilha.push(estado.atual);
    } else {
      estado.incerto = true;
    }
    return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
  }

  // `cd` isolado num segmento, ou `Set-Location`/`sl`/`chdir` (PowerShell, R3)
  const cd = segMovedor.match(CD) || segMovedor.match(SET_LOCATION);
  if (cd) {
    const destino = cd[1] || cd[2] || cd[3];
    estado.movimento = { tipo: "cd", destino, semAspas: cd[3], literal: cd[2] !== undefined };
    // `cd -`, `cd ~`, `$VAR`, `$(...)`: não dá para resolver aqui sem executar.
    //
    // O `~` só é expansão de home no COMEÇO (`~`, `~/x`, `~fulano/x`). Até
    // 2026-08-17 este teste era /[$`~]/, que casava com o til em QUALQUER
    // posição — caminho do Windows tem til no meio (formato 8.3). O efeito
    // era o pior possível para um gate: `cd <worktree> && git commit` num
    // caminho 8.3 virava INCERTO, o conservadorismo somava o cwd principal
    // aos alvos, e o gate BARRAVA um commit perfeitamente legítimo dentro
    // do worktree. Achado pelo CI (Issue #16): a bateria ficou vermelha lá
    // e verde aqui. `$` e crase continuam valendo em qualquer posição —
    // são expansão mesmo.
    // S1: `destino === "-"` fica coberto por `/^-/` — qualquer coisa que
    // comece com `-` e flag nao reconhecida ou escorregao de parsing, nunca
    // destino de verdade.
    if (/[$`]/.test(destino) || /^~/.test(destino) || /^-/.test(destino)) {
      moveSemResolver(destino, cd[3], estado, ehPowerShell || estado.daFerramentaPowerShell === true);
      return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
    }
    if (destinoComBarraNoFim(destino, cd[3], ehPowerShell || estado.daFerramentaPowerShell === true)) estado.incerto = true;
    const alvo = path.resolve(estado.atual, normalizarMsys(destino));
    estado.atual = alvo;
    // S1: destino resolvido que nao existe em disco nunca sai como certeza.
    if (!fs.existsSync(alvo)) estado.incerto = true;
    return { cwd: estado.atual, incerto: estado.incerto, soMovedor: true };
  }

  // #736 (zerar-issues-19): sem o dialeto (`ehPowerShell` falso por omissao, como o
  // `gate-fechar-issue` chama tambem pela ferramenta PowerShell), `X\ #c` move no
  // PowerShell e nao no bash. So a leitura do PowerShell casar e sinal de que nao da
  // para saber qual vale: INCERTO, nunca o cwd de antes com certeza.
  if (!ehPowerShell) {
    const P = MOVEDORES_POWERSHELL;
    if ([P.CD, P.PUSHD, P.SET_LOCATION, P.PUSH_LOCATION].some((re) => re.test(segMovedor))) {
      estado.incerto = true;
      return { cwd: estado.atual, incerto: true, soMovedor: true };
    }
  }

  // `env -C <dir> <cmd>` / `env --chdir=<dir> <cmd>` (GNU coreutils) — muda
  // o cwd SO deste comando, nunca do shell: nao mexe em `estado.atual`, que
  // continua valendo para os segmentos seguintes. NAO e `soMovedor`: o
  // resto do segmento (o comando de verdade) ainda precisa ser avaliado por
  // quem chamou.
  //
  // R1 (rodada 9, lote 3, 2026-09-04): antes disto a extracao era um regex
  // fixo, que so casava `-C`/`--chdir=` na posicao logo apos `env`
  // (pulando so `NOME=valor` antes) — `env -u OneDrive --chdir=X cmd` nao
  // casava, porque `-u OneDrive` vinha na frente. Agora usa a MESMA tabela
  // de flags de `posicaoDeComando` (`tokens-comando.cjs`), que ja sabe
  // andar por qualquer ordem de `-u X`, `-i`, `NOME=v`, `-C dir`,
  // `--chdir=dir`, `--chdir dir` para achar a posicao de comando de
  // `procuraCLI` — em vez de reimplementar, so pede pra ela CAPTURAR o
  // valor de `-C`/`--chdir` que encontrar no caminho.
  // #530 (D4): sobre a palavra normalizada, para `{env,-C,X,git}` achar o -C.
  const toksEnv = tokensComAspas(segMovedor);
  if (toksEnv.length && !toksEnv[0].q && toksEnv[0].v === "env") {
    const captura = {};
    posicaoDeComando(toksEnv, captura);
    if (captura.chdir !== undefined) {
      const destino = captura.chdir;
      if (/[$`]/.test(destino) || /^~/.test(destino) || destino === "-") {
        return { cwd: estado.atual, incerto: true, soMovedor: false };
      }
      return { cwd: path.resolve(estado.atual, destino), incerto: estado.incerto, soMovedor: false };
    }
  }

  return { cwd: estado.atual, incerto: estado.incerto, soMovedor: false };
}

/**
 * Resolve o diretório efetivo onde CADA SEGMENTO do comando roda, seguindo
 * `cd`, `pushd`/`popd`, `env -C` (via `resolverMovedor`) e `git -C`.
 *
 * Nasceu do H1 (rodada 5, lote 3, 2026-09-03): `resolverCwdEfetivo` só
 * devolvia o cwd FINAL da linha inteira, e quem decidia por ele julgava a
 * operação pelo cwd de onde a linha TERMINA, não de onde ela RODOU —
 * `codex exec --yolo && cd <worktree>` rodado no repo principal tem o
 * `codex` rodando no principal, mas o cwd final (depois do `cd`) é o
 * worktree, e o gate liberava lendo o lugar errado. Mesmo defeito em
 * `git add -A && cd <worktree>` no `gate-staging-total.cjs`.
 *
 * H2 (mesma rodada): `pushd <dir>` move como `cd <dir>` (e empilha o cwd de
 * antes para o `popd` desfazer); `popd` sem `pushd` correspondente nesta
 * mesma linha não dá pra resolver — INCERTO; `env -C <dir> <cmd>` muda o cwd
 * só DAQUELE comando, sem persistir para os segmentos seguintes. Nenhum dos
 * três era modelado: ficavam com `incerto=false` e o cwd inicial, liberando
 * o comando de verdade.
 *
 * A traversia percorre o comando mantendo o diretório corrente, sem escolher
 * um único alvo: isso permitiria `cd /worktree && git -C /repo-principal commit`
 * passar batido. `cd` que não resolve (variável, subshell, `cd -`) marca a
 * decisão como INCERTA, e conservadorismo somaria o cwd inicial.
 *
 * Aud3 (lacuna, baixa, rodada 5): flags de diretório da PRÓPRIA CLI alvo
 * (`codex --cwd X`, `gemini -C X`, `algumacli --directory X`) não são
 * modeladas — cada CLI tem sua própria sintaxe, e não há lista fechada de
 * flags de diretório por CLI. Registrado aqui, não coberto.
 *
 * @param {string} comando - Linha de comando shell, potencialmente com `;`, `&&`, etc.
 * @param {string} cwdInicial - Diretório inicial (antes do comando rodar).
 * `opcoes.pilhaExata` (#887) segue a pilha do `pushd` como o bash (`mexeNaPilha`) e põe em cada item
 * `movimentos`: quantas vezes a linha mudou de pasta até ali.
 *
 * @returns {Array<{seg: string, cwd: string, incerto: boolean, estouro: boolean, movimentos?: number}>} Um item por
 *   segmento, na ordem em que aparecem no comando.
 */
function cwdPorSegmento(comando, cwdInicial, ehPowerShellDado, opcoes = {}) {
  // #746 (D1): dialeto dado é booleano. Ausente, a linha pode ter vindo da ferramenta
  // PowerShell (o `gate-fechar-issue` e o `gate-subagente-sem-gh` chamam assim).
  const dialetoConhecido = typeof ehPowerShellDado === "boolean";
  const ehPowerShell = ehPowerShellDado === true;
  const segmentos = segmentosComAspas(comando, ehPowerShell, { ferramentaPowerShell: opcoes.ferramentaPowerShell === true, noclobber: opcoes.noclobber === true });
  // `estouro` (#530, D5): a linha inteira estourou o teto de expansao de chaves
  // em alguma palavra de comando. Fica verdadeiro a partir do segmento que
  // estourou, e quem chama barra.
  // `ferramentaPowerShell` (revisor do fluxo, voltas 1 e 2): quem segmenta como bash na leitura
  // antiga mas veio da ferramenta PowerShell diz que ali o pipeline move e a barra no fim do
  // destino não escapa nada.
  const daFerramentaPowerShell = ehPowerShell || opcoes.ferramentaPowerShell === true;
  const estado = { atual: cwdInicial, incerto: segmentos.incerto === true, pilhaPushd: [], estouro: false, daFerramentaPowerShell };
  if (opcoes.pilhaExata) estado.pilhaExata = !daFerramentaPowerShell;
  let movimentos = 0;
  const resultado = [];
  const iso = isoladorDeTrechos(segmentos, estado, daFerramentaPowerShell, dialetoConhecido);
  for (let k = 0; k < segmentos.length; k++) {
    iso.antes(k);
    resultado.push(cwdDeUmSegmento(segmentos[k], estado, ehPowerShell));
    if (opcoes.pilhaExata) {
      if (estado.movimento && !estado.movimento.soPilha) movimentos += 1;
      resultado[k].movimentos = movimentos;
    }
    iso.depois(k);
  }
  return resultado;
}

/**
 * #746 (D1): a lista em segundo plano e cada elemento de pipeline rodam num subshell. Quem
 * percorre os segmentos com `resolverMovedor` chama `antes(k)` e `depois(k)` em volta de cada
 * um, e o estado (`atual` e `pilhaPushd`) volta ao de antes no fim do trecho isolado.
 * `incerto` e `estouro` ficam como estão. Sem o dialeto (`dialetoConhecido` falso), o `cd`
 * de pipeline marca incerto, porque no PowerShell ele move.
 *
 * @param {string[] & {fins?: string[]}} segmentos - a saída de `segmentosComAspas`
 * @param {{atual: string, incerto: boolean, pilhaPushd: string[]}} estado
 * @param {boolean} ehPowerShell
 * @param {boolean} [dialetoConhecido]
 * @returns {{antes: (k: number) => void, depois: (k: number) => void}}
 */
function isoladorDeTrechos(segmentos, estado, ehPowerShell, dialetoConhecido = true) {
  const trechos = trechosIsolados(segmentos.fins || [], segmentos.length, ehPowerShell);
  // A pilha não se copia a cada trecho (custo quadrático com centenas de `pushd` e pipes,
  // revisor do fluxo, volta 3): `resolverMovedor` anota cada push (null) e cada pop (o valor
  // tirado) no diário, e `devolver` desfaz só o que veio depois da marca.
  if (!estado.diarioPilha) estado.diarioPilha = [];
  const diario = estado.diarioPilha;
  const guardar = () => ({ atual: estado.atual, marca: diario.length });
  const devolver = (g) => {
    while (diario.length > g.marca) {
      const tirado = diario.pop();
      if (tirado === null) estado.pilhaPushd.pop();
      else if (typeof tirado === "function") tirado();
      else estado.pilhaPushd.push(tirado);
    }
    estado.atual = g.atual;
  };
  let lista = null, pipe = null;
  return {
    antes(k) {
      if (trechos[k].abreLista) lista = guardar();
      pipe = trechos[k].pipe ? guardar() : null;
    },
    depois(k) {
      if (pipe) {
        // `path.resolve` dos dois lados: o cwd do chamador pode vir com `/` (`cd . | cat`).
        // O `path.resolve` só quando o texto mudou: com o cwd fundo, ele custa a cada pipe.
        const moveu = diario.length > pipe.marca ||
          (estado.atual !== pipe.atual && path.resolve(estado.atual) !== path.resolve(pipe.atual));
        devolver(pipe);
        if (moveu && !dialetoConhecido) estado.incerto = true;
        pipe = null;
      }
      if (trechos[k].fechaLista && lista) {
        devolver(lista);
        lista = null;
      }
    },
  };
}

/**
 * #746 (D1): para cada segmento, se ele é elemento de pipeline (só no bash: no PowerShell o
 * pipeline roda no mesmo runspace e move) e se abre ou fecha uma lista em segundo plano (o
 * `&` pega a lista E/OU inteira, desde a última fronteira `;`, quebra de linha ou `&`).
 *
 * @param {string[]} fins - separador que fechou cada segmento (ver `segmentosComAspas`)
 * @param {number} n - quantidade de segmentos
 * @param {boolean} ehPowerShell
 * @returns {{pipe: boolean, abreLista: boolean, fechaLista: boolean}[]}
 */
function trechosIsolados(fins, n, ehPowerShell) {
  const trechos = Array.from({ length: n }, () => ({ pipe: false, abreLista: false, fechaLista: false }));
  let inicio = 0;
  for (let k = 0; k < n; k++) {
    if (!ehPowerShell && (fins[k] === "|" || (k > 0 && fins[k - 1] === "|"))) trechos[k].pipe = true;
    if (fins[k] === "&") {
      trechos[inicio].abreLista = true;
      trechos[k].fechaLista = true;
    }
    if (fins[k] !== "e" && fins[k] !== "|") inicio = k + 1;
  }
  return trechos;
}

/** O cwd de um segmento, com o efeito dele no `estado` (o corpo de antes do laço). */
function cwdDeUmSegmento(seg, estado, ehPowerShell) {
  const mov = resolverMovedor(seg, estado, ehPowerShell);
  if (mov.soMovedor) {
    return { seg, cwd: mov.cwd, incerto: mov.incerto, estouro: estado.estouro };
  }

  // `git -C <dir>` — o argumento de `-C` vence o cwd do shell (o de `env -C`
  // incluso, se houver: `mov.cwd` já é o alvo do `env -C` deste segmento).
  // Vários se compõem (`dirDoGit`). `comandoEhGit` (K2): só lê o `-C`
  // quando o COMANDO do segmento é `git` de verdade, nunca por substring.
  // #530 (D4): `{git,-C,X,commit}` expande para `git -C X commit`; o git e o
  // -C saem da palavra normalizada. Um git de caminho Windows sem aspas
  // (`C:\Git\cmd\git.exe -C X status`) e lido cru: a normalizacao apaga as barras,
  // o git deixa de ser reconhecido e o `-C` se perde (rodada 3, achado 3).
  const segGit = comandoEhGit(seg) ? seg : normalizarComando(seg).seg;
  if (comandoEhGit(segGit)) {
    const p = dirDoGit(segGit);
    if (p) {
      // `-C` com variável: não dá para resolver — ESTE segmento fica INCERTO. Os seguintes não: o
      // `-C` não move o shell (#860, `git -C "$X" add a; git add b`).
      if (/[$`]/.test(p)) {
        return { seg, cwd: estado.atual, cwdDoShell: mov.cwd, incerto: true, incertoDoShell: estado.incerto, estouro: estado.estouro };
      }
      // O caminho de `-C` é o cwd efetivo DESTE segmento — NÃO persiste
      // em `estado.atual` para os segmentos seguintes (K2, item b):
      // `git -C X status && codex exec` roda o `codex` no cwd do shell,
      // nunca em X.
      const cwdSegmento = path.resolve(mov.cwd, p);
      // `cwdDoShell` e o diretorio sem o `-C`, para quem resolve o `-C` por conta propria (#846).
      return { seg, cwd: cwdSegmento, cwdDoShell: mov.cwd, incerto: estado.incerto, estouro: estado.estouro };
    }
  }

  return { seg, cwd: mov.cwd, incerto: mov.incerto, estouro: estado.estouro };
}

/**
 * Wrapper de compatibilidade com o formato anterior: só o cwd e a incerteza
 * do ÚLTIMO segmento da linha. Consumidor que precisa do cwd de um segmento
 * ESPECÍFICO (onde a operação de verdade aparece, não onde a linha termina)
 * usa `cwdPorSegmento` direto — foi exatamente essa troca que resolveu o H1.
 *
 * @param {string} comando - Linha de comando shell, potencialmente com `;`, `&&`, etc.
 * @param {string} cwdInicial - Diretório inicial (antes do comando rodar).
 * @returns {{cwd: string, incerto: boolean}} O diretório efetivo e se há incerteza.
 */
function resolverCwdEfetivo(comando, cwdInicial) {
  const porSegmento = cwdPorSegmento(comando, cwdInicial);
  if (!porSegmento.length) return { cwd: cwdInicial, incerto: false };
  const ultimo = porSegmento[porSegmento.length - 1];
  return { cwd: ultimo.cwd, incerto: ultimo.incerto };
}

/**
 * Conferência de confinamento: o toplevel lido DE DENTRO de `dir` bate com `dir`?
 *
 * `git -C <dir-sem-.git> status --porcelain` responde pelo pai com exit 0,
 * mascarando a falta de `.git` próprio. Decisão D4 (design 2026-09-03):
 * qualquer `git -C <dir>` é conferido, rodando `git rev-parse --show-toplevel`
 * DE DENTRO de `<dir>` (nunca `git -C` de fora), e comparando por `realpath` se
 * o toplevel devolvido é o próprio `dir`.
 *
 * @param {string} dir - Diretório a conferir.
 * @returns {{ok: boolean, toplevel: string|null}} Se confinado e o toplevel lido.
 */
function toplevelConfinado(dir) {
  try {
    const toplevelRaw = execFileSync(caminhoExecutavel("git"), ["rev-parse", "--show-toplevel"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    if (!toplevelRaw) return { ok: false, toplevel: null };

    // Comparação por `realpath` (native), nunca `path.resolve` + `startsWith`
    const dirReal = fs.realpathSync.native(dir);
    const toplevelReal = fs.realpathSync.native(toplevelRaw);

    return {
      ok: dirReal === toplevelReal,
      toplevel: toplevelRaw,
    };
  } catch {
    return { ok: false, toplevel: null };
  }
}

// Exports também as constantes para que alvosBash e alvosBashEscrita as importem,
// evitando duplicação de regex.
const MAX_PASTAS = 16;
// O que pode vir antes do comando no segmento do bash (#877): palavra de bloco, `f()`, `case x in`, `(` e `{ `.
const ANTES_DO_COMANDO = /^\s*(?:(case)\s+\S.*?\sin(?=\s|$)|(then|do|else|elif|if|while|until|for|select|!|time(?:\s+-p)?)(?=\s|$)|(?:function\s+([\w-]+)(?:\s*\(\s*\))?|([\w-]+)\s*\(\s*\))|(\()|(\{)(?=\s|$))/s;
const ROTULO_DE_CASE = /^(?!esac\b)\(?[^()]*\)/;
const POPD_COM_NUMERO = /^\s*popd\s+["']?([-+]\d+)["']?\s*$/;
const VOLTA_AO_ANTERIOR = /^(?:-|\$OLDPWD|\$\{OLDPWD\})$/;
const PASTA_ATUAL = /^(?:\$PWD|\$\{PWD\})(?=[\\/]|$)/;

/**
 * Pastas em que o shell pode estar em cada segmento (#877). `resolverMovedor` supõe que o `cd` deu
 * certo; quando ele falha, o shell fica onde estava. Cada pasta vai com `true` (o shell pode mesmo
 * estar nela) ou `false` (só um `cd` de destino desconhecido passou por ela: `cd $SUB` pode ter
 * ficado, entrado numa subpasta ou ido para longe).
 *
 * Quem chama usa `antes(k)`, `resolverMovedor`, `move(k)`, julga o segmento, e `depois(k)`.
 */
function rastreadorDePastas(segmentos, fins, estado, ehPowerShell) {
  let aqui = new Map([[path.resolve(estado.atual), true]]);
  let anterior = null; // para onde `cd -` volta
  let seFalhou = null; // onde o shell está se o `cd` de uma lista `&&` falhou: vale no fim dela
  let seDeu = null; // onde o shell está se a lista que acabou agora deu certo: vale só no `then` seguinte
  let pilha = null;
  const grupos = [];
  const chaves = [];
  const blocos = []; // `if`, `for`, `while`, `until`, `case` e `select` ainda abertos
  const funcoes = new Map(); // onde cada função da linha deixa o shell
  let comando = ""; // o segmento sem comentário e sem o que `ANTES_DO_COMANDO` tira
  let temPrefixo = false;
  let lista = null;
  // Pasta em que o shell ficou porque o alvo do `cd` não existe -> o caminho do alvo a partir dela, ou
  // null se não se sabe. O `cd ..` seguinte desfaz esse `cd`: em `mkdir novo; cd novo; touch a; cd ..`,
  // a linha volta para onde estava. O mapa nunca se altera no lugar, porque `foto` o guarda.
  let adiante = new Map();
  const foto = () => ({ aqui, anterior, seFalhou, pilha, adiante });
  const volta = (f) => { ({ aqui, anterior, seFalhou, pilha, adiante } = f); };
  const une = (a, b) => {
    const u = new Map(a);
    for (const [pasta, certa] of b || []) u.set(pasta, certa || u.get(pasta) === true);
    return u;
  };
  const vistas = new Map();
  const existe = (pasta) => {
    if (!vistas.has(pasta)) {
      let ehPasta = false;
      try { ehPasta = fs.statSync(pasta, { throwIfNoEntry: false })?.isDirectory() === true; } catch {}
      vistas.set(pasta, ehPasta);
    }
    return vistas.get(pasta);
  };
  const incertas = (m) => new Map([...m.keys()].map((x) => [x, false]));
  // A pilha sem uma entrada que não se sabe qual é: cada posição guarda as duas que podem estar nela.
  const semUma = (topo) => {
    const niveis = [];
    let p = topo;
    // Só o alto da pilha: refazê-la inteira a cada `popd +1` custaria o quadrado da linha.
    for (; p && p.resto && niveis.length < MAX_PASTAS; p = p.resto) niveis.push(une(p.pastas, p.resto.pastas));
    return niveis.reduceRight((resto, pastas) => ({ pastas, resto }), p && p.resto ? p : null);
  };
  const alternativas = new Set(); // segmentos cujo `|` separa rótulos do `case`: `a|b) cd X`
  const pipe = (k) => k >= 0 && fins[k] === "|" && !alternativas.has(k);
  const emPipe = (k) => !ehPowerShell && (pipe(k) || pipe(k - 1));

  const novasPastas = ({ destino, semAspas, literal }) => {
    if (!literal && VOLTA_AO_ANTERIOR.test(destino)) return anterior ? { vai: anterior, fica: null } : null;
    let relativo = destino;
    if (!literal && PASTA_ATUAL.test(destino)) relativo = "." + destino.replace(PASTA_ATUAL, "");
    else relativo = destinoNaCasa(destino, semAspas, estado, ehPowerShell) || destino;
    if (/[$`]/.test(relativo) || /^[~-]/.test(relativo)) return null;
    relativo = normalizarMsys(relativo);
    const absoluto = path.isAbsolute(relativo);
    const vai = new Map(), fica = new Map(), novoAdiante = new Map();
    for (const [pasta, certa] of aqui) {
      const devendo = absoluto ? undefined : adiante.get(pasta);
      // Depois de `cd "$D"`, o `..` só desfaz aquele `cd`.
      const alvo = devendo === null ? path.resolve(pasta, relativo.replace(/^(?:\.\.(?:[\\/]+|$))+/, ""))
        : path.resolve(pasta, devendo || "", relativo);
      // Alvo que não existe não vira candidato: `resolverMovedor` já o segue.
      if (existe(alvo)) { vai.set(alvo, certa || vai.get(alvo) === true || absoluto); continue; }
      fica.set(pasta, certa);
      const falta = path.relative(pasta, alvo);
      if (!/^\.\.(?:[\\/]|$)/.test(falta) && !path.isAbsolute(falta)) novoAdiante.set(pasta, falta.length > 1024 ? null : falta);
    }
    return { vai, fica, adiante: novoAdiante };
  };

  return {
    /** Caminho que o último `cd` desceu a partir de `pasta` sem o disco confirmar; null se não se sabe. */
    descida: (pasta) => adiante.get(pasta),
    antes(k) {
      if (!lista) lista = foto();
      if (ehPowerShell) return;
      const subshell = pipe(k - 1);
      let resto = semComentario(segmentos[k]);
      const inteiro = resto.length;
      let funcao = null;
      for (;;) {
        const bloco = blocos[blocos.length - 1];
        if (bloco && bloco.esperaRotulo) {
          resto = resto.trimStart();
          const rotulo = ROTULO_DE_CASE.exec(resto);
          if (!rotulo) { if (fins[k] === "|") alternativas.add(k); break; }
          // Cada ramo do `case` parte de onde o shell estava antes dele.
          bloco.esperaRotulo = false;
          aqui = une(aqui, incertas(bloco.semCorpo));
          resto = resto.slice(rotulo[0].length);
        }
        const m = ANTES_DO_COMANDO.exec(resto);
        if (!m) break;
        const [tudo, umCase, palavra, nome1, nome2, parentese, chave] = m;
        if (parentese) {
          if (funcao) funcoes.set(funcao, null); // `f() (...)` não muda a pasta de quem chama
          funcao = null;
          grupos.push({ ...foto(), lista });
        }
        else if (chave) { chaves.push({ antes: foto(), lista, subshell, funcao }); funcao = null; }
        else if (nome1 || nome2) funcao = nome1 || nome2;
        else if (umCase || /^(?:if|while|until|for|select)$/.test(palavra)) {
          // O corpo pode nem rodar: `cd A; if x; then cd B; fi; rm f` pode apagar em A.
          blocos.push({ ehCase: Boolean(umCase), esperaRotulo: Boolean(umCase), saidas: null, antes: foto(), semCorpo: aqui, elif: false, ehUntil: palavra === "until", lista, subshell });
        } else if (/^(?:then|do)$/.test(palavra) && bloco) {
          // A condição sempre roda: `if ! cd B; then exit 1; fi` já saiu de A.
          if (!bloco.elif) bloco.semCorpo = aqui;
          // `if [ -d B ] && cd B; then`: no corpo, o `cd` rodou.
          if (seDeu && !bloco.ehUntil) aqui = seDeu;
        } else if (/^(?:else|elif)$/.test(palavra) && bloco) {
          bloco.saidas = une(incertas(aqui), bloco.saidas); // onde o ramo que acaba aqui deixa o shell
          aqui = une(aqui, incertas(bloco.semCorpo));
          bloco.elif = bloco.elif || palavra === "elif";
        }
        resto = resto.slice(tudo.length);
      }
      comando = resto;
      temPrefixo = resto.length !== inteiro;
      for (const c of parentesesDe(resto)) if (c === "(") grupos.push({ ...foto(), lista });
    },
    move(k) {
      const mov = estado.movimento || this.semResolver(k);
      if (!mov || emPipe(k)) return;
      const antesDele = aqui;
      this.segue(mov, k);
      // Depois de `&&` ou `||` o `cd` pode nem rodar: `cd A; ls x && cd B; rm f` apaga em A se o `ls` falhar.
      if (k > 0 && fins[k - 1] === "e") seFalhou = une(incertas(antesDele), seFalhou);
      else if (k > 0 && fins[k - 1] === "ou") aqui = une(incertas(antesDele), aqui);
      // Os ramos do `case` não têm palavra que os separe: vale cada pasta por que ele passou.
      const bloco = blocos[blocos.length - 1];
      if (bloco && bloco.ehCase) bloco.saidas = une(incertas(aqui), bloco.saidas);
    },
    // Movimento que `resolverMovedor` não segue: `(cd X`, `if ! (cd X`, `a) cd X`, `popd +0` e a chamada
    // de uma função da linha.
    semResolver(k) {
      if (ehPowerShell) {
        const m = /^[\s({]*[({]\s*(?=\S)/.exec(segmentos[k]);
        comando = m ? segmentos[k].slice(m[0].length) : segmentos[k];
        temPrefixo = Boolean(m);
      }
      let fim = comando.length;
      while (fim > 0 && /[\s)]/.test(comando[fim - 1])) fim -= 1;
      const limpo = comando.slice(0, fim);
      if (!ehPowerShell) {
        const popd = POPD_COM_NUMERO.exec(limpo);
        if (popd) return { tipo: "popd", outraEntrada: !/^\+0+$/.test(popd[1]) };
        const funcao = funcoes.size && funcoes.get((/^\s*([\w-]+)/.exec(limpo) || [])[1]);
        if (funcao) return { tipo: "funcao", pastas: funcao };
      }
      if (!temPrefixo) return null;
      // Sem aspa, escape nem expansão, o nome do movedor aparece inteiro.
      if (!ehPowerShell && !/[\\'"$`{*?[]|cd|pushd|popd/.test(limpo)) return null;
      const so = { atual: estado.atual, incerto: false, pilhaPushd: [], lerCasa: estado.lerCasa };
      resolverMovedor(limpo, so, ehPowerShell);
      return so.movimento;
    },
    segue(mov, k) {
      if (mov.tipo === "funcao") { anterior = aqui; aqui = mov.pastas; adiante = new Map(); return; }
      if (mov.tipo === "popd") {
        adiante = new Map();
        const topo = pilha;
        pilha = mov.outraEntrada ? semUma(topo) : topo ? topo.resto : null;
        if (mov.soPilha) return;
        anterior = aqui;
        aqui = mov.outraEntrada ? une(aqui, topo && topo.pastas) : topo ? topo.pastas : incertas(aqui);
        return;
      }
      const novas = novasPastas(mov);
      // `pushd -n X` põe X na pilha e não sai do lugar.
      if (mov.tipo === "pushd" && mov.soPilha) { pilha = { pastas: novas ? novas.vai : incertas(aqui), resto: pilha }; return; }
      if (mov.tipo === "pushd") pilha = { pastas: aqui, resto: pilha };
      const saiuDe = aqui;
      if (!novas) {
        adiante = new Map([...aqui.keys()].map((x) => [x, null]));
        aqui = incertas(aqui);
        anterior = saiuDe;
        return;
      }
      const falhou = novas.fica && novas.fica.size ? novas.fica : null;
      aqui = novas.vai;
      adiante = novas.adiante || new Map();
      anterior = falhou && anterior ? une(saiuDe, anterior) : saiuDe;
      if (!falhou) return;
      if (fins[k] === "e") seFalhou = une(falhou, seFalhou);
      else aqui = une(aqui, falhou);
    },
    pastas: () => aqui,
    comando: () => comando,
    // O shell só pode estar onde `resolverMovedor` diz: a leitura de sempre já basta.
    soAtual: () => aqui.size === 1 && !estado.incerto && aqui.get(estado.atual) === true,
    // Chamada de função da linha: o corpo já foi julgado onde foi escrito.
    ehFuncao: () => funcoes.size > 0 && funcoes.has((/^\s*([\w-]+)[\s)]*$/.exec(comando) || [])[1]),
    demais: () => aqui.size > MAX_PASTAS,
    depois(k) {
      if (!ehPowerShell) for (const c of parentesesDe(comando)) if (c === ")" && grupos.length) {
        const grupo = grupos.pop();
        volta(grupo);
        lista = grupo.lista; // a lista de que o grupo faz parte, não a última de dentro dele
      }
      // Em pipe ou em segundo plano, `{ ...; }` também é subshell: o `cd` de dentro não sai de lá.
      if (!ehPowerShell && chaves.length && /^\s*\}/.test(segmentos[k])) {
        const chave = chaves.pop();
        lista = chave.lista;
        // A função só muda a pasta quando é chamada.
        if (chave.funcao) funcoes.set(chave.funcao, aqui);
        if (chave.funcao || chave.subshell || fins[k] === "|" || fins[k] === "&") volta(chave.antes);
      }
      if (fins.ramos && fins.ramos.has(k) && blocos.length) blocos[blocos.length - 1].esperaRotulo = blocos[blocos.length - 1].ehCase;
      if (!ehPowerShell && blocos.length && /^\s*(?:fi|done|esac)(?=[\s)]|$)/.test(segmentos[k])) {
        const bloco = blocos.pop();
        lista = bloco.lista;
        if (bloco.subshell || fins[k] === "|" || fins[k] === "&") volta(bloco.antes);
        else aqui = une(une(aqui, incertas(bloco.semCorpo)), bloco.saidas);
      }
      seDeu = null;
      if (fins[k] === "e") return;
      if (seFalhou) {
        if (!["|", "ou", "&"].includes(fins[k])) seDeu = aqui;
        aqui = une(aqui, seFalhou);
        seFalhou = null;
      }
      if (fins[k] === "|" || fins[k] === "ou") return;
      // `a && cd X &`: a lista inteira roda em segundo plano, e o `cd` não vale para o shell.
      if (fins[k] === "&" && !ehPowerShell) volta(lista);
      lista = null;
    },
  };
}

/** O segmento do bash sem comentário: `#` no começo de palavra, fora de aspas, até o fim da linha. */
function semComentario(seg) {
  if (!seg.includes("#")) return seg;
  let saida = "";
  let copiado = 0;
  let aspa = null;
  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    if (c === "\\" && aspa !== "'") { i += 1; continue; }
    if (aspa) { if (c === aspa) aspa = null; continue; }
    if (c === "'" || c === '"') { aspa = c; continue; }
    if (c !== "#" || (i > 0 && !/[\s;|&()]/.test(seg[i - 1])) || (i > 1 && seg[i - 2] === "\\")) continue;
    const quebra = seg.indexOf("\n", i);
    saida += seg.slice(copiado, i);
    copiado = quebra < 0 ? seg.length : quebra;
    i = copiado;
  }
  return saida + seg.slice(copiado);
}

/** Os `(` e `)` do segmento fora de aspas e sem escape, na ordem. */
function parentesesDe(seg) {
  const achados = [];
  let aspa = null;
  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    if (c === "\\" && aspa !== "'") { i += 1; continue; }
    if (aspa) { if (c === aspa) aspa = null; continue; }
    if (c === "'" || c === '"') aspa = c;
    else if (c === "(" || c === ")") achados.push(c);
  }
  return achados;
}

module.exports = {
  rastreadorDePastas,
  resolverCwdEfetivo,
  cwdPorSegmento,
  pipeDeNoclobber,
  resolverMovedor,
  isoladorDeTrechos,
  toplevelConfinado,
  normalizarMsys,
  segmentosComAspas,
  semRedirecionamentos,
  definirLeituraAntiga,
  emLeituraAntiga,
  comLeituraAntiga,
  dialetoDoWrapper,
  extrairUltimoDirGit,
  dirDoGit,
  contemSubshellOuGrupo,
  CD,
  PUSHD,
  POPD,
  SET_LOCATION,
  PUSH_LOCATION,
  POP_LOCATION,
  GIT_DIR_EXPLICITO,
  SEPARADORES,
};
