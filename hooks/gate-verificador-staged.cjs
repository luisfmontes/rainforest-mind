#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — barra arquivo STAGED com conteúdo rejeitado pelo verificador.
 * Protege contra: dados sensíveis, credenciais, ou violações definidas pelo projeto no conteúdo staged
 * Não protege contra: dados sensíveis no worktree que o comando não leva para o commit
 *
 * Incidente de 2026-09-12 (Issue #83): conteúdo sensível passou pelo gate de publicação
 * porque a ferramenta Write não foi invocada — o script invocou `fs.writeFileSync` diretamente,
 * que salta o PreToolUse de ferramentas de escrita. O gate de commit (gate-publicacao-destino.cjs)
 * pegou, mas varre CONTEÚDO INTEIRO. Este gate varre SÓ o STAGED, no ponto em que o
 * desenvolvedor ainda está no fluxo de staging/commit — feedback mais cedo, antes do
 * próximo `git commit`.
 *
 * ESCOPO, deliberadamente estreito:
 *   - Tool: Bash / PowerShell
 *   - Comando contém `git commit` — sem git commit, passa
 *   - Descobre verificador nesta ordem:
 *     (i) chave `"verificador-staged"` em `.rainforest/config.json` (string de comando)
 *     (ii) primeiro de: `scripts/check-personal-data.py`, `.cjs`, `.sh`, `.js`
 *     (iii) `scripts/conferir-publicacao.cjs` — chamado com `-` e conteúdo staged no stdin
 *   - Materializa conteúdo STAGED em pasta temporária preservando caminhos relativos
 *   - #868: lê também o que a MESMA linha ainda vai pôr no índice — `git add <caminho> && git
 *     commit`, `git commit -a`, `git commit <caminho>` —, do disco, porque o gate roda antes do
 *     comando. Se o caminho não dá para resolver (variável, `xargs`, `cd` incerto), confere todo
 *     arquivo modificado ou novo, e a mensagem manda separar o `add` do `commit`. Pasta que não dá
 *     para resolver confere todos os worktrees do repositório.
 *
 * Contra quem protege: o descuido de quem commita na forma normal. Fica fora quem esconde o
 * comando: `git add` dentro de script, de `eval "$X"` ou de string de outra linguagem, de
 * `find -exec` ou de atribuição do PowerShell (`$x = git add a`), arquivo
 * escrito pela própria linha do commit, e índice mexido por outro subcomando (`git mv`,
 * `git checkout -- x`, `git stash pop --index`).
 *   - Para (i) e (ii): chama verificador via shell com caminhos materializados como argumentos
 *   - Para (iii): chama com `-` (stdin) e conteúdo staged de cada arquivo
 *   - Exit ≠ 0 do verificador → gate sai 2 com mensagem + saída do verificador
 *
 * Saídas de emergência:
 *   - env RAINFOREST_GATE_OFF=1        → desliga na sessão inteira
 *   - `.rainforest/config.json`, chave `"gate-verificador-staged": false` → desliga
 *
 * Com `agent_id` no payload: não nomeia escotilhas (subagente não vê as variáveis).
 * Sem `agent_id`: nomeia as três.
 */

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { caminhoExecutavel, gitDeHook } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { temMarcadorNoConteudo } = require("./lib/marcador-dados.cjs");
const {
  cwdPorSegmento, segmentosComAspas, dialetoDoWrapper, normalizarMsys, semRedirecionamentos,
} = require("./lib/cwd-efetivo.cjs");
const {
  tokensComAspas, ehComando, posicaoDeComando, textoAPartir, desempacotarWrapperDeString,
} = require("./lib/tokens-comando.cjs");
const { mascararCorposDeHeredoc } = require("./lib/heredoc.cjs");

// Flags globais do git que consomem o token seguinte (`git -C <dir> add`).
const FLAG_COM_VALOR = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix",
]);
// Opções longas do `git commit` que consomem o token seguinte.
const LONGA_COM_VALOR = new Set([
  "--message", "--file", "--author", "--date", "--template", "--reuse-message",
  "--reedit-message", "--fixup", "--squash", "--trailer", "--cleanup",
]);
// Curtas do `git commit`: a que leva valor encerra o grupo (`-ma` é a mensagem "a").
const CURTA_COM_VALOR = "mFCct";
const CURTA_COM_VALOR_COLADO = "Su";
// Texto que o shell ainda troca antes de o git ver (o par `\"` só sobra de dentro de aspas duplas).
const NAO_RESOLVE = /[$`{]|^~|\\["\\]/;
// Arquivos fora do índice conferidos numa chamada: acima disso o hook passaria do prazo dele,
// e hook que estoura libera tudo.
const MAX_FORA_DO_INDICE = 1000;
// O Windows recusa linha de comando acima de 32 mil caracteres: o verificador roda em lotes.
const MAX_ARGUMENTOS = 20000;
// O padrão do Node é 1 MB: arquivo ou relatório do verificador acima disso passava sem conferência.
const MAX_SAIDA = 256 * 1024 * 1024;

function git(dir, args) {
  try {
    return execFileSync(caminhoExecutavel("git"), ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: MAX_SAIDA,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Descobre o verificador do repositório (raiz = toplevel do cwd do payload).
 * Retorna { tipo, caminho } ou null.
 */
function descobreVerificador(gitTop) {
  // (i) Chave em .rainforest/config.json
  const configPath = path.join(gitTop, ".rainforest", "config.json");
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (config["verificador-staged"] && typeof config["verificador-staged"] === "string") {
      return { tipo: "config", caminho: config["verificador-staged"] };
    }
  } catch {}

  // (ii) scripts/check-personal-data.*
  for (const ext of [".py", ".cjs", ".sh", ".js"]) {
    const caminho = path.join(gitTop, "scripts", `check-personal-data${ext}`);
    if (fs.existsSync(caminho)) {
      return { tipo: "script", caminho };
    }
  }

  // (iii) scripts/conferir-publicacao.cjs
  const conferir = path.join(gitTop, "scripts", "conferir-publicacao.cjs");
  if (fs.existsSync(conferir)) {
    return { tipo: "conferir", caminho: conferir };
  }

  return null;
}

/**
 * `git add`: os caminhos dele. `tudo` = a árvore inteira; `incerto` = não dá para saber quais.
 */
function leAdd(args) {
  const r = { caminhos: [], tudo: false, soRastreado: false, forca: false, incerto: false };
  let total = false;
  let soCaminho = false;
  for (const a of args) {
    if (soCaminho || !a.startsWith("-")) r.caminhos.push(a);
    else if (a === "--") soCaminho = true;
    else if (a.startsWith("--pathspec-from-file")) r.incerto = true;
    else {
      // Cada letra do grupo vale sozinha: em `-Af` o arquivo ignorado também entra. O git aceita a opção longa abreviada.
      if (/^--a|^-[A-Za-z]*A/.test(a)) total = true;
      if (/^--u|^-[A-Za-z]*u/.test(a)) { total = true; r.soRastreado = true; }
      if (/^--f|^-[A-Za-z]*f/.test(a)) r.forca = true;
    }
  }
  if (r.caminhos.length === 0) {
    if (total) r.tudo = true;
    else r.incerto = true; // `xargs git add`: os caminhos vêm de fora da linha
  }
  return r;
}

/** `git commit`: o `-a` e os caminhos levam o disco para o commit; null quando só vale o índice. */
function leCommit(args) {
  const r = { caminhos: [], tudo: false, soRastreado: true, forca: false, incerto: false };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--") { r.caminhos.push(...args.slice(i + 1)); break; }
    if (!a.startsWith("-") || a === "-") r.caminhos.push(a);
    else if (a === "--all") r.tudo = true; // abreviada (`--al`), o git recusa por ambígua
    else if (a.startsWith("--pathspec-from-file")) r.incerto = true;
    else if (LONGA_COM_VALOR.has(a)) i += 1;
    else if (!a.startsWith("--")) {
      for (let k = 1; k < a.length; k += 1) {
        if (a[k] === "a") r.tudo = true;
        if (CURTA_COM_VALOR_COLADO.includes(a[k])) break;
        if (CURTA_COM_VALOR.includes(a[k])) { if (k === a.length - 1) i += 1; break; }
      }
    }
  }
  return r.tudo || r.incerto || r.caminhos.length > 0 ? r : null;
}

/**
 * Tokens sem o operador de redirecionamento e o destino dele (`2>&1` não tem destino). Olha o texto
 * cru: em `-m \<wip\>` o sinal é escapado, e tirar a mensagem faria dela a opção seguinte.
 */
function semTokensDeRedirecionamento(toks, texto) {
  const saida = [];
  for (let i = 0; i < toks.length; i += 1) {
    const cru = texto.slice(toks[i].ini, toks[i].fim);
    const m = /^(?:\d+|&)?(?:>\||>>?|<<?<?)(?:&(?:\d+|-)?)?/.exec(cru);
    if (!m) saida.push(toks[i]);
    else if (m[0] === cru && !/&(?:\d+|-)$/.test(m[0])) i += 1;
  }
  return saida;
}

/** { sub, args, dirs } do segmento, com todos os `-C` na ordem, ou null se não é git. */
function analisaGit(toks, pos) {
  if (pos === null || !ehComando(toks[pos], "git", true)) return null;
  const resto = toks.slice(pos + 1).map((t) => t.v);
  const dirs = [];
  let i = 0;
  while (i < resto.length && resto[i].startsWith("-")) {
    if (resto[i] === "-C" && resto[i + 1] !== undefined) dirs.push(resto[i + 1]);
    i += FLAG_COM_VALOR.has(resto[i]) ? 2 : 1;
  }
  return i < resto.length ? { sub: resto[i], args: resto.slice(i + 1), dirs } : null;
}

/**
 * O que a linha leva do disco para os commits dela: lista de { dir, ...leAdd/leCommit }. Um
 * `git add` depois do último commit não entra. `dir` null = a pasta não se resolve.
 */
function leituraDaLinha(cmd, cwd, ferramenta) {
  const mascarado = mascararCorposDeHeredoc(cmd);
  const doCommit = [];
  let pendentes = [];
  const percorre = (texto, base, dialeto) => {
    const ehPowerShell = dialeto === "powershell";
    const opcoes = { dialeto, ferramentaPowerShell: ehPowerShell };
    const segs = segmentosComAspas(texto, ehPowerShell, opcoes);
    const cwds = cwdPorSegmento(texto, base || cwd, ehPowerShell, opcoes);
    segs.forEach((seg, idx) => {
      const toks = tokensComAspas(seg);
      const pos = posicaoDeComando(toks);
      if (pos === null) return;
      const c = cwds[idx] || { incerto: true };
      let dir = base === null || c.incerto ? null : c.cwdDoShell || c.cwd;
      // A leitura do git tira os redirecionamentos (`> /dev/null` não é caminho) e, no bash, a
      // contrabarra (`meu\ arquivo`); o desempacotador de wrapper precisa do segmento cru.
      // Quem tira o redirecionamento não entende `\"` (`-m "x \"a -> b\"" -a`), então com contrabarra
      // no segmento vale também o que se lê tirando o redirecionamento depois de separar as palavras.
      const textos = [semRedirecionamentos(seg)];
      if (!ehPowerShell && seg.includes("\\") && textos[0] !== seg) textos.push(seg);
      const lidos = textos.map((texto) => {
        const toksGit = semTokensDeRedirecionamento(tokensComAspas(texto, { contrabarra: !ehPowerShell }), texto);
        return analisaGit(toksGit, posicaoDeComando(toksGit));
      }).filter(Boolean);
      const g = lidos[0];
      if (!g) {
        const { interno, ilegivel } = desempacotarWrapperDeString(textoAPartir(toks, pos), { ferramenta });
        if (typeof interno !== "string") {
          // Wrapper que não se abre, com git na linha: pode levar qualquer arquivo de qualquer worktree.
          // O ignorado só entra na conta se houver cara de `--force`: listar todos passaria do teto.
          const doGit = ilegivel ? seg.slice(seg.search(/\bgit\b/) >>> 0) : "";
          const add = doGit.search(/\b(?:add|stage)\b/);
          const commit = /\bcommit\b/.test(doGit);
          if (add < 0 && !commit) return;
          const forca = add >= 0 && /[\s"'`](?:--f|-[A-Za-z]*f)/.test(doGit.slice(add));
          pendentes.push({ dir: null, caminhos: [], tudo: false, soRastreado: false, forca, incerto: true });
          if (commit) { doCommit.push(...pendentes); pendentes = []; }
          return;
        }
        percorre(interno, ilegivel ? null : dir, dialetoDoWrapper(toks[pos].v, dialeto));
        return;
      }
      for (const d of g.dirs) {
        if (dir !== null) dir = NAO_RESOLVE.test(d) ? null : path.resolve(dir, normalizarMsys(d));
      }
      // No PowerShell `a.txt,b.txt` chega ao git como dois caminhos.
      const comVirgula = (r) => (r && ehPowerShell && r.caminhos.some((c) => c.includes(",")) ? { ...r, incerto: true } : r);
      for (const { sub, args } of lidos) {
        if (sub === "add" || sub === "stage") pendentes.push({ dir, ...comVirgula(leAdd(args)) });
        if (sub === "commit") {
          const direto = comVirgula(leCommit(args));
          // Sem `add` nem `-a`, fica só a pasta: diz de qual worktree é o índice que vai para o commit.
          doCommit.push(...pendentes, direto ? { dir, ...direto } : { dir, soIndice: true });
          pendentes = [];
        }
      }
    });
  };
  percorre(mascarado, cwd, ferramenta === "PowerShell" ? "powershell" : "bash");
  return doCommit;
}

const semBarra = (p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
const pastaComum = (dir) => {
  const r = git(dir, ["rev-parse", "--git-common-dir"]);
  return r === null ? null : semBarra(path.resolve(dir, r));
};

/** Topos de todos os worktrees do repositório, menos os que já sumiram do disco. null = o git falhou. */
function toposDoRepo(gitTop) {
  const saida = git(gitTop, ["worktree", "list", "--porcelain"]);
  if (saida === null) return null;
  const topos = saida.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
  return [gitTop, ...topos.filter((t) => semBarra(t) !== semBarra(gitTop) && fs.existsSync(t))];
}

/**
 * Agrupa a leitura por worktree: Map(topo -> Set de nomes). O topo da sessão está sempre
 * lá; outro worktree do MESMO repositório entra com o verificador da sessão; repositório alheio
 * fica fora, porque conferi-lo seria rodar um script dele antes de alguém aprovar. Pasta que não
 * se resolve (`cd "$WT"`) põe todos os worktrees na conferência: o commit pode ser em qualquer um.
 * null = o git não listou os arquivos de algum deles.
 */
function agrupaPorWorktree(gitTop, itens) {
  const porTopo = new Map([[gitTop, new Set()]]);
  const topos = new Map();
  const topoDe = (dir) => {
    if (!topos.has(dir)) {
      let t = git(dir, ["rev-parse", "--show-toplevel"]);
      if (t !== null && semBarra(t) === semBarra(gitTop)) t = gitTop;
      else if (t !== null && pastaComum(t) !== pastaComum(gitTop)) t = null;
      topos.set(dir, t);
    }
    return topos.get(dir);
  };
  // null = o git falhou, que é diferente de "nenhum arquivo".
  const lista = (dir, item, filtro) => {
    const ignora = item.forca ? [] : ["--exclude-standard"];
    const saidas = [gitDeHook(dir, ["diff", "--name-only", "--diff-filter=ACMRT", "--no-relative", "-z", ...filtro])];
    if (!item.soRastreado) saidas.push(gitDeHook(dir, ["ls-files", "-o", "--full-name", "-z", ...ignora, ...filtro]));
    return saidas.includes(null) ? null : saidas.join("").split("\0").filter(Boolean);
  };
  const trata = (topo, item) => {
    if (!porTopo.has(topo)) porTopo.set(topo, new Set());
    if (item.soIndice) return true;
    const certo = item.dir !== null && !item.incerto && !item.caminhos.some((c) => NAO_RESOLVE.test(c));
    let nomes = null;
    if (certo) {
      nomes = item.tudo ? lista(topo, item, [])
        : lista(item.dir, item, ["--", ...item.caminhos.map((c) => normalizarMsys(c))]);
    }
    // Caminho que o git recusa (fora do repositório, por exemplo) derruba a lista: confere tudo.
    if (nomes === null) nomes = lista(topo, item, []);
    if (nomes === null) return false;
    for (const nome of nomes) porTopo.get(topo).add(nome);
    return true;
  };
  const unicos = new Map(itens.map((item) => [JSON.stringify(item), item]));
  for (const item of unicos.values()) {
    const topos = item.dir === null ? toposDoRepo(gitTop) : [topoDe(item.dir)].filter((t) => t !== null);
    if (topos === null) return null;
    for (const topo of topos) if (!trata(topo, item)) return null;
  }
  return porTopo;
}

/**
 * Materializa em pasta temporária, preservando caminhos relativos, o conteúdo STAGED; com `doDisco`,
 * o conteúdo no disco desses arquivos, que a linha ainda vai pôr no índice.
 * Retorna { pasta, arquivos } onde arquivos = ["rel/path1", "rel/path2", ...]
 */
function materializa(gitTop, doDisco = null) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "rfm-staged-"));
  const arquivos = [];

  try {
    // Lista arquivos staged. Com `-z` o nome com acento vem cru; citado, o `git show` não o acha
    // e o arquivo passava sem conferência.
    const staged = doDisco ? "" : git(gitTop, ["diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z"]);
    if (staged === null) throw new Error("o git não listou os arquivos do índice");
    const nomes = doDisco ? [...doDisco] : staged.split("\0").filter(Boolean);
    if (nomes.length === 0) return { pasta, arquivos };

    // Em merge, MERGE_HEAD resolve; usado para não reexaminar conteúdo que a
    // outra ponta do merge já publicou (Issue #275) — o gate media o texto
    // que passa por ele, não a mudança que o autor do commit fez.
    const emMerge = git(gitTop, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]) !== null;

    for (const nome of nomes) {
      const caminhoTemp = path.join(pasta, nome);

      const conteudo = doDisco ? leDoDisco(gitTop, nome) : git(gitTop, ["show", `:${nome}`]);
      if (conteudo === null) {
        // Submódulo não tem conteúdo no índice, e no disco null já é "não é arquivo comum".
        if (doDisco || (git(gitTop, ["ls-files", "-s", "--", `:(top,literal)${nome}`]) || "").startsWith("160000 ")) continue;
        throw new Error(`o git não leu ${nome} do índice`);
      }

      // Já publicado (idêntico a HEAD ou, em merge, a MERGE_HEAD): não é
      // conteúdo que o autor do commit escreveu, não materializa nem entra
      // em `arquivos`.
      const conteudoHead = git(gitTop, ["show", `HEAD:${nome}`]);
      const conteudoMergeHead = emMerge ? git(gitTop, ["show", `MERGE_HEAD:${nome}`]) : null;
      const jaPublicado =
        (conteudoHead !== null && conteudoHead === conteudo) ||
        (conteudoMergeHead !== null && conteudoMergeHead === conteudo);
      if (jaPublicado) continue;

      // Marcador de dados-de-exemplo (só nas 5 primeiras linhas do conteúdo
      // STAGED): dispensa este arquivo da conferência, mesma regra do gate
      // de publicação (hooks/lib/marcador-dados.cjs, Issue #293).
      if (temMarcadorNoConteudo(conteudo)) continue;

      // Cria diretório pai se necessário
      const dir = path.dirname(caminhoTemp);
      fs.mkdirSync(dir, { recursive: true });

      fs.writeFileSync(caminhoTemp, conteudo, "utf8");
      arquivos.push(nome);
    }
  } catch (e) {
    try { fs.rmSync(pasta, { recursive: true }); } catch {}
    throw e;
  }

  return { pasta, arquivos };
}

/** Conteúdo do disco, no mesmo formato de `git()`. null para o que não é arquivo comum ou já sumiu. */
function leDoDisco(gitTop, nome) {
  const caminho = path.join(gitTop, nome);
  const info = fs.lstatSync(caminho, { throwIfNoEntry: false });
  if (info && info.isSymbolicLink()) return fs.readlinkSync(caminho); // o git grava o destino do link
  return info && info.isFile() ? fs.readFileSync(caminho, "utf8").trim() : null;
}

/**
 * Exit do verificador. Sem exit (saída acima do limite, processo morto) ele não terminou, e isso
 * reprova. Interpretador que não existe na máquina continua liberando: não há o que rodar.
 */
function exitDe(resultado) {
  if (resultado.error && resultado.error.code === "ENOENT") return 0;
  return resultado.status === null ? 127 : resultado.status;
}
const erroDe = (resultado) => (resultado.error ? `${resultado.error.message}\n` : "") + (resultado.stderr || "");

/**
 * Chama o verificador (tipo "config" ou "script") com caminhos materializados como argumentos.
 */
function chamaVerificadorComArgumentos(verificador, pastaTemp, arquivos, gitTop) {
  let resultado = { status: 0, stdout: "", stderr: "" };
  for (let i = 0; i < arquivos.length && resultado.status === 0;) {
    const lote = [];
    for (let tamanho = 0; i < arquivos.length && (lote.length === 0 || tamanho + arquivos[i].length < MAX_ARGUMENTOS); i += 1) {
      lote.push(arquivos[i]);
      tamanho += arquivos[i].length + 3;
    }
    resultado = chamaVerificadorNoLote(verificador, pastaTemp, lote, gitTop);
  }
  return resultado;
}

function chamaVerificadorNoLote(verificador, pastaTemp, arquivos, gitTop) {
  const { spawnSync } = require("node:child_process");
  const args = arquivos.slice();

  // Detecta o tipo de comando e executa apropriadamente
  let cmd = verificador.caminho;
  let cmdArgs = [];

  // Se o comando é uma string de shell (ex: "bash scripts/verifica.sh"), desdobra
  // e resolve caminhos relativos contra gitTop
  if (verificador.tipo === "config" && cmd.includes(" ")) {
    const partes = cmd.trim().split(/\s+/);
    const executor = partes[0];  // ex: "bash"
    const script = partes.slice(1).join(" ");  // ex: "scripts/verifica.sh"

    // Se script é caminho relativo, torna absoluto
    let scriptAbsoluto = script;
    if (!path.isAbsolute(script) && !script.startsWith("~")) {
      scriptAbsoluto = path.join(gitTop, script);
    }

    cmd = executor;
    cmdArgs = [scriptAbsoluto, ...args];
  } else if (verificador.tipo === "script") {
    // Para scripts descobertos (type: "script"), o caminho é absoluto
    // Detecta extensão para saber como executar
    if (cmd.endsWith(".py")) {
      // Python script - tentar com python3 diretamente
      cmd = "python3";
      cmdArgs = [verificador.caminho, ...args];
    } else if (cmd.endsWith(".cjs") || cmd.endsWith(".js")) {
      // JavaScript
      cmd = process.execPath;
      cmdArgs = [verificador.caminho, ...args];
    } else {
      // Script bash/sh - chamar com bash
      cmd = "bash";
      cmdArgs = [verificador.caminho, ...args];
    }
  }

  try {
    const env = Object.assign({}, process.env);

    const resultado = spawnSync(cmd, cmdArgs, {
      cwd: pastaTemp,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: env,
      maxBuffer: MAX_SAIDA,
    });

    return { status: exitDe(resultado), stdout: resultado.stdout || "", stderr: erroDe(resultado) };
  } catch (e) {
    return { status: 127, stdout: "", stderr: e.message };
  }
}

/**
 * Chama conferir-publicacao.cjs com stdin contendo cada arquivo staged.
 */
function chamaConferirPublicacao(verificador, pastaTemp, arquivos) {
  let statusGeral = 0;
  let stdoutGeral = "";
  let stderrGeral = "";

  for (const arquivo of arquivos) {
    const conteudo = fs.readFileSync(path.join(pastaTemp, arquivo), "utf8");
    if (!conteudo) continue;

    try {
      const resultado = spawnSync(process.execPath, [verificador.caminho, "-", "--json"], {
        input: conteudo,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: MAX_SAIDA,
      });

      if (exitDe(resultado)) {
        statusGeral = exitDe(resultado);
        stdoutGeral += resultado.stdout || "";
        stderrGeral += erroDe(resultado);
      }
    } catch (e) {
      statusGeral = 127;
      stderrGeral += e.message + "\n";
    }
  }

  return { status: statusGeral, stdout: stdoutGeral, stderr: stderrGeral };
}

/**
 * Extrai do payload o subcomando git se houver `git commit`.
 */
function contemGitCommit(cmd) {
  return /\bgit\s+(?:(?:-[A-Za-z]\s+\S+|--[a-z-]+(?:=\S+)?|-[A-Za-z]+)\s+)*commit(?=\s|$)/.test(cmd);
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0);
  }

  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);

  const cwdDoEvento = ev.cwd || process.cwd();

  // Toggle do setup
  try {
    if (!require("./lib/config.cjs").ligado("gate-verificador-staged", { projeto: cwdDoEvento })) {
      process.exit(0);
    }
  } catch {}

  // Só roda em Bash/PowerShell
  if (ev.tool_name !== "Bash" && ev.tool_name !== "PowerShell") process.exit(0);

  // Só roda se o comando contém `git commit`
  const cmd = (ev.tool_input || {}).command;
  if (typeof cmd !== "string" || !contemGitCommit(cmd)) process.exit(0);

  // Descobre a raiz do repositório
  let gitTop = git(cwdDoEvento, ["rev-parse", "--show-toplevel"]);
  if (!gitTop) process.exit(0);

  // Normaliza gitTop também, pois git pode retornar caminho MSYS

  // Descobre verificador
  const verificador = descobreVerificador(gitTop);
  if (!verificador) process.exit(0);

  // #868: o que a linha ainda vai levar do disco para o commit. Linha que a leitura não
  // entende conta como caminho não resolvido, que confere tudo o que está fora do índice.
  let itens;
  try {
    itens = leituraDaLinha(cmd, cwdDoEvento, ev.tool_name);
  } catch {
    itens = [{ dir: null, caminhos: [], incerto: true }];
  }
  let porTopo = null;
  try { porTopo = agrupaPorWorktree(gitTop, itens); } catch { /* lista que não saiu barra, adiante */ }

  const semLeitura = porTopo === null;
  const doDisco = semLeitura ? 0 : [...porTopo.values()].reduce((soma, mapa) => soma + mapa.size, 0);
  let naoRodou = semLeitura || doDisco > MAX_FORA_DO_INDICE;
  let resultado = { status: 0, stdout: "", stderr: "" };
  if (semLeitura) resultado = { status: 1, stderr: "", stdout: "O git não listou os arquivos fora do índice." };
  if (doDisco > MAX_FORA_DO_INDICE) {
    resultado = {
      status: 1, stderr: "",
      stdout: `${doDisco} arquivos fora do índice na linha do commit; o gate confere até ${MAX_FORA_DO_INDICE}.`,
    };
  }
  // Índice e disco em pastas separadas: o mesmo arquivo pode estar nos dois, com o mesmo caminho.
  const lotes = naoRodou ? [] : [...porTopo].flatMap(([topo, nomes]) => [[topo, null], [topo, nomes]]);
  let origem = "";
  for (const [topo, nomes] of lotes) {
    let pastaTemp = null;
    try {
      const { pasta, arquivos } = materializa(topo, nomes);
      pastaTemp = pasta;

      // Sem arquivo nao ha o que verificar. Nao e process.exit aqui: ele nao
      // roda o finally e a pasta rfm-staged-* ficaria orfa (achado do revisar,
      // 2026-09-12).
      if (arquivos.length === 0) continue;
      resultado = verificador.tipo === "conferir"
        ? chamaConferirPublicacao(verificador, pastaTemp, arquivos)
        : chamaVerificadorComArgumentos(verificador, pastaTemp, arquivos, gitTop);
    } catch (e) {
      // Exceção solta sairia 1, que o harness lê como liberado.
      naoRodou = true;
      resultado = { status: 1, stdout: "", stderr: `Não deu para copiar os arquivos: ${e.message}` };
    } finally {
      // Limpa pasta temporária
      if (pastaTemp) {
        try { fs.rmSync(pastaTemp, { recursive: true }); } catch {}
      }
    }
    origem = `${nomes ? "disco" : "índice"} de ${topo}`;
    if (resultado.status !== 0) break;
  }

  // Se verificador reprovou (linha para mutação)
  if (resultado.status !== 0) {
    const ehSubagente = Boolean(ev.agent_id);
    const escotilhas = [];
    if (!ehSubagente) {
      escotilhas.push(
        "\nSaídas de emergência:",
        "  - RAINFOREST_GATE_OFF=1 (env var da sessão);",
        "  - chave \"gate-verificador-staged\": false em .rainforest/config.json."
      );
    } else {
      escotilhas.push(
        "\nPARE e reporte isto para a janela principal — ela decide como seguir."
      );
    }

    const msg =
      `BLOQUEADO pelo gate de verificador staged do rainforest-mind.\n\n` +
      (naoRodou
        ? "O verificador não chegou a rodar: o gate não conseguiu ler tudo o que a linha leva para o commit.\n\n"
        : "Arquivo(s) do commit contêm conteúdo rejeitado pelo verificador.\n\n") +
      (doDisco > 0 || semLeitura
        ? "A linha põe arquivo no índice e commita de uma vez, então o gate leu também o disco. Se o " +
          "arquivo apontado não faz parte deste commit, ou já foi consertado no disco, separe: " +
          "`git add <caminho>` num comando e `git commit` no seguinte.\n\n"
        : "") +
      (itens.some((i) => i.dir === null) || semLeitura
        ? "A pasta do commit não está escrita por extenso, então o gate conferiu todos os worktrees do " +
          "repositório. Escreva o caminho dela no lugar da variável.\n\n"
        : "") +
      `Verificador: ${verificador.caminho}\n` +
      (origem ? `Versão lida: ${origem}\n` : "") +
      (naoRodou ? "\n" : `Exit code: ${resultado.status}\n\nSaída do verificador:\n`) +
      `${resultado.stdout || resultado.stderr || "(sem saída)"}\n` +
      escotilhas.join("\n");

    process.stderr.write(msg);
    process.exit(2);
  }

  process.exit(0);
}

if (require.main === module) main();
