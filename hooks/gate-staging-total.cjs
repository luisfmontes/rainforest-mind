#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — barra staging em massa (`git add -A`, `git commit -am`) em
 * working tree compartilhado por varias sessoes.
 * Protege contra: git add -A / git add . / git commit -a (staging em massa)
 * Não protege contra: git add por caminho específico
 *
 * Por que existe, com data: em 2026-08-09, numa unica sessao, `git add -A`
 * levou junto trabalho de outra janela DUAS vezes.
 *
 *   1. Varreu `sessoes.json` e tres logs do vigia para o controle de versao —
 *      arquivos gerados, que ninguem quis versionar.
 *   2. Varreu `relatorios/2026-08-09-relato-de-agente-vs-evidencia.md`, escrito
 *      por outra sessao a pedido do usuario, para dentro da branch
 *      `skill-em-ingles`. Se a branch tivesse sido descartada — que era o plano
 *      dela — o relatorio teria sumido junto. Nao sumiu por sorte.
 *
 * O diagnostico que importa: a sessao que escreveu o arquivo nao errou nada.
 * Ela escreveu e deixou la, que e o comportamento de qualquer editor. Quem
 * errou foi a janela que varreu, e a regra "nao use add -A" ja era obvia para
 * ela — eu sabia, e digitei assim mesmo, duas vezes na mesma noite. Texto nao
 * alcanca esse modo de falha. Exit code alcanca.
 *
 * NAO adianta consertar na origem. Um `/feedback` que commitasse na hora teria
 * commitado na `skill-em-ingles` do mesmo jeito, porque o working tree e
 * compartilhado e era a MINHA janela que tinha trocado a branch. O conserto so
 * funciona no lado de quem faz o staging.
 *
 * REGRA, uma so: nada entra no index sem caminho explicito.
 *   git add -A | --all | . | ./ | :/ | * | -u | --update   -> barrado
 *   git commit -a | -am | --all                            -> barrado
 *   git add <caminho> ...                                  -> passa
 *
 * `-u`/`commit -a` entram na lista por coerencia, nao por incidente: `commit -a`
 * e literalmente `add -u` + commit, e nesta repo outra sessao mexe em arquivo
 * RASTREADO o tempo todo (ideias.jsonl, SKILL.md). Bloquear um e liberar o
 * outro seria uma regra que nao se explica.
 *
 * ESCOPO, de proposito estreito:
 *   - vale para a janela principal TAMBEM — e o oposto do gate-worktree, e de
 *     proposito: os dois incidentes foram na janela principal;
 *   - worktree linkado passa livre. La so escreve o agente dono do worktree,
 *     entao nao ha trabalho alheio para varrer, e e onde subagente commita;
 *   - fora de repo git, passa.
 *
 * A mensagem de bloqueio nao so recusa: ela roda `git status --porcelain` e
 * mostra O QUE seria varrido, com o `git add` por caminho ja montado. Trava que
 * so diz "nao" vira trava desligada.
 *
 * Saidas de emergencia, as mesmas do gate-worktree e nomeadas na mensagem:
 *   - env RAINFOREST_GATE_OFF=1  -> desliga na sessao inteira;
 *   - chave do config do projeto -> desliga naquele repo.
 * O arquivo `.rainforest-gate-off` deixou de ser lido (#417).
 */

const fs = require("node:fs");
const path = require("node:path");
const { gitDeHook } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { cwdPorSegmento, segmentosComAspas, dialetoDoWrapper, emLeituraAntiga, normalizarMsys } = require("./lib/cwd-efetivo.cjs");
const {
  tokensComAspas, ehComando, posicaoDeComando, textoAPartir, desempacotarWrapperDeString,
} = require("./lib/tokens-comando.cjs");
const {
  mascararCorposDeHeredoc, tetoDoAnalisado, mensagemDoTeto, posicoesDeOperadorHeredoc, corpoDeHeredoc, classificarDestinoDoHeredoc,
} = require("./lib/heredoc.cjs");

// Flags globais do git que consomem o token seguinte (`git -C <dir> add`).
const FLAG_COM_VALOR = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix",
]);
// Pathspecs que significam "o repo inteiro".
const CAMINHO_TOTAL = new Set([".", "./", ":/", "*", "-A", "--all", "-u", "--update"]);
const PATHSPEC_TOTAL = new Set([".", "./", ":/", "*"]);

/**
 * `cru` preserva o espaco a esquerda. Nao e preciosismo: o porcelain usa duas
 * COLUNAS de status, e arquivo modificado-nao-staged sai como ' M arquivo'. Um
 * .trim() come esse espaco na PRIMEIRA linha so, e o slice(3) devolve o caminho
 * sem a primeira letra — 'ideias.jsonl' virou 'deias.jsonl' no repo real, em
 * 2026-08-09, com a bateria toda verde: a caixa de areia tinha um '??' na
 * primeira linha, que nao tem espaco a esquerda e nao expunha o defeito.
 */
function git(dir, args, { cru = false } = {}) {
  const s = gitDeHook(dir, args);
  if (s === null) return null;
  return cru ? s.replace(/\r?\n+$/, "") : s.trim();
}

/**
 * Segmenta a linha de comando em invocacoes independentes.
 *
 * Delega para `segmentosComAspas` (H1, rodada 5, lote 3): precisa ser a
 * MESMA segmentacao que `cwdPorSegmento` usa, senao o indice do segmento
 * onde `git add`/`commit` casou não bate com o indice do cwd resolvido —
 * cada um cortaria a linha num lugar diferente perto de `;`/`&&` dentro de
 * aspas. Antes era `cmd.split(/\|\||&&|[;|\n]/)`, sem respeitar aspas.
 */
function segmentos(cmd, ehPowerShell, opcoes = {}) {
  return segmentosComAspas(cmd, ehPowerShell, opcoes);
}

/**
 * Acha a POSICAO DE COMANDO do segmento (pulando `env -C X`, `env NOME=v`,
 * `sudo -u x`, `nice -n 5`, `timeout 5`, `nohup`, `command`, `exec`, `time`,
 * `xargs`, ...) via `posicaoDeComando`/`tokensComAspas` de
 * `hooks/lib/tokens-comando.cjs` — o mesmo modulo que `gate-worktree.cjs` e
 * `cwd-efetivo.cjs` ja usam. `null` se o comando ali nao e `git`.
 *
 * M1 (auditor, 5a revisao, 2026-09-03): o tokenizador antigo desta funcao so
 * pulava `PREFIXO_NEUTRO` como token UNICO, entao `env -C . git add -A` ou
 * `sudo -u x git add -A` paravam na flag do wrapper (`toks[i] !== "git"`) e o
 * `git add -A` passava sem checagem — o incidente de 2026-08-09 que este gate
 * existe para impedir.
 *
 * A partir da posicao de comando, o restante do segmento preserva todos os
 * tokens: aspas mudam agrupamento, nao a semantica de `git add "-A"`. Valores
 * de opcoes que nao podem virar flags sao tratados em `motivoDe`.
 */
function analisaGit(toksComAspas) {
  const pos = posicaoDeComando(toksComAspas);
  // `true`: `pos` VEM de `posicaoDeComando`, entao `"git" add -A` conta
  // (rodada 20, lote 3, achado do auditor na 18a revisao).
  if (pos === null || !ehComando(toksComAspas[pos], "git", true)) return null;
  const resto = toksComAspas.slice(pos + 1).map((t) => t.v);

  let i = 0;
  const dirs = []; // todos os `-C`, na ordem: cada um parte do anterior (#860)
  const opcoes = {}; // `--git-dir` e `--work-tree`: vale o último de cada
  while (i < resto.length && resto[i].startsWith("-")) {
    if (resto[i] === "-C" && resto[i + 1]) dirs.push(normalizarMsys(resto[i + 1]));
    const m = /^(--git-dir|--work-tree)(?:=([\s\S]*))?$/.exec(resto[i]);
    if (m) opcoes[m[1]] = normalizarMsys((m[2] === undefined ? resto[i + 1] : m[2]) || "");
    i += FLAG_COM_VALOR.has(resto[i]) && !resto[i].includes("=") ? 2 : 1;
  }
  if (i >= resto.length) return null;
  return { sub: resto[i], args: resto.slice(i + 1), dirs, gitDir: opcoes["--git-dir"], workTree: opcoes["--work-tree"] };
}

/** `core.bare = true` no config da pasta do git. */
function ehBare(pasta) {
  try { return /^[ \t]*bare[ \t]*=[ \t]*true[ \t]*\r?$/im.test(fs.readFileSync(path.join(pasta, "config"), "utf8")); } catch { return false; }
}

/**
 * #887: as outras pastas que `--git-dir` e `--work-tree` fazem o git usar, na forma de `dirs`. O relativo parte do
 * último `-C`, venha a opção antes ou depois dele. `X/.git` se julga por X. Com variável, não se resolve.
 */
function dirsDeOpcao({ dirs = [], gitDir, workTree }) {
  const resolve = (v) => v && !/[$`]/.test(v) && (path.isAbsolute(v) || !dirs.some((d) => /[$`]/.test(d)));
  const outras = [];
  if (resolve(workTree)) outras.push([...dirs, workTree]);
  if (resolve(gitDir)) {
    const pasta = path.normalize(gitDir).replace(/(?<=[^\\/:])[\\/]+$/, "");
    if (/^\.git$/i.test(path.basename(pasta))) outras.push([...dirs, path.dirname(pasta)]);
    // `<principal>/.git/worktrees/x` é o índice de um worktree linkado.
    // Repo bare (`--git-dir=dots.git --work-tree=home`) não tem checkout principal.
    else if (!fs.existsSync(path.resolve(...dirs, pasta, "commondir")) && !ehBare(path.resolve(...dirs, pasta))) outras.push([...dirs, pasta]);
  }
  return outras;
}

// #887: a linha em que a pilha do `pushd` se lê com certeza: começa por `cd`, `pushd`, `popd` e git simples, com
// palavras literais, ligados por `;` ou quebra de linha. Depois de `&&` só cabe o `popd -n`, que não muda a pasta.
const PALAVRA_LITERAL = "(?:\"[^\"$`\\\\\\n]*\"|'[^'\\n]*'|[\\w./:@=+,~-]+)";
const GIT_SIMPLES = "git(?:[ \\t]+-C[ \\t]+" + PALAVRA_LITERAL + ")*[ \\t]+(?:add|commit|status)";
const SEM_SAIDA = "(?:[ \\t]+(?:[12]?>[ \\t]*/dev/null|2>&1))*[ \\t]*";
// `cd` sem pasta vai para o HOME, e não se resolve.
const CD_COM_PASTA = "cd(?=(?:[ \\t]+-[\\w-]+)*[ \\t]+(?![-~])" + PALAVRA_LITERAL + "(?:[\\s;&]|$))";
const MOVE_OU_GIT = "(?:" + CD_COM_PASTA + "|pushd|popd|" + GIT_SIMPLES + ")(?:[ \\t]+" + PALAVRA_LITERAL + ")*" + SEM_SAIDA;
const PILHA_CERTA = new RegExp("^\\s*(?:" + MOVE_OU_GIT + "[;\\n]\\s*)*(?:" + MOVE_OU_GIT + "&&\\s*)?" +
  "(?:popd[ \\t]+-n(?:[ \\t]+[-+]{1,2}\\d+)?" + SEM_SAIDA + "(?:;|\\n|&&|$))?");
// Comando a comando: uma regex só, que ande até o `-n`, fica quadrática em `popd popd popd…`.
const temPopdSemMover = (texto) => texto.split(/[;|&\n]/).some((c) => {
  const onde = c.search(/\bpopd[ \t]/);
  return onde >= 0 && /-n\b/.test(c.slice(onde));
});
/**
 * `cwdPorSegmento` com a pilha como o bash a trata. `popd -n` não muda a pasta, e a leitura de sempre o lê como
 * mudança: na linha de `PILHA_CERTA`, sem outra mudança de pasta depois, vale só esta. Nas outras formas ela é uma
 * leitura a mais (`exata`): com a pilha vazia o `popd -n` falha, e `popd -n && cd <worktree>` não sai do lugar.
 */
function pastasPorSegmento(texto, cwd, ehPowerShell, opcoes, exata) {
  const certa = () => temPopdSemMover(texto) && !/pushd|popd|\bcd\b/.test(texto.slice(PILHA_CERTA.exec(texto)[0].length));
  return cwdPorSegmento(texto, cwd, ehPowerShell, { ...opcoes, pilhaExata: exata || certa() });
}

/**
 * `analisaGit` mais o desempacotamento de wrapper de STRING (T2, rodada 11,
 * lote 3, 2026-09-04): `Invoke-Expression "git add -A"`/`iex "..."`,
 * `eval "..."`, `bash -c "..."`/primos, `pwsh -Command "..."`, `cmd /c "..."`
 * escondem o `git` de verdade DENTRO de uma string, que `analisaGit` sozinho
 * nao ve (opera em TOKENS do segmento, e o comando de verdade e so um token
 * citado). Reprocessa recursivamente (o conteudo desempacotado pode ele
 * mesmo ter varios segmentos encadeados, e pode ele mesmo ser outro
 * wrapper).
 *
 * Conteudo ILEGIVEL (`$(`, crase, variavel) devolve `{ incerto: true }` —
 * nao da pra saber se esconde `git add -A`/`commit -a`; mesma postura
 * conservadora que `cwdPorSegmento` ja usa para `cd` que nao resolve.
 * `null` quando o segmento nao e git nem wrapper nenhum.
 *
 * P3 (auditor, 11a revisao, rodada 13, lote 3, 2026-09-04): o desempacotamento
 * rodava sobre `segTexto` CRU (posicao 0), nunca a partir da POSICAO DE
 * COMANDO — `timeout 5 bash -c "git add -A"`/`env -C . bash -c "git add -A"`
 * atravessavam com exit 0, porque `desempacotarWrapperDeString("timeout 5
 * bash -c ...")` nao reconhece `timeout` como wrapper de string (ele e
 * wrapper de PREFIXO, tratado por `posicaoDeComando`). Agora calcula a
 * posicao de comando primeiro e desempacota a partir dela — `textoAPartir`
 * reconstroi so o texto dali pra frente, sem o prefixo que ja foi
 * consumido — para o desempacotador enxergar `bash -c "..."` como tal.
 */

// `posicoesDeOperadorHeredoc`, `EXECUTAM_ARQUIVO`,
// `alvoDoRedirecionamentoEhExecutadoDepois` e `mascararCorposDeHeredoc`
// moraram aqui ate a Issue #263 (zerar-issues-5, tarefa 2); mudaram para
// `hooks/lib/heredoc.cjs` (importada acima) para `gate-mensagem-commit.cjs`
// poder reusar a mesma mascara sem duplicar a logica.

// #736 (D3): `dialeto` e o do texto do segmento (o da ferramenta no topo, o do
// wrapper no texto desempacotado), e segmenta o interno com o dialeto do wrapper.
// Revisao 9: o inicio de cada segmento no texto era recalculado do zero a cada segmento
// (quadratico: 4.500 linhas `(x). a` levavam 4,3 s; 14.000, 43 s). Fica guardado por `segs`.
const inicioDosSegmentos = new WeakMap();
function inicioDoSegmento(texto, segs, idx) {
  let c = inicioDosSegmentos.get(segs);
  if (!c || c.texto !== texto) { c = { texto, de: [0] }; inicioDosSegmentos.set(segs, c); }
  while (c.de.length <= idx) {
    const k = c.de.length - 1;
    const t = String(segs[k]).trim();
    const p = texto.indexOf(t, c.de[k]);
    c.de.push(p !== -1 ? p + t.length : c.de[k]);
  }
  return c.de[idx];
}

// Revisao 9: o regex `/\bcase\b[\s\S]*\bin\b[\s\S]*\besac\b/` era cubico num texto com `case in`
// repetido e sem `esac` (57 s com 24 KB). Mesma pergunta, em tres buscas lineares: o primeiro
// `case`, o primeiro `in` depois dele e algum `esac` depois desse.
function temCaseComEsac(texto) {
  const c = /\bcase\b/.exec(texto);
  if (!c) return false;
  const reIn = /\bin\b/g;
  reIn.lastIndex = c.index + 4;
  const i = reIn.exec(texto);
  if (!i) return false;
  const reEsac = /\besac\b/g;
  reEsac.lastIndex = i.index + 2;
  return reEsac.test(texto);
}

/**
 * #790 (D7): o `.` so e `source` em posicao de comando. O segmento que comeca por
 * `.` nao e lido como `source` quando o `.` nao tem argumento (`.` sozinho e
 * erro no bash) ou quando ele vem colado a um `)` (prosa: `(x). A tabela`; no bash,
 * `(x). A` e erro de sintaxe). Medido em 2026-12-10: 79 dos 104 bloqueios novos da
 * inversao da mascara eram essas duas formas. O `source` nao ganha a excecao.
 * Segmento que nao se acha no texto conta como posicao de comando (falha fechada).
 */
function ehPontoForaDePosicaoDeComando(texto, segs, idx) {
  const seg = String(segs[idx]);
  const corpo = seg.trim();
  if (corpo !== "." && !/^\.\s/.test(corpo)) return false;
  if (corpo === ".") return true;
  const de = inicioDoSegmento(texto, segs, idx);
  const pos = texto.indexOf(corpo, de);
  if (pos === -1) return false;
  // So o `)` colado ao `.` (`(x). A`), e nunca com `case ... in ... esac` no texto:
  // `a). t.sh` depois de um padrao de `case` e posicao de comando. A palavra `case` em
  // prosa (`In this case the value in`) nao basta: sem `esac` o bash nao executa o `case`.
  if (temCaseComEsac(texto)) return false;
  if (!(pos > 0 && texto[pos - 1] === ")")) return false;
  return parenteseDeProsa(texto, pos - 1);
}

// O `(` que casa com o `)` de `fim` abre um parentese de prosa: nao e `$(`, `<(`, `>(` nem
// extglob (`$(true). t.sh` vira `. t.sh` no bash), e o miolo nao tem aspa, crase, contrabarra,
// quebra de linha, `$`, `{`, `}` nem `#`, que poderiam esconder um `(` ou `)` do casamento
// (`$(echo ${x#(}). t.sh`). Na duvida, falso.
// Revisao 10: a varredura para tras a cada `). ` era quadratica com parenteses aninhados
// (`a ( a ( ... x ). a ). a`: 47 s com 98 KB). O casamento e feito numa passada so por texto,
// com pilha, e guarda a ultima posicao de caractere que invalida a prosa. Mesma resposta da
// varredura: o `(` que casa com o `)` de `fim`, sem caractere invalido entre os dois.
const RUINS_NA_PROSA = "\n\r\"'`\\${}#";
let casamentoDeProsa = { texto: null, par: null, ultimoRuim: null };
function parenteseDeProsa(texto, fim) {
  if (casamentoDeProsa.texto !== texto) {
    const par = new Int32Array(texto.length).fill(-1);
    const ultimoRuim = new Int32Array(texto.length);
    const pilha = [];
    let ruim = -1;
    for (let k = 0; k < texto.length; k += 1) {
      const c = texto[k];
      if (RUINS_NA_PROSA.includes(c)) ruim = k;
      ultimoRuim[k] = ruim;
      if (c === "(") pilha.push(k);
      else if (c === ")" && pilha.length > 0) par[k] = pilha.pop();
    }
    casamentoDeProsa = { texto, par, ultimoRuim };
  }
  const abre = casamentoDeProsa.par[fim];
  if (abre === undefined || abre < 0) return false;
  if (casamentoDeProsa.ultimoRuim[fim] >= abre) return false;
  return abre === 0 || !/[$<>@!*+?=(]/.test(texto[abre - 1]);
}

// Palavras depois das quais o bash ainda espera um comando.
const ANTES_DE_COMANDO = new Set(["{", "}", "then", "do", "else", "elif", "if", "while", "until", "!", "time"]);

/**
 * #855: no bash, `{` e `}` so agrupam quando sao uma palavra sozinha no lugar do comando. Em
 * `git add {x} -A` e `git add x} -A` eles sao texto, e o segmentador partia o comando ali. Devolve
 * `texto` com a chave de argumento trocada por `_` (mesmo comprimento). E uma leitura a mais: a
 * original continua valendo.
 */
function semChaveDeArgumento(texto) {
  if (!/[{}]/.test(texto)) return texto;
  const saida = texto.split("");
  let palavra = "";
  let chaves = [];
  let lugarDeComando = true;
  let faltaONome = false;
  let aspa = null;
  let emCrase = false;
  let cifrao = -2; // posicao do `$` que ainda pode abrir `$'...'`: nem escapado, nem o segundo de `$$`
  const fecha = (separador) => {
    if (palavra !== "") {
      const agrupa = lugarDeComando && (palavra === "{" || palavra === "}");
      if (!agrupa) for (const k of chaves) saida[k] = "_";
      // `function f {` e `coproc f {`: o grupo vem depois do nome.
      const nomeia = lugarDeComando && (palavra === "function" || palavra === "coproc");
      lugarDeComando = nomeia || faltaONome || (lugarDeComando && ANTES_DE_COMANDO.has(palavra));
      faltaONome = nomeia;
    }
    if (separador) { lugarDeComando = true; faltaONome = false; }
    palavra = "";
    chaves = [];
  };
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspa) {
      if (c === "\\" && aspa !== "'") i += 1;
      else if (c === aspa[aspa.length - 1]) aspa = null;
      continue;
    }
    if (c === "\\") { if (texto[i + 1] !== "\n") palavra += "\\"; i += 1; continue; }
    if (c === "`") emCrase = !emCrase;
    if (c === "$") cifrao = cifrao === i - 1 ? -2 : i;
    // Em comentario a aspa nao abre nada (`# don't`), e em `$'...'` a contrabarra escapa a aspa.
    // Dentro de crase o comentario acaba na crase que fecha.
    if (c === "#" && palavra === "") {
      while (i + 1 < texto.length && texto[i + 1] !== "\n" && !(emCrase && texto[i + 1] === "`")) i += 1;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c === "'" && cifrao === i - 1 ? "$'" : c; palavra += c; continue; }
    if (/[;|&()\n]/.test(c)) { fecha(true); continue; }
    if (/\s/.test(c)) { fecha(false); continue; }
    if (c === "{" || c === "}") chaves.push(i);
    // So importa se a palavra e uma das reservadas: guardar a palavra inteira nao serve para nada.
    if (palavra.length < 9) palavra += c;
  }
  fecha(true);
  return saida.join("");
}

/**
 * Os git que podem barrar neste segmento, um de cada vez: `bash -c "cd <worktree> && git add -A; cd <principal>;
 * git add -A"` leva dois, e cada um roda numa pasta (#860).
 */
function* analisaSegmentoGit(segTexto, ferramenta, dialeto = ferramenta === "PowerShell" ? "powershell" : "bash") {
  const g = analisaGit(tokensComAspas(segTexto));
  if (g) { yield g; return; }
  const toks = tokensComAspas(segTexto);
  const pos = posicaoDeComando(toks);
  if (pos === null) return;
  const { interno, ilegivel } = desempacotarWrapperDeString(textoAPartir(toks, pos), { ferramenta });
  if (ilegivel) { yield { incerto: true }; return; }
  if (interno !== null) {
    const dInterno = dialetoDoWrapper(toks[pos].v, dialeto);
    const leituras = new Set([interno, dInterno === "bash" ? semChaveDeArgumento(interno) : interno]);
    for (const leitura of leituras) {
      const ps = dInterno === "powershell" && !emLeituraAntiga();
      const segs = segmentosComAspas(leitura, ps, { dialeto: dInterno });
      const cwds = new Map();
      // `dentro`: onde o git esta em cada string desempacotada, para o `cd` de la contar (#860).
      const cwdDe = (daqui, idx, exata = false) => {
        const chave = `${exata}|${daqui}`;
        if (!cwds.has(chave)) cwds.set(chave, pastasPorSegmento(leitura, daqui, ps, { dialeto: dInterno }, exata));
        return cwds.get(chave)[idx];
      };
      for (let idx = 0; idx < segs.length; idx += 1) {
        for (const r of analisaSegmentoGit(segs[idx], ferramenta, dInterno)) {
          if (r.incerto || motivoDe(r)) yield { ...r, dentro: [{ cwdDe, idx }, ...(r.dentro || [])] };
        }
      }
    }
  }
}

/** `-am` contem a curta `a`; `--amend` nao e curta e nao conta. */
function temCurta(args, letra) {
  return args.some((t) => /^-[A-Za-z]+$/.test(t) && t.slice(1).includes(letra));
}

/** Valores de -m/--message não são opções de staging, mesmo quando começam com `-`. */
function opcoesSemValoresDeMensagem(args) {
  const opcoes = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") break;
    if (arg === "-m" || arg === "--message") {
      if (i + 1 < args.length) i += 1;
      continue;
    }
    if (/^-m(?:.|$)/.test(arg) || arg.startsWith("--message=")) continue;
    opcoes.push(arg);
  }
  return opcoes;
}

/** Motivo do bloqueio, ou null se o segmento e inofensivo. */
function motivoDe(g) {
  if (g.sub === "add") {
    const delimitador = g.args.indexOf("--");
    const opcoes = delimitador === -1 ? g.args : g.args.slice(0, delimitador);
    const pathspecs = delimitador === -1 ? [] : g.args.slice(delimitador + 1);
    const total = opcoes.find((a) => CAMINHO_TOTAL.has(a)) ||
      pathspecs.find((a) => PATHSPEC_TOTAL.has(a));
    if (total) return `git add ${total}`;
    if (temCurta(opcoes, "A")) return "git add -A (em flag combinada)";
    if (temCurta(opcoes, "u")) return "git add -u (em flag combinada)";
    return null;
  }
  if (g.sub === "commit") {
    const opcoes = opcoesSemValoresDeMensagem(g.args);
    if (opcoes.includes("--all")) return "git commit --all";
    if (temCurta(opcoes, "a")) return "git commit -a";
    return null;
  }
  return null;
}

/**
 * O que o comando pegaria agora, e o `git add` por caminho ja pronto.
 *
 * `-uall` nao e detalhe: sem ele o git COLAPSA diretorio nao rastreado numa
 * linha so (`?? relatorios/`) e a mensagem esconde justamente o arquivo que
 * seria varrido — que e a unica informacao pela qual ela existe. A primeira
 * versao saiu assim e a bateria pegou.
 */
function oQueSeriaVarrido(dir) {
  const saida = git(dir, ["status", "--porcelain", "-uall"], { cru: true });
  if (!saida) return "";
  const linhas = saida.split("\n").filter(Boolean);
  // Rename vem como `R  antigo -> novo`; o caminho que interessa e o novo.
  const caminhos = linhas.map((l) => {
    const cru = l.slice(3);
    return (cru.includes(" -> ") ? cru.split(" -> ").pop() : cru).replace(/^"|"$/g, "");
  });
  const mostra = linhas.slice(0, 15).map((l) => `  ${l}`).join("\n");
  const corte = linhas.length > 15 ? `\n  ... e mais ${linhas.length - 15}` : "";
  const pronto = caminhos.slice(0, 15).map((c) => `"${c}"`).join(" ");
  return (
    `\nO que o comando pegaria AGORA (git status --porcelain):\n${mostra}${corte}\n` +
    `\nSe for tudo seu, o comando por caminho ja esta pronto:\n  git add ${pronto}\n`
  );
}

function bloqueia(motivo, dir, quem, segmento) {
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
  const ehSubagente = quem && !/principal/i.test(String(quem));
  const saidas = ehSubagente
    ? `PARE e reporte isto para a janela principal — ela decide como seguir.\n` +
      `NAO crie arquivo nem variavel para desativar esta trava: a decisao nao e sua,\n` +
      `e desativa-la para si mesmo e o contorno que esta trava existe para impedir.\n`
    : `Quem decide seguir sem isolamento e voce, e tem duas saidas:\n` +
      `  - node scripts/setup.cjs --desligar gate-staging --escopo projeto (preferida);\n` +
      `  - RAINFOREST_GATE_OFF=1 no ambiente da sessao (desliga na sessao inteira).\n`;

  process.stderr.write(
    `BLOQUEADO pelo gate de staging total do rainforest-mind.\n\n` +
    `Comando: ${motivo}\n` +
    `Segmento: ${segmento}\n` +
    `Repo: ${dir}\n` +
    `Quem: ${quem}\n\n` +
    `Varias sessoes podem trabalhar no MESMO working tree. Staging em massa nao\n` +
    `distingue o seu trabalho do da janela do lado — pode varrer log, estado ou\n` +
    `relatorio de outra sessao junto com o seu.\n` +
    `${oQueSeriaVarrido(dir)}` +
    `\nAdicione por caminho. Se algum arquivo acima nao e seu, ele nao entra — e vale\n` +
    `perguntar de quem e antes de commitar.\n\n` +
    saidas
  );
  process.exit(2);
}

/** Nome longo demais ou sem permissao faz o `statSync` lancar, e hook que quebra libera. */
function existePasta(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

/**
 * O disco basta para dizer que `dir` nao barra: pasta que nao existe, fora de repo ou em worktree linkado.
 * Na duvida (rede, caminho que nao e do sistema, `GIT_DIR` no ambiente) devolve false e quem decide e o git.
 */
function livreSemGit(dir) {
  const doSistema = process.platform === "win32" ? /^[A-Za-z]:[\\/]/ : /^\//;
  if (process.env.GIT_DIR || !doSistema.test(dir)) return false;
  let pasta = path.resolve(dir);
  // O Windows abre `repo.`, `repo ` e `repo::$INDEX_ALLOCATION` como `repo`; o realpath nao.
  if (process.platform === "win32") {
    const [unidade, ...nomes] = pasta.split("\\");
    pasta = [unidade, ...nomes.map((n) => n.replace(/:.*$/, "").replace(/[. ]+$/, ""))].join("\\");
  }
  try { pasta = fs.realpathSync.native(pasta); } catch (e) { return e.code === "ENOENT"; }
  if (!doSistema.test(pasta)) return false;
  for (;;) {
    const ponto = path.join(pasta, ".git");
    try {
      if (!fs.statSync(ponto).isFile()) return false;
      return /^gitdir: .*[\\/]worktrees[\\/]/.test(fs.readFileSync(ponto, "utf8"));
    } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return false; }
    if (fs.existsSync(path.join(pasta, "HEAD")) && fs.existsSync(path.join(pasta, "objects"))) return false;
    const acima = path.dirname(pasta);
    if (acima === pasta) return true;
    pasta = acima;
  }
}

/** Quantos alvos o gate pergunta ao git numa chamada. O que o disco responde (`livreSemGit`) nao conta. */
const MAX_ALVOS = 10;
let avisouTeto = false;

/** Raiz do repositorio de `dir`, ou null quando o staging em massa ali nao barra. */
function raizQueBarra(dir) {
  const gitDir = git(dir, ["rev-parse", "--git-dir"]);
  if (gitDir === null) {
    // Fora de repo git o comando falha sozinho. Mas se o git nao respondeu por
    // ambiente quebrado, o gate libera FALANDO — foi liberar calado que fez a
    // bateria do gate-worktree passar verde testando nada, em 2026-08-09.
    if (git(process.cwd(), ["--version"]) === null) {
      process.stderr.write(
        `[gate-staging-total] git nao respondeu para '${dir}' — gate INATIVO nesta chamada.\n`
      );
    }
    return null;
  }
  // Worktree linkado e isolado: so o dono escreve la, nao ha alheio para varrer.
  if (gitDir.replace(/\\/g, "/").includes("/worktrees/")) return null;
  return git(dir, ["rev-parse", "--show-toplevel"]) || dir;
}

/** Prova positiva: `dir` existe e é worktree linkado. Pasta fora de repo não serve, porque o script pode criá-la. */
function ehWorktreeLinkado(dir) {
  if (Object.keys(process.env).some((k) => /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE)$/i.test(k)) || !existePasta(dir)) return false;
  const [gitDir, comum] = (git(dir, ["rev-parse", "--git-dir", "--git-common-dir"]) || "").split(/\r?\n/);
  return Boolean(comum) && /[\\/]worktrees[\\/](?!\.git$)[^\\/]+$/.test(gitDir) && path.resolve(dir, gitDir) !== path.resolve(dir, comum);
}

// #892: a forma inteira de `node - <<'JS'` que se sabe onde grava. Antes do `node`, só `cd` e git simples: um
// `GIT_DIR=`, um `export` ou uma função mudariam o que o script faz. O corpo é uma chamada só, com texto literal.
const ANTES_DO_NODE = new RegExp("^\\s*(?:(?:cd|" + GIT_SIMPLES + ")(?:[ \\t]+" + PALAVRA_LITERAL + ")*[ \\t]*(?:&&|;|\\n)\\s*)*node(?:[ \\t]+-)?[ \\t]*$");
// A saída do script só pode ir para a tela: `| tee t.sh; sh t.sh` executaria o que o git imprime.
const LINHA_DO_HEREDOC = /^<<[ \t]*(['"])\w+\1[ \t]*(?:2>&1[ \t]*)?(?:\|[ \t]*(?:tail|head|cat)(?:[ \t]+-\w+)*[ \t]*)?(?:(?:&&|\|\||;)[^\\"'`]*)?$/;
const TEXTO_JS = "(?:'[^'\\\\\\n]*'|\"[^\"\\\\\\n]*\")";
const MODULO_JS = "require\\(\\s*(?:'(?:node:)?child_process'|\"(?:node:)?child_process\")\\s*\\)";
const FUNCAO_JS = "(?:execSync|execFileSync|spawnSync)";
const SCRIPT_DE_UM_GIT = new RegExp(
  "^\\s*(?:(?:const|let|var)\\s+(?:\\{\\s*(?<fn>" + FUNCAO_JS + ")\\s*\\}|(?<mod>\\w+))\\s*=\\s*" + MODULO_JS + "\\s*;?\\s*)?" +
  "(?<log>console\\.log\\(\\s*)?(?:(?<direto>" + MODULO_JS + "\\.)|(?<nome>\\w+)\\.)?(?<chama>" + FUNCAO_JS + ")" +
  "\\(\\s*(?<texto>" + TEXTO_JS + ")\\s*,\\s*(?:\\[\\s*(?<lista>" + TEXTO_JS + "(?:\\s*,\\s*" + TEXTO_JS + ")*)\\s*\\]\\s*,\\s*)?" +
  "\\{(?<opcoes>[^{}]*)\\}\\s*\\)(?:\\.toString\\(\\s*\\))?(?<fecha>\\s*\\))?\\s*;?\\s*$",
);
const OPCAO_JS = new RegExp("\\s*(?:cwd\\s*:\\s*(?<cwd>" + TEXTO_JS + ")|(?:stdio|encoding)\\s*:\\s*(?:" + TEXTO_JS + "|\\[\\s*" + TEXTO_JS +
  "(?:\\s*,\\s*" + TEXTO_JS + ")*\\s*\\])|windowsHide\\s*:\\s*true)\\s*(?:,|$)\\s*", "y");
const OUTRA_PASTA = /(?:^|[\s"'])-C|--git-dir|--work-tree/;
const TEXTO_SEM_SHELL = /^[\p{L}\p{N}_ ./:@=+,"'-]*$/u;

/** A pasta do `cwd` quando o corpo é uma chamada só de `git add` ou `git commit`, sem mais nada; senão null. */
function pastaDoScriptDeUmGit(corpo) {
  const m = corpo.length <= 2000 ? SCRIPT_DE_UM_GIT.exec(corpo) : null;
  if (!m) return null;
  const { fn, mod, log, direto, nome, chama, texto, lista, opcoes, fecha } = m.groups;
  if (Boolean(log) !== Boolean(fecha) || !(direto || (nome ? nome === mod : fn === chama))) return null;
  const comando = texto.slice(1, -1);
  if (chama === "execSync") {
    if (lista || !/^git (?:add|commit)(?: |$)/.test(comando) || !TEXTO_SEM_SHELL.test(comando) || OUTRA_PASTA.test(comando)) return null;
  } else {
    const args = (lista || "").match(new RegExp(TEXTO_JS, "g")) || [];
    if (comando !== "git" || !/^.(?:add|commit).$/.test(args[0]) || args.some((a) => !TEXTO_SEM_SHELL.test(a) || OUTRA_PASTA.test(a))) return null;
  }
  const pastas = [];
  OPCAO_JS.lastIndex = 0;
  while (OPCAO_JS.lastIndex < opcoes.length) {
    const o = OPCAO_JS.exec(opcoes);
    if (!o) return null;
    if (o.groups.cwd) pastas.push(o.groups.cwd.slice(1, -1));
  }
  if (pastas.length !== 1 || (corpo.split(pastas[0]).join("").match(/git/gi) || []).length !== 1) return null;
  return (process.platform === "win32" ? /^[A-Za-z]:\// : /^\//).test(pastas[0]) ? pastas[0] : null;
}

/** #892: `cmd` com o corpo do `node - <<'JS'` em branco quando o único git dele roda, com certeza, num worktree isolado. */
function semScriptNoWorktree(cmd) {
  const [i, outro] = posicoesDeOperadorHeredoc(cmd);
  if (i === undefined || outro !== undefined || cmd.split("<<").length !== 2) return cmd;
  const h = corpoDeHeredoc(cmd, i);
  const de = cmd.indexOf("\n", i) + 1;
  if (!h || !h.fechado || !h.delimitadorQuotado || de === 0 || cmd.slice(de, de + h.corpo.length) !== h.corpo) return cmd;
  if (!ANTES_DO_NODE.test(cmd.slice(0, i)) || !LINHA_DO_HEREDOC.test(cmd.slice(i, de - 1))) return cmd;
  const pasta = pastaDoScriptDeUmGit(h.corpo);
  if (!pasta || classificarDestinoDoHeredoc(cmd, i, h, h.fim).classe !== "naoshell" || !ehWorktreeLinkado(pasta)) return cmd;
  return cmd.slice(0, de) + h.corpo.replace(/[^\n]/g, " ") + cmd.slice(de + h.corpo.length);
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
  try { if (!require("./lib/config.cjs").ligado("gate-staging", { projeto: cwdDoEvento })) process.exit(0); } catch {}
  // R3 (rodada 9, lote 3, 2026-09-04): nesta maquina a ferramenta primaria e
  // `PowerShell`, nao `Bash` — `Set-Location <principal>; git add -A` pela
  // ferramenta `PowerShell` passava batido. O mesmo parser de segmentos/`git
  // -C`/movedores (cwd-efetivo.cjs) ja sabe ler texto PowerShell (R3 la).
  if (ev.tool_name !== "Bash" && ev.tool_name !== "PowerShell") process.exit(0);
  let cmd = (ev.tool_input || {}).command;
  if (typeof cmd !== "string") process.exit(0);
  if (ev.tool_name === "Bash") {
    // D14: corpo de heredoc analisado acima do teto barra antes de qualquer segmentacao.
    const tetoHeredoc = tetoDoAnalisado(cmd);
    if (tetoHeredoc.excede) {
      process.stderr.write("BLOQUEADO pelo gate de staging total do rainforest-mind.\n\n" + mensagemDoTeto(tetoHeredoc));
      process.exit(2);
    }
    cmd = semScriptNoWorktree(cmd);
  }

  // Na leitura antiga (D4), chama o segmentador sem o PowerShell, como a base.
  const ehPowerShell = ev.tool_name === "PowerShell" && !emLeituraAntiga();
  // H1 (rodada 5, lote 3): resolve o cwd efetivo NO SEGMENTO onde o `git
  // add`/`commit` apareceu, nao o cwd FINAL da linha inteira. Antes disto,
  // `git add -A && cd <worktree>` no principal fazia o `add` de verdade no
  // principal, mas o cwd FINAL (depois do `cd`) caia no worktree, e o gate
  // liberava lendo o lugar errado — o mesmo defeito do H1 no ramo de CLI do
  // `gate-worktree.cjs`. Os `-C` do git vencem o cwd do segmento, e o relativo
  // parte dele (#860).
  // `incerto` (cd variavel, subshell, `~` no comeco, `popd` sem `pushd`) =
  // conservadorismo: usa o cwd inicial, evitando decidir por adivinhacao.
  // #746: na leitura antiga o segmentador e o do bash, mas no PowerShell o pipeline move.
  // Devolve a raiz do repositorio em que o segmento barra, ou null (fora de repo, worktree linkado).
  const cwds = { false: new Map(), true: new Map() }; // por `exata`
  const raizes = new Map();
  function pastasDo(texto, exata) {
    const lidos = cwds[exata];
    if (!lidos.has(texto)) lidos.set(texto, pastasPorSegmento(texto, cwdDoEvento, ehPowerShell, { ferramentaPowerShell: ev.tool_name === "PowerShell" }, exata));
    return lidos.get(texto);
  }
  function ondeBarra(texto, idx, { dirs = [], dentro = [] }, pulou, exata = false) {
    // So conta do ultimo `-C` absoluto em diante; dali, variavel nao se resolve e nao ha o que consultar.
    const uteis = dirs.slice(Math.max(0, dirs.findLastIndex((d) => path.isAbsolute(d))));
    const comVariavel = uteis.findLastIndex((d) => /[$`]/.test(d));
    if (comVariavel < 0) return raizDosC(texto, idx, uteis, comVariavel, dentro, pulou, exata);
    // Com `..`, `-C 'p$x/..'` (nome) e `-C "$X/.."` (variavel) dao a mesma pasta: valem as duas leituras.
    const temVolta = uteis.some((d) => /(^|[\\/:])\.\.[. ]*([\\/]|$)/.test(d));
    // `-C 'repo$1'` entre aspas simples: se a pasta existe com esse nome, o `$` e texto.
    if (temVolta || existePasta(path.resolve(cwdDoEvento, ...uteis))) {
      const raiz = raizDosC(texto, idx, uteis, -1, dentro, pulou, exata);
      if (raiz || !temVolta) return raiz;
    }
    return raizDosC(texto, idx, uteis.slice(comVariavel + 1), comVariavel, dentro, pulou, exata);
  }
  function raizDosC(texto, idx, uteis, comVariavel, dentro, pulou, exata) {
    // `-C "$X" -C .`: o que vem depois da variavel se le da pasta do shell e da sessao, as que se conhecem.
    if (comVariavel >= 0 && uteis.length === 0) return null;
    if (uteis.length > 0 && path.isAbsolute(uteis[0])) return raizDe(path.resolve(...uteis));
    const doSegmento = pastasDo(texto, exata)[idx] || { cwd: cwdDoEvento, incerto: true };
    // Depois de um alvo pulado, "incerto" quase sempre e o proprio alvo: `cd <worktree> && git add -A &&
    // (git commit -am x)`. Julgar o grupo no diretorio da sessao barraria quem trabalha no worktree isolado.
    const incerto = comVariavel >= 0 ? doSegmento.incertoDoShell : doSegmento.incerto;
    if (pulou && incerto) return null;
    const fora = incerto ? cwdDoEvento : doSegmento.cwdDoShell || doSegmento.cwd;
    // O `cd` de dentro de `bash -c "..."`. null = la dentro a pasta nao se resolve.
    let daqui = fora;
    // `--work-tree` nao muda a pasta do shell, mas e de la que o git tira os arquivos: `cwd` conta com ele.
    let comWorkTree = incerto ? null : doSegmento.cwd;
    for (const { cwdDe, idx: i } of dentro) {
      const la = daqui === null ? null : cwdDe(daqui, i, exata);
      daqui = la && !la.incerto ? la.cwdDoShell || la.cwd : null;
      comWorkTree = la && !la.incerto ? la.cwd : null;
    }
    // Sem `-C`, a pasta de dentro da string e a do `--work-tree` sao leituras a mais: a de fora continua valendo.
    if (uteis.length === 0) {
      for (const dir of new Set([fora, daqui, comWorkTree])) {
        const raiz = dir === null ? null : raizDe(dir);
        if (raiz) return raiz;
      }
      return null;
    }
    // `cd <pasta que nao existe>; git -C . add -A` roda onde o shell ja estava.
    const ehPasta = daqui !== null && existePasta(daqui);
    return raizDe(path.resolve(ehPasta ? daqui : cwdDoEvento, ...uteis)) ||
      (comVariavel >= 0 ? raizDe(path.resolve(cwdDoEvento, ...uteis)) : null);
  }
  /**
   * #887: o `eval` ilegível depois de `git -C <absoluto>` roda na pasta do shell, não na do `-C`. Conta quando a linha
   * mudou de pasta entre os dois ou quando a sessão já está isolada; `git -C <worktree> add f && eval "$X"` a partir do
   * principal, sem `cd`, é uso legítimo.
   */
  function raizDoEval(texto, idx, dentro = [], ultimo) {
    const pasta = (p) => p.cwdDoShell || p.cwd;
    const la = pastasDo(texto, true)[idx];
    const doC = pastasDo(texto, true)[ultimo.idx];
    if (!la || !doC || la.incerto) return null;
    let mudou = la.movimentos !== doC.movimentos || pasta(la) !== pasta(doC);
    let daqui = pasta(la);
    for (let k = 0; k < dentro.length; k += 1) {
      const aqui = dentro[k].cwdDe(daqui, dentro[k].idx, true);
      const antes = ultimo.idx === idx && (ultimo.dentro || [])[k];
      if (!aqui || aqui.incerto) return null;
      mudou = mudou || aqui.movimentos !== (antes ? antes.cwdDe(daqui, antes.idx, true).movimentos : 0);
      daqui = pasta(aqui);
    }
    return mudou || raizDe(cwdDoEvento) === null ? raizDe(daqui) : null;
  }
  let consultados = 0;
  function raizDe(dir) {
    if (raizes.has(dir)) return raizes.get(dir);
    if (livreSemGit(dir)) {
      raizes.set(dir, null);
      return null;
    }
    // Cada alvo novo chama o git. Com 50 deles sem resposta o hook passaria do prazo dele, e hook que estoura libera
    // tudo: depois do teto so o diretorio da sessao ainda e consultado, e o gate diz que parou.
    if (consultados >= MAX_ALVOS && dir !== cwdDoEvento) {
      if (!avisouTeto) process.stderr.write(`[gate-staging-total] mais de ${MAX_ALVOS} alvos sem staging a barrar — os seguintes nao foram conferidos.\n`);
      avisouTeto = true;
      return null;
    }
    consultados += 1;
    raizes.set(dir, raizQueBarra(dir));
    return raizes.get(dir);
  }
  // Um texto, uma passada: segmenta e procura o primeiro segmento que barra. O segmento cujo alvo nao
  // barra (`ondeBarra` nulo) nao encerra a busca (#846 D6): `git -C nao_existe add -A` escondia o
  // `git add -A` da linha seguinte.
  // #887: leituras que só somam, conferidas depois que nenhuma das de baixo barrou, para não gastar a cota delas.
  const aMais = [];
  function procurarMotivo(texto) {
    // Issue #261 (segundo sintoma da #258): o -C explicito de um segmento
    // ANTERIOR (ex.: `git -C <outro-repo> add f2.txt; iex "$cmd"`) nao pode
    // sumir so porque o segmento que efetivamente bloqueou (o `iex` ilegivel)
    // nao tem -C proprio. Guarda o ultimo -C visto em QUALQUER segmento git,
    // mesmo quando aquele segmento sozinho nao bloqueia (`motivoDe` null).
    let ultimoComDir = null;
    let pulou = false;
    const usaPilha = /pushd|popd/.test(texto);
    // `ferramentaPowerShell`: o mesmo corte que `cwdPorSegmento` faz abaixo (o `&` depois de `}`).
    const segs = segmentos(texto, ehPowerShell, { ferramentaPowerShell: ev.tool_name === "PowerShell" });
    for (let idx = 0; idx < segs.length; idx += 1) {
      if (ehPontoForaDePosicaoDeComando(texto, segs, idx)) continue;
      for (const g of analisaSegmentoGit(segs[idx], ev.tool_name)) {
        if (g.dirs && g.dirs.length > 0) ultimoComDir = { idx, dirs: g.dirs, dentro: g.dentro };
        if (g.incerto) {
          // Cada `-C` parte da pasta do segmento em que foi escrito. O relativo nao diz onde este
          // comando roda: `git -C . status && cd <principal> && eval "$X"`.
          const relativo = ultimoComDir && !ultimoComDir.dirs.some((d) => path.isAbsolute(d)) && !/[$`]/.test(ultimoComDir.dirs.at(-1));
          const toplevel = (ultimoComDir && ondeBarra(texto, ultimoComDir.idx, ultimoComDir, pulou)) ||
            (!ultimoComDir || relativo ? ondeBarra(texto, idx, { dentro: g.dentro }, pulou) : null);
          const motivo = "comando dinamico (eval/bash -c/Invoke-Expression/iex/pwsh -Command/cmd /c) com " +
            "conteudo nao resolvivel — pode esconder git add -A/commit -a";
          if (toplevel) return { motivo, toplevel, segmento: segs[idx] };
          const [ultimo, antes] = [ultimoComDir, pulou];
          const onde = ultimo ? () => raizDoEval(texto, idx, g.dentro, ultimo) : () => ondeBarra(texto, idx, { dentro: g.dentro }, antes, true);
          if (ultimo || usaPilha) aMais.push({ motivo, segmento: segs[idx], onde });
          pulou = true;
          continue;
        }
        const m = motivoDe(g);
        if (!m) continue;
        const toplevel = ondeBarra(texto, idx, g, pulou);
        if (toplevel) return { motivo: m, toplevel, segmento: segs[idx] };
        const antes = pulou;
        const outras = dirsDeOpcao(g);
        for (const exata of usaPilha ? [false, true] : [false]) {
          for (const dirs of exata ? [g.dirs, ...outras] : outras) {
            aMais.push({ motivo: m, segmento: segs[idx], onde: () => ondeBarra(texto, idx, { dirs, dentro: g.dentro }, antes, exata) });
          }
        }
        pulou = true;
      }
    }
    return null;
  }
  // D1 (zerar-issues-4): remover corpos de heredoc que sao dado ANTES de segmentar.
  // #737 (D1): a classe do destino decide; o corpo `naoshell` fica so com os trechos git.
  const cmdParaAnalise = mascararCorposDeHeredoc(cmd, { scriptNaoShell: true });
  // #737 (D9): segunda passada, com o corpo `analisado` lido so pelos trechos git --
  // `awk -f`, `sed -f`, `lua`, `php` levam o `git add -A` dentro de string de
  // outra linguagem, que a leitura como shell nao ve. O comprimento nao muda.
  const cmdSoGit = mascararCorposDeHeredoc(cmd, { scriptNaoShell: true, soGitNoAnalisado: true });
  // #846 (D6): as mesmas duas, com a chave e o separador da mensagem como estao no script. Trocados por
  // `_`, o "-A" de `git add {dir} -A` aparece, mas o de `git add -A{x}` some. Barra se qualquer uma barrar.
  const intactas = { scriptNaoShell: true, chavesIntactas: true };
  const leituras = new Set([
    cmdParaAnalise, cmdSoGit,
    mascararCorposDeHeredoc(cmd, intactas), mascararCorposDeHeredoc(cmd, { ...intactas, soGitNoAnalisado: true }),
    // #855: a opcao depois de um argumento entre aspas, dentro de script.
    mascararCorposDeHeredoc(cmd, { scriptNaoShell: true, restoDoComando: true }),
    mascararCorposDeHeredoc(cmd, { scriptNaoShell: true, soGitNoAnalisado: true, restoDoComando: true }),
  ]);
  // #855: a chave de argumento e texto no bash; no PowerShell ela e bloco e continua separando.
  if (ev.tool_name === "Bash") for (const texto of [cmdParaAnalise, cmdSoGit]) leituras.add(semChaveDeArgumento(texto));
  let achado = null;
  for (const texto of leituras) if ((achado = procurarMotivo(texto))) break;
  for (const { onde, ...resto } of achado ? [] : aMais) {
    const toplevel = onde();
    if (toplevel) { achado = { ...resto, toplevel }; break; }
  }
  if (!achado) process.exit(0);

  bloqueia(
    achado.motivo, achado.toplevel,
    ev.agent_id ? `${ev.agent_type || "?"} (${ev.agent_id})` : "janela principal",
    achado.segmento,
  );
}

// #736 (D4): a leitura nova e a antiga do segmentador; barra se qualquer uma barrar.
require("./lib/duas-leituras.cjs").rodarComDuasLeituras(main);
