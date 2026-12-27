#!/usr/bin/env node
/**
 * Resolvedor de estágio ativo por branch
 *
 * Retorna o estágio ativo (próximo não-fechado) do fluxo cuja branch atual
 * casa com o slug do arquivo de estado, sem precisar da slug explícita.
 *
 * O casamento slug × branch mora em ./slug-branch.cjs (D2 do design
 * branch-datada-e-componentes), reexportado daqui: slug inteiro, sem a data ou
 * sem o `fluxo-<N>-`, e o sufixo `-t<n>` de tarefa paralela.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { caminhoExecutavel } = require('./resolver-executavel.cjs');
const { casaSlugComBranch, branchEsperada } = require('./slug-branch.cjs');

// Lógica oficial de fechamento e de próximo estágio: vem do `estado.cjs`, que é
// o dono dela. O caminho é relativo a `__dirname`, não ao cwd — resolve igual
// rodando da raiz do projeto, de um worktree, ou do cache do plugin.
//
// NÃO há fallback local, e a ausência dele é a decisão. Até 2026-09-01 havia
// duas coisas erradas aqui, achadas em rodadas seguidas da revisão: primeiro um
// `require` guardado numa variável que ninguém lia, ao lado de um comentário
// prometendo usar a lógica oficial (rodada 4); depois, já com o import de
// verdade, uma cópia local `proximoLocal`/`estaFechadoLocal` mantida como
// fallback — byte-idêntica ao oficial e **descoberta por teste nenhum**. A
// rodada 5 provou: sabotar só a cópia deixava a bateria VERDE.
//
// Cópia sem teste ao lado do original é divergência esperando data, e por isso
// ela saiu. Mas o argumento que veio junto — "se o `estado.cjs` não carregar, o
// certo é estourar alto e agora, porque a portaria é fail-closed" — estava
// ERRADO, e a rodada 6 da revisão pegou: estourar aqui produz exit 1 no hook, e
// exit 1 num `PreToolUse` é erro NÃO-BLOQUEANTE — o despacho passa. Estourar
// abria a portaria, não fechava.
//
// O `require` continua sem `try/catch` de propósito: quem transforma exceção em
// decisão é a rede no topo de `hooks/portaria.cjs`, que captura qualquer coisa
// que escape de `main()` e sai com exit 2 e motivo. Uma rede só, no lugar onde
// a decisão mora — e não `try/catch` espalhado devolvendo valor inventado.
const { proximo } = require("../../scripts/estado.cjs");

// ============================================================================
// ESTADO LOCAL EM OUTRO WORKTREE (D16 do design 2026-12-26)
// ============================================================================

// Com `docs/rainforest/` ignorado pelo git, o estado só existe no worktree da
// sessão, e o worktree da tarefa nasce sem a pasta. Devolve a pasta de estado do
// ÚNICO outro worktree que tem arquivo cujo slug casa com a branch; nenhum ou mais
// de um é null. Só abre processo quando `cwd` é worktree linkado: nele o `.git` é
// um arquivo que aponta para `<git-dir>/worktrees/<nome>`.
function estadoEmOutroWorktree(cwd, branchBase) {
  try {
    const ponteiro = fs.readFileSync(path.join(cwd, '.git'), 'utf8').trim(); // diretório: lança
    if (!/[\\/]worktrees[\\/][^\\/]+$/.test(ponteiro)) return null;
    const saida = execFileSync(caminhoExecutavel('git'), ['worktree', 'list', '--porcelain'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      windowsHide: true,
    });
    const achados = [];
    for (const bloco of saida.replace(/\r/g, '').split('\n\n')) {
      const linhas = bloco.split('\n');
      if (!linhas[0].startsWith('worktree ')) continue;
      if (linhas.some((l) => /^(bare|detached|prunable)\b/.test(l))) continue;
      const raiz = linhas[0].slice('worktree '.length);
      // Mesma regra de `ehWorktreeDeAgente` (contexto-sessao.cjs), repetida para não
      // criar require que as caixas de bateria não copiam.
      if (/[\\/]\.claude[\\/]worktrees[\\/]agent-/.test(raiz)) continue;
      const dir = path.join(raiz, 'docs', 'rainforest', 'estado');
      if (!fs.existsSync(dir)) continue;
      const casa = fs.readdirSync(dir).some((f) => f.endsWith('.json') && casaSlugComBranch(f.slice(0, -5), branchBase));
      if (casa) achados.push(dir);
    }
    return achados.length === 1 ? achados[0] : null;
  } catch (_) {
    return null;
  }
}

// ============================================================================
// RESOLVER
// ============================================================================

// A3: a pasta local tem arquivo cujo slug casa com a branch? Erro de leitura conta como não.
function temEstadoDaBranch(dir, branchBase) {
  try {
    return fs.readdirSync(dir).some((f) => f.endsWith('.json') && casaSlugComBranch(f.slice(0, -5), branchBase));
  } catch (_) {
    return false;
  }
}

// A3: o info/exclude do git common dir ignora docs/rainforest? Aceita a forma que garantirExclude
// (scripts/estado.cjs) grava e as equivalentes. Sem git, ou sem o arquivo, não ignora.
const FORMAS_DE_IGNORAR_ESTADO = ['docs/rainforest', 'docs/rainforest/', '/docs/rainforest/'];
function ignoraEstadoNoExclude(cwd) {
  try {
    const comum = execFileSync(caminhoExecutavel('git'), ['rev-parse', '--git-common-dir'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      windowsHide: true,
    }).trim();
    const linhas = fs.readFileSync(path.resolve(cwd, comum, 'info', 'exclude'), 'utf8').split(/\r?\n/);
    return linhas.some((l) => FORMAS_DE_IGNORAR_ESTADO.includes(l.trim()));
  } catch (_) {
    return false;
  }
}

function resolver({ cwd }) {
  // cwd deve ser a raiz de um repositório git
  if (!cwd || typeof cwd !== 'string') return null;

  // 1. Obter branch atual
  let branch;
  try {
    branch = execFileSync(caminhoExecutavel('git'), ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch (_) {
    // Não é repositório git ou git falhou
    return null;
  }

  if (!branch || branch === 'HEAD') {
    return null; // Não há branch clara
  }

  // 2. Remover prefixos tipo 'fluxo/' (convenção de branch)
  // A branch pode ser 'fluxo/memoria-e-dados' ou 'memoria-e-dados'
  const branchBase = branch.replace(/^.*?\//, '');

  // 3. Ler arquivos de estado de `docs/rainforest/estado/`
  let dirEstado = path.join(cwd, 'docs', 'rainforest', 'estado');
  let arquivos;
  try {
    if (!fs.existsSync(dirEstado)) dirEstado = estadoEmOutroWorktree(cwd, branchBase);
    // A3: pasta local ignorada sem arquivo da branch não esconde o estado conduzido do outro worktree.
    // Se o outro não existe, fica a pasta local.
    const local = path.join(cwd, 'docs', 'rainforest', 'estado');
    if (fs.existsSync(local) && !temEstadoDaBranch(local, branchBase) && ignoraEstadoNoExclude(cwd)) {
      dirEstado = estadoEmOutroWorktree(cwd, branchBase) || local;
    }
    if (!dirEstado) return null;
    arquivos = fs.readdirSync(dirEstado).filter((f) => f.endsWith('.json'));
  } catch (_) {
    return null;
  }

  if (!arquivos.length) return null;

  // 4. Candidatos: arquivos cujo slug casa com a branch (`casaSlugComBranch`) e que
  // têm estágio aberto. Ambiguidade continua negando: dois arquivos que casam com
  // estágio aberto viram dois candidatos e o `candidatos.length !== 1` devolve null.
  let candidatos = [];

  for (const arquivo of arquivos) {
    const slug = arquivo.replace(/\.json$/, '');
    const casa = casaSlugComBranch(slug, branchBase);
    if (!casa) continue;
    let estado;

    // Ler o JSON
    try {
      const conteudo = fs.readFileSync(path.join(dirEstado, arquivo), 'utf8');
      estado = JSON.parse(conteudo);
    } catch (_) {
      // JSON inválido ou arquivo ilegível — não conta como candidato
      continue;
    }

    if (!estado || typeof estado !== 'object') continue;
    const casaExato = casa === 'exato';

    // Verificar se há estágio aberto (próximo !== null)
    const prox = proximo(estado);
    if (prox === null) {
      // Fluxo completo — não é candidato
      continue;
    }

    // É candidato!
    candidatos.push({ slug, estado, estagio: prox, exato: casaExato });
  }

  // 5. Retornar resultado
  // Casamento exato vence: o de tarefa só entra quando nenhum candidato casou a branch inteira
  const exatos = candidatos.filter((c) => c.exato);
  if (exatos.length > 0) candidatos = exatos;
  // Ambiguidade nega — a condição tem que existir literal como `candidatos.length !== 1`
  if (candidatos.length !== 1) {
    return null;
  }

  const { slug, estagio } = candidatos[0];
  // `raiz` só aparece quando o estado veio de outro worktree: quem lê plano ou estado do
  // fluxo depois do `resolver` tem de ler lá, não no cwd.
  if (dirEstado === path.join(cwd, 'docs', 'rainforest', 'estado')) return { slug, estagio };
  return { slug, estagio, raiz: path.resolve(dirEstado, '..', '..', '..') };
}

// Issue #447: quando `resolver` devolve null numa branch de trabalho, a portaria
// dizia so "fora-de-fluxo", e achar a causa (branch com o slug inteiro, com data,
// nao casa) exigia ler este arquivo. `diagnosticar` refaz a leitura e devolve o
// que faltou: a branch lida, a base comparada e os fluxos abertos mais perto, cada
// um com a branch que casaria. Falha aberta: qualquer erro devolve null e a
// mensagem sai sem o diagnostico, como antes.
function distancia(a, b) {
  const linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = linha[0];
    linha[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = linha[j];
      linha[j] = Math.min(linha[j] + 1, linha[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return linha[b.length];
}

function diagnosticar({ cwd }, limite = 3) {
  try {
    const branch = execFileSync(caminhoExecutavel('git'), ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    if (!branch || branch === 'HEAD') return null;
    const branchBase = branch.replace(/^.*?\//, '');
    const dirEstado = path.join(cwd, 'docs', 'rainforest', 'estado');
    if (!fs.existsSync(dirEstado)) return { branch, branchBase, abertos: [], casados: 0 };
    const abertos = [];
    let exatos = 0;
    let tarefas = 0;
    for (const arquivo of fs.readdirSync(dirEstado).filter((f) => f.endsWith('.json'))) {
      const slug = arquivo.replace(/\.json$/, '');
      let estado;
      try {
        estado = JSON.parse(fs.readFileSync(path.join(dirEstado, arquivo), 'utf8'));
      } catch (_) {
        continue;
      }
      if (!estado || typeof estado !== 'object' || proximo(estado) === null) continue;
      const casa = casaSlugComBranch(slug, branchBase);
      if (casa === 'exato') exatos++;
      else if (casa === 'tarefa') tarefas++;
      const curta = branchEsperada(slug);
      abertos.push({ slug, esperado: `fluxo/${curta} ou fluxo/${curta}-t<n>`, d: Math.min(distancia(branchBase, curta), distancia(branchBase, slug)) });
    }
    abertos.sort((x, y) => x.d - y.d || x.slug.localeCompare(y.slug));
    const casados = exatos > 0 ? exatos : tarefas;
    return { branch, branchBase, casados, abertos: abertos.slice(0, limite).map(({ slug, esperado }) => ({ slug, esperado })) };
  } catch (_) {
    return null;
  }
}

module.exports = { resolver, diagnosticar, casaSlugComBranch };
