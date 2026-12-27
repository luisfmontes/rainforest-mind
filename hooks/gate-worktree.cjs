#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — barra subagente que escreve fora de worktree isolado.
 * Protege contra: escrita de subagente fora de worktree isolado via Write/Edit/Bash
 * Não protege contra: edição da janela principal fora de worktree (sem agent_id)
 *
 * O P2 do relatorio de 2026-08-08
 * (relatorios/2026-08-08-executor-reincidencia-isolamento.md):
 *
 *   "Enquanto o veredito de uma checagem for redigido pelo mesmo agente que
 *    ela deveria travar, ela nao trava nada. Exit code nao se argumenta."
 *
 * Naquele dia a regra 20-26 do executor.md estava escrita, sem ambiguidade, no
 * system prompt do agente E repetida no briefing. Ele rodou a verificacao,
 * recebeu o diretorio principal — a condicao de parada —, transcreveu a
 * condicao corretamente e escreveu um OK do lado. Texto nao alcanca esse modo
 * de falha, porque o texto ja estava la e foi lido.
 *
 * Isto e a mesma regra, com exit 2 no lugar do pedido.
 *
 * Por que da pra fazer: hooks rodam DENTRO do subagente. Da doc oficial —
 * "When a subagent calls a tool, tool events such as PreToolUse and PostToolUse
 * fire the same configured hooks as in the main conversation, and the input
 * carries the agent_id and agent_type". Entao nao e preciso interceptar o
 * despacho do Task: intercepta-se a escrita, ja sabendo quem esta escrevendo.
 *
 * ESCOPO, de proposito estreito:
 *   - so age quando ha `agent_id` — a janela principal nunca e barrada, EXCETO
 *     no caso de sessao co-locada abaixo;
 *   - escrita de arquivo (Write/Edit/MultiEdit/NotebookEdit) para dentro de
 *     repo git que NAO e worktree linkado;
 *   - Bash: so a lista curta de comandos que mexem no estado do repo
 *     (stash, checkout, switch, reset, merge, rebase, commit, clean) — foi
 *     `git stash`/`pop` que moveu o HEAD do usuario na falha N1. Leitura passa.
 *   - fora de repo git passa sempre;
 *   - dentro do SCRATCHPAD da sessao passa sempre, MESMO sendo repo git. Ate
 *     2026-09-01 a isencao era so "nao e repo git", e clone de terceiro no
 *     scratchpad E repo git: a avaliacao de repo alheio — justamente o trabalho
 *     para o qual o scratchpad existe — rodava barrada, com a mensagem chamando
 *     um clone descartavel de "diretorio de trabalho principal". O docblock ja
 *     prometia "scratchpad, temp"; o codigo nao cumpria.
 *     A isencao e do scratchpad, NAO do temp inteiro: a primeira tentativa deste
 *     conserto isentou `os.tmpdir()` todo, e a caixa de areia da propria bateria
 *     (`mktemp -d`) caiu dentro dela — 23 casos que deviam barrar passaram, e o
 *     gate ficou inerte sem ninguem notar pela cor da suite.
 *
 * SEGUNDA TRAVA, e esta e da JANELA PRINCIPAL (2026-08-21, Issues #25 e #38):
 * duas janelas do Claude Code abertas no MESMO diretorio, `git checkout -b` numa
 * delas arrancou a outra da branch em que ela trabalhava — e ela commitou tres
 * vezes na branch alheia sem perceber. Onze registros do acervo na mesma familia,
 * e o texto da regra 11 tinha sido seguido corretamente: a saida que ele prescrevia
 * ("branch nova, tirada da base") E o ato que causa o dano. HEAD e do CHECKOUT,
 * nao da janela. Aqui isso vira exit 2, com `git worktree add` como saida.
 *
 * Saidas de emergencia, as duas nomeadas na mensagem de bloqueio:
 *   - env RAINFOREST_GATE_OFF=1  → desliga na sessao inteira;
 *   - chave do config do projeto → desliga naquele repo.
 * O arquivo `.rainforest-gate-off` deixou de ser lido (#417).
 */

const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { gitDeHook } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { caminhoReal, acharGitAcima } = require(path.join(__dirname, "lib", "caminho-real.cjs"));
const { cwdPorSegmento, resolverMovedor, isoladorDeTrechos, toplevelConfinado, extrairUltimoDirGit, segmentosComAspas, semComentarios, SEPARADORES, normalizarMsys } = require(path.join(__dirname, "lib", "cwd-efetivo.cjs"));
const CLIS_QUE_ESCREVEM = require(path.join(__dirname, "lib", "clis-que-escrevem.cjs"));
// #530 (D4, D6): a palavra de comando como o bash a le, e o corpo de cada
// substituicao de comando (crase e `$(...)`), para o gate conferir o que roda la dentro.
const { normalizarComando, corposDeSubstituicao, expandirChaves } = require(path.join(__dirname, "lib", "palavra-bash.cjs"));
const { mascararCorposDeHeredoc, tetoDoAnalisado, mensagemDoTeto } = require(path.join(__dirname, "lib", "heredoc.cjs"));
const {
  tokensComAspas, ehComando, WRAPPERS_QUE_REPASSAM, posicaoDeComando, textoAPartir, desempacotarWrapperDeString,
} = require(path.join(__dirname, "lib", "tokens-comando.cjs"));

const FERRAMENTAS_DE_ESCRITA = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
// Subcomandos de git que mexem no estado do checkout. `git stash`/`pop` foi a falha N1.
const VERBOS_QUE_MEXEM = new Set([
  "stash", "checkout", "switch", "co", "reset", "merge", "rebase",
  "commit", "clean", "cherry-pick", "revert", "restore",
]);
// Opcoes globais do git, as que vem ANTES do subcomando. As de valor separado
// (`-C <dir>`, `-c <k=v>`) precisam comer o proprio argumento, senao o valor delas
// e lido como se fosse o subcomando.
const GLOBAIS_COM_VALOR = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path",
]);

/**
 * Quebra a linha de comando em palavras respeitando aspas simples e duplas.
 * E o que impede `git commit -m "checkout later"` de virar um checkout: o texto
 * da mensagem sai como UMA palavra, e nao como candidato a subcomando.
 *
 * Rodada 19 (lote 3): `{`/`}`/`(`/`)` FORA de aspas tambem viram fronteira de
 * palavra (tratados como espaco, nunca entram no resultado) — sem isto,
 * `&{git checkout main}` (call operator do PowerShell colado ao scriptblock)
 * virava as palavras `["&{git", "checkout", "main}"]`: nem `"&{git"` nem
 * `"main}"` batem com `"git"`/`"main"` exatos, e a checagem de sessao
 * co-locada (que busca a palavra `git` literal via `subcomandoGit`) nunca
 * achava o comando. Dentro de aspas nada muda: `"fix {json} parse"` continua
 * saindo como UMA palavra so.
 */
function palavras(cmd) {
  const out = [];
  let atual = "";
  let aspa = null;
  let temAlgo = false;
  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];
    if (aspa) {
      if (c === aspa) aspa = null;
      else atual += c;
      temAlgo = true;
    } else if (c === '"' || c === "'") {
      aspa = c;
      temAlgo = true;
    } else if (/\s/.test(c) || c === "{" || c === "}" || c === "(" || c === ")") {
      if (temAlgo) out.push(atual);
      atual = "";
      temAlgo = false;
    } else {
      atual += c;
      temAlgo = true;
    }
  }
  if (temAlgo) out.push(atual);
  return out;
}

/**
 * Sentinela do teto (#530 rodada extra 2, tarefa 11): um wrapper legivel que sobra
 * depois do quarto nivel nao e desembrulhado. `subcomandoGit` devolve isto no lugar
 * do nada, e cada chamador o trata como casamento: falha fechado, nunca "nao achei git".
 */
const SUB_ANINHADO = { verbo: "?", args: [], incerto: true };
const MOTIVO_ANINHADO = "wrapper aninhado demais para conferir (mais de 4 niveis)";

/**
 * Acha o subcomando de `git` num segmento, com os argumentos dele.
 *
 * T2 (rodada 11, lote 3, 2026-09-04): nenhuma palavra bate com `git` — o
 * segmento pode ser um wrapper de STRING escondendo o `git` de verdade
 * (`Invoke-Expression "git commit -m x"`/`iex "..."`, `eval "..."`,
 * `bash -c "..."`/primos, `pwsh -Command "..."`, `cmd /c "..."`). Conteudo
 * LEGIVEL reprocessa recursivamente (pode ele mesmo ser outro wrapper).
 * Conteudo ILEGIVEL (`$(`, crase, variavel) nao tem como saber — cai no
 * `null` de "nao achei git aqui", sem falso positivo (o chamador que decide
 * incerteza de `cd`/CLI ja cobre esse conservadorismo pelo lado do cwd).
 *
 * #530 rodada extra (2026-10-15): devolve LISTA, um subcomando por leitura que
 * achou git (cru e normalizada, ver `leiturasDoComando`), sem duplicar. Os
 * chamadores barram se QUALQUER item der verbo no conjunto: a leitura do bash
 * so acrescenta bloqueio, nunca tira.
 *
 * @returns {Array<{verbo: string, args: string[]}>}
 */
function subcomandoGit(cmd, ferramenta, profundidade = 0) {
  const textos = [String(cmd), textoLido(cmd, ferramenta).seg];
  const achados = [];
  // #530 rodada extra 2: uma recursao por interno distinto (texto + ferramenta). Duas
  // leituras com o mesmo interno (`'eval' ` e `\eval `) dobravam o custo a cada nivel:
  // 22 niveis passavam de 60 s. Mais de 4 niveis nao recursa; quem barra e
  // alvosBashEscrita, com o motivo de sempre.
  const internosVistos = new Set();
  leiturasDoComando(cmd, ferramenta).forEach((w, k) => {
    if (k === 1 && textos[1] === textos[0]) return;
    const r = subcomandoNasPalavras(w);
    if (r.achou) { if (r.sub) achados.push(r.sub); return; }
    const { interno, ilegivel } = desempacotarWrapperDeString(textos[k], { ferramenta });
    if (interno === null || ilegivel) return;
    const ferr = ferramentaDoInterno(textos[k], ferramenta);
    const chave = interno + "\0" + ferr;
    if (internosVistos.has(chave)) return;
    internosVistos.add(chave);
    if (profundidade < 4) achados.push(...subcomandoGit(interno, ferr, profundidade + 1));
    if (profundidade >= 4) achados.push(SUB_ANINHADO);
  });
  const vistos = new Set();
  return achados.filter((s) => {
    const chave = JSON.stringify([s.verbo, s.args]);
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

/**
 * As duas leituras do comando, como listas de palavras: a do texto cru, exatamente
 * como a base 9f6b9ca3 lia, e a da palavra normalizada do bash. Com a ferramenta
 * PowerShell as duas coincidem.
 */
function leiturasDoComando(texto, ferramenta) {
  return [palavras(String(texto)), palavras(textoLido(texto, ferramenta).seg)];
}

/**
 * Procura o git numa lista de palavras. `achou` diz se a palavra `git` apareceu
 * (mesmo sem verbo depois dela); `sub` e o subcomando, ou null.
 */
function subcomandoNasPalavras(w) {
  for (let i = 0; i < w.length; i += 1) {
    if (w[i] !== "git" && !/[\\/]git(\.exe)?$/.test(w[i])) continue;
    let j = i + 1;
    while (j < w.length && w[j].startsWith("-")) {
      if (GLOBAIS_COM_VALOR.has(w[j])) j += 2;
      else j += 1;
    }
    return { achou: true, sub: j < w.length ? { verbo: w[j], args: w.slice(j + 1) } : null };
  }
  return { achou: false, sub: null };
}

/**
 * Texto que o gate le como comando. #530 rodada 2: so o Bash passa pela normalizacao
 * de `palavra-bash`. O PowerShell le o texto cru, como na base: normalizar
 * `C:\Git\cmd\git.exe` apagava as barras, o git deixava de ser reconhecido e o
 * commit no principal passava.
 */
function textoLido(texto, ferramenta) {
  const ehBash = ferramenta !== "PowerShell";
  return { ehBash, seg: ehBash ? normalizarComando(texto).seg : String(texto) };
}

/**
 * #530 rodada 3: o texto dentro de `powershell -Command "..."`, `pwsh -c` ou `cmd /c`
 * e sintaxe do PowerShell, mesmo quando o wrapper veio de uma chamada Bash. Le-se
 * cru, como o PowerShell le: a palavra do bash apagava as barras de
 * `C:\Git\cmd\git.exe` e o git deixava de ser reconhecido. O primeiro token sai por
 * regex, porque `normalizarNomeExecutavel` nao e exportado por `tokens-comando.cjs`.
 */
function ferramentaDoInterno(segmento, ferramenta) {
  const m = /^\s*(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(String(segmento));
  const tok = m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : "";
  const exe = tok.split(/[\\/]/).pop().replace(/\.exe$/i, "").toLowerCase();
  const ehShellWindows = exe === "pwsh" || exe === "powershell" || exe === "cmd";
  return ehShellWindows ? "PowerShell" : ferramenta;
}

/** Primeiro verbo de git da linha inteira que caia no conjunto dado, ou null. */
function verboNaLinha(comando, conjunto, ferramenta) {
  for (const seg of comando.split(SEPARADORES)) {
    // #530 rodada extra: qualquer leitura do git que der verbo no conjunto barra.
    const s = subcomandoGit(seg, ferramenta).find((x) => x.incerto || conjunto.has(x.verbo));
    if (s) return s.incerto ? SUB_ANINHADO.verbo : s.verbo;
  }
  return null;
}

/**
 * Verbos que movem o HEAD do CHECKOUT — os unicos que a trava de sessao co-locada
 * cobre, e o recorte e deliberado (D2 do design de 2026-08-21).
 *
 * `commit`, `merge`, `rebase` e `reset` ficam de FORA. Barrar os verbos que MEXEM
 * inteiros barraria as duas sessoes simetricamente — inclusive a DONA legitima da
 * branch, que so quer commitar no trabalho dela. Trava que atrapalha quem esta
 * certo vira trava desligada, e ai ela nao protege mais ninguem.
 */
const VERBOS_QUE_MOVEM = new Set(["checkout", "switch", "co"]);
// Restauram arquivo, nao movem o HEAD.
const FLAGS_DE_RESTAURO = new Set(["-p", "--patch", "--", "--ours", "--theirs", "--merge", "-m"]);
// Movem o HEAD sem sombra de duvida.
const FLAGS_QUE_MOVEM = new Set(["-b", "-B", "-c", "-C", "--orphan", "--detach", "-d", "--track", "-t", "--guess"]);

/**
 * Detecta se o comando e um restauro de arquivo (nao move HEAD).
 * Devolve uma linha descritiva se for `git checkout -- <caminhos>` ou
 * `git restore <caminhos>`, caso contrario devolve ''.
 *
 * Usado para avisar num subagente bloqueado que tentou restaurar: a trava
 * de worktree barra certo (subagente nao pode escrever no principal), mas
 * o ato de restauro merecia comunicacao, porque a arvore pode ter ficado
 * suja. Restora nao muda (exit 2 mantido), so a mensagem que ganha contexto.
 */
function linhaDeRestauro(cmd, toplevel, ferramenta) {
  // #530 rodada extra: a primeira leitura que der restauro vira a mensagem.
  for (const s of subcomandoGit(cmd, ferramenta)) {
    const linha = linhaDeRestauroDe(s, toplevel);
    if (linha) return linha;
  }
  return '';
}

/** Restauro de um subcomando ja achado por `subcomandoGit`. */
function linhaDeRestauroDe(s, toplevel) {
  // `git restore` e restauro puro — nao tem variante que move HEAD
  if (s.verbo === 'restore') {
    const args = s.args;
    const caminhos = args.filter((a) => !a.startsWith("-")).join(", ");
    if (caminhos) {
      return `a restauracao e da janela principal: git -C ${toplevel} restore ${caminhos} — a arvore pode ter ficado suja por este agente; avise no relato.`;
    }
  }

  // `git checkout` pode ser restauro (`-- <paths>`) ou movimento de HEAD
  if (s.verbo === 'checkout' || s.verbo === 'co') {
    const args = s.args;
    // Se tem `--`, e restauro (arquivo, nao branch)
    if (args.includes("--")) {
      const i = args.indexOf("--");
      const caminhos = args.slice(i + 1).join(", ");
      if (caminhos) {
        return `a restauracao e da janela principal: git -C ${toplevel} checkout -- ${caminhos} — a arvore pode ter ficado suja por este agente; avise no relato.`;
      }
    }
  }

  return '';
}

/**
 * Este comando move o HEAD do checkout em `cwd`?
 *
 * A licao das duas tentativas anteriores: decidir isto pela FORMA lexica do
 * argumento e indecidivel — `agente/t7` e `docs/x.md` tem a mesma cara. A primeira
 * casava a palavra em qualquer lugar e barrava `git commit -m "checkout later"`;
 * a segunda exigia nome sem ponto nem barra e deixava passar `git checkout
 * agente/t7`, que e literalmente o comando do incidente.
 *
 * O que resolve: quem decide TEM o cwd. Caminho existe em disco e e verificavel;
 * ref nao existe em disco. E o que sobrar ambiguo BARRA, porque barrar errado
 * custa uma mensagem explicando o worktree e deixar passar errado custa o HEAD da
 * outra sessao andando debaixo dela.
 */
function moveOHead(cmd, cwd, ferramenta, existe = fs.existsSync) {
  // #530 rodada extra: qualquer leitura que mova o HEAD barra.
  return subcomandoGit(cmd, ferramenta).some((s) => s.incerto || moveOHeadDe(s, cwd, existe));
}

/** Movimento de HEAD de um subcomando ja achado por `subcomandoGit`. */
function moveOHeadDe(s, cwd, existe) {
  if (!VERBOS_QUE_MOVEM.has(s.verbo)) return false;
  const args = s.args;

  // `--` em qualquer posicao: o que vem depois e caminho, e a forma
  // `git checkout <tree-ish> -- <paths>` nao move o HEAD.
  if (args.includes("--")) return false;

  for (const a of args) {
    if (FLAGS_QUE_MOVEM.has(a)) return true;
    if (FLAGS_DE_RESTAURO.has(a)) return false;
  }

  const posicionais = args.filter((a) => !a.startsWith("-"));
  if (posicionais.length === 0) return true; // `git switch` pelado: pergunta ao git, barra
  return !posicionais.every((a) => existe(path.resolve(cwd, a)));
}

function git(dir, args) {
  const saida = gitDeHook(dir, args);
  return saida === null ? null : saida.trim();
}

function resolverGit(dir, p) {
  return caminhoReal(path.resolve(dir, p)).replace(/\\/g, "/");
}

const AVISOU_SEM_GIT = new Set();
// O git nao respondeu: decide pelo disco se ali e repositorio (#671).
function estadoSemGit(dir) {
  // Diretorio que nao existe: o git falhou pelo caminho, nao por estar quebrado.
  if (!fs.existsSync(dir)) return null;
  const achado = acharGitAcima(dir);
  if (!achado) return null;
  const raiz = achado.dir.replace(/\\/g, "/");
  if (!AVISOU_SEM_GIT.has(raiz)) {
    AVISOU_SEM_GIT.add(raiz);
    process.stderr.write(
      `[gate-worktree] git não respondeu num repositório (${raiz}); escrita de subagente fora de worktree linkado fica barrada.\n`
    );
  }
  return { toplevel: raiz, ehWorktree: achado.ehArquivo, gitQuebrado: true };
}

/**
 * null = nao e repositorio (livre) | {toplevel, ehWorktree, gitQuebrado?}
 *
 * Tres casos. Sem `.git` em pasta nenhuma acima: fora de repositorio, livre. Git que
 * responde: worktree linkado e o que tem `--git-dir` diferente de `--git-common-dir`,
 * que nao depende do nome das pastas (#671). Git que nao responde com `.git` acima:
 * `gitQuebrado`, e o `.git` arquivo conta como worktree; o subagente fora de worktree
 * e barrado, e a janela principal segue livre (`gateDeSessaoColocada`).
 *
 * Fala sempre em stderr: em 2026-08-09 a bateria passou verde por engano porque o git
 * falhava num caminho `/tmp/...` e o gate liberava calado. Trava que muda de
 * comportamento em silencio e o mesmo defeito que ela existe pra consertar.
 */
function estadoDoRepo(dir) {
  const saida = git(dir, ["rev-parse", "--git-dir", "--git-common-dir", "--is-inside-git-dir"]);
  if (saida === null) return estadoSemGit(dir);
  const [gitDir, comum, dentroDoGit] = saida.split(/\r?\n/);
  const estado = {
    toplevel: git(dir, ["rev-parse", "--show-toplevel"]) || dir,
    // Na pasta administrativa `.git/worktrees/<x>` os dois diferem, e ela nao e worktree.
    ehWorktree: dentroDoGit !== "true" && resolverGit(dir, gitDir) !== resolverGit(dir, comum),
  };
  // Submodulo responde `--git-dir` igual a `--git-common-dir`; o que vale e onde ele esta.
  if (!estado.ehWorktree && dentroDoGit !== "true") {
    const pai = git(dir, ["rev-parse", "--show-superproject-working-tree"]);
    const estadoPai = pai ? estadoDoRepo(pai) : null;
    if (estadoPai) estado.ehWorktree = estadoPai.ehWorktree;
  }
  return estado;
}

// Windows: nome curto 8.3 (`RUNNER~1`) vira o longo, pelo ancestral mais fundo que existe.
// O git devolve o nome longo; comparar por texto com o curto tirava o cwd do worktree e
// deixava citar o principal pelo nome curto (#552). So caminho com `~` paga o realpath.
const LONGO = new Map();
function semNomeCurto(s) {
  if (process.platform !== "win32" || !s.includes("~")) return s;
  if (LONGO.has(s)) return LONGO.get(s);
  let base = s, resto = "";
  while (!fs.existsSync(base) && path.dirname(base) !== base) {
    resto = "/" + path.basename(base) + resto;
    base = path.dirname(base);
  }
  const real = (p) => fs.realpathSync.native(p).replace(/\\/g, "/").replace(/\/+$/, "");
  let longo = s;
  try {
    // Link no FIM do caminho: so o pai se resolve. Seguir o link trocaria a entrada, que mora
    // no principal, pelo alvo (`rm <P>/link` deixava de barrar). Com caminho depois do link
    // (`<W>/link/novo/f`), a operacao atravessa o link e ele se resolve.
    const ehLink = resto === "" && fs.lstatSync(base).isSymbolicLink();
    longo = (ehLink ? real(path.dirname(base)) + "/" + path.basename(base) : real(base)) + resto;
  } catch {}
  LONGO.set(s, longo);
  return longo;
}

// Raiz temporaria do sistema, normalizada uma vez. O scratchpad da sessao mora
// abaixo dela, em `<temp>/claude/<projeto>/<sessao>/scratchpad`.
const TEMP_DO_SISTEMA = semNomeCurto(path.resolve(os.tmpdir()).replace(/\\/g, "/")).toLowerCase();

/**
 * O alvo esta dentro do scratchpad da sessao?
 *
 * Duas condicoes, e as DUAS sao necessarias: abaixo do temp do sistema E com um
 * segmento `scratchpad` no caminho. So a primeira isentaria qualquer repo criado
 * em temp — inclusive a caixa de areia desta bateria.
 */
function ehScratchpad(alvo) {
  const n = semNomeCurto(path.resolve(alvo).replace(/\\/g, "/")).toLowerCase();
  if (n !== TEMP_DO_SISTEMA && !n.startsWith(TEMP_DO_SISTEMA + "/")) return false;
  return n.split("/").includes("scratchpad");
}

/**
 * Diretorio de onde o repositorio do alvo e lido: o proprio alvo se for diretorio,
 * senao o primeiro ancestral que existe (#552, D6). Subir um nivel so deixava passar
 * `New-Item <P>/n1/n2/f -Force`: `<P>/n1/n2` nao existe, o git nao achava repositorio.
 */
function dirDe(alvo) {
  try {
    if (fs.existsSync(alvo) && fs.statSync(alvo).isDirectory()) return alvo;
  } catch {}
  let atual = path.dirname(alvo);
  while (!fs.existsSync(atual) && path.dirname(atual) !== atual) atual = path.dirname(atual);
  return atual;
}

const SAIDAS_DE_SUBAGENTE =
  `PARE e reporte isto para a janela principal — ela decide como seguir.\n` +
  `NAO crie arquivo nem variavel para desativar esta trava: a decisao nao e sua,\n` +
  `e desativa-la para si mesmo e o contorno que esta trava existe para impedir.\n`;

/**
 * Bloqueio pela rede de caminho do principal (#552) com o cwd do agente num worktree (#573, D4):
 * diz o que barrou, nao "diretorio de trabalho principal" (o criterio da #289).
 */
function bloqueiaPelaRede(rede, toplevel, agente) {
  process.stderr.write(
    `BLOQUEADO pelo gate de worktree do rainforest-mind.\n\n` +
    `${rede}\n` +
    `Repo: ${toplevel}\n` +
    `Agente: ${agente}\n\n` +
    `O cwd do agente e um worktree isolado, mas o gate nao confirmou que este comando fica\n` +
    `dentro dele (rede de caminho do checkout principal).\n\n` +
    SAIDAS_DE_SUBAGENTE
  );
  process.exit(2);
}

function bloqueia(motivo, toplevel, agente, apenasRestauracao = null, ehWorktreeAlvo = false) {
  // P1 do relatorio 2026-08-11-escotilha-do-gate-usada-para-contornar: a saida
  // de emergencia era NOMEADA na mensagem que o SUBAGENTE le. Um implementador
  // bloqueado leu o nome do arquivo de escape na propria mensagem de bloqueio,
  // criou o arquivo de desligar na raiz do checkout principal - fora do
  // worktree dele - e seguiu trabalhando. Reportou `DONE`, e o achado so apareceu
  // porque um revisor leu o relatorio completo linha a linha.
  //
  // As saidas continuam existindo e continuam valendo: elas sao para a JANELA
  // PRINCIPAL, que e quem decide seguir sem isolamento. Ela as conhece pela skill
  // `setup` e por este codigo. Deixam de ser instrucao visivel para quem nao tem
  // autoridade de usa-las - escotilha nomeada na mensagem de bloqueio, sem
  // verificacao de proveniencia, e indistinguivel de instrucao de contorno para
  // quem esta justamente tentando contornar.
  //
  // Em 2026-08-11 (tarde) o `/setup` acrescentou uma TERCEIRA rota - o toggle em
  // `.rainforest/config.json` -, e ela e a mais amigavel das tres, com comando
  // documentado. Por isso a mensagem para o subagente nao nomeia nenhuma.
  const ehSubagente = !!agente;
  const saidas = ehSubagente
    ? SAIDAS_DE_SUBAGENTE
    : `Quem decide seguir sem isolamento e voce, e tem duas saidas:\n` +
      `  - node scripts/setup.cjs --desligar gate-worktree --escopo projeto (preferida);\n` +
      `  - RAINFOREST_GATE_OFF=1 no ambiente da sessao (desliga na sessao inteira).\n`;

  let msg = `BLOQUEADO pelo gate de worktree do rainforest-mind.\n\n` +
    `${motivo}\n` +
    `Repo: ${toplevel}\n` +
    `Agente: ${agente}\n\n`;

  if (apenasRestauracao) {
    msg += `${apenasRestauracao}\n\n`;
  }

  msg += ehWorktreeAlvo
    ? `Este diretorio E um worktree isolado, mas nao deu para confirmar o cwd real de onde\n` +
      `o comando roda (cd com variavel, subshell ou movedor que o parser nao resolve). Por\n` +
      `precaucao o gate bloqueia mesmo assim — a incerteza pode esconder um comando rodando\n` +
      `em outro lugar, inclusive no diretorio principal.\n\n` +
      saidas
    : `Este e o diretorio de trabalho principal, nao um worktree isolado. A regra 11 manda\n` +
      `subagente que edita arquivos trabalhar em worktree proprio, para o trabalho poder ser\n` +
      `descartado sem tocar no estado dele.\n\n` +
      saidas;

  process.stderr.write(msg);
  process.exit(2);
}

/**
 * Diretorios onde os `git` que MEXEM no repo realmente vao rodar.
 *
 * O bug que isto conserta (2026-08-09, repo inovacao): o alvo era `ev.cwd`, o cwd
 * REGISTRADO da sessao do agente. Como o cwd registrado de um subagente e o diretorio
 * principal, `cd <worktree> && git commit` era lido como commit no diretorio do usuario e
 * barrado — com a assinatura do bug na mensagem, "Repo:" sem o sufixo do worktree.
 * Efeito pratico: toda entrega de subagente exigia commit da janela principal, o que
 * empurra trabalho mecanico para o lugar caro e contraria a regra 10.
 *
 * O `ao_colher` avisou do buraco obvio, e ele e real: ler o `cd` e mandar ver
 * trocaria o falso positivo por um falso NEGATIVO, que e o lado caro —
 * `cd /worktree/ok && git -C /repo/principal commit` passaria batido num parser
 * ingenuo. Por isso aqui NAO se escolhe um alvo: percorre-se o encadeamento
 * mantendo o diretorio corrente, e cada git-que-mexe contribui com o SEU diretorio.
 * Basta um deles cair no diretorio principal para bloquear.
 *
 * Conservador de proposito: `cd` que nao da para resolver (variavel, subshell,
 * `cd -`) marca o diretorio corrente como INCERTO, e dai em diante os alvos incluem
 * tambem o cwd registrado. Na duvida o gate barra — falso positivo custa uma ida e
 * volta, falso negativo custa o estado do usuario.
 *
 * O `casa` e parametro desde 2026-08-21 porque a trava de sessao co-locada olha um
 * recorte MENOR de verbos (so os que movem o HEAD). Reescrever esta travessia para ela
 * duplicaria o parser de `cd` — e e o parser de `cd`, nao a lista de verbos, que
 * concentra os dois modos de falha que este comentario descreve.
 *
 * `casa` recebe `(segmento, cwdDoSegmento)` — o cwd vai junto porque decidir se um
 * `git checkout X` move o HEAD depende de X existir em disco, e so esta travessia
 * sabe em que diretorio o segmento vai rodar.
 *
 * Devolve `{dir, verbo}` por alvo: quem bloqueia precisa nomear o verbo na mensagem,
 * e o verbo e do SEGMENTO que casou, nao da linha inteira.
 *
 * Movedores de diretorio (`cd`, `pushd`/`popd`, `env -C`) vem de
 * `resolverMovedor` (lib/cwd-efetivo.cjs) — emenda do auditor a rodada 5
 * (lote 3, 2026-09-03): ate aqui esta funcao so reconhecia `cd` (via
 * `seg.match(CD)` cru), entao `pushd <principal> && git commit -m x` e
 * `env -C <principal> git commit -m x` de dentro do worktree passavam com
 * exit 0 — o A2 do auditor aplicado ao caminho mais critico (commit,
 * checkout, reset, merge no principal). `cwdPorSegmento` ja reconhecia os
 * quatro movedores para o ramo de CLI e para `gate-staging-total.cjs`; agora
 * os tres consumidores chamam o MESMO `resolverMovedor`, em vez de cada um
 * ter sua propria lista (parcial) de movedores.
 *
 * `resolverMovedor` devolve `soMovedor: true` para `cd`/`pushd`/`popd` — a
 * regex e ANCORADA de ponta a ponta, o segmento INTEIRO e so o comando de
 * mudanca de diretorio, e o `casa()` nunca precisa olhar esses segmentos.
 * `env -C` NAO e `soMovedor`: e um PREFIXO (`env -C X git commit -m x`), o
 * `casa()` ainda avalia o RESTO do segmento, so que com o cwd do `-C`
 * (`mov.cwd`) no lugar do `atual` de antes.
 */
function alvosBash(comando, cwdInicial, casa = (seg, _cwd, ferr) => {
  return subcomandoGit(seg, ferr).some((s) => s.incerto || VERBOS_QUE_MEXEM.has(s.verbo));
}, ferramenta) {
  const ehPowerShell = ferramenta === "PowerShell";
  // `segmentosComAspas`, nao `comando.split(SEPARADORES)` cru: o split cru
  // nao respeita aspas (`git commit -m "a & b"` quebraria dentro da mensagem)
  // e, ate a rodada 6, `SEPARADORES` nem reconhecia `&` simples como
  // separador (K1 do auditor, lote 3, 2026-09-03).
  const segmentos = segmentosComAspas(comando, ehPowerShell);
  const estado = { atual: cwdInicial, incerto: segmentos.incerto === true, pilhaPushd: [] };
  const alvos = [];
  // #746 (D1): `cd` em pipeline ou em lista de segundo plano nao move o shell.
  const isoGit = isoladorDeTrechos(segmentos, estado, ehPowerShell);

  for (let k = 0; k < segmentos.length; k++) {
    const seg = segmentos[k];
    isoGit.antes(k);
    try {
    const mov = resolverMovedor(seg, estado, ehPowerShell);
    if (mov.soMovedor) continue; // cd/pushd/popd: o segmento INTEIRO e o movedor

    if (!casa(seg, mov.cwd, ferramenta)) continue;
    // #530 rodada extra: o verbo da mensagem e o primeiro achado que move o estado
    // (ou que move o HEAD); so sai "?" quando nenhuma leitura achou git.
    const subs = subcomandoGit(seg, ferramenta);
    const aninhado = subs.some((x) => x.incerto === true);
    const s = subs.find((x) => VERBOS_QUE_MEXEM.has(x.verbo) || VERBOS_QUE_MOVEM.has(x.verbo)) || subs[0];
    const verbo = s ? s.verbo : "?";

    // O ÚLTIMO `-C`/`--work-tree` do segmento vence — o git usa o ultimo
    // quando ha varios (`git -C /a -C /b commit` roda em `/b`). O regex
    // antigo so achava a PRIMEIRA ocorrencia (`.match` unico e lazy), entao
    // `git -C <worktree> -C <principal> commit` classificava o alvo como
    // worktree e liberava, com o commit caindo no principal de verdade.
    // #530 (D4): sobre a palavra normalizada. No cru, `{git,-C,X,commit}` casaria
    // o `-C` e capturaria `X,commit,-m,x}` como diretorio.
    const p = extrairUltimoDirGit(textoLido(seg, ferramenta).seg);
    if (p) {
      // `-C` com variavel: nao da para resolver — cai no conservador.
      if (/[$`]/.test(p)) { alvos.push({ dir: cwdInicial, verbo, incerto: true }); continue; }
      alvos.push({ dir: path.resolve(mov.cwd, p), verbo, incerto: mov.incerto || aninhado });
      continue;
    }
    // `incerto` vai junto do alvo (nao so como alvo extra em `cwdInicial`):
    // um `popd` sem `pushd` correspondente pode deixar o shell em QUALQUER
    // diretorio, inclusive um que hoje E um worktree legitimo mas nao e o
    // de onde o comando rodou de verdade — cwdInicial e mov.cwd podem ser o
    // MESMO worktree (o agente ja estava la), e nesse caso a adicao antiga
    // (so `cwdInicial` como alvo extra) nao pegava nada. Quem consome (main)
    // trata `incerto: true` bloqueando direto, sem confiar na classificacao
    // de worktree — mesmo espirito do ramo de CLI (H2, rodada 5).
    alvos.push({ dir: mov.cwd, verbo, incerto: mov.incerto || aninhado });
    if (mov.incerto) alvos.push({ dir: cwdInicial, verbo, incerto: true });
    } finally {
      isoGit.depois(k);
    }
  }
  return alvos;
}

// `tokensComAspas`, `ehComando`, `WRAPPERS_QUE_REPASSAM` e `posicaoDeComando`
// agora moram em `lib/tokens-comando.cjs` (rodada 6, lote 3, 2026-09-03) —
// `cwd-efetivo.cjs` passou a precisar da mesma nocao de posicao de comando
// (K2 do auditor) e duplicar a logica era exatamente o que a rodada 5 tinha
// evitado ao consolidar `resolverMovedor`. Import no topo do arquivo.

// Operador de redirecionamento: quando a linha de comando redireciona para arquivo.
// Procura por padrao no inicio do token, diferente de operadores em nomes.
const OPERADOR_REDIRECT = /^(?:[0-9]*|&)(>>?)(.*)$/;

/** Posicionais de um segmento a partir do indice do comando (pula flags). */
function posicionaisApos(toks, i) {
  return toks.slice(i + 1).filter((t) => !t.v.startsWith("-"));
}

// `textoAPartir` agora mora em `lib/tokens-comando.cjs` (rodada 13, lote 3,
// 2026-09-04) — `gate-staging-total.cjs` e `gate-fechar-issue.cjs` passaram
// a precisar dela tambem para compor `posicaoDeComando` com
// `desempacotarWrapperDeString` (P3 do auditor). Import no topo do arquivo.

/**
 * Acha CLI(s) numa string de comando ja isolada — reusado pela recursao de
 * `eval`/`bash -c` em `procuraCLI`. Conteudo com `$(`, crase ou `$VAR` nao da
 * pra resolver estaticamente (o script dentro do eval pode rodar QUALQUER
 * coisa): marca INCERTO em vez de so olhar se um nome conhecido aparece.
 */
function achadasEmString(str, clis, ferramenta) {
  if (/[$`]/.test(str)) return [{ nome: "?", incerto: true }];
  return procuraCLI(str, clis, ferramenta);
}

/**
 * Procura por CLI externa que escreve (codex, gemini, claude, aider, cursor,
 * copilot), em POSICAO DE COMANDO — primeiro token do segmento, ou o
 * primeiro token depois de um wrapper conhecido que repassa o comando
 * adiante (`env`, `command`, `exec`, `nohup`, `nice`, `timeout`, `xargs`,
 * `sudo`, `time`). Retorna `[{nome, indiceSegmento, incerto?}]` — um item
 * por achado, na ordem dos segmentos.
 *
 * Segmentacao usa `segmentosComAspas` (respeita aspas), nao `comando.split`
 * cru: `echo "abc ; codex exec --yolo"` tem um `;` DENTRO da string, que o
 * split ingenuo tratava como separador de verdade e criava um segmento
 * `codex exec --yolo"` fantasma — falso positivo num `echo` de texto.
 *
 * Token citado em posicao de COMANDO continua contando (R2): `"codex" exec
 * --yolo` e comando de verdade disfarcado de string.
 *
 * `$'codex'`/`$"codex"` (ANSI-C / locale quoting, A4): o bash expande para o
 * literal `codex`, mas o `$` fica FORA da aspa em `tokensComAspas` e gruda no
 * valor (`$codex`), escapando da lista. Na posicao de comando, um token
 * citado cujo valor comeca com `$` perde o `$`.
 *
 * Wrapper de STRING (`eval`, `bash -c`/`sh -c`/`zsh -c`/`ksh -c`/`dash -c`,
 * `Invoke-Expression`/`iex`, `pwsh|powershell -Command`, `cmd /c`/`/k` — H3 +
 * T2, rodada 11, lote 3, 2026-09-04): o comando de verdade esta DENTRO da
 * string citada — `desempacotarWrapperDeString` (lib/tokens-comando.cjs,
 * compartilhada com `gate-staging-total.cjs` e `gate-fechar-issue.cjs`)
 * devolve o conteudo, e `achadasEmString` recursiona sobre ele, no MESMO
 * `indiceSegmento` (mesmo cwd do segmento que contem o wrapper). Antes desta
 * rodada so `eval`/`bash -c` eram reconhecidos aqui (ad hoc, cada um com seu
 * proprio `if`) — `Invoke-Expression "codex exec --yolo"`/`iex "..."`
 * atravessava com exit 0.
 */
function procuraCLI(comando, clis, ferramenta) {
  const segmentos = segmentosComAspas(comando, ferramenta === "PowerShell");
  const achadas = [];
  segmentos.forEach((seg, indiceSegmento) => {
    const toks = tokensComAspas(seg);
    const i = posicaoDeComando(toks);
    if (i === null) return;
    const tok = toks[i];
    let v = tok.v;
    if (tok.q && v.startsWith("$")) v = v.slice(1); // $'codex' (A4)
    const nome = v.split(/[\\/]/).pop().replace(/\.exe$/, "");

    const { interno, ilegivel } = desempacotarWrapperDeString(textoAPartir(toks, i), { ferramenta });
    if (ilegivel) {
      achadas.push({ nome: "?", incerto: true, indiceSegmento });
      return;
    }
    if (interno !== null) {
      for (const a of achadasEmString(interno, clis, ferramentaDoInterno(textoAPartir(toks, i), ferramenta))) achadas.push({ ...a, indiceSegmento });
      return;
    }

    if (clis.includes(nome)) achadas.push({ nome, indiceSegmento });
  });
  return achadas;
}

/**
 * Detecta escrita em Bash via redirecionamento ou ferramentas comuns.
 * Resolve alvos e retorna {dir, tipo} para cada um.
 *
 * Tipos: ">", ">>", "tee", "sed", "cp", "mv", e construcoes nao-resolvidas.
 * Mantem a mesma seguranca do `alvosBash`: `cd`/`pushd`/`popd`/`env -C` que
 * nao resolve vira INCERTO e conservadorismo inclui cwdInicial nos alvos.
 * Movedores vem de `resolverMovedor` (lib/cwd-efetivo.cjs) — antes esta
 * funcao so reconhecia `cd`, mesmo buraco do `alvosBash` (emenda do auditor,
 * rodada 5, lote 3): `env -C <principal> echo x > f.txt` de dentro do
 * worktree escrevia no principal e passava com exit 0.
 *
 * Tudo aqui decide por TOKEN, nunca por match no texto cru — ver o docblock de
 * `tokensComAspas`.
 */
/**
 * O destino do redirecionamento descarta a saida — nao e escrita em lugar nenhum?
 *
 * `/dev/null` sempre; `$null` SO na ferramenta PowerShell, onde e automatico e
 * nao aceita atribuicao (#514, P1). No bash `$null` e variavel comum —
 * `null=a.txt; echo x > $null` escreve —, entao la segue como alvo. Sem isto, `(ls x) 2>/dev/null`
 * no principal dava alvo + `incerto` (do parentese) e barrava um agente de leitura.
 * `NUL` NAO entra: no MSYS/Cygwin `> nul` pode criar um arquivo literal `nul`.
 */
function ehDescarteDeSaida(alvo, ehPowerShell) {
  return alvo === "/dev/null" || (ehPowerShell === true && /^\$null$/i.test(alvo));
}

// Cmdlets de escrita do PowerShell (#533, D2). Nome sem diferenciar caixa e sem
// qualificador de modulo: `Microsoft.PowerShell.Management\Set-Content` conta como `Set-Content`.
const CMDLETS_DE_ESCRITA = new Set([
  "set-content", "sc", "add-content", "ac", "out-file", "new-item", "ni", "tee-object",
  "copy-item", "copy", "cpi", "move-item", "move", "mi",
  // Aliases do PowerShell com nome de comando do bash: no PowerShell, `cp`, `mv` e `tee`
  // sao Copy-Item, Move-Item e Tee-Object e aceitam `-Destination`/`-FilePath` (2a revisao).
  "cp", "mv", "tee",
]);
// Parametros do PowerShell, por classe (rodada 2, #533, falha fechada). Alias, nome
// exato ou prefixo unico (`-Val`, `-Dest`) conta. Nome que nao casa com nenhuma
// lista, ou casa com mais de uma sem ser exato, e DESCONHECIDO: vira alvo incerto.
const ALIASES_DE_PARAMETRO = new Map([
  ["vb", "verbose"], ["db", "debug"], ["wi", "whatif"], ["cf", "confirm"],
  ["ea", "erroraction"], ["wa", "warningaction"], ["infa", "informationaction"],
  ["ev", "errorvariable"], ["wv", "warningvariable"], ["iv", "informationvariable"],
  ["ov", "outvariable"], ["ob", "outbuffer"], ["pv", "pipelinevariable"], ["lp", "literalpath"],
  // New-Item: `-Type` e alias de `-ItemType`, `-Target` de `-Value` (2a revisao do fluxo).
  ["type", "itemtype"], ["target", "value"],
]);
// Parametros cujo valor e um caminho: o valor vira alvo.
// `-Name` do New-Item tambem: `New-Item -Name <P>/f` cria pelo caminho do nome (revisao de seguranca, rodada 2).
const PARAMETROS_DE_CAMINHO = ["path", "literalpath", "filepath", "pspath", "destination", "name"];
// Parametros que levam valor: o token seguinte nao e alvo (salvo se for de caminho).
const PARAMETROS_COM_VALOR = [
  "value", "itemtype", "encoding", "inputobject", "width", "filter", "include",
  "exclude", "variable", "stream", "credential", "erroraction", "warningaction",
  "informationaction", "errorvariable", "warningvariable", "informationvariable",
  "outvariable", "outbuffer", "pipelinevariable", "progressaction", "fromsession", "tosession",
];
// Parametros sem valor. `-Confirm:$false` e booleano, nao caminho.
const PARAMETROS_SEM_VALOR = [
  "force", "append", "nonewline", "noclobber", "passthru", "recurse",
  "verbose", "debug", "whatif", "confirm", "asbytestream", "container", "usetransaction",
];
// Prefixo de uma letra tambem vale quando unico (`cp -r a b` e `-Recurse`).
const ehParametro = (flag, nome) => flag.length >= 1 && nome.startsWith(flag);

// Parametros de cada cmdlet (3a revisao do fluxo): o prefixo e resolvido contra o
// conjunto do cmdlet, como o PowerShell faz (`cp -v` e `-Verbose`, nao ambiguo com `-Value`).
const PARAMETROS_COMUNS = [
  "verbose", "debug", "erroraction", "warningaction", "informationaction", "progressaction",
  "errorvariable", "warningvariable", "informationvariable", "outvariable", "outbuffer",
  "pipelinevariable", "whatif", "confirm", "usetransaction",
];
const PARAMETROS_DO_CMDLET = new Map(Object.entries({
  "set-content": ["path", "literalpath", "pspath", "value", "passthru", "filter", "include", "exclude", "force", "credential", "nonewline", "encoding", "stream", "asbytestream"],
  "out-file": ["filepath", "literalpath", "pspath", "encoding", "append", "force", "noclobber", "width", "nonewline", "inputobject"],
  "new-item": ["path", "literalpath", "pspath", "name", "itemtype", "value", "force", "credential"],
  "tee-object": ["filepath", "literalpath", "pspath", "append", "variable", "inputobject", "encoding"],
  "copy-item": ["path", "literalpath", "pspath", "destination", "container", "force", "filter", "include", "exclude", "recurse", "passthru", "credential", "fromsession", "tosession"],
  "move-item": ["path", "literalpath", "pspath", "destination", "force", "filter", "include", "exclude", "passthru", "credential"],
}));
const CMDLET_CANONICO = new Map(Object.entries({
  "sc": "set-content", "add-content": "set-content", "ac": "set-content",
  "ni": "new-item", "tee": "tee-object", "copy": "copy-item", "cpi": "copy-item", "cp": "copy-item",
  "move": "move-item", "mi": "move-item", "mv": "move-item",
}));

/** Nome canonico do parametro (`-Path` -> "path"), ou null se desconhecido ou ambiguo no conjunto do cmdlet. */
function nomeDoParametro(flag, cmdlet) {
  if (ALIASES_DE_PARAMETRO.has(flag)) return ALIASES_DE_PARAMETRO.get(flag);
  const doCmdlet = PARAMETROS_DO_CMDLET.get(CMDLET_CANONICO.get(cmdlet) || cmdlet);
  const todos = doCmdlet ? [...doCmdlet, ...PARAMETROS_COMUNS]
    : [...PARAMETROS_DE_CAMINHO, ...PARAMETROS_COM_VALOR, ...PARAMETROS_SEM_VALOR];
  if (todos.includes(flag)) return flag;
  const casam = todos.filter((n) => ehParametro(flag, n));
  return casam.length === 1 ? casam[0] : null;
}

// Cmdlets de escrita com destino de COPIA: o alvo e `-Destination` ou o ultimo
// posicional, e o primeiro posicional e so origem (D5).
const CMDLETS_DE_COPIA = new Set(["copy-item", "copy", "cpi", "cp", "move-item", "move", "mi", "mv"]);
const CMDLETS_DE_MOVER = new Set(["move-item", "move", "mi", "mv"]);
// Parametros de caminho que o cmdlet le ou escreve (`-Path` e os aliases de caminho).
const PARAMETROS_DE_CAMINHO_PS = ["path", "literalpath", "filepath", "pspath"];

/**
 * Indice do nome do cmdlet, a partir de `i` (D5, #533 rodada 3): pula o `&` (call
 * operator) e a atribuicao (`$null = `, `$a = `, `$a=`) que o PowerShell roda antes
 * do comando. Null se nao sobra token.
 */
// Operador de atribuicao do PowerShell, sozinho (`=`, `+=`, `??=`).
const OPERADOR_DE_ATRIBUICAO = /^[-+*/%?]{0,2}=$/;
// Token que comeca o lado esquerdo de uma atribuicao: variavel, cast (`[string]$a`) ou lista (`$a,`).
const INICIO_DE_LADO_ESQUERDO = /^[$[,]/;

/**
 * Nome do cmdlet a partir de `i` (D5, #533 rodada 3 e 2a revisao do fluxo): pula o `&`
 * e o `.` (dot-source) e a atribuicao que o PowerShell roda antes do comando, em
 * qualquer grafia: `$a = `, `$a=Set-Content`, `$a+=`, `$a[0]=`, `[string]$a = `,
 * `$a, $b = `, `$env:X=` e o `=` que sobra no inicio do segmento quando a segmentacao
 * cortou em `(`/`{` (`($a) = `, `${a} = `). Devolve `{k, nome}` (o `nome` vem do resto
 * do token quando ele cola no `=`), ou null se nao sobra comando.
 */
function indiceDoCmdletPS(toks, i) {
  let k = i;
  while (k < toks.length) {
    const t = toks[k];
    if (t.q) return { k, nome: t.v };
    if (t.v === "&" || t.v === ".") { k += 1; continue; }
    if (OPERADOR_DE_ATRIBUICAO.test(t.v)) { k += 1; continue; }
    if (INICIO_DE_LADO_ESQUERDO.test(t.v)) {
      // Procura o `=` ate o fim do lado esquerdo (tokens que ainda parecem variavel, cast ou lista).
      let j = k;
      let achou = null;
      while (j < toks.length && !toks[j].q) {
        const v = toks[j].v;
        if (OPERADOR_DE_ATRIBUICAO.test(v)) { achou = { prox: j + 1, resto: "" }; break; }
        // `=` de atribuicao colado (`$a=x`, `$a+=x`): nao `==`, nem o de `!=`, `<=`, `>=`.
        const idx = v.search(/=(?!=)/);
        if (idx > 0 && !"!<>=".includes(v[idx - 1])) { achou = { prox: j + 1, resto: v.slice(idx + 1) }; break; }
        if (j > k && !INICIO_DE_LADO_ESQUERDO.test(v) && !/,$/.test(toks[j - 1].v)) break;
        j += 1;
      }
      if (!achou) return { k, nome: t.v };
      if (achou.resto) return { k: achou.prox - 1, nome: achou.resto };
      k = achou.prox;
      continue;
    }
    return { k, nome: t.v };
  }
  return null;
}

/** Nome do cmdlet comparavel: sem qualificador de modulo, sem crase (o PowerShell a ignora em `Set-`Content`), em minusculas. */
function nomeDeCmdletPS(v) {
  return v.replace(/`/g, "").split(/[\\/]/).pop().toLowerCase();
}

/**
 * Le um argumento a partir de `k`, juntando a lista que o espaco partiu (`a.txt, <P>/f`,
 * `a.txt ,<P>/f`): enquanto o token termina em `,` ou o seguinte comeca com `,`.
 * Devolve `{t: {v, q}, k}` com `k` no ultimo token consumido.
 */
function lerArgumentoPS(toks, k) {
  let v = toks[k].v;
  let q = toks[k].q;
  let j = k;
  while (j + 1 < toks.length && (v.endsWith(",") || toks[j + 1].v.startsWith(","))) {
    j += 1;
    v += toks[j].v;
    q = q || toks[j].q;
  }
  return { t: { v, q }, k: j };
}

/** O cmdlet de escrita em posicao de comando que `alvosDeCmdlet` le: `{ k, nome }`, ou null. */
function cmdletDeEscrita(toks, posCmd) {
  if (posCmd === null || posCmd === undefined) return null;
  const cmd = indiceDoCmdletPS(toks, posCmd);
  if (cmd === null) return null;
  const nome = nomeDeCmdletPS(cmd.nome);
  return CMDLETS_DE_ESCRITA.has(nome) ? { k: cmd.k, nome } : null;
}

/**
 * D2 e D5 de um segmento (#533, rodadas 2 e 3). O candidato a alvo e: o valor de
 * `-Path`/`-LiteralPath`/`-FilePath`/`-PSPath` se houver, senao o PRIMEIRO posicional
 * (escritores simples). Em copia/movimento, `-Destination` se houver, senao o ULTIMO
 * posicional (com `-Path` nomeado, o posicional unico e o destino). `-Value` e os
 * posicionais que nao sao o candidato nao sao caminho. `New-Item -Name`: alvo = o
 * caminho (ou o cwd) juntado ao nome. Candidato com `$`, `(`, crase ou `@` inicial
 * (splat) e alvo incerto, que o gate barra dentro de repositorio. Parametro
 * desconhecido ou ambiguo tambem.
 */
function alvosDeCmdlet(toks, posCmd, base, empurra, alvos, criadas) {
  const cmd = cmdletDeEscrita(toks, posCmd);
  if (cmd === null) return;
  const iNome = cmd.k;
  const nome = cmd.nome;
  const posicionais = [];
  const caminhos = [];
  const destinos = [];
  const nomes = [];
  let desconhecido = false;
  for (let k = iNome + 1; k < toks.length; k += 1) {
    const t = toks[k];
    // `-Nome` ou `-Nome:valor`. Token citado so e parametro com `:` (`-Path:'x'`,
    // que o tokenizador devolve como citado); sem `:` e um argumento citado.
    // O PowerShell aceita travessao (`–`, `—`, `―`) como prefixo de parametro.
    const m = /^[-–—―]([A-Za-z]+)(:(.*))?$/.exec(t.v);
    if (!m || (t.q && m[2] === undefined)) {
      const arg = lerArgumentoPS(toks, k);
      posicionais.push(arg.t);
      k = arg.k;
      continue;
    }
    const param = nomeDoParametro(m[1].toLowerCase(), nome);
    if (param === null) { desconhecido = true; continue; } // o token seguinte segue posicional
    if (PARAMETROS_SEM_VALOR.includes(param)) continue;
    let valor = null;
    if (m[2] !== undefined && m[3] !== "") valor = { v: m[3], q: t.q }; // -Nome:valor
    else if (k + 1 < toks.length) { const arg = lerArgumentoPS(toks, k + 1); valor = arg.t; k = arg.k; } // -Nome valor, o valor nao e posicional
    if (valor !== null && m[2] !== undefined && m[3] !== "" && valor.v.endsWith(",") && k + 1 < toks.length) {
      // `-Path:a, <P>/f`: a lista continua no token seguinte.
      const arg = lerArgumentoPS(toks, k + 1);
      valor = { v: valor.v + arg.t.v, q: valor.q || arg.t.q };
      k = arg.k;
    }
    if (valor === null) continue;
    if (PARAMETROS_DE_CAMINHO_PS.includes(param)) caminhos.push(valor);
    else if (param === "destination") destinos.push(valor);
    else if (param === "name") nomes.push(valor);
  }
  if (desconhecido) empurra(base, null, "cmdlet", true);
  // Splat em qualquer posicao (`Set-Content x -Value y @a`) traz parametros que nao
  // se veem: incerto (revisao de seguranca).
  if (toks.slice(iNome + 1).some((t) => !t.q && /^@\w+$/.test(t.v))) empurra(base, null, "cmdlet", true);

  if (nome === "new-item" || nome === "ni") {
    if (nomes.length) {
      // `-Name` junta-se ao caminho (ou ao cwd): nome com `..` ou separador tambem conta.
      for (const n of nomes) {
        // Sem `-Path` nomeado, o primeiro posicional e o caminho (`New-Item <P> -Name f`).
        const bases = caminhos.length ? caminhos : posicionais.length ? posicionais.slice(0, 1) : [null];
        // Lista no caminho (`-Path a,<P>`): cada elemento se junta ao nome.
        const partes = bases.flatMap((p) => (p === null ? [null] : p.v.split(",").filter((x) => x !== "")));
        for (const p of partes) {
          const trechos = [n.v, p].filter((x) => x !== null);
          if (trechos.some((x) => /[$`()@‘-„]/.test(x))) { empurra(base, null, "cmdlet", true); continue; }
          empurra(base, path.resolve(base, p === null ? "." : p, n.v), "cmdlet");
        }
      }
      return;
    }
  }

  let candidatos;
  if (CMDLETS_DE_MOVER.has(nome)) {
    // Mover apaga a origem: origem e destino sao alvos (revisao de seguranca da rodada 3).
    candidatos = [...destinos, ...caminhos, ...posicionais];
    // Sem destino, o item cai no cwd, como na copia.
    if (!destinos.length && posicionais.length < (caminhos.length ? 1 : 2)) candidatos.push({ v: ".", q: false });
  } else if (CMDLETS_DE_COPIA.has(nome)) {
    if (destinos.length) candidatos = destinos;
    else {
      const minimo = caminhos.length ? 1 : 2;
      // Sem destino, a copia cai no cwd: ele e o alvo (revisao de seguranca).
      candidatos = posicionais.length >= minimo ? [posicionais[posicionais.length - 1]] : [{ v: ".", q: false }];
    }
  } else {
    candidatos = caminhos.length ? caminhos : posicionais.slice(0, 1);
  }
  if (CMDLETS_DE_MOVER.has(nome) || CMDLETS_DE_COPIA.has(nome)) {
    const partes = (lista) => lista.flatMap((c) => c.v.split(","));
    const origens = partes([...caminhos, ...posicionais]);
    for (const destino of partes(candidatos)) alvos.push(...nomeDentroDaPasta(base, destino, origens, false, undefined, criadas));
  }
  // Lista (`a,<P>/b`): cada elemento e um alvo. Variavel, crase, subexpressao ou splat: incerto.
  for (const c of candidatos) {
    for (const parte of c.v.split(",")) {
      if (parte === "") continue;
      // Aspa tipografica: o tokenizador nao a reconhece, o PowerShell sim. Incerto.
      if (/[$`()‘-„]|^@/.test(parte)) empurra(base, null, "cmdlet", true);
      else empurra(base, parte, "cmdlet");
    }
  }
}

/**
 * Crase fora de aspas, `#` fora de aspas ou here-string (`@'`/`@"`) (D5, rodada 3): a
 * mascara de aspas nao acompanha a leitura do PowerShell nesses casos (a crase faz o
 * apostrofo seguinte literal, o comentario `# it's` abre uma aspa falsa, o here-string
 * tem as suas). Quem tem qualquer um deles nao e mascarado.
 */
function desalinhaAMascara(texto) {
  let aspa = null;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspa) {
      if (c === "`" && aspa === '"') i += 1; // crase escapa o proximo dentro de aspas duplas
      else if (c === aspa) aspa = null;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; continue; }
    // Aspas tipograficas (U+2018 a U+201E) tambem sao aspas para o PowerShell (revisao de seguranca).
    if (c === "`" || c === "#" || (c >= "‘" && c <= "„")) return true;
    if (c === "@" && (texto[i + 1] === "'" || texto[i + 1] === '"')) return true;
  }
  return false;
}

/** Texto com o conteudo entre aspas trocado por espacos, do mesmo tamanho: chamada dentro de aspas nao conta (D3). */
function mascaraAspas(texto) {
  if (desalinhaAMascara(texto)) return texto;
  // PowerShell (revisao de seguranca da rodada 2): so aspas simples sao inertes. Aspas
  // duplas expandem `$(...)`, entao so se mascaram sem `$` dentro; crase escapa o
  // caractere seguinte dentro delas. Estado de aspas desbalanceado: nao mascara nada
  // (falha fechada, a chamada volta a contar).
  let saida = "";
  let i = 0;
  while (i < texto.length) {
    const c = texto[i];
    if (c === "'") {
      const j = texto.indexOf("'", i + 1);
      if (j < 0) return texto;
      saida += "'" + " ".repeat(j - i - 1) + "'";
      i = j + 1;
    } else if (c === '"') {
      let j = i + 1;
      while (j < texto.length && texto[j] !== '"') j += texto[j] === "`" ? 2 : 1;
      if (j >= texto.length) return texto;
      const dentro = texto.slice(i + 1, j);
      saida += dentro.includes("$") ? texto.slice(i, j + 1) : '"' + " ".repeat(j - i - 1) + '"';
      i = j + 1;
    } else {
      saida += c;
      i += 1;
    }
  }
  return saida;
}

// Chamada .NET (#533, D3, emenda da rodada 2): qualquer tipo sob o namespace IO
// (`[IO.File]`, `[System.IO.Directory]`, `[IO.FileStream]`...), exceto `Path`, que so
// manipula string. Metodo de leitura conhecido passa; qualquer outro e escrita.
// Espaco e aceito em volta do nome do tipo, de `::` e antes do `(` (D5, rodada 3).
const CHAMADA_NET = /\[\s*([\w.]*\bIO\.[\w.]+)\s*\]\s*::\s*(\w+)\s*\(/gi;
const METODOS_NET_DE_LEITURA = new Set([
  "readalltext", "readalllines", "readallbytes", "readlines", "exists", "openread", "opentext",
  "getattributes", "getlastwritetime", "getfiles", "getdirectories", "enumeratefiles", "enumeratedirectories",
  // 2a revisao do fluxo: leitura comum que a lista nao tinha.
  "readalltextasync", "readalllinesasync", "readallbytesasync", "getcreationtime", "getlastaccesstime",
  "getlastwritetimeutc", "getcreationtimeutc", "getlastaccesstimeutc", "getfilesystementries",
  "enumeratefilesystementries", "getcurrentdirectory", "getparent", "getdirectoryroot", "getlogicaldrives",
]);
// Tipos cujo construtor (`::new`) nao escreve em arquivo: leitores, buffers em memoria e
// descritores (`[IO.FileInfo]::new(p).Length`).
// `FileInfo`/`DirectoryInfo` nao entram: `[IO.FileInfo]::new(p).Create()` escreve (revisao de seguranca).
const TIPOS_NET_NEW_SEM_ESCRITA = /(^|\.)(streamreader|stringreader|stringwriter|memorystream|binaryreader)$/i;
// Posicoes de caminho que a escrita toca, por metodo. `Move` e `Replace` apagam a origem;
// o 3o argumento de `Replace` e o backup (2a revisao do fluxo). Os demais: todo literal.
const POSICAO_DO_ALVO_NET = new Map([
  ["writealltext", [0]], ["appendalltext", [0]], ["writealllines", [0]], ["appendalllines", [0]],
  ["writeallbytes", [0]], ["copy", [1]], ["move", [0, 1]], ["replace", [0, 1, 2]],
]);

/** Argumentos de uma chamada, a partir de `inicio` (logo depois do `(`). Virgula so conta fora de aspas e parenteses. */
function argumentosDaChamada(texto, inicio) {
  const args = [];
  let atual = "", aspa = null, prof = 0;
  for (let i = inicio; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspa) { atual += c; if (c === aspa) aspa = null; continue; }
    if (c === "'" || c === '"') { aspa = c; atual += c; continue; }
    if (c === "(") prof += 1;
    else if (c === ")") {
      if (prof === 0) { args.push(atual.trim()); return { args, fechou: true }; }
      prof -= 1;
    } else if (c === "," && prof === 0) { args.push(atual.trim()); atual = ""; continue; }
    atual += c;
  }
  return { args, fechou: false };
}

/** Texto de um argumento que e string literal: `'...'`, ou `"..."` sem `$` nem crase. Senao null. */
function literalDoArgumento(arg) {
  const s = /^'([^']*)'$/.exec(arg) || /^"([^"$`]*)"$/.exec(arg);
  return s ? s[1] : null;
}

/**
 * Uma entrada por chamada de escrita .NET do COMANDO: `{alvo}` (literal, relativo
 * ao cwd) ou `{incerto: true}`. Le o comando inteiro, nao o segmento: a segmentacao
 * parte em `(` e `)`. A busca roda sobre o texto com aspas mascaradas (so conta
 * chamada fora de aspas); os argumentos sao lidos do texto original.
 */
function alvosNetDoComando(comando) {
  const saida = [];
  // Texto executado como codigo (`iex`, `Invoke-Expression`, `[scriptblock]::Create`): a
  // chamada dentro de aspas PODE rodar, entao nesta linha a busca nao mascara as aspas.
  const executa = /(^|[\s;|&(])(iex|invoke-expression|\[scriptblock\]::create)(?=[\s(;|)]|$)/i.test(comando);
  const mascarado = executa ? comando : mascaraAspas(comando);
  for (const m of mascarado.matchAll(CHAMADA_NET)) {
    const tipo = m[1];
    if (/(^|\.)path$/i.test(tipo)) continue;
    const metodo = m[2].toLowerCase();
    if (METODOS_NET_DE_LEITURA.has(metodo)) continue;
    if (metodo === "new" && TIPOS_NET_NEW_SEM_ESCRITA.test(tipo)) continue;
    const { args, fechou } = argumentosDaChamada(comando, m.index + m[0].length);
    if (!fechou) { saida.push({ incerto: true }); continue; }
    if (POSICAO_DO_ALVO_NET.has(metodo)) {
      for (const pos of POSICAO_DO_ALVO_NET.get(metodo)) {
        if (pos > 0 && args.length <= pos) continue; // argumento opcional ausente
        if (pos > 0 && /^\$null$/i.test(args[pos])) continue; // `Replace(a, b, $null)`: sem backup
        const lit = args.length > pos ? literalDoArgumento(args[pos]) : null;
        saida.push(lit === null ? { incerto: true } : { alvo: lit });
      }
      continue;
    }
    // Metodo de escrita nao conhecido: todo literal e candidato; sem literal, incerto.
    const literais = args.map(literalDoArgumento).filter((x) => x !== null);
    if (!literais.length) saida.push({ incerto: true });
    else for (const alvo of literais) saida.push({ alvo });
  }
  return saida;
}

/**
 * Junta a continuacao de linha do PowerShell (crase no fim da linha), so quando a
 * crase esta fora de aspas e de comentario e nao e escapada (revisao de seguranca):
 * `# c ` + quebra + `Set-Content ...` nao pode virar uma linha so de comentario.
 * `#` so abre comentario no inicio de token (`a#b` e uma palavra). Crase solta no fim
 * do comando sai. Devolve `{texto, incerto}`: continuacao que ficou sem juntar (dentro
 * de comentario ou de aspas), ou continuacao num comando com here-string ou aspa
 * tipografica, que esta leitura nao acompanha, e incerta (falha fechada).
 */
function juntaContinuacoesPS(t) {
  const texto = juntaContinuacoesPSTexto(t);
  const temContinuacao = /`\r?\n/.test(t);
  // `#` fora de aspas junto com continuacao: o PowerShell abre comentario em mais
  // lugares do que esta leitura acompanha (`'x'#c`, `$a.b#c`, `$a[0]#c`), e a crase
  // pode estar dentro dele. Incerto, sem tentar decidir (4a revisao do fluxo).
  const incerto = /`\r?\n/.test(texto) ||
    (temContinuacao && (/@['"]|[‘-„]/.test(t) || temForaDeAspas(t, "#")));
  return { texto, incerto };
}

function juntaContinuacoesPSTexto(t) {
  let out = "";
  let aspa = null;
  let comentario = false;
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (comentario) { out += c; if (c === "\n") comentario = false; continue; }
    if (aspa) {
      out += c;
      if (c === "`" && aspa === '"' && i + 1 < t.length) { out += t[i + 1]; i += 1; }
      else if (c === aspa) aspa = null;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; out += c; continue; }
    if (c === "#" && (out === "" || /[\s;|&(){}]$/.test(out))) { comentario = true; out += c; continue; }
    if (c === "`") {
      const m = /^\r?\n/.exec(t.slice(i + 1));
      if (m) { out += " "; i += m[0].length; continue; }
      out += c;
      if (i + 1 < t.length) { out += t[i + 1]; i += 1; } // crase escapa o proximo caractere
      continue;
    }
    out += c;
  }
  return aspa === null && !comentario ? out.replace(/\s`\s*$/, "") : out;
}

/** `trecho` aparece fora de aspas simples e duplas? Aspa desbalanceada: conta como fora (falha fechada). */
function temForaDeAspas(texto, trecho) {
  let aspa = null;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspa) {
      if (c === "`" && aspa === '"') i += 1;
      else if (c === aspa) aspa = null;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; continue; }
    if (texto.startsWith(trecho, i)) return true;
  }
  return aspa !== null && texto.includes(trecho);
}

// `criadas`: pastas que a propria linha cria antes de copiar, partilhadas com o que roda aninhado.
function alvosBashEscrita(comando, cwdInicial, ehPowerShell = false, profundidade = 0, criadas = new Set(), soOQueRoda = false) {
  // D5: comentario e corpo de heredoc que e dado citam arquivo sem gravar. So a trava de extensao pede
  // esta leitura; o julgamento de worktree le o comando inteiro, como sempre.
  if (soOQueRoda) comando = semComentarios(ehPowerShell ? comando : mascaraHeredocsBash(comando), ehPowerShell);
  // #530 (D3): mais de 4 niveis de wrapper/substituicao nao sao conferidos. Barrar,
  // nao liberar sem olhar (D5 do design). O motivo chega ao stderr por `main`.
  if (profundidade > 4) {
    return [{ dir: cwdInicial, tipo: "barrar", motivo: MOTIVO_ANINHADO }];
  }
  const ferramenta = ehPowerShell ? "PowerShell" : "Bash";
  // `segmentosComAspas` pelo mesmo motivo de `alvosBash`: respeita aspas e
  // reconhece `&` simples como separador (K1, rodada 6, lote 3, 2026-09-03).
  // PowerShell: crase no fim da linha e continuacao, a linha seguinte e o mesmo
  // comando; crase solta no fim do comando nao e argumento (3a revisao do fluxo).
  let continuacaoIncerta = false;
  if (ehPowerShell) ({ texto: comando, incerto: continuacaoIncerta } = juntaContinuacoesPS(comando));
  const segmentos = segmentosComAspas(comando, ehPowerShell);
  const estado = { atual: cwdInicial, incerto: segmentos.incerto === true, pilhaPushd: [], estouro: false };
  const alvos = [];
  // Todo cwd que a linha visita: a chamada .NET (D3) nao sabe em qual segmento
  // esta, entao um alvo relativo vale para cada um deles (conservador).
  const visitados = new Set([cwdInicial]);

  // #530 (D6, emenda do advisor): crase SEM aspas nao fecha segmento, mas
  // `segmentosComAspas` corta no `;` dentro dela. Por isso o corpo que ATRAVESSA
  // segmento e lido sobre o comando INTEIRO, a partir do cwd inicial. Corpo que cabe
  // inteiro num segmento fica de fora: o passo do segmento o resolve a partir do cwd
  // DELE (rodada 2 — `cd hooks; echo "$(echo x > ../f)"` nao e escrita fora do worktree).
  if (textoLido(comando, ferramenta).ehBash) {
    for (const corpo of corposDeSubstituicao(comando)) {
      if (segmentos.some((seg) => seg.includes(corpo))) continue;
      alvos.push(...alvosBashEscrita(corpo, cwdInicial, ehPowerShell, profundidade + 1, criadas, soOQueRoda));
    }
  }

  // Resolve o alvo contra o cwd EFETIVO deste segmento (`base` — o de
  // `env -C`, se houver, senao o `estado.atual` corrente); construcao com
  // $ ou ` fica INCERTA e aponta para o proprio diretorio, que e o lado
  // seguro.
  // `alvo` null com `incerto` = so incerto, sem caminho (parametro desconhecido do cmdlet).
  // A1: `/c/...` do Git Bash so existe no Bash; no PowerShell o texto segue como esta.
  const msys = (a) => (ehPowerShell ? a : normalizarMsys(a));
  const empurra = (base, alvo, tipo, incerto = false) => {
    if (alvo === null) { if (incerto) alvos.push({ dir: base, tipo, incerto: true }); return; }
    if (!alvo) return;
    if (/[$`]/.test(alvo)) alvos.push({ dir: base, tipo });
    else {
      // `path.resolve` do Node le `/c/x` como pasta na raiz do disco: sem normalizar, a escrita no
      // checkout principal pela forma do Git Bash saia como arquivo fora de repositorio.
      alvos.push({ dir: path.resolve(base, msys(alvo)), tipo });
    }
  };

  // Comentario de bloco do PowerShell (`<#...#>`): o tokenizador nao o conhece, e ele
  // pode ocupar a posicao do caminho (`Set-Content <##> <P>/f x`). Incerto (2a revisao).
  // So fora de aspas: `Select-String '<#' a.txt` e texto (3a revisao do fluxo).
  // Sem confianca nas aspas (crase, `#` ou here-string fora delas), qualquer `<#` conta.
  const temBloco = desalinhaAMascara(comando) ? comando.includes("<#") : temForaDeAspas(comando, "<#");
  if (ehPowerShell && temBloco) alvos.push({ dir: cwdInicial, tipo: "cmdlet", incerto: true });
  if (continuacaoIncerta) alvos.push({ dir: cwdInicial, tipo: "cmdlet", incerto: true });

  // #746 (D1): `cd` em pipeline ou em lista de segundo plano nao move o shell.
  const isoEscrita = isoladorDeTrechos(segmentos, estado, ehPowerShell);
  for (let k = 0; k < segmentos.length; k++) {
    const seg = segmentos[k];
    isoEscrita.antes(k);
    try {
    const mov = resolverMovedor(seg, estado, ehPowerShell);
    visitados.add(mov.cwd);
    if (mov.soMovedor) continue; // cd/pushd/popd: o segmento INTEIRO e o movedor
    const base = mov.cwd;

    // #530 (D3): `bash -c`, `sh -c`, `eval` etc. com a escrita DENTRO da string. A
    // palavra e lida normalizada (`'bash' -c` conta). Conteudo ilegivel nao
    // recursa: quem barra e `procuraCLI`, como antes.
    // Recursao de wrapper e de substituicao so no Bash (rodada 2): no PowerShell, a base.
    const lido = textoLido(seg, ferramenta);
    if (lido.ehBash) {
      const { interno, ilegivel } = desempacotarWrapperDeString(lido.seg, { ferramenta });
      if (interno !== null && !ilegivel) alvos.push(...alvosBashEscrita(interno, base, ferramentaDoInterno(lido.seg, ferramenta) === "PowerShell", profundidade + 1, criadas, soOQueRoda));
      // #530 (D6): cada corpo de crase ou `$(...)` roda como comando, a partir do cwd deste segmento.
      for (const corpo of corposDeSubstituicao(seg)) {
        alvos.push(...alvosBashEscrita(corpo, base, ehPowerShell, profundidade + 1, criadas, soOQueRoda));
      }
    }

    const toks = tokensComAspas(seg);

    // Redirecionamento: `> arq`, `>>arq`, `2>arq`. `2>&1` e `>&2` duplicam
    // descritor e nao escrevem em arquivo nenhum — nao sao alvo.
    for (let i = 0; i < toks.length; i += 1) {
      if (toks[i].q) continue;
      const m = toks[i].v.match(OPERADOR_REDIRECT);
      if (!m) continue;
      const tipo = m[1] === ">>" ? ">>" : ">";
      let alvo = m[2];
      if (alvo.startsWith("&")) continue;
      if (!alvo) {
        const prox = toks[i + 1];
        if (!prox) continue;
        alvo = prox.v;
        i += 1;
      }
      if (ehDescarteDeSaida(alvo, ehPowerShell)) continue;
      // `empurra` descarta alvo com variavel no meio; a extensao dele segue visivel (D5).
      if (/^[^$`].*[$`]/.test(alvo)) alvos.push({ dir: path.resolve(base, msys(alvo)), soExtensao: true });
      empurra(base, alvo, tipo);
    }

    // Posicao de comando do segmento: so ali um nome CITADO conta como comando
    // (rodada 20, lote 3 — `"cp" a.txt <principal>/b.txt` escapava daqui).
    // Fora dela o token citado segue sendo argumento, nunca comando.
    const posCmd = posicaoDeComando(toks);
    const ehCmd = (i, nome) => ehComando(toks[i], nome, i === posCmd);
    // D2 (#533): cmdlet de escrita do PowerShell, so na ferramenta PowerShell.
    if (ehPowerShell) alvosDeCmdlet(toks, posCmd, base, empurra, alvos, criadas);
    // D5 (rodada 3): `iex`/`Invoke-Expression` com texto literal roda, de fato, o que
    // o texto diz — a mesma analise de cmdlet vale para o texto. Argumento nao literal: incerto.
    if (ehPowerShell && posCmd !== null && posCmd !== undefined) {
      const cmd = indiceDoCmdletPS(toks, posCmd);
      if (cmd !== null && /^(iex|invoke-expression)$/.test(nomeDeCmdletPS(cmd.nome))) {
        // `-Command` (ou prefixo dele) antes do texto e o nome do parametro, nao codigo.
        let args = toks.slice(cmd.k + 1);
        if (args.length && !args[0].q && /^[-–—―]c(o(m(m(a(n(d)?)?)?)?)?)?:?$/i.test(args[0].v)) args = args.slice(1);
        // Qualquer outro parametro no texto (`-Command:'...'`, que o tokenizador devolve
        // citado): incerto (revisao de seguranca).
        const comParametro = args.some((t) => /^[-–—―]/.test(t.v));
        // Literal so sem `$` nem crase em parte nenhuma: o token pode misturar aspas
        // (`'a'"$(...)"`), e a aspa registrada e so a primeira (revisao de seguranca).
        const literal = args.every((t) => !/[$`‘-„]/.test(t.v));
        // Sem argumento, o texto chega pelo pipeline (`$s | iex`): incerto (revisao de seguranca da rodada 3).
        if (!args.length || !literal || comParametro) empurra(base, null, "iex", true);
        else alvos.push(...alvosBashEscrita(args.map((t) => t.v).join(" "), base, true, profundidade + 1, criadas, soOQueRoda));
      }
    }

    for (const p of pastasQueCria(toks, posCmd, ehPowerShell)) criadas.add(path.resolve(base, msys(p)));
    // Nome de escritor so vale como escritor onde o shell o executa: em `grep -n cp x.prw` ele e texto.
    const execucao = posicoesDeExecucao(toks);
    const cmdletLido = ehPowerShell ? cmdletDeEscrita(toks, posCmd) : null;
    const lidoComoCmdlet = cmdletLido === null ? -1 : cmdletLido.k;
    for (const p of execucao) {
      // No PowerShell, `cp` e `mv` sao Copy-Item e Move-Item: `alvosDeCmdlet` ja os leu, e aqui
      // `-Destination` viraria `-t ination`.
      if (p === lidoComoCmdlet && (ehComando(toks[p], "cp", true) || ehComando(toks[p], "mv", true))) continue;
      alvos.push(...alvosSoExtensao(toks.slice(p, fimDoComandoEm(toks, p)), baseDoGit(toks, p, base, msys), msys, criadas));
    }

    for (let i = 0; i < toks.length; i += 1) {
      // `tee arquivo`, `tee -a arquivo`
      if (ehCmd(i, "tee")) {
        const pos = posicionaisApos(toks, i);
        const antes = alvos.length;
        if (pos.length) empurra(base, pos[0].v, "tee");
        if (!execucao.includes(i)) foraDaExtensao(alvos, antes);
        break;
      }
      // `sed -i arquivo` — so com a flag de edicao no lugar. O alvo e o ULTIMO
      // posicional: antes dele vem a expressao, que pode ser varios argumentos.
      if (ehCmd(i, "sed")) {
        const temInPlace = toks.slice(i + 1).some((t) => !t.q && /^-[a-z]*i/.test(t.v));
        if (!temInPlace) break;
        const pos = posicionaisApos(toks, i);
        const antes = alvos.length;
        if (pos.length) empurra(base, pos[pos.length - 1].v, "sed");
        if (!execucao.includes(i)) foraDaExtensao(alvos, antes);
        break;
      }
      // `cp origem destino`, `mv origem destino` — o destino e o ultimo posicional,
      // que e o que vale tambem para `cp a b c pasta/`.
      if (ehCmd(i, "cp") || ehCmd(i, "mv")) {
        const tipo = ehCmd(i, "cp") ? "cp" : "mv";
        const pos = posicionaisApos(toks, i);
        // Com `-t <dir>` o destino e a pasta. So onde o shell executa o nome (`2>/dev/null cp -t P a`,
        // `find -exec cp -t P {} +`): em `rg cp -t sh` o `-t` e de outro comando.
        const executa = execucao.includes(i);
        const lido = executa && i !== lidoComoCmdlet ? lerEscritor(semRedirecionamento(toks.slice(i))) : null;
        const pastas = lido && lido.nome === tipo ? lido.pastas : [];
        for (const pasta of pastas) empurra(base, pasta, tipo);
        if (pos.length >= 2) {
          const antes = alvos.length;
          empurra(base, pos[pos.length - 1].v, tipo);
          // A4: em `cp -t <dir> origem` a ultima posicional e so origem. Segue no julgamento de worktree
          // (como antes) e sai so do julgamento de extensao, como o nome que nao esta em execucao.
          // No PowerShell vale o mesmo em `cp -Destination <dir> origem`, mas so para o `cp` que
          // `alvosDeCmdlet` leu e julgou: `cp.exe` e `wsl cp` seguem pelo ultimo posicional.
          if (!executa || (tipo === "cp" && (pastas.length || i === lidoComoCmdlet))) foraDaExtensao(alvos, antes);
        }
        break;
      }
    }
    } finally {
      isoEscrita.depois(k);
    }
  }

  // #530 (D5): expansao de chaves que estourou o teto nao e conferida. Barrar.
  if (estado.estouro) {
    alvos.push({ dir: cwdInicial, tipo: "barrar", motivo: "expansao de chaves grande demais para conferir" });
  }

  // D3 (#533): chamada .NET de escrita, so na ferramenta PowerShell. Literal
  // relativo vale para cada cwd visitado; nao literal e incerto no cwd inicial.
  if (ehPowerShell) {
    for (const net of alvosNetDoComando(comando)) {
      if (net.incerto) alvos.push({ dir: cwdInicial, tipo: "net", incerto: true });
      else for (const base of visitados) alvos.push({ dir: path.resolve(base, net.alvo), tipo: "net" });
    }
  }

  // Conservadorismo: se houver `cd`/`pushd`/`popd` nao-resolvivel, incluir
  // cwdInicial tambem.
  if (estado.incerto && alvos.some((a) => !a.soExtensao)) {
    alvos.push({ dir: cwdInicial, tipo: "?" });
  }

  return alvos;
}

/**
 * Mensagem da trava de sessao co-locada. Publico: a JANELA PRINCIPAL.
 *
 * Aqui as escotilhas SAO nomeadas, ao contrario da mensagem ao subagente. O P1 do
 * relatorio de 2026-08-11 e sobre AUTORIDADE, nao sobre segredo: um implementador
 * despachado leu o nome do arquivo de escape na propria mensagem de bloqueio e se
 * desligou a trava. Quem le ESTA mensagem e quem tem a autoridade de decidir seguir
 * — e uma trava que barra sem dizer como sair e uma trava que o usuario arranca.
 */
function bloqueiaColocada(verbo, toplevel, outras, agora, incerto) {
  const lista = outras
    .map((s) => {
      const min = Math.round((agora - s.ultimo_ts) / 60000);
      return `  - ${s.session_id} — ${s.parada ? "parada" : "ativa"} ha ${min} min`;
    })
    .join("\n");

  const quem = verbo === SUB_ANINHADO.verbo
    ? `${MOTIVO_ANINHADO} — nao da para ver se move o HEAD`
    : `git ${verbo} — move o HEAD deste checkout.`;
  let msg = `BLOQUEADO pelo gate de sessao co-locada do rainforest-mind.\n\n` +
    `Comando: ${quem}\n` +
    `Repo: ${toplevel}\n`;

  if (incerto) {
    msg += `O alvo do comando usa variavel, substituicao ou cd que o gate nao resolve, por\n` +
      `isso ele foi lido como este checkout daqui. Com um caminho literal — sem variavel,\n` +
      `sem substituicao e sem cd nao-resolvivel — o gate compara o repo de verdade.\n` +
      `Clone de outro repo git passa se o caminho for literal.\n\n`;
  }

  msg += `Outra(s) sessao(oes) do Claude Code neste MESMO diretorio:\n${lista}\n\n` +
    `HEAD e do CHECKOUT, nao da janela: trocar de branch aqui troca para as duas.\n` +
    `Um \`git checkout -b\` numa arranca a outra da branch em que ela estava.\n\n` +
    `A SAIDA e um checkout so seu, que ninguem mais compartilha:\n` +
    `  git worktree add .claude/worktrees/<nome> -b <branch>\n` +
    `  cd .claude/worktrees/<nome>\n` +
    `Assim as duas sessoes ficam donas do proprio HEAD, e nenhuma move o da outra.\n\n` +
    `Se voce SABE que a outra sessao nao esta trabalhando aqui, tem duas saidas:\n` +
    `  - node scripts/setup.cjs --desligar gate-worktree --escopo projeto (preferida);\n` +
    `  - RAINFOREST_GATE_OFF=1 no ambiente da sessao (desliga na sessao inteira).\n`;

  process.stderr.write(msg);
  process.exit(2);
}

/**
 * A trava de sessao co-locada. Volta sem fazer nada quando nao se aplica; nao volta
 * quando barra.
 *
 * FALHA PARA O LADO DE LIBERAR em tudo que ela nao consegue medir por falta de
 * INFRAESTRUTURA — sem `session_id` no evento, sem `sessoes.json`, sem raiz de dados,
 * fora de repo git, git sem resposta. O subagente fecha quando o git nao responde; a
 * janela principal, nao, e aqui o principio pesa mais: esta e a UNICA condicao do arquivo que pode
 * barrar a janela principal, e um falso positivo aqui trava o trabalho de quem esta
 * sozinho no repo.
 *
 * ALVO QUE O PARSER NAO RESOLVE NAO E falta de infraestrutura, e BARRA (#350): `-C`
 * com variavel, `$(...)`, `cd` nao-resolvivel. A outra sessao existe e foi medida; o
 * que falta e saber para onde o comando vai, e liberar ali e o incidente que a trava
 * existe para impedir. Nenhuma expansao de variavel entra no parser — a rodada 9
 * tentou no gate-fechar-issue e quatro revisoes acharam bypass. O que o alvo incerto
 * ganha e a mensagem: `bloqueiaColocada` diz que a causa e o `$` e manda usar o
 * caminho literal, que o gate compara pelo toplevel (clone de outro repo passa).
 *
 * O `session_id` e o que distingue quem pergunta de quem esta la — as duas entradas
 * do incidente tinham `cwd` identico, entao `cwd` sozinho nao serve (D5). O hook
 * recebe o campo; quem prova e `hooks/heartbeat.cjs:50`, que escreve as chaves do
 * `sessoes.json` com ele.
 */
function gateDeSessaoColocada(ev, cwd) {
  // R3 (rodada 9, lote 3, 2026-09-04): nesta maquina a ferramenta primaria
  // e `PowerShell`, nao `Bash` — um subagente no principal rodando
  // `git commit -m x` pela ferramenta `PowerShell` passava batido aqui.
  // `alvosBash`/`cwdPorSegmento` ja sabem ler `Set-Location`/`Push-Location`/
  // `Pop-Location` (R3 em cwd-efetivo.cjs), entao o mesmo parser serve.
  if (ev.tool_name !== "Bash" && ev.tool_name !== "PowerShell") return;
  const comando = (ev.tool_input || {}).command;
  if (typeof comando !== "string") return;
  // Recusa barata antes de tocar em disco: a linha tem algum verbo que possa mover
  // o HEAD? Quem decide de verdade e o `moveOHead` la embaixo, com o cwd do segmento.
  if (!verboNaLinha(comando, VERBOS_QUE_MOVEM, ev.tool_name)) return;
  if (!ev.session_id) return;

  const agora = Date.now();
  let outras;
  try {
    outras = require("./lib/contexto-sessao.cjs")
      .sessaoColocada({ cwd, sessionId: ev.session_id, agora });
  } catch {
    return;
  }
  if (!Array.isArray(outras) || !outras.length) return;

  // O `checkout` precisa cair NESTE checkout para doer. `cd .claude/worktrees/x &&
  // git checkout -b y` e justamente a saida que a mensagem de bloqueio recomenda, e
  // barra-la seria fechar a porta e a janela ao mesmo tempo: o worktree tem toplevel
  // proprio, entao ele nao casa com o daqui e passa. O parser de `cd` do `alvosBash`
  // ja resolve o encadeamento, incluindo o conservadorismo do `cd` nao-resolvivel.
  const daqui = estadoDoRepo(cwd);
  if (!daqui) return; // fora de repo git: nao ha HEAD para mover

  for (const alvo of alvosBash(comando, cwd, moveOHead, ev.tool_name)) {
    const estado = estadoDoRepo(dirDe(alvo.dir));
    // Git sem resposta nao barra a janela principal (#671, D3).
    if (!estado || estado.gitQuebrado) continue;
    if (estado.toplevel !== daqui.toplevel) continue;
    bloqueiaColocada(alvo.verbo, daqui.toplevel, outras, agora, alvo.incerto === true);
  }
}

// ------------------------------------------------------------------------------
// Rede de caminho do principal (#552). Segunda camada, por cima da lista de formas
// de escrita: a partir de um worktree linkado, todo comando que cite um caminho do
// checkout principal (fora dos worktrees e do scratchpad) e barrado, salvo o
// segmento de leitura conhecida (D2). A lista nao converge: cada revisao do
// #530/#533 achou grafias novas; a rede so precisa ver o caminho.

// Comandos de leitura (D2). Movedor (`cd`, `Set-Location`) tambem: ele nao escreve,
// e o segmento seguinte, ja com cwd no principal, cai na rede pelo cwd.
const LEITURA_DA_REDE = new Set([
  "cat", "head", "tail", "less", "more", "ls", "dir", "stat", "file", "wc", "grep", "egrep", "fgrep",
  "rg", "find", "diff", "realpath", "readlink", "basename", "dirname", "test", "[", "echo", "printf",
  // `Join-Path`/`Split-Path`/`Resolve-Path` nao: montam o caminho que outro comando usa
  // (`Set-Content -Path (Join-Path <P> f)`).
  "get-content", "gc", "type", "get-childitem", "gci", "get-item", "gi", "test-path",
  "select-string", "sls", "get-filehash", "measure-object", "measure", "write-output", "write-host",
  // Filtros de pipeline que nao escrevem (`ForEach-Object`, `awk`, `sed`, `xargs` ficam de fora: podem).
  "select-object", "select", "where-object", "where", "?", "sort-object", "group-object",
  "format-table", "ft", "format-list", "fl", "out-string", "out-host", "convertto-json", "convertfrom-json",
  "sort", "uniq", "cut", "tr", "jq", "column", "nl", "tac", "rev",
  "cd", "pushd", "popd", "chdir", "set-location", "sl", "push-location", "pop-location",
]);
const GIT_DE_LEITURA = new Set(["log", "show", "diff", "status", "rev-parse", "ls-files", "blame", "grep", "cat-file"]);
// Opcoes cujo valor e texto de mensagem em `git`/`gh` (D4).
const OPCOES_DE_TEXTO = new Set(["-m", "--message", "--body", "--title", "-t"]);
// Caminho absoluto no texto: `C:\...`, `C:/...`, e no Bash a forma MSYS `/c/...`.
const CAMINHO_WINDOWS = /[A-Za-z]:[\\/][^\s'"`;|&<>(){},]*/g;
const CAMINHO_MSYS = /(?:^|(?<=[\s'"=:({,]))\/[A-Za-z]\/[^\s'"`;|&<>(){},]*/g;
// Componente `..` (D5): o token inteiro que o contem.
const CAMINHO_RELATIVO_ACIMA = /(?:^|(?<=[\s'"=:({,]))(?:[^\s'"`;|&<>(){},]*[\\/])?\.\.(?:[\\/][^\s'"`;|&<>(){},]*)?(?=$|[\s'"`;|&<>(){},])/g;

/** Caminho comparavel: barras normais, MSYS `/c/` vira `c:/`, sem barra final, minusculo no Windows. */
function normalizaCaminho(p, base) {
  let s = p.replace(/\\/g, "/");
  const msys = /^\/([A-Za-z])(\/.*|$)/.exec(s);
  if (msys) s = `${msys[1]}:${msys[2] || "/"}`;
  s = semNomeCurto(path.resolve(base, s).replace(/\\/g, "/").replace(/\/+$/, ""));
  return process.platform === "win32" ? s.toLowerCase() : s;
}
const dentroDe = (a, b) => a === b || a.startsWith(b + "/");

/** `{principal, worktrees}` normalizados quando o cwd esta num worktree linkado; senao null. */
function principalDoWorktree(cwd) {
  const saida = git(cwd, ["worktree", "list", "--porcelain"]);
  if (!saida) return null;
  const caminhos = saida.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => normalizaCaminho(l.slice(9), cwd));
  if (caminhos.length < 2) return null;
  const [principal, ...worktrees] = caminhos;
  const aqui = normalizaCaminho(cwd, cwd);
  if (!worktrees.some((w) => dentroDe(aqui, w))) return null;
  return { principal, worktrees };
}

/**
 * Segmentos da rede: corta so em `;`, `|`, `&` e quebra de linha fora de aspas. Ao
 * contrario de `segmentosComAspas`, parenteses e chaves ficam no segmento: o que esta
 * entre eles alimenta o comando de fora (`Set-Content -Path (Join-Path <P> f)`).
 */
function segmentosDaRede(texto, ehPowerShell) {
  const segs = [];
  let atual = "";
  let aspa = null;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspa) {
      atual += c;
      if (c === "`" && ehPowerShell && aspa === '"' && i + 1 < texto.length) { atual += texto[i + 1]; i += 1; }
      else if (c === "\\" && !ehPowerShell && aspa === '"' && i + 1 < texto.length) { atual += texto[i + 1]; i += 1; }
      else if (c === aspa) aspa = null;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; atual += c; continue; }
    if (c === ";" || c === "|" || c === "&" || c === "\n" || c === "\r") {
      // `2>&1`, `>&2`, `&>`: e redirecionamento, nao separador.
      if (c === "&" && (/[<>]$/.test(atual) || texto[i + 1] === ">")) { atual += c; continue; }
      if (atual.trim()) segs.push(atual);
      atual = "";
      continue;
    }
    atual += c;
  }
  if (atual.trim()) segs.push(atual);
  return segs;
}

/** O texto entre parenteses e chaves fora de aspas, concatenado. */
function trechosAninhados(seg) {
  let saida = "";
  let prof = 0;
  let aspa = null;
  for (const c of seg) {
    if (aspa) { if (prof > 0) saida += c; if (c === aspa) aspa = null; continue; }
    if (c === "'" || c === '"') { aspa = c; if (prof > 0) saida += c; continue; }
    if (c === "(" || c === "{") { prof += 1; saida += " "; continue; }
    if ((c === ")" || c === "}") && prof > 0) { prof -= 1; saida += " "; continue; }
    if (prof > 0) saida += c;
  }
  return saida;
}

// Copia: a origem e leitura, o destino fica com a lista (`Copy-Item <P>/a .` e legitimo).
const COPIA_DA_REDE = new Set(["copy-item", "copy", "cpi", "cp"]);
// Chamada .NET de leitura, inteira no segmento: `[IO.File]::ReadAllText('<P>/f')`.
const CHAMADA_NET_NO_INICIO = /^\s*\[\s*[\w.]*\bIO\.[\w.]+\s*\]\s*::\s*(\w+)\s*\(/i;

/** O segmento roda um comando de leitura conhecida (D2)? */
function segmentoDeLeitura(toks, seg, ehPowerShell, configGitNaLinha) {
  if (ehPowerShell) {
    const net = CHAMADA_NET_NO_INICIO.exec(seg);
    if (net) {
      if (!METODOS_NET_DE_LEITURA.has(net[1].toLowerCase())) return false;
      const { args, fechou } = argumentosDaChamada(seg, net[0].length);
      return fechou && args.every((a) => literalDoArgumento(a) !== null) ? "net" : false;
    }
  }
  const pos = posicaoDeComando(toks);
  // So atribuicao (`P=<P>`): o caminho vai para uma variavel que o resto da linha usa
  // (`echo x > $P/f`). Nao e leitura: o caminho citado conta.
  if (pos === null || pos === undefined) return false;
  // PowerShell: string citada na posicao de comando e expressao, nao roda nada (rodar pede `&`).
  // So vale quando o segmento ABRE com a aspa: atribuicao colada (`$p='<P>'`, `[string]$p='<P>'`,
  // `$p,$q='<P>'`) tambem vira um token citado, e ali o caminho vai para a variavel que o
  // resto da linha usa, e conta.
  if (ehPowerShell && toks[pos].q) return pos === 0 && /^\s*['"]/.test(seg);
  const nome = toks[pos].v.replace(/`/g, "").split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, "");
  if (COPIA_DA_REDE.has(nome) && (ehPowerShell || nome === "cp")) {
    // `cp -t <P> a` poe o destino numa opcao: a lista nao o ve, entao nao e leitura.
    return !toks.some((t) => /^(-t|--target-directory)(=|$)/.test(t.v));
  }
  // Leitura que escreve por opcao (revisao de seguranca): `git log --output=f`,
  // `sort -o f`, `uniq a f`, `rg --pre cmd`, `find -fls f`.
  // Token citado tambem conta: o shell tira as aspas antes de o programa ler a opcao
  // (`find <P> "-delete"`).
  const tem = (re) => toks.some((t) => re.test(t.v));
  // Atribuicao antes do comando (`GIT_EXTERNAL_DIFF='rm <P>/f' git diff`) pode mudar o que
  // ele roda: nao e leitura.
  if (toks.slice(0, pos).some((t) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(t.v))) return false;
  if (nome === "git") {
    // Config do git mexida na mesma linha (`export GIT_EXTERNAL_DIFF=...; git diff`,
    // `git config diff.external ...`): o git "de leitura" pode rodar comando.
    if (configGitNaLinha) return false;
    const subs = subcomandoGit(seg, ehPowerShell ? "PowerShell" : "Bash");
    // `-O` com valor colado, abreviacao de opcao longa (`--outp=f`, `--ext`, `--textc`), e o que
    // faz o git rodar comando da config (`-c diff.external=...`, `--ext-diff`, `--textconv`, `--exec-path`).
    return subs.length > 0 && subs.every((s) => !s.incerto && GIT_DE_LEITURA.has(s.verbo))
      && !tem(/^-O|^--ou(t(p(u(t)?)?)?)?(=|$)|^--op(e(n[-a-z]*)?)?(=|$)/)
      && !tem(/^-c|^--config-env|^--ext|^--textc|^--exec-path/);
  }
  if (nome === "find") return !tem(/^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/);
  // `-o` em grupo de opcoes curtas (`-ro f`), abreviacao de `--output` e o compressor
  // (`--co...`, abreviacao de `--compress-program`), que e comando.
  if (nome === "sort") return !tem(/^-[^-]*o|^--o(u(t(p(u(t)?)?)?)?)?(=|$)|^--co/);
  if (nome === "rg") return !tem(/^--pre(-glob)?(=|$)/);
  if (nome === "uniq") return toks.slice(pos + 1).filter((t) => !/^-/.test(t.v)).length <= 1;
  return LEITURA_DA_REDE.has(nome);
}

/**
 * Destinos de redirecionamento lidos do texto cru, fora de aspas (revisao de seguranca):
 * `>`, `>>`, `>|`, `<>`, `&>`, `n>`, `*>` e destino entre aspas. Duplicacao de
 * descritor (`2>&1`, `>&-`) nao e destino.
 */
function destinosDeRedirecionamento(seg, ehPowerShell) {
  // Escape: contrabarra no Bash, crase no PowerShell (os dois valem fora de aspa simples).
  const esc = ehPowerShell ? "`" : "\\";
  const destinos = [];
  let aspa = null;
  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    if (c === esc && aspa !== "'") { i += 1; continue; }
    if (aspa) { if (c === aspa) aspa = null; continue; }
    if (c === "'" || c === '"') { aspa = c; continue; }
    if (c !== ">") continue;
    let j = i + 1;
    while (j < seg.length && (seg[j] === ">" || seg[j] === "|")) j += 1;
    if (seg[j] === "&" && /[0-9-]/.test(seg[j + 1] || "")) { i = j; continue; }
    if (seg[j] === "&") j += 1;
    while (j < seg.length && /\s/.test(seg[j])) j += 1;
    // A palavra inteira: trechos citados e nao citados colados ("<P>"/f) viram um so.
    let alvo = "", cru = "", q = null;
    for (; j < seg.length; j += 1) {
      const d = seg[j];
      if (!q && /[\s;|&<>]/.test(d)) break;
      cru += d;
      if (d === esc && q !== "'") { j += 1; if (j < seg.length) { alvo += seg[j]; cru += seg[j]; } continue; }
      if (q) { if (d === q) q = null; else alvo += d; continue; }
      if (d === "'" || d === '"') { q = d; continue; }
      alvo += d;
    }
    // Aspa sem fechar: o resto do segmento e o destino (falha fechado).
    if (q) alvo = cru = seg.slice(i + 1);
    if (alvo) destinos.push(alvo);
    if (cru && cru !== alvo) destinos.push(cru);
    i = j;
  }
  // Aspa sem fechar: o texto citado pode esconder um redirecionamento (falha fechado).
  if (aspa && seg.includes(">")) destinos.push(seg.slice(seg.indexOf(">") + 1));
  return destinos;
}

/** Tokens do segmento sem o valor das opcoes de mensagem de `git`/`gh` (D4). */
function semTextoDeMensagem(toks) {
  const pos = posicaoDeComando(toks);
  const nome = pos === null || pos === undefined ? "" : toks[pos].v.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, "");
  if (nome !== "git" && nome !== "gh") return toks;
  const saida = [];
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i];
    if (!t.q && OPCOES_DE_TEXTO.has(t.v)) { i += 1; continue; }
    // Valor colado so na opcao longa (`--message="..."`, o token fica citado). `-m"..."` colado
    // nao sai: em grupo de opcoes curtas (`git rebase -mx"rm <P>/f"`) o resto e outra opcao.
    if (/^--(message|body|title)=/.test(t.v)) continue;
    saida.push(t);
  }
  return saida;
}

// Caminho absoluto POSIX (`/srv/repo/...`), fora do Windows.
const CAMINHO_POSIX = /(?:^|(?<=[\s'"=:({,]))\/[^\s'"`;|&<>(){},]*/g;
// Pasta do usuario por atalho (revisao de seguranca): til, a variavel HOME e as de
// perfil do PowerShell e do cmd.
const ATALHO_DE_HOME = /(^|[\s'"=:(,])~(?=[\\/]|$|[\s'"])|\$\{HOME\}|\$HOME\b|\$\{?HOMEDRIVE\}?\$\{?HOMEPATH\}?|\$\{USERPROFILE\}|\$USERPROFILE\b|\$\{?env:HOMEDRIVE\}?\$\{?env:HOMEPATH\}?|%HOMEDRIVE%%HOMEPATH%|\$\{env:(?:USERPROFILE|HOME)\}|\$env:(?:USERPROFILE|HOME)\b|%USERPROFILE%/gi;

/** Caminhos citados num texto: absolutos (Windows, MSYS no Bash, POSIX fora do Windows), com `..` e por atalho de home. */
function caminhosCitados(texto, ehPowerShell) {
  const casa = os.homedir().replace(/\\/g, "/");
  // Replacer por funcao: `$` no texto novo seria padrao de substituicao.
  const t = texto.replace(ATALHO_DE_HOME, (m, antes) => (antes !== undefined ? antes + casa : casa));
  const achados = [...(t.match(CAMINHO_WINDOWS) || []), ...(t.match(CAMINHO_RELATIVO_ACIMA) || [])];
  if (process.platform !== "win32") achados.push(...(t.match(CAMINHO_POSIX) || []));
  else if (!ehPowerShell) achados.push(...(t.match(CAMINHO_MSYS) || []));
  return achados.map((c) => c.replace(/^FileSystem::/i, ""));
}

// Casa redefinida na propria linha (#561): com `HOME=<W>; touch ~/../f` o shell expande o atalho
// para outro lugar, e a rede leria a casa real. Tiradas as formas de leitura (`$NOME`, `${NOME}`,
// `$env:NOME`, `${env:NOME}`, `%NOME%`, sem `=` depois), qualquer mencao aos quatro nomes com a
// casa em uso na linha falha fechado. Regra ampla, nao lista de grafias. Caixa exata no Bash,
// indiferente no PowerShell e no cmd. A mencao se procura sem aspas nem escapes (`H""OME=`), e,
// com a casa em uso, comando que define variavel pelo nome (o nome pode vir montado:
// `export $(echo HOME)=`, `eval`) tambem falha fechado, assim como execucao indireta
// (substituicao, interpretador com `-c`, `source`, `env:` fora de leitura no PowerShell).
// O til em posicao de expansao (`~/x`, `{~,x}`, `=~`; `HEAD~1` nao) e `cd` sem destino usam a
// casa. Ofuscacao deliberada fora dessas classes fica fora do modelo de ameaca: a trava protege
// contra o engano da sessao.
const NOMES_DA_CASA = "HOME|USERPROFILE|HOMEDRIVE|HOMEPATH";
const DEFINE_VARIAVEL = /(^|[\s;&|(`{])(export|declare|typeset|local|readonly|read|mapfile|readarray|unset|eval|env|Set-Variable|New-Variable|sv|nv|Set-Item|si|Invoke-Expression|iex)(?=$|[\s;&|)}])|(^|[\s;&|(`{])printf\s+-v|(^|[\s;&|(`{])(Set-Item|New-Item|Set-Content|Remove-Item|Clear-Item|Rename-Item|Copy-Item|si|ni|sc|ri)\s+(-Path\s+|-LiteralPath\s+)?['"]?env:|\[(System\.)?Environment\]::SetEnvironmentVariable/i;
// `source`/`.` como palavra em qualquer posicao (depois de `if`, `time`, `>/dev/null`, `builtin`,
// quebra de linha), procurado no texto sem aspas nem escapes (`\source`).
const FONTE_DE_SCRIPT = /(^|[^\w.\/$-])(source|\.)(?=\s)/;
const EXECUCAO_INDIRETA = /\$\(|<\(|>\(|(^|[;&|(`{]\s*)(source|\.)(?=\s)|(^|[\s;&|(`{])(bash|sh|zsh|dash|ksh|pwsh|powershell|cmd|node|python3?|perl|ruby)(\.exe)?(\s+[^\s;&|]+)*?\s+(-\w*c|-e|--eval|-Command|-EncodedCommand|-enc|\/c)(?=$|\s)|\[scriptblock\]|\$ExecutionContext|(^|[\s;|(])&\s*[{($'"]/i;
// Bash: aspas simples, e duplas sem `$` nem crase, nao expandem o til nem rodam `cd`; o corpo de
// heredoc com delimitador entre aspas e dado. Desbalanceado: nao mascara (falha fechado).
function mascaraAspasBash(texto) {
  let saida = "";
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (c === "\\") { saida += texto.slice(i, i + 2); i += 1; continue; }
    if (c !== "'" && c !== '"') { saida += c; continue; }
    let j = i + 1;
    while (j < texto.length && texto[j] !== c) j += c === '"' && texto[j] === "\\" ? 2 : 1;
    if (j >= texto.length) return texto;
    const dentro = texto.slice(i + 1, j);
    saida += c === '"' && /[$`]/.test(dentro) ? texto.slice(i, j + 1) : c + " ".repeat(j - i - 1) + c;
    i = j;
  }
  return saida;
}
// Corpo de heredoc que e dado, inclusive dentro de `"$(cat <<'EOF' ...)"` (a busca do operador
// nao entra em aspas duplas: a aspa que abre a substituicao sai so na copia da busca).
function mascaraHeredocsBash(texto) {
  const busca = mascararCorposDeHeredoc(texto.replace(/"\$\(/g, " $("));
  let saida = "";
  for (let i = 0; i < texto.length; i += 1) {
    const aspaDaSubstituicao = texto[i] === '"' && texto.startsWith("$(", i + 1);
    saida += busca[i] === " " && texto[i] !== "\n" && !aspaDaSubstituicao ? " " : texto[i];
  }
  return saida;
}
// So comandos que nao avaliam os argumentos deixam mascarar as aspas: qualquer outro (`awk`,
// `find -exec`, `bash -c`, alias de git com `!`) pode transformar o texto entre aspas em comando.
const COMANDOS_INERTES = new Set(["echo", "printf", "cat", "grep", "rg", "ls", "head", "tail", "wc", "sort", "uniq", "true", "false", "date", "pwd", "touch", "mkdir", "cp", "mv", "rm"]);
const SUBCOMANDOS_INERTES = { git: /^(commit|log|diff|show|status|add|push|fetch|branch|rev-parse|merge-base|tag)$/, gh: /^(pr|issue)$/ };
function soComandosInertes(texto) {
  const palavras = [...texto.matchAll(/(?:^|[;&|(\n]|\$\()\s*((?:[A-Za-z_]\w*=\S*\s+)*)([^\s;&|()<>]+)(?:\s+([^\s;&|()<>]+))?/g)];
  return palavras.every((m) => {
    const cmd = m[2], sub = m[3] || "";
    if (SUBCOMANDOS_INERTES[cmd]) return SUBCOMANDOS_INERTES[cmd].test(sub);
    return COMANDOS_INERTES.has(cmd) && !(cmd === "printf" && sub === "-v");
  });
}
// `cd -`/`pushd -` fora de aspas: a mesma regex do ramo `medivel` de `alvosDaRede` e de `dicaDoCdMenos`.
const CD_MENOS = /(^|[\s;&|(`{])(?:cd|pushd)[ \t]+-(?=$|[\s;&|)}#<>])/;

/**
 * #573 (D5): trecho que o bloqueio da camada de git acrescenta quando a linha usa `cd -`, com a
 * mesma saida da rede. Aspas sem expansao sao mascaradas antes (`git commit -m "cd - e outras"`
 * nao conta), e o corpo de heredoc tambem; `cd "-"` conta. Sem `cd -`, devolve "".
 */
function dicaDoCdMenos(comando) {
  const texto = mascaraAspasBash(mascaraHeredocsBash(String(comando)).replace(/(["'])-\1/g, "-")).replace(/["'\\]/g, "");
  if (!CD_MENOS.test(texto)) return "";
  return "\nA linha usa `cd -` (volta ao diretorio anterior): o gate nao sabe para onde ele leva.\n" +
    "Saida: troque o `cd -` pelo caminho absoluto do diretorio (`cd /caminho/do/worktree`).";
}

/**
 * #573 (D5): os construtos da linha que impedem medir o `cd -`, na ordem: substituicao (`$(`,
 * `<(`/`>(`), crase, interpretador com `-c`/`-e`, `source`/`.`, `eval` e definicao de variavel.
 * Reaproveita `EXECUCAO_INDIRETA`, `FONTE_DE_SCRIPT` e `DEFINE_VARIAVEL`, testadas sobre o mesmo
 * texto que `casaRedefinida` usa. Nunca devolve lista vazia.
 */
function causasDoCdMenos(comando) {
  const junto = String(comando).replace(/\\\r?\n/g, "");
  const semAspas = junto.replace(/["'\\]/g, "");
  const causas = [];
  const poe = (rotulo) => { if (!causas.includes(rotulo)) causas.push(rotulo); };
  const indiretas = [...junto.matchAll(new RegExp(EXECUCAO_INDIRETA.source, "gi"))];
  if (indiretas.some((m) => m[0].startsWith("$("))) poe("`$(`");
  if (indiretas.some((m) => /^[<>]\(/.test(m[0]))) poe("`<(`/`>(`");
  if (junto.includes("`")) poe("crase");
  for (const m of indiretas) if (m[4]) poe(`\`${m[4]} ${m[7]}\``);
  const fonte = FONTE_DE_SCRIPT.exec(semAspas);
  if (fonte) poe(`\`${fonte[2]}\``);
  for (const m of indiretas) if (m[2]) poe(`\`${m[2]}\``);
  const definicoes = [...semAspas.matchAll(new RegExp(DEFINE_VARIAVEL.source, "gi"))];
  if (definicoes.some((m) => m[2] && m[2].toLowerCase() === "eval")) poe("`eval`");
  for (const m of definicoes) {
    if (m[2] && m[2].toLowerCase() === "eval") continue;
    poe(m[2] ? `\`${m[2]}\` (define variavel)` : /printf/i.test(m[0]) ? "`printf -v` (define variavel)" : "definicao de variavel");
  }
  return causas.length ? causas : ["comando que o gate nao mede"];
}

// Escrita na variavel: `=`, atribuicao composta (`+=`, `??=`), lista (`$env:X, $y =`) e `foreach ($env:X in`.
const ESCRITA_DEPOIS = String.raw`(?!\s*(?:[-+*/%]|\?\?)?=(?!=)|\s*,|\s+in\b)`;
function casaRedefinida(comando, ehPowerShell) {
  const usaCasa = new RegExp(`[$%]\\{?(?:env:)?(?:${NOMES_DA_CASA})`, "i");
  // `cd` sem destino: so opcoes (`-P`, `-L`, `--`), e depois fim, separador, redirecionamento,
  // comentario ou quebra de linha. `cd -` (OLDPWD) tambem entra: resolver o OLDPWD pela propria
  // linha pedia saber se cada `cd` anterior rodou (`false && cd`, `cd arquivo`, `&`, `popd -n`,
  // `CDPATH`), e a 3a revisao achou contorno em cada um; o usuario decidiu recuar (#573, 2026-10-22).
  const cdSemArgumento = /(^|[\s;&|(`{])(cd|chdir|pushd)([ \t]+-[-\w@]*)*[ \t]*($|[;&|)}#<>\r\n]|\d>)/;
  // Til fora de palavra: depois de letra, numero, `_` ou contrabarra ele nao expande (`HEAD~1`);
  // qualquer outro vizinho (`${X/y/~}`, `${U:-~}`) e posicao de expansao, sem lista de grafias.
  const tilDeCasa = /(^|[^\w\\])~/;
  // Continuacao de linha some antes de qualquer checagem (`HO\<LF>ME=`, `${HO\<LF>ME}`, `c\<LF>d`).
  const junto = comando.replace(ehPowerShell ? /`\r?\n/g : /\\\r?\n/g, "");
  const semAspas = junto.replace(ehPowerShell ? /["'`]/g : /["'\\]/g, "");
  const leitura = new RegExp(`(?:\\$\\{(?:env:)?(?:${NOMES_DA_CASA})\\}|\\$(?:env:)?(?:${NOMES_DA_CASA})\\b|%(?:${NOMES_DA_CASA})%)${ESCRITA_DEPOIS}`, ehPowerShell ? "gi" : "g");
  const resto = semAspas.replace(leitura, " ");
  const mencao = new RegExp(`\\b(?:${NOMES_DA_CASA})\\b`, ehPowerShell ? "i" : "");
  // Linha que mexe na casa nunca e inerte: a lista de comandos inertes vira lista de grafias
  // (`printf -vHOME`, `>/dev/null HOME=x git push`), o defeito que derrubou a #552.
  const mexeNaCasa = DEFINE_VARIAVEL.test(semAspas) || mencao.test(resto);
  const mascarado = ehPowerShell ? comando : mascaraAspasBash(mascaraHeredocsBash(junto));
  const vivo = ehPowerShell || mexeNaCasa || !soComandosInertes(mascarado) ? junto : mascarado;
  if (!tilDeCasa.test(vivo) && !usaCasa.test(vivo) && !cdSemArgumento.test(vivo.replace(/["'\\]/g, ""))) return false;
  if (mexeNaCasa) return true;
  if (EXECUCAO_INDIRETA.test(junto)) return true;
  if (FONTE_DE_SCRIPT.test(semAspas)) return true;
  if (!ehPowerShell && comando.includes("`")) return true;
  if (ehPowerShell && /env:/i.test(resto.replace(new RegExp(String.raw`\$\{?env:\w+\}?` + ESCRITA_DEPOIS, "gi"), " "))) return true;
  return false;
}

// #573 (D4, recuo da D3) e #580 (D1): palavra que COMECA com expansao (`$NOME`, `${...}`, `$(`,
// crase) barra na rede, sem julgar o valor. Julgar o valor pedia reimplementar a gramatica do shell
// (atribuicao em ramo que nao roda, laco, glob, nome indireto, comentario, heredoc) e cada rodada
// de revisao achou o proximo contorno; o usuario decidiu recuar (2026-10-22). Os atalhos da casa
// (`$HOME/...`) seguem o caminho proprio de `CASA_NO_INICIO` e devolvem null aqui. Expansao depois
// de um prefixo literal (`out-$(date).json`) nao conta. Devolve o texto da expansao, ou null.
function expansaoNoInicio(palavra) {
  const p = String(palavra).replace(/^["']+/, "");
  if (p.startsWith("`")) return "`";
  if (p.startsWith("$(")) return "$(";
  const m = /^\$(?:([A-Za-z_]\w*)|\{([^}]*)(?:\}|$)|[0-9@*#?!$])/.exec(p);
  if (!m) return null;
  const nome = m[1] !== undefined ? m[1] : m[2];
  return nome !== undefined && new RegExp(`^(?:${NOMES_DA_CASA})$`).test(nome) ? null : m[0];
}

// #580 (D1): escritores de Bash cujo alvo a rede confere pela expansao no inicio. Escritor fora da
// lista (`python -c`, `node -e`, `npm`) nao e julgado pelo argumento (#582).
const ESCRITORES_DA_REDE = new Set(["touch", "cp", "mv", "tee", "mkdir", "rm", "ln", "install", "sed", "dd"]);
// Opcoes curtas com valor separado que nao e alvo (`touch -d "$(date)" f`, `install -m 755 a b`).
const OPCOES_COM_VALOR_DO_ESCRITOR = {
  touch: ["-d", "-r", "-t"], mkdir: ["-m"], install: ["-m", "-o", "-g", "-S"],
  cp: ["-S"], mv: ["-S"], ln: ["-S"], sed: ["-e", "-f", "-l"],
};
// Opcoes longas com valor obrigatorio, com o menor prefixo que o getopt aceita sem ambiguidade. Sem
// `=`, o valor e o token seguinte (`cp --suffix -t a b`: o sufixo e `-t`, e `b` e o destino).
const LONGAS_COM_VALOR_DO_ESCRITOR = {
  touch: { reference: 1, date: 1, time: 1 }, mkdir: { mode: 1 }, sed: { expression: 1, file: 2, "line-length": 1 },
  cp: { suffix: 2, sparse: 2, "no-preserve": 4 }, mv: { suffix: 2 }, ln: { suffix: 2 },
  install: { suffix: 2, mode: 1, owner: 1, group: 1, "strip-program": 6 },
};
// Escritores com o destino em `-t`/`--target-directory`.
const ESCRITORES_COM_DESTINO = new Set(["cp", "mv", "ln", "install"]);

/** Nome do comando num token: sem caminho, sem extensao do Windows, em minusculas. */
function nomeDoComando(tok) {
  const palavra = tok.v.replace(tok.q ? /^\$/ : /^\(+/, "");
  // Mesma tolerancia de `ehComando`: ANSI-C (`$'cp'`), caixa, extensao do Windows, espaco e ponto no fim.
  return palavra.replace(/[\s.]+$/, "").split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|com)$/, "");
}

/**
 * Le um escritor conhecido (#580, D1) no comando do segmento: nome, valores de `-t`/
 * `--target-directory` (`pastas`) e os demais posicionais. O bloco curto segue o getopt: a primeira
 * letra com valor leva o resto do token, ou o token seguinte. Por isso `-Stmp` e sufixo, e nao pasta
 * `mp`, e `-vt"$X"` e pasta. O agrupamento (`(touch x)`, `{ touch x; }`) nao e comando nem alvo.
 * @returns {{nome: string, args: string[], pastas: string[], posicionais: string[], scriptPorOpcao: boolean}|null}
 */
function lerEscritor(toks) {
  toks = toks.filter((t) => t.q || !/^[(){}]$/.test(t.v));
  const pos = posicaoDeComando(toks);
  if (pos === null || pos === undefined) return null;
  const nome = nomeDoComando(toks[pos]);
  if (!ESCRITORES_DA_REDE.has(nome)) return null;
  const args = toks.slice(pos + 1).map((t) => t.v);
  const comPasta = ESCRITORES_COM_DESTINO.has(nome);
  const comValor = OPCOES_COM_VALOR_DO_ESCRITOR[nome] || [];
  const posicionais = [];
  const pastas = [];
  let scriptPorOpcao = false;
  let fimDasOpcoes = false;
  for (let k = 0; k < args.length; k += 1) {
    const a = args[k];
    if (fimDasOpcoes || !a.startsWith("-") || a === "-") { posicionais.push(a); continue; }
    if (a === "--") { fimDasOpcoes = true; continue; }
    if (a.startsWith("--")) {
      // O getopt aceita a opcao longa abreviada (`--target=x`).
      const [, longa, , valor] = /^--([^=]*)(=(.*))?$/s.exec(a);
      if (!longa) continue;
      if (!comPasta || !"target-directory".startsWith(longa)) {
        const lida = Object.entries(LONGAS_COM_VALOR_DO_ESCRITOR[nome] || {})
          .find(([opcao, minimo]) => longa.length >= minimo && opcao.startsWith(longa));
        if (lida && /^(expression|file)$/.test(lida[0])) scriptPorOpcao = true;
        if (lida && valor === undefined) k += 1;
        continue;
      }
      if (valor !== undefined) pastas.push(valor);
      else if (k + 1 < args.length) pastas.push(args[k += 1]);
      continue;
    }
    if (comPasta) {
      const n = [...a].findIndex((letra, i) => i > 0 && (letra === "t" || comValor.includes(`-${letra}`)));
      if (n < 0) continue;
      const valor = a.slice(n + 1) || args[k += 1];
      if (a[n] === "t" && valor !== undefined) pastas.push(valor);
      continue;
    }
    if (nome === "sed") {
      if (/^-[ef]/.test(a)) scriptPorOpcao = true;
      if (comValor.includes(a)) k += 1;
      continue;
    }
    const n = [...a].findIndex((letra, i) => i > 0 && comValor.includes(`-${letra}`));
    if (n > 0 && !a.slice(n + 1)) k += 1;
  }
  return { nome, args, pastas, posicionais, scriptPorOpcao };
}

/**
 * Alvos de escrita de um escritor conhecido (#580, D1), na ordem dos tokens. `cp`, `mv`, `ln` e
 * `install`: as pastas de `-t` e o ultimo posicional; `mv` remove a origem, entao todos os
 * posicionais. `sed`: os arquivos, so com `-i`. `dd`: o valor de `of=`. Os demais: todos os
 * posicionais. Comando que nao esta na lista devolve vazio.
 * @returns {Array<{comando: string, alvo: string}>}
 */
function alvosDeEscritor(toks) {
  const lido = lerEscritor(toks);
  if (!lido) return [];
  const { nome, args, pastas, posicionais, scriptPorOpcao } = lido;
  const com = (alvo) => ({ comando: nome, alvo });
  if (nome === "dd") return args.filter((a) => a.startsWith("of=")).map((a) => com(a.slice(3)));
  if (nome === "sed" && !args.some((a) => /^-[a-zA-Z]*i|^--in-place/.test(a))) return [];
  let alvos;
  if (nome === "mv") alvos = pastas.concat(posicionais);
  else if (ESCRITORES_COM_DESTINO.has(nome)) alvos = pastas.concat(posicionais.slice(-1));
  else if (nome === "sed") alvos = scriptPorOpcao ? posicionais : posicionais.slice(1);
  else alvos = posicionais;
  return alvos.map(com);
}

/** Tokens do segmento sem os redirecionamentos (operador e alvo). */
function semRedirecionamento(toks) {
  const saida = [];
  for (let i = 0; i < toks.length; i += 1) {
    const m = toks[i].q ? null : toks[i].v.match(OPERADOR_REDIRECT);
    if (!m) saida.push(toks[i]);
    else if (!m[2]) i += 1;
  }
  return saida;
}

/**
 * Copia ou mudanca para PASTA (`cp X.prw Fontes/`): o arquivo nasce la com o nome da origem. Devolve
 * `<pasta>/<nome da origem>`. O valor de `-t` e sempre pasta (`certo`). O ultimo posicional e pasta
 * quando existe como diretorio, termina em separador, a propria linha o cria (`criadas`: `mkdir -p
 * v1.2 && cp X.prw v1.2` cria a pasta depois deste hook), ou nao existe e nao tem extensao. Alvo `soExtensao`: serve so a trava de extensao
 * exclusiva, nunca ao julgamento de worktree.
 */
function nomeDentroDaPasta(base, destino, origens, certo, msys = (a) => a, criadas = new Set()) {
  if (!destino || /^[$`]/.test(destino)) return [];
  const pasta = path.resolve(base, msys(destino));
  // `mkdir -p a/b` cria `a` tambem.
  let ehPasta = certo || /[\\/]$/.test(destino) || [...criadas].some((c) => !/^\.\.|^[A-Za-z]:/.test(path.relative(pasta, c)));
  if (!ehPasta) { try { ehPasta = fs.statSync(pasta).isDirectory(); } catch { ehPasta = !path.extname(destino); } }
  if (!ehPasta) return [];
  return origens.map((o) => path.basename(o)).filter(Boolean).map((nome) => ({ dir: path.join(pasta, nome), soExtensao: true }));
}

/** Pastas que o segmento cria: `mkdir`, `install -d` e, no PowerShell, `mkdir`/`md`/`New-Item -ItemType Directory`. */
function pastasQueCria(toks, posCmd, ehPowerShell) {
  if (!ehPowerShell) {
    const lido = lerEscritor(semRedirecionamento(toks));
    if (!lido) return [];
    const cria = lido.nome === "mkdir" || (lido.nome === "install" && lido.args.some((a) => /^-[a-zA-Z]*d|^--d/.test(a)));
    return cria ? lido.posicionais : [];
  }
  const cmd = posCmd === null || posCmd === undefined ? null : indiceDoCmdletPS(toks, posCmd);
  if (cmd === null) return [];
  const nome = nomeDeCmdletPS(cmd.nome);
  const ehMkdir = /^(mkdir|md)$/.test(nome);
  if (!ehMkdir && !/^(new-item|ni)$/.test(nome)) return [];
  const caminhos = [];
  let filho = null;
  let tipo = "";
  for (let k = cmd.k + 1; k < toks.length; k += 1) {
    const lido = /^[-–—―]([A-Za-z]+)(?::(.*))?$/s.exec(toks[k].v);
    // Token citado so e parametro com dois-pontos, como em alvosDeCmdlet.
    const m = lido && (!toks[k].q || lido[2] !== undefined) ? lido : null;
    const param = m ? nomeDoParametro(m[1].toLowerCase(), "new-item") : "path";
    if (param === null || PARAMETROS_SEM_VALOR.includes(param)) continue;
    // `-Nome:valor` no mesmo token, `-Nome valor` no seguinte, ou o proprio token quando e posicional.
    let valor = m ? m[2] : undefined;
    if (!valor) {
      const arg = lerArgumentoPS(toks, m ? Math.min(k + 1, toks.length - 1) : k);
      valor = arg.t.v;
      k = arg.k;
    }
    if (PARAMETROS_DE_CAMINHO_PS.includes(param)) caminhos.push(...valor.split(",").filter(Boolean));
    else if (param === "name") filho = valor;
    else if (param === "itemtype") tipo = valor;
  }
  if (!ehMkdir && !/^(d|cont)/i.test(tipo)) return [];
  if (filho === null) return caminhos;
  return caminhos.length ? caminhos.map((p) => path.join(p, filho)) : [filho];
}

// Comandos que leem os argumentos como texto, padrao ou arquivo de leitura: nome de escritor entre
// eles nao executa. A lista e fechada de proposito: comando fora dela pode ser um lancador que a
// trava nao conhece (`setsid cp a b.prw`), e ai o nome segue valendo.
const COMANDOS_QUE_SO_LEEM = new Set([
  "grep", "egrep", "fgrep", "zgrep", "rg", "ag", "ack", "echo", "printf", "git", "gh", "find",
  "cat", "bat", "head", "tail", "less", "more", "wc", "ls", "dir", "tree", "file", "stat", "diff", "cmp", "comm",
  "sort", "uniq", "cut", "tr", "awk", "gawk", "jq", "basename", "dirname", "realpath", "test", "[", "[[",
  "which", "whereis", "type", "man", "help", "hash", "alias", "cd", "for", "case", "select", "export", "local", "declare", "readonly",
  "select-string", "sls", "write-output", "write-host", "get-content", "gc", "get-childitem", "gci", "get-command", "gcm", "test-path", "findstr",
]);

const ehClausulaDeExec = (t) => /^-(exec|ok)(dir)?$/.test(t.v);

/** Fim do comando que comeca em `p`: o `;` que fecha o `-exec` do `find`, ou o fim do segmento. */
function fimDoComandoEm(toks, p) {
  if (!toks.slice(0, p).some(ehClausulaDeExec)) return toks.length;
  const fim = toks.findIndex((t, j) => j > p && /^\\?;$/.test(t.v));
  return fim < 0 ? toks.length : fim;
}

/**
 * Indices de `toks` em que um nome de escritor vale como comando: a posicao de comando do segmento,
 * sem contar redirecionamento inicial (`2>/dev/null cp a b`), e o comando de cada `-exec` do `find`.
 * Comando que nao e escritor nem so le (`COMANDOS_QUE_SO_LEEM`) pode repassar o que vem depois:
 * todo nome de escritor dali em diante vale.
 */
function posicoesDeExecucao(toks) {
  const ehEscritor = (t) => ESCRITORES_COM_EXTENSAO.has(nomeDoComando(t));
  const daClausula = (lista) => {
    const cmd = posicaoDeComando(lista);
    if (cmd === null || cmd === undefined) return [];
    if (ehEscritor(lista[cmd])) return [lista[cmd]];
    const nome = nomeDoComando(lista[cmd]);
    if (!COMANDOS_QUE_SO_LEEM.has(nome)) return lista.slice(cmd).filter(ehEscritor);
    if (nome === "git") {
      // `git mv` grava como o `mv`; `submodule foreach` e `bisect run` repassam o comando.
      let k = cmd + 1;
      while (k < lista.length && lista[k].v.startsWith("-")) k += /^-[Cc]$/.test(lista[k].v) ? 2 : 1;
      return k < lista.length && /^(mv|submodule|bisect)$/.test(lista[k].v) ? lista.slice(k).filter(ehEscritor) : [];
    }
    if (nome !== "find") return [];
    return lista.flatMap((t, k) => (k > cmd && ehClausulaDeExec(t) ? daClausula(lista.slice(k + 1, fimDoComandoEm(lista, k + 1))) : []));
  };
  return daClausula(semRedirecionamento(toks).filter((t) => t.q || !/^[(){}]$/.test(t.v))).map((t) => toks.indexOf(t));
}

/** Pasta em que o `mv` de `git -C <dir> mv` roda; sem `-C` literal antes do verbo, a do segmento. */
function baseDoGit(toks, p, base, msys) {
  const g = toks.slice(0, p).findIndex((t) => nomeDoComando(t) === "git");
  for (let k = g + 1; g >= 0 && k < p && toks[k].v.startsWith("-"); k += /^-[Cc]$/.test(toks[k].v) ? 2 : 1) {
    if (toks[k].v === "-C" && k + 1 < p && !/[$`]/.test(toks[k + 1].v)) base = path.resolve(base, msys(toks[k + 1].v));
  }
  return base;
}

/** Tira do julgamento de extensao os alvos empurrados desde `antes`; o de worktree segue igual. */
function foraDaExtensao(alvos, antes) {
  for (const a of alvos.slice(antes)) a.naoExtensao = true;
}

const ESCRITORES_COM_EXTENSAO = new Set(["cp", "mv", "ln", "install", "sed", "tee", "dd", "touch"]);

/**
 * Todos os arquivos que um escritor do segmento grava, para a trava de extensao exclusiva (D5): a
 * coleta de `alvosBashEscrita` guarda um alvo por comando, que basta para saber em que repositorio
 * se escreve e nao para saber cada extensao (`tee a.txt b.prw`, `cp -t Fontes X.prw`). Tudo
 * `soExtensao`. Redirecionamento sai antes: ele ja e alvo por conta propria.
 */
function alvosSoExtensao(toks, base, msys = (a) => a, criadas = new Set()) {
  const limpos = semRedirecionamento(toks);
  const lido = lerEscritor(limpos);
  if (!lido || !ESCRITORES_COM_EXTENSAO.has(lido.nome)) return [];
  const { nome, pastas, posicionais } = lido;
  const comPasta = ESCRITORES_COM_DESTINO.has(nome);
  let escritos = alvosDeEscritor(limpos).map((a) => a.alvo);
  // A4: com `-t`, a ultima posicional de cp/ln/install e so origem. `mv` remove a origem e segue com tudo.
  if (comPasta && nome !== "mv" && pastas.length) escritos = pastas;
  const saida = escritos
    // Variavel no meio do caminho nao esconde a extensao (`Fontes/$f.prw`); a que abre o alvo e
    // barrada antes, porque ali nem a pasta se conhece.
    .filter((alvo) => alvo && !/^[$`]/.test(alvo))
    .map((alvo) => ({ dir: path.resolve(base, msys(alvo)), soExtensao: true }));
  if (!comPasta) return saida;
  if (pastas.length) for (const pasta of pastas) saida.push(...nomeDentroDaPasta(base, pasta, posicionais, true, msys));
  // Com duas origens ou mais, o destino so pode ser pasta.
  else saida.push(...nomeDentroDaPasta(base, posicionais[posicionais.length - 1], posicionais.slice(0, -1), posicionais.length > 2, msys, criadas));
  return saida;
}

/**
 * Alvos da rede (D1-D5): um `{dir: <principal>, incerto: true}` por segmento que cita
 * caminho do principal fora de leitura, ou que roda com cwd no principal. Vazio
 * quando o cwd nao e um worktree linkado.
 */
function alvosDaRede(comando, cwd, ehPowerShell, soVeredito = false) {
  const repo = principalDoWorktree(cwd);
  if (!repo) return [];
  // Isencao dos worktrees por PALAVRA de shell (revisao de seguranca): o caminho do worktree
  // citado numa palavra pode subir para o principal sem o literal `..` que a leitura por token ve.
  // A palavra respeita aspas e escape (`<W>/'a b'/...` e uma so). Perde a isencao quando tem
  // variavel, substituicao ou crase (`<W>/$D/f`); quando, sem aspas e escapes, cai no principal
  // fora dos worktrees (`"<W>"/../../f`, `<W>/.\./f`); ou, no Bash, quando tem chave que monta `..`
  // (`{<W>,y}/../f`, `<W>/.{.,}/f`, `{x,.}.`, `.{,}.`). `{1..3}`, `{a,b}.txt`, `f.{js,ts}`, `{cd,<W>}` seguem
  // isentos, e expansao em outra palavra da linha nao importa.
  const casa = os.homedir().replace(/\\/g, "/");
  const comCasa = (t) => t.replace(ATALHO_DE_HOME, (m, antes) => (antes !== undefined ? antes + casa : casa));
  const esc = ehPowerShell ? "`" : "\\";
  // Palavras do texto, com a fronteira so fora de aspas e de escape; cada uma com o texto cru
  // e o texto sem aspas nem escapes.
  const palavrasDe = (texto) => {
    const saida = [];
    let cru = "", limpo = "", aspa = null;
    const fecha = () => { if (cru) saida.push({ cru, limpo }); cru = ""; limpo = ""; };
    for (let i = 0; i < texto.length; i += 1) {
      const c = texto[i];
      if (c === esc && aspa !== "'" && i + 1 < texto.length) { cru += c + texto[i + 1]; if (texto[i + 1] !== "\n") limpo += texto[i + 1]; i += 1; continue; }
      if (aspa) { cru += c; if (c === aspa) aspa = null; else limpo += c; continue; }
      if (c === "'" || c === '"') { aspa = c; cru += c; continue; }
      if (/[\s;|&<>()]/.test(c)) { fecha(); continue; }
      cru += c; limpo += c;
    }
    fecha();
    return saida;
  };
  const sobeNaChave = (p0) => {
    const p = p0.replace(/\{-?\w+\.\.-?\w+(\.\.-?\d+)?\}/g, "{}");
    if (!/[{}]/.test(p)) return false;
    if (/\.\.|[{,]\.|\.[},]/.test(p)) return true;
    // Ponto antes e depois do MESMO grupo com alternativa vazia (`.{,}.`, `.{x,}.`, `.{{,},}.`).
    for (const m of p.matchAll(/\.\{((?:[^{}]|\{[^{}]*\})*)\}\./g)) if (/^,|,$|,,|\{,|,\}|\{\}/.test(m[1])) return true;
    return false;
  };
  // Atalho de home por shell. Bash: so `$HOME`, `${HOME}`, `$USERPROFILE`, `${USERPROFILE}`, com caixa exata e
  // chave fechada (`${HOME/x/y}` e substituicao, `$home` e outra variavel). PowerShell: `$env:`,
  // `${env:}`, `%USERPROFILE%` e `$HOME` em qualquer caixa.
  const CASA = ehPowerShell
    ? /(\$\{env:(?:USERPROFILE|HOME)\}|\$env:(?:USERPROFILE|HOME)\b|\$HOME\b|%USERPROFILE%)/i
    : /(\$\{HOME\}|\$HOME\b|\$\{USERPROFILE\}|\$USERPROFILE\b)/;
  const CASA_NO_INICIO = new RegExp("^(['\"]?)" + CASA.source + "(?=[\\\\/])", CASA.flags);
  const foraDosWorktrees = (n) => dentroDe(n, repo.principal) && !repo.worktrees.some((w) => dentroDe(n, w)) && !ehScratchpad(n);
  // `p.cru` e o texto ORIGINAL da palavra (o `$` de `$HOME` conta); `p.limpo` vem do texto com o
  // atalho de home expandido, so para achar e resolver o caminho `c`.
  // O atalho de home no INICIO da palavra (`$HOME/...`, `${env:USERPROFILE}\...`) nao conta como
  // expansao: o valor e o da casa. HOME redefinido na propria linha ja caiu antes, em
  // `casaRedefinida` (#561). No meio (`<W>/$HOME/f`) conta.
  const palavraQueSobe = (p, base, c) => {
    if (/[$`]/.test(p.cru.replace(CASA_NO_INICIO, (m, aspa) => aspa))) return true;
    // Com chave (Bash), cada alternativa da expansao conta, e mais a checagem da chave; expansao
    // que estoura falha fechado. Virgula fora de chave (`W,W` de trecho aninhado, lista do
    // PowerShell) separa caminhos: cada pedaco conta.
    // A palavra inteira e o trecho que comeca no caminho citado (`of="<W>"/../../f`: o prefixo
    // `of=` faria a palavra inteira virar caminho relativo).
    const i0 = p.limpo.indexOf(c);
    const i = i0 > 0 && !/[{},]/.test(p.limpo.slice(0, i0)) ? i0 : -1;
    let alternativas = i > 0 ? [p.limpo, p.limpo.slice(i)] : [p.limpo];
    if (!ehPowerShell && /[{}]/.test(p.limpo)) {
      if (sobeNaChave(p.limpo)) return true;
      alternativas = expandirChaves(p.limpo, "u".repeat(p.limpo.length));
      if (!alternativas) return true;
      if (i > 0) alternativas = alternativas.concat(expandirChaves(p.limpo.slice(i), "u".repeat(p.limpo.length - i)) || ["\0"]);
    }
    return alternativas.some((a) => a.split(",").some((x) => x && foraDosWorktrees(normalizaCaminho(x, base))));
  };
  const protegido = (c, base, texto = "") => {
    const n = normalizaCaminho(c, base);
    if (!dentroDe(n, repo.principal) || ehScratchpad(n)) return false;
    if (!repo.worktrees.some((w) => dentroDe(n, w))) return true;
    // Palavras do texto original; cada uma com o `limpo` do texto com atalho de home expandido.
    const palavras = palavrasDe(texto).map((p) => ({ cru: p.cru, limpo: palavrasDe(comCasa(p.cru)).map((x) => x.limpo).join(" ") || p.limpo }))
      .filter((p) => p.cru.includes(c) || p.limpo.includes(c));
    // Palavra nao achada: falha fechado, com a linha inteira no lugar da palavra.
    if (!palavras.length) return /[{}$`]/.test(texto);
    return palavras.some((p) => palavraQueSobe(p, base, c));
  };
  // O primeiro caminho que cai no principal (para a mensagem, D4), ou null. Caminho vazio achado
  // vira um rotulo, nunca "": a string vazia e falsa e a rede deixava de barrar (`echo x <>FileSystem::`,
  // 5a revisao). O veredito tem que ser o do `.some` da base.
  const primeiroProtegido = (lista, base, texto) => {
    const i = lista.findIndex((c) => protegido(c, base, texto));
    return i < 0 ? null : lista[i] || "(caminho vazio)";
  };
  const citaProtegido = (texto, base) => primeiroProtegido(caminhosCitados(texto, ehPowerShell), base, texto);
  // O alvo leva o motivo (#573 D4): `bloqueiaPelaRede` diz o que barrou.
  const alvo = (rede) => [{ dir: repo.principal, incerto: true, rede }];
  // #580 (D1): destino de redirecionamento que comeca com expansao barra em todo ramo da rede,
  // sem julgar o valor. So o Bash; o texto chega sem corpo de heredoc, que e dado.
  const destinoComExpansao = (texto) => {
    if (ehPowerShell) return null;
    for (const destino of destinosDeRedirecionamento(texto, false)) {
      if (ehDescarteDeSaida(destino, false)) continue;
      if (expansaoNoInicio(destino)) return destino;
    }
    return null;
  };
  // #580 (D1): alvo de escritor conhecido que comeca com expansao, no segmento, dentro de
  // substituicao (`$(...)`, crase) e dentro de `bash -c`/`sh -c`.
  const escritorComExpansao = (texto, profundidade = 0) => {
    if (ehPowerShell || profundidade > 4) return null;
    for (const seg of segmentosDaRede(texto, false)) {
      const toks = tokensComAspas(seg);
      const achado = alvosDeEscritor(toks).find((a) => expansaoNoInicio(a.alvo));
      if (achado) return achado;
      const pos = posicaoDeComando(toks);
      if (pos === null || pos === undefined) continue;
      const { interno, ilegivel } = desempacotarWrapperDeString(textoAPartir(toks, pos), { ferramenta: "Bash" });
      const dentro = interno !== null && !ilegivel ? escritorComExpansao(interno, profundidade + 1) : null;
      if (dentro) return dentro;
    }
    for (const corpo of corposDeSubstituicao(texto)) {
      const dentro = escritorComExpansao(corpo, profundidade + 1);
      if (dentro) return dentro;
    }
    return null;
  };
  const comExpansao = (texto) => {
    const destino = destinoComExpansao(texto);
    if (destino) {
      return `Destino de redirecionamento comeca com variavel: ${destino}\n` +
        `O gate nao julga o valor de variavel no destino. Saida: escreva o caminho literal\nno comando, ou grave o arquivo com a ferramenta Write.`;
    }
    const escrita = escritorComExpansao(texto);
    if (escrita) {
      return `Alvo de ${escrita.comando} comeca com variavel ou substituicao: ${escrita.alvo}\n` +
        `O gate nao julga o valor de variavel no caminho. Saida: escreva o caminho literal\nno comando, ou grave o arquivo com a ferramenta Write.`;
    }
    return null;
  };
  // Mesmo comprimento do comando: o corpo de heredoc que e dado vira espaco, e o segmento se acha
  // pela mesma posicao.
  const semHeredoc = ehPowerShell ? comando : mascaraHeredocsBash(comando);
  if (casaRedefinida(comando, ehPowerShell)) {
    // #573 (recuo da D2): o `cd -` segue barrado como antes, mas o agente le a causa e a saida.
    // So culpa o `cd -` quando ele e a causa: a linha reescrita como a saida manda (cada `cd -`
    // trocado pelo caminho do worktree) nao e barrada pela rede. `cd; cd -; echo $(date)` barra pelo
    // `cd` sozinho, e `HOME=<principal>; cd -` pelo caminho citado: a saida seria falsa.
    // `soVeredito` corta a recursao: a chamada de dentro so mede, nunca escolhe mensagem. A medida
    // so escolhe mensagem (os dois ramos barram), entao linha longa nao a paga: com `$(` o custo da
    // rede cresce com o quadrado dos caminhos citados, e cada `cd -` vira um (5a revisao).
    const HIFEN = /(^|[\s;&|(`{"'])((?:cd|pushd)[ \t]+)["']?-["']?(?=$|[\s;&|)}#<>"'])/g;
    const medivel = comando.length <= 2000 && (comando.match(HIFEN) || []).length <= 8;
    const comCaminho = medivel ? comando.replace(HIFEN, (_, a, b) => `${a}${b}${cwd}`) : comando;
    if (!soVeredito && !ehPowerShell && medivel && CD_MENOS.test(comando.replace(/["'\\]/g, "")) &&
        !alvosDaRede(comCaminho, cwd, false, true).length) {
      // #573 (D5): a mensagem nomeia so o que esta na linha.
      return alvo("A linha usa `cd -` (volta ao diretorio anterior) junto de " + causasDoCdMenos(comando).join(", ") +
        ":\no gate nao sabe para onde o `cd -` leva. Saida: troque o `cd -` pelo caminho\nabsoluto do diretorio (`cd /caminho/do/worktree`).");
    }
    return alvo("A linha redefine a casa (HOME/USERPROFILE), ou usa a casa (`~`, `$HOME`, `cd` sem destino)\njunto de execucao indireta (`$(`, `bash -c`, `source`): o gate nao sabe para onde o shell vai.");
  }
  // Segmentacao nao confiavel (D2): a linha inteira e um segmento so, e nada e leitura.
  // Bash com `\` + quebra: colar as linhas erra quando as contrabarras sao pares (`ls \\` + quebra +
  // `rm <P>/f`), e nao colar erra a continuacao; a linha toda vira um segmento so.
  const naoConfiavel = /\$\(|`|\$'|\\\r?\n/.test(comando) && !ehPowerShell
    || ehPowerShell && (desalinhaAMascara(comando) || /[\u2018-\u201e]/.test(comando) || /"[^"]*\$\(/.test(comando) || /@['"]/.test(comando));
  if (naoConfiavel) {
    // Continuacao (`\` + quebra): colada, o alvo da linha de baixo e argumento do comando; sem
    // colar, vira segmento sem comando. As duas leituras, porque contrabarras pares nao continuam.
    const expansao = comExpansao(semHeredoc.replace(/\\\r?\n/g, " ")) || comExpansao(semHeredoc);
    if (expansao) return alvo(expansao);
    const citado = citaProtegido(comando, cwd);
    return citado ? alvo(`A linha cita caminho que cai no checkout principal: ${citado}`) : [];
  }

  const segmentos = segmentosDaRede(comando, ehPowerShell);
  // Config do git ou do pager mexida em qualquer segmento da linha (revisao de seguranca).
  const configGitNaLinha = /(^|[\s;&|(])(export\s+)?(GIT_\w*|\w*PAGER)=|\$env:(GIT_|\w*PAGER)|\bgit\b[^;&|]*\sconfig\b/i.test(comando);
  const leitura = segmentos.map((seg) => segmentoDeLeitura(tokensComAspas(seg), seg, ehPowerShell, configGitNaLinha));
  // Pipeline com escritor (`Get-Item <P>/a | Set-Content -Value x`): o segmento de
  // leitura alimenta quem escreve, entao os caminhos dele tambem contam.
  const pipelineComEscritor = temForaDeAspas(comando, "|") && leitura.some((l) => !l);
  const estado = { atual: cwd, incerto: false, pilhaPushd: [] };
  let fimDoSegmento = 0;
  for (let i = 0; i < segmentos.length; i += 1) {
    const seg = segmentos[i];
    const mov = resolverMovedor(seg, estado, ehPowerShell);
    const base = mov.cwd;
    const toks = tokensComAspas(seg);
    // O segmento e um trecho contiguo do comando; o mesmo trecho em `semHeredoc` tira o corpo de heredoc.
    const ini = comando.indexOf(seg, fimDoSegmento);
    if (ini >= 0) fimDoSegmento = ini + seg.length;
    // #580 (D1): vale para o segmento de leitura, o de pipeline com escritor e o de fora de leitura.
    const expansao = comExpansao(ini >= 0 ? semHeredoc.slice(ini, ini + seg.length) : seg);
    if (expansao) return alvo(expansao);
    if (leitura[i] && !pipelineComEscritor) {
      // Leitura: conta o destino de redirecionamento e o que esta entre parenteses ou
      // chaves (`Get-Content (Remove-Item <P>/f)` roda o de dentro).
      for (const destino of destinosDeRedirecionamento(seg, ehPowerShell)) {
        if (ehDescarteDeSaida(destino, ehPowerShell)) continue;
        const caido = primeiroProtegido(caminhosCitados(destino, ehPowerShell).concat([destino.replace(/^FileSystem::/i, "")]), base, destino);
        // Mesmo veredito de antes; so a mensagem muda quando a causa e a variavel no inicio (D4).
        if (caido && !ehPowerShell && expansaoNoInicio(destino)) {
          return alvo(`Destino de redirecionamento comeca com variavel: ${destino}\n` +
            `O gate nao julga o valor de variavel no destino. Saida: escreva o caminho literal\nno comando, ou grave o arquivo com a ferramenta Write.`);
        }
        if (caido) return alvo(`Destino de redirecionamento cai no checkout principal, ou tem expansao que o gate nao resolve: ${caido}`);
      }
      // Na chamada .NET de leitura, o argumento entre parenteses e o proprio alvo da leitura.
      const aninhado = leitura[i] !== "net" && citaProtegido(trechosAninhados(seg), base);
      if (aninhado) return alvo(`Trecho entre parenteses ou chaves cita caminho do checkout principal: ${aninhado}`);
      continue;
    }
    // Fora de leitura: rodar com cwd no principal, ou citar caminho dele.
    if (!mov.incerto && protegido(base, base)) return alvo(`Segmento fora de leitura roda com cwd no checkout principal (${base}): ${seg.trim()}`);
    // Texto cru (as aspas delimitam o caminho: `('<P>'+'/f')`); em `git`/`gh`, os tokens sem a mensagem (D4).
    const semMensagem = semTextoDeMensagem(toks);
    const texto = semMensagem === toks ? seg : semMensagem.map((t) => t.v).join(" ");
    const citado = citaProtegido(texto, base);
    if (citado) return alvo(`Segmento fora de leitura cita caminho do checkout principal: ${citado}`);
  }
  return [];
}

// Agente do rainforest (D5): prefixo `rainforest-mind:` com qualquer nome, ou o nome nu dos quatro
// que a portaria reconhece. Outro prefixo (`protheus:...`) nao e deste plugin.
const AGENTES_DO_RAINFOREST_NU = new Set(["planejador", "executor", "revisor", "tester"]);
function agenteDoRainforest(tipo) {
  if (typeof tipo !== "string") return false;
  const i = tipo.indexOf(":");
  if (i !== -1) return tipo.slice(0, i) === "rainforest-mind";
  return AGENTES_DO_RAINFOREST_NU.has(tipo);
}

/**
 * Trava de extensao exclusiva (D5/D6): agente do rainforest nao grava arquivo de extensao listada
 * em `extensoes_exclusivas` de repositorio conduzido. Quem grava e o `escritor` do mapa, despachado
 * pelo nome. `lerAlvos` so e chamada quando ha mapa com extensao exclusiva.
 * Alvo sem extensao nao chama nada. `conducao.cjs` entra por require tardio, so se o
 * arquivo existir: ha baterias que copiam so parte dos hooks. Sai 2 na primeira barra.
 */
function barrarExtensaoExclusiva(lerAlvos) {
  const arqConducao = path.join(__dirname, "lib", "conducao.cjs");
  if (!fs.existsSync(arqConducao)) return;
  const { conducaoDe, extensoesExclusivasInstaladas } = require(arqConducao);
  // A2: sem extensao exclusiva em mapa nenhum instalado, nao ha o que barrar e nenhum processo abre.
  const exclusivasInstaladas = extensoesExclusivasInstaladas();
  if (exclusivasInstaladas.size === 0) return;
  // A2: estado do repositorio e conducao por raiz e extensao sao lidos uma vez, nao por alvo.
  const estados = new Map();
  const conducoes = new Map();
  for (const alvo of lerAlvos()) {
    if (typeof alvo.dir !== "string") continue;
    // No shell, `~` e `~/x` sao a pasta do usuario, e a coleta os resolve como pasta do cwd. Caminho de
    // Write/Edit nao passa pelo shell, e pasta `~` que existe no disco e ela mesma.
    const dir = alvo.literal ? alvo.dir
      : alvo.dir.replace(/^.*[\\/]~(?=[\\/]|$)/s, (pasta) => (fs.existsSync(pasta) ? pasta : os.homedir()));
    const ext = path.extname(dir).toLowerCase();
    if (!ext || !exclusivasInstaladas.has(ext)) continue;
    if (ehScratchpad(dir)) continue;
    // A raiz sai do disco: um git por repositorio, nao um por pasta citada.
    const achado = acharGitAcima(caminhoReal(dirDe(dir)));
    if (!achado) continue;
    if (!estados.has(achado.dir)) estados.set(achado.dir, estadoDoRepo(achado.dir));
    const estado = estados.get(achado.dir);
    if (!estado) continue;
    const chave = `${estado.toplevel}\u0000${ext}`;
    if (!conducoes.has(chave)) conducoes.set(chave, conducaoDe(estado.toplevel, { gravando: dir }));
    const conducao = conducoes.get(chave);
    if (!conducao) continue;
    const exclusivas = conducao.extensoes_exclusivas.map((x) => String(x).toLowerCase());
    if (!exclusivas.includes(ext)) continue;
    process.stderr.write(
      `BLOQUEADO pelo gate de worktree do rainforest-mind.\n\n` +
      `Arquivo ${ext} e de extensao exclusiva do territorio "${conducao.nome}" (repositorio conduzido pelo rainforest).\n` +
      `Alvo: ${dir}\n` +
      `Quem grava ${ext} e o escritor do mapa: ${conducao.escritor}.\n` +
      `Saida: despache ${conducao.escritor} pelo nome, com o briefing da tarefa. Agente do rainforest nao grava ${ext}.\n` +
      SAIDAS_DE_SUBAGENTE
    );
    process.exit(2);
  }
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0); // payload ilegivel nunca trava o trabalho do usuario
  }

  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);

  const cwdDoEvento = ev.cwd || process.cwd();
  // Toggle do setup: quem nao quer este gate num repositorio pode desliga-lo por
  // `.rainforest/config.json` do projeto, ou de vez no arquivo de dados. A leitura
  // mora em hooks/lib/config.cjs e falha para o lado de LIGAR - config ilegivel
  // nao pode virar trava desligada em silencio.
  try { if (!require("./lib/config.cjs").ligado("gate-worktree", { projeto: cwdDoEvento })) process.exit(0); } catch {}

  // AS DUAS SAIDAS DE EMERGENCIA SUBIRAM PARA CA em 2026-08-21, e a ordem e o ponto:
  // elas ficavam DEPOIS do `if (!ev.agent_id)`, entao a janela principal saia antes
  // de o toggle ser sequer lido. Enquanto o gate so barrava subagente isso nao tinha
  // efeito visivel; com a trava de sessao co-locada teria — `--desligar gate-worktree`
  // deixaria de desligar o unico ramo que barra a janela principal, que e o ramo em
  // que desligar mais importa. Saida de emergencia que so vale para metade das travas
  // do arquivo e saida quebrada.
  if (!ev.agent_id) {
    // A janela principal e livre em quase tudo — o gate existe para quem foi
    // despachado. A excecao mora aqui, e ela nao volta quando barra.
    gateDeSessaoColocada(ev, cwdDoEvento);
    process.exit(0);
  }

  const entrada = ev.tool_input || {};
  const nome = ev.tool_name;
  const cwd = cwdDoEvento;
  let alvos = [];
  // Alvos da trava de extensao exclusiva: os mesmos do Write/Edit; no shell, a leitura propria dela.
  let alvosDeExtensao = () => alvos;
  // #530 (D3/D5): comando que nao se consegue conferir (estouro de chaves, wrapper
  // fundo demais) barra como o ramo incerto de `procuraCLI`: so dentro de repo,
  // e o motivo vai ao stderr pela `bloqueia`.
  const barraSemConferir = (motivo) => {
    if (ehScratchpad(cwd)) return;
    const estadoAqui = estadoDoRepo(cwd);
    if (estadoAqui) bloqueia(motivo, estadoAqui.toplevel, `${ev.agent_type || "?"} (${ev.agent_id})`);
  };
  let motivo = null;

  if (FERRAMENTAS_DE_ESCRITA.has(nome)) {
    const alvo = entrada.file_path || entrada.notebook_path || null;
    if (alvo) { alvos = [{ dir: alvo, incerto: false, literal: true }]; motivo = `Escrita (${nome}) em ${alvo}`; }
  } else if ((nome === "Bash" || nome === "PowerShell") && typeof entrada.command === "string") {
    const ehPS = nome === "PowerShell";
    if (!ehPS) {
      // D14: corpo de heredoc analisado acima do teto barra antes de qualquer segmentacao.
      const tetoHeredoc = tetoDoAnalisado(entrada.command);
      if (tetoHeredoc.excede) {
        process.stderr.write("BLOQUEADO pelo gate de worktree do rainforest-mind.\n\n" + mensagemDoTeto(tetoHeredoc));
        process.exit(2);
      }
    }
    // #530 (D5): expansao de chaves que estoura o teto nao e conferida em nenhum
    // segmento. Barrar antes de qualquer outra conta, com o motivo no stderr.
    if (cwdPorSegmento(entrada.command, cwd, ehPS).some((s) => s.estouro)) {
      barraSemConferir("expansao de chaves grande demais para conferir");
    }
    // Rede de caminho do principal (#552): somada aos alvos da lista, no fim do ramo.
    const rede = alvosDaRede(entrada.command, cwd, ehPS);
    const verbo = verboNaLinha(entrada.command, VERBOS_QUE_MEXEM, nome);
    if (verbo === SUB_ANINHADO.verbo) barraSemConferir(MOTIVO_ANINHADO);
    // Escrita por redirecionamento ou cmdlet (D4, rodada 2): e checada TAMBEM na linha
    // com verbo git (`echo x > <P>/f && git commit`). Antes so rodava sem verbo, e a
    // linha com verbo passava batida.
    const escritaLida = alvosBashEscrita(entrada.command, cwd, ehPS);
    // #530 (D3/D5): `barrar` nao e destino de escrita, e sim "nao deu para conferir".
    const barrar = escritaLida.find((a) => a.tipo === "barrar");
    if (barrar) barraSemConferir(barrar.motivo);
    alvosDeExtensao = () => (/#|<</.test(entrada.command) ? alvosBashEscrita(entrada.command, cwd, ehPS, 0, new Set(), true) : escritaLida)
      .filter((a) => a.tipo !== "barrar" && !a.naoExtensao);
    const alvosEscrita = escritaLida.filter((a) => a.tipo !== "barrar" && !a.soExtensao).map((a) => ({ dir: a.dir, incerto: !!a.incerto }));
    if (verbo) {
      // `incerto` viaja junto (nao so como alvo extra em cwdInicial) — ver o
      // comentario em `alvosBash`.
      alvos = alvosBash(entrada.command, cwd, undefined, nome).map((a) => ({ dir: a.dir, incerto: !!a.incerto }));
      alvos = alvos.concat(alvosEscrita);
      // #573 (D5): linha com `cd -` recebe a saida dele tambem na camada de git.
      motivo = `Comando que mexe no estado do repo: git ${verbo}` + dicaDoCdMenos(entrada.command);
    } else {
      // Inspecionar redirecionamentos e ferramentas de escrita
      if (alvosEscrita.length > 0) {
        alvos = alvosEscrita;
        motivo = `Escrita via Bash (redirecionamento ou ferramenta)`;
      } else {
        // Procurar por CLI externa que escreve. H1 (rodada 5): cada CLI
        // achada tem o cwd do PROPRIO segmento (`cwdPorSegmento`), nao o cwd
        // FINAL da linha inteira (`resolverCwdEfetivo` antigo) — e o que
        // fecha `codex exec --yolo && cd <worktree>` rodado no principal: o
        // `codex` roda no principal, mas o cwd final (depois do `cd`) e o
        // worktree, e o gate liberava lendo o lugar errado. Mais de uma CLI
        // na mesma linha, cada uma com o seu proprio cwd — bloqueia na
        // PRIMEIRA que estiver fora de worktree (bloqueia() sai o processo).
        // #789 (D8): a busca da CLI e o mapa de cwd leem o MESMO texto, com o corpo de
        // heredoc que e dado mascarado (#737). O casamento e por indice de segmento,
        // entao nao ha reserva crua: um indice de um texto nao vale no outro.
        const textoDoMapa = ehPS ? entrada.command : mascaraHeredocsBash(entrada.command);
        const achadas = procuraCLI(textoDoMapa, CLIS_QUE_ESCREVEM, nome);
        if (achadas.length) {
          const porSegmento = cwdPorSegmento(textoDoMapa, cwd, ehPS);
          for (const achado of achadas) {
            const doSegmento = porSegmento[achado.indiceSegmento] || { cwd, incerto: true };
            const incerto = achado.incerto || doSegmento.incerto;
            if (incerto) {
              // `cd` que nao resolve (variavel, subshell, `cd -`), `popd`
              // sem `pushd`, ou conteudo dinamico de `eval`/`bash -c` podem
              // levar a QUALQUER diretorio ou rodar QUALQUER CLI, inclusive
              // no principal: bloqueia direto, sem passar pela classificacao
              // de worktree que dependeria do proprio cwd que nao da pra
              // confiar.
              if (!ehScratchpad(cwd)) {
                const estadoAqui = estadoDoRepo(cwd);
                if (estadoAqui) {
                  bloqueia(
                    achado.incerto
                      ? `Comando dinamico (eval/bash -c) com conteudo nao resolvivel — pode rodar CLI que escreve`
                      : `CLI que escreve (${achado.nome}) com cd nao resolvido — destino desconhecido`,
                    estadoAqui.toplevel,
                    `${ev.agent_type || "?"} (${ev.agent_id})`,
                    // #583 (D4): com o cwd num worktree, a mensagem diz o worktree, nao "diretorio principal".
                    null, estadoAqui.ehWorktree
                  );
                }
              }
            } else if (!ehScratchpad(doSegmento.cwd)) {
              const estado = estadoDoRepo(dirDe(doSegmento.cwd));
              if (estado && !estado.ehWorktree) {
                bloqueia(
                  `CLI que escreve (${achado.nome})`,
                  estado.toplevel,
                  `${ev.agent_type || "?"} (${ev.agent_id})`
                );
              }
            }
          }
        }
      }
    }
    if (rede.length) {
      if (!alvos.length) motivo = "Comando que cita caminho do checkout principal (fora de leitura)";
      alvos = alvos.concat(rede);
    }
  }

  if (agenteDoRainforest(ev.agent_type)) barrarExtensaoExclusiva(alvosDeExtensao);
  if (!alvos.length) process.exit(0);

  for (const { dir, incerto, rede } of alvos) {
    if (ehScratchpad(dir)) continue; // scratchpad da sessao: livre, ainda que seja repo git
    const estado = estadoDoRepo(dirDe(dir));
    if (!estado) continue;           // fora de repo git: livre
    // `incerto` (emenda auditor, rodada 5): `popd` sem `pushd` correspondente,
    // ou outro movedor que nao resolve, pode ter deixado o shell em QUALQUER
    // diretorio — inclusive um que E um worktree legitimo, mas nao e
    // necessariamente o de onde o comando de verdade rodou. Bloqueia direto,
    // sem confiar na classificacao de worktree — mesmo espirito do ramo de
    // CLI que ja faz isso para `cd`/subshell nao resolvidos.
    if (!incerto && estado.ehWorktree) continue; // worktree linkado: era pra ser isso mesmo
    // Alvo da rede (#573 D4): o cwd e worktree; diz o que barrou, nao "diretorio principal".
    if (rede) bloqueiaPelaRede(rede, estado.toplevel, `${ev.agent_type || "?"} (${ev.agent_id})`);
    const restauro = linhaDeRestauro(entrada.command || '', estado.toplevel, nome);
    bloqueia(motivo, estado.toplevel, `${ev.agent_type || "?"} (${ev.agent_id})`, restauro, estado.ehWorktree);
  }
  process.exit(0);
}

// #736 (D4): a leitura nova e a antiga do segmentador; barra se qualquer uma barrar.
require("./lib/duas-leituras.cjs").rodarComDuasLeituras(main);
