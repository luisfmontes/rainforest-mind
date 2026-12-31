/**
 * Extração e análise de corpos de heredoc.
 * Decisões D1 e D2 (zerar-issues-4, 2026-09-14).
 */

const {
  tokensComAspas, posicaoDeComando, textoAPartir,
} = require("./tokens-comando.cjs");

// Comandos para os quais o corpo de um heredoc (ou a string de um here-string)
// é script, não dado (D1 do zerar-issues-3).
const INTERPRETADORES_DE_HEREDOC = ["bash", "sh", "zsh", "ksh", "dash", "pwsh", "powershell", "cmd", "eval", "source", "."];

/**
 * Normaliza o nome de um executável: remove caminho, extensão e aspas.
 * Exemplos: `gh`, `gh.exe`, `gh.cmd`, `"gh"`, `C:\x\gh.exe` → `gh`
 */
function normalizarExecutavel(nome) {
  const path = require("node:path");
  let sem_aspas = nome.replace(/^["']|["']$/g, "");
  sem_aspas = path.basename(sem_aspas);
  sem_aspas = sem_aspas.replace(/\.(exe|cmd|bat)$/i, "");
  return sem_aspas.toLowerCase();
}

// Fim da linha LÓGICA a partir de `i`: a primeira quebra de linha que não
// vem precedida de `\` (continuação). Sétima revisão (2026-09-13):
// `cat <<'EOF' \` + `| bash` na linha de baixo é UMA linha para o bash, e o
// corpo começa depois da segunda quebra — a versão anterior parava na
// primeira e o `| bash` virava corpo, invisível.
//
// Revisao 1 do zerar-issues-17: a varredura e de verdade, nao "quebra precedida de
// `\`". `\\` + quebra e contrabarra escapada (a linha acaba ali); `#` em inicio de
// palavra abre comentario, onde `\` nao continua nada; quebra dentro de aspas ou de
// `$(...)` nao encerra a linha. Nos tres casos o bash abria o corpo em outro lugar.
function fimDaLinhaLogica(cmd, i) {
  let simples = false;
  let duplas = false;
  let sub = 0;
  for (let k = i; k < cmd.length; k++) {
    const c = cmd[k];
    if (simples) { if (c === "'") simples = false; continue; }
    if (c === '\\') { k++; continue; }
    if (duplas) { if (c === '"') duplas = false; continue; }
    if (c === '$' && cmd[k + 1] === "'") {
      for (k += 2; k < cmd.length && cmd[k] !== "'"; k++) if (cmd[k] === '\\') k++;
      continue;
    }
    if (c === "'") { simples = true; continue; }
    if (c === '"') { duplas = true; continue; }
    if (c === '$' && cmd[k + 1] === '(') { sub++; k++; continue; }
    if (c === ')' && sub > 0) { sub--; continue; }
    if (c === '#' && (k === 0 || /[\s;|&()]/.test(cmd[k - 1]))) {
      const q = cmd.indexOf('\n', k);
      if (q === -1) return -1;
      if (sub === 0) return q;
      k = q;
      continue;
    }
    if (c === '\n' && sub === 0) return k;
  }
  return -1;
}

/**
 * A LINHA que abre o heredoc/here-string em `i` tem um interpretador em
 * qualquer posição? Sexta revisão do zerar-issues-3 (2026-09-13): decidir
 * pelo comando que recebe o `<<` deixou passar `(bash) <<EOF`, `{ bash; }
 * <<EOF` e `cat <<EOF | bash` — em todos o corpo acaba executado, e o
 * comando "dono" do heredoc não é `bash`. A regra conservadora é olhar a
 * linha inteira (do `\n` anterior ao `\n` que abre o corpo): se `bash`,
 * `sh`, `eval`… aparecem em qualquer token, o corpo é script. `cat <<EOF >
 * d.md` e `tee x <<EOF` continuam dado. Parênteses, chaves, `;`, `|`, `&`
 * são tirados dos tokens antes de comparar; wrappers e caminhos
 * (`/bin/bash`, `bash.exe`) passam por `normalizarExecutavel`.
 */
function linhaDoHeredocTemInterpretador(cmd, i) {
  let ini = i;
  while (ini > 0 && cmd[ini - 1] !== '\n') ini--;
  let fim = fimDaLinhaLogica(cmd, i);
  if (fim === -1) fim = cmd.length;
  const linha = cmd.slice(ini, fim);
  let toks;
  try { toks = tokensComAspas(linha).map((t) => t.v); } catch { toks = linha.split(/\s+/); }
  for (const t of toks) {
    for (const pedaco of String(t).split(/[|;&(){}]+/)) {
      const n = pedaco ? normalizarExecutavel(pedaco) : "";
      if (n && n !== "." && INTERPRETADORES_DE_HEREDOC.includes(n)) return true;
    }
  }
  // #790 (D7): o `.` so e `source` em posicao de comando e com argumento. `ls .` e
  // `find . -name x` nao fazem do corpo um script.
  const sep = tokensSeparados(linha);
  for (let k = 0; k < sep.length; k++) {
    if (sep[k] !== ".") continue;
    const inicioDeComando = k === 0 || ehOperador(sep[k - 1]) || PALAVRAS_RESERVADAS.has(sep[k - 1]);
    if (inicioDeComando && k + 1 < sep.length && !ehOperador(sep[k + 1])) return true;
  }
  return false;
}

/**
 * Extrai o comando (primeiro token) da linha que contém o `<<` da posição `i`.
 * Procura para trás até encontrar um separador (`;`, `&&`, `||`, `|`, `(`) ou início.
 * Normaliza o comando (remove caminho, extensão, minúsculo).
 */
function extrairComandoDoHeredoc(cmd, i) {
  // Encontrar o início da linha
  let inicioLinha = i;
  while (inicioLinha > 0 && cmd[inicioLinha - 1] !== '\n') {
    inicioLinha--;
  }

  const textoAteHeredoc = cmd.slice(inicioLinha, i);
  let inicioComando = 0;

  // Procurar para trás pelos separadores
  for (let k = textoAteHeredoc.length - 1; k >= 0; k--) {
    const c = textoAteHeredoc[k];
    if (c === ';' || c === '|' || c === '(') {
      inicioComando = k + 1;
      break;
    }
    // Detectar `&&` e `||`
    if (c === '&' && k > 0 && textoAteHeredoc[k - 1] === '&') {
      inicioComando = k + 1;
      break;
    }
    if (c === '|' && k > 0 && textoAteHeredoc[k - 1] === '|') {
      inicioComando = k + 1;
      break;
    }
  }

  // Pular espaços
  while (inicioComando < textoAteHeredoc.length && (textoAteHeredoc[inicioComando] === ' ' || textoAteHeredoc[inicioComando] === '\t')) {
    inicioComando++;
  }

  // Quinta revisão do zerar-issues-3 (2026-09-13): o comando que recebe o
  // heredoc pode vir atrás de um wrapper que repassa stdin (`env bash`,
  // `command bash`, `nohup bash`, `timeout 5 bash`, `sudo bash`) — o primeiro
  // token literal era `env`, nunca batia na lista de interpretadores, e o
  // corpo virava dado. Mesma resolução de wrapper que o resto do gate usa
  // (`posicaoDeComando`, de lib/tokens-comando.cjs).
  const trecho = textoAteHeredoc.slice(inicioComando);
  let toks = null;
  try { toks = tokensComAspas(trecho); } catch { toks = null; }
  if (toks && toks.length) {
    const pos = posicaoDeComando(toks);
    if (pos !== null) return normalizarExecutavel(toks[pos].v);
  }

  // Sem tokens legíveis: o primeiro token literal, como antes
  let comando = '';
  for (let k = inicioComando; k < textoAteHeredoc.length && textoAteHeredoc[k] !== ' ' && textoAteHeredoc[k] !== '\t' && textoAteHeredoc[k] !== '\n'; k++) {
    comando += textoAteHeredoc[k];
  }

  return normalizarExecutavel(comando);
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
function corpoDeHeredoc(cmd, i) {
  if (cmd[i] !== '<' || cmd[i + 1] !== '<') return null;
  // `<<<` é here-string: a string vem na mesma linha, não há corpo nem linha de
  // fechamento, e a linha seguinte é comando novo (terceira revisão do
  // zerar-issues-3, 2026-09-13: `cat <<<bar\ngh issue close 12` era lido como
  // heredoc de delimitador `<bar`, que nunca fecha, e o `gh` virava corpo).
  if (cmd[i + 2] === '<' || (i > 0 && cmd[i - 1] === '<')) return null;

  let j = i + 2;
  const tiraTabs = cmd[j] === '-';
  if (tiraTabs) j++;

  // Pular espaços antes do delimitador
  while (j < cmd.length && (cmd[j] === ' ' || cmd[j] === '\t')) j++;

  // Extrair delimitador (nu, simples ou duplas)
  let delimitador = '';
  let tipoAspa = null;
  if (cmd[j] === "'" || cmd[j] === '"') {
    tipoAspa = cmd[j];
    j++;
    while (j < cmd.length && cmd[j] !== tipoAspa) {
      delimitador += cmd[j];
      j++;
    }
    if (j < cmd.length && cmd[j] === tipoAspa) j++;
  } else {
    // Delimitador nu — até espaço, quebra de linha ou fim
    while (j < cmd.length && cmd[j] !== ' ' && cmd[j] !== '\t' && cmd[j] !== '\n' && cmd[j] !== ';' && cmd[j] !== '&' && cmd[j] !== '|' && cmd[j] !== ')' && cmd[j] !== '<' && cmd[j] !== '>') {
      delimitador += cmd[j];
      j++;
    }
  }

  if (!delimitador) return null;

  // Encontrar o início do corpo (fim da linha lógica — `\`+quebra continua)
  const inicioCorpo = fimDaLinhaLogica(cmd, i);
  if (inicioCorpo === -1) {
    // Sem quebra de linha após `<<`, todo resto é "corpo" vazio
    return {
      fim: cmd.length,
      corpo: '',
      comando: extrairComandoDoHeredoc(cmd, i),
      delimitadorQuotado: tipoAspa !== null,
      fechado: false
    };
  }

  // Procurar a linha de fechamento
  let corpo = '';
  let linhaAtual = '';
  let fim = cmd.length;
  let achouFechamento = false;
  let k = inicioCorpo + 1;

  while (k < cmd.length) {
    const char = cmd[k];
    if (char === '\n') {
      // Verificar se a linha atual é o delimitador (exatamente, sem espaços).
      // Com `<<-` o bash tira as TABULAÇÕES à esquerda da linha de fechamento
      // antes de comparar (segunda revisão do zerar-issues-3, 2026-09-13:
      // `cat <<-EOF\n\tcorpo\n\tEOF\ngh issue close 12` fechava no `\tEOF` de
      // verdade e o gate, comparando exato, lia o `gh` como corpo e liberava).
      // Espaços não contam — nem para o bash.
      const linhaComparada = tiraTabs ? linhaAtual.replace(/^\t+/, '') : linhaAtual;
      if (linhaComparada === delimitador) {
        fim = k + 1;
        achouFechamento = true;
        break;
      }
      corpo += linhaAtual + '\n';
      linhaAtual = '';
      k++;
    } else {
      linhaAtual += char;
      k++;
    }
  }

  // Se saiu do loop sem encontrar o delimitador, adiciona a última linha ao corpo
  if (fim === cmd.length && linhaAtual) {
    // Sem quebra de linha final, o laco nunca compara a ultima linha. Ela
    // ainda pode ser o delimitador: um heredoc citado cujo texto termina em
    // EOF sem quebra depois FECHA no bash, e precisa contar como fechado.
    // So a marca muda; `fim` e `corpo` ficam como estavam, para nao alterar
    // o comportamento de quem ja consome os tres campos (gate-fechar-issue).
    if ((tiraTabs ? linhaAtual.replace(/^\t+/, '') : linhaAtual) === delimitador) {
      achouFechamento = true;
    } else {
      corpo += linhaAtual;
    }
  }

  return {
    fim: fim,
    corpo: corpo,
    comando: extrairComandoDoHeredoc(cmd, i),
    // Campos ACRESCENTADOS (zerar-issues-4, segunda revisao). Os tres acima
    // mantem nome, tipo e valor: quem so le `fim`/`corpo`/`comando` nao muda.
    // Quem decide MASCARAR precisa dos dois abaixo -- ver a nota em
    // `mascararCorposDeHeredoc`, abaixo neste arquivo.
    delimitadorQuotado: tipoAspa !== null,
    fechado: achouFechamento
  };
}

/**
 * Onde comeca cada `<<` que e mesmo OPERADOR de heredoc.
 *
 * `indexOf('<<')` nao serve: ele acha `<<` dentro de aspas e dentro de
 * comentario. Foi assim que a primeira versao desta mascara abriu o gate --
 * `echo "a << b"` numa linha fazia o corpo do 'heredoc' comecar na linha
 * seguinte e ir ate o fim do comando, apagando o `git add -A` que vinha
 * depois (auditoria de seguranca do zerar-issues-4, A01).
 *
 * Varre uma vez rastreando aspas simples (onde nada escapa), aspas duplas
 * (onde a contrabarra escapa), contrabarra solta e comentario `#` em inicio
 * de palavra. `<<<` e here-string, nao heredoc: e pulado.
 */
function posicoesDeOperadorHeredoc(cmd) {
  const achados = [];
  let simples = false;
  let duplas = false;
  for (let k = 0; k < cmd.length; k++) {
    const c = cmd[k];
    // Revisao 1 do zerar-issues-17: `$'...'` (onde `\'` nao fecha) e `${...}` nao
    // abrem heredoc (`echo ${x:-<<'A'}`).
    if (!simples && !duplas && c === "$" && cmd[k + 1] === "'") {
      for (k += 2; k < cmd.length && cmd[k] !== "'"; k++) if (cmd[k] === "\\") k++;
      continue;
    }
    // Dentro de `${...}`, chave entre aspas ou escapada nao conta (`${x:-"}"<<'A'}`:
    // a expansao so fecha na ultima chave; revisao de seguranca automatica).
    if (!simples && !duplas && c === "$" && cmd[k + 1] === "{") {
      let d = 0;
      let s1 = false;
      let s2 = false;
      for (k += 1; k < cmd.length; k++) {
        const x = cmd[k];
        if (s1) { if (x === "'") s1 = false; continue; }
        if (x === "\\") { k++; continue; }
        if (s2) { if (x === '"') s2 = false; continue; }
        // `$'...'` dentro de `${...}` tambem e ANSI-C: `\'` nao fecha (revisao 2).
        if (x === "$" && cmd[k + 1] === "'") {
          for (k += 2; k < cmd.length && cmd[k] !== "'"; k++) if (cmd[k] === "\\") k++;
          continue;
        }
        if (x === "'") s1 = true;
        else if (x === '"') s2 = true;
        else if (x === "{") d++;
        else if (x === "}" && --d === 0) break;
      }
      continue;
    }
    if (!simples && c === "\\") { k++; continue; }
    if (!duplas && c === "'") { simples = !simples; continue; }
    if (!simples && c === '"') { duplas = !duplas; continue; }
    if (simples || duplas) continue;
    if (c === "#") {
      const antes = k === 0 ? "" : cmd[k - 1];
      if (k === 0 || " \t\n;|&()".includes(antes)) {
        const quebra = cmd.indexOf("\n", k);
        if (quebra === -1) break;
        k = quebra;
        continue;
      }
    }
    if (c === "<" && cmd[k + 1] === "<") {
      if (cmd[k + 2] === "<") { k += 2; continue; }
      achados.push(k);
      k++;
    }
  }
  return achados;
}

// Comandos que EXECUTAM um arquivo passado como argumento. Superconjunto de
// INTERPRETADORES_DE_HEREDOC de proposito: aqui o custo de errar para o lado de
// bloquear e baixo, e o corpo pode ser script de qualquer linguagem.
const EXECUTAM_ARQUIVO = new Set([
  "bash", "sh", "zsh", "ksh", "dash", "pwsh", "powershell", "cmd", "eval",
  "source", ".", "node", "python", "python3", "py", "perl", "ruby", "deno", "bun",
]);

// D7 (zerar-issues-17): operador colado ao nome se separa antes da busca do alvo.
// `tokensComAspas` devolve `t.sh;` e `t.cjs|sh` como um token so, e `bash t.sh; true`
// atravessava o gate. O digito de descritor so conta no COMECO do token (`2>log` e
// `2>` + `log`); `t2>log` e `t2` + `>` + `log`, como no bash. `2>&1`, `>&2` e `&>`
// ficam inteiros: sao redirecionamento, nao o `&` de segundo plano. `<<`, `<<-` e
// `<<<` tambem: abrem heredoc e here-string, com o delimitador ou a string depois.
const RE_OPERADOR_COLADO = /(^\d+[<>]&\d*-?|[<>]&\d*-?|&>>?|<<<|<<-?|^\d+>[>|]?|^\d+<|>[>|]?|<|[|;&(){}]+)/;
// Redirecionamento cujo ALVO e o token seguinte (`<`, `0<`, `>`, `2>>`, `>|`, `&>`, `<<`).
const RE_REDIR_COM_ALVO = /^(?:\d*(?:<|>[>|]?)|&>>?|<<-?|<<<)$/;
// Redirecionamento que ja traz o alvo (`2>&1`, `>&2`, `<&0`, `2>&-`).
const RE_REDIR_FECHADO = /^\d*[<>]&\d*-?$/;
const ehOperador = (t) => /^[|;&(){}]+$/.test(t);
const ehFlag = (t) => t.startsWith("-") || /^\+[A-Za-z]+$/.test(t);
// Prefixos que rodam o comando seguinte (`sudo sh < t.cjs`, `cat t | env sh`).
const PREFIXOS_DE_COMANDO = new Set(["sudo", "env", "command", "exec", "nohup", "nice", "time", "timeout", "builtin", "xargs", "watch", "strace", "setsid", "stdbuf", "ionice", "chrt"]);
// Flags que levam valor no token seguinte. Depois do comando: `bash -o pipefail t.sh`,
// `python -W ignore t.py`, `node -r x t.cjs` (revisao 1). Antes dele, as dos prefixos:
// `sudo -u x sh`, `env -C d sh`, `timeout -s KILL 5 sh`, `nice -n 5 sh`.
const FLAGS_COM_VALOR = new Set(["-o", "+o", "-O", "+O", "--rcfile", "--init-file", "-W", "-X", "-r", "--require", "--import", "--loader", "--experimental-loader", "-I"]);
const FLAGS_COM_VALOR_DE_PREFIXO = new Set(["-u", "-g", "-C", "-s", "-k", "-n", "--chdir", "--user", "--group", "--signal", "--kill-after", "--adjustment"]);

const separarOperadores = (t) => String(t).split(RE_OPERADOR_COLADO).filter(Boolean);

// Ferramentas cujo `-c` leva dado, nao comando (`grep -c` conta linhas). Lista de
// excecao, nao de shells: `su -c`, `fish -c`, `flock f -c` e `runuser -c` tambem rodam
// texto, e o padrao segue fechado (revisao de seguranca automatica da revisao 2).
// `git` fica fora: `git -c 'alias.x=!bash t.sh' x` roda shell.
const C_DE_DADO = new Set(["grep", "egrep", "fgrep", "rg", "ag", "wc", "head", "tail", "cut", "uniq", "ls", "tr", "cmp"]);

/**
 * O proximo token, logo depois de `saida`, e texto de comando? Depois de `eval`, ou
 * de `-c`/`/c`, salvo quando o comando do trecho (primeiro token que nao e
 * atribuicao) e ferramenta de `C_DE_DADO` E nenhum executor ou prefixo aparece entre
 * ele e o `-c` (achado 12 da revisao 2; `grep x | ...` fica de fora pelo operador).
 */
function proximoEhTextoDeComando(saida) {
  // `-c`/`eval` em qualquer ponto do trecho, nao so logo antes do texto: opcoes e os
  // valores delas ficam no meio (`bash -c -e '...'`, `bash -c -o pipefail '...'`,
  // `eval -- '...'`; achado 2 da revisao 3 e revisao automatica). Fechado de proposito.
  const ehC = (t) => /^-\w*c\w*$/i.test(t) || /^\/c$/i.test(t);
  let achouC = false;
  for (let p = saida.length - 1; p >= 0 && !ehOperador(saida[p]); p--) {
    if (normalizarExecutavel(saida[p]) === "eval") return true;
    if (ehC(saida[p])) achouC = true;
  }
  if (!achouC) return false;
  let ini = saida.length - 1;
  while (ini > 0 && !ehOperador(saida[ini - 1])) ini--;
  while (ini < saida.length - 1 && /^[A-Za-z_]\w*=/.test(saida[ini])) ini++;
  if (!C_DE_DADO.has(normalizarExecutavel(saida[ini]))) return true;
  for (let k = ini + 1; k < saida.length - 1; k++) {
    const n = normalizarExecutavel(saida[k]);
    if (EXECUTAM_ARQUIVO.has(n) || PREFIXOS_DE_COMANDO.has(n)) return true;
  }
  return false;
}

// Valor de `git -c`/`-c` de config com `chave=!comando` (alias de shell): o comando
// e o que vem depois do `=!` (revisao de seguranca automatica).
const semChaveDeConfig = (v) => v.replace(/^[A-Za-z][\w.-]*=!?/, "");

/**
 * Tokens de `texto` com o operador colado separado (D7) e a quebra de linha entre
 * dois tokens virando `;` (separa comandos). A continuacao `\`+quebra some antes.
 * Texto passado a `eval` ou ao `-c` de um shell (`bash -c 'cd . && bash t.sh'`) e
 * comando: entra tokenizado de novo, entre `;`, ANTES de qualquer corte por operador
 * (revisao 1; na revisao 2 o corte vinha antes e partia o texto no `&&`).
 */
function tokensSeparados(texto) {
  const limpo = String(texto).replace(/\\\r?\n/g, " ");
  let brutos;
  try { brutos = tokensComAspas(limpo); } catch {
    return limpo.replace(/\n/g, " ; ").split(/\s+/).flatMap(separarOperadores);
  }
  const saida = [];
  let anterior = null;
  for (const t of brutos) {
    if (anterior && typeof anterior.fim === "number" && typeof t.ini === "number" && limpo.slice(anterior.fim, t.ini).includes("\n")) saida.push(";");
    const v = String(t.v);
    // Texto com espaco OU com operador (`bash -c 'sh<t.sh'`, achado 1 da revisao 3).
    if (/[\s<>|;&()]/.test(v) && proximoEhTextoDeComando(saida)) {
      // O texto cru e a versao sem `chave=!` entram os dois: tirar a chave so pode
      // somar deteccao (`bash -c 'X=y sh < t.sh'` mantem o `X=y` como atribuicao).
      saida.push(";", ...tokensSeparados(v), ";");
      const sem = semChaveDeConfig(v);
      if (sem !== v) saida.push(...tokensSeparados(sem), ";");
    }
    else saida.push(...separarOperadores(v));
    anterior = t;
  }
  return saida;
}

// Nome-base de um token de arquivo: sem aspas nas pontas, sem diretorio.
function nomeBase(t) {
  return String(t).replace(/^["']+|["']+$/g, "").split(/[\\/]/).pop();
}

// `[ini, fim)` do trecho (comando simples, entre operadores) que contem `k`.
function trechoEm(toks, k) {
  let ini = k;
  while (ini > 0 && !ehOperador(toks[ini - 1])) ini--;
  let fim = k;
  while (fim < toks.length && !ehOperador(toks[fim])) fim++;
  return [ini, fim];
}

/**
 * Comando e argumentos de `toks[ini..fim)`: pula atribuicao (`X=1`), redirecionamento
 * (com o alvo dele) e prefixo que roda o comando seguinte (`sudo`, `env`, `timeout 5`),
 * com as flags de valor deles. Devolve `{ nome, nomeIdx, posicionais, flags,
 * stdinComoScript }`: `nome` normalizado (ou null) e o indice do token dele, os
 * INDICES dos posicionais, as flags depois do comando, e se um `-` veio antes de
 * qualquer posicional (`node - arg`: o script e o stdin).
 */
const PALAVRAS_RESERVADAS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!"]);

function lerTrecho(toks, ini, fim) {
  let nome = null;
  let nomeIdx = -1;
  let stdinComoScript = false;
  const posicionais = [];
  const flags = [];
  for (let j = ini; j < fim; j++) {
    const t = toks[j];
    if (RE_REDIR_COM_ALVO.test(t)) { j++; continue; }
    if (RE_REDIR_FECHADO.test(t)) continue;
    if (nome === null) {
      // `if true; then sh < t.sh; fi`: a palavra reservada nao e o comando (achado 3
      // da revisao 3).
      if (PALAVRAS_RESERVADAS.has(t)) continue;
      if (FLAGS_COM_VALOR_DE_PREFIXO.has(t)) { j++; continue; }
      if (/^\w+=/.test(t) || ehFlag(t) || /^\d+[smhd]?$/.test(t)) continue;
      const n = normalizarExecutavel(t);
      if (PREFIXOS_DE_COMANDO.has(n)) continue;
      nome = n;
      nomeIdx = j;
      continue;
    }
    // `deno run t.ts`, `bun run t.ts`: o subcomando nao e o script.
    if ((nome === "deno" || nome === "bun") && t === "run" && posicionais.length === 0) continue;
    if (t === "-" && posicionais.length === 0) { stdinComoScript = true; flags.push(t); continue; }
    if (FLAGS_COM_VALOR.has(t)) { flags.push(t); j++; continue; }
    if (ehFlag(t)) flags.push(t);
    else posicionais.push(j);
  }
  return { nome, nomeIdx, posicionais, flags, stdinComoScript };
}

const SHELLS_COM_S = new Set(["bash", "sh", "zsh", "ksh", "dash"]);

// D2: executor que le o script do STDIN. Sem posicional (`sh`, `bash -x`), com `-s`
// num shell (`sh -s arg`: os posicionais sao argumentos do script), ou com o
// "arquivo" sendo o proprio stdin (`node - arg`, `bash /dev/stdin`). Com arquivo de
// script proprio (`python script.py < dados.txt`, `python tool.py -`), o stdin e
// dado do script.
function executorDeStdin(trecho, toks) {
  if (!trecho.nome || !EXECUTAM_ARQUIVO.has(trecho.nome)) return null;
  if (trecho.posicionais.length === 0) return trecho.nome;
  if (trecho.stdinComoScript) return trecho.nome;
  if (SHELLS_COM_S.has(trecho.nome) && trecho.flags.some((x) => /^-[a-z]*s[a-z]*$/i.test(x))) return trecho.nome;
  if (toks[trecho.posicionais[0]] === "/dev/stdin") return trecho.nome;
  return null;
}

/**
 * O alvo em `k` e o arquivo de script de um executor? Duas leituras, qualquer uma
 * basta: o alvo e o primeiro posicional de um trecho cujo comando executa arquivo
 * (`sudo bash t.sh`, `bash -o pipefail t.sh`), ou o token que vem antes dele --
 * pulando flags, valor de flag e redirecionamento (`bash 2>/dev/null t.sh`, `bash
 * 2>&1 t.sh`) -- e um executor (`find . -exec bash t.sh`). Alvo que e destino de
 * redirecionamento (`cat x > t.sh`) nao e argumento.
 */
function executorAntes(toks, k, ini, trecho) {
  if (k > ini && RE_REDIR_COM_ALVO.test(toks[k - 1])) return null;
  if (trecho.nome && EXECUTAM_ARQUIVO.has(trecho.nome) && trecho.posicionais[0] === k) return trecho.nome;
  for (let j = k - 1; j >= ini; j--) {
    const t = toks[j];
    if (ehFlag(t) || RE_REDIR_FECHADO.test(t)) continue;
    if (j - 1 >= ini && (RE_REDIR_COM_ALVO.test(toks[j - 1]) || FLAGS_COM_VALOR.has(toks[j - 1]))) { j--; continue; }
    const n = normalizarExecutavel(t);
    return EXECUTAM_ARQUIVO.has(n) ? n : null;
  }
  return null;
}

/**
 * Nomes-base dos arquivos que a linha logica do heredoc em `i` grava: alvo de `>`,
 * `>>` e `>|`, com ou sem espaco antes (`cat>t.sh`), e os arquivos de `tee`
 * (`tee t.sh <<'A' > /dev/null`, revisao 1).
 */
function alvosDaLinha(cmd, i) {
  let ini = i;
  while (ini > 0 && cmd[ini - 1] !== "\n") ini--;
  let fimLinha = fimDaLinhaLogica(cmd, i);
  if (fimLinha === -1) fimLinha = cmd.length;
  const linha = cmd.slice(ini, fimLinha);
  const alvos = new Set();
  const re = /\d?>[>|]?\s*([^\s;|&<>()]+)/g;
  let m;
  while ((m = re.exec(linha)) !== null) {
    const base = nomeBase(m[1]);
    if (base) alvos.add(base);
  }
  const toks = tokensSeparados(linha);
  for (let a = 0; a < toks.length; ) {
    const [, fim] = trechoEm(toks, a);
    const t = lerTrecho(toks, a, fim);
    if (t.nome === "tee") for (const j of t.posicionais) { const b = nomeBase(toks[j]); if (b) alvos.add(b); }
    a = fim + 1;
  }
  return alvos;
}

const COPIAM_ARQUIVO = new Set(["cp", "mv", "ln", "install"]);

// O trecho le algum alvo, como argumento ou como stdin (`cat t.sh`, `cat < t.sh`)?
function trechoLeAlvo(toks, ini, fim, trecho, alvos) {
  if (trecho.posicionais.some((j) => alvos.has(nomeBase(toks[j])))) return true;
  for (let j = ini; j < fim - 1; j++) {
    if (ehRedirecionamentoDeEntrada(toks[j]) && alvos.has(nomeBase(toks[j + 1]))) return true;
  }
  return false;
}

/**
 * D3 (zerar-issues-17): o conteudo gravado chega ao executor por outro nome.
 * `cp`/`mv`/`ln`/`install` com um alvo entre as origens acrescentam o nome-base do
 * destino; `cat <alvo> > <novo>` e `cat < <alvo> > <novo>` acrescentam `<novo>`.
 * Repete ate nao crescer (`cp a b; mv b c`), com teto de 10 voltas.
 */
function expandirAlvosPorCopia(toks, alvos) {
  for (let volta = 0; volta < 10; volta++) {
    const antes = alvos.size;
    for (let ini = 0; ini < toks.length; ) {
      const [, fim] = trechoEm(toks, ini);
      const trecho = lerTrecho(toks, ini, fim);
      const { nome, posicionais } = trecho;
      if (COPIAM_ARQUIVO.has(nome) && posicionais.length >= 2) {
        const origens = posicionais.slice(0, -1).map((j) => nomeBase(toks[j]));
        const destino = nomeBase(toks[posicionais[posicionais.length - 1]]);
        if (destino && origens.some((b) => alvos.has(b))) alvos.add(destino);
      } else if (nome === "cat" && trechoLeAlvo(toks, ini, fim, trecho, alvos)) {
        for (let j = ini; j < fim - 1; j++) {
          if (/^(?:\d*>[>|]?|&>>?)$/.test(toks[j])) {
            const destino = nomeBase(toks[j + 1]);
            if (destino) alvos.add(destino);
          }
        }
      }
      ini = fim + 1;
    }
    if (alvos.size === antes) break;
  }
}

/**
 * O heredoc que abre em `i` e gravado num arquivo que o proprio comando executa
 * depois? Nesse caso o corpo e script, nao dado, e nao pode ser mascarado.
 *
 * Duas sutilezas medidas na auditoria do zerar-issues-4 (2026-09-15):
 *
 * 1. O redirecionamento pode vir ANTES do `<<` (`cat > x.sh <<'EOF'`). A
 *    primeira versao lia a linha a partir do `<<` e nao o via — `cat > x.sh`
 *    + `bash x.sh` atravessava o gate, com staging em massa no corpo. Agora a
 *    linha logica inteira e varrida, e todos os alvos de redirecionamento dela.
 *
 * 2. "Aparece depois" nao basta. `cat > /tmp/x.md <<'EOF'` seguido de
 *    `gh issue create --body-file /tmp/x.md` cita o arquivo sem executa-lo — e
 *    e exatamente o caso da Issue #258, que tem de continuar passando. So conta
 *    como execucao o que `executoresDoAlvo` reconhece.
 *
 * D4 (zerar-issues-17): e a MESMA regua de `executoresDoAlvo`. As duas repetiam a
 * varredura; com stdin, pipe e copia so numa delas, o corpo podia ser mascarado
 * como dado com executor achado pela outra.
 */
function alvoDoRedirecionamentoEhExecutadoDepois(cmd, i, fimDoHeredoc) {
  return executoresDoAlvo(cmd, i, fimDoHeredoc).length > 0;
}

/**
 * Interpretadores que EXECUTAM o arquivo gravado por heredoc sem ser shell
 * (gates-sem-ruido D6). O corpo deles e codigo de outra linguagem: um `git`
 * dentro de string JS nao e comando. Shell fica fora de proposito -- `bash
 * x.sh` segue com o script inteiro analisado.
 */
const INTERPRETADORES_NAO_SHELL = new Set(["node", "python", "python3", "py", "perl", "ruby", "deno", "bun"]);

// D2: executores de stdin na mesma pipeline depois de `toks[fim]` (`| head | bash`,
// `| tee o | sh`, `| (sh)`, `| { sh; }`). Para no primeiro operador que nao e pipe
// nem agrupamento.
function executoresDaPipeline(toks, fim) {
  const achados = [];
  let p = fim;
  while (p < toks.length && (toks[p] === "|" || toks[p] === "|&")) {
    p++;
    while (p < toks.length && /^[({]+$/.test(toks[p])) p++;
    const [ini2, fim2] = trechoEm(toks, p);
    const ex = executorDeStdin(lerTrecho(toks, ini2, fim2), toks);
    if (ex) achados.push(ex);
    p = fim2;
    while (p < toks.length && /^[)}]+$/.test(toks[p])) p++;
  }
  return achados;
}

/**
 * Quem EXECUTA o arquivo que o heredoc em `i` grava? `"./"` para execucao por
 * caminho, o nome normalizado do comando nos outros casos. Vazio = nenhum executor.
 *
 * Le o resto da linha que abre o heredoc, depois do `<<` (D8: `cat > t.cjs <<'EOF'
 * && node t.cjs` roda depois do corpo gravado), e o texto depois do fechamento. O
 * arquivo conta como executado quando (zerar-issues-17):
 * - e o comando do trecho, com caminho (`./x`, `../x`, `d/x`, `$PWD/x`, `/tmp/x`) (D9);
 * - e o arquivo de script de um executor, pulando flags e redirecionamentos;
 * - e o stdin (`<`) de um executor que le o script do stdin (D2);
 * - e lido (argumento ou stdin) por um trecho que segue por pipe ate um executor
 *   assim (D2);
 * - chega a qualquer um desses por outro nome, via copia (D3);
 * - aparece no texto de `eval` ou `-c` (revisao 1).
 */
function executoresDoAlvo(cmd, i, fimDoHeredoc) {
  const alvos = alvosDaLinha(cmd, i);
  const executores = [];
  if (alvos.size === 0) return executores;

  let fimLinha = fimDaLinhaLogica(cmd, i);
  if (fimLinha === -1) fimLinha = cmd.length;
  const restoDaLinha = cmd.slice(i, Math.min(fimLinha, cmd.length));
  const depois = cmd.slice(Math.min(fimDoHeredoc, cmd.length));
  const toks = tokensSeparados(restoDaLinha + "\n" + depois);
  expandirAlvosPorCopia(toks, alvos);

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    const base = nomeBase(t);
    if (!base || !alvos.has(base)) continue;
    const [ini, fim] = trechoEm(toks, k);
    const trecho = lerTrecho(toks, ini, fim);
    // `./x` em qualquer posicao (`find . -exec ./t.sh`), como antes da rodada; e
    // caminho na posicao de comando (`../t.sh`, `$PWD/t.sh`) (D9).
    if (/^\.[\\/]/.test(t.replace(/^["']+/, "")) || (trecho.nomeIdx === k && /[\\/]/.test(t))) { executores.push("./"); continue; }
    if (k > ini && ehRedirecionamentoDeEntrada(toks[k - 1])) {
      const ex = executorDeStdin(trecho, toks);
      if (ex) { executores.push(ex); continue; }
    } else {
      const ex = executorAntes(toks, k, ini, trecho);
      if (ex) { executores.push(ex); continue; }
    }
    if (trechoLeAlvo(toks, ini, fim, trecho, alvos)) executores.push(...executoresDaPipeline(toks, fim));
  }
  return executores;
}

function ehRedirecionamentoDeEntrada(t) {
  return /^\d*<$/.test(t);
}

// #801 (D1 do design 2026-12-18-lista-git): literal que e nome de git, com caminho ou sem.
const NOME_GIT = /^(?:[^'"`\n]*[\\/])?git(?:\.exe)?$/i;

// Pecas do leitor de lista (#846 D2).
const TEXTO_ENTRE_ASPAS = /'[^'"`\n]*'|"[^'"`\n]*"|`[^'"`\n]*`/.source;
const NOME_OU_CHAMADA = /[\w$.]+(?:\([^()\n]*\)|(?![\w$.(]))(?!\s*:)/.source;
// Escalar e o valor com virgula, fechamento ou comentario logo depois: 'add -A'.split(' ') nao e.
const FIM_DO_ESCALAR = /(?=\s*(?:[,)}\]#]|\/[/*]|$))/.source;

/**
 * Regex que vai do fim de um literal ao fim do proximo da mesma lista, ou ao comentario que vier antes dele
 * (grupo 1, que `proximoLiteral` pula). #846 D2: `chave: valor` com valor escalar (cwd: '.') e opcao e sai
 * inteira; nos outros casos so a chave sai e o valor continua lido. Nao sao opcao a chave que carrega o comando
 * (args, argv, arguments) nem o valor 'git', que comeca outro comando. As duas alternativas de chave se excluem.
 * O literal lido pode trazer as outras aspas ("don't") e o prefixo de string do Python (f'...').
 */
function leitorDeLista(escalar) {
  const opcao = "(?!(?:args|argv|arguments)\\b)\\w+\\s*:\\s*(?!['\"`]git(?:\\.exe)?['\"`])(?:"
    + escalar + ")" + FIM_DO_ESCALAR;
  return new RegExp("(?:[\\s,[\\](){}]|(?!" + opcao + ")\\w+\\s*:|" + opcao
    + ")*(?:(#|\\/[/*])|[rbfu]{0,2}(['\"`])((?:\\\\.|(?!\\2)[^\\\\\\n])*)\\2)", "iy");
}

/** `indexOf` que reusa a ultima busca da mesma marca: um `git` atras do outro na mesma linha buscava o mesmo fim. */
function proximaMarca(texto, marca, de, lidos) {
  const ultima = lidos.get(marca);
  if (ultima && ultima.de <= de && (ultima.em === -1 || de <= ultima.em)) return ultima.em;
  const em = texto.indexOf(marca, de);
  lidos.set(marca, { de, em });
  return em;
}

/**
 * Proximo literal da lista a partir de `p` (`{ ini, fim, texto }`, com o miolo) ou null. #801 D3: comentario entre os
 * literais (# do Python e do Ruby, // e bloco do JS) e separador e sai inteiro. O pulo e por indexOf, e `lidos`
 * guarda o que cada posicao ja deu: com cada `git` relendo os comentarios seguintes, 128 KB levavam 35 s (#846).
 */
function proximoLiteral(texto, p, leitor, lidos) {
  const passou = [];
  while (!lidos.has(p)) {
    passou.push(p);
    leitor.lastIndex = p;
    const s = leitor.exec(texto);
    const fim = leitor.lastIndex;
    const bloco = s && s[1] === "/*";
    const fimDoComentario = s && s[1] ? proximaMarca(texto, bloco ? "*/" : "\n", fim, lidos) : -1;
    if (fimDoComentario === -1) {
      lidos.set(p, s && !s[1] ? { ini: fim - 1 - s[3].length, fim, texto: s[3] } : null);
      break;
    }
    p = fimDoComentario + (bloco ? 2 : 0);
  }
  const achado = lidos.get(p);
  for (const q of passou) lidos.set(q, achado);
  return achado;
}
// Antes do primeiro argumento, nome, numero e chamada tambem sao opcao ({cwd: dir, args: [...]}). Depois dele a
// leitura para ali: seguir levava a listas que nao sao do git ({timeout: 5000, ignore: ['.']}).
const LEITOR_ANTES_DO_ARGUMENTO = leitorDeLista(TEXTO_ENTRE_ASPAS + "|" + NOME_OU_CHAMADA);
const LEITOR_DEPOIS_DO_ARGUMENTO = leitorDeLista(TEXTO_ENTRE_ASPAS);
// Opcao do git cujo valor e prosa, nunca comando (-m, -am, --message, --grep).
const OPCAO_DE_TEXTO = /^(?:-[a-z]*m|--message|--grep)$/;
// A mesma opcao com o valor colado no literal: "-mtexto", "--message=texto".
const TEXTO_COLADO = /^(?:-[a-z]*m|--(?:message|grep)=)/;

/**
 * D5 (zerar-issues-17): `spawnSync('git',['add','-A'])`, `subprocess.run(["git",
 * "add", "-A"])` e `new Deno.Command('git', {args: ['add', '-A']})` -- o comando em
 * lista de strings. Acha cada literal `git` entre aspas (com caminho e `.exe`:
 * `'/usr/bin/git'`, `'git.exe'`) e o estende enquanto vier, depois de espacos,
 * quebras de linha, virgulas, colchetes, chaves, parenteses, comentario de bloco e
 * chave de objeto (`args:`), comentario de linha inteiro (`#`, `//`), outro literal
 * completo de mesma aspa na abertura e no fechamento. Devolve `{ ini, fim, conteudos }`:
 * o intervalo inteiro e, de cada literal, inicio e fim do miolo e onde comeca a mensagem com aspa dentro (senao
 * Infinity).
 * Do programa so as tres letras `git` ficam visiveis, o `argv[0]` repetido (`execvp('git', ['git', ...])`) sai, e a lista
 * de palavras do Ruby (`%w[git add -A]`) tambem conta, em qualquer posicao (#801).
 */
function trechosDeListaGit(texto) {
  const achados = [];
  const lidosAntes = new Map();
  const lidosDepois = new Map();
  // #846 D3: caminho com espaco so conta se comeca por raiz (unidade, barra, ponto, til, variavel);
  // sem isso a frase "veja a pasta docs/git" virava o programa git.
  const re = /(['"`])((?:(?:[A-Za-z]:|[\\/.~$%{#])[^'"`\n]*[\\/]|[^\s'"`]*[\\/])?git(?:\.exe)?)\1/gi;
  let m;
  while ((m = re.exec(texto)) !== null) {
    // #801 D2: do programa so o nome git fica visivel; o espaco de 'C:/Program Files/...' partia o comando.
    const inicioNome = m.index + 1 + m[2].length - m[2].replace(/^[\s\S]*[\\/]/, "").length;
    const conteudos = [[inicioNome, inicioNome + 3]];
    let fim = m.index + m[0].length;
    let s;
    let primeiro = true;
    let anterior = "";
    while ((s = (primeiro
      ? proximoLiteral(texto, fim, LEITOR_ANTES_DO_ARGUMENTO, lidosAntes)
      : proximoLiteral(texto, fim, LEITOR_DEPOIS_DO_ARGUMENTO, lidosDepois))) !== null) {
      // #846 D2: 'git' numa lista aberta depois do primeiro argumento comeca outro comando
      // ([['git','status'],['git','add','-A']]); na mesma lista e argumento (['git','add','git','-A']).
      if (!primeiro && NOME_GIT.test(s.texto) && /[[({]/.test(texto.slice(fim, s.ini - 1))) break;
      // #846 D2: literal com aspa dentro so e texto como valor de mensagem; em 'git rebase --exec "git commit -am 'x'"'
      // ou no trecho entre duas strings que sobra de "usa 'git'", encerra a leitura e o resto e lido como comando.
      const comAspa = /['"`]/.test(s.texto);
      const colado = OPCAO_DE_TEXTO.test(anterior) ? [""] : TEXTO_COLADO.exec(s.texto);
      if (comAspa && !colado) break;
      anterior = s.texto;
      // #801 D1: execvp('git', ['git', ...]): o literal seguinte ao programa que tambem e git e o argv[0].
      if (!(primeiro && NOME_GIT.test(s.texto))) conteudos.push([s.ini, s.fim - 1, comAspa ? s.ini + colado[0].length : Infinity]);
      primeiro = false;
      fim = s.fim;
    }
    achados.push({ ini: m.index, fim, conteudos });
    re.lastIndex = fim;
  }
  // #801 D4: lista de palavras do Ruby (%w[git add -A]); fica visivel o miolo, sem o delimitador de fechamento.
  const rw = /%[wW](?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\}|<([^>]*)>)/g;
  while ((m = rw.exec(texto)) !== null) {
    const miolo = m[1] ?? m[2] ?? m[3] ?? m[4];
    const inicioDoMiolo = m.index + 3;
    // Em qualquer posicao, inclusive citado numa string: a trava falha fechada. Isentar "dentro de
    // string" era contornavel por `?'`, regex com aspa e interpolacao `"#{system(*%w[git add -A])}"`.
    if (/^\s*git(?:\s|$)/.test(miolo)) {
      achados.push({ ini: m.index, fim: m.index + m[0].length, conteudos: [[inicioDoMiolo, inicioDoMiolo + miolo.length]] });
    }
  }
  return achados;
}

/**
 * Onde acaba o comando git que parou numa aspa em `p` (#846 D1). A aspa que abre uma citacao dentro da
 * string em volta nao encerra: em "git commit -m 'veja git add -A'" a mensagem e argumento, e o comando segue
 * depois dela ate `;`, `|`, `&`, `)`, fim de linha ou a aspa de fora. A citacao que passaria de `fimDaString`
 * (Infinity fora de string, como no heredoc de shell) ou que nao fecha encerra. So abre citacao a aspa depois de
 * espaco, `=`, `:`, `$`, `-m`, `-S` ou `-G`: colada na palavra, como em sh('git status'), ela fecha a string, e tambem
 * fecha a que e igual a de antes do `git` (`abre`), como em sh('git status ' + x). A citacao so decide onde vai o
 * `;`: o texto pulado continua lido, entao citacao mal pareada deixa a leitura como era antes da #846, sem
 * esconder comando. `citacoes`, se vier, recebe o [inicio, fim) de cada citacao pulada.
 */
function fimDoComando(texto, p, fimDaString, abre, citacoes) {
  // Aspa escapada fecha na proxima escapada. Aspa comum pula os escapes ("o \"x\"") e segue pela emenda do shell
  // que poe a propria aspa na palavra: 'don'\''t', 'don'"'"'t' (com barra a mais quando o comando esta numa string).
  const citacao = /(?<=[\s=:$]\\?|\s-(?:[a-zA-Z]*m|[SG])\\?)(?:(?<=\\)(["'`])(?:(?!\\\1)[^\n])*\\\1|(?<!\\)(["'`])(?:\\[^\n]|(?!\2)[^\\\n]|\2(?:\\{1,2}\2|\\{0,2}(?!\2)(["'])\2\\{0,2}\3)\2)*\2)[^'"`;|&)\n]*/y;
  while (/["'`]/.test(texto[p] || "")) {
    if (texto[p] === abre && texto[p - 1] !== "\\") return p;
    citacao.lastIndex = p;
    const m = citacao.exec(texto);
    if (!m || citacao.lastIndex > fimDaString) return p;
    // O que vem depois da citacao nao tem aspa: a ultima aspa do trecho e a que fecha.
    if (citacoes) citacoes.push([p, p + 1 + Math.max(...["'", '"', "`"].map((aspa) => m[0].lastIndexOf(aspa)))]);
    p = citacao.lastIndex;
  }
  return p;
}

/**
 * Corpo de script nao-shell: tudo fica em branco, exceto os trechos `git ...`
 * (ate aspa, `;`, `|`, `&`, `)` ou fim de linha) e o comando em lista de strings
 * (D5): ali so o miolo de cada literal fica, e o resto do intervalo -- aspas,
 * virgulas, colchetes, comentario, chave de objeto, quebra de linha -- vira espaco,
 * para a analise ler um comando so. As pontas do intervalo e o caractere que encerra um
 * comando corrido (`fimDoComando`) viram `;`, para dois comandos da mesma linha nao virarem um (#846).
 * Comprimento preservado; as quebras de linha de
 * fora da lista tambem.
 *
 * `restoDoComando` (#855) e uma leitura A MAIS, nunca no lugar da outra: mostra tambem o que vem
 * depois de um argumento entre aspas (`git commit -m "fix" -a`), com a citacao no papel de um
 * argumento so. O `git` de dentro da citacao fica fora desta leitura; a outra continua a le-lo.
 */
function mascaraSoGit(trecho, chavesIntactas, restoDoComando) {
  const chars = trecho.replace(/[^\n]/g, " ").split("");
  const re = /\bgit\b[^'"`;|&)\n]*/g;
  // Strings na ordem do texto (so as de aspa tripla e crase atravessam linha): dizem onde fecha a string em
  // volta de cada comando.
  const strings = /\\[\s\S]|("""|'''|`)(?:\\[\s\S]|(?!\1)[^\\])*\1|(["'])(?:\\.|(?!\2)[^\\\n])*\2/g;
  let volta = strings.exec(trecho);
  let citado = 0;
  let m;
  while ((m = re.exec(trecho)) !== null) {
    if (restoDoComando && m.index < citado) continue;
    // Interpolacao (#{dir}, ${dir}, {dir}) e argumento: as chaves saem como `_`, senao o segmentador partia o
    // comando no `}` e o "-A" que vinha depois se perdia. A troca esconde o "-A" colado nela (`-A{x}`) e junta os
    // blocos de `if (1) {git status} else {git add -A}`: o staging le tambem com `chavesIntactas` (#846 D6).
    const semChaves = (t) => chavesIntactas ? t : t.replace(/\{[^{}]*\}/g, (g) => "_" + g.slice(1, -1) + "_");
    // #860: a contrabarra da aspa que fecha (`system("bash -c \\"git add -A\\"")`) nao e do argumento.
    const fechaEscapada = /["'`]/.test(trecho[m.index + m[0].length] || "");
    let fim = m[0].length;
    if (fechaEscapada) while (fim > 0 && m[0][fim - 1] === "\\") fim -= 1;
    const visivel = semChaves(m[0].slice(0, fim) + " ".repeat(m[0].length - fim));
    for (let k = 0; k < visivel.length; k++) chars[m.index + k] = visivel[k];
    while (volta && strings.lastIndex <= m.index) volta = strings.exec(trecho);
    const aspa = volta && volta.index < m.index ? volta[1] || volta[2] : "";
    // #846 D1: o que encerra o comando vira `;`. Em branco, dois comandos da mesma linha viravam um so.
    // Dentro da citacao de um comando anterior (`citado`) nao separa: o `git` dali e texto do argumento.
    if (m.index < citado) continue;
    // Aspa dobrada antes do `git` e a tripla do Python, que admite a simples dentro.
    const abre = trecho[m.index - 2] === trecho[m.index - 1] ? "" : trecho[m.index - 1];
    const citacoes = restoDoComando ? [] : null;
    citado = fimDoComando(trecho, m.index + m[0].length, aspa ? strings.lastIndex - aspa.length : Infinity, abre, citacoes);
    for (let c = 0; citacoes && c < citacoes.length; c++) {
      const [a, z] = citacoes[c];
      // Aspa escapada (`system("git add \\".\\"")`): a contrabarra faz parte do delimitador.
      const escapada = trecho[a - 1] === "\\" && trecho[z - 2] === "\\" ? 1 : 0;
      if (escapada) chars[a - 1] = " ";
      const miolo = trecho.slice(a + 1, z - 1 - escapada);
      // Palavra simples aparece como o shell a entrega (`git add '.'`); o resto vira `_`. A aspa de
      // abertura vira espaco para nao colar na opcao: `-am'fix'` continua com o `-am` visivel.
      const texto = /^[\w./:*-]+$/.test(miolo) ? " " + miolo + " ".repeat(1 + escapada) : " " + "_".repeat(z - a - 1);
      const depois = semChaves(trecho.slice(z, c + 1 < citacoes.length ? citacoes[c + 1][0] : citado));
      for (let k = 0; k < texto.length; k++) chars[a + k] = texto[k];
      for (let k = 0; k < depois.length; k++) chars[z + k] = depois[k];
    }
    if (citado < trecho.length && trecho[citado] !== "\n") chars[citado] = ";";
  }
  const listas = trechosDeListaGit(trecho);
  const interior = new Uint8Array(trecho.length);
  for (const lista of listas) interior.fill(1, lista.ini + 1, lista.fim);
  for (const lista of listas) {
    for (let k = lista.ini; k < lista.fim; k++) chars[k] = " ";
    // #846 D1: abertura e fechamento nunca sao conteudo. Lista que comeca dentro de outra nao separa: o `;`
    // partiria a de fora.
    if (!interior[lista.ini]) chars[lista.ini] = chars[lista.fim - 1] = ";";
    for (const [a, z, mensagem] of lista.conteudos) {
      // #846 D2: mensagem com aspa dentro ("don't use git add -A") conta como um argumento, sem ser lida;
      // a opcao colada nela ("-amdon't") continua visivel, separada por espaco. Chave e separador do shell num
      // argumento ("a (b); c") saem como `_`, senao partem o comando. Com `shell: true` eles separam de verdade
      // (['git','status','&&','git','add','-A']), e quem ve isso e a leitura com `chavesIntactas` (D6).
      // A string com prefixo do Python (f'./{d}') nao era lida na 2.45.3; nela a troca vale nas duas leituras.
      const comoEsta = chavesIntactas && !/[a-z]['"]$/i.test(trecho.slice(Math.max(0, a - 2), a));
      const separador = comoEsta ? /(?!)/ : /[{}();|&]/;
      for (let k = a; k < z; k++) chars[k] = k >= mensagem ? (k === mensagem && k > a ? " " : "_") : trecho[k] === "\n" ? " " : separador.test(trecho[k]) ? "_" : trecho[k];
    }
  }
  return chars.join("");
}

// #724 (zerar-issues-17): o corpo comeca depois da linha LOGICA que abre o heredoc,
// como em `corpoDeHeredoc`. Com `cat <<'A' \` + quebra + `> x; git add -A`, a mascara
// comecava na primeira quebra fisica e apagava o comando da continuacao.
function inicioDoCorpo(fora, i) {
  const fl = fimDaLinhaLogica(fora, i);
  return fl === -1 ? fora.length : fl + 1;
}

/**
 * Copia de `tokensSeparados` em que o token ENTRE ASPAS (que nao e texto de comando)
 * fica inteiro, sem separar operador de dentro dele, e a contrabarra escapa. E a
 * leitura do resto do comando na classificacao do destino do heredoc (#737, D4):
 * `echo "a|b"` nao pode virar dois comandos.
 */
function tokensSeparadosQ(texto) {
  const limpo = String(texto).replace(/\\\r?\n/g, " ");
  let brutos;
  try { brutos = tokensComAspas(limpo, { contrabarra: true }); } catch {
    return limpo.replace(/\n/g, " ; ").split(/\s+/).flatMap(separarOperadores);
  }
  const saida = [];
  let anterior = null;
  for (const t of brutos) {
    if (anterior && typeof anterior.fim === "number" && typeof t.ini === "number" && limpo.slice(anterior.fim, t.ini).includes("\n")) saida.push(";");
    const v = String(t.v);
    if (/[\s<>|;&()]/.test(v) && proximoEhTextoDeComando(saida)) {
      saida.push(";", ...tokensSeparadosQ(v), ";");
      const sem = semChaveDeConfig(v);
      if (sem !== v) saida.push(...tokensSeparadosQ(sem), ";");
    }
    else saida.push(...(t.q ? [v] : separarOperadores(v)));
    anterior = t;
  }
  return saida;
}

/*
 * Classificacao do destino do heredoc (#737, design 2026-12-10-heredoc-inverter).
 *
 * O padrao era o inverso: o corpo era dado, e so virava codigo quando a lib reconhecia
 * um jeito de executar o arquivo gravado -- uma lista que nao fecha (24+ formas nas
 * revisoes). Agora o corpo so e dado quando vai para um consumidor de uma lista
 * FECHADA (D2), ou para interpretador nao-shell (D3, que mantem a #780 e a D6 da
 * zerar-issues-17). Qualquer outro destino, ou qualquer duvida, e `analisado`.
 */

// D2.5: leitores do arquivo, isolados (fora de pipe e de `$(...)`).
const VISORES = new Set(["cat", "head", "tail", "wc", "ls", "rm", "stat", "test", "[", "grep", "file", "sha256sum", "md5sum", "du", "echo", "printf", "true", "od", "cygpath"]);
const PALAVRAS_DE_SHELL = ["for", "do", "done", "in", "if", "then", "else", "elif", "fi", "while", "until", "case", "esac", "select", "function", "{", "}", "[[", "]]", "!", "time", "eof", "exit", "return", "shift", "wait", "read", "false", "local", "export", "set", "unset", "readonly", "declare"];
const FILTROS = ["cut", "sort", "uniq", "tr", "egrep", "fgrep", "rg", "diff", "cmp", "tee", "basename", "dirname", "realpath", "readlink", "jq", "xxd", "base64", "tac", "nl", "column", "paste", "comm", "fold", "which", "type", "command", "node-version"];
// D4: comandos que o resto do comando pode ter sem o corpo deixar de ser dado.
const ALLOW_RESTO = new Set([...VISORES, ...PALAVRAS_DE_SHELL, ...FILTROS, "git", "gh", "cd", "mkdir", "pwd", "date", "sleep", ":", "touch"]);
// D2.6: subcomandos internos do git (alias nao sombreia builtin).
const GIT_BUILTINS = new Set(["add", "am", "apply", "archive", "blame", "branch", "bundle", "cat-file", "check-ignore", "checkout", "cherry", "cherry-pick", "clean", "clone", "commit", "describe", "diff", "fetch", "format-patch", "grep", "init", "log", "ls-files", "ls-remote", "ls-tree", "merge", "merge-base", "mv", "notes", "pull", "push", "reflog", "remote", "reset", "restore", "revert", "rev-list", "rev-parse", "rm", "shortlog", "show", "stash", "status", "switch", "tag", "worktree", "version", "help", "gc", "prune", "symbolic-ref", "update-ref", "for-each-ref", "hash-object", "write-tree", "commit-tree", "read-tree", "diff-tree", "diff-index", "count-objects", "fsck", "--version"]);
const GRAVAM_REDIR = /^(?:\d*>[>|]?|&>>?)$/;

function limitesDaLinhaDoHeredoc(fora, i) {
  let ini = i;
  while (ini > 0 && fora[ini - 1] !== "\n") ini--;
  let fim = fimDaLinhaLogica(fora, i);
  if (fim === -1) fim = fora.length;
  return { ini, fim };
}

function fimDoTokenDoDelimitador(fora, i) {
  let j = i + 2;
  if (fora[j] === "-") j++;
  while (fora[j] === " " || fora[j] === "\t") j++;
  if (fora[j] === "'" || fora[j] === '"') {
    const q = fora[j]; j++;
    while (j < fora.length && fora[j] !== q) j++;
    if (j < fora.length) j++;
  } else {
    while (j < fora.length && !" \t\n;&|)<>".includes(fora[j])) j++;
  }
  return j;
}

// Aspa aberta e nao fechada em `s`. `$'...'` (ANSI-C) aceita `\'` dentro.
function aspaDesbalanceada(s) {
  let simples = false, ansi = false, duplas = false;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (ansi) { if (c === "\\") { k++; continue; } if (c === "'") ansi = false; continue; }
    if (simples) { if (c === "'") simples = false; continue; }
    if (c === "\\") { k++; continue; }
    if (duplas) { if (c === '"') duplas = false; continue; }
    if (c === "$" && s[k + 1] === "'") { ansi = true; k++; continue; }
    if (c === "'") simples = true;
    else if (c === '"') duplas = true;
  }
  return simples || ansi || duplas;
}

// D5: o `${` so e duvidoso multilinha (a chave nao fecha na mesma linha fisica) ou
// com aspa solta dentro. `${x:-$'\''}<<'A'` (controle R3b) fecha e e balanceado.
function chaveDuvidosa(linha) {
  for (let p = linha.indexOf("${"); p !== -1; p = linha.indexOf("${", p + 2)) {
    let prof = 0, fecha = -1;
    for (let k = p + 2; k < linha.length; k++) {
      const c = linha[k];
      if (c === "\n") break;
      if (c === "\\") { k++; continue; }
      if (c === "$" && linha[k + 1] === "{") { prof++; k++; continue; }
      if (c === "}") { if (prof === 0) { fecha = k; break; } prof--; }
    }
    if (fecha === -1) return true;
    if (aspaDesbalanceada(linha.slice(p + 2, fecha))) return true;
  }
  return false;
}

// `${...}` fechado na mesma linha vira uma palavra so, para o tokenizador nao partir a
// linha nas chaves e perder o comando (`echo ${x:-$'\''}<<'A'`, controle R3b).
function neutralizarChaves(linha) {
  let saida = "";
  let k = 0;
  while (k < linha.length) {
    if (linha[k] === "$" && linha[k + 1] === "{") {
      let prof = 0, fecha = -1;
      for (let j = k + 2; j < linha.length; j++) {
        const c = linha[j];
        if (c === "\n") break;
        if (c === "\\") { j++; continue; }
        if (c === "$" && linha[j + 1] === "{") { prof++; j++; continue; }
        if (c === "}") { if (prof === 0) { fecha = j; break; } prof--; }
      }
      if (fecha !== -1) { saida += "__expansao__"; k = fecha + 1; continue; }
    }
    saida += linha[k];
    k++;
  }
  return saida;
}

function construcoesDuvidosas(fora, i) {
  const { ini, fim } = limitesDaLinhaDoHeredoc(fora, i);
  const linha = fora.slice(ini, fim);
  const resto = fora.slice(fimDoTokenDoDelimitador(fora, i), fim);
  const achados = [];
  if (chaveDuvidosa(linha)) achados.push("${");
  if (/`/.test(linha)) achados.push("crase");
  if (/\$\(\(/.test(linha)) achados.push("$((");
  if (/[<>]\(/.test(linha)) achados.push("<( ou >(");
  if (/(?:^|[^\d&])>&\s*(?:[3-9]|\d{2,}|\$)/.test(linha)) achados.push(">&N (descritor)");
  if (aspaDesbalanceada(resto)) achados.push("aspa desbalanceada apos o heredoc");
  return achados;
}

// D2.6: git sem config injetada (`-c`, `--config-env`, `GIT_CONFIG_*`) e com subcomando interno.
function gitInerte(toks, ini, fim) {
  const sub = toks.slice(ini, fim);
  if (sub.some((t) => t === "-c" || /^--config-env/.test(t) || /^GIT_CONFIG/.test(t) || /^-c.+=/.test(t))) return false;
  // Flag que executa comando (`git grep -O sh`, `fetch --upload-pack=...`): nao e inerte.
  // O git aceita abreviacao de opcao longa (`--upload-p=`), entao vale o prefixo.
  const PERIGOSAS = ["--exec", "--open-files-in-pager", "--upload-pack", "--receive-pack", "--config", "--config-env"];
  const COM_VALOR = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"]);
  let subcomando = null;
  const SEM_VALOR = new Set(["--no-pager", "-p", "--paginate", "-P", "--bare", "--no-replace-objects", "--literal-pathspecs", "--no-optional-locks", "--glob-pathspecs", "--noglob-pathspecs", "--icase-pathspecs", "--version", "--help"]);
  for (let k = sub.findIndex((t) => nomeBase(t) === "git") + 1; k < sub.length; k++) {
    if (COM_VALOR.has(sub[k])) { k++; continue; }
    if (SEM_VALOR.has(sub[k])) continue;
    // Opcao global que esta lista nao conhece: o subcomando fica incerto (falha fechada).
    if (sub[k].startsWith("-")) return false;
    subcomando = sub[k];
    break;
  }
  const U_SEGURO = new Set(["add", "push", "commit", "status", "stash", "ls-files", "diff", "log", "show", "branch", "checkout", "switch", "reset", "rm", "mv", "tag"]);
  for (const t of sub) {
    const nomeDaFlag = t.split("=")[0];
    if (nomeDaFlag.length >= 3 && nomeDaFlag.startsWith("--") && PERIGOSAS.some((p) => p.startsWith(nomeDaFlag))) return false;
    if (/^-[A-Za-z]*O/.test(t)) return false;
    if (/^-[A-Za-z]*u/.test(t) && !U_SEGURO.has(subcomando)) return false;
  }
  const g = sub.findIndex((t) => nomeBase(t) === "git");
  for (let k = g + 1; k < sub.length; k++) {
    const t = sub[k];
    if (t === "-C" || t === "--git-dir" || t === "--work-tree") { k++; continue; }
    if (t.startsWith("-")) continue;
    return GIT_BUILTINS.has(t);
  }
  return true;
}

// Todo trecho abaixo do pipe que comeca em `toks[fim]` e conhecido: interpretador
// nao-shell com script proprio (`node x.js`), ou comando da lista do resto (fora
// `git`/`gh`). `awk '{system($0)}'` nao e. Devolve os inicios dos trechos, ou null.
function pipeParaConsumidorConhecido(toks, fim) {
  const inicios = [];
  let p = fim;
  while (p < toks.length && (toks[p] === "|" || toks[p] === "|&")) {
    p++;
    while (p < toks.length && /^[({]+$/.test(toks[p])) p++;
    const [a2, z2] = trechoEm(toks, p);
    const t2 = lerTrecho(toks, a2, z2);
    const scriptProprio = INTERPRETADORES_NAO_SHELL.has(t2.nome) && t2.posicionais.length > 0 && !t2.stdinComoScript;
    const daLista = t2.nome && ALLOW_RESTO.has(t2.nome) && t2.nome !== "git" && t2.nome !== "gh";
    if (!scriptProprio && !daLista) return null;
    inicios.push(a2);
    p = z2;
    while (p < toks.length && /^[)}]+$/.test(toks[p])) p++;
  }
  return inicios;
}

/**
 * O heredoc em `i` esta dentro de grupo, subshell, substituicao ou laco (`{`, `(`,
 * `$(`, `do`, `then`, `case`) ainda aberto, e o resto do comando tem pipe ou
 * substituicao? Ai a saida dele pode ir para um shell sem estar na mesma linha:
 * `{` + `cat <<'EOF'` + corpo + `EOF` + `} | sh`. Falha fechada.
 */
function saidaDoCompostoPodeIrParaPipe(fora, i, fimH) {
  let prof = 0;
  for (const t of tokensSeparados(semCorposDados(fora.slice(0, i)))) {
    if (/\($/.test(t) || t === "{" || t === "do" || t === "then" || t === "case") prof++;
    else if (/^\)/.test(t) || t === "}" || t === "done" || t === "fi" || t === "esac") prof = Math.max(0, prof - 1);
  }
  // Dentro de composto aberto, o fecho pode mandar a saida para pipe, arquivo ou
  // substituicao (`} | sh`, `} > t.sh`, `done > >(sh)`): falha fechada.
  return prof > 0;
}

/**
 * `git commit -m "$(cat <<'EOF' ... EOF)"`: a saida da substituicao vira texto de
 * argumento de um comando que nao a avalia. So vale com UMA substituicao e sem crase
 * antes do `<<`, e o dono e `git` (commit, tag ou notes, sem config injetada), `gh`
 * (fora de alias, extension e api), `echo` ou `printf`. `eval "$(cat <<...)"` e
 * `bash -c "$(cat <<...)"` seguem analisados.
 */
function donoDaSubstituicaoNaoAvalia(antes) {
  if (antes.includes("`")) return false;
  const p = antes.lastIndexOf("$(");
  if (p === -1 || antes.indexOf("$(") !== p) return false;
  if (!/^\s*cat\s*$/.test(antes.slice(p + 2))) return false;
  const doDono = antes.slice(0, p);
  const corte = Math.max(doDono.lastIndexOf(";"), doDono.lastIndexOf("&"), doDono.lastIndexOf("|"), doDono.lastIndexOf("\n"), doDono.lastIndexOf("("));
  const palavras = doDono.slice(corte + 1).replace(/["']/g, " ").trim().split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return false;
  const dono = normalizarExecutavel(palavras[0]);
  if (dono === "echo" || dono === "printf") return true;
  if (dono === "gh") {
    // Lista fechada: alias e extensao podem ter qualquer nome e avaliar o argumento.
    const [grupo, acao] = palavras.slice(1).filter((w) => !w.startsWith("-"));
    return ["pr", "issue", "release"].includes(grupo) && ["create", "edit", "comment", "review", "close", "merge"].includes(acao);
  }
  if (dono === "git") {
    if (palavras.some((w) => w === "-c" || /^--config-env/.test(w) || /^-c.+=/.test(w))) return false;
    const subc = palavras.slice(1).find((w) => !w.startsWith("-"));
    return subc === "commit" || subc === "tag" || subc === "notes";
  }
  return false;
}

// D2.5: leitor isolado -- nao alimenta pipe e nao esta dentro de `$( )` ou `( )`.
function visorSimples(toks, ini, fim) {
  const prev = ini > 0 ? toks[ini - 1] : null;
  if (prev !== null && !/^(;|&&|\|\||&)$/.test(prev)) return false;
  const next = fim < toks.length ? toks[fim] : null;
  if (next !== null && /^(\||\|&|\))/.test(next)) return false;
  return true;
}

// Os heredocs de um comando, na mesma progressao de `mascararCorposDeHeredoc`.
function heredocsDoTexto(texto) {
  const hs = [];
  const posicoes = posicoesDeOperadorHeredoc(texto);
  let de = 0;
  for (let g = 0; g < 200; g++) {
    const k = posicoes.find((p) => p >= de);
    if (k === undefined) break;
    const h = corpoDeHeredoc(texto, k);
    if (h === null) { de = k + 2; continue; }
    const fh = Math.min(h.fim, texto.length);
    hs.push({ k, h, fh, ic: inicioDoCorpo(texto, k) });
    de = Math.max(fh, k + 2);
  }
  return hs;
}

// Ponto fixo em curso (`classesDoComando`): os heredocs do comando e as posicoes dos que
// ja sairam dado. Fora dele, `semCorposDados` nao mascara nada.
let dadosEmCurso = null;

// Texto sem o corpo dos OUTROS heredocs que o ponto fixo ja decidiu que sao dado: senao
// `bash <<'B'` + `sh t.sh` esconderia o uso do arquivo, e um `sh t.sh` escrito num corpo
// que e dado contaria como uso. `texto` e o comando do ponto fixo, ou um prefixo dele,
// com as mesmas posicoes; corpo que nao cabe inteiro no prefixo fica como esta.
function semCorposDados(texto) {
  if (!dadosEmCurso) return texto;
  let t = texto;
  for (const x of dadosEmCurso.hs) {
    if (!dadosEmCurso.dados.has(x.k) || x.fh > t.length || x.fh <= x.ic) continue;
    t = t.slice(0, x.ic) + t.slice(x.ic, x.fh).replace(/[^\n]/g, " ") + t.slice(x.fh);
  }
  return t;
}

/**
 * Usos do arquivo gravado e o resto do comando (D4). O comando inteiro e tokenizado,
 * com o corpo atual em branco e o `<<` dele neutralizado, para o estado de aspas ser
 * o do comando e nao o de uma fatia. Cada uso do nome ganha uma classe (`inerte`,
 * `naoshell` ou `ruim`); o resto lista os comandos de fora da lista (`foraDaLista`) e
 * os interpretadores nao-shell (`naoShell`).
 */
function usosEResto(fora, i, fimH, alvos) {
  const ic = inicioDoCorpo(fora, i);
  let t = fora.slice(0, ic) + fora.slice(ic, fimH).replace(/[^\n]/g, " ") + fora.slice(fimH);
  t = t.slice(0, i) + "  " + t.slice(i + 2);
  t = semCorposDados(t);
  const antes = tokensSeparadosQ(t.slice(0, i)).length;
  const toks = tokensSeparadosQ(t).slice(antes + 1);
  const usos = [];
  const trechosUsados = new Set();
  // D3 da zerar-issues-17: o arquivo chega a outro nome por copia; os usos do
  // nome novo sao julgados como os do original.
  expandirAlvosPorCopia(toks, alvos);
  for (let k = 0; k < toks.length; k++) {
    const bruto = toks[k];
    const viaFlag = /^--(body-file|file|notes-file)=/.test(bruto);
    const base = nomeBase(String(bruto).replace(/^--(body-file|file|notes-file)=/, ""));
    if (!base || !alvos.has(base)) continue;
    if (k > 0 && GRAVAM_REDIR.test(toks[k - 1])) continue;
    const [ini, fimT] = trechoEm(toks, k);
    trechosUsados.add(ini);
    const tr = lerTrecho(toks, ini, fimT);
    const prev = k > 0 ? toks[k - 1] : "";
    const sub = toks.slice(ini, fimT);
    if (tr.nome === "git" && sub.includes("commit") && (viaFlag || prev === "-F" || prev === "--file")) { usos.push({ rot: "git commit -F", classe: "inerte" }); continue; }
    if (tr.nome === "gh" && (viaFlag || ["--body-file", "-F", "--notes-file"].includes(prev))) { usos.push({ rot: "gh --body-file", classe: "inerte" }); continue; }
    // D10: o arquivo e o stdin de um executor com script proprio (`python s.py < d.txt`).
    if (ehRedirecionamentoDeEntrada(prev) && tr.nome && EXECUTAM_ARQUIVO.has(tr.nome) && executorDeStdin(tr, toks) === null) { usos.push({ rot: tr.nome + " (stdin de script proprio)", classe: "inerte" }); continue; }
    if (INTERPRETADORES_NAO_SHELL.has(tr.nome)) { usos.push({ rot: tr.nome, classe: "naoshell" }); continue; }
    if (tr.nome === "git" && gitInerte(toks, ini, fimT)) { usos.push({ rot: "git (subcomando interno)", classe: "inerte" }); continue; }
    if (VISORES.has(tr.nome) && visorSimples(toks, ini, fimT)) { usos.push({ rot: tr.nome + " (leitura simples)", classe: "inerte" }); continue; }
    // D10: leitor que alimenta pipe sem executor de stdin depois (`cat d.txt | node x.js`).
    // Os trechos de baixo do pipe sao parte deste uso, nao resto.
    const abaixo = VISORES.has(tr.nome) && (toks[fimT] === "|" || toks[fimT] === "|&") ? pipeParaConsumidorConhecido(toks, fimT) : null;
    if (abaixo) {
      for (const a2 of abaixo) trechosUsados.add(a2);
      usos.push({ rot: tr.nome + " | (script proprio)", classe: "inerte" });
      continue;
    }
    // Copia do arquivo: o destino entrou nos alvos e e julgado pelos usos dele.
    if (COPIAM_ARQUIVO.has(tr.nome) && tr.posicionais.length >= 2) {
      const destino = String(toks[tr.posicionais[tr.posicionais.length - 1]]).replace(/^["']+|["']+$/g, "");
      const destinoLiteral = !/[\\/~$`*?[\]{}]/.test(destino) && !destino.startsWith(".");
      const comAlvoDeDiretorio = toks.slice(ini, fimT).some((x) => x === "-t" || /^--target-directory/.test(x) || /^-[A-Za-z]*t$/.test(x));
      const cdAntes = toks.slice(0, ini).some((x) => x === "cd" || x === "pushd");
      if (destinoLiteral && !comAlvoDeDiretorio && !cdAntes) { usos.push({ rot: tr.nome + " (copia)", classe: "inerte" }); continue; }
    }
    usos.push({ rot: tr.nome || "?", classe: "ruim" });
  }
  const foraDaLista = new Set();
  const naoShell = new Set();
  for (let a = 0; a < toks.length;) {
    const [, z] = trechoEm(toks, a);
    if (z > a && !trechosUsados.has(a)) {
      const tr = lerTrecho(toks, a, z);
      if (tr.nome && INTERPRETADORES_NAO_SHELL.has(tr.nome)) naoShell.add(tr.nome);
      if (tr.nome === "git") { if (!gitInerte(toks, a, z)) foraDaLista.add("git (config/alias)"); }
      else if (tr.nome === "gh" && toks.slice(a, z).some((t) => t === "alias" || t === "extension")) foraDaLista.add("gh (alias/extension)");
      else if (tr.nome && !ALLOW_RESTO.has(tr.nome) && !INTERPRETADORES_NAO_SHELL.has(tr.nome)) foraDaLista.add(tr.nome);
    }
    a = z + 1;
  }
  return { usos, foraDaLista: [...foraDaLista], naoShell: [...naoShell] };
}

/**
 * D1: para onde vai o corpo do heredoc que abre em `i` (`h` = `corpoDeHeredoc(cmd, i)`,
 * `fimH` = fim do corpo). Devolve `{ classe, motivo, consumidor }`, com `classe`:
 * - `inerte`: consumidor da lista fechada (D2). O corpo e dado em todos os gates.
 * - `naoshell`: stdin ou arquivo executado so por interpretador nao-shell (D3). O
 *   corpo e dado; o `gate-staging-total` le so os trechos `git` dele.
 * - `analisado`: o resto, e toda duvida (D4, D5, D6). O corpo e lido como shell.
 */
function classificarDestinoDoHeredoc(cmd, i, h, fimH) {
  if (dadosEmCurso) return classificarUm(cmd, i, h, fimH);
  const r = classesDoComando(cmd);
  if (r.classes.has(i)) return r.classes.get(i);
  // Heredoc fora da progressao (segundo `<<` da mesma linha): classe com os dados ja decididos.
  const antes = dadosEmCurso;
  dadosEmCurso = { hs: r.hs, dados: r.dados };
  try { return classificarUm(cmd, i, h, fimH); } finally { dadosEmCurso = antes; }
}

/**
 * Classe de cada heredoc do comando, por ponto fixo: comeca com todo corpo visivel (todo
 * heredoc `analisado`) e mascara so o corpo que sai dado com os outros ja decididos, ate
 * nenhuma classe mudar. Um corpo so vira dado se, com todos os corpos analisados a vista,
 * nada o executa. Custa no maximo N+2 rodadas de N classificacoes; a versao recursiva
 * anterior crescia exponencialmente no numero de heredocs e, no teto de profundidade,
 * deixava de mascarar (revisao do fluxo heredoc-inverter). Sem convergir, tudo analisado.
 */
let cacheDeClasses = { texto: null, r: null };
function classesDoComando(cmd) {
  if (cacheDeClasses.texto === cmd) return cacheDeClasses.r;
  const hs = heredocsDoTexto(cmd);
  const dados = new Set();
  const classes = new Map();
  const antes = dadosEmCurso;
  dadosEmCurso = { hs, dados };
  // Orcamento: cada classificacao tokeniza o comando inteiro, e o ponto fixo faz N delas por
  // rodada; o `gate-fechar-issue` e o `gate-subagente-sem-gh` refazem o ponto fixo a cada
  // heredoc, entao o custo nesses gates cresce com heredocs^2 x bytes. Acima de 16 heredocs,
  // ou de 400.000 nesse produto, tudo analisado (falha fechada). Medido nos sete gates
  // consumidores: dentro do orcamento o acrescimo sobre a base fica abaixo de 1,1 s; acima,
  // o gate processa os corpos como codigo e o custo cresce com o tamanho (+5 s em 940 KB).
  // No corpus de 8.641 comandos reais, um passa do teto (568.575) e o p99,9 e 80.950.
  // Com um heredoc so nao ha outro corpo a decidir: duas classificacoes, custo linear.
  const dentroDoOrcamento = hs.length <= 1 || (hs.length <= 16 && hs.length * hs.length * cmd.length <= 400000);
  let estavel = false;
  try {
    for (let rodada = 0; dentroDoOrcamento && rodada < hs.length + 2 && !estavel; rodada++) {
      estavel = true;
      for (const x of hs) {
        const c = classificarUm(cmd, x.k, x.h, x.fh);
        classes.set(x.k, c);
        const dado = c.classe !== "analisado";
        if (dado !== dados.has(x.k)) {
          if (dado) dados.add(x.k); else dados.delete(x.k);
          estavel = false;
        }
      }
    }
  } finally { dadosEmCurso = antes; }
  if (!estavel) {
    dados.clear();
    for (const x of hs) classes.set(x.k, { classe: "analisado", motivo: "ponto fixo sem convergir", consumidor: "(ponto fixo sem convergir)" });
  }
  const r = { hs, dados, classes };
  cacheDeClasses = { texto: cmd, r };
  return r;
}

// D14 (revisao 5): teto de corpo analisado. Acima dele os sete gates consumidores barram antes
// de segmentar: a inversao (#737) entrega como codigo texto que eles nunca segmentavam, e o
// custo por segmento cresce mais que linear (cinco revisoes acharam um gate de cada vez). O
// piso vem do corpus de 11/12 (9.335 comandos com `<<`): o maior corpo analisado tem 29,8 KB e
// 840 linhas. A calibracao (hooks/testa-heredoc-custo.cjs) pode subir os valores, nunca descer
// do piso.
const TETO_ANALISADO_BYTES = 32768;
const TETO_ANALISADO_LINHAS = 1000;
// Revisao 6: o teto de bytes nao pega N heredocs pequenos. Os gates retokenizam o comando por
// heredoc, e 1.000 vazios custam 5,5 s; 20.000 estouram o tempo do hook e o comando passa. O
// corpus de 11/12 tem no maximo 15 operadores `<<` num comando (9.335 comandos).
const TETO_HEREDOCS = 16;

/**
 * Soma bytes (caracteres) e linhas dos corpos de classe `analisado` do comando. Fora do
 * orcamento de heredocs todo corpo e analisado e conta. Nunca lanca: erro conta como teto
 * estourado (falha fechada).
 */
// Toda ocorrencia de `<<` que nao faz parte de `<<<`, sem olhar aspas nem expansao.
function contaOperadoresBrutos(texto) {
  return (texto.match(/(?<!<)<<(?!<)/g) || []).length;
}

function tetoDoAnalisado(cmd) {
  let bytes = 0;
  let linhas = 0;
  let heredocs = 0;
  try {
    if (typeof cmd !== "string" || !cmd.includes("<<")) return { excede: false, bytes: 0, linhas: 0, heredocs: 0 };
    // Conta antes de classificar: com milhares de heredocs, so classificar ja custa.
    // Heredocs de verdade, pulando o corpo de cada um (`<<` de C++ num corpo nao conta).
    // `heredocsDoTexto` para em 200: acima do teto do mesmo jeito.
    heredocs = heredocsDoTexto(cmd).length;
    // Revisao 7: `posicoesDeOperadorHeredoc` pula `${...}` e aspas duplas, mas o laco de heredoc
    // dos gates nao pula (`x=${y:-$(cat <<'E' ...)}` repetido 20.000 vezes estourava o hook).
    // A contagem bruta de `<<` (sem `<<<`), fora dos corpos que sao dado, so conta a mais:
    // falha fechada. Corpo inerte com `<<` (C++, texto sobre heredoc) sai pela mascara.
    if (heredocs <= TETO_HEREDOCS && contaOperadoresBrutos(cmd) > TETO_HEREDOCS) {
      heredocs = Math.max(heredocs, contaOperadoresBrutos(mascararCorposDeHeredoc(cmd)));
    }
    if (heredocs > TETO_HEREDOCS) return { excede: true, bytes, linhas, heredocs };
    const r = classesDoComando(cmd);
    for (const x of r.hs) {
      const c = r.classes.get(x.k);
      if (!c || c.classe !== "analisado") continue;
      // O corpo da lib traz o \n da ultima linha, antes do delimitador: ele nao conta.
      const bruto = x.h.corpo || "";
      const corpo = bruto.endsWith("\n") ? bruto.slice(0, -1) : bruto;
      bytes += corpo.length;
      if (corpo) linhas += corpo.split("\n").length;
    }
  } catch {
    return { excede: true, bytes, linhas, heredocs, erro: true };
  }
  const excede = bytes > TETO_ANALISADO_BYTES || linhas > TETO_ANALISADO_LINHAS;
  return { excede, bytes, linhas, heredocs };
}

function mensagemDoTeto(t) {
  if ((t.heredocs || 0) > TETO_HEREDOCS) {
    return "O comando tem " + t.heredocs + " operadores `<<` (heredoc ou deslocamento), acima do teto de " + TETO_HEREDOCS +
      ". Acima disso os gates não conseguem analisá-lo a tempo: grave o script com a ferramenta Write e rode o arquivo noutro comando.\n";
  }
  return "Corpo de heredoc lido como código passa de " + Math.round(TETO_ANALISADO_BYTES / 1024) + " KB ou " +
    TETO_ANALISADO_LINHAS.toLocaleString("pt-BR") + " linhas (este tem " + t.bytes + " bytes, " + t.linhas +
    " linhas, em " + (t.heredocs || 0) + " heredocs). Acima disso os gates não conseguem analisá-lo a tempo: grave o script com a ferramenta Write e rode o arquivo noutro comando.\n";
}

function classificarUm(cmd, i, h, fimH) {
  const fora = cmd;
  const analisado = (motivo, consumidor = motivo) => ({ classe: "analisado", motivo, consumidor });
  const inerte = (consumidor) => ({ classe: "inerte", motivo: "inerte", consumidor });
  const naoshell = (motivo, consumidor) => ({ classe: "naoshell", motivo, consumidor });
  if (!h || !h.fechado) return analisado("sem fechamento");
  const duv = construcoesDuvidosas(fora, i);
  if (duv.length) return analisado("construcao duvidosa", "(construcao duvidosa: " + duv.join(", ") + ")");
  if (!h.delimitadorQuotado && /[$`]/.test(h.corpo)) return analisado("sem aspas com expansao", "(delimitador sem aspas com expansao)");
  const { ini, fim } = limitesDaLinhaDoHeredoc(fora, i);
  const linha = fora.slice(ini, fim);
  const toks = tokensSeparados(neutralizarChaves(linha));
  const L = tokensSeparados(neutralizarChaves(fora.slice(ini, i)) + "<<").length - 1;
  let tr = null, a = 0, z = 0;
  if (L >= 0 && /^<<-?$/.test(toks[L] || "")) { [a, z] = trechoEm(toks, L); tr = lerTrecho(toks, a, z); }
  const nome = tr && tr.nome;
  const sub = tr ? toks.slice(a, z) : [];
  const alvos = alvosDaLinha(fora, i);
  let depoisDoTrecho = z;
  // `{ cat <<EOF; } | sh`: o `;` antes do fecho do grupo tambem e pulado.
  while (depoisDoTrecho < toks.length && (/^[)}]+$/.test(toks[depoisDoTrecho]) || (toks[depoisDoTrecho] === ";" && /^[)}]+$/.test(toks[depoisDoTrecho + 1] || "")))) depoisDoTrecho++;
  const aposPipe = toks[depoisDoTrecho] === "|" || toks[depoisDoTrecho] === "|&";
  if (nome === "git") {
    const ix = sub.indexOf("-F");
    if (sub.includes("commit") && ix !== -1 && sub[ix + 1] === "-") return inerte("git commit -F -");
    return analisado("stdin desconhecido", "git (stdin)");
  }
  if (nome === "gh") {
    if (sub.some((t, k) => (t === "--body-file" || t === "-F") && sub[k + 1] === "-")) return inerte("gh --body-file -");
    return analisado("stdin desconhecido", "gh (stdin, outra forma)");
  }
  const saidaArriscada = saidaDoCompostoPodeIrParaPipe(fora, i, fimH);
  if (nome === "tee" || VISORES.has(nome)) {
    if (alvos.size === 0) {
      if (aposPipe) {
        let p2 = depoisDoTrecho + 1;
        while (p2 < toks.length && /^[({]+$/.test(toks[p2])) p2++;
        const [a2, z2] = trechoEm(toks, p2);
        const t2 = lerTrecho(toks, a2, z2);
        if (!saidaArriscada && INTERPRETADORES_NAO_SHELL.has(t2.nome) && pipeParaConsumidorConhecido(toks, z2) !== null) return naoshell("pipe para nao-shell", nome + " | " + t2.nome);
        return analisado("pipe", nome + " | " + (t2.nome || "?"));
      }
      const antesNaLinha = linha.slice(0, linha.indexOf("<<"));
      if (/\$\(|`/.test(antesNaLinha)) {
        // O `$(` da propria linha e o do dono; o composto que importa e o de ANTES da linha.
        // O resto do comando do dono, depois do corpo, nao pode mandar a saida adiante:
        // `echo $(cat <<'EOF' ...) | sh`. Vai ate o primeiro `;`, `&&`, `||` ou quebra.
        // A continuacao `\`+quebra junta as linhas antes do corte; aspa, crase ou
        // contrabarra depois do `)"` da substituicao tornam o corte incerto (falha fechada).
        // Entre a linha de fecho do heredoc e o `)` da substituicao so cabe espaco: comando ali
        // (`EOF\n; true) | sh`) esconderia o pipe do corte abaixo, entao falha fechado.
        const aposFecho = fora.slice(Math.min(fimH, fora.length)).replace(/\\\r?\n/g, " ");
        const fechoDireto = /^\s*\)/.test(aposFecho);
        const restoDoDono = aposFecho.replace(/^\s*/, "").split(/;|&&|\|\||\n/)[0];
        const depoisDoFecho = restoDoDono.replace(/^\)"?/, "");
        const saidaSegue = !fechoDireto || /\||[<>]/.test(restoDoDono) || /["'`\\]/.test(depoisDoFecho);
        if (!saidaSegue && !saidaDoCompostoPodeIrParaPipe(fora, ini, fimH) && donoDaSubstituicaoNaoAvalia(antesNaLinha)) return inerte(nome + " dentro de $(...) de comando que nao avalia");
        return analisado("substituicao", nome + " dentro de $(...)");
      }
      if (saidaArriscada) return analisado("dentro de composto com pipe", nome + " em grupo/laco");
      return inerte(nome + " (stdout)");
    }
    const rot = nome === "tee" ? "tee > arq" : "cat > arq";
    const resto = usosEResto(fora, i, fimH, alvos);
    const usos = resto.usos;
    const ruins = usos.filter((u) => u.classe === "ruim");
    if (ruins.length) return analisado("arquivo usado por comando fora da lista", rot + " -> " + [...new Set(ruins.map((u) => u.rot))].sort().join("+"));
    if (resto.foraDaLista.length > 0) return analisado("resto do comando tem comando fora da lista");
    const nao = usos.filter((u) => u.classe === "naoshell");
    if (!nao.length && resto.naoShell.length) return naoshell("interpretador nao-shell no resto (referencia nao literal)", rot + " -> (resto: " + resto.naoShell.sort().join("+") + ")");
    if (nao.length) return naoshell("arquivo executado so por nao-shell", rot + " -> " + [...new Set(nao.map((u) => u.rot))].sort().join("+"));
    return inerte(rot + " -> " + (usos.length ? [...new Set(usos.map((u) => u.rot))].join("+") : "(sem uso do nome)"));
  }
  if (nome && INTERPRETADORES_NAO_SHELL.has(nome)) {
    // A saida do script pode ir para um shell (`python - <<'PY' | sh`).
    if (saidaArriscada) return analisado("dentro de composto com pipe", nome + " em grupo/laco");
    if (aposPipe && pipeParaConsumidorConhecido(toks, depoisDoTrecho) === null) return analisado("pipe", nome + " | ?");
    if (executorDeStdin(tr, toks)) return naoshell("stdin de interpretador nao-shell", nome + " (stdin)");
    return naoshell("stdin e dado do script", nome + " <script> (stdin e dado)");
  }
  return analisado("stdin de " + (nome || "?"), nome ? nome + " (stdin, outro comando)" : "(sem comando legivel)");
}

/**
 * D1 (zerar-issues-4, #258): troca o CORPO de um heredoc por espacos,
 * preservando o comprimento da string, quando aquele corpo e mesmo DADO.
 *
 * Por que MASCARAR e nao recortar. O indice do segmento onde o `git
 * add`/`commit` casou e usado para consultar `cwdPorSegmento` (H1, rodada 5,
 * lote 3). As duas travessias tem de ver a MESMA string: recortar o corpo
 * mudaria os deslocamentos e o indice passaria a apontar para outro segmento.
 * Espaco no lugar de cada caractere mantem todo deslocamento. O `\n` e
 * preservado porque e separador de comando.
 *
 * Por que isto conserta a #258. O gatilho nao era o heredoc nem a citacao de
 * comando git: era o `.` que abre frase depois de `)` -- `(folga de 2 B). Ele
 * sobe.` --, que `posicaoDeComando` le como o builtin `source`, fazendo o gate
 * bloquear por "comando dinamico".
 *
 * Quem decide e a classe do destino (#737, `classificarDestinoDoHeredoc`), por
 * lista fechada: o `<<` tem de ser operador (`posicoesDeOperadorHeredoc`), o
 * corpo tem de fechar em linha propria, e corpo de delimitador sem aspas com `$`
 * ou crase expande e e analisado. Depois disso:
 * - `inerte` (consumidor da lista: `git commit -F`, `gh --body-file`, `cat`/`tee`
 *   para arquivo e leitores, com o resto do comando todo conhecido): corpo em branco;
 * - `naoshell` (`python -`, `node -`, arquivo executado so por interpretador
 *   nao-shell): em branco, ou so os trechos `git` com `{ scriptNaoShell: true }`;
 * - `analisado` (qualquer outro destino e toda duvida): o corpo fica como esta, ou
 *   so os trechos `git` com `{ scriptNaoShell: true, soGitNoAnalisado: true }`,
 *   que e a segunda passada do `gate-staging-total` (D9).
 *
 * Falha fechada e o unico default aceitavel aqui: este gate existe por um
 * `git add -A` que varreu o trabalho de outra sessao.
 *
 * Movida de `hooks/gate-staging-total.cjs` para `hooks/lib/heredoc.cjs` na
 * Issue #263 (zerar-issues-5, tarefa 2): `gate-mensagem-commit.cjs` tambem
 * precisa isentar corpo de heredoc, e as duas travas nao podiam duplicar a
 * logica sem duplicar tambem o risco de uma desalinhar da outra.
 */
function mascararCorposDeHeredoc(cmd, opcoes = {}) {
  let fora = cmd;
  let de = 0;
  const soGit = opcoes.scriptNaoShell === true;
  for (let guarda = 0; guarda < 200; guarda++) {
    const i = posicoesDeOperadorHeredoc(fora).find((p) => p >= de);
    if (i === undefined) break;
    const heredoc = corpoDeHeredoc(fora, i);
    if (heredoc === null) { de = i + 2; continue; }
    const fimDoHeredoc = Math.min(heredoc.fim, fora.length);
    const inicio = inicioDoCorpo(fora, i);
    // A classe sai do comando original, decidida uma vez para todos os heredocs (ponto fixo):
    // as duas passadas do staging veem as mesmas classes, qualquer que seja a mascara.
    const { classe } = classificarDestinoDoHeredoc(cmd, i, corpoDeHeredoc(cmd, i), fimDoHeredoc);
    if (fimDoHeredoc > inicio) {
      const corpo = fora.slice(inicio, fimDoHeredoc);
      let mascarado = null;
      if (classe === "inerte") mascarado = corpo.replace(/[^\n]/g, " ");
      else if (classe === "naoshell") mascarado = soGit ? mascaraSoGit(corpo, opcoes.chavesIntactas, opcoes.restoDoComando) : corpo.replace(/[^\n]/g, " ");
      else if (soGit && opcoes.soGitNoAnalisado === true) mascarado = mascaraSoGit(corpo, opcoes.chavesIntactas, opcoes.restoDoComando);
      if (mascarado !== null) fora = fora.slice(0, inicio) + mascarado + fora.slice(fimDoHeredoc);
    }
    de = Math.max(fimDoHeredoc, i + 2);
  }
  return fora;
}

/**
 * Texto do comando que vem DEPOIS da linha do delimitador de um heredoc (#706).
 * `fim` é o índice logo após essa linha, como devolve `corpoDeHeredoc`.
 *  - Delimitador seguido de `\n` e de mais um comando: `cmd[fim - 1]` é a quebra
 *    que separa o próximo comando. Ela volta, para o segmentador partir ali.
 *  - Delimitador no fim do comando: `fim === cmd.length` e `cmd[fim - 1]` é o
 *    ÚLTIMO CARACTERE DO DELIMITADOR. Devolvê-lo colava `F` em `novo.md` (#706).
 *    Nesse caso o resto é vazio.
 */
function restoDepoisDoHeredoc(cmd, fim) {
  if (fim <= 0 || fim >= cmd.length) return '';
  return cmd[fim - 1] === '\n' ? cmd.slice(fim - 1) : cmd.slice(fim);
}

module.exports = {
  INTERPRETADORES_DE_HEREDOC,
  restoDepoisDoHeredoc,
  corpoDeHeredoc,
  linhaDoHeredocTemInterpretador,
  normalizarExecutavel,
  fimDaLinhaLogica,
  extrairComandoDoHeredoc,
  posicoesDeOperadorHeredoc,
  EXECUTAM_ARQUIVO,
  alvoDoRedirecionamentoEhExecutadoDepois,
  INTERPRETADORES_NAO_SHELL,
  executoresDoAlvo,
  mascararCorposDeHeredoc,
  classificarDestinoDoHeredoc,
  tokensSeparadosQ,
  tetoDoAnalisado,
  mensagemDoTeto,
  TETO_ANALISADO_BYTES,
  TETO_ANALISADO_LINHAS,
  TETO_HEREDOCS,
};
