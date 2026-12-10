#!/usr/bin/env node
// @categoria: guia
"use strict";
/* Portaria — NÚCLEO DE DECISÃO (Tarefas 2 e 3 do fluxo 9, D1–D7).
 * Protege contra: despacho de subagente fora do manifesto (padrao do plugin ou do repo)
 * Não protege contra: subagente declarado no manifesto com tools validadas
 *
 * Registrado como PreToolUse em `hooks/hooks.json` DO PLUGIN, com matcher de
 * despacho de subagente. Desde 2026-09-13 vale em TODA sessão em que o plugin
 * esteja habilitado, e não só neste repositório — que era o estado anterior,
 * herdado de a portaria ter nascido aqui dentro, e que fazia a regra 10
 * prometer portão onde não havia (Issue #241).
 *
 * Aqui é implementada a decisão fail-closed sobre admissão de subagente via
 * manifesto + estágio ativo. O manifesto é o `.rainforest/agentes.padrao.json`
 * embarcado no plugin, ou o `.rainforest/agentes.json` do repositório, que o
 * SUBSTITUI por inteiro quando existe.
 *
 * Exit 0: aprovado, linha de log anexada.
 * Exit 2: negado, motivo no stderr (fail-closed — sempre com motivo não-vazio).
 *
 * Modo captura (D7) mantido: primeira amostra em `.rainforest/portaria/amostra.json`.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { caminhoExecutavel } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { leveDaBranch, protheusAberto, temPastaDePlans } = require(path.join(__dirname, "lib", "caminho-leve.cjs"));

/**
 * Agentes que pertencem ao Claude Code, não a este repositório. Podem ser
 * declarados no manifesto (e precisam ser, senão a portaria os nega), mas nunca
 * terão `agents/<nome>.md` aqui — e não devem ter. Ver a Checagem 1 do `--lint`.
 */
const NATIVOS_DO_HARNESS = new Set(["Explore", "general-purpose", "claude-code-guide"]);

/**
 * Resolve a raiz do projeto seguindo precedência rigorosa:
 * 1. payload.cwd (cwd da sessão que despachou — fonte da verdade)
 * 2. process.env.CLAUDE_PROJECT_DIR
 * 3. process.cwd() (último recurso)
 *
 * O valor escolhido é normalizado para o toplevel do git (`git rev-parse --show-toplevel`)
 * porque payload.cwd pode ser um subdiretório do projeto. Se git falhar (não é repositório),
 * o caminho é usado como veio.
 *
 * Sobre a subida silenciosa do `git -C`, que a revisão levantou (rodada 2, AVISO):
 * `git -C <dir>` num diretório SEM `.git` próprio, mas aninhado em algum
 * repositório, devolve o toplevel do repositório de fora com exit 0 — o
 * `try/catch` só cobre "não há `.git` em lugar nenhum acima". A elaboração da
 * regra 11 documenta essa armadilha, e aqui ela é o comportamento QUERIDO, não
 * o acidente: `payload.cwd` é o cwd da sessão, então o repositório que o
 * envolve É o projeto em que aquela sessão está trabalhando, e é o manifesto
 * dele que deve valer. Subir é o que faz `payload.cwd` num subdiretório
 * (`<worktree>/hooks`) resolver para a raiz do worktree.
 *
 * O caso que sobraria — `payload.cwd` cair dentro de um repositório NÃO
 * relacionado que por coincidência tenha `.rainforest/agentes.json` e um fluxo
 * aberto cujo slug case com a branch de lá — não foi construído de forma
 * realista na revisão, e o caminho de falha é seguro: sem manifesto naquela
 * raiz, a decisão é "manifesto ausente", que nega. Fica registrado aqui em vez
 * de virar máquina nova, porque máquina para caso não demonstrado é código que
 * ninguém sabe se funciona.
 */
function raizDoProjeto(payload) {
  let caminho;
  if (payload && payload.cwd) {
    caminho = payload.cwd;
  } else if (process.env.CLAUDE_PROJECT_DIR) {
    caminho = process.env.CLAUDE_PROJECT_DIR;
  } else {
    caminho = process.cwd();
  }
  try {
    const toplevel = execFileSync(caminhoExecutavel("git"), ["-C", caminho, "rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return toplevel;
  } catch {
    return caminho;
  }
}

function gitSaida(cwd, args) {
  try {
    return execFileSync(caminhoExecutavel("git"), ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/* Issue #565, D1 do design 2026-10-21-portaria-aviso-bash: com o cwd da sessao fora de
 * repo git, o harness recusa `isolation: "worktree"` e a portaria recusava o agente que
 * escreve sem ele — nenhum caminho sobrava. Aqui a saida: o briefing declara numa linha
 * isolada `Worktree: <caminho absoluto>`, e a portaria confere que o caminho e um
 * worktree LINKADO (`--git-common-dir` diferente de `--git-dir`) cujo toplevel e o
 * proprio caminho. Devolve o toplevel conferido, ou null quando qualquer condicao falha.
 * O cwd dentro de repo devolve null sempre: ali `isolation` continua obrigatorio. */
function worktreeForaDeRepo(payload) {
  const cwd = payload && payload.cwd;
  if (!cwd || gitSaida(cwd, ["rev-parse", "--git-dir"]) !== null) return null;
  const prompt = (payload.tool_input && payload.tool_input.prompt) || "";
  const linha = String(prompt).match(/^Worktree:[ \t]*(\S.*?)[ \t]*\r?$/m);
  if (!linha || !path.isAbsolute(linha[1])) return null;
  const declarado = linha[1];
  const top = gitSaida(declarado, ["rev-parse", "--show-toplevel"]);
  const gitDir = gitSaida(declarado, ["rev-parse", "--absolute-git-dir"]);
  const comum = gitSaida(declarado, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!top || !gitDir || !comum) return null;
  const norm = (p) => path.resolve(p).split(path.sep).join("/").toLowerCase();
  if (norm(top) !== norm(declarado)) return null;
  if (norm(gitDir) === norm(comum)) return null;
  return top;
}

function obterBranch(raiz) {
  try {
    const branch = execFileSync(caminhoExecutavel("git"), ["-C", raiz, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return branch || null;
  } catch {
    return null;
  }
}

/* Branch padrao do repositorio (origin/HEAD, senao main ou master): o mesmo criterio
 * que o `leve` aplica no scripts/estado.cjs (branchPadrao la, nao exportada). Issue #430, D7. */
function branchEhPadrao(raiz, branch) {
  if (branch === "main" || branch === "master") return true;
  try {
    const ref = execFileSync(caminhoExecutavel("git"), ["-C", raiz, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return ref.replace(/^origin\//, "") === branch;
  } catch {
    return false;
  }
}

function primeiroEstagioAberto(estado) {
  const ordem = ["design", "plano", "executar", "revisar", "verificar", "fechar"];
  for (const est of ordem) {
    if (estado[est] && estado[est].status && estado[est].status !== "ok" && estado[est].status !== "aprovado") {
      return est;
    }
  }
  return null;
}

function obterOutrosWorktreesComFluxoAberto(raiz) {
  try {
    const saida = execFileSync(caminhoExecutavel("git"), ["-C", raiz, "worktree", "list", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const linhas = saida.trim().split("\n").filter(Boolean);
    const worktrees = [];
    const vistos = new Set();

    for (const linha of linhas) {
      // Formato: "worktree /caminho"
      const m = linha.match(/^worktree\s+(.+)$/);
      if (!m) continue;

      const caminhoWorktree = m[1].trim();

      // Verifica se não é o mesmo diretório (normaliza para comparação)
      const raizNorm = path.normalize(raiz);
      const wtNorm = path.normalize(caminhoWorktree);
      if (raizNorm === wtNorm) {
        continue; // É o mesmo — pula
      }

      // Tenta ler o estado para este worktree
      const dirEstado = path.join(caminhoWorktree, "docs", "rainforest", "estado");
      if (fs.existsSync(dirEstado)) {
        try {
          const arquivos = fs.readdirSync(dirEstado).filter(f => f.endsWith(".json"));
          for (const arquivo of arquivos) {
            try {
              const conteudo = fs.readFileSync(path.join(dirEstado, arquivo), "utf8");
              const estado = JSON.parse(conteudo);
              if (estado && typeof estado === "object" && estado.slug) {
                // Verifica se tem fluxo aberto (algum estágio não fechado) —
                // e já guarda qual, reaproveitando este parse (evita reabrir
                // o JSON depois, no worktree errado ou no certo).
                const estagioAberto = primeiroEstagioAberto(estado);
                if (estagioAberto) {
                  const chave = `${estado.slug}/${estagioAberto}`;
                  if (vistos.has(chave)) continue;
                  vistos.add(chave);
                  worktrees.push({ slug: estado.slug, arquivo, caminho: caminhoWorktree, estagio: estagioAberto });
                  break;
                }
              }
            } catch {
              // Ignora arquivo inválido
            }
          }
        } catch {
          // Ignora erro ao ler diretório
        }
      }
    }

    return worktrees;
  } catch {
    return [];
  }
}

function formatarOutrosWorktreesAbertos(outrosWorktrees) {
  let trecho = `  outros worktrees em fluxo aberto (slug e estágio):\n`;
  for (const wt of outrosWorktrees) {
    const estagioStr = wt.estagio || "?";
    trecho += `    - slug: ${wt.slug}, estágio: ${estagioStr}\n`;
  }
  return trecho;
}

function negar(motivo) {
  if (motivo) {
    process.stderr.write(motivo);
    if (!motivo.endsWith('\n')) process.stderr.write('\n');
  }
  process.exit(2);
}

/* Toggle `agente-folha` (D6 do design 2026-09-24-revisor-folha), mesma forma
 * de `contratoVereditoLigado()` em `scripts/estado.cjs`: le `ligado()` de
 * `hooks/lib/config.cjs` com o projeto resolvido como os outros toggles
 * resolvem — aqui `raiz`, a raiz do projeto ja resolvida por
 * `raizDoProjeto()`, nunca a raiz do plugin. Erro de leitura cai para o lado
 * de LIGADO (mesmo fail-safe de `ligado()`), entao instalacao com config.cjs
 * indisponivel continua negando o aninhamento — nao libera por acidente.
 */
function agenteFolhaLigado(raiz) {
  const { ligado } = require("./lib/config.cjs");
  return ligado('agente-folha', { projeto: raiz });
}

/* Trilho de fluxo do repositorio (Issue #430, D3): "rainforest" se existe
 * docs/rainforest/estado/, "protheus" se ha docs/plans/*.gates.json, null se nao
 * ha trilho. Mesmo criterio de detectarTrilho em hooks/aviso-fluxo.cjs. Sem como
 * ler docs/plans, nao ha trilho: a portaria nao barra por palpite. */
function detectarTrilhoFluxo(raiz) {
  if (fs.existsSync(path.join(raiz, "docs", "rainforest", "estado"))) return "rainforest";
  const dirPlans = path.join(raiz, "docs", "plans");
  if (!fs.existsSync(dirPlans)) return null;
  let arquivos;
  try {
    arquivos = fs.readdirSync(dirPlans);
  } catch (_) {
    return null;
  }
  return arquivos.some((f) => f.endsWith(".gates.json")) ? "protheus" : null;
}

/* Os quatro agentes do fluxo rainforest que tem equivalente no trilho protheus
 * (design 2026-12-10-portaria-protheus, D2). Com o prefixo `rainforest-mind:` ou
 * nu; outro prefixo (`protheus:...`) nao e deste plugin. */
const AGENTES_DO_FLUXO_RAINFOREST = new Set(["planejador", "executor", "revisor", "tester"]);
function agenteDoFluxoRainforest(bruto) {
  if (typeof bruto !== "string") return false;
  const i = bruto.indexOf(":");
  if (i !== -1 && bruto.slice(0, i) !== "rainforest-mind") return false;
  return AGENTES_DO_FLUXO_RAINFOREST.has(i === -1 ? bruto : bruto.slice(i + 1));
}

function normalizarNomeAgente(nome) {
  if (!nome || typeof nome !== "string") return null;
  // Remove prefixo tipo 'rainforest-mind:' se existir
  if (nome.includes(":")) {
    return nome.split(":").pop();
  }
  return nome;
}

/* Lê `tools:` do frontmatter do agente e devolve TRES estados, nao dois.
 *
 * A versao anterior devolvia uma lista, e lista vazia servia para duas coisas
 * incompativeis: "o agente nao declara tools" e "declara, mas eu nao entendi o
 * formato". Os dois caiam no mesmo `if (tools.length > 0)` do chamador, que
 * PULA a checagem — ou seja, formato que o parser nao entendia virava
 * liberacao. Foi o critico da rodada 2 da revisao, reproduzido em sandbox:
 * duas declaracoes YAML equivalentes, uma com hifen indentado e outra com o
 * hifen na mesma coluna da chave (as duas validas), davam deny e ALLOW.
 *
 *   { declarado: false, tools: null }  -> nao ha chave `tools:`; pula a
 *                                        checagem, que e o que D3 passo 6 manda
 *                                        para agente sem declaracao.
 *   { declarado: true,  tools: [...] } -> entendi; confere contra a allowlist.
 *   { declarado: true,  tools: null }  -> ha `tools:` e eu NAO consegui ler.
 *                                        NEGA. Nao ha terceira opcao honesta:
 *                                        nao da para afirmar que um agente e
 *                                        read-only a partir de um texto que
 *                                        nao foi lido.
 *
 * Formatos aceitos: inline com virgula (`tools: Read, Grep, Glob`) e lista de
 * bloco YAML com ou sem indentacao. Quem escrever `tools: *` ou qualquer coisa
 * que nao seja lista de nomes cai no terceiro estado, e nega — que e o certo:
 * `*` e todas as ferramentas.
 *
 * A DETECCAO DA CHAVE NAO E BUSCA LITERAL, e a razao e o historico: a rodada 2
 * reprovou por indentacao (`- Nome` sem espaco antes do hifen), e a rodada 3
 * reprovou o conserto dela por espacamento — `tools :`, com espaco antes dos
 * dois-pontos, e YAML valido (`yaml.safe_load("tools :\n- Write\n")` devolve
 * `{'tools': ['Write']}`) e o regex `/^tools:/` nao casava, entao a chave
 * PRESENTE caia no estado "nao declarado" e a checagem era pulada. Duas rodadas
 * na mesma funcao, o mesmo furo por portas diferentes.
 *
 * Perseguir variante de YAML com regex literal e jogo perdido, entao aqui a
 * frontmatter e varrida por CHAVE DE TOPO — `<nome>` seguido de espacos
 * opcionais, dois-pontos, e o resto da linha —, e `tools` e escolhida pelo
 * nome. Qualquer espacamento em volta dos dois-pontos passa a ser irrelevante
 * por construcao, e nao por mais um caso previsto. `\r` de arquivo em CRLF cai
 * fora antes da comparacao.
 */
const RE_CHAVE_DE_TOPO = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/;

/**
 * Resolve o runtime efetivo baseado em precedência:
 * 1. Linha isolada `Runtime: codex` ou `Runtime: claude` no prompt → retorna esse valor
 * 2. Senão, `agentConfig.runtime` → retorna esse valor se for válido
 * 3. Senão → retorna "claude" (default)
 *
 * O prompt é buscado por linha isolada case-insensitive:
 * `/^\s*runtime:\s*codex\s*$/im` → "codex"
 * `/^\s*runtime:\s*claude\s*$/im` → "claude"
 *
 * Retorna sempre "claude" ou "codex".
 */
function runtimeEfetivo(agentConfig, prompt) {
  // Procura linha isolada no prompt (case-insensitive)
  if (prompt && typeof prompt === "string") {
    // Linha isolada: `Runtime: codex`
    if (/^\s*runtime:\s*codex\s*$/im.test(prompt)) {
      return "codex";
    }
    // Linha isolada: `Runtime: claude` ou sem linha
    if (/^\s*runtime:\s*claude\s*$/im.test(prompt)) {
      return "claude";
    }
  }

  // Se não há linha no prompt, usa o manifesto
  if (agentConfig && agentConfig.runtime) {
    return agentConfig.runtime;
  }

  // Default
  return "claude";
}

/**
 * Extrai os sensores pedidos pelo briefing — linha(s) isolada(s) no prompt,
 * mesmo estilo da linha `Runtime:` (Tarefa 6 de 2026-09-14, campo `sensores`
 * do manifesto). Formato aceito:
 *
 *   Sensor: <nome>
 *
 * Isolada, case-insensitive, uma por linha — e pode haver mais de uma. TODAS
 * contam: a pergunta que o portao faz e "algum sensor pedido cai fora da
 * lista do manifesto", entao um `Sensor: ok` numa linha nao pode mascarar um
 * `Sensor: fora` em outra. E a mesma armadilha que `RE_CHAVE_DE_TOPO` evita
 * para `tools:` — aqui espalhada por varias linhas do prompt, em vez de uma
 * chave so no frontmatter.
 *
 * Tres estados, no mesmo espirito de `parseToolsDoFrontmatter`:
 *   { pedidos: [], invalida: false }    -> nenhuma linha `Sensor:` no prompt —
 *                                          a tarefa nao pede sensor nenhum.
 *   { pedidos: [...], invalida: false } -> uma ou mais linhas, todas com nome
 *                                          que a portaria consegue ler.
 *   { pedidos: [...], invalida: true }  -> ha linha `Sensor:` cujo valor nao e
 *                                          um nome (vazio, com espaco, etc).
 *                                          Nao da pra afirmar "nao pediu nada"
 *                                          a partir de uma linha que nao foi
 *                                          lida — o chamador nega.
 */
function sensoresPedidosDoPrompt(prompt) {
  if (!prompt || typeof prompt !== "string") return { pedidos: [], invalida: false };

  const linhas = prompt.split("\n").map((l) => l.replace(/\r$/, ""));
  const pedidos = [];
  let invalida = false;

  for (const linha of linhas) {
    const m = linha.match(/^\s*sensor\s*:\s*(.*)$/i);
    if (!m) continue;
    const valor = m[1].trim();
    if (/^[A-Za-z0-9_-]+$/.test(valor)) {
      pedidos.push(valor);
    } else {
      invalida = true;
    }
  }

  return { pedidos, invalida };
}

function parseToolsDoFrontmatter(frontmatter) {
  // `\r` some para que arquivo em CRLF nao mude o resultado.
  const linhas = String(frontmatter).split("\n").map((l) => l.replace(/\r$/, ""));

  let iChave = -1;
  let inline = "";
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(RE_CHAVE_DE_TOPO);
    if (m && m[1] === "tools") {
      iChave = i;
      inline = m[2].trim();
      break;
    }
  }

  if (iChave === -1) return { declarado: false, tools: null };

  // Nome de tool e identificador: letra, digito, `_` ou `-`. `*`, `all`, chave
  // de YAML de fluxo — nada disso e lista de nomes, e cai no terceiro estado.
  const soNomes = (lista) =>
    lista.length > 0 && lista.every((t) => /^[A-Za-z0-9_-]+$/.test(t));

  // Valor na MESMA linha da chave: lista inline separada por virgula.
  if (inline && !inline.startsWith("-")) {
    const tools = inline.split(",").map((t) => t.trim()).filter(Boolean);
    return { declarado: true, tools: soNomes(tools) ? tools : null };
  }

  // Lista de bloco: as linhas SEGUINTES, com indentacao ou sem.
  const tools = [];
  for (let i = iChave + 1; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha.trim()) continue; // linha vazia dentro do bloco
    const item = linha.match(/^[ \t]*-[ \t]*(.+?)[ \t]*$/);
    if (item) {
      tools.push(item[1].replace(/^["']|["']$/g, ""));
      continue;
    }
    break; // primeira linha que nao e item encerra o bloco (outra chave, etc.)
  }

  // Chave presente e ZERO item lido — terceiro estado, nega. Este ramo ficou
  // sem teste na rodada 3 (a mutacao para `declarado: false` deixava a bateria
  // VERDE), e agora tem: caso 12 de testa-portaria-tools-bloco.cjs.
  return { declarado: true, tools: soNomes(tools) ? tools : null };
}

function validarToolsAowlist(tools) {
  const allowlist = ["Read", "Grep", "Glob"];
  for (const tool of tools) {
    if (!allowlist.includes(tool)) {
      return tool;
    }
  }
  return null;
}

function obterDefinicaoAgente(raiz, nomeAgente, agentesDir) {
  // Se agentesDir for passado, usa-o diretamente
  if (agentesDir) {
    const caminho = path.join(agentesDir, `${nomeAgente}.md`);
    if (fs.existsSync(caminho)) {
      try {
        return fs.readFileSync(caminho, "utf8");
      } catch {
        return null;
      }
    }
    return null;
  }

  // Caso padrão: tenta `.claude/agents/<nome>.md` primeiro, depois `agents/<nome>.md`
  const caminhos = [
    path.join(raiz, ".claude", "agents", `${nomeAgente}.md`),
    path.join(raiz, "agents", `${nomeAgente}.md`),
  ];

  for (const caminho of caminhos) {
    if (fs.existsSync(caminho)) {
      try {
        return fs.readFileSync(caminho, "utf8");
      } catch {
        // Arquivo ilegível — passa para o próximo
      }
    }
  }

  return null; // Arquivo não encontrado
}

// Frontmatter do arquivo do agente lido SEM linha `tools:` (herda todas as
// ferramentas). So chamada para o nao declarado com `escreve` true, que o
// `inferirConfigNaoDeclarado` ja validou: o nome e seguro e o arquivo existe.
function frontmatterSemLinhaTools(raiz, nomeAgente) {
  const def = obterDefinicaoAgente(raiz, nomeAgente);
  const fmMatch = def && def.match(/^---\n([\s\S]*?)\n---/);
  return Boolean(fmMatch) && !parseToolsDoFrontmatter(fmMatch[1]).declarado;
}

function inferirConfigNaoDeclarado(raiz, nomeAgente) {
  // Agente fora do manifesto nao e mais barrado (issue #264) — mas tambem nao
  // pode ser presumido read-only. Presumir desligaria a regra 11 justamente
  // para os agentes que mais precisam dela: os de OUTRO plugin, que sao, por
  // definicao, os que nao estao declarados aqui. `protheus-implementer` tem
  // Write e Edit no frontmatter; entrar como read-only seria pior do que o
  // deny que esta funcao substitui.
  //
  // `escreve: true` sai com EVIDENCIA de escrita — uma tool fora da allowlist
  // read-only, ou frontmatter SEM linha `tools:` (D3 passo 3, 2026-10-28): no
  // Claude Code o agente sem `tools:` herda todas as ferramentas, Write incluso.
  // Todo o resto (arquivo fora de alcance, sem frontmatter, `tools:` em formato
  // que a portaria nao le) sai como `escreve: false` com `conferido: false`, que e o allow MARCADO da
  // rodada 4 da revisao: quem ler o log distingue "conferi e e read-only" de
  // "nao deu para conferir".
  //
  // Em repo de consumidor o arquivo quase sempre esta fora de alcance — os
  // agentes vem do cache do plugin. Entao o caminho comum e allow marcado, e a
  // regra 11 so morde o agente cujo frontmatter a portaria conseguiu ler. E
  // menos do que o ideal, e e honesto no log, que e o que o ideal exige.
  const base = { estagios: null, escreve: false, conferido: false };

  // O nome vira CAMINHO em `obterDefinicaoAgente` (`<dir>/<nome>.md`), e desde a
  // #264 ele chega aqui sem ter passado por manifesto nenhum — antes, nome fora
  // do manifesto era negado antes de virar caminho. `../../..` nao vaza nada (o
  // conteudo so alimenta um regex de frontmatter e vira um booleano), mas ler
  // fora da pasta de agentes nunca e o que esta funcao quer, e a checagem custa
  // uma linha. Um segmento simples, sem separador e sem `..`.
  if (!/^[A-Za-z0-9._-]+$/.test(nomeAgente) || nomeAgente.includes("..")) return base;

  const def = obterDefinicaoAgente(raiz, nomeAgente);
  if (!def) return base;

  const fmMatch = def.match(/^---\n([\s\S]*?)\n---/);
  if (!fmMatch) return base;

  const { declarado: temTools, tools } = parseToolsDoFrontmatter(fmMatch[1]);
  // `semTools` marca a inferencia por heranca: em repo sem trilho a regra 11
  // (isolation) a dispensa, para nao barrar quem so herdou tools.
  if (!temTools) return { estagios: null, escreve: true, conferido: true, semTools: true };
  if (!tools) return base;

  return { estagios: null, escreve: Boolean(validarToolsAowlist(tools)), conferido: true };
}

function gravarAmostra(raiz, payload) {
  /* Captura primeira amostra apenas (D7 do fluxo 9).
   *
   * Só escreve quando o projeto aberto É o próprio plugin. A amostra existe
   * para virar DOCUMENTAÇÃO VERSIONADA daqui — o payload real em que o parser
   * se fixou, commitado ao lado do código que o lê. Num repositório de
   * cliente ela não tem leitor nem destino: ninguém vai commitá-la, e o que
   * sobra é uma pasta não rastreada aparecendo no `git status` de outra
   * pessoa.
   *
   * Achado em 2026-09-14, no `executar` da D6: a prova do log fora do repo
   * falhou porque `<repo>/.rainforest/portaria/` continuava nascendo. O log
   * já tinha saído; era esta função. Mover o log e deixar a amostra teria
   * resolvido o sintoma medido e mantido a causa — repo alheio sujo do mesmo
   * jeito, por outro caminho.
   */
  const raizDoPlugin = path.resolve(__dirname, "..");
  if (path.resolve(raiz) !== raizDoPlugin) {
    return;
  }

  const dir = path.join(raiz, ".rainforest", "portaria");
  const amostraPath = path.join(dir, "amostra.json");

  if (!fs.existsSync(amostraPath)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = amostraPath + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", "utf8");
      fs.renameSync(tmp, amostraPath);
    } catch {
      // Falha de gravacao nao pode travar a sessao do usuario.
    }
  }
}

/* Uma linha JSON autocontida por decisão (D4), append-only.
 *
 * `escreveConferido` só aparece na linha quando é `false`: linha de `allow` sem
 * o campo significa allow conferido, que é o caso comum, e o log não paga um
 * campo em toda linha para dizer "nada de anormal". Quando aparece, diz que a
 * portaria aprovou SEM ter conseguido verificar o `escreve: false` do manifesto
 * (arquivo do agente ausente, sem frontmatter, ou sem `tools:`).
 *
 * `extra` acrescenta campos à linha. Existe para o allow de `escreve: true`
 * registrar SOB QUE isolamento a escrita foi aprovada: um log que diz "agente
 * que escreve rodou" sem dizer "isolado" não responde a pergunta pela qual ele
 * é evidência de primeira classe.
 */
/* A raiz de DADOS do rainforest — onde o log de despacho mora (D6 de
 * 2026-09-13) e de onde sai o `agentes.extra.json` do usuario (issue #264).
 *
 * O nome diz a coisa, nao o consumidor: desde a #264 o log nao e mais o unico
 * que pergunta, e um segundo helper com outro nome para a mesma resolucao seria
 * a duplicacao que a #259 registra neste mesmo repositorio.
 *
 * Antes: `<projeto>/.rainforest/portaria/`. Enquanto a portaria valia só neste
 * repositório isso era invisível — a linha está no `.gitignore` daqui. Valendo
 * em todo repo, passaria a criar pasta não rastreada dentro de repositório de
 * cliente, aparecendo no `git status` de outra pessoa. Sujar repo alheio é a
 * versão pequena de alterar o ambiente do usuário, que a regra 15 proíbe.
 *
 * Agora: a raiz de DADOS, pelo `hooks/lib/raiz.cjs`, que já existe e já é
 * testado. Medido em 2026-09-13, desta árvore e de um repo de cliente: os dois
 * resolvem para a raiz global do usuário. `RFM_ROOT` é o nível 1 dessa cadeia,
 * então bateria se isola apontando para caixa de areia — nenhum teste escreve
 * na pasta pessoal de verdade.
 *
 * A divergência, de propósito: um repositório que tenha o PRÓPRIO `.rainforest`
 * com `FOCO.md` ou `ideias.jsonl` mantém o log lá. Esse repo optou por ter
 * dados do rainforest, e o log acompanha a raiz que governa.
 *
 * O campo `repo` entra em cada linha porque, centralizado, o log deixa de dizer
 * por vizinhança de onde veio cada decisão.
 */
function raizDeDados(raiz) {
  try {
    const { resolverRaiz } = require("./lib/raiz.cjs");
    const r = resolverRaiz({ cwd: raiz });
    if (r && r.raiz) return r.raiz;
  } catch {
    // Resolver quebrado não pode derrubar a decisão: o log é trilha, não portão.
  }
  // Último recurso: o comportamento antigo. Perder a trilha é ruim; não decidir
  // é pior.
  return path.join(raiz, ".rainforest");
}

function gravarDespacho(raiz, decisao, agente, estagio, sessao, motivo, escreveConferido, extra) {
  // Append-only log de despachos (D4)
  const dir = path.join(raizDeDados(raiz), "portaria");
  const logPath = path.join(dir, "despachos.jsonl");

  try {
    fs.mkdirSync(dir, { recursive: true });

    const entrada = {
      ts: new Date().toISOString(),
      repo: raiz,
      agente,
      estagio,
      decisao,
      sessao,
    };

    if (motivo) {
      entrada.motivo = motivo;
    }

    if (escreveConferido === false) {
      entrada.escreve_conferido = false;
    }

    if (extra && typeof extra === "object") {
      Object.assign(entrada, extra);
    }

    const linha = JSON.stringify(entrada) + "\n";
    fs.appendFileSync(logPath, linha, "utf8");
  } catch (err) {
    /* Falha de gravacao nao pode travar a sessao do usuario — mas tambem nao
     * pode ser calada (D8 de 2026-09-13).
     *
     * Enquanto o log era arquivo ignorado do proprio repo, uma linha perdida
     * era uma linha perdida. Depois da D6 ele e a UNICA trilha que atravessa
     * repositorios, e trilha que perde linha em silencio e pior que nao ter
     * trilha — porque parece ter. Auditar depois um log com buraco invisivel e
     * concluir "nao houve despacho" e exatamente o erro que ele existe para
     * impedir.
     *
     * Continua nao-fatal de proposito: o log e trilha, nao portao. Barrar
     * trabalho porque o disco encheu seria dar ao log um poder que a decisao
     * de admissao nunca lhe deu.
     */
    const detalhe = (err && err.message) ? err.message : String(err);
    process.stderr.write(
      `portaria: a decisao valeu, mas a linha do log NAO foi gravada em ${logPath} — ${detalhe}\n`
    );
  }
}

function main() {
  // Ler payload do stdin
  let bruto = "";
  try {
    bruto = fs.readFileSync(0, "utf8");
  } catch {
    // Stdin ilegível: libera sem log. A política é a mesma dos quatro gates irmãos.
    process.exit(0);
  }

  if (!bruto.trim()) {
    // Payload vazio: libera sem log.
    process.exit(0);
  }

  let payload;
  try {
    payload = JSON.parse(bruto);
  } catch {
    // Payload JSON inválido: libera sem log.
    process.exit(0);
  }

  // Agora temos payload válido — resolver a raiz DO PROJETO. Fora de repo (#565, D1), a
  // raiz é o worktree que o briefing declara e a portaria confere.
  const worktreeDeclarado = worktreeForaDeRepo(payload);
  const raiz = worktreeDeclarado || raizDoProjeto(payload);

  // Extrai nome do agente (com normalização)
  const nomeAgenteBruto = payload.tool_input && payload.tool_input.subagent_type;
  if (!nomeAgenteBruto) {
    negar("Campo tool_input.subagent_type ausente no payload");
  }

  // Grava amostra (primeira captura vence) — SÓ após validar que subagent_type existe
  gravarAmostra(raiz, payload);

  const nomeAgente = normalizarNomeAgente(nomeAgenteBruto);
  if (!nomeAgente) {
    negar("Nome do agente inválido");
  }

  const sessao = payload.session_id || "desconhecida";

  // O estágio ativo é resolvido AQUI, antes da primeira negação possível, e a
  // ORDEM DAS DECISÕES não muda com isso: manifesto ausente continua negando
  // antes de qualquer outra coisa. O que muda é o log.
  //
  // Até 2026-09-02 toda negação anterior ao passo 4 gravava `estagio: "?"`,
  // porque o resolver só rodava depois. O log é evidência de primeira classe
  // (D4), e a linha que não diz em que estágio a sessão estava não responde a
  // pergunta para a qual ela existe — "quem rodou, quando, em qual estágio".
  // Medido no dia em que isto foi consertado: cinco negações de `executor`, em
  // duas sessões distintas, todas com `?`, e ninguém conseguia dizer pelo log
  // se o problema era o agente ou o estágio.
  //
  // `resolver` devolve null quando nenhum fluxo aberto casa com a branch, e
  // ESTOURA quando a instalação está quebrada (`scripts/estado.cjs` fora do
  // lugar, erro de sintaxe, I/O). Os dois negam, mas por motivos diferentes, e
  // aqui o erro é apenas GUARDADO — nunca engolido.
  //
  // A diferença não é cosmética. Antecipar esta resolução só para o log quase
  // custou a mensagem do caso 15 da bateria: com um `catch` que zerasse o
  // resultado, instalação quebrada passaria a negar dizendo "sem estágio ativo
  // — abra um fluxo", mandando consertar o que não estava errado. O erro sobe
  // no passo 4, onde a rede de `main` o transforma em exit 2 com "falha
  // interna", que é a mensagem que aponta para o conserto certo.
  let estResult = null;
  let estErro = null;
  try {
    estResult = require("./lib/estagio-ativo.cjs").resolver({ cwd: raiz });
  } catch (err) {
    estErro = err;
  }
  const estagioLog = (estResult && estResult.estagio) || "?";

  // D4 do design 2026-09-24-revisor-folha: agente despachado e FOLHA, nao
  // despacha agente (regra 10). `agent_id` so aparece no payload do
  // `PreToolUse` quando a chamada de `Agent` sai de DENTRO de outro
  // subagente (confirmado ao vivo na tarefa 1, `docs/rainforest/pesquisas/
  // 2026-09-24-revisor-folha-payload.md`) — a janela principal nunca traz a
  // chave. Fica ANTES das checagens de manifesto: os 9 agentes do plugin ja
  // perdem a ferramenta `Agent` no proprio frontmatter (D4, tarefa 4), e esta
  // camada e o reforco que cobre os nativos do harness (`general-purpose`,
  // `Explore`) e qualquer agente de outro plugin — nenhum dos quais este
  // portao teria como negar mais adiante, no manifesto, sem reescrever a
  // logica de admissao inteira so para este caso. PRESENCA da chave, nao
  // truthiness: `agent_id: ""` passava (revisao de 2026-09-24) — valor estranho
  // e duvida, e duvida fecha.
  if (Object.prototype.hasOwnProperty.call(payload, "agent_id") && agenteFolhaLigado(raiz)) {
    const motivo =
      `agent_type '${payload.agent_type || "desconhecido"}' despachou '${nomeAgente}' pela ferramenta Agent — ` +
      `agente despachado e FOLHA e nao despacha agente (regra 10): faca o trabalho sozinho e, se nao couber, ` +
      `devolva resultado parcial com a lista explicita do que nao conferiu — quem particiona e quem despachou, nunca a folha. ` +
      `Para desligar nesta arvore: "agente-folha": false em .rainforest/config.json do projeto.`;
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo);
    negar(motivo);
  }

  // Design 2026-12-10-portaria-protheus (#795), D1-D5: repositorio do trilho
  // protheus (docs/plans/*.gates.json, sem docs/rainforest/estado/) nao recebe os
  // agentes do fluxo rainforest. Mesmo criterio do `estado.cjs iniciar`, que ja
  // recusa abrir fluxo ali. Vem antes do manifesto e nao olha estagio, `leve` nem
  // `protheusLibera`: o despacho de 2026-12-07 passou justamente porque o trilho
  // protheus estava aberto para a branch. A recusa e sobre qual plugin atende o
  // repositorio, nao sobre o estagio.
  if (detectarTrilhoFluxo(raiz) === "protheus" && agenteDoFluxoRainforest(nomeAgenteBruto)) {
    const equivalente = {
      planejador: "/protheus:plan",
      executor: "/protheus:implement (protheus:protheus-implementer)",
      revisor: "protheus:protheus-reviewer e protheus:protheus-spec-reviewer",
      tester: "/protheus:test-web (E2E de tela) ou /protheus:qa",
    }[nomeAgente];
    const motivo =
      `'${nomeAgenteBruto}' e agente do fluxo rainforest, e este repositorio segue o trilho protheus ` +
      `(docs/plans/*.gates.json, sem docs/rainforest/estado/). Use o equivalente do plugin protheus: ${equivalente}. ` +
      `Documentador, depurador, arqueologo e os agentes de leitura continuam liberados. ` +
      `Se este repositorio tambem usa o fluxo do rainforest (script ou doc que nao e AdvPL/TLPP), ` +
      `crie docs/rainforest/estado/ e ele passa a ser repositorio misto.`;
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo);
    negar(motivo);
  }

  // Carrega manifesto. TRÊS níveis, e só um deles soma:
  //
  //   1. `<plugin>/.rainforest/agentes.padrao.json`  — a base embarcada
  //   2. `<raiz de dados>/agentes.extra.json`        — do usuário, SOMA sobre a base
  //   3. `<repo>/.rainforest/agentes.json`           — SUBSTITUI os dois por inteiro
  //
  // O nível 3 continua substituindo, e o porquê é o de D3 (2026-09-13): merge
  // apagaria a diferença entre "não declarei" e "declarei e tirei", que é
  // justamente a diferença que este portão decide. Um repo que precise barrar o
  // `executor` tem de conseguir barrá-lo, e com merge ele voltaria pelo padrão.
  // Substituição também deixa o arquivo legível sozinho — o que está escrito
  // nele é o que vale, sem simular a fusão de cabeça.
  //
  // O nível 2 é da issue #264 e NÃO reabre aquela porta, porque mora fora do
  // repositório e é declaração do USUÁRIO, não do projeto — quando o projeto
  // fala (nível 3), ele cala os dois de cima, inclusive este.
  //
  // O caso medido: em repo de trabalho que usa outro plugin de domínio, a skill
  // daquele plugin despachou `protheus-implementer` e a portaria negou por "não
  // consta no manifesto". A única saída que a mensagem oferecia era criar o
  // `agentes.json` do repo — que substitui por inteiro, ou seja, copiar à mão os
  // doze agentes do rainforest para acrescentar três, numa cópia que congela no
  // tempo: a próxima versão do plugin que acrescente um agente não chega lá, e
  // ninguém é avisado. O preço da configuração ficou maior que o que ela libera,
  // e o efeito foi o fluxo do outro plugin morto. Não é hipótese: o
  // `despachos.jsonl` de 2026-09-15 tem dois `deny` de `protheus-implementer`,
  // em dois repositórios diferentes, e nenhum `allow` depois.
  //
  // Por que na raiz de dados, e não numa chave `"soma": true` no arquivo do
  // repo: os repositórios onde isso dói são compartilhados com outros devs, e a
  // lista de agentes que ESTE usuário tem instalados é configuração pessoal —
  // não entra em repo de time. Fora do repo, um arquivo só cobre todos eles.
  //
  // Nome diferente de propósito: `agentes.json` substitui, `agentes.extra.json`
  // soma. A semântica mora no NOME, não no diretório — a raiz de dados pode ser
  // o `.rainforest` do próprio projeto (nível 2 do `lib/raiz.cjs`), e ali dois
  // arquivos de mesmo nome com regras opostas seriam uma armadilha.
  const manifestoDoRepo = path.join(raiz, ".rainforest", "agentes.json");
  const manifestoPadrao = path.resolve(__dirname, "..", ".rainforest", "agentes.padrao.json");
  const manifestoExtra = path.join(raizDeDados(raiz), "agentes.extra.json");
  const usandoPadrao = !fs.existsSync(manifestoDoRepo);
  const manifestoPath = usandoPadrao ? manifestoPadrao : manifestoDoRepo;
  let manifesto;

  // Padrão embarcado ausente NÃO é decisão sobre este agente — é instalação
  // quebrada. Sobe, e a rede no topo do arquivo converte em exit 2 com
  // "falha interna", sem gravar linha de `deny` no log.
  //
  // A distinção que importa NÃO é o exit code: `negar()` também sai 2, e 2 é o
  // único código que barra — 0 passa e qualquer outro é erro não-bloqueante,
  // que foi o fail-open da rodada 6. A distinção é de que o log de despacho não
  // pode registrar como política ("agente negado") o que é falha de instalação,
  // e de que a mensagem tem de apontar para o plugin, não para o repo do
  // usuário, que não tem nada a consertar.
  if (usandoPadrao && !fs.existsSync(manifestoPadrao)) {
    throw new Error(
      `manifesto padrao do plugin ausente em ${manifestoPadrao} — ` +
      `instalacao incompleta do rainforest-mind, nao configuracao deste repo`
    );
  }

  // NAO existe mais um caminho "manifesto ausente" aqui. Depois da D2 os dois
  // ramos de `usandoPadrao` ja conferiram existencia antes de `manifestoPath`
  // ser definido: o do repo porque foi assim que `usandoPadrao` virou false, e o
  // padrao pelo `throw` logo acima. O `if (!fs.existsSync(manifestoPath))` que
  // ficava aqui so era alcancavel por TOCTOU, e mantê-lo daria a impressao de
  // que "repo sem manifesto" ainda nega — que e exatamente o que deixou de ser
  // verdade (D5 de 2026-09-13).
  //
  // O diagnostico que essa mensagem carregava (raiz lida, branch, outros
  // worktrees em fluxo aberto) nao se perdeu: ele mora nas negacoes por "sem
  // estagio ativo", que e onde a pergunta "por que a portaria nao enxerga meu
  // setup" passa a cair. A outra metade da pergunta — QUAL manifesto foi lido —
  // entra logo abaixo, na negacao por agente nao declarado.
  try {
    const brutoManifesto = fs.readFileSync(manifestoPath, "utf8");
    manifesto = JSON.parse(brutoManifesto);
  } catch {
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, "manifesto JSON inválido");
    negar("Manifesto JSON inválido");
  }

  // D3 passo 2b: validar versao e agentes (schema D2)
  if (manifesto.versao === undefined || manifesto.versao === null) {
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, "manifesto sem versao");
    negar("Manifesto sem versao");
  }

  if (manifesto.versao !== 1) {
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, `manifesto com versao desconhecida: ${manifesto.versao}`);
    negar(`Manifesto com versao desconhecida: ${manifesto.versao}`);
  }

  if (typeof manifesto.agentes !== "object" || manifesto.agentes === null || Array.isArray(manifesto.agentes)) {
    gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, "manifesto.agentes invalido");
    negar("Manifesto.agentes inválido");
  }

  // Nível 2: a soma do usuário (issue #264). Só entra quando a base é o padrão
  // embarcado — manifesto do repositório cala os níveis de cima.
  //
  // Validação idêntica à da base, e fail-closed: arquivo ilegível ou com forma
  // errada NEGA, nunca é ignorado. Ignorar em silêncio devolveria o usuário ao
  // sintoma exato da #264 — "não consta no manifesto" para um agente que ele
  // acabou de declarar — sem nada apontando para o arquivo torto. Errar um JSON
  // à mão é o modo de falha mais provável deste arquivo; ele tem de doer no
  // arquivo, não três telas adiante.
  //
  // Entrada do extra com a MESMA chave vence a do padrão: é assim que o usuário
  // afrouxa ou aperta um agente do rainforest sem copiar os outros onze. O que
  // ele NÃO consegue por aqui é remover — remoção continua sendo o nível 3, que
  // substitui, e é onde a leitura "o que está escrito é o que vale" tem de
  // valer inteira.
  const agentesSomados = [];
  if (usandoPadrao && fs.existsSync(manifestoExtra)) {
    let extraManifesto;
    try {
      extraManifesto = JSON.parse(fs.readFileSync(manifestoExtra, "utf8"));
    } catch {
      const motivo = `manifesto extra do usuario JSON invalido: ${manifestoExtra}`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo);
      negar(motivo);
    }

    if (extraManifesto.versao !== 1) {
      const motivo =
        `manifesto extra do usuario com versao invalida (veio ${JSON.stringify(extraManifesto.versao)}) ` +
        `em ${manifestoExtra} — use 1`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo);
      negar(motivo);
    }

    if (
      typeof extraManifesto.agentes !== "object" ||
      extraManifesto.agentes === null ||
      Array.isArray(extraManifesto.agentes)
    ) {
      const motivo = `manifesto extra do usuario com 'agentes' invalido em ${manifestoExtra}`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo);
      negar(motivo);
    }

    for (const nome of Object.keys(extraManifesto.agentes)) {
      manifesto.agentes[nome] = extraManifesto.agentes[nome];
      agentesSomados.push(nome);
    }
  }

  // D3 passo 3 — REESCRITO em 2026-09-15 (issue #264): agente nao declarado
  // NAO e mais negado. E registrado.
  //
  // Ate aqui a portaria era allowlist: fora do manifesto, deny. O custo disso
  // foi medido e superou o que ele protegia. Agente instalado pelo PROPRIO
  // usuario, vindo de outro plugin dele, nunca passava — `protheus-implementer`
  // negado em dois repositorios no dia 15/09, `Plan` negado duas vezes na mesma
  // sessao — e a unica saida que a mensagem oferecia era reescrever o manifesto
  // inteiro a mao, numa copia que congela no tempo. O portao cobrava do usuario
  // e nao defendia a arvore dele.
  //
  // Quem defende a arvore e o passo 7 (regra 11: quem escreve so roda em
  // worktree), e esse continua barrando. Este aqui passou a registrar.
  //
  // O manifesto deixa de ser lista de ADMISSAO e passa a ser DECLARACAO: quem
  // esta nele chega com `estagios`, `escreve` e `runtime` ja afirmados; quem nao
  // esta roda do mesmo jeito, com `declarado: false` na linha do log e com
  // `escreve` INFERIDO do frontmatter do agente quando o arquivo existe. Inferir
  // e o que mantem a regra 11 valendo para agente de outro plugin: sem isso,
  // `protheus-implementer` (que tem Write e Edit) entraria como read-only.
  const declarado = Boolean(manifesto.agentes[nomeAgente]);
  const agentConfig = declarado
    ? manifesto.agentes[nomeAgente]
    : inferirConfigNaoDeclarado(raiz, nomeAgente);

  // D3 passo 4 — REESCRITO em 2026-09-15 (issue #264): sem estagio ativo NAO
  // nega mais, e a autorizacao digitada deixou de existir.
  //
  // Era aqui que a portaria cobrava a frase "autorizo subagentes", uma vez por
  // sessao, em todo repositorio sem fluxo do rainforest aberto — ou seja, em
  // todo repositorio de trabalho. O usuario nomeou o custo em 2026-09-15
  // ("desgasta demais"), e o custo e real: o `despachos.jsonl` daquele dia tem
  // seis `allow` seguidos com `via: autorizacao-do-usuario`, um por sessao, e
  // nenhum deles decidiu nada — todos passariam.
  //
  // O portao nao protegia a arvore do usuario, protegia a ORDEM do fluxo. Ordem
  // de fluxo agora se registra: `fora_de_fluxo: true` na linha do log, e o
  // `conferir-fluxo` continua lendo o mesmo log.
  //
  // Resolver que estourou continua sendo erro, nao "fora de fluxo". O erro foi
  // so adiado ate aqui: sobe, e a rede de `main` o converte em exit 2 com
  // "falha interna" — fail-closed com o motivo certo.
  if (estErro) throw estErro;

  const foraDeFluxo = !estResult;
  const estagioAtivo = foraDeFluxo ? "fora-de-fluxo" : estResult.estagio;

  // D3 passo 5 — REESCRITO em 2026-09-15 (issue #264): estagio fora da lista
  // declarada NAO nega mais. Vira nota na linha do log.
  //
  // `estagios` continua no manifesto e continua servindo: e o que diz para que
  // o agente foi feito, e e o que o `--lint` deste repositorio confere. O que
  // mudou e quem paga pelo desvio — antes era o usuario, com o despacho barrado
  // no meio do trabalho; agora e a auditoria, que le `estagio_declarado` no log
  // e sabe que aquele despacho saiu fora do que o agente prometia cobrir.
  const estagiosDeclarados = Array.isArray(agentConfig.estagios) ? agentConfig.estagios : null;
  const estagioForaDoDeclarado =
    estagiosDeclarados !== null && !estagiosDeclarados.includes(estagioAtivo);

  // Issue #430, D3/D4/D5 — o despacho de agente que ESCREVE sai do estagio dele
  // sem `leve` na branch e e barrado. Desde 2026-10-28 (fluxo colheita-observacoes,
  // emenda D3 da revisao 1) a barreira vale tambem para quem se comporta como
  // escritor sem ser declarado como tal, por um destes sinais: `isolation:
  // "worktree"` no despacho (declarado ou nao); `escreve` inferido do frontmatter
  // do arquivo do agente (nao declarado); frontmatter sem linha `tools:`. Os
  // declarados com `escreve: false` (general-purpose, Explore, ...) entram por
  // `isolation`: o manifesto diz que nao escrevem, mas com worktree eles escrevem.
  // Fica FORA (D8): agente sem `isolation` cujo arquivo nao deu para ler; quem pega
  // a escrita dele e o `gate-worktree`. Declarado com `escreve: false` sem
  // isolation, repo sem trilho de fluxo ou com a chave `aviso-fluxo` desligada
  // seguem como estao (a portaria so registra).
  //
  // Para o declarado com `escreve: true`, a barreira mora no ramo `escreve === true`,
  // depois da regra 11 (isolation) e da regra 10 (name) e antes do allow, para a
  // mensagem da regra 11 continuar sendo a que sai quando ela falha. Quem se
  // comporta como escritor sem `escreve: true` declarado (`escrevePorSinal`) sai
  // antes desse ramo, em `negarFluxoPulado`.
  //
  // A DECISAO INTEIRA MORA NESTAS LINHAS: trilho ausente zera `trilhoComFluxo`,
  // `leve` da branch libera, estagio aberto libera (declarado: dentro dos
  // `estagios` do agente; nao declarado: qualquer estagio aberto).
  const escreveDeclarado = declarado && agentConfig.escreve === true;
  const escrevePorSinal = !escreveDeclarado && ((!declarado && agentConfig.escreve === true) || payload.tool_input.isolation === "worktree");
  const trilho = detectarTrilhoFluxo(raiz);
  const trilhoComFluxo = trilho !== null && require("./lib/config.cjs").ligado("aviso-fluxo", { projeto: raiz });
  const leve = trilhoComFluxo && (escreveDeclarado || escrevePorSinal)
    ? Boolean(leveDaBranch({ gitTop: raiz, branch: obterBranch(raiz) }))
    : false;
  // trilho protheus aberto para a branch libera o escritor tambem com o trilho rainforest na raiz;
  // a recencia vem do git, que um `git worktree add` nao renova (zerar-issues-21 D2).
  const protheusLibera = (trilho === "protheus" || escreveDeclarado || escrevePorSinal)
    && protheusAberto({ gitTop: raiz, branch: obterBranch(raiz) });
  const estagioPermitido = trilho === "protheus"
    ? protheusLibera
    : protheusLibera || (escrevePorSinal
      ? Boolean(estResult)
      : Boolean(estResult) && Array.isArray(estagiosDeclarados) && estagiosDeclarados.includes(estResult.estagio));
  const bloqueiaFluxoPulado = trilhoComFluxo && (escreveDeclarado || escrevePorSinal) && !leve && !estagioPermitido;


  // D3 passo 6: escreve: false com tools fora de allowlist → nega.
  //
  // `escreveConferido` existe por causa do critico 2 da rodada 4 da revisao: os
  // dois caminhos de "pular a checagem" (arquivo do agente ausente, ou presente
  // sem `tools:`) terminavam num allow byte a byte IGUAL ao de um agente que
  // passou pela checagem de verdade. Quem lesse o `despachos.jsonl` depois nao
  // tinha como distinguir "conferido e read-only" de "nao deu para conferir".
  //
  // Pular continua sendo o certo, e nao vira deny: em repositorio de CONSUMIDOR
  // do plugin nao existe `agents/` local — os agentes vem do cache do plugin —,
  // entao negar por arquivo ausente quebraria a portaria em todo repo que nao
  // seja este. E por isso que o `--lint` diverge de proposito: ele e local a
  // este repositorio, onde todo agente declarado TEM de ter arquivo, e ali a
  // ausencia e erro. A assimetria e desenho, o que estava errado era ela ser
  // invisivel.
  // `escreve` tem de ser BOOLEANO, e a checagem disso vem antes de tudo.
  //
  // Critico da rodada 5. `escreve === false` e igualdade estrita, e ate aqui
  // qualquer outro valor caia fora do `if` — a checagem de escrita inteira
  // desligava, e o allow saia SEM a marca `escreve_conferido`, byte a byte igual
  // ao de um agente conferido. Reproduzido: `"escreve": "false"` (string, o erro
  // de digitacao mais provavel em JSON escrito a mao) e `escreve` AUSENTE, os
  // dois liberando um agente cujo frontmatter declara `tools: Write, Edit, Bash`.
  // Reabria por outra porta exatamente o "allow que mentia" que a rodada 4
  // fechou — e sem nem a marca, que era o que tornava aquela porta auditavel.
  //
  // A regra e a mesma dos outros tres estados desta portaria: valor que nao da
  // para interpretar nao vira permissao. Nega, com motivo instrutivo.
  if (agentConfig.escreve !== false && agentConfig.escreve !== true) {
    const valor = JSON.stringify(agentConfig.escreve);
    const motivo =
      `agente '${nomeAgente}' tem 'escreve' ausente ou nao-booleano no manifesto (veio ${valor})` +
      ` — use o booleano false`;
    gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
    negar(motivo);
  }

  // D3 passo 6b: validar forma do campo `runtime` (se presente)
  // Deve ser exatamente "claude" ou "codex", nunca outro valor
  if (agentConfig.runtime !== undefined && agentConfig.runtime !== null) {
    if (agentConfig.runtime !== "claude" && agentConfig.runtime !== "codex") {
      const valor = JSON.stringify(agentConfig.runtime);
      const motivo =
        `agente '${nomeAgente}' tem 'runtime' com valor invalido no manifesto (veio ${valor})` +
        ` — use exatamente "claude" ou "codex"`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
      negar(motivo);
    }
  }

  // D3 passo 6c: validar 'sensores', se presente (Tarefa 6 do plano
  // guias-e-sensores, 2026-09-14). Fica ANTES da bifurcacao `escreve: true`/
  // `escreve: false` de proposito — os dois ramos saem por `process.exit(0)`
  // proprio, e um agente que escreve (`executor`, `tester`, `depurador`,
  // `resolvedor-de-build`, `documentador`, `arqueologo`) e justamente onde um
  // requisito de sensor faria mais sentido. Um portao colocado so ao lado da
  // checagem de `tools:` (que vive dentro do `escreve === false`) nunca
  // dispararia para eles.
  //
  // Campo AUSENTE nao muda nada — "esta tarefa nao pede sensor", a mesma
  // leitura do paragrafo do briefing. Campo presente tem de ser uma lista nao
  // vazia de nomes; qualquer outra coisa nao da pra interpretar como permissao
  // e nega — a mesma regra dos tres estados que ja valem para `escreve` e
  // `runtime` aqui do lado (D3 passo 6 e 6b).
  //
  // Redacao de 2026-09-15 (emenda, issue #264): o portao deixa de negar e passa
  // a registrar. Negacao continua APENAS para forma invalida (`sensores` malformado
  // no manifesto); admissao e ordem (sensor pedido, sensor ilegivel) agora
  // registram em vez de barrar (D3 passo 6c, Tarefa 6 do plano).
  const sensorMarcas = {};

  if (agentConfig.sensores !== undefined && agentConfig.sensores !== null) {
    const listaValida = Array.isArray(agentConfig.sensores)
      && agentConfig.sensores.length > 0
      && agentConfig.sensores.every((s) => typeof s === "string" && /^[A-Za-z0-9_-]+$/.test(s));

    if (!listaValida) {
      const valor = JSON.stringify(agentConfig.sensores);
      const motivo =
        `agente '${nomeAgente}' tem 'sensores' invalido no manifesto (veio ${valor})` +
        ` — use uma lista nao vazia de nomes`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
      negar(motivo);
    }

    // Lista valida: o briefing pede sensor via linha(s) isolada(s)
    // `Sensor: <nome>`, mesmo estilo de `Runtime:`. Sem linha nenhuma, a
    // tarefa nao pediu sensor algum — o portao so registra o que CAI FORA da
    // lista ou e ilegivel, nunca exige que a lista seja usada.
    const promptSensor = payload.tool_input && payload.tool_input.prompt;
    const { pedidos, invalida } = sensoresPedidosDoPrompt(promptSensor);

    if (invalida) {
      // Linha `Sensor:` com valor ilegivel: registra e continua (2026-09-15).
      sensorMarcas.sensor_ilegivel = true;
    }

    const foraDaLista = pedidos.filter((s) => !agentConfig.sensores.includes(s));
    if (foraDaLista.length > 0) {
      // Sensor fora da lista: registra e continua (2026-09-15).
      sensorMarcas.sensor_fora_da_lista = foraDaLista;
    }

    // Registra os sensores pedidos (todos os validos, dentro ou fora da lista).
    if (pedidos.length > 0) {
      sensorMarcas.sensores_pedidos = pedidos;
    }
  }

  // Issue #430 (D3/D5): a mensagem e a saida da barreira de fluxo pulado, uma so
  // para o declarado e o nao declarado. Muda so a abertura (quem e o agente e por
  // que conta como escritor), a condicao e o `exige`. Chamada duas vezes: o
  // nao declarado sai antes do ramo `escreve: true` (abaixo), e o declarado sai
  // dentro dele, depois da regra 11 e da regra 10.
  const negarFluxoPulado = () => {
    // O sinal que tornou o agente escritor. Para o nao declarado com `escreve`
    // inferido, separa "tool de escrita" de "frontmatter sem tools:" (herda tudo).
    const porQueEscreve = [
      payload.tool_input.isolation === "worktree" ? 'isolation: "worktree" no despacho' : null,
      !declarado && agentConfig.escreve === true
        ? (frontmatterSemLinhaTools(raiz, nomeAgente)
          ? "frontmatter sem `tools:` (herda todas as ferramentas)"
          : "tool de escrita no frontmatter")
        : null,
    ].filter(Boolean).join(" e ");
    const exige = escreveDeclarado
      ? (Array.isArray(estagiosDeclarados) ? estagiosDeclarados.join(" ou ") : "(manifesto sem 'estagios')")
      : "um estagio aberto";
    const abertura = escreveDeclarado
      ? `agente '${nomeAgente}' escreve (escreve: true)`
      : declarado
        ? `agente '${nomeAgente}' declarado com escreve: false, tratado como escritor (por ${porQueEscreve})`
        : `agente '${nomeAgente}' nao declarado no manifesto, tratado como escritor (por ${porQueEscreve})`;
    const condicao = escreveDeclarado ? "e so roda no estagio que declara" : "e so roda com fluxo aberto";
    // Caminho absoluto com barras `/`: o comando impresso roda de qualquer cwd e
    // sem contrabarra que o shell do agente engula (Issue #430, emenda 2).
    const caminhoEstado = path.join(path.resolve(__dirname, ".."), "scripts", "estado.cjs").split(path.sep).join("/");
    // O node vai pelo caminho do processo, entre aspas (Issue #430, emenda 4): nome nu
    // resolve pela busca do SO, e caminho com espaco quebra sem aspas.
    const nodeBarras = process.execPath.split(path.sep).join("/");
    const raizBarras = raiz.split(path.sep).join("/");
    // Issue #474: aspas SIMPLES (literais no bash e no PowerShell); com aspas duplas, um
    // `$(...)` no nome de uma pasta executaria ao colar. Caminho com aspa simples nao vira comando.
    const { seguro: colavel, aspas } = require("./lib/comando-colavel.cjs");
    const podeColar = colavel(nodeBarras, caminhoEstado, raizBarras);
    const semComando = `(caminho com aspa simples ou caractere de controle: rode o estado.cjs de ${JSON.stringify(caminhoEstado)} com o node de ${JSON.stringify(nodeBarras)})`;
    const leveDaMensagem = podeColar
      ? `${aspas(nodeBarras)} ${aspas(caminhoEstado)} leve --motivo '<por que>' --repo ${aspas(raizBarras)}`
      : `${semComando} leve --motivo '<por que>' --repo ${JSON.stringify(raizBarras)}`;
    const iniciarDaMensagem = podeColar
      ? `${aspas(nodeBarras)} ${aspas(caminhoEstado)} iniciar --slug <slug>`
      : `${semComando} iniciar --slug <slug>`;
    // Saida 2 depende da branch. HEAD destacado: o leve vale por branch, entao manda
    // trocar para uma. Branch padrao de repo rainforest: o leve e recusado ali (regra 11),
    // entao manda despachar de dentro do worktree do fluxo. Demais casos: o leve direto.
    const branchAtual = obterBranch(raiz);
    const saida2 = branchAtual === "HEAD"
      ? `\n  saida 2: HEAD destacado, e o leve vale por branch: troque para uma branch de trabalho (git switch -c fluxo/<nome>) e despache dela`
      : trilho === "rainforest" && branchEhPadrao(raiz, branchAtual)
        ? `\n  saida 2: '${branchAtual}' e a branch padrao, e o leve e recusado nela (regra 11): despache de dentro do worktree do fluxo, onde o leve vale: ${leveDaMensagem}`
        : `\n  saida 2: caminho leve, para hotfix mecanico: ${leveDaMensagem}`;
    // Issue #447: fora-de-fluxo numa branch de trabalho costuma ser branch que nao
    // casou com o slug (ex.: `fluxo/<data>-<nome>` quando o esperado e `fluxo/<nome>`).
    // A mensagem diz a branch lida, a base comparada e os fluxos abertos mais perto.
    let diagnostico = "";
    if (foraDeFluxo && trilho === "rainforest") {
      const diag = require("./lib/estagio-ativo.cjs").diagnosticar({ cwd: raiz });
      if (diag && diag.abertos.length) {
        const porque = diag.casados > 1
          ? `${diag.casados} fluxos abertos casam com ela (ambiguo)`
          : "nenhum fluxo aberto casa com ela";
        diagnostico =
          `\n  branch lida: '${diag.branch}' (comparada como '${diag.branchBase}'); ${porque}. ` +
          `A branch tem de ser fluxo/<slug sem a data>, ou fluxo/<slug sem a data>-t<n> para tarefa paralela. Abertos mais perto: ` +
          diag.abertos.map((a) => `${a.slug} (espera ${a.esperado})`).join(", ");
      }
    }
    const motivo =
      `${abertura} ${condicao}: exige ${exige}; ` +
      `estagio aberto: ${estagioAtivo} (Issue #430, D3/D5)` +
      diagnostico +
      (temPastaDePlans(raiz)
        ? `\n  trilho protheus: .gates.json procurado em '${raizBarras}/docs/plans' e '${raizBarras}/*/docs/plans'`
        : "") +
      `\n  saida 1: abrir ou avancar o fluxo ate ${exige} (rainforest: /rainforest-mind:brainstorm ou ${iniciarDaMensagem}; protheus: /protheus:trabalhar)` +
      saida2 +
      // Issue #442: o comando comeca por string entre aspas, que PowerShell so roda com `& `.
      "\n  em PowerShell, prefixe `& ` aos comandos acima";
    gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
    negar(motivo);
  };

  // Quem se comporta como escritor sem `escreve: true` declarado (isolation no
  // despacho, ou escreve inferido do frontmatter) sai aqui, antes do ramo
  // `escreve: true`, para o motivo nao falar em `escreve: true` de um agente que
  // nao o declara.
  if (escrevePorSinal && bloqueiaFluxoPulado) {
    negarFluxoPulado();
  }

  // `escreve: true` — o agente PODE escrever, e por isso a portaria exige aqui
  // a trava que torna isso aceitavel, em vez de negar de saida.
  //
  // Ate 2026-09-02 este ramo era um deny duro: o campo existia no schema (D2)
  // para que a excecao futura fosse uma linha de diff, mas o mecanismo que ela
  // exige nao estava implementado. O custo dessa espera foi medido, e nao era
  // o que se supunha. Com `executor`, `tester`, `documentador` e
  // `resolvedor-de-build` fora do manifesto, os tres agentes admitidos cobriam
  // `revisar`, `design` e `plano` — e NENHUM cobria `executar`. O estagio
  // inteiro ficou sem agente admitido, a regra 10 (que manda despachar toda
  // task mecanica no `executor`) ficou desligada, e nada dizia isso: duas
  // sessoes distintas bateram na parede antes de alguem somar as duas pontas.
  //
  // As duas condicoes abaixo nao sao invencao: sao as regras 11 e 10 escritas
  // em codigo, e as duas ja eram obrigatorias em prosa.
  //
  //   - regra 11: subagente que edita roda SEMPRE com `isolation: "worktree"`,
  //     nunca na arvore de trabalho do usuario.
  //   - regra 10: agente que edita NUNCA e nomeado. Nome sem worktree e a
  //     ilusao de isolamento — medido em 2026-08-08, um despacho com `name` E
  //     `isolation: "worktree"` rodou sem worktree nenhum (o meta do nomeado
  //     nao traz `worktreePath`) e commitou no checkout principal do usuario,
  //     enquanto o irmao sem nome, no mesmo despacho, foi isolado. Nomeado
  //     ainda troca entrega inline por `SendMessage`, e a entrega some.
  //
  // Os dois campos chegam em `tool_input` quando usados — esta medido em
  // `.rainforest/portaria/amostra-com-isolation.json`, e foi essa amostra que
  // tornou a checagem possivel. Ausencia e negacao: a portaria nao infere
  // isolamento que o payload nao afirma. E o que ela confere aqui e o PEDIDO,
  // nao o worktree em disco — o hook roda ANTES do despacho, e nesse instante
  // o worktree ainda nao existe. A conferencia do worktree real na volta e da
  // integracao (`scripts/conferir-entrega.cjs`), e continua sendo.
  if (agentConfig.escreve === true) {
    const isolamento = payload.tool_input.isolation;
    const nomeDado = payload.tool_input.name;
    const quemEscreve = declarado
      ? "declara 'escreve: true'"
      : agentConfig.semTools ? "herda todas as tools (frontmatter sem 'tools:')" : "tem tool de escrita no frontmatter";
    // Frontmatter sem `tools:` so dispensa o isolamento em repo sem trilho de fluxo; com trilho,
    // a regra 11 vale como para qualquer escritor, e a regra 10 (`name`) vale sempre.
    const dispensaIsolamento = agentConfig.semTools === true && trilho === null;

    if (isolamento !== "worktree" && !worktreeDeclarado && !dispensaIsolamento) {
      const foraDeRepo = gitSaida(payload.cwd || raiz, ["rev-parse", "--git-dir"]) === null;
      const motivo =
        `agente '${nomeAgente}' ${quemEscreve} e so roda com isolation: "worktree"` +
        ` (veio ${JSON.stringify(isolamento)}) — agente que edita nunca roda na arvore do usuario (regra 11)` +
        (foraDeRepo
          ? `. O cwd da sessao nao e repo git, entao o harness nao cria o worktree: crie um worktree linkado` +
            ` no repo alvo (git worktree add) e ponha no briefing a linha isolada 'Worktree: <caminho absoluto>'` +
            ` (#565), ou abra a sessao na pasta do repo`
          : "");
      gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
      negar(motivo);
    }

    if (typeof nomeDado === "string" && nomeDado.trim() !== "") {
      const motivo =
        `agente '${nomeAgente}' ${quemEscreve} e foi despachado com name: ${JSON.stringify(nomeDado)}` +
        ` — agente que edita nunca e nomeado (regra 10): nomeado vira teammate, o isolamento nao se aplica` +
        ` e a entrega para de voltar inline`;
      gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
      negar(motivo);
    }

    // Issue #430, D3/D5: agente que escreve, fora do estagio aberto e sem `leve`
    // na branch, e barrado com as duas saidas que o proprio fluxo oferece. A
    // mensagem nomeia o agente, o estagio exigido e as saidas; o deny vai ao log.
    if (bloqueiaFluxoPulado) {
      negarFluxoPulado();
    }

    // Allow conferido, e a linha diz SOB QUE isolamento — sem isso o log
    // registraria "agente que escreve rodou" sem registrar a unica coisa que
    // tornou aquilo admissivel.
    const prompt_escreve = payload.tool_input && payload.tool_input.prompt;
    const runtime_escreve = runtimeEfetivo(agentConfig, prompt_escreve);

    const extraEscreve = {
      isolation: isolamento,
      runtime: runtime_escreve,
      ...sensorMarcas,
    };
    marcasDeRegistro(extraEscreve);

    gravarDespacho(raiz, "allow", nomeAgente, estagioAtivo, sessao, null, undefined, extraEscreve);
    process.exit(0);
  }

  let escreveConferido = declarado ? true : agentConfig.conferido;
  if (declarado && agentConfig.escreve === false) {
    const def = obterDefinicaoAgente(raiz, nomeAgente);
    if (!def) escreveConferido = false;

    if (def) {
      // Parse frontmatter para extrair tools (se declaradas)
      const fmMatch = def.match(/^---\n([\s\S]*?)\n---/);
      if (!fmMatch) escreveConferido = false; // arquivo sem frontmatter
      if (fmMatch) {
        const frontmatter = fmMatch[1];
        const { declarado, tools } = parseToolsDoFrontmatter(frontmatter);
        if (!declarado) escreveConferido = false; // sem `tools:` — nada a conferir

        if (declarado && tools === null) {
          // Declara `tools:` e o formato nao foi lido. Nao da para afirmar
          // read-only a partir de texto nao lido — nega, e diz o que fazer.
          const motivo =
            `agente '${nomeAgente}' com escreve:false declara 'tools:' em formato que a portaria nao le` +
            ` — use lista de nomes (inline com virgula, ou um '- Nome' por linha)`;
          gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
          negar(motivo);
        }

        if (declarado && tools) {
          const toolInvalido = validarToolsAowlist(tools);
          if (toolInvalido) {
            const motivo = `agente '${nomeAgente}' com escreve:false declara tool fora da allowlist: ${toolInvalido}`;
            gravarDespacho(raiz, "deny", nomeAgente, estagioAtivo, sessao, motivo);
            negar(motivo);
          }
        }
      }
    }
    // Se arquivo não encontrado, não falha — pula a checagem (D3 passo 6),
    // mas o allow sai MARCADO, e não indistinguível de um allow conferido.
  }

  // As marcas que a linha do log carrega desde a #264: o portao deixou de negar
  // nesses tres pontos, entao e o log que passa a responder por eles. Sem isso a
  // mudanca de politica viraria silencio, que e o pior resultado possivel para
  // uma trilha de auditoria — ela pareceria dizer que nada aconteceu.
  function marcasDeRegistro(alvo) {
    if (!declarado) alvo.declarado = false;
    if (declarado && agentesSomados.includes(nomeAgente)) alvo.via = "agentes.extra.json";
    if (foraDeFluxo) alvo.fora_de_fluxo = true;
    if (estagioForaDoDeclarado) alvo.estagio_declarado = estagiosDeclarados.join(", ");
    return alvo;
  }

  // Passou tudo → aprova (D3 passo 7). `escreve_conferido: false` na linha do
  // log quando a checagem de escrita não pôde ser feita — o log é evidência de
  // primeira classe (D4), e evidência que não distingue "conferi" de "não deu
  // para conferir" afirma mais do que sabe.
  //
  // Resolve o runtime efetivo: linha no prompt > manifesto > default "claude"
  const prompt = payload.tool_input && payload.tool_input.prompt;
  const runtime = runtimeEfetivo(agentConfig, prompt);

  const extra = marcasDeRegistro({ runtime, ...sensorMarcas });

  gravarDespacho(raiz, "allow", nomeAgente, estagioAtivo, sessao, null, escreveConferido, extra);
  process.exit(0);
}

function executarLint(manifestoPath, agentesDir) {
  let estadoModule;
  try {
    estadoModule = require("../scripts/estado.cjs");
  } catch (err) {
    console.error(`erro: não consegui carregar estado.cjs: ${err.message}`);
    process.exit(1);
  }

  const { PRE_REQUISITOS } = estadoModule;
  const estadioValidos = new Set(
    Object.keys(PRE_REQUISITOS).filter(e => e !== "limpar")
  );

  // Estagio VALIDO nao e a mesma coisa que estagio ALCANCAVEL. `arqueologia`
  // existe no grafo, mas o resolver de estagio ativo nunca o devolve — ele fica
  // fora da lista de "proximo" por desenho (senao todo projeto sem mapa ficaria
  // eternamente em "proximo: arqueologia" e o estagio opcional viraria
  // obrigatorio pela porta dos fundos; ver hooks/lib/estagio-ativo.cjs). Agente
  // restrito so a ele e indespachavel, e o lint tem de dizer isso.
  const ESTAGIOS_ALCANCAVEIS = new Set(
    [...estadioValidos].filter((e) => e !== "arqueologia")
  );

  let erros = 0;
  let avisos = 0;

  // Carregar e validar manifesto
  let manifesto;
  if (!fs.existsSync(manifestoPath)) {
    console.error(`erro: manifesto não encontrado em ${manifestoPath}`);
    erros++;
  } else {
    try {
      const conteudo = fs.readFileSync(manifestoPath, "utf8");
      manifesto = JSON.parse(conteudo);

      // Checagem 5: validar schema D2
      if (manifesto.versao === undefined || manifesto.versao === null) {
        console.error("erro: manifesto sem versao");
        erros++;
      } else if (manifesto.versao !== 1) {
        console.error(`erro: manifesto com versao desconhecida: ${manifesto.versao}`);
        erros++;
      } else if (typeof manifesto.agentes !== "object" || manifesto.agentes === null || Array.isArray(manifesto.agentes)) {
        console.error("erro: manifesto.agentes invalido");
        erros++;
      }
    } catch (err) {
      console.error("erro: manifesto JSON inválido");
      erros++;
      manifesto = null;
    }
  }

  if (!manifesto) {
    if (erros > 0) {
      process.exit(1);
    }
    return;
  }

  const agentes = manifesto.agentes || {};
  const nomesDeclArados = Object.keys(agentes);

  // Listar arquivos em agentes-dir
  let agentesEmDisco = [];
  if (fs.existsSync(agentesDir)) {
    agentesEmDisco = fs
      .readdirSync(agentesDir)
      .filter(f => f.endsWith(".md"))
      .map(f => f.replace(/\.md$/, ""));
  }

  const agentesEmDiscoSet = new Set(agentesEmDisco);

  // Checagem 1: agente no manifesto sem arquivo correspondente.
  //
  // Agente NATIVO do Claude Code é a exceção, e ela é nomeada em vez de
  // adivinhada: `Explore`, `general-purpose` e `claude-code-guide` são do
  // harness, não deste repositório, e nunca vão ter `agents/<nome>.md` aqui.
  //
  // Em 2026-09-12 a primeira tentativa de declará-los criou os três arquivos
  // para calar este erro. O remédio era pior: `agents/` é o diretório que o
  // plugin PUBLICA, então cada stub viraria um agente do rainforest-mind
  // instalado em todo repo de quem usa o plugin — três agentes de mentira, sem
  // `name` nem `description`, ao lado dos de verdade. E não comprava nada: a
  // portaria aprova `Explore` com ou sem o arquivo (medido: exit 0 nos dois
  // casos), porque a decisão 6 já trata arquivo ausente como allow com
  // `escreve_conferido: false` — comportamento QUERIDO, para a portaria não
  // quebrar fora deste repo, onde nenhum `agents/*.md` existe localmente.
  for (const nome of nomesDeclArados) {
    if (NATIVOS_DO_HARNESS.has(nome)) {
      continue;
    }
    if (!agentesEmDiscoSet.has(nome)) {
      console.error(`erro: agente '${nome}' declarado no manifesto mas sem arquivo em ${agentesDir}/${nome}.md`);
      erros++;
    }

    // Checagem 4: estágios desconhecidos
    const config = agentes[nome];
    if (config && Array.isArray(config.estagios)) {
      for (const est of config.estagios) {
        if (!estadioValidos.has(est)) {
          console.error(`erro: agente '${nome}' declara estágio desconhecido: '${est}'`);
          erros++;
        }
      }
    }

    // Checagem 4b: a FORMA de `estagios`. Aviso 3 da rodada 5 — o lint aprovava
    // manifesto que o runtime nega sempre, e o dev que confia num `--lint` verde
    // (o gate que roda no `plano`) publicava agente indespachavel sem aviso.
    if (config && !Array.isArray(config.estagios)) {
      console.error(`erro: agente '${nome}' tem 'estagios' ausente ou que nao e lista — o runtime nega todo despacho dele`);
      erros++;
    } else if (config && config.estagios.length === 0) {
      console.error(`erro: agente '${nome}' tem 'estagios' vazio — nunca podera ser despachado`);
      erros++;
    } else if (config && config.estagios.every((e) => !ESTAGIOS_ALCANCAVEIS.has(e))) {
      // `arqueologia` e estagio de verdade, mas o resolver NUNCA o devolve como
      // ativo (fica fora da lista de proximo por desenho, senao todo projeto sem
      // mapa ficaria eternamente em "proximo: arqueologia"). Agente restrito so
      // a ele passa no lint e nega em runtime, sempre. Aviso, nao erro: o
      // manifesto nao esta malformado, esta inutil.
      console.error(
        `aviso: agente '${nome}' so declara estagio(s) que nunca ficam ativos ` +
        `(${config.estagios.join(", ")}) — o runtime vai negar todo despacho dele`
      );
      avisos++;
    }

    // Checagem 4d: entrada que não é objeto. `"agente": null` (ou string, ou
    // número) passava calada no lint e era negada para sempre em runtime, porque
    // `!manifesto.agentes[nome]` trata `null` como "não declarado". Buraco de
    // aviso apontado na rodada 6, mesma família do "só arqueologia": o manifesto
    // não está malformado o bastante para o runtime reclamar, mas o agente
    // nunca roda e ninguém avisa.
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      console.error(
        `erro: agente '${nome}' nao tem objeto de configuracao no manifesto ` +
        `(veio ${JSON.stringify(config)}) — o runtime nega todo despacho dele`
      );
      erros++;
      continue;
    }

    // Checagem 4c: `escreve` tem de ser booleano — critico da rodada 5. Sem
    // isto, `"escreve": "false"` (string) desligava a checagem 3 inteira e o
    // lint saia 0, do mesmo jeito que o runtime liberava.
    if (config && config.escreve !== false && config.escreve !== true) {
      console.error(
        `erro: agente '${nome}' tem 'escreve' ausente ou nao-booleano ` +
        `(veio ${JSON.stringify(config.escreve)}) — use o booleano false`
      );
      erros++;
    } else if (config && config.escreve === true) {
      // `escreve: true` e valido desde 2026-09-02, mas o lint NAO consegue
      // conferir a trava dele: ela mora no payload do despacho (isolation +
      // name), que so existe em runtime. Dizer isso em voz alta e a mesma
      // licao do `escreve_conferido` — a assimetria entre o que se confere e o
      // que se pula e desenho; o defeito e ela ser invisivel. Aviso, nao erro:
      // o manifesto esta correto, o lint e que nao alcanca.
      console.error(
        `aviso: agente '${nome}' declara 'escreve: true' — o lint nao ve isolamento; ` +
        `a trava (isolation: "worktree" e despacho sem name) e conferida so em runtime`
      );
      avisos++;
    }

    // Checagem 3: escreve: false mas tool de escrita no frontmatter
    if (config && config.escreve === false) {
      const def = obterDefinicaoAgente(raizDoProjeto(), nome, agentesDir);
      if (def) {
        const fmMatch = def.match(/^---\n([\s\S]*?)\n---/);
        if (fmMatch) {
          const frontmatter = fmMatch[1];
          const { declarado, tools } = parseToolsDoFrontmatter(frontmatter);
          if (declarado && tools === null) {
            console.error(
              `erro: agente '${nome}' com escreve:false declara 'tools:' em formato que a portaria nao le` +
              ` — use lista de nomes (inline com virgula, ou um '- Nome' por linha)`
            );
            erros++;
          } else if (declarado && tools) {
            const toolInvalido = validarToolsAowlist(tools);
            if (toolInvalido) {
              console.error(`erro: agente '${nome}' com escreve:false declara tool fora da allowlist: ${toolInvalido}`);
              erros++;
            }
          }
        }
      }
    }
  }

  // Checagem 2: arquivo em agentes-dir sem entrada no manifesto (órfão)
  for (const nome of agentesEmDisco) {
    if (!nomesDeclArados.includes(nome)) {
      console.warn(`aviso: agente '${nome}' em ${agentesDir} mas não declarado no manifesto (órfão)`);
      avisos++;
    }
  }

  if (erros > 0) {
    process.exit(1);
  }
  // Avisos não mudam exit code
}

if (require.main === module) {
  if (process.argv[2] === "--lint") {
    // O default do lint acompanha o do runtime: o padrão embarcado. Um repo que
    // tenha o seu passa `--manifesto .rainforest/agentes.json` e linta o dele.
    //
    // `agentesDir` acompanha o manifesto, e os DOIS são absolutos do plugin.
    // Achado no `revisar` de 2026-09-14: mover só o manifesto deixou o par
    // incoerente — caminho relativo resolve contra `raizDoProjeto()` (abaixo),
    // então `--lint` sem argumentos rodado de qualquer outro repositório leria o
    // manifesto do PLUGIN e procuraria os `.md` no `agents/` do repo alheio,
    // acusando os 12 agentes como "declarado no manifesto mas sem arquivo".
    // Antes da mudança os dois eram relativos, e por isso coerentes; o defeito
    // nasceu de mover um par pela metade.
    let manifestoPath = path.resolve(__dirname, "..", ".rainforest", "agentes.padrao.json");
    let agentesDir = path.resolve(__dirname, "..", "agents");

    for (let i = 3; i < process.argv.length; i++) {
      if (process.argv[i] === "--manifesto" && i + 1 < process.argv.length) {
        manifestoPath = process.argv[i + 1];
        i++;
      } else if (process.argv[i] === "--agentes-dir" && i + 1 < process.argv.length) {
        agentesDir = process.argv[i + 1];
        i++;
      }
    }

    const raiz = raizDoProjeto();
    // Se o caminho for absoluto, usa como está; se for relativo, usa raiz
    const manifestoCompleto = path.isAbsolute(manifestoPath) ? manifestoPath : path.join(raiz, manifestoPath);
    const agentesCompleto = path.isAbsolute(agentesDir) ? agentesDir : path.join(raiz, agentesDir);
    executarLint(manifestoCompleto, agentesCompleto);
  } else {
    /* Falha interna da portaria NEGA. Não crasha.
     *
     * Crítico da rodada 6 da revisão, e o erro era de raciocínio, não de
     * digitação: a rodada 5 tirou o fallback do resolver com o argumento de que
     * "se o estado.cjs não carregar, o certo é estourar alto e agora, porque a
     * portaria é fail-closed". Estourar alto ela estoura — e ABRE.
     *
     * O contrato de hook do Claude Code é o que a própria casa já tinha escrito
     * (README, tabela de travas mecânicas): **exit 2 barra**. Exit 0 passa, e
     * qualquer outro código — 1 inclusive, que é o que uma exceção não tratada
     * produz — é erro NÃO-BLOQUEANTE: o harness mostra o erro e a tool call
     * SEGUE. Reproduzido: com `scripts/estado.cjs` fora do lugar, o hook saía 1
     * com stack trace do Node, sem chamar `negar()` e sem gravar linha nenhuma
     * no log — despacho aprovado em silêncio, sem passar por nenhuma das
     * checagens que este arquivo inteiro existe para fazer.
     *
     * Era estritamente pior que o estado anterior: a versão com fallback nunca
     * crashava, sempre chegava a uma decisão. Trocar "fallback sem teste" por
     * "sem fallback e crashante" fechou um risco e abriu um maior.
     *
     * Por isso a rede fica AQUI, no topo, e não em try/catch espalhado: qualquer
     * exceção que escape de `main()` — require quebrado, arquivo corrompido,
     * bug futuro neste arquivo — vira exit 2 com motivo. Se a portaria não
     * consegue decidir, admitir é exatamente a falha que ela existe para impedir.
     *
     * A saída de emergência não é variável de ambiente (isso seria a exceção em
     * runtime que o D1 proíbe): é tirar o bloco do `hooks/hooks.json`, que é
     * arquivo versionado e passa pelo `revisar` — a mesma porta do manifesto.
     * Era o `.claude/settings.json` até 2026-09-13, quando a portaria subiu
     * para o nível do plugin e aquele arquivo deixou de existir.
     */
    /* A rede é síncrona, e por isso não basta sozinha.
     *
     * Auditoria externa (codex-cli, gpt-5.6-sol, 2026-09-01 — segunda família de
     * modelo, pedida justamente porque o defeito da rodada 6 foi erro de
     * raciocínio sobre contrato de plataforma, o tipo de viés que um revisor da
     * mesma família tende a repetir): o `try/catch` pega exceção SÍNCRONA que
     * escape de `main()`. Não pega `unhandledRejection` nem throw dentro de
     * callback/timer — os dois derrubam o processo com exit 1, que é o mesmo
     * fail-open de antes. `main()` é síncrono hoje; os handlers abaixo existem
     * para que ele possa deixar de ser sem reabrir o buraco.
     */
    const negarPorFalhaInterna = (origem, err) => {
      const detalhe = (err && err.message) ? err.message : String(err);
      process.stderr.write(
        `portaria: falha interna (${origem}), e por isso o despacho foi NEGADO — ${detalhe}\n` +
        `a portaria nega quando nao consegue decidir; crashar deixaria o despacho passar.\n` +
        `para destravar: conserte o erro acima, ou tire o bloco da portaria do hooks/hooks.json do plugin.\n`
      );
      process.exit(2);
    };
    process.on("uncaughtException", (err) => negarPorFalhaInterna("excecao nao capturada", err));
    process.on("unhandledRejection", (err) => negarPorFalhaInterna("promise rejeitada", err));

    try {
      main();
    } catch (err) {
      negarPorFalhaInterna("main", err);
    }
  }
}
