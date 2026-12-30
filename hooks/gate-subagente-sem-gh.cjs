#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse (Bash) — nega, dentro de subagente, todo comando `gh` que
 * ESCREVE no GitHub: no comando direto, atrás de um wrapper que repassa
 * (`stdbuf`, `env`, `timeout`, ...), dentro de um wrapper de string
 * (`bash -c`, `eval`, `Invoke-Expression`, `pwsh -Command`, `cmd /c`) ou no
 * corpo de um heredoc citado como texto.
 *
 * Protege contra: subagente rodando `gh issue close`, `gh pr merge`, `gh
 * release create`, `gh api -X POST`, etc. — direto ou escondido atrás de um
 * wrapper. Duas vezes (2026-09-13, `zerar-issues-3`; 2026-09-28,
 * `zerar-issues-10`) um revisor rodou `gh issue close 12` real com a
 * proibição só em prosa no briefing; a regra em prosa não segura.
 *
 * Não protege (ainda) contra: escrita escondida dentro de um SCRIPT que o
 * subagente manda executar (`bash script.sh` com `gh issue close` no corpo
 * do arquivo) — é a tarefa 2 do plano (D4/D5), ponto de extensão marcado
 * abaixo em `arquivoDeScriptExecutado`/`TODO_TAREFA_2`. Escrita por outro
 * meio que não `gh` (`curl` na API do GitHub, `git push`) está fora de
 * escopo (design, seção "Fora de escopo").
 *
 * Design: docs/rainforest/design/gate-subagente-sem-gh.md (D1-D6).
 * Só subagente (D1): `agent_id` só aparece no payload quando a chamada sai de
 * dentro de um. Presença da chave, não truthiness — mesma regra de
 * `gate-bateria-sem-timeout.cjs`. Toggle `subagente-sem-gh` (D1), padrão
 * ligado, mesma forma de `bateria-sem-timeout`.
 *
 * Payload ilegível, vazio ou de outra ferramenta: sai 0, como os gates irmãos.
 */

const fs = require("node:fs");
const path = require("node:path");
const { gitDeHook } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const {
  tokensComAspas, posicaoDeComando, textoAPartir,
  WRAPPERS_QUE_REPASSAM, WRAPPERS_DE_COMANDO, desempacotarWrapperDeString,
  OPERADORES_DE_DOIS, colapsaContinuacaoDeLinhaNoTopo, semContrabarra,
} = require("./lib/tokens-comando.cjs");
const { corpoDeHeredoc, linhaDoHeredocTemInterpretador, fimDaLinhaLogica, restoDepoisDoHeredoc, mascararCorposDeHeredoc, classificarDestinoDoHeredoc, tetoDoAnalisado, mensagemDoTeto } = require("./lib/heredoc.cjs");
const { cwdPorSegmento: cwdPorSegmentoDaLib, normalizarMsys, comLeituraAntiga, pipeDeNoclobber } = require("./lib/cwd-efetivo.cjs");
// #736: o mapa de cwd sai da leitura antiga, a mesma da base (ver comLeituraAntiga).
const cwdPorSegmento = (...a) => comLeituraAntiga(() => cwdPorSegmentoDaLib(...a));

/**
 * D2 — tabela de VERBOS DE ESCRITA por família de subcomando `gh`. A linha
 * de `issue` é citada ao pé da letra pela mutação (catraca do plano): mudar
 * este Set é o comportamento que a bateria tem que sentir.
 */
const VERBOS_ESCRITA = {
  issue: new Set(["close", "comment", "edit", "create", "reopen", "delete", "transfer", "pin", "unpin", "lock", "unlock"]),
  pr: new Set(["create", "edit", "merge", "close", "comment", "reopen", "review", "ready"]),
  release: new Set(["create", "edit", "delete", "upload"]),
  repo: new Set(["create", "edit", "delete", "rename", "archive"]),
  label: new Set(["create", "edit", "delete", "set"]),
  secret: new Set(["create", "edit", "delete", "set"]),
  variable: new Set(["create", "edit", "delete", "set"]),
  workflow: new Set(["run", "enable", "disable"]),
  run: new Set(["rerun", "cancel", "delete"]),
  // Revisão (2026-09-28): `gh alias set co "issue close" && gh co 12` saía 0.
  alias: new Set(["set", "import", "delete"]),
  gist: new Set(["create", "edit", "delete", "rename"]),
  extension: new Set(["install", "upgrade", "exec"]),
};

// Famílias embutidas do `gh` (sem o alias padrão `co`, redefinível). Em POSIÇÃO DE
// COMANDO, primeiro posicional fora desta lista é alias ou extensão — nome
// que esconde qualquer verbo — e conta como escrita (revisão, 2026-09-28:
// `gh co 12` com alias salvo saía 0). Na varredura de TEXTO (script, código
// inline) não vale, porque ali `gh` pode ser só palavra.
const FAMILIAS_GH = new Set([
  "alias", "api", "attestation", "auth", "browse", "cache", "codespace",
  "completion", "config", "extension", "ext", "gist", "gpg-key", "help", "issue",
  "label", "org", "pr", "preview", "project", "release", "repo", "ruleset",
  "run", "search", "secret", "ssh-key", "status", "variable", "workflow", "version",
]);

// Todos os pares [família, verbo] da tabela acima, como sequência de DOIS
// tokens — usados pela rede de segurança W2 (wrapper desconhecido) e pela
// varredura de texto de heredoc, que procuram a sequência literal em vez de
// consultar a tabela por família (ali o primeiro token já é sabidamente `gh`;
// aqui não se sabe qual comando o cerca, então casa-se o par direto).
const PADROES_DE_ESCRITA = [];
for (const [familia, verbos] of Object.entries(VERBOS_ESCRITA)) {
  for (const verbo of verbos) PADROES_DE_ESCRITA.push([familia, verbo]);
}

// Flags de `gh api` que consomem o próximo token como VALOR do método HTTP.
const FLAGS_METODO = new Set(["-x", "--method"]);
// Flags de `gh api` que indicam corpo/campo — sem `-X`/`--method` explícito
// (ou explícito e diferente de GET), o `gh api` faz POST por padrão.
const FLAGS_CAMPO = new Set(["-f", "-F", "--field", "--raw-field", "--input"]);

/**
 * `gh api ...` escreve? D2: `-X`/`--method` diferente de `GET`, OU
 * `-f`/`-F`/`--field`/`--raw-field`/`--input` sem `-X GET` explícito.
 * `argsApi` são os tokens (strings cruas) depois de `api`.
 */
function apiEhEscrita(argsApi) {
  let metodo = null;
  let temCampo = false;
  for (let i = 0; i < argsApi.length; i += 1) {
    const tok = semContrabarra(argsApi[i]);
    const igual = tok.indexOf("=");
    const chave = (igual === -1 ? tok : tok.slice(0, igual)).toLowerCase();
    // `-XPOST` colado (integração, 2026-09-28): saía 0.
    if (igual === -1 && /^-X./.test(tok)) {
      metodo = tok.slice(2).toUpperCase();
      continue;
    }
    if (FLAGS_METODO.has(chave)) {
      const valor = igual !== -1 ? tok.slice(igual + 1) : argsApi[i + 1];
      metodo = String(valor || "").toUpperCase();
      if (igual === -1) i += 1;
      continue;
    }
    if (FLAGS_CAMPO.has(chave)) {
      temCampo = true;
      continue;
    }
  }
  if (metodo !== null) return metodo !== "GET";
  // `gh api graphql` é sempre POST, e só escreve com `mutation` (revisão 2:
  // `gh api graphql -f query="query { viewer { login } }"` saía 2).
  const posicional = argsApi.map(semContrabarra).find((t) => !t.startsWith("-"));
  if (posicional && posicional.toLowerCase() === "graphql") {
    // Query vinda de arquivo/stdin (`-f query=@x`, `--input x`) não se lê
    // daqui: conta como escrita (revisão 3).
    const deArquivo = argsApi.some((t) => {
      const v = semContrabarra(t);
      return v === "--input" || v.startsWith("--input=") || /^[^=]+=@/.test(v);
    });
    return deArquivo || argsApi.some((t) => /\bmutation\b/i.test(semContrabarra(t)));
  }
  return temCampo;
}

/**
 * `subcomandos` são os tokens (strings cruas, `.v` de `tokensComAspas`) que
 * vêm depois de `gh`. Devolve `true` se a invocação ESCREVE no GitHub (D2).
 */
// Integração (2026-09-28): flag global antes da família ou entre família e
// verbo escondia a escrita — `gh -R o/r issue close 12` e `gh issue -R o/r
// close 12` saíam 0 (o cobra aceita a flag em qualquer ponto). Família e verbo
// passam a ser os dois primeiros POSICIONAIS; `-R`/`--repo` consomem o valor.
const FLAGS_GH_COM_VALOR = new Set(["-r", "--repo", "--hostname"]);

function comandoGhEhEscrita(subcomandos, { familiaDesconhecidaEscreve = false } = {}) {
  const posicionais = [];
  for (let i = 0; i < subcomandos.length && posicionais.length < 2; i += 1) {
    const tok = semContrabarra(subcomandos[i]);
    if (tok.startsWith("-")) {
      if (!tok.includes("=") && FLAGS_GH_COM_VALOR.has(tok.toLowerCase())) i += 1;
      continue;
    }
    posicionais.push({ v: tok.toLowerCase(), i });
  }
  if (posicionais.length === 0) return false;
  const familia = posicionais[0].v;
  if (familia === "api") return apiEhEscrita(subcomandos.slice(posicionais[0].i + 1));
  if (familiaDesconhecidaEscreve && !FAMILIAS_GH.has(familia)) return true;
  const verbos = VERBOS_ESCRITA[familia];
  if (!verbos) return false;
  if (posicionais.length < 2) return false;
  return verbos.has(posicionais[1].v);
}

// Revisao 6: `${x}gh` (variavel colada ao `gh`) barrava na base porque o segmentador partia
// nas chaves; com o `${NOME}` juntado ao token (D17), a cabeca passou a ser `${x}gh`. A
// variavel pode valer vazio, entao sai da comparacao, junto com as aspas e o `.exe`.
// Vale tambem na posicao de comando depois de wrapper (`env ${x}gh`), onde a W2 nao olha.
// Revisao 7: qualquer expansao que pode valer vazio sai (`${...}` em qualquer forma, `$NOME`,
// `$1`, `$@`, `$*`, `$#`, `$?`, `$!`, `$$`, `$-`).
// Revisao 8: `${...}` sai por varredura linear, nunca por regex `[^}]*`. Num token com milhares de
// `${` sem `}` o regex varria ate o fim a cada um (quadratico: 45 s com 40 KB). Aqui, sem `}` a
// frente nao ha mais nada a fechar e a varredura para. Com `comPalavra`, `${NOME:-palavra}` (e
// `-`, `=`, `+`, `?`) vira a palavra, que e o que o bash usa com a variavel vazia.
function semChaves(token, comPalavra = false) {
  let saida = "";
  let i = 0;
  while (i < token.length) {
    const a = token.indexOf("${", i);
    if (a === -1) { saida += token.slice(i); break; }
    const f = token.indexOf("}", a + 2);
    if (f === -1) { saida += token.slice(i); break; }
    saida += token.slice(i, a);
    if (comPalavra) {
      const dentro = token.slice(a + 2, f);
      const op = /^[A-Za-z_][A-Za-z0-9_]*:?[-=+?]/.exec(dentro);
      if (op) saida += dentro.slice(op[0].length);
    }
    i = f + 1;
  }
  return saida;
}

// A ordem importa: `$NOME` sai antes de `${...}`. Ao contrario, `$x${y}gh` virava `$xgh` e a
// variavel `xgh` saia inteira.
// Revisao 9: `${x:-${y}}gh` (chaves aninhadas) para no `}` de dentro e deixa `${y}gh`. A
// varredura se repete ate o texto parar de mudar (cada passada e linear; no maximo 16).
function semChavesAteParar(token, comPalavra) {
  let t = token;
  for (let k = 0; k < 16; k += 1) {
    const n = semChaves(t, comPalavra);
    if (n === t) return n;
    t = n;
  }
  // Revisao 10: 16 passadas sem parar e aninhamento que nenhum comando de verdade usa. Falha
  // fechada: a cabeca conta como `gh`.
  return "gh";
}

function semVariavelColada(token) {
  return token.includes("$") ? semChavesAteParar(token.replace(/\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?!$-]/g, "")) : token;
}

// Falha fechada (revisao 7): `$'g'h` chega ao token como `$gh`, e `${x}$'g'h` como `${x}$gh`.
// Uma so leitura nao cobre as formas. Tres candidatos, e basta um virar `gh`: sem as expansoes;
// sem os `${...}` e depois sem os `$` (o `$'...'` do ANSI-C); e com `${NOME:-palavra}` (e
// `-`, `=`, `+`, `?`) trocado pela palavra, que e o que o bash usa com a variavel vazia.
// Depois, escapes decodificados, contrabarra e aspas fora.
function cabecaViraGh(cabeca) {
  const semDolar = (t) => t.split("$").join("");
  const candidatos = cabeca.includes("$") ? [
    semVariavelColada(cabeca),
    semDolar(semChaves(cabeca)),
    semDolar(semChavesAteParar(cabeca, true)),
  ] : [cabeca];
  for (const c of candidatos) {
    const t = semContrabarra(c).replace(/['"]/g, "").toLowerCase();
    if (/(^|\/)gh(\.exe)?$/.test(t)) return true;
  }
  // Revisao 9: o tokenizador tira as aspas, e `${x}$y'gh'` chega como `${x}$ygh`: o nome da
  // variavel acabava na aspa, mas a fronteira sumiu. Sem as chaves, um token que comeca por `$`
  // e so tem `$` e letras antes do `gh` final conta como `gh` (falha fechada, como na base).
  if (cabeca.includes("$")) {
    const u = semChavesAteParar(cabeca, true).replace(/['"]/g, "");
    if (u.startsWith("$") && /^[$\w]*gh(\.exe)?$/i.test(u)) return true;
  }
  return false;
}

/**
 * Índice da primeira ocorrência de `padrao` (par [família, verbo]) como
 * sub-sequência CONTÍGUA (case-insensitive, sem contrabarra) em `tokens`, ou
 * -1. Usada pela rede de segurança W2 e pela varredura de heredoc — as duas
 * situações em que não se sabe de antemão que o primeiro token é `gh`.
 */
function indiceSequenciaGh(tokens, padrao) {
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    // `$G issue close 12` com `G=gh` (integração, 2026-09-28): variável
    // sozinha na posição do `gh` conta como `gh` — o gate não sabe o valor.
    const cabeca = tokens[i];
    const ehVariavel = /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(cabeca);
    // Token sem `g` e sem contrabarra nao vira `gh` depois de desescapado (o `\x67` tem
    // contrabarra): pula o `semContrabarra`, que pesava em corpo analisado de 1 MB.
    if (!ehVariavel && !/[gG\\]/.test(cabeca)) continue;
    if (!ehVariavel && !cabecaViraGh(cabeca)) continue;
    const familia = semContrabarra(tokens[i + 1]).toLowerCase();
    if (familia !== padrao[0]) continue;
    if (familia === "api") return i; // api decidido à parte, por flags
    if (i + 2 >= tokens.length) continue;
    const verbo = semContrabarra(tokens[i + 2]).toLowerCase();
    if (verbo === padrao[1]) return i;
  }
  return -1;
}

function bateriaLigada(projeto) {
  const { ligado } = require("./lib/config.cjs");
  return ligado("subagente-sem-gh", { projeto });
}

// TEXTOS_DE_HEREDOC: corpos de heredoc tratados como DADO nesta invocação —
// o texto ainda é varrido pelos padrões diretos (D3), como
// `gate-fechar-issue.cjs` já faz para `gh issue close`/`gh pr merge`.
let TEXTOS_DE_HEREDOC = [];

/**
 * Separa um comando em segmentos, respeitando aspas simples/duplas — mesma
 * segmentação de `gate-fechar-issue.cjs` (`segmentosParaGate`), incluindo o
 * tratamento de heredoc/here-string como TEXTO quando o receptor não é
 * interpretador. Ver o docblock de lá para o porquê de cada ramo; mantida
 * aqui como cópia (não extraída para a lib comum) porque `arquivos:` da
 * tarefa 1 não inclui mover esta função — `gate-bateria-sem-timeout.cjs` já
 * segue o mesmo precedente de manter a própria segmentação.
 */
function segmentosParaGate(cmd, opcoes = {}) {
  // D3 (rodada 14), revisao 2: o bash divide a palavra no `$IFS` tambem aqui
  // (`gh${IFS}issue${IFS}close${IFS}12`). Mesma troca do gate-fechar-issue,
  // inclusive o `_` quando colado num `#` (o comentario e decidido antes da expansao).
  cmd = cmd.replace(/(\$\{IFS\}|\$IFS(?![A-Za-z0-9_]))(?=(#?))/g, (m, ifs, cerquilha) => (cerquilha ? " \\" : " "));
  cmd = colapsaContinuacaoDeLinhaNoTopo(cmd);
  const segmentos = [];
  let atual = "";
  let aspa = null;

  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];

    if (aspa) {
      if (aspa === '"' && c === "$" && cmd[i + 1] === "(") {
        let profundidade = 1;
        let j = i + 2;
        let interno = "";
        while (j < cmd.length && profundidade > 0) {
          if (cmd[j] === "(") profundidade += 1;
          else if (cmd[j] === ")") {
            profundidade -= 1;
            if (profundidade === 0) break;
          }
          interno += cmd[j];
          j += 1;
        }
        if (interno.trim()) segmentos.push(interno);
      }
      if (c === aspa) aspa = null;
      atual += c;
      continue;
    }
    if (c === '"' || c === "'") {
      aspa = c;
      atual += c;
      continue;
    }
    // #752: o `|` de `>|` (noclobber) é redirecionamento e não separa, pela regra da lib
    // (`pipeDeNoclobber`), para o texto casar com o do mapa de cwd. Linha vinda do PowerShell
    // (`opcoes.powershell`, passado pelo gate-publicacao-destino) segue cortando.
    if (opcoes.powershell !== true && pipeDeNoclobber(cmd, i)) {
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
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      i++;
      continue;
    }
    // D17 (revisao 5): `${NOME}` e expansao de parametro, nao grupo de comandos. Partir nas
    // chaves deixava `${G} issue close 7` em tres pedacos, e o `gh` sumia da frente da familia.
    // So o nome simples fica inteiro: `${x:-$(gh ...)}`, `${ gh ...; }` (funsub do bash 5.3) e
    // crase dentro das chaves seguem partidos, para o que roda la dentro virar segmento
    // (revisao de seguranca do commit 5c964878).
    // Revisao 7: `${NOME:-palavra}` (e `-`, `=`, `+`, `?`) com palavra so de letras, digitos e
    // `_./-` tambem fica inteiro: nada roda la dentro, e com a variavel vazia o bash usa a
    // palavra (`${x:-g}h` executa `gh`). Palavra com `$`, crase ou espaco segue partida.
    if (c === "$" && cmd[i + 1] === "{") {
      const m = /^\$\{[A-Za-z_][A-Za-z0-9_]*(?::?[-=+?][A-Za-z0-9_.\/-]*)?\}/.exec(cmd.slice(i, i + 260));
      if (m) {
        atual += m[0];
        i += m[0].length - 1;
        continue;
      }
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
      if (atual.trim()) segmentos.push(atual);
      atual = "";
      continue;
    }
    if (c === "<" && cmd[i + 1] === "<" && cmd[i + 2] === "<") {
      let k = i + 3;
      while (k < cmd.length && (cmd[k] === ' ' || cmd[k] === '\t')) k++;
      let conteudo = '';
      if (cmd[k] === "'" || cmd[k] === '"') {
        const aspaHs = cmd[k];
        k++;
        while (k < cmd.length && cmd[k] !== aspaHs) { conteudo += cmd[k]; k++; }
        if (k < cmd.length) k++;
      } else {
        while (k < cmd.length && !/[\s;&|]/.test(cmd[k])) {
          if (cmd[k] === '\\' && k + 1 < cmd.length) { conteudo += cmd[k + 1]; k += 2; continue; }
          conteudo += cmd[k]; k++;
        }
      }
      if (linhaDoHeredocTemInterpretador(cmd, i)) {
        for (const sub of segmentosParaGate(conteudo)) {
          if (sub.trim()) segmentos.push(sub);
        }
      } else {
        TEXTOS_DE_HEREDOC.push(conteudo);
      }
      atual += cmd.slice(i, k);
      i = k - 1;
      continue;
    }
    if (c === "<" && cmd[i + 1] === "<") {
      const heredoc = corpoDeHeredoc(cmd, i);
      if (heredoc !== null) {
        atual += cmd.slice(i, i + 2);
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

        // #789 (D8): a classe do destino (#737, D1) decide se o corpo e codigo.
        if (classificarDestinoDoHeredoc(cmd, i, heredoc, Math.min(heredoc.fim, cmd.length)).classe === "analisado") {
          for (const sub of segmentosParaGate(heredoc.corpo)) {
            if (sub.trim()) segmentos.push(sub);
          }
        }
        // Revisao 7 (D17): o corpo analisado tambem passa pela varredura de texto, como todo corpo
        // passava na base. Assim ele nunca fica mais fraco que a base, qualquer que seja a grafia.
        TEXTOS_DE_HEREDOC.push(heredoc.corpo);

        const inicioCorpo = fimDaLinhaLogica(cmd, i);
        if (inicioCorpo !== -1 && inicioCorpo < heredoc.fim) {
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
  return segmentos;
}

function bloqueia(motivo) {
  process.stderr.write(motivo);
  process.exit(2);
}

const MSG_JANELA_PRINCIPAL =
  "Escrita no GitHub (fechar/comentar Issue, abrir/mergear/fechar PR, criar release, " +
  "rodar workflow, etc.) é da janela principal, não de subagente.\n";

const MSG_MEDIR =
  "Para medir este gate sem executar `gh` de verdade, alimente-o com o payload JSON " +
  "no stdin do hook:\n" +
  "  echo '{\"tool_name\":\"Bash\",\"agent_id\":\"a1\",\"tool_input\":{\"command\":\"...\"}}' " +
  "| node hooks/gate-subagente-sem-gh.cjs\n";

function bloqueiaEscrita(comandoVisto) {
  bloqueia(
    `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
    `Comando visto: \`${comandoVisto.trim()}\`\n\n` +
    MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
  );
}

function bloqueiaIlegivel(comandoVisto) {
  bloqueia(
    `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
    `Comando visto: \`${comandoVisto.trim()}\`\n\n` +
    `Razão: comando encapsulado (eval/bash -c/sh -c/pwsh -Command/cmd /c) contém ` +
    `variável ou substituição de comando; não consigo ler o que roda dentro com ` +
    `segurança (ilegível), e pode ser um \`gh\` de escrita escondido.\n\n` +
    MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
  );
}

// D5: mensagem extra quando o bloqueio é de um arquivo `testa-*` NÃO
// rastreado — a isenção existe (D5), só falta o `git add`.
const MSG_GIT_ADD =
  "Este arquivo parece bateria (`testa-*`) mas não está rastreado pelo git — " +
  "rode `git add` nele antes de rodar uma bateria nova, para ele virar isento.\n\n";

function bloqueiaArquivo(achado) {
  if (achado.arquivosDemais) {
    bloqueia(
      `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
      `Arquivo executado: \`${achado.caminho}\`\n\n` +
      `Razão: o comando executa mais de ${MAX_ARQUIVOS} arquivos, e o gate não lê todos a tempo. ` +
      `Divida o comando.\n\n` +
      MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
    );
    return;
  }
  if (achado.pastasDemais) {
    bloqueia(
      `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
      `Arquivo executado: \`${achado.caminho}\`\n\n` +
      `Razão: o comando passa por mais de ${MAX_CWDS} pastas, e o gate não sabe em qual delas o arquivo está. ` +
      `Use o caminho absoluto do arquivo.\n\n` +
      MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
    );
    return;
  }
  if (achado.ehFechaIssue) {
    bloqueia(
      `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
      `Arquivo executado: \`${achado.caminho}\`\n\n` +
      `Razão: \`scripts/fechar-issue.cjs\` é o fechador oficial de Issue — subagente não roda, mesmo versionado.\n\n` +
      MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
    );
    return;
  }
  bloqueia(
    `BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n` +
    `Arquivo executado: \`${achado.caminho}:${achado.linha}\`\n\n` +
    `Linha: \`${achado.texto}\`\n\n` +
    (achado.sugereGitAdd ? MSG_GIT_ADD : "") +
    MSG_JANELA_PRINCIPAL + "\n" + MSG_MEDIR
  );
}

/**
 * `exe` (já normalizado) é um prefixo que sabemos que só repassa o comando
 * adiante, ou um wrapper que sabemos desempacotar? Mesma função de
 * `gate-fechar-issue.cjs` — um wrapper RECONHECIDO já foi resolvido por
 * `posicaoDeComando`/`desempacotarWrapperDeString`; se o mecanismo específico
 * dele falhar (ou for mutado), a bateria tem que sentir, não ser socorrida
 * por esta rede de segurança genérica.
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

function normalizarExecutavel(nome) {
  let sem_aspas = nome.replace(/^["']|["']$/g, "");
  sem_aspas = path.basename(sem_aspas);
  sem_aspas = sem_aspas.replace(/\.(exe|cmd|bat)$/i, "");
  return sem_aspas.toLowerCase();
}

// Interpretadores cujo PRIMEIRO argumento não-flag é o ARQUIVO executado
// (D4). `source`/`.` entram aqui também — tratados à parte em
// `processarSegmento` porque `desempacotarWrapperDeString` sempre devolve
// `ilegivel: true` para eles (não têm forma de string), o que bloquearia
// toda `source`/`.` às cegas antes desta tarefa ler o conteúdo.
// Integração (2026-09-28): `python3`, `zsh`, `dash`, `ksh` e `py` escapavam.
// Revisão (2026-09-28): `pwsh`/`powershell` com `.ps1` escapavam.
const INTERPRETADORES_DE_ARQUIVO = new Set(["bash", "sh", "zsh", "dash", "ksh", "source", ".", "node", "python", "python3", "python2", "py", "pwsh", "powershell", "perl", "ruby"]);

// Extensão de script reconhecida para o caminho DIRETO em posição de
// comando (`./x.sh`) — sem isto, qualquer binário com `/` no nome
// (`/usr/bin/git`, `node_modules/.bin/eslint`) viraria candidato a "arquivo
// executado" só por conter barra.
const EXTENSAO_DE_SCRIPT = /\.(sh|bash|cjs|mjs|js|py|ps1|psm1|pl|rb)$/i;

// Código INLINE (revisão, 2026-09-28): `node -e "...execSync('gh issue close
// 12')"` e `python -c "os.system('gh issue close 12')"` saíam 0 — o gate lia
// o código como se fosse caminho de arquivo, não achava o arquivo e passava.
// Flag de código inline por interpretador (comparada em minúsculas).
const FLAGS_CODIGO_INLINE = {
  node: new Set(["-e", "--eval", "-p", "--print"]),
  python: new Set(["-c"]), python3: new Set(["-c"]), python2: new Set(["-c"]), py: new Set(["-c"]),
  perl: new Set(["-e"]), ruby: new Set(["-e"]),
  pwsh: new Set(["-c", "-command"]), powershell: new Set(["-c", "-command"]),
  cmd: new Set(["/c", "/k"]),
};
// PowerShell com código em base64 não se lê: ilegível.
const FLAGS_CODIGO_CODIFICADO = new Set(["-e", "-ec", "-enc", "-encodedcommand"]);

/**
 * `toks[pos]` roda código INLINE? Devolve `{ codigo }`, `{ ilegivel: true }`
 * (PowerShell codificado) ou `null`. O código é o token depois da flag (ou o
 * resto do segmento, para `pwsh -Command` e `cmd /c` sem aspas).
 */
function codigoInline(toks, pos) {
  const exe = normalizarExecutavel(toks[pos].v);
  const flags = FLAGS_CODIGO_INLINE[exe];
  if (!flags) return null;
  const ehPowershell = exe === "pwsh" || exe === "powershell";
  const proximo = (i) => {
    const resto = toks.slice(i + 1).map((t) => t.v);
    if (resto.length === 0) return null;
    return { codigo: (ehPowershell || exe === "cmd") ? resto.join(" ") : resto[0] };
  };
  const achados = [];
  for (let i = pos + 1; i < toks.length; i += 1) {
    const bruto = toks[i].v;
    // Token citado só é flag se começa com `-` (revisão 2: `--eval="..."`
    // vem marcado como citado inteiro e era descartado aqui).
    if (!bruto.startsWith("-") && !(exe === "cmd" && bruto.startsWith("/"))) break;
    const igual = bruto.indexOf("=");
    const chave = (igual === -1 ? bruto : bruto.slice(0, igual)).toLowerCase();
    if (ehPowershell && FLAGS_CODIGO_CODIFICADO.has(chave)) return { ilegivel: true };
    if (flags.has(chave)) {
      if (igual !== -1) return { codigo: bruto.slice(igual + 1) };
      return proximo(i);
    }
    // Flags curtas agrupadas (revisão 2): `python -Bc "..."`, `perl -we "..."`,
    // e o código colado na letra, `python -cCODIGO`/`perl -e'...'`.
    if (!ehPowershell && exe !== "cmd" && /^-[A-Za-z]/.test(bruto) && !bruto.startsWith("--")) {
      for (let k = 1; k < bruto.length; k += 1) {
        if (!/[A-Za-z]/.test(bruto[k])) break;
        if (flags.has("-" + bruto[k].toLowerCase()) && bruto[k] === bruto[k].toLowerCase()) {
          // Letra que parece a flag mas é valor de outra (`perl -Mfeature`)
          // não pode esconder a flag de verdade adiante: acumula e segue.
          const colado = bruto.slice(k + 1);
          if (colado) { achados.push(colado); break; }
          const p = proximo(i);
          if (p) achados.push(p.codigo);
          break;
        }
      }
    }
  }
  return achados.length ? { codigo: achados.join("\n") } : null;
}

// `gh` seguido de até seis palavras dentro de TEXTO de código (string de
// `os.system('gh issue close 12')`, `execSync("gh pr merge 1")`): o texto
// não se tokeniza como shell, então a sequência se procura por expressão.
const RE_GH_EM_TEXTO = /(?:^|[^\w.\/-])gh(?:\.exe)?((?:\s+[^\s'"`;|&()]+){1,6})/g;

function textoTemEscritaGh(texto) {
  if (texto.split("\n").some((linha) => linhaEhEscritaGh(linha))) return true;
  RE_GH_EM_TEXTO.lastIndex = 0;
  let m;
  while ((m = RE_GH_EM_TEXTO.exec(texto)) !== null) {
    if (comandoGhEhEscrita(m[1].trim().split(/\s+/))) return true;
  }
  return false;
}

/**
 * `toks[pos]` é o comando de um segmento que EXECUTA UM ARQUIVO (D4)? Devolve
 * o caminho (cru, como apareceu no comando) ou `null`.
 *
 * Interpretador (`bash|sh|source|.|node|python <arq>`): o arquivo é o
 * primeiro token não-flag depois dele. Chamada só acontece (ver
 * `processarSegmento`) depois que `desempacotarWrapperDeString` já teve
 * chance de reconhecer `bash -c "..."`/`sh -c "..."` como wrapper de STRING
 * — aqui só sobra a forma sem `-c`, então não há risco de confundir o corpo
 * de um `-c` com um caminho de arquivo.
 *
 * Caminho direto (`./x.sh`): o próprio executável, com barra e extensão de
 * script reconhecida.
 */
function caminhoDeArquivoExecutado(toks, pos) {
  const raw = toks[pos].v;
  const exeNorm = normalizarExecutavel(raw);

  if (INTERPRETADORES_DE_ARQUIVO.has(exeNorm)) {
    let i = pos + 1;
    while (i < toks.length && !toks[i].q && toks[i].v.startsWith("-")) i += 1;
    if (i >= toks.length) return null;
    // `bash < x.sh` (integração, 2026-09-28): o script chega pelo stdin
    // redirecionado — o arquivo é o alvo do `<`, não o próprio `<`.
    if (!toks[i].q && toks[i].v === "<") return i + 1 < toks.length ? toks[i + 1].v : null;
    if (!toks[i].q && /^<[^<]/.test(toks[i].v)) return toks[i].v.slice(1);
    return toks[i].v;
  }

  if (/[\\/]/.test(raw) && EXTENSAO_DE_SCRIPT.test(raw)) return raw;

  return null;
}

// Forma de CHAMADA (D4/D2): `'gh', ['issue', 'close'` / `"gh", "pr", "merge"`
// — literal de array/argumentos em código (`execFileSync('gh', [...])`),
// nunca sintaxe de shell. Colchete de abertura é opcional (cobre a forma sem
// array citada no design, `"gh", "pr", "merge"`).
// Revisão 3: exige o `(` da chamada (com `[` opcional, forma de lista do
// Python) — tabela de padrões `[["gh", "issue", "close"], ...]` não é chamada.
// Revisão 4: `system 'gh', 'issue', 'close'` (Perl sem parêntese) também.
const RE_CHAMADA_GH = /(?:\(|\b(?:system|exec)\s)\s*\[?\s*['"]gh['"]\s*,\s*(?:\[\s*)?['"]([A-Za-z]+)['"]\s*,\s*['"]([A-Za-z]+)['"]/;

/**
 * Uma LINHA (de script lido, ou de corpo de heredoc) escreve no GitHub via
 * `gh` — forma de shell (mesma sequência `gh <família> <verbo>` de D2/D3) ou
 * forma de chamada (`RE_CHAMADA_GH`)? Compartilhada entre a leitura de
 * arquivo (tarefa 2) e a varredura de heredoc (tarefa 1) — mesma pergunta,
 * mesma resposta.
 */
function linhaEhEscritaGh(linha) {
  const chamada = RE_CHAMADA_GH.exec(linha);
  if (chamada) {
    const familia = chamada[1].toLowerCase();
    const verbo = chamada[2].toLowerCase();
    const verbos = VERBOS_ESCRITA[familia];
    if (verbos && verbos.has(verbo)) return true;
  }

  let toks;
  try { toks = tokensComAspas(linha); } catch { toks = linha.split(/\s+/).filter(Boolean).map((v) => ({ v, q: false })); }
  const idxComentario = toks.findIndex((t) => !t.q && t.v.startsWith("#"));
  const valores = (idxComentario === -1 ? toks : toks.slice(0, idxComentario)).map((t) => t.v);
  for (const padrao of PADROES_DE_ESCRITA) {
    const idx = indiceSequenciaGh(valores, padrao);
    if (idx === -1) continue;
    if (padrao[0] === "api") {
      if (comandoGhEhEscrita(valores.slice(idx + 1))) return true;
    } else {
      return true;
    }
  }
  return false;
}

/**
 * Lê `caminho` e devolve `{ linha, texto }` da primeira linha NÃO COMENTADA
 * (não começa com `#`, ignorando espaço à frente) que escreve no GitHub, ou
 * `null` (sem escrita, ou arquivo inexistente/ilegível — D4: "arquivo que não
 * existe ou não se lê passa").
 */
const RE_LINHA_EXECUTA = /\b(system|exec\w*|spawn\w*|popen|Popen|run|call|check_call|check_output|getoutput|Start-Process|Invoke-Expression|iex)\s*\(|\b(system|exec)\s+['"]|\$\(\s*gh\b|\bqx\s*[({\/]/;
// Crase executa em shell/perl/ruby; em JS é template literal (mensagem).
const RE_CRASE_EXECUTA = /`[^`]*\bgh\b/;

function lerEscritaEmArquivo(caminho) {
  let conteudo;
  try {
    conteudo = fs.readFileSync(caminho, "utf8");
  } catch {
    return null;
  }
  const linhas = conteudo.split("\n");
  const ehJs = /\.(c|m)?js$/i.test(caminho);
  for (let i = 0; i < linhas.length; i += 1) {
    let linha = linhas[i];
    if (/^\s*#/.test(linha)) continue;
    // Comentário de JS (revisão 3): os próprios gates citam `gh issue close`
    // na documentação, e `node hooks/gate-x.cjs` com payload no stdin — o
    // jeito que o perfil manda medir um gate — saía 2. Bloco fechado na
    // mesma linha sai antes, e o código depois dele é lido (revisão 4:
    // `/* x */ execSync("gh issue close 12")` passava).
    if (ehJs) {
      linha = linha.replace(/\/\*.*?\*\//g, " ");
      if (/^\s*(\/\/|\/\*|\*)/.test(linha)) continue;
    }
    // Revisão 3: `os.system("gh issue close 12")` num .py é um token só para
    // o tokenizador de shell e passava. O `gh` dentro de string só conta em
    // linha que CHAMA algo — mensagem que cita `'gh issue close'` não.
    if (linhaEhEscritaGh(linha) || ((RE_LINHA_EXECUTA.test(linha) || (!ehJs && RE_CRASE_EXECUTA.test(linha))) && textoTemEscritaGh(linha))) {
      return { linha: i + 1, texto: linha.trim() };
    }
  }
  return null;
}

/**
 * Isenção (D5): arquivo de nome `testa-*` RASTREADO pelo git no repo dele
 * (`git ls-files --error-unmatch`, o que inclui o que só está no stage),
 * mesmo alterado depois do commit, não é varrido. Não rastreado (mesmo
 * chamando-se `testa-*`) nunca é isento. Nome que não é `testa-*` nunca é
 * isento, mesmo rastreado. Git ausente ou erro qualquer → não isento
 * (conservador: some do lado errado nunca é "passa de graça").
 */
function arquivoIsento(caminho) {
  const base = path.basename(caminho);
  if (!/^testa-/.test(base)) return false;
  const dir = path.dirname(caminho);
  return gitDeHook(dir, ["ls-files", "--error-unmatch", base]) !== null;
}

/**
 * `caminhoBruto` (como apareceu no comando, ainda não resolvido) é um
 * arquivo que o gate nega executar? Devolve o achado (para a mensagem) ou
 * `null` (passa: arquivo isento, sem escrita, ou inexistente/ilegível).
 *
 * D5, exceção à isenção: `scripts/fechar-issue.cjs` (caminho absoluto ou
 * relativo terminado nisso) é negado PELO NOME, antes de qualquer leitura —
 * mesmo rastreado, mesmo sem conteúdo de escrita literal (o fechador oficial
 * monta o comando `gh` dinamicamente, o texto pode não bater com D2).
 *
 * `cwds` são as pastas em que o segmento pode rodar (#878): nega se em qualquer uma
 * delas o arquivo escreve. Caminho absoluto e o mesmo arquivo em todas: basta uma.
 */
function arquivoDeScriptExecutado(caminhoBruto, cwds) {
  const absoluto = path.isAbsolute(normalizarMsys(String(caminhoBruto)));
  if (cwds.length > MAX_CWDS && !absoluto) return { caminho: caminhoBruto, pastasDemais: true };
  for (const cwd of absoluto ? cwds.slice(0, 1) : cwds) {
    const achado = arquivoDeScriptNoCwd(caminhoBruto, cwd);
    if (achado !== null) return achado;
  }
  return null;
}

function arquivoDeScriptNoCwd(caminhoBruto, cwd) {
  const normalizado = String(caminhoBruto).replace(/\\/g, "/");
  if (/(^|\/)scripts\/fechar-issue\.cjs$/i.test(normalizado)) {
    return { caminho: caminhoBruto, linha: null, texto: null, ehFechaIssue: true };
  }

  let resolvido;
  try {
    const alvo = normalizarMsys(caminhoBruto);
    resolvido = path.isAbsolute(alvo) ? alvo : path.resolve(cwd, alvo);
  } catch {
    return null;
  }

  if (CONFERIDOS.has(resolvido)) return CONFERIDOS.get(resolvido);
  if (CONFERIDOS.size >= MAX_ARQUIVOS) return { caminho: caminhoBruto, arquivosDemais: true };
  const resultado = achadoNoArquivo(resolvido);
  CONFERIDOS.set(resolvido, resultado);
  return resultado;
}

function achadoNoArquivo(resolvido) {
  const achado = lerEscritaEmArquivo(resolvido);
  // A isencao chama o git, que e caro: so vale perguntar de arquivo que escreve.
  if (achado === null || arquivoIsento(resolvido)) return null;

  const sugereGitAdd = /^testa-/.test(path.basename(resolvido));
  return { caminho: resolvido, linha: achado.linha, texto: achado.texto, ehFechaIssue: false, sugereGitAdd };
}

// Acima disto, procurar o mesmo arquivo pasta por pasta estouraria o prazo do hook, que então libera.
const MAX_CWDS = 50;
// O mesmo prazo, somado: cada arquivo e lido uma vez por comando, e a conta para aqui.
const MAX_ARQUIVOS = 300;
const CONFERIDOS = new Map();

/**
 * Aplica as checagens D2/D3/D4/D5 a UM segmento (já separado por `;`, `&&`,
 * `||`, `|`, `(`, `)`, `{`, `}` via `segmentosParaGate`). `cwds` são os diretórios
 * ONDE ESTE SEGMENTO pode rodar (D4) — usados só para resolver caminho
 * relativo de arquivo executado.
 */
// Shells que leem o script da entrada padrão: `bash <<< 'x'` roda `x`.
const SHELLS_DE_HERE_STRING = new Set(["bash", "sh", "zsh", "ksh", "dash", "fish"]);

/**
 * Texto depois de CADA `<<<` que está FORA de aspas no segmento. O bash usa o
 * último here-string, e conferir só o primeiro deixava `bash <<< 'echo' <<< $'gh ...'`
 * passar (revisão de segurança do commit 6b306b39): todos são conferidos.
 */
function restosDepoisDeHereString(segmento) {
  const restos = [];
  let aspa = null;
  let ansi = false;
  for (let i = 0; i < segmento.length; i++) {
    const c = segmento[i];
    if (aspa) {
      if ((aspa === '"' || ansi) && c === "\\") { i++; continue; }
      if (c === aspa) aspa = null;
      continue;
    }
    if (c === "\\") { i++; continue; }
    if (c === "<" && segmento.startsWith("<<<", i)) { restos.push(segmento.slice(i + 3)); i += 2; continue; }
    if (c === "'" || c === '"') { ansi = segmento[i - 1] === "$"; aspa = c; }
  }
  return restos;
}

/** A palavra que o bash lê logo depois do `<<<` (com aspas, `$'...'` e contrabarra). */
function palavraDeHereString(resto) {
  const s = resto.replace(/^[ \t]+/, "");
  let palavra = "";
  let aspa = null;
  let ansi = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspa) {
      if ((aspa === '"' || ansi) && c === "\\" && i + 1 < s.length) { palavra += c + s[i + 1]; i++; continue; }
      if (c === aspa) aspa = null;
      palavra += c;
      continue;
    }
    if (/[\s;&|()<>]/.test(c)) break;
    if (c === "\\" && i + 1 < s.length) { palavra += c + s[i + 1]; i++; continue; }
    if (c === "'" || c === '"') { ansi = palavra.endsWith("$"); aspa = c; }
    palavra += c;
  }
  return palavra;
}

function processarSegmento(segmento, cwds) {
  const toks = tokensComAspas(segmento);
  if (toks.length === 0) return;

  const pos = posicaoDeComando(toks);
  if (pos !== null && (normalizarExecutavel(semVariavelColada(toks[pos].v)) === "gh" || cabecaViraGh(toks[pos].v))) {
    const subcomandos = toks.slice(pos + 1).map((t) => t.v);
    if (comandoGhEhEscrita(subcomandos, { familiaDesconhecidaEscreve: true })) {
      bloqueiaEscrita(segmento);
    }
    return;
  }

  // `source`/`.` (D4): `desempacotarWrapperDeString` sempre devolve
  // `ilegivel: true` para os dois (não têm forma de string) — bloquear ali
  // bloquearia toda `source`/`. x.sh` às cegas, mesmo com o arquivo lendo
  // limpo. Aqui o arquivo é LIDO em vez de bloqueado por padrão.
  const exeNorm = pos !== null ? normalizarExecutavel(toks[pos].v) : null;
  if (exeNorm === "source" || exeNorm === ".") {
    const arq = caminhoDeArquivoExecutado(toks, pos);
    const achado = arq === null ? null : arquivoDeScriptExecutado(arq, cwds);
    if (achado !== null) bloqueiaArquivo(achado);
    return;
  }

  // zerar-issues-14, tarefa 5 (achado 2): here-string que alimenta um shell
  // (`bash <<< 'x'`, `bash <<<$'x'`, com ou sem espaço) é o script, lido como o
  // `bash -c` dessa palavra. O `--` faz a palavra ser o script, nunca uma opção.
  // Revisao 2: shell que roda um ARQUIVO (`bash ./deploy.sh <<< "$x"`) le o
  // here-string como dado, nao como script. Palavra com `/` ou `.` antes do `<<<`,
  // que nao seja opcao, e o arquivo. `bash -o pipefail <<<` segue lido como script.
  // A primeira palavra que nao e opcao decide; `-s`/`-i` (soltos ou agrupados)
  // antes dela fazem o shell ler o script do stdin mesmo com argumento
  // (`bash -s ./x <<< ...`; revisao de seguranca do commit 4fb5da84), e `--` para.
  // Opcao com valor (`-o x`, `+O x`, `--rcfile x`, `--init-file x`) consome a
  // palavra seguinte, e `/dev/stdin`, `/dev/fd/0`, `/proc/self/fd/0` e `-` sao o
  // proprio stdin (revisao de seguranca do commit 4fb5da84).
  const argsAntes = pos === null ? [] : toks.slice(pos + 1);
  let rodaArquivo = false;
  for (let k = 0; k < argsAntes.length; k++) {
    const v = argsAntes[k].v;
    if (v.includes("<<<") || v === "--" || v === "-") break;
    if (/^[-+]/.test(v)) {
      if (/^-[A-Za-z]*[si]/.test(v)) break;
      if (/^[-+][A-Za-z]*[oO]$/.test(v) || /^--(rcfile|init-file)$/.test(v)) k += 1;
      continue;
    }
    // Falha fechada: caminho que passa por `dev` ou `proc` (`//dev/stdin`,
    // `/dev/./stdin`, `../../dev/fd/0`) pode ser o stdin, e caminho montado por
    // variavel ou substituicao nao se resolve aqui; nos dois o here-string e lido
    // como script (revisao de seguranca do commit d9edb887).
    const caminho = v.replace(/["']/g, "").replace(/\/+/g, "/");
    // Glob, til, chave e contrabarra tambem montam o caminho (`/de?/stdin`).
    rodaArquivo = /[/.]/.test(caminho) && !/(^|\/)(dev|proc)(\/|$)/.test(caminho) && !/[$`\\*?[\]{}~]/.test(caminho);
    break;
  }
  if (pos !== null && SHELLS_DE_HERE_STRING.has(exeNorm) && !rodaArquivo) {
    for (const resto of restosDepoisDeHereString(segmento)) {
      const palavra = palavraDeHereString(resto);
      if (palavra === "") continue;
      // O nome real do shell: o `fish` tem regra própria no desempacotador
      // (revisão de segurança do commit c66b56ee).
      const hs = desempacotarWrapperDeString(`${exeNorm} -c -- ${palavra}`);
      if (hs.ilegivel) bloqueiaIlegivel(segmento);
      if (hs.interno !== null) {
        for (const sub of segmentosParaGate(hs.interno)) processarSegmento(sub, cwds);
      }
    }
  }

  const { interno, ilegivel } = pos === null
    ? { interno: null, ilegivel: false }
    : desempacotarWrapperDeString(textoAPartir(toks, pos));
  if (ilegivel) {
    bloqueiaIlegivel(segmento);
  }
  if (interno !== null) {
    for (const sub of segmentosParaGate(interno)) {
      processarSegmento(sub, cwds);
    }
    return;
  }

  // D4: o segmento executa um ARQUIVO — interpretador (`bash|sh|node|python`,
  // sem `-c`/forma de string, já descartada acima) ou caminho direto
  // (`./x.sh`). Lê o arquivo (resolvido contra `cwds`) e nega por conteúdo
  // (D2 dentro dele) ou por nome (D5, `scripts/fechar-issue.cjs`).
  if (pos !== null) {
    const inline = codigoInline(toks, pos);
    if (inline !== null) {
      if (inline.ilegivel) bloqueiaIlegivel(segmento);
      if (textoTemEscritaGh(inline.codigo)) bloqueiaEscrita(segmento);
      // Sem return (revisão 3): `perl -Mfeature x.pl` achava "código" no
      // valor do `-M` e nunca lia o arquivo. O arquivo é conferido também.
    }
    const arq = caminhoDeArquivoExecutado(toks, pos);
    if (arq !== null) {
      const achado = arquivoDeScriptExecutado(arq, cwds);
      if (achado !== null) bloqueiaArquivo(achado);
      // Sem achado no arquivo, o segmento ainda passa pela W2 abaixo: o
      // "arquivo" pode não existir porque era outra coisa.
    }
  }

  // W2: rede de segurança para wrapper DESCONHECIDO — procura a sequência
  // `gh <família> <verbo>` em qualquer posição do segmento, fora de
  // comentário shell (`#` não citado). Mesma postura de `gate-fechar-issue.cjs`.
  const idxComentario = toks.findIndex((t) => !t.q && t.v.startsWith("#"));
  const toksSemComentario = idxComentario === -1 ? toks : toks.slice(0, idxComentario);
  const valores = toksSemComentario.map((t) => t.v);
  const primeiro = valores.length ? normalizarExecutavel(valores[0]) : null;
  // Revisao 7: depois de wrapper conhecido a W2 nao olhava, e `sudo $xgh pr merge 3` (variavel na
  // posicao de comando) passava. Com expansao na posicao de comando, a W2 olha dali em diante.
  const inicioW2 = primeiro !== null && !ehPrefixoOuWrapperConhecido(primeiro) ? 0
    : pos !== null && pos < valores.length && toks[pos].v.includes("$") ? pos : -1;
  if (inicioW2 !== -1) {
    const valoresW2 = valores.slice(inicioW2);
    for (const padrao of PADROES_DE_ESCRITA) {
      const idx = indiceSequenciaGh(valoresW2, padrao);
      if (idx === -1) continue;
      if (padrao[0] === "api") {
        // `api` decidido por flags — recolhe o resto do segmento a partir
        // dali e aplica a mesma checagem de `comandoGhEhEscrita`.
        if (comandoGhEhEscrita(valoresW2.slice(idx + 1))) bloqueiaEscrita(segmento);
      } else {
        bloqueiaEscrita(segmento);
      }
      return;
    }
  }
}

/**
 * Varre o TEXTO dos corpos de heredoc tratados como dado (D3) — mesma busca
 * de sequência de `linhaEhEscritaGh` (compartilhada com a leitura de arquivo
 * da tarefa 2), linha a linha, sem desempacotar wrapper.
 */
function verificarTextosDeHeredoc() {
  for (const corpo of TEXTOS_DE_HEREDOC) {
    for (const linha of corpo.split('\n')) {
      if (!linha.trim()) continue;
      if (linhaEhEscritaGh(linha)) bloqueiaEscrita(linha);
    }
  }
}

function main() {
  let ev;
  try {
    const bruto = fs.readFileSync(0, "utf8");
    if (!bruto.trim()) process.exit(0);
    ev = JSON.parse(bruto);
  } catch {
    process.exit(0);
  }
  if (!ev || ev.tool_name !== "Bash") process.exit(0);
  if (!Object.prototype.hasOwnProperty.call(ev, "agent_id")) process.exit(0);

  const projeto = ev.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  if (!bateriaLigada(path.resolve(projeto))) process.exit(0);

  const comando = ev.tool_input && ev.tool_input.command;
  if (typeof comando !== "string" || !comando) process.exit(0);
  // D14: corpo de heredoc analisado acima do teto barra antes de qualquer segmentacao.
  const tetoHeredoc = tetoDoAnalisado(comando);
  if (tetoHeredoc.excede) {
    process.stderr.write("BLOQUEADO pelo gate de subagente sem GitHub do rainforest-mind.\n\n" + mensagemDoTeto(tetoHeredoc));
    process.exit(2);
  }

  // D4: cwd EFETIVO de cada segmento de nível superior (`cd`/`pushd`/`popd`/
  // `env -C`/`git -C`, via a lib comum) — para resolver caminho relativo de
  // arquivo executado contra onde o comando de fato roda, não só o cwd do
  // payload. `cwdPorSegmento` segmenta pela mesma noção de fronteira de
  // comando; casamento por TEXTO (trim) entre as duas segmentações — falha
  // de casamento (wrapper de string, heredoc reprocessado) cai no cwd do
  // payload, conservador.
  let porSegmentoCwd = [];
  let porSegmentoCwdCru = [];
  try {
    // #752: o `>|` é redirecionamento, e a palavra seguinte é o arquivo.
    // #789 (D8): o mapa é montado sobre o texto com os corpos de heredoc que são
    // dado mascarados; o do texto cru é a reserva para o segmento que não casa.
    const textoMascarado = mascararCorposDeHeredoc(comando);
    porSegmentoCwd = cwdPorSegmento(textoMascarado, projeto, undefined, { noclobber: true });
    // Sem corpo mascarado os dois textos sao o mesmo: o mapa cru e o mesmo mapa.
    porSegmentoCwdCru = textoMascarado === comando ? porSegmentoCwd : cwdPorSegmento(comando, projeto, undefined, { noclobber: true });
  } catch {
    porSegmentoCwd = [];
    porSegmentoCwdCru = [];
  }
  // Indice por texto (trim) -> as pastas em que esse texto roda: o mesmo `bash x.sh` pode
  // aparecer duas vezes, em pastas diferentes. Pasta incerta (#878: `(cd b && ls); bash x.sh`
  // roda na pasta de antes do subshell) vale por todas as do comando.
  // Comando grande gera milhares de segmentos (corpo analisado linha a linha), e varrer
  // a lista a cada um era quadratico (revisao 3 do heredoc-inverter: +7,7 s com 16
  // corpos de 60 KB).
  const todasAsPastas = [...new Set([projeto, ...porSegmentoCwd.map((i) => i.cwd), ...porSegmentoCwdCru.map((i) => i.cwd)])];
  function indicePorTexto(lista) {
    const m = new Map();
    for (const item of lista) {
      const k = item.seg.trim();
      if (item.incerto) m.set(k, todasAsPastas);
      else if (!m.has(k)) m.set(k, [item.cwd]);
      else if (!m.get(k).includes(item.cwd)) m.get(k).push(item.cwd);
    }
    return m;
  }
  const indiceCwd = indicePorTexto(porSegmentoCwd);
  const indiceCwdCru = indicePorTexto(porSegmentoCwdCru);
  function cwdsDoSegmento(segmento) {
    const alvo = segmento.trim();
    if (indiceCwd.has(alvo)) return indiceCwd.get(alvo);
    if (indiceCwdCru.has(alvo)) return indiceCwdCru.get(alvo);
    return [projeto];
  }

  TEXTOS_DE_HEREDOC = [];

  // `cat x.sh | bash` (integração, 2026-09-28): o script chega ao
  // interpretador pelo pipe, e a segmentação por `|` separa os dois lados —
  // o interpretador fica sem arquivo e o `cat` parece leitura. Os arquivos do
  // `cat` que alimenta um interpretador sem `-c` são lidos como script.
  const reCatPipe = /\bcat((?:\s+(?:"[^"]*"|'[^']*'|[^\s|;&<>]+))+)\s*\|\s*(?:sudo\s+)?(?:bash|sh|zsh|dash|ksh|python3?|python2|py|node)\b(?!\s+-c\b)/g;
  let mCat;
  while ((mCat = reCatPipe.exec(comando)) !== null) {
    for (const tok of tokensComAspas(mCat[1])) {
      if (!tok.q && tok.v.startsWith("-")) continue;
      const achado = arquivoDeScriptExecutado(tok.v, todasAsPastas);
      if (achado !== null) bloqueiaArquivo(achado);
    }
  }

  for (const segmento of segmentosParaGate(comando)) {
    processarSegmento(segmento, cwdsDoSegmento(segmento));
  }
  verificarTextosDeHeredoc();

  process.exit(0);
}

if (require.main === module) main();

module.exports = { comandoGhEhEscrita, apiEhEscrita, VERBOS_ESCRITA, segmentosParaGate };
