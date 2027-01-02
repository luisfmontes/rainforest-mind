#!/usr/bin/env node
/**
 * Tokenização de um segmento de comando e localização da POSIÇÃO DE COMANDO
 * dentro dele — quem é o comando de verdade, pulando wrappers que só
 * repassam (`env`, `sudo`, `time`, ...) e as flags deles que consomem valor.
 *
 * Extraído de `hooks/gate-worktree.cjs` (nasceram ali para `procuraCLI`) e
 * generalizado para uso também em `hooks/lib/cwd-efetivo.cjs` (rodada 6,
 * lote 3, 2026-09-03): o K2 do auditor achou `cwdPorSegmento` decidindo se
 * um segmento é um comando `git` por SUBSTRING (`seg.includes("git")`), que
 * casava "git" dentro de "gitignore" citado como argumento de outro comando
 * (`grep -rn -C 3 "gitignore" .`). A mesma noção de posição de comando que
 * `procuraCLI` já usa para achar CLI que escreve resolve o mesmo problema
 * para `git` — em vez de reimplementar, os dois consumidores compartilham
 * este módulo.
 */

/**
 * Quebra em tokens preservando se cada um veio de DENTRO de aspas.
 *
 * `q: true` significa "este texto estava entre aspas" — e um `>` ali e TEXTO,
 * nunca redirecionamento. E o conserto de 2026-09-01: um avaliador de repo de
 * terceiro foi barrado rodando
 *   grep -n "qualified_name\|<project>" README.md
 * — comando sem redirecionamento nenhum. O gate casava o `>` de `<project>` no
 * texto cru do comando. `->`, `=>`, generics e tag HTML sao rotina em busca de
 * codigo, entao o falso positivo era diario e empurrava o agente a reescrever
 * comando legitimo ate passar. `palavras()` ja sabia respeitar aspas para achar
 * subcomando de git; a deteccao de escrita e que tinha ficado no regex cru.
 *
 * `opcoes.contrabarra` (Bash): fora de aspas simples, a contrabarra escapa o
 * caractere seguinte, como no bash. So o `gate-fechar-issue` passa a opcao
 * (D8 de gate-segmentador); sem ela o comportamento e o de sempre.
 */
function tokensComAspas(cmd, opcoes = {}) {
  const out = [];
  let atual = "", aspa = null, temAlgo = false, citado = false, primeiraAspa = null;
  // Modos de citação vistos na palavra: '"', "'" e "nu" (fora de aspas). Mais de
  // um é palavra de aspas mistas (`"echo"' \"; x'`): `aspa` guarda só o da
  // primeira aspa, e quem reduz escape pela primeira aspa reduz a palavra
  // inteira com a regra errada. O token sai com `mista: true` (revisão 6 de
  // gate-segmentador); sem mistura, o token não ganha o campo.
  let modos = new Set();
  // `raw` (#699): o texto ORIGINAL da palavra mista com aspa simples. `textoAPartir`
  // o devolve como esta, senao a remontagem pela primeira aspa parte a palavra no
  // meio (`"echo"' " x "; gh issue close 12'` virava `"echo "`, e o gh sumia). So a
  // mistura com aspa simples: `"$P"/x.sh` segue remontada como `"$P/x.sh"` (testa-gate-staging-total).
  let inicioTok = 0;
  let expansaoSolta = false;
  const empurra = (fim) => {
    const t = { v: atual, q: citado, aspa: primeiraAspa };
    // Posição do token no texto recebido (#726, revisão 2 do portaria-publicacao): quem precisa
    // da forma CRUA lê `cmd.slice(t.ini, t.fim)`. Não enumeráveis, para não mudar o que compara
    // ou serializa tokens.
    Object.defineProperty(t, "ini", { value: inicioTok });
    Object.defineProperty(t, "fim", { value: fim });
    // Tem variável ou crase fora das aspas (#900): o bash divide o que ela traz.
    Object.defineProperty(t, "solta", { value: expansaoSolta });
    Object.defineProperty(t, "comEscape", { value: Boolean(opcoes.contrabarra) });
    if (modos.size > 1) {
      t.mista = true;
      // Também a palavra mista com contrabarra: sem a opção `contrabarra`, `"gh"\`
      // e `"eval \"gh` eram remontadas como `"gh\"` e `"eval \gh"`, e o `eval` ou
      // o `bash -c` liam outro texto (revisão 5 da zerar-issues-14).
      if (modos.has("'") || cmd.slice(inicioTok, fim).includes("\\")) t.raw = cmd.slice(inicioTok, fim);
    }
    out.push(t);
  };
  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];
    if (!temAlgo && !/\s/.test(c)) inicioTok = i;
    // D8 (gate-segmentador, Issue #689): com `opcoes.contrabarra` (Bash), fora
    // de aspas simples a contrabarra escapa o caractere seguinte, que nao
    // abre, fecha nem separa. Fora de aspas a contrabarra some (a remocao que
    // o bash faz: `gh\ issue` e a palavra `gh issue`); dentro de aspas duplas
    // o par fica cru para o `desempacota` reduzir (#313). Sem a opcao, nada muda.
    if (opcoes.contrabarra && c === "\\" && aspa !== "'" && i + 1 < cmd.length) {
      atual += aspa === null ? cmd[i + 1] : c + cmd[i + 1];
      modos.add(aspa === null ? "nu" : aspa);
      i += 1;
      temAlgo = true;
      continue;
    }
    if (aspa) {
      if (c === aspa) aspa = null;
      else atual += c;
      temAlgo = true;
    } else if (c === '"' || c === "'") {
      aspa = c; temAlgo = true; citado = true;
      modos.add(c);
      if (primeiraAspa === null) primeiraAspa = c;
    } else if (/\s/.test(c)) {
      if (temAlgo) empurra(i);
      atual = ""; temAlgo = false; citado = false; primeiraAspa = null; modos = new Set(); expansaoSolta = false;
    } else {
      atual += c; temAlgo = true;
      if (c === "$" || c === "\x60") expansaoSolta = true;
      modos.add("nu");
    }
  }
  if (temAlgo) empurra(cmd.length);
  return out;
}

/**
 * Nome de comando, ignorando caminho: um binario com caminho resolve para seu
 * nome.
 *
 * `ehPosicaoDeComando` (rodada 20, lote 3, 2026-09-04 — achado do auditor na
 * 18a revisao): o `!tok.q` existe para um nome CITADO como ARGUMENTO nao virar
 * comando (`echo "gitignore"`, e o `>` dentro de aspas do conserto de
 * 2026-09-01). Mas aplica-lo tambem na POSICAO DE COMANDO deixava passar
 * `"git" add -A` (exit 0, contra exit 2 do `git add -A` puro) no
 * `gate-staging-total`, e `"cp"`/`"tee"`/`"sed"`/`"mv"` citados escapavam do
 * `alvosBashEscrita` do `gate-worktree`. Quem sabe que o token esta na posicao
 * de comando passa `true`, e o token citado conta — mesmo tratamento que
 * `procuraCLI` (gate-worktree.cjs) ja da ao nome de CLI citado, inclusive o
 * desconto do `$` do ANSI-C (A4). Default `false`: quem nao passa preserva o
 * comportamento de antes.
 */
function ehComando(tok, nome, ehPosicaoDeComando = false) {
  if (tok.q && !ehPosicaoDeComando) return false;
  let v = tok.v;
  if (tok.q && v.startsWith("$")) v = v.slice(1); // ANSI-C (A4), como procuraCLI
  // Issue #456: o Windows abre o executavel sem diferenciar caixa, aceita as
  // extensoes do PATHEXT e ignora espaco e ponto no fim do nome — `GIT.EXE`,
  // `git.cmd` e `"C:\x\git.exe "` rodam o mesmo git e passavam batido.
  v = v.replace(/[\s.]+$/, "");
  return new RegExp("(^|[\\\\/])" + nome + "(\\.(exe|cmd|bat|com))?$", "i").test(v);
}

/**
 * Nome de wrapper extraido de um token, removendo aspas e prefixo ANSI-C se
 * necessario. Usado para reconhecer wrappers que foram citados na posicao de
 * comando (R21, rodada 15, lote 4, 2026-09-04): `"env" FOO=1 git add -A`
 * tinha o nome do wrapper entre aspas, entao `posicaoDeComando` nunca passava
 * a checagem de `!tok.q` e `posicaoDeComando` retornava 0 (apontando para o
 * "env" citado em vez de pulá-lo), deixando a posição de comando errada.
 */
function nomeDeWrapper(tok) {
  if (tok.q && tok.v.startsWith("$")) return tok.v.slice(1);
  return tok.v;
}

// Wrappers que REPASSAM o comando adiante, na MESMA posicao de comando — o
// nome da CLI aparece DEPOIS deles. H3 (rodada 5, lote 3, 2026-09-03): antes
// disto, `procuraCLI` casava o nome em QUALQUER posicao do segmento (so
// pulando token citado em posicao de argumento), e `grep -rn claude .` virava
// falso positivo — "claude" ali e um PADRAO DE BUSCA, argumento do grep,
// nunca um comando.
const WRAPPERS_QUE_REPASSAM = new Set([
  "env", "command", "exec", "nohup", "nice", "timeout", "xargs", "sudo", "time", "stdbuf",
  // #694/#703: `builtin` repassa o comando como o `command` (`builtin eval '...'`).
  "builtin",
]);

// Operadores de fronteira de segmento com DOIS caracteres que tem que ser
// consumidos JUNTOS — nunca so o primeiro deles. `|&` (#309, achado 1, revisao
// 2): atalho do bash para `2>&1 |` (liga stderr ao pipe seguinte). A
// fronteira de segmento ja tratava `|` sozinho como divisor incondicional
// (junto com `;`, `\n`, `(`, `)`, `{`, `}`), entao o `&` de `|&` sobrava e
// virava o PRIMEIRO TOKEN do segmento seguinte — `echo hi |& bash -c "gh
// issue close 12"` deixava `bash -c ...` fora da posicao de comando (o token
// inicial era `&`). Medido saindo exit 0 no `gate-fechar-issue.cjs` e no
// `gate-staging-total.cjs`, inclusive na `origin/main` (2026-09-22).
// Exportado para as copias da segmentacao (`gate-fechar-issue.cjs` e
// `cwd-efetivo.cjs`, que `gate-staging-total.cjs`/`gate-mensagem-commit.cjs`
// usam) compartilharem a MESMA lista, em vez de cada uma aprender o operador
// numa rodada diferente.
const OPERADORES_DE_DOIS = new Set(["|&"]);

// Palavras reservadas do shell que precedem um comando sem SEREM o comando —
// `posicaoDeComando` tem que pular por cima delas para achar o wrapper de
// verdade (#309): medido com o gate real, `do`/`then`/`else`/`elif`/`while`/
// `until`/`if`/`!` na frente de `bash -c "gh issue close 12"` faziam
// `posicaoDeComando` apontar para a PROPRIA palavra reservada (nao e
// atribuicao nem wrapper conhecido, o laco parava ali), entao
// `desempacotarWrapperDeString` nunca via o `bash -c` — `for t in x; do bash
// -c "gh issue close 12"; done` saia com exit 0 (bypass). `{`/`(` NAO entram
// aqui: `segmentosParaGate` (nos tres gates de texto) ja os consome como
// FRONTEIRA DE SEGMENTO antes de qualquer tokenizacao chegar aqui — medido
// que ja saiam exit 2 sem mudanca nenhuma.
// `coproc` (revisao #309, achado 1): mesmo bypass, medido com `coproc bash -c
// "gh issue close 12"` saindo exit 0 antes desta entrada. `coproc NOME { ...; }`
// (com nome) exige comando composto — o `{` ja e fronteira de segmento, entao
// so o `coproc bash -c ...` sem nome precisava deste pulo.
const PALAVRAS_RESERVADAS = new Set([
  "do", "then", "else", "elif", "while", "until", "if", "!", "coproc",
]);

// Flags que cada wrapper reconhece e que CONSOMEM VALOR: o proprio token
// mais o seguinte — ou so o proprio, se o valor vier colado com `=`
// (`--chdir=X`). Wrapper (ou flag) NAO listado aqui e tratado como SEM
// valor: so o proprio token e pulado — a mesma regra vale para toda flag
// DESCONHECIDA que comece com `-` (postura conservadora: e melhor pular de
// menos um argumento estranho do que engolir o comando de verdade).
//
// P1 (rodada 8, lote 3, 2026-09-04): a versao anterior so sabia `env -C`/
// `--chdir` e `sudo -u/-g/--user/--group` — qualquer outra flag destes
// wrappers (`env -u FOO`, `sudo -E`, `sudo -i`, ...) parava a busca ALI,
// tratando a propria flag como se fosse o comando efetivo (o proximo `while`
// da tabela nunca era alcancado, e o `while` externo tambem parava, porque a
// flag nao e nome de wrapper). `env -u OneDrive git add -A` e
// `env -u FOO codex exec --yolo` atravessavam os gates assim.
// T1 (rodada 11, lote 3, 2026-09-04): `timeout` nao tinha entrada aqui — o
// ramo `timeout` de `posicaoDeComando` tratava TODA flag como sem valor,
// entao `-s SIG`/`--signal SIG` e `-k DUR`/`--kill-after DUR` (forma COM
// ESPACO, valor separado) paravam de pular no proprio valor, e a duracao
// posicional (sempre pulada logo depois) caia no valor da flag em vez da
// duracao de verdade — o token de comando de verdade (`git`, `gh`, `codex`,
// ...) ficava um passo alem do que devia. `timeout -s TERM 30 gh issue close
// 12` classificava `30` como comando, escapando do `gate-fechar-issue`; o
// mesmo padrao com `git add -A` e `codex exec --yolo` escapava dos outros
// dois gates. `--signal=TERM`/`--kill-after=5` (forma colada com `=`)
// ja funcionava, porque `pularFlagsDoWrapper` sempre pulou so 1 quando ha
// `=`, independente de tabela.
const FLAGS_COM_VALOR = {
  env: new Set(["-u", "--unset", "-C", "--chdir"]),
  sudo: new Set(["-u", "-g", "-p", "-C", "--user", "--group"]),
  nice: new Set(["-n"]),
  xargs: new Set(["-n", "-I", "-d", "-P"]),
  timeout: new Set(["-s", "--signal", "-k", "--kill-after"]),
  stdbuf: new Set(["-i", "-o", "-e", "--input", "--output", "--error"]),
  // #703: `exec -a NOME` consome o nome (o bash e o MSYS rodam o comando depois dele).
  exec: new Set(["-a"]),
};

/** `NOME=valor` isolado — atribuicao de variavel antes do comando de verdade. */
function ehAtribuicao(tok) {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(tok);
}

/** Nome "base" de uma flag, sem o `=valor` colado (`--chdir=X` -> `--chdir`). */
function baseDaFlag(tok) {
  const eq = tok.indexOf("=");
  return eq === -1 ? tok : tok.slice(0, eq);
}

/**
 * Pula, a partir do indice `i`, toda flag reconhecida (e desconhecida —
 * tratada como sem valor) de `wrapper`. Devolve o novo indice, na primeira
 * posicao que ja nao e flag.
 *
 * `nice -n5` (colado, sem `=` nem espaco) e o unico caso de valor grudado
 * sem separador — tratado a parte, antes de consultar a tabela.
 *
 * `captura` (opcional, R1 rodada 9 lote 3 2026-09-04): quando fornecido e o
 * wrapper e `env`, grava em `captura.chdir` o valor de `-C`/`--chdir`
 * encontrado (o ULTIMO, se houver mais de um — mesma regra de "usa o
 * ultimo" que `git -C`). Substitui o regex fixo que so reconhecia
 * `-C`/`--chdir=` logo apos `env` (pulando so `NOME=valor`) — `env -u FOO
 * --chdir=X cmd` nao casava porque `-u FOO` vinha antes. Chamadores que nao
 * passam `captura` mantem o comportamento antigo (so pula, nao coleta).
 */
function pularFlagsDoWrapper(toks, i, wrapper, captura) {
  const comValor = FLAGS_COM_VALOR[wrapper];
  while (i < toks.length && !toks[i].q && toks[i].v.startsWith("-")) {
    const tok = toks[i].v;
    if (wrapper === "nice" && /^-n\d+$/.test(tok)) {
      i += 1;
      continue;
    }
    // #703: `exec -la NOME`: o `a` no fim do agrupamento consome o valor seguinte.
    if (wrapper === "exec" && /^-[cl]*a$/.test(tok)) {
      i += 2;
      continue;
    }
    const base = baseDaFlag(tok);
    if (comValor && comValor.has(base)) {
      if (captura && wrapper === "env" && (base === "-C" || base === "--chdir")) {
        if (tok.includes("=")) {
          captura.chdir = tok.slice(tok.indexOf("=") + 1);
        } else if (i + 1 < toks.length) {
          captura.chdir = toks[i + 1].v;
        }
      }
      i += tok.includes("=") ? 1 : 2;
    } else {
      i += 1; // sem valor (conhecida ou nao) — so o proprio token
    }
  }
  return i;
}

/**
 * Acha o INDICE do token que e a posicao de comando de um segmento
 * tokenizado, pulando atribuicoes `NOME=valor` soltas e os wrappers
 * conhecidos (e os argumentos deles que consomem valor, via
 * `pularFlagsDoWrapper`/`FLAGS_COM_VALOR`). `null` se o segmento acaba
 * dentro dos proprios prefixos (`env` sozinho, sem comando depois).
 *
 * `timeout` usa a MESMA `pularFlagsDoWrapper`/`FLAGS_COM_VALOR` dos outros
 * wrappers (T1, rodada 11) — `-s`/`--signal` e `-k`/`--kill-after` (forma com
 * espaco) consomem o token seguinte, qualquer outra flag e pulada sozinha —
 * e so DEPOIS disso pula mais um token, a duracao posicional (nunca a flag
 * em si, nem o valor dela).
 *
 * `exec`, `nohup`, `command`, `time` nao tem flags proprias na tabela: caem
 * no mesmo `pularFlagsDoWrapper`, que trata qualquer `-flag` deles como sem
 * valor (cobre `time -p`, `command -p`).
 *
 * `captura` (opcional): repassado para `pularFlagsDoWrapper` — veja o
 * comentario la para o uso (extrair `-C`/`--chdir` de um `env` em qualquer
 * ordem de flags).
 */
function posicaoDeComando(toks, captura) {
  let i = 0;
  for (;;) {
    if (i < toks.length && !toks[i].q && ehAtribuicao(toks[i].v)) {
      i += 1;
      continue;
    }
    if (i < toks.length && !toks[i].q && PALAVRAS_RESERVADAS.has(toks[i].v)) {
      i += 1;
      continue;
    }
    if (i < toks.length && WRAPPERS_QUE_REPASSAM.has(nomeDeWrapper(toks[i]))) {
      const wrapper = nomeDeWrapper(toks[i]);
      // `env -S X` roda o X partido em argumentos: a posicao de comando fica
      // no `env`, e `desempacotarWrapperDeString` abre o X (#497).
      if (wrapper === "env" && lerSplitStringDoEnv(textoAPartir(toks, i + 1)) !== null) break;
      i += 1;
      i = pularFlagsDoWrapper(toks, i, wrapper, captura);
      if (wrapper === "timeout" && i < toks.length) i += 1; // a duracao
      continue;
    }
    break;
  }
  return i < toks.length ? i : null;
}

/**
 * Reconstroi, como texto, os tokens de `toks` a partir do indice `i` — usado
 * para alimentar `desempacotarWrapperDeString` (que espera uma STRING crua,
 * com o nome do wrapper como primeiro token dela) a partir de uma posicao de
 * comando ja calculada por `posicaoDeComando` (que pode vir depois de um
 * prefixo tipo `env`/`sudo`/`NOME=valor`). Token citado volta entre aspas
 * duplas — nenhum destes tokens pode conter `"` de verdade (era o delimitador).
 *
 * Movida de `gate-worktree.cjs` (rodada 13, lote 3, 2026-09-04): P3, achado
 * do auditor (11a revisao) — `posicaoDeComando` e `desempacotarWrapperDeString`
 * so se compunham ali (`procuraCLI` ja chamava `desempacotarWrapperDeString(
 * textoAPartir(toks, i))`); `gate-staging-total.cjs` e `gate-fechar-issue.cjs`
 * chamavam `desempacotarWrapperDeString` sobre o segmento CRU (posicao 0),
 * entao `timeout 5 bash -c "git add -A"`/`env -C . bash -c "git add -A"`
 * (staging-total) e `timeout 5 bash -c "gh issue close 12"` (fechar-issue)
 * atravessavam os dois gates com exit 0 — o wrapper de prefixo escondia o
 * wrapper de string do desempacotador. Exportada aqui para os tres gates
 * compartilharem a MESMA implementacao, em vez de `gate-worktree.cjs` manter
 * a unica copia e os outros dois reimplementarem por conta propria.
 */
function textoAPartir(toks, i) {
  // Remonta com a aspa ORIGINAL: `desempacota` so reduz escape de aspas
  // duplas (#313), e remontar `'...'` como `"..."` fazia a reducao valer
  // para aspas simples — `bash -c 'gh issue \\<quebra>close 12'` virava
  // `gh issue close 12`, que o bash nao executa (achado da revisao).
  // Token sem aspas com espaco so nasce da opcao `contrabarra` (`gh\ pr\ merge`
  // e UMA palavra): sai entre aspas DUPLAS com `\ " $ crase` escapados, que o
  // `desempacota` reduz de volta ao valor exato (D8 de gate-segmentador). Aspas
  // simples com `'\''` nao voltavam: `bash -c echo\ \'x\'\;\ gh ...` escondia o
  // `gh` (revisao 5). Sem a opcao, nada muda.
  // #699: palavra mista sai como o texto original (`t.raw`); a remontagem por
  // uma aspa so so vale para palavra de uma aspa.
  // O token do EXECUTÁVEL (o primeiro) sai sempre pelo valor: com `raw`, `"ba"s\h -c ...`
  // chegava ao desempacotador como `"ba"s\h`, que não se normaliza para `bash`, e o
  // `bash -c` não era aberto (revisão de segurança do 9d82b5f9; `'ba's\h` desde a #699).
  // Valor do executável com aspa dentro (`'/tmp/x'"'"/bash`, valor `/tmp/x'/bash`): a
  // remontagem por aspas partia o nome em qualquer combinação de aspa e contrabarra
  // (revisões de segurança do 96d90aa4 e do 80c4c70a). Sai só o nome final do arquivo,
  // que é o que `normalizarNomeExecutavel` compara; o diretório não muda o wrapper.
  // `$` e crase só contam no nome final: no diretório não mudam o wrapper
  // (`'/tmp/$'"'"/bash`; revisão de segurança do a0e4336a).
  const nomeFinal = (v) => v.split(/[\\/]/).pop();
  const exeComAspa = (t) => t.q && /["']/.test(t.v) && nomeFinal(t.v) !== "" && !/["'\\\s$\x60]/.test(nomeFinal(t.v));
  // #900: o valor de uma opção do pwsh sai numa forma só, sem aspa, espaço nem contrabarra dentro: ela não interessa
  // ao gate, e remontada como as outras palavras fazia `"."$X` parecer protegida ou engolia o `-Command` seguinte
  // (`a\'b`). Com variável fora das aspas sai nua, e o desempacotador a recusa.
  const ehPwsh = i < toks.length && /^(?:pwsh|powershell)$/.test(normalizarNomeExecutavel(toks[i].v));
  const { valores, nomes } = ehPwsh ? opcoesDoPwsh(toks, i) : { valores: new Set(), nomes: new Set() };
  // Nome de opção com aspas no meio (`-'w'd`) sai limpo, para o desempacotador o reconhecer.
  const nomeDoPwsh = (t, k) => nomes.has(k) && t.q && !/["'\s\\]/.test(t.v);
  const remontaValor = (t) => {
    if (!t.q && /^[\w.\\/:~-]*[\w./:~-]$/.test(t.v)) return t.v;
    // Lido sem a opção `contrabarra`, `\'` virou aspa que abre e o token já engoliu o que vem depois.
    if (!t.comEscape && t.raw !== undefined && /\\["']/.test(t.raw)) return "$_";
    // A contrabarra final fica: no PowerShell é fim de pasta, no bash junta com o que vem depois. Decide quem sabe a ferramenta.
    // Valor com separador pode ser comando (ver SEPARADOR_NO_VALOR): sai legível. Inteiro entre aspas, guarda as de dentro
    // (`"x; git -c user.name='a b' add -A"`), na aspa que ele não usa; senão, sai sem aspa nem contrabarra.
    if (t.q && !t.solta && !t.mista && !/[\r\n]|\\$/.test(t.v) && SEPARADOR_NO_VALOR.test(semX86(t.v))) {
      const fora = [t.aspa, '"', "'"].find((a) => a && !t.v.includes(a));
      if (fora) return fora + t.v + fora;
    }
    const limpo = !t.solta && SEPARADOR_NO_VALOR.test(semX86(t.v)) ? t.v.replace(/[\r\n]+/g, ";").replace(/["'\\]/g, (c, k) => (k === t.v.length - 1 ? "_" : "")) : t.v.replace(/[\s"'\\]/g, "_");
    const v = limpo.replace(/_$/, (u) => (!t.comEscape && t.v.endsWith("\\") ? "\\" : u));
    const aspa = t.solta || (!t.q && v.endsWith("\\")) ? "" : t.aspa === "'" && !t.mista ? "'" : '"';
    return aspa + v + aspa;
  };
  return toks.slice(i).map((t, k) => (valores.has(k) ? remontaValor(t) : nomeDoPwsh(t, k) ? t.v : k === 0 && exeComAspa(t) ? nomeFinal(t.v) : t.raw !== undefined && k > 0 ? t.raw : t.q ? (t.aspa === "'" ? `'${t.v}'` : `"${t.v}"`) : (/\s/.test(t.v) ? '"' + t.v.replace(/[\\"$\x60]/g, "\\$&") + '"' : t.v))).join(" ");
}

// --- Wrapper de STRING (T2, rodada 11, lote 3, 2026-09-04) -----------------
//
// Diferente de `WRAPPERS_QUE_REPASSAM` (o comando de verdade aparece como
// TOKEN, na mesma linha), estes wrappers encapsulam o comando de verdade
// DENTRO de uma STRING — `eval "git add -A"`, `bash -c "git add -A"`,
// `Invoke-Expression "git add -A"`/`iex "..."`, `pwsh -Command "..."`,
// `cmd /c "..."`. Nasceu em `gate-fechar-issue.cjs` (R2, rodada 9) so para
// `eval`/`Invoke-Expression`/`iex`/`bash -c`-e-primos/`pwsh|powershell
// -Command`/`cmd /c` — e so ali: `gate-staging-total.cjs` e
// `gate-worktree.cjs` nao desempacotavam NENHUM destes, entao
// `Invoke-Expression "git add -A"` (staging-total) e
// `iex "git commit -m x"`/`Invoke-Expression "codex exec --yolo"`
// (gate-worktree) atravessavam os dois gates com exit 0. Movido para aqui
// para os tres gates compartilharem a MESMA implementacao, em vez de cada
// um aprender o mesmo wrapper em rodadas diferentes.

// Executaveis que encapsulam uma string de comando, e a flag que a
// introduz. Chave normalizada por `normalizarNomeExecutavel` (sem
// caminho/extensao/aspas). `pwsh`/`powershell` e `cmd` sao tratados a parte
// em `desempacotarWrapperDeString` porque aceitam abreviacao de flag
// (`-c`, `-co`, `-com`, ... / `/c`, `/k`).
const WRAPPERS_DE_COMANDO = {
  bash: "-c",
  sh: "-c",
  zsh: "-c",
  ksh: "-c",
  dash: "-c",
  // zerar-issues-14, tarefa 5 (achado 9): fish também roda o script de `-c`.
  fish: "-c",
};

// W1 (rodada 14, lote 3, 2026-09-04): o laco que procura o -c em
// `desempacotarWrapperDeString` parava, em silencio, no primeiro token que
// nao comeca com "-" — `bash -o pipefail -c "git add -A"` pulava "-o"
// (comeca com "-") e parava em "pipefail" (nao comeca com "-"), devolvendo
// {interno:null, ilegivel:false} como se o segmento nao fosse wrapper
// nenhum; os tres gates liberavam o comando encapsulado. Mesmo padrao com
// `-eo pipefail`, `--rcfile X`, `--init-file X`, `-O opt`, `+O opt`.
// Conserto: tabela das flags QUE TEM VALOR de cada shell — o caractere
// curto (bundle: so o ULTIMO caractere do bundle consome valor, como em
// `tar -xvf arq` — `-eo` = `-e` + `-o`, entao "o" no fim consome o proximo
// token) e a flag longa exata (`--rcfile`, `--init-file`, so em bash).
const CURTAS_COM_VALOR = {
  bash: new Set(["o", "O"]),
  sh: new Set(["o"]),
  zsh: new Set(["o"]),
  ksh: new Set(["o"]),
  dash: new Set(["o"]),
};
const LONGAS_COM_VALOR = {
  bash: new Set(["--rcfile", "--init-file"]),
};

/** Nome "limpo" de um executavel: sem aspas, sem caminho, sem extensao, minusculo. */
function normalizarNomeExecutavel(nome) {
  let s = String(nome == null ? "" : nome).replace(/^["']|["']$/g, "");
  s = s.split(/[\\/]/).pop();
  s = s.replace(/\.(exe|cmd|bat)$/i, "");
  return s.toLowerCase();
}

/**
 * Extrai o primeiro token de `str` (aspas simples/duplas respeitadas) e o
 * restante da string logo apos esse token (sem consumir as aspas do
 * restante). Retorna null se `str` nao tem nenhum token.
 *
 * Rodada 19 (lote 3): `{`/`}`/`(`/`)` FORA de aspas viram fronteira de token,
 * cada um capturado como token de UM caractere — antes disto a alternativa
 * final era `\S+`, que engolia `{`/`(` colados a um token vizinho.
 * `&{git add -A}` (call operator do PowerShell colado ao scriptblock, sem
 * espaco) tinha o primeiro token lido como `&{git` inteiro, que nunca casava
 * com `exe === "&"` — o `&` sozinho, tratado como fronteira logo antes do
 * `{`, corrige isso. Dentro de aspas nada muda: `"fix {json} parse"` continua
 * saindo como UM token so, via os ramos de aspas simples/duplas acima.
 */
function extrairPrimeiroToken(str) {
  const m = /^\s*(?:"([^"]*)"|'([^']*)'|([{}()])|([^\s{}()]+))/.exec(str);
  if (!m) return null;
  const tok = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
  // `citado`/`aspa` (D2, #309): de qual ramo do regex veio o token — precisa
  // saber se era `"..."` (aspas duplas, onde o bash EXPANDE variavel) contra
  // `'...'` (aspas simples, literal) ou nu. `tok` sozinho nao distingue: o
  // conteudo capturado ja vem SEM as aspas nos tres casos, entao `"$t"` e
  // `$t` nu produzem o mesmo `tok` ("$t") — sem este par a chamadora nao tem
  // como saber se a variavel estava citada.
  const citado = m[1] !== undefined || m[2] !== undefined;
  const aspa = m[1] !== undefined ? '"' : m[2] !== undefined ? "'" : null;
  return { tok, resto: str.slice(m[0].length), citado, aspa };
}

/**
 * `current` (token de `extrairPrimeiroToken`) é EXATAMENTE uma variável
 * citada com aspas DUPLAS (`"$x"`/`"${x}"`) — o bash expande, e aspas
 * SIMPLES não contam (literal, não variável) — E não há mais nenhum
 * argumento depois dela, só redirecionamento ou nada (D2, #309).
 *
 * Por que isto importa: `bash "$t"` é `bash <caminho de script>`, igual a
 * `bash ./x.sh` — o CONTEÚDO de `$t` nunca é lido aqui, só o fato de que é
 * UM caminho, sozinho, na última posição. Sem este ramo, `contemConstrucaoIlegivel`
 * via de baixo marcava `"$t"` como ilegível pela MESMA regra que pega `bash
 * $CMD` (variável de verdade, não resolvida) — mas `"$f" "gh issue close
 * 12"` (variável com MAIS argumento depois) continua ilegível: a variável
 * ali não é o único argumento, pode ser qualquer coisa (incluindo um `-c`
 * escondido dentro dela).
 *
 * A variável pode vir seguida de um resto LITERAL de caminho que começa em
 * separador (`"$P/on-stop.sh"`, `"${D}\x.ps1"`): continua sendo UM caminho,
 * e o resto não tem `$`, crase nem aspa — nada ali expande. Barrado pelo
 * gate de staging em 2026-09-22 rodando o hook do plugin Warp à mão
 * (`bash "$P/on-stop.sh"`), enquanto `bash "$P"` e o caminho escrito por
 * extenso já passavam.
 */
function ehVariavelCitadaFinal(current) {
  if (!current.citado || current.aspa !== '"') return false;
  if (!/^\$(?:[A-Za-z_][A-Za-z0-9_]*|\{[A-Za-z_][A-Za-z0-9_]*\})(?:[\/\\][^$`"]*)?$/.test(current.tok)) return false;
  return ehApenasRedirecionamentos(current.resto);
}

/** Um redirecionamento (`>`, `>>`, `<`, `2>&1`, `&>`, ...) no INÍCIO de `s`,
 * consumindo também o alvo dele quando houver um (palavra citada ou não).
 * `null` se `s` não começa com redirecionamento nenhum. */
function consumirRedirecionamento(s) {
  const semFd = /^(&>>?|\d*>>?&\d+|\d*<&\d+)/.exec(s);
  if (semFd) return s.slice(semFd[0].length);
  const comAlvo = /^\d*(>>|>|<)/.exec(s);
  if (comAlvo) {
    const resto = s.slice(comAlvo[0].length);
    const alvo = extrairPrimeiroToken(resto);
    return alvo ? alvo.resto : resto.replace(/^\s+/, "");
  }
  return null;
}

/** `resto` não tem NENHUM argumento posicional — só espaço e zero ou mais
 * redirecionamentos, em qualquer sequência. */
function ehApenasRedirecionamentos(resto) {
  let s = resto;
  for (;;) {
    s = s.replace(/^\s+/, "");
    if (s === "") return true;
    const proximo = consumirRedirecionamento(s);
    if (proximo === null) return false;
    s = proximo;
  }
}

/**
 * `tok` e uma abreviacao valida de `nomeCompleto` (ex.: "-c", "-co", "-com"
 * para "-command")? O PowerShell aceita qualquer prefixo nao-ambiguo de uma
 * flag; aqui a checagem e conservadora — basta ser prefixo de `nomeCompleto`
 * com pelo menos 2 caracteres (o `-` e uma letra), case-insensitive.
 */
function casaPrefixoDeFlag(tok, nomeCompleto) {
  const t = String(tok || "").toLowerCase();
  return t.length >= 2 && t[0] === "-" && nomeCompleto.toLowerCase().startsWith(t);
}

/**
 * Remove continuacao de linha: contrabarra IMEDIATAMENTE seguida de quebra
 * de linha (LF ou CRLF) some — exatamente como o bash colapsa a string que
 * vira script de um wrapper (`bash -c "..."`, `eval "..."`) ANTES de rodar,
 * e exatamente como o bash colapsa o texto de NIVEL SUPERIOR de um comando
 * antes de fatiar em segmentos (tarefa 13).
 *
 * #309, revisao 3, achados 1 e 2: a versao anterior era uma regex cega
 * (`/\\\r?\n/g`) sobre o texto todo, com aspas simples mascaradas por
 * `/'[^']*'/g` só na chamada de topo (`colapsaContinuacaoDeLinhaNoTopo`).
 * Dois defeitos:
 *
 *   1. REGRESSAO (tarefa 13): a regex colapsa QUALQUER contrabarra antes de
 *      LF, sem olhar quantas vem antes. No bash, contrabarra escapa a
 *      PROXIMA — uma corrida de `n` contrabarras seguida de LF só vira
 *      continuacao quando `n` e IMPAR (a ultima contrabarra sobra e escapa o
 *      LF); quando `n` e PAR, as contrabarras se casam duas a duas e o LF
 *      fica de fora, continua fronteira de comando de verdade. Medido
 *      (`spawnSync(["bash","-x",arquivo])`, 2026-09-22): `echo hi \\<LF>gh
 *      issue close 12` (duas contrabarras) roda como DOIS comandos no bash
 *      real (`echo hi \` e `gh issue close 12`, xtrace com dois `+`) — a
 *      regex antiga colapsava do mesmo jeito que uma unica contrabarra,
 *      fundindo tudo num `echo ...` so e escondendo o `gh issue close 12`.
 *   2. BURACO ANTIGO: a mascara `/'[^']*'/g` da chamada de topo casa
 *      QUALQUER trecho entre dois `'`, inclusive um apostrofo solto DENTRO
 *      de aspas duplas (`"it's done"` — o `'` de "it's" e o `'` de "don't"
 *      formam um par falso que a mascara declara "aspas simples" e protege
 *      do colapso). `gh pr create --body "it's done, closes \<LF>#42, don't
 *      worry"` chegava com o LF intacto, o corpo partia em duas linhas e o
 *      `closes #42` nunca se formava.
 *
 * Os dois pedem a mesma correcao: varredura caractere a caractere com
 * ESTADO de aspas (fora / aspas simples / aspas duplas) e CONTAGEM da
 * corrida de contrabarras antes de decidir se a proxima quebra de linha
 * escapa. Dentro de aspas simples nunca colapsa (aspas simples sao literais
 * de ponta a ponta no bash, sem excecao para `\`); fora delas — sem aspas ou
 * dentro de aspas duplas, onde o bash TAMBEM colapsa continuacao — colapsa
 * quando a corrida de contrabarras imediatamente antes do LF/CRLF for
 * IMPAR, preservando as contrabarras que sobraram em pares (elas nao mexem
 * no texto, so a ULTIMA contrabarra impar + a quebra somem). Uma aspa dupla
 * so alterna o estado quando NAO esta em aspas simples; uma aspa simples so
 * abre quando o estado e "fora" (nunca dentro de aspas duplas — e o que
 * consertava o achado 2). Uma contrabarra que escapa um caractere qualquer
 * (inclusive uma aspa) e emitida com o caractere junto, sem passar pelo
 * teste de alternancia de estado — e por isso `\"` dentro de aspas duplas
 * nao fecha a aspa, e `\'` fora de aspas nao abre uma aspa simples.
 *
 * Serve os DOIS usos: o texto de NIVEL SUPERIOR (antes, `NoTopo`) e o
 * INTERNO de um wrapper de string (`desempacota()`, tarefa 12) — o mascarar-
 * e-desmascarar de `colapsaContinuacaoDeLinhaNoTopo` existia só porque a
 * regex de baixo nao sabia respeitar aspas; agora que a propria varredura
 * sabe, as duas funcoes fazem o mesmo trabalho e `colapsaContinuacaoDeLinhaNoTopo`
 * (mantida, exportada, usada por `gate-fechar-issue.cjs` e `cwd-efetivo.cjs`)
 * vira um alias direto — ver docblock dela.
 */
function colapsaContinuacaoDeLinha(str) {
  let saida = "";
  let estado = "fora"; // "fora" | "simples" | "duplas"
  const n = str.length;
  let i = 0;
  while (i < n) {
    const c = str[i];
    if (estado === "simples") {
      // Aspas simples sao literais de ponta a ponta — nem a propria aspa
      // simples de fechamento passa por processamento nenhum antes.
      if (c === "'") estado = "fora";
      saida += c;
      i += 1;
      continue;
    }
    if (c === "'" && estado === "fora") {
      estado = "simples";
      saida += c;
      i += 1;
      continue;
    }
    if (c === '"') {
      estado = estado === "duplas" ? "fora" : "duplas";
      saida += c;
      i += 1;
      continue;
    }
    if (c === "\\") {
      // Corrida de contrabarras consecutivas a partir daqui.
      let fim = i;
      while (fim < n && str[fim] === "\\") fim += 1;
      const qtd = fim - i;
      const pares = Math.floor(qtd / 2) * 2; // ficam como estao — nao mexem no texto
      saida += "\\".repeat(pares);
      if (qtd % 2 === 0) {
        i = fim; // corrida par: nenhuma contrabarra sobra pra escapar o que vem depois
        continue;
      }
      // Contrabarra impar sobrando: escapa o proximo caractere.
      const alvo = str[fim];
      const ehLF = alvo === "\n";
      const ehCRLF = alvo === "\r" && str[fim + 1] === "\n";
      if (ehLF || ehCRLF) {
        // Continuacao de linha de verdade: a contrabarra sobrando e a
        // quebra somem juntas, sem ir pra saida.
        i = fim + (ehCRLF ? 2 : 1);
        continue;
      }
      // Escapa um caractere qualquer (inclusive aspa): emite os dois juntos,
      // sem passar pelo teste de alternancia de estado acima.
      if (alvo === undefined) {
        // Contrabarra solta no fim absoluto (nada depois dela, nem quebra).
        // Medido: lido de script ou do stdin, o bash a DESCARTA (`echo hi\`
        // imprime `hi`); em `bash -c`, ela sobrevive. A funcao segue o
        // primeiro, e a diferenca nao muda veredito de gate nenhum: como nao
        // sobra caractere depois, nao ha comando a esconder ali (revisao 5).
        i = fim;
        continue;
      }
      // Escapa um caractere qualquer (inclusive aspa): emite os dois juntos,
      // sem passar pelo teste de alternancia de estado acima.
      saida += "\\" + alvo;
      i = fim + 1;
      continue;
    }
    saida += c;
    i += 1;
  }
  return saida;
}

/**
 * Alias de `colapsaContinuacaoDeLinha` para o texto de comando de NIVEL
 * SUPERIOR — mantido com nome proprio (e exportado) porque
 * `hooks/gate-fechar-issue.cjs` e `hooks/lib/cwd-efetivo.cjs` importam por
 * este nome (tarefa 14 não toca esses dois arquivos).
 *
 * Ate a tarefa 14 esta funcao tinha um corpo proprio: mascarava trecho entre
 * aspas simples (`/'[^']*'/g`) antes de chamar a regex cega de
 * `colapsaContinuacaoDeLinha` e desmascarava depois — só para que o colapso
 * não mexesse no que estava entre aspas simples de verdade. Agora que
 * `colapsaContinuacaoDeLinha` faz essa varredura com estado de aspas por
 * conta propria (fora / simples / duplas), a mascara daqui virou trabalho
 * duplicado — pior, era o proprio mecanismo do achado 2 (mascara por regex
 * cega tambem casava apostrofo solto dentro de aspas duplas como se fosse
 * par de aspas simples). As duas funcoes fazem hoje exatamente a mesma
 * varredura; ficam como alias em vez de uma so para nao editar os dois
 * arquivos que importam `colapsaContinuacaoDeLinhaNoTopo` por nome, fora do
 * escopo desta tarefa.
 */
function colapsaContinuacaoDeLinhaNoTopo(cmdOriginal) {
  return colapsaContinuacaoDeLinha(cmdOriginal);
}

/**
 * Reduz escape de aspas duplas: `\\` → `\`, `\"` → `"`, `\$` → `$`, `` \` `` → `` ` ``
 * e `\`+quebra de linha (LF ou CRLF) → some, NUM ÚNICO PASSE da esquerda para
 * direita — exatamente como o bash resolve escape dentro de aspas duplas.
 * Qualquer outra sequência de contrabarra+caractere é emitida intacta.
 *
 * Tarefa 2 (#313): o bash reduz escape em TWO PASSES quando interpreta uma
 * string dentro de aspas duplas — este passe reduz o que é específico de
 * escape de aspas duplas.
 *
 * #339 (revisão da #313): a continuação de linha (`\`+quebra) tinha ficado de
 * fora deste passe, resolvida só depois por `colapsaContinuacaoDeLinha`. Como
 * as duas passagens disputam a MESMA contrabarra de formas diferentes (a
 * primeira só olha `\\`/`\"`/`\$`/`` \` ``, a segunda conta paridade da
 * corrida inteira), com 3 contrabarras antes da quebra elas divergiam do
 * bash: a 1ª passagem reduzia o par inicial e deixava `\<quebra>` sobrando; a
 * 2ª via só 1 contrabarra (ímpar) e colapsava — mas o bash, numa única
 * varredura, consome as 2 primeiras como par (`\\`→`\`) e a 3ª+quebra como
 * continuação, isso ESCONDIA o `gh issue close 12` sem o gate ver (medido:
 * `gate-fechar-issue` saía 0). Tratar `\`+quebra aqui, na mesma passada que as
 * outras quatro sequências, resolve: a continuação sempre consome a
 * contrabarra imediatamente anterior (a que sobrar de emparelhar da
 * esquerda), igual ao bash. `colapsaContinuacaoDeLinha`, rodado depois em
 * `desempacota`, continua valendo para o texto de NÍVEL SUPERIOR (que não
 * passa por aqui) e é idempotente sobre o que este passe já resolveu: uma
 * corrida de contrabarras que sobrou PAR antes de uma quebra real (ela
 * também vira caractere literal aqui, pareada) não é ímpar para
 * `colapsaContinuacaoDeLinha`, que não mexe nela de novo.
 */
function reduzEscapeAspasDuplas(str) {
  let saida = "";
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === "\\" && i + 1 < str.length) {
      const prox = str[i + 1];
      if (prox === "\\" || prox === '"' || prox === "$" || prox === "`") {
        // Reduce: emite só o caractere seguinte
        saida += prox;
        i += 1;
        continue;
      }
      if (prox === "\n") {
        // Continuação de linha (#339): a contrabarra e o LF somem juntos.
        i += 1;
        continue;
      }
      if (prox === "\r" && str[i + 2] === "\n") {
        // Continuação de linha, forma CRLF: contrabarra + \r\n somem juntos.
        i += 2;
        continue;
      }
    }
    saida += str[i];
  }
  return saida;
}

/**
 * Normaliza um token para comparação com um verbo/subcomando conhecido:
 * desconta o `$` de uma variante ANSI-C citada (`$'close'` chega como token
 * `$close`), resolve os escapes numéricos do ANSI-C (`\xHH`, `\uHHHH`, `\NNN`
 * octal) e por fim remove toda contrabarra solta que sobrar.
 *
 * Movida de `hooks/gate-fechar-issue.cjs` (tarefa 1 do plano
 * `gate-subagente-sem-gh`) para `hooks/gate-subagente-sem-gh.cjs` compartilhar
 * a MESMA implementação — os dois gates comparam token de comando contra uma
 * lista de subcomandos conhecidos (`gh issue close`, `gh pr merge`, ...) e os
 * dois precisam do mesmo desconto de escape para não divergir.
 *
 * #339: a contrabarra sai do token antes de comparar. Fora de aspas o bash
 * remove `\` de qualquer caractere (`gh issue \close 12` roda `gh issue close
 * 12`), e é isso que sobra de `bash -c "gh issue \\<quebra>close 12"` depois
 * da primeira passada. Nenhum padrão tem contrabarra, então a comparação só
 * fica mais larga: `"\close"` citado (que o bash manteria) passa a barrar, e
 * esse comando o `gh` recusaria de qualquer jeito.
 *
 * Revisão 1 (zerar-issues-10): aspas ANSI-C também escondiam o subcomando —
 * `gh issue $'close' 12` e `gh issue $'clo\x73e' 12` rodam `gh issue close
 * 12`, e o token chegava como `$close`/`$clo\x73e`. O `$` da frente sai (o
 * mesmo desconto de `ehComando`, A4) e os escapes numéricos do ANSI-C viram o
 * caractere antes de tirar as contrabarras. Aplicado a qualquer token, a
 * decodificação só alarga a comparação, como a contrabarra acima.
 */
function semContrabarra(s) {
  let v = s.startsWith("$") ? s.slice(1) : s;
  v = v
    .replace(/\\x([0-9a-fA-F]{1,2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{1,4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  return v.split("\\").join("");
}

/** Tira UM nivel de aspas externas de `interno`, se houver. */
function desempacota(interno) {
  interno = interno.trim();
  const aspasD = /^"([\s\S]*)"$/.exec(interno);
  const aspasS = /^'([\s\S]*)'$/.exec(interno);
  const aspas = aspasD || aspasS;
  interno = aspas ? aspas[1] : interno;

  // Tarefa 2 (#313): apenas aspas duplas sofrem redução de escape antes do colapso
  if (aspasD) {
    interno = reduzEscapeAspasDuplas(interno);
  }

  interno = colapsaContinuacaoDeLinha(interno);
  return interno;
}

/**
 * A string interna de um wrapper e ilegivel quando contem substituicao de
 * comando (`$(...)`, crase) ou variavel (`$X`, `${X}`) — nao da para saber
 * com seguranca o que vai rodar dentro. Postura conservadora.
 */
function contemConstrucaoIlegivel(str) {
  // O `0-9` cobre parametro posicional (`$1`, `$2`): `bash -c` com ele dentro e
  // tao ilegivel quanto com `$VAR`, e a classe sem digito o deixava passar.
  // Apontado como lacuna na revisao de 2026-09-05, na mesma linha que D22 tocou.
  // `@*#?$!-` cobre parametro especial (`$@`, `$*`, `$#`, `$?`, `$$`, `$!`,
  // `$-`): revisao #309, achado 2 — `set -- -c "gh issue close 12"; bash
  // "$@"`, `bash "$*"` e `eval "$@"`/`eval $@` saiam exit 0 porque a classe
  // sem esses caracteres nao via `$@`/`$*` como variavel nenhuma. `ehVariavelCitadaFinal`
  // continua so aceitando `"$nome"`/`"${nome}"` (identificador), entao
  // `"$@"`/`"$*"` nunca escapam por aquele ramo do caminho de script.
  // `$'...'`/`$"..."` (ANSI-C e tradução de locale) FORA de aspas, em qualquer
  // ponto do script, o bash expande com regras que o gate não lê (zerar-issues-14,
  // revisão de segurança do commit c66b56ee). Dentro de aspas o `$` seguido de
  // aspa é texto, como a âncora de regex em `grep 'x$'` (revisão 2).
  return /\$\(|`|\$[A-Za-z_{0-9@*#?$!-]/.test(str) || temAspaDeCifraoForaDeAspas(str);
}

/**
 * Remoção de aspas como o bash faz antes de entregar as palavras ao `eval`:
 * contrabarra fora de aspas escapa o caractere seguinte (e some com a quebra
 * de linha), aspa simples é literal, e dentro de aspa dupla a contrabarra só
 * escapa `$`, crase, `"`, `\` e quebra de linha. O `eval` relê o resultado,
 * então `\$\'gh\'` vira `$'gh'` (revisão 4 da zerar-issues-14).
 */
function desasparComoBash(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      if (s[i + 1] === "\n") { i++; continue; }
      if (i + 1 < s.length) out += s[++i];
      continue;
    }
    if (c === "'") {
      const fim = s.indexOf("'", i + 1);
      if (fim < 0) { out += s.slice(i + 1); break; }
      out += s.slice(i + 1, fim);
      i = fim;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === "\\" && j + 1 < s.length && '$`"\\\n'.includes(s[j + 1])) {
          if (s[j + 1] !== "\n") out += s[j + 1];
          j++;
          continue;
        }
        out += s[j];
      }
      i = j;
      continue;
    }
    out += c;
  }
  return out;
}

/** `$'` ou `$"` que abre aspa (fora de aspas e sem contrabarra antes). */
function temAspaDeCifraoForaDeAspas(s) {
  let aspa = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspa === "'") { if (c === "'") aspa = null; continue; }
    if (c === "\\") { i++; continue; }
    if (aspa === '"') { if (c === '"') aspa = null; continue; }
    if (c === "$" && (s[i + 1] === "'" || s[i + 1] === '"')) return true;
    if (c === "'" || c === '"') aspa = c;
  }
  return false;
}

/**
 * Se `segmento` e uma invocacao de wrapper de STRING — `eval`,
 * `Invoke-Expression`/`iex` (PowerShell), `bash -c`/`sh -c`/`zsh -c`/
 * `ksh -c`/`dash -c`, `pwsh`/`powershell` com qualquer abreviacao de
 * `-Command` (`-c`, `-co`, `-com`, ...) ou `-EncodedCommand`, ou
 * `cmd /c`/`cmd /k` — OU uma invocacao de wrapper de ARQUIVO opaco ao
 * parser (`source x.sh`, `. x.sh`/`. x.ps1`, `& x.ps1` — R18, auditor,
 * 16a revisao, lote 3, 2026-09-04) — devolve `{ interno, ilegivel }`:
 *
 *   - `interno`: a string de comando encapsulada (sem UM nivel de aspas
 *     externas, se houver), ou `null` se `segmento` nao e nenhum destes
 *     wrappers (nesse caso `ilegivel` e sempre `false`) OU se e um wrapper
 *     de ARQUIVO (nunca temos o conteudo do arquivo, so `ilegivel` importa);
 *   - `ilegivel`: `true` quando o conteudo tem substituicao de comando ou
 *     variavel (`contemConstrucaoIlegivel`), quando o wrapper e
 *     `-EncodedCommand` (base64, ilegivel por definicao — `interno` vem
 *     `null` nesse caso, so `ilegivel` importa), OU quando `segmento` roda
 *     um ARQUIVO externo ao parser: `source`/`.` (bash, qualquer ferramenta)
 *     sempre, e `&` (call operator do PowerShell) SOMENTE quando `ferramenta`
 *     e `"PowerShell"` — em Bash, `&` sozinho e SEPARADOR de comando (ja
 *     tratado nos gates desde a rodada 6) e nao pode virar ilegivel aqui, ou
 *     super-bloqueia algo como `echo hi & git status`. Mesma postura
 *     conservadora que `bash x.sh` (sem `-c`) ja recebe do laco W1 mais
 *     abaixo — antes deste conserto os tres saiam `{interno:null,
 *     ilegivel:false}` (arquivo opaco lido como "nao e wrapper, siga em
 *     frente") e os tres gates liberavam.
 *
 * `ferramenta` (opcional, ex.: `ev.tool_name` — `"Bash"`/`"PowerShell"`) so
 * importa para o caso `&` acima; quem nao passa preserva o comportamento de
 * antes (`&` nunca vira ilegivel por este motivo).
 *
 * Quem chama decide o que fazer com cada combinacao: `interno` legivel
 * (nao-null, `ilegivel: false`) e reprocessado como se fosse o proprio
 * comando; `ilegivel: true` (com ou sem `interno`) e tratado como INCERTO —
 * mesma postura conservadora que `$(`/crase solto ja recebe nos tres gates.
 */
/**
 * `env -S X` / `env --split-string X` (#497): o env PARTE o valor X em
 * argumentos e roda o resultado — `env -S 'gh issue close 12'` e o mesmo
 * comando que `gh issue close 12`. `pularFlagsDoWrapper` tratava `-S` como
 * flag sem valor e a posicao de comando caia no token citado: os gates de
 * texto liberavam com exit 0. Recebe o texto DEPOIS do `env` e devolve:
 * `null` (nao ha split-string antes do comando), `{ilegivel: true}` (ha, numa
 * forma que nao se le com seguranca: valor com `$`, contrabarra ou aspa, que
 * o env expande/escapa a seu modo, ou `#`, que o env le como comentario e
 * descarta o resto do valor: `env -S 'gh issue #' close 12` roda `gh issue
 * close 12`; ou valor que comeca com `-`, como `env -S -S 'gh x'`, que o env
 * le como outra flag) ou `{valor, resto}`.
 * Formas: `-S X`, `-SX`, agrupada (`-iS X`, `-0iSX`), `--split-string X`,
 * `--split-string=X` e prefixos unicos (`--s`, `--sp`...), como o getopt
 * aceita. `-u`/`-C`/`-a` (e `--unset`/`--chdir`/`--argv0`) consomem valor e
 * param a leitura da agrupada.
 */
function lerSplitStringDoEnv(texto) {
  let atual = extrairPrimeiroToken(texto);
  // Flag com aspa grudada (`-S'gh x'`, `--split-string='gh x'`) chega aqui
  // como UM token citado: o valor veio por aspa que o gate nao separou.
  const valorLido = (valor, resto) =>
    atual.citado || /[$`\\"'#]/.test(valor) || valor.startsWith("-") ? { ilegivel: true } : { valor, resto };
  while (atual) {
    const t = atual.tok;
    if (!t.startsWith("-")) {
      if (!atual.citado && ehAtribuicao(t)) { atual = extrairPrimeiroToken(atual.resto); continue; }
      return null;
    }
    if (t === "-" || t === "--") return null;
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const nome = eq === -1 ? t : t.slice(0, eq);
      if (nome.length > 2 && "--split-string".startsWith(nome)) {
        if (eq !== -1) return valorLido(t.slice(eq + 1), atual.resto);
        const v = extrairPrimeiroToken(atual.resto);
        return v ? valorLido(v.tok, v.resto) : { ilegivel: true };
      }
      const consome = eq === -1 && nome.length > 2 && ("--unset".startsWith(nome) || "--chdir".startsWith(nome) || "--argv0".startsWith(nome));
      atual = extrairPrimeiroToken(atual.resto);
      if (consome && atual) atual = extrairPrimeiroToken(atual.resto);
      continue;
    }
    let pulaProximo = false;
    for (let k = 1; k < t.length; k += 1) {
      const c = t[k];
      if (c === "S") {
        const colado = t.slice(k + 1);
        if (colado) return valorLido(colado, atual.resto);
        const v = extrairPrimeiroToken(atual.resto);
        return v ? valorLido(v.tok, v.resto) : { ilegivel: true };
      }
      if (c === "u" || c === "C" || c === "a") { pulaProximo = k === t.length - 1; break; }
    }
    atual = extrairPrimeiroToken(atual.resto);
    if (pulaProximo && atual) atual = extrairPrimeiroToken(atual.resto);
  }
  return null;
}

/**
 * #405: caminho de script que MISTURA texto literal com expansao de variavel
 * (`scripts/$b.sh`, `"scripts/$b.sh"`) — a variavel escolhe QUAL script roda,
 * e isso e o mesmo caso de um script literal que o gate nao le por inteiro.
 * Token que e SO a expansao (`$CMD`, `"$t"`, `"$@"`) nao e caminho: pode ser
 * `-c "gh issue close 1"` inteiro, e continua ilegivel. Substituicao de
 * comando (`$(`, crase) nunca entra.
 */
function caminhoComVariavelELiteral(str) {
  if (!str.includes('$') || /\$\(|`/.test(str)) return false;
  const semAspas = str.replace(/["']/g, '');
  const semExpansao = semAspas.replace(/\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[@*#?$!0-9-]/g, '');
  return semExpansao.length > 0 && !semExpansao.startsWith('-');
}

/**
 * #898: o texto depois de `-File` sem as variáveis simples, que ali só escolhem a pasta do script ou preenchem um
 * argumento dele (`-File $S/a.ps1 "$S/b.png"`): depois de `-File` o PowerShell não lê comando nenhum. O nome do
 * arquivo tem de ser literal e terminar em `.ps1`; sem isso o texto volta como veio, e a variável barra.
 */
const VARIAVEL_SIMPLES = /\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\})/g;
function semVariaveisDoFile(texto) {
  const palavra = /^\s*((?:"[^"]*"|'[^']*'|[^\s"'])+)/.exec(texto);
  const script = palavra ? palavra[1].replace(/["']/g, "") : "";
  const ehScript = /(?:^|[\\/])[\w.-]+\.ps1$/i.test(script) && /^[\w.\\/: ~][\w.\\/: ~-]*$/.test(script.replace(VARIAVEL_SIMPLES, ""));
  return ehScript ? texto.replace(VARIAVEL_SIMPLES, "") : texto;
}

// Opcoes do shell que consomem o valor seguinte, depois do `-c`
// (`bash -c -o pipefail 'x'`): mesma lista de `CURTAS_COM_VALOR`/`LONGAS_COM_VALOR`.
const OPCOES_COM_VALOR_APOS_C = new Set(["-o", "+o", "-O", "+O", "--rcfile", "--init-file"]);

/**
 * #699 (D1): a palavra do script depois do `-c`. O bash ainda aceita opcoes
 * (`-x`, `-o pipefail`) e um `--` isolado entre o `-c` e o script; a partir
 * dali, a PRIMEIRA palavra do shell e o script, e as seguintes sao `$0`,
 * `$1`... que nao rodam. Devolve essa palavra CRUA, com as aspas, montada como
 * o bash a monta: trechos citados e nus colados ate o primeiro espaco fora de
 * aspas (contrabarra escapa o caractere seguinte, como no bash).
 */
/**
 * Quantas palavras a opcao curta `tok` consome depois dela (zerar-issues-14,
 * tarefa 5): `-o`, `+o`, `-O` e `+O` consomem uma; um grupo curto (`-xo`, `-co`,
 * `+oO`) consome uma por letra `o`/`O`. Qualquer outra opcao consome zero.
 */
function valoresDaOpcao(tok) {
  if (OPCOES_COM_VALOR_APOS_C.has(tok)) return 1;
  if (/^[-+][a-zA-Z]+$/.test(tok)) return (tok.match(/[oO]/g) || []).length;
  return 0;
}

/**
 * Palavra citada ou escapada cujo valor, sem aspas e sem contrabarra, comeca com
 * `-` ou `+`: na zona de opcoes o bash a le como opcao, e o gate nao le (ilegivel).
 */
function ehOpcaoDisfarcada(p) {
  return (p.citado || /[\\"']/.test(p.tok)) && /^[-+]/.test(p.tok.replace(/["'\\]/g, ""));
}

function palavraDoScript(resto, valoresPendentes = 0) {
  let s = resto.replace(/^\s+/, "");
  let viuFimDasOpcoes = false;
  let pendentes = valoresPendentes;
  for (;;) {
    const p = viuFimDasOpcoes ? null : extrairPrimeiroToken(s);
    if (pendentes > 0) {
      // Valor de opcao (`-co errexit`): consome a palavra sem ler se ela e opcao.
      if (!p) break;
      if (ehOpcaoDisfarcada(p)) return { palavra: "", resto: "", ilegivel: true };
      pendentes -= 1;
      s = p.resto;
      continue;
    }
    if (!p) break;
    if (ehOpcaoDisfarcada(p)) return { palavra: "", resto: "", ilegivel: true };
    if (p.citado || !/^[-+]/.test(p.tok)) break;
    if (p.tok === "--") { viuFimDasOpcoes = true; s = p.resto; continue; }
    pendentes = valoresDaOpcao(p.tok);
    s = p.resto;
  }
  s = s.replace(/^\s+/, "");
  let palavra = "";
  let aspa = null;
  let i = 0;
  for (; i < s.length; i += 1) {
    const c = s[i];
    if (aspa) {
      if (aspa === '"' && c === "\\" && i + 1 < s.length) { palavra += c + s[i + 1]; i += 1; continue; }
      if (c === aspa) aspa = null;
      palavra += c;
      continue;
    }
    if (/\s/.test(c)) break;
    if (c === "\\" && i + 1 < s.length) { palavra += c + s[i + 1]; i += 1; continue; }
    if (c === '"' || c === "'") aspa = c;
    palavra += c;
  }
  // Aspas mistas SEM contrabarra: o valor que o bash passa ao -c (aspas tiradas),
  // re-citado em aspas duplas para o desempacotador devolver exatamente esse valor.
  const depois = s.slice(i);
  if (palavraEMista(palavra) && !palavra.includes("\\")) {
    return { palavra: `"${valorDeAspasMistas(palavra).replace(/(["$`])/g, "\\$1")}"`, resto: depois, ilegivel: false };
  }
  return { palavra, resto: depois, ilegivel: false };
}

/**
 * #699: a palavra do script mistura aspas (`"echo"' \"; gh x'`). O bash reduz
 * cada trecho pela propria aspa, e o desempacotador so reduz palavra de uma
 * aspa so. Com contrabarra, a palavra e ilegivel: `\"` dentro de aspas simples
 * vira `"` na hora do bash e pode abrir outro comando. Sem contrabarra, o valor
 * (`valorDeAspasMistas`) e exato e o gate le o que roda.
 *
 * So a leitura do BASH (com contrabarra) conta: o script de `bash -c` e sempre
 * palavra de bash, mesmo chamado pelo PowerShell. Ler `\"` como fechamento de
 * aspas (leitura sem contrabarra) marcava `"echo \"oi\""` como mista.
 */
function palavraEMista(palavra) {
  return tokensComAspas(palavra, { contrabarra: true }).some((t) => t.mista);
}

function palavraIlegivel(palavra) {
  return palavra.includes("\\") && palavraEMista(palavra);
}

/** Valor de palavra com aspas mistas e SEM contrabarra: tira as aspas, como o bash. */
function valorDeAspasMistas(palavra) {
  let valor = "";
  let aspa = null;
  for (const c of palavra) {
    if (aspa) {
      if (c === aspa) aspa = null;
      else valor += c;
    } else if (c === "'" || c === '"') {
      aspa = c;
    } else {
      valor += c;
    }
  }
  return valor;
}

/**
 * Rede de segurança (zerar-issues-14, tarefa 5, achado 5): um `gh` como PALAVRA
 * do texto (sem aspas, por palavra, não por substring). Barra `/usr/bin/gh` e
 * `gh.exe`; deixa passar `--repo gh/foo` e um caminho com `gh` no meio, onde o
 * `gh` é só um pedaço de caminho de argumento.
 */
function temGhComoPalavra(texto) {
  return texto.replace(/["']/g, "").split(/\s+/).some((p) => p !== "" && normalizarNomeExecutavel(p) === "gh");
}

// Parâmetros do pwsh/powershell que CONSOMEM o valor seguinte (achado 8,
// zerar-issues-14, tarefa 5): sem consumir, `-ExecutionPolicy Bypass` deixaria
// `Bypass` como se fosse o fim das opções e o `-Command` depois dele sumiria.
const PWSH_PARAMS_COM_VALOR = [
  "-configurationname", "-configurationfile", "-custompipename", "-executionpolicy",
  "-inputformat", "-outputformat", "-settingsfile", "-windowstyle", "-workingdirectory",
  "-version", "-psconsolefile", "-ep", "-wd", "-if", "-of",
];
// As que recebem um caminho: o valor pode ter variável simples entre aspas (`-WorkingDirectory "$D"`).
const PWSH_OPCAO_DE_CAMINHO = /^-(?:wo|wd|se|configurationf|cu|ps)/i;

// O `powershell` que não conhece a opção (`-wd`, `-WorkingDirectory` em versão antiga) lê dali em diante como comando, e
// `-wd 'x; gh ...'` roda o `gh`. Valor com separador é lido também como comando; em pasta de verdade (`R&D`) não dá em nada.
const SEPARADOR_NO_VALOR = /[;|&(\r\n]/;
const semX86 = (v) => v.replace(/\(x86\)/gi, "");

// Anda pelas opções do pwsh na ordem, como `desempacotarWrapperDeString`, e para na que traz o comando ou o arquivo: dali em
// diante `-S "git add -A"` é argumento do comando interno, não opção do pwsh. Devolve as posições relativas a `i`.
function opcoesDoPwsh(toks, i) {
  const valores = new Set(), nomes = new Set();
  for (let j = i + 1; j < toks.length && toks[j].v.startsWith("-"); j += 1) {
    const { v } = toks[j];
    nomes.add(j - i);
    if (casaPrefixoDeFlag(v, "-encodedcommand") || casaPrefixoDeFlag(v, "-command") || /^-(?:ec|cwa|f|fi|fil|file)$/i.test(v)) break;
    if (PWSH_PARAMS_COM_VALOR.some((nome) => casaPrefixoDeFlag(v, nome))) { j += 1; valores.add(j - i); }
  }
  return { valores, nomes };
}
// As opções que o `powershell` e o `pwsh` conhecem os dois. Diante de outra, o `powershell` lê
// dali em diante como comando, e o `-File` que vier depois não é mais opção (`-wd -File x.ps1 '; gh ...'`, #898).
// Abreviação curta demais (`-n`) também é desconhecida: cada nome traz o menor prefixo aceito.
const PWSH_OPCOES_DOS_DOIS = [
  ["-nop", "-noprofile"], ["-nol", "-nologo"], ["-noni", "-noninteractive"], ["-sta", "-sta"], ["-mta", "-mta"],
  ["-ex", "-executionpolicy"], ["-ep", "-ep"], ["-wi", "-windowstyle"],
];

// Para os gates que não barram por ilegibilidade: os textos que o wrapper pode rodar. Com opção do pwsh que não se lê, a
// contrabarra (`a\'b`, `"C:\\a\\"`) pode ter escondido o `-Command` de quem tokeniza sem ela. O segmento é lido também com os
// pares de contrabarra trocados por `_`, como o bash os junta, e cru, sem aspa nenhuma.
// `soLegivel`: o interno ilegível por ele mesmo (`-Command "$X"`) não volta.
// Com mais de 40 `-c` no segmento seguem só as leituras que não voltam a se dividir: `pwsh` dentro de `pwsh`,
// cada um com a opção ilegível, multiplicaria os textos até o hook estourar o tempo e deixar passar.
function internosDoWrapper(toks, pos, segmento, { ferramenta, soLegivel = false } = {}) {
  const le = (palavras, i) => (i === null ? {} : desempacotarWrapperDeString(textoAPartir(palavras, i), { ferramenta }));
  const { interno, ilegivel, tentativa } = le(toks, pos);
  if (interno !== null) return ilegivel && soLegivel ? [] : [interno];
  if (tentativa === undefined) return [];
  const comPares = tokensComAspas(segmento.replace(/\\["'\\]/g, "_"));
  const doBash = le(comPares, posicaoDeComando(comPares));
  const cru = segmento.replace(/["'\\]+/g, " ").split(/\s-c(?:o(?:m(?:m(?:a(?:nd?)?)?)?)?)?(?=\s)/i);
  const inteiras = [tentativa, doBash.interno ?? doBash.tentativa];
  if (cru.length > 41) return [...new Set([...inteiras.filter((t) => t && !/pwsh|powershell/i.test(t)), ...cru].map((t) => t.trim()).filter(Boolean))];
  return [...new Set([...inteiras, ...cru.slice(1)].map((t) => (t || "").trim()).filter(Boolean))];
}

// O texto do `-Command`/`-c` sem aspas de um `pwsh`, mais os valores de opção que podem ser comando; `null` sem ele.
function textosDoCommand(toks, pos) {
  const i = toks.findIndex((t, k) => k > pos && !t.q && /^-(c|command)$/i.test(t.v));
  if (i === -1) return null;
  const valores = toks.slice(pos + 1, i).map((t) => t.v).filter((v) => SEPARADOR_NO_VALOR.test(semX86(v)));
  return [toks.slice(i + 1).map((t) => t.v).join(" "), ...valores];
}

// O valor de uma opção de caminho lido como comando. As aspas de dentro ficam (`"x; git -c user.name='a b' add -A"`); aspa ou
// crase sem par, e contrabarra no fim, engoliriam a linha seguinte: aí saem todas. Um `<#` ou `<<` aberto faria o mesmo.
function valorComoComando(bruto) {
  const cru = bruto.trim();
  const dentro = /^"(?:[^"\\]|\\[\s\S])*"$|^'[^']*'$/.test(cru) ? desempacota(cru) : null;
  const inteiro = dentro !== null && !/\\$/.test(dentro) && !/["'`]/.test(dentro.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, ""));
  return (inteiro ? dentro : cru.replace(/["'\\`]/g, "")).replace(/[<#]/g, " ").trim();
}

function desempacotarWrapperDeString(segmento, opcoes = {}) {
  const { ferramenta } = opcoes;
  const p1 = extrairPrimeiroToken(segmento);
  if (!p1) return { interno: null, ilegivel: false };
  const exe = normalizarNomeExecutavel(p1.tok);

  if (exe === "source" || exe === ".") {
    return { interno: null, ilegivel: true };
  }
  if (exe === "env") {
    const split = lerSplitStringDoEnv(p1.resto);
    if (!split) return { interno: null, ilegivel: false };
    if (split.ilegivel) return { interno: null, ilegivel: true };
    return { interno: (split.valor + " " + split.resto.trim()).trim(), ilegivel: false };
  }
  if (exe === "&" && ferramenta === "PowerShell") {
    // `& <caminho literal> args` e o mesmo comando que `<caminho> args`: o
    // call operator so existe porque o PowerShell nao executa string citada
    // sem ele (`& "C:\Program Files\nodejs\node.exe" --version`). Devolve o
    // resto como `interno`, e quem chama analisa como comando comum — `& git
    // add -A` continua barrando pelo git, nao pelo `&`. Mesma regra que `bash
    // ./x.sh` ja segue (D17). Continua ILEGIVEL o alvo que nao se le: script
    // block (`& { ... }`), subexpressao (`& (...)`), variavel ou crase fora de
    // aspas simples (`& $exe`, `& "$dir\x.exe"`). Barrado em 2026-09-22
    // conferindo o Node novo com o caminho escrito por extenso.
    const alvo = extrairPrimeiroToken(p1.resto);
    // Variavel so no DIRETORIO, entre aspas duplas (`& "$t\x.ps1" args`): o
    // arquivo que roda e nomeado em literal, e o gate nao le o conteudo de
    // `& "C:\x\x.ps1"` tambem — mesmo risco, mesmo veredito (#405 fez isso
    // para `bash scripts/$b.sh`). O comando segue analisado pelo nome
    // literal, entao `& "$dir\git.exe" add -A` continua barrando pelo git.
    // Barrado em 2026-10-09 rodando um script do scratchpad por `$t`.
    // So `.ps1`: a revisao de seguranca do commit mostrou que liberar qualquer
    // nome estendia a esta forma buracos que o gate ja tem com nome literal
    // (`git.cmd`, `GIT.EXE`, `"git.exe "` passam na main). Script e o caso
    // que motivou; executavel com variavel no diretorio continua ilegivel.
    if (alvo && alvo.aspa === '"' && !/\$\(|`/.test(alvo.tok)) {
      const sep = Math.max(alvo.tok.lastIndexOf('\\'), alvo.tok.lastIndexOf('/'));
      const nome = sep >= 0 ? alvo.tok.slice(sep + 1) : '';
      if (/^[\w.-]+\.ps1$/i.test(nome) && /^\$(\{[A-Za-z_][\w:]*\}|[A-Za-z_][\w:]*)/.test(alvo.tok)) {
        return { interno: `"${nome}"${alvo.resto}`.trim(), ilegivel: false };
      }
    }
    const naoSeLe = !alvo ||
      /^[{}()]$/.test(alvo.tok) ||
      /^[({]/.test(alvo.resto) ||
      (alvo.aspa !== "'" && /[$`@]/.test(alvo.tok));
    if (naoSeLe) return { interno: null, ilegivel: true };
    return { interno: p1.resto.trim(), ilegivel: false };
  }

  if (exe === "eval" || exe === "invoke-expression" || exe === "iex") {
    // Issue #456: `... | iex` sem argumento executa a SAIDA do comando
    // anterior do pipeline — texto que nao esta na linha, entao ilegivel.
    if ((exe === "invoke-expression" || exe === "iex") && p1.resto.trim() === "") {
      return { interno: null, ilegivel: true };
    }
    const interno = desempacota(p1.resto);
    // zerar-issues-14, tarefa 5 (achado 2): `eval $'...'` e `eval $"..."` são
    // texto que o bash expande com regras que o gate não lê (`\n`, `\t`, `\x41`),
    // então o script é ilegível. Mesma regra que vale para o script do `bash -c`.
    // Revisão de segurança do commit 6b306b39: o `$'` em QUALQUER ponto do texto
    // (`eval echo hi\; $'gh' issue close 12`), não só no começo. Só fora de aspas,
    // como no `bash -c` (`contemConstrucaoIlegivel` já usa
    // `temAspaDeCifraoForaDeAspas`): em `eval "grep 'x$' f"` o `$'` é âncora de
    // regex citada, não aspa ANSI-C (revisão 3 da zerar-issues-14).
    // O `eval` relê o texto DEPOIS da remoção de aspas: em palavra mista
    // (`eval '$'"'gh' issue comment 5"`) o `$'` só aparece juntando as partes,
    // e o `interno` cru não o mostra fora de aspas (revisão 4). Confere também
    // o texto desaspado, palavra por palavra, que é o que o `eval` executa.
    // No `eval` (bash), o texto desaspado é o que roda, e é ele que vira o
    // `interno`: desde que a palavra mista chega crua (`raw`, #699), o
    // `desempacota` devolvia `'gh issue close 12'""` ainda citado, e o gate de
    // subagente não via o `gh` (revisão de segurança do ab00f990). O `--` que
    // o `eval` aceita antes do script é pulado. O `iex` segue as aspas do PowerShell.
    if (exe === "eval") {
      const desaspado = desasparComoBash(p1.resto).replace(/^\s*--(?=\s|$)/, "").trim();
      return { interno: desaspado, ilegivel: contemConstrucaoIlegivel(interno) || contemConstrucaoIlegivel(desaspado) };
    }
    return { interno, ilegivel: contemConstrucaoIlegivel(interno) };
  }

  const p2 = extrairPrimeiroToken(p1.resto);
  if (!p2) return { interno: null, ilegivel: false };

  if (exe === "pwsh" || exe === "powershell") {
    // zerar-issues-14, tarefa 5 (achado 8): o -Command pode vir depois de outros
    // parâmetros (`-NoProfile`, `-ExecutionPolicy Bypass`), e parâmetro com valor
    // consome o valor seguinte. Sem -Command, falha fechada se houver `gh` como palavra.
    let atual = p2;
    let viuFile = false;
    let depoisDoFile = null;
    let soConhecidas = true;
    // Opção que não se lê deixa o comando ilegível, mas o passeio segue: quem não barra por ilegibilidade
    // (`gate-matar-por-nome`, `gate-subagente-sem-instalar`) confere o que der para ler em `tentativa`.
    let opcaoIlegivel = false;
    const valoresLidos = [];
    const fim = (interno, ilegivel) => {
      // O comando vem primeiro e cada valor na sua linha: `'x;#'` ou `'x;('` antes dele o comentaria ou o deixaria dentro do grupo.
      // Com `-File` o interno é nulo para o gate ler o script do disco. Havendo valor a conferir, vai a chamada do script
      // sem as opções, que o gate lê do mesmo jeito.
      if (valoresLidos.length && interno === null) interno = `${exe} -File "${atual.tok}"${atual.resto}`;
      // Aspa sem par no comando (`Write-Output it's`) engoliria as linhas de baixo: aí os valores vêm antes.
      const aspaAberta = /["']/.test((interno || "").replace(/"[^"]*"|'[^']*'/g, ""));
      if (valoresLidos.length && interno !== null) interno = (aspaAberta ? [...valoresLidos, interno] : [interno, ...valoresLidos]).join("\n");
      return opcaoIlegivel ? { interno: null, ilegivel: true, tentativa: interno } : { interno, ilegivel };
    };
    while (atual) {
      // `-ec` é apelido de -EncodedCommand e não prefixo dele (revisão 2).
      if (casaPrefixoDeFlag(atual.tok, "-encodedcommand") || /^[-/]ec$/i.test(atual.tok)) {
        // Com valor a conferir (ou que não se leu), vai a chamada sem as opções, que volta a ser ilegível na leitura de dentro.
        return valoresLidos.length || opcaoIlegivel ? fim(`${exe} -EncodedCommand${atual.resto}`, false) : { interno: null, ilegivel: true };
      }
      if (!viuFile && /^-f(i(l(e)?)?)?$/i.test(atual.tok)) {
        viuFile = true;
        if (soConhecidas) depoisDoFile = atual.resto;
      }
      soConhecidas = soConhecidas && PWSH_OPCOES_DOS_DOIS.some(([menor, nome]) => atual.tok.length >= menor.length && casaPrefixoDeFlag(atual.tok, nome));
      if (casaPrefixoDeFlag(atual.tok, "-command")) {
        const interno = desempacota(atual.resto);
        return fim(interno, contemConstrucaoIlegivel(interno));
      }
      if (PWSH_PARAMS_COM_VALOR.some((nome) => casaPrefixoDeFlag(atual.tok, nome))) {
        // Variável fora de aspas o bash divide: `-ep $X` pode trazer um `-Command` junto. Entre aspas só passa onde o
        // valor é um caminho: quem chama pode ter posto entre aspas a palavra mista (`By"pass"$X`). E só a variável
        // simples: `"$@"` e `"${A[@]}"` viram várias palavras mesmo entre aspas.
        // No bash, aspa depois de contrabarra é texto; no PowerShell a contrabarra é literal e a aspa abre.
        const [bruto] = (ferramenta === "PowerShell" ? /^\s*(?:"[^"]*"|'[^']*'|[^\s"'])*/ : /^\s*(?:\\["']?|"[^"]*"|'[^']*'|[^\s"'\\])*/).exec(atual.resto);
        const soLiteral = !PWSH_OPCAO_DE_CAMINHO.test(atual.tok);
        // `$` no fim é o começo de `${X}`, que o segmentador do gate de Issue parte na chave.
        if (/\$$/.test(bruto) || contemConstrucaoIlegivel(soLiteral ? bruto : bruto.replace(/"([^"]*)"|'[^']*'/g, (_, dentro) => (dentro || "").replace(VARIAVEL_SIMPLES, "")))) opcaoIlegivel = true;
        if (SEPARADOR_NO_VALOR.test(semX86(bruto))) valoresLidos.push(valorComoComando(bruto));
        // Avança pela palavra inteira: em `'./a'/sub -Command x` o `/sub` era lido como posicional (#900).
        const depoisDoValor = atual.resto.slice(bruto.length);
        // `a\ b` chega partido de quem tokeniza sem contrabarra: o resto da palavra não é o próximo argumento.
        const partida = ferramenta !== "PowerShell" && (/\\"$/.test(bruto) || (/\\$/.test(bruto) && depoisDoValor.trim() !== ""));
        if (partida || /^["']/.test(depoisDoValor)) opcaoIlegivel = true;
        atual = extrairPrimeiroToken(depoisDoValor);
        continue;
      }
      // `\-wd` e `-\wd` são `-wd` para o bash; quem tokeniza sem contrabarra não os reconhece.
      if (ferramenta !== "PowerShell" && /^(?:\\+-|-[^\s]*\\)/.test(atual.tok)) {
        opcaoIlegivel = true;
        atual = { ...atual, tok: atual.tok.split("\\").join("") };
        continue;
      }
      if (!atual.tok.startsWith("-")) break;
      // Variável colada no nome da opção (`-NoProfile$X`): o bash a divide, e ela pode trazer um `-Command` (#900).
      // No PowerShell, `-NoProfile:$false` é valor literal do próprio switch.
      const nomeDaOpcao = ferramenta === "PowerShell" ? atual.tok.replace(/:\$(?:true|false)$/i, "") : atual.tok;
      if (/\$$/.test(nomeDaOpcao) || contemConstrucaoIlegivel(nomeDaOpcao)) opcaoIlegivel = true;
      atual = extrairPrimeiroToken(atual.resto);
    }
    // Sem -Command o `powershell.exe` roda o texto posicional como comando. Falha
    // fechada: `gh` encostado em separador do PowerShell (`;&|(){}`, aspa, crase)
    // também conta, não só o `gh` separado por espaço (revisão do commit 6b306b39).
    // O texto posicional é lido como o de um -Command (revisão do commit c66b56ee):
    // vai para o segmentador, e construção ilegível nele barra.
    const posicional = atual ? `${atual.tok} ${atual.resto}`.trim() : "";
    const ghColado = temGhComoPalavra(p1.resto) || /(^|[\s;&|(){}"'`])gh(\.exe)?([\s;&|(){}"'`]|$)/i.test(p1.resto);
    if (posicional === "") return fim(valoresLidos.length ? "" : null, ghColado);
    // `-File x.ps1` e `pwsh x.ps1` rodam um ARQUIVO: interno nulo, para o gate
    // ler o script do disco como fazia na base (revisão 2: `x.ps1` relativo passava).
    // Só uma palavra sem espaço nem separador terminada em `.ps1` é caminho de
    // arquivo; a construção ilegível do texto continua barrando (revisão de
    // segurança do commit 4fb5da84). E só caractere de caminho: parêntese,
    // colchete, vírgula, `#` ou aspa no meio é sintaxe do PowerShell, não nome
    // de arquivo (revisão de segurança do commit d9edb887).
    // No `powershell.exe` o posicional é -Command: o atalho de arquivo só vale se
    // o caminho for o texto inteiro (`powershell x.ps1 ';' gh ...` roda os dois).
    // No `pwsh` o posicional é -File e o resto são argumentos do script.
    const ehCaminhoPs1 = /^(["']?)[\w.\\\/:~-]+\.ps1\1$/i.test(atual.tok);
    if (viuFile) {
      const texto = opcoes.scriptComVariavel === 'desconhecido' && depoisDoFile !== null ? semVariaveisDoFile(depoisDoFile) : posicional;
      return fim(null, ghColado || contemConstrucaoIlegivel(texto));
    }
    if (ehCaminhoPs1 && (exe === "pwsh" || atual.resto.trim() === "")) return fim(null, ghColado || contemConstrucaoIlegivel(posicional));
    return fim(desempacota(posicional), ghColado || contemConstrucaoIlegivel(posicional));
  }

  if (exe === "cmd") {
    // #694: `cmd` aceita chaves antes do /c (`/q`, `/s`, `/d`, `/e:on`) e a forma
    // com duas barras (`//c`, `//k`). As chaves de uma letra saem antes do /c.
    let atual = p2;
    while (atual && /^\/{1,2}[a-z](:\w+)?$/i.test(atual.tok) && !/^\/{1,2}[ck]$/i.test(atual.tok)) {
      atual = extrairPrimeiroToken(atual.resto);
    }
    if (!atual) return { interno: null, ilegivel: false };
    // zerar-issues-14, tarefa 5 (achado 7): o cmd aceita o comando colado à flag
    // (`//cgh issue close 12`, `/c"gh issue close 12"`). O texto colado é o
    // começo do comando, e o resto do segmento vem depois dele.
    const colado = /^\/{1,2}[ck](.+)$/i.exec(atual.tok);
    if (!colado && !/^\/{1,2}[ck]$/i.test(atual.tok)) return { interno: null, ilegivel: false };
    const interno = desempacota((colado ? colado[1] : "") + atual.resto);
    return { interno, ilegivel: contemConstrucaoIlegivel(interno) };
  }

  const flagEsperada = WRAPPERS_DE_COMANDO[exe];
  if (!flagEsperada) return { interno: null, ilegivel: false };

  // Aceita -c isolado ou flags curtas coladas terminando em c: -xc, -ec, etc.
  // Pula flags que começam com - ou + e não são a flag esperada, até
  // encontrá-la — flag com valor conhecida (W1: -o/+o/-O/+O/--rcfile/
  // --init-file) consome também o token seguinte, como o proprio valor.
  const curtas = CURTAS_COM_VALOR[exe];
  const longas = LONGAS_COM_VALOR[exe];
  let current = p2;
  while (current) {
    const tokLower = current.tok.toLowerCase();
    const ehFlagEsperada = tokLower === flagEsperada || /^-[a-z]*c[a-z]*$/i.test(current.tok);
    if (ehFlagEsperada) {
      // #699 (D1): o script e so a palavra depois do -c (ver palavraDoScript).
      // `escopo: "palavra"` diz ao gate que o resto do segmento (`$0`, `$1`...)
      // nao entra na checagem de aspas mistas: so a palavra do script entra.
      // Rede de seguranca (zerar-issues-14, tarefa 5): `gh` como palavra depois
      // do script, nas palavras sem aspas, e ilegivel, qualquer que seja o script.
      // zerar-issues-14, tarefa 5 (achado 2): script `$'...'`/`$"..."` é ilegível.
      // (achado 5): a rede olha palavra por palavra, não o texto (`--repo gh/foo` passa).
      const zona = palavraDoScript(current.resto, valoresDaOpcao(current.tok));
      if (zona.ilegivel || /^\$["']/.test(zona.palavra) || palavraIlegivel(zona.palavra) || temGhComoPalavra(zona.resto)) {
        return { interno: null, ilegivel: true, escopo: "palavra" };
      }
      const interno = desempacota(zona.palavra);
      // O fish tem sintaxe própria: `(cmd)` substitui comando e a contrabarra
      // escapa diferente. Script de fish com `\`, `(` ou `$` é ilegível
      // (revisão de segurança do commit 6b306b39).
      // Lista do que é permitido, não do que é proibido: o fish também expande
      // `{a,b}`, `*`, `?` e `~` (revisão de segurança do commit c66b56ee).
      if (exe === "fish" && !/^[A-Za-z0-9 \t._\/=:,+-]*$/.test(interno)) return { interno: null, ilegivel: true, escopo: "palavra" };
      return { interno, ilegivel: contemConstrucaoIlegivel(interno), escopo: "palavra" };
    }
    // Se começa com - ou + mas não é a flag esperada, pula (e o valor dela,
    // se for flag reconhecida com valor) e tenta o próximo token.
    if (current.tok.startsWith("-") || current.tok.startsWith("+")) {
      const ehLonga = current.tok.startsWith("--");
      const consomeValor = ehLonga
        ? longas && longas.has(tokLower)
        : curtas && curtas.has(current.tok[current.tok.length - 1]);
      if (consomeValor) {
        const valor = extrairPrimeiroToken(current.resto);
        current = valor ? extrairPrimeiroToken(valor.resto) : null;
      } else {
        current = extrairPrimeiroToken(current.resto);
      }
      continue;
    }
    // Token que não começa com - nem +, não é flag conhecida nem o -c —
    // neste ponto é um CAMINHO DE SCRIPT (R21, rodada 15, lote 4, 2026-09-04).
    // Igual a `node x.cjs` e `./script.sh`, que ninguém bloqueia. Continua
    // ilegível: wrappers de ARQUIVO (source/./& PowerShell), flags -Command
    // base64 (-EncodedCommand), e construções com variável/substituição — as
    // três primeiras já saíram nos ramos acima; a última chega aqui, e é o que
    // a linha abaixo separa.
    //
    // O que D17 autoriza é parar de chamar de ilegível a execução de um ARQUIVO
    // — um caminho literal, que se pode ler. `bash $CMD` não é um caminho: é
    // uma variável não resolvida, e o que ela contém é exatamente o que ninguém
    // consegue ler aqui. Antes deste conserto ela caía junto com o caminho e os
    // três gates de texto liberavam em silêncio — e para wrapper conhecido não
    // existe a rede do W2 atrás, porque ela é pulada de propósito. Medido na
    // revisão do lote 4: `bash -c com aspas` barrava e `bash $CMD` passava.
    // O tokenizador separa chaves e parenteses em tokens proprios, entao
    // `${SCRIPT}` e `$(gerar)` chegam aqui como o token `$` sozinho, que nao
    // casa construcao nenhuma. O que se julga e a palavra INTEIRA: o token
    // mais o que vem colado nele ate o proximo espaco.
    // D2 (#309): variável citada com aspas duplas, sozinha, como ÚLTIMO
    // argumento (redirecionamento não conta) é um CAMINHO — mesmo tratamento
    // que um caminho literal (`./script.sh`) já recebe logo abaixo. Sem
    // aspas, ou com mais argumento depois, cai no `contemConstrucaoIlegivel`
    // de sempre.
    if (ehVariavelCitadaFinal(current)) {
      return { interno: null, ilegivel: false };
    }

    const coladoNoToken = /^[^\s]*/.exec(current.resto)[0];
    if (opcoes.scriptComVariavel === 'desconhecido' && caminhoComVariavelELiteral(current.tok + coladoNoToken)) {
      return { interno: null, ilegivel: false };
    }
    if (contemConstrucaoIlegivel(current.tok + coladoNoToken)) {
      return { interno: null, ilegivel: true };
    }
    return { interno: null, ilegivel: false };
  }
  return { interno: null, ilegivel: false };
}

module.exports = {
  tokensComAspas,
  ehComando,
  nomeDeWrapper,
  WRAPPERS_QUE_REPASSAM,
  OPERADORES_DE_DOIS,
  pularFlagsDoWrapper,
  posicaoDeComando,
  textoAPartir,
  WRAPPERS_DE_COMANDO,
  desempacotarWrapperDeString,
  internosDoWrapper,
  textosDoCommand,
  reduzEscapeAspasDuplas,
  contemConstrucaoIlegivel,
  colapsaContinuacaoDeLinha,
  colapsaContinuacaoDeLinhaNoTopo,
  semContrabarra,
};
