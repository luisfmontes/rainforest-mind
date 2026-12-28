#!/usr/bin/env node
/**
 * Fecha Issue com evidência: comenta com comando + saída, só então fecha.
 *
 * Uso: node scripts/fechar-issue.cjs <n> --comando <c> (--saida <texto> | --saida-arquivo <caminho>)
 *
 *      node scripts/fechar-issue.cjs <n> --cancelada --motivo <texto>
 *
 * --cancelada é para a decisão do usuário de não fazer: não há entrega a provar, então
 * não cobra critério de pronto. O motivo vira comentário e a Issue fecha como "not
 * planned". O comentário não leva o marcador de evidência, senão um PR posterior com
 * `closes #n` passaria no gate com ele.
 *
 * --saida recebe texto colado; se o valor for o caminho de um arquivo que
 * existe de verdade, o script recusa (Issue #269 — colar um caminho onde se
 * espera saída é sempre erro) e instrui a usar --saida-arquivo <caminho>.
 *
 * Exits:
 *   0 — comentário postado, Issue fechada
 *   1 — gh recusou (comentário ou close), saída dele colada
 *   2 — uso errado (sem flags, n inválido, --saida com caminho de arquivo, etc.)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { MARCADOR } = require(path.join(__dirname, '..', 'hooks', 'lib', 'marcador-evidencia.cjs'));
const { resolverExecutavel, executar, caminhoExecutavel } = require(path.join(__dirname, '..', 'hooks', 'lib', 'resolver-executavel.cjs'));

const RE_CRITERIO = /^##\s+Crit[eé]rio de pronto\s+\(falsific[áa]vel\)/m;
const RE_PRONTO_QUANDO = /^(?:#{2,3}[ \t]+Pronto quando\b|(?:[-*][ \t]+)?\*\*Pronto quando:\*\*|Pronto quando:)/m;

/**
 * Tenta rodar git rev-parse --show-toplevel no cwd.
 * Retorna o toplevel ou null se falhar.
 */
function getGitToplevel(cwd) {
  try {
    const resultado = execFileSync(caminhoExecutavel('git'), ['-C', cwd, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return resultado.trim();
  } catch {
    return null;
  }
}

/**
 * Valida se um caminho de arquivo está dentro do repositório.
 * Retorna true se o arquivo está dentro, false caso contrário.
 */
function estaNoRepositorio(caminhoArquivo) {
  try {
    // Resolver o caminho do arquivo de forma absoluta e real
    const caminhoReal = fs.realpathSync.native(caminhoArquivo);

    // Obter o toplevel do repositório (do cwd atual)
    const cwd = process.cwd();
    const gitTop = getGitToplevel(cwd);
    if (!gitTop) {
      return false;
    }

    // Resolver o git toplevel também
    const gitTopReal = fs.realpathSync.native(gitTop);

    // Verificar se o arquivo está dentro do toplevel
    const relative = path.relative(gitTopReal, caminhoReal);
    return !relative.startsWith('..');
  } catch {
    return false;
  }
}

// Parse argumentos
const args = process.argv.slice(2);

// Modo trava: verificar que gh é do sandbox (uso: node scripts/fechar-issue.cjs --verificar-gh <expected-dir>)
if (args[0] === '--verificar-gh' && args[1]) {
  const ghCmd = resolverExecutavel('gh');
  if (!ghCmd) {
    console.error('gh nao achado');
    process.exit(2);
  }
  const expectedDir = path.resolve(args[1]);
  const ghDir = path.dirname(path.resolve(ghCmd));
  if (ghDir !== expectedDir) {
    console.error(`gh nao eh do sandbox: ${ghCmd}`);
    process.exit(1);
  }
  console.log(`OK: gh eh do sandbox: ${ghCmd}`);
  process.exit(0);
}

if (args.length < 4) {
  console.error('Uso: node scripts/fechar-issue.cjs <n> --comando <c> (--saida <texto> | --saida-arquivo <caminho>)');
  console.error('     node scripts/fechar-issue.cjs <n> --cancelada --motivo <texto>');
  process.exit(2);
}

const n = args[0];
if (!/^\d+$/.test(n)) {
  console.error(`Erro: número de Issue inválido: ${n}`);
  process.exit(2);
}

let comando = null;
let saidaConteudo = null;
let cancelada = false;
let motivo = null;
const sobras = [];

for (let i = 1; i < args.length; i++) {
  if (args[i] === '--comando' && i + 1 < args.length) {
    comando = args[++i];
  } else if (args[i] === '--cancelada') {
    cancelada = true;
  } else if (args[i] === '--motivo' && i + 1 < args.length) {
    motivo = args[++i];
  } else if (args[i] === '--saida' && i + 1 < args.length) {
    const valor = args[++i];
    if (fs.existsSync(valor) && fs.statSync(valor).isFile()) {
      console.error(`RECUSADO: --saida recebeu o caminho de um arquivo existente (${valor}).`);
      console.error(`Use --saida-arquivo ${valor} para ler o conteudo do arquivo.`);
      process.exit(2);
    }
    saidaConteudo = valor;
  } else if (args[i] === '--saida-arquivo' && i + 1 < args.length) {
    const caminhoArquivo = args[++i];
    // Validar se o arquivo está dentro do repositório
    if (!estaNoRepositorio(caminhoArquivo)) {
      console.error(`RECUSADO: --saida-arquivo fora do repositorio`);
      process.exit(2);
    }
    try {
      saidaConteudo = fs.readFileSync(caminhoArquivo, 'utf-8');
    } catch (err) {
      console.error(`Erro: não consegui ler arquivo ${caminhoArquivo}: ${err.message}`);
      process.exit(2);
    }
  } else {
    sobras.push(args[i]);
  }
}

if (cancelada || motivo !== null || sobras.includes('--motivo')) {
  if (!cancelada || !(motivo || '').trim() || motivo.startsWith('--') || comando !== null || saidaConteudo !== null || sobras.length) {
    console.error('Erro: --cancelada pede --motivo "<por quê>" e não se mistura com --comando nem --saida');
    process.exit(2);
  }
  if (motivo.includes(MARCADOR)) {
    console.error('RECUSADO: o motivo traz o marcador de evidência, e cancelamento não é evidência de pronto');
    process.exit(2);
  }
} else if (!comando || saidaConteudo === null) {
  console.error('Erro: --comando e (--saida ou --saida-arquivo) são obrigatórios');
  process.exit(2);
}

// Verificar se gh existe (o executar() faz isso também)
if (!resolverExecutavel('gh')) {
  console.error('RECUSADO: nao achei o gh no PATH');
  process.exit(2);
}

// Cancelada não tem entrega a provar: pula a leitura do critério
if (!cancelada) {
  // Ler o corpo da Issue para verificar se tem a seção obrigatória
  const issueViewResult = executar('gh', ['issue', 'view', n, '--json', 'body'], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  if (issueViewResult.status !== 0) {
    const saida = issueViewResult.stdout || issueViewResult.stderr || '';
    console.error(saida);
    process.exit(1);
  }

  let issueBody = '';
  try {
    const viewOutput = issueViewResult.stdout || '';
    const parsed = JSON.parse(viewOutput);
    issueBody = parsed.body || '';
  } catch (err) {
    console.error(`Erro ao parsear resposta de 'gh issue view': ${err.message}`);
    process.exit(1);
  }

  // Verificar se o corpo contém a seção obrigatória
  // Aceita o cabeçalho canônico (com os parênteses literais, ver commands/issue.md)
  // e também as formas "Pronto quando" (cabeçalho ## ou ###, negrito ou linha).
  const temCriterio = RE_CRITERIO.test(issueBody) || RE_PRONTO_QUANDO.test(issueBody);
  if (!temCriterio) {
    console.error(`RECUSADO: a Issue #${n} nao tem criterio de pronto ("## Critério de pronto (falsificável)" ou "Pronto quando:")`);
    console.error(`Se o usuário decidiu não fazer: node scripts/fechar-issue.cjs ${n} --cancelada --motivo "<por quê>"`);
    process.exit(2);
  }
}

// Montar corpo do comentário
const corpo = cancelada ? `Cancelada, sem correção. Motivo: ${motivo.trim()}\n` : `${MARCADOR}

\`\`\`
${comando}
\`\`\`

\`\`\`
${saidaConteudo}
\`\`\`
`;

// Escrever em arquivo temporário
const tmpFile = path.join(os.tmpdir(), `fechar-issue-${Date.now()}-${Math.random().toString(36).substring(7)}.txt`);
fs.writeFileSync(tmpFile, corpo, 'utf-8');

try {
  // Chamar: gh issue comment
  const commentResult = executar('gh', ['issue', 'comment', n, '--body-file', tmpFile], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  if (commentResult.status !== 0) {
    const saida = commentResult.stdout || commentResult.stderr || '';
    console.error(saida);
    process.exit(1);
  }

  // Se comment foi 0, fechar a Issue
  // Pela API porque `--reason "not planned"` tem espaço, e gh em .cmd recebe o valor partido em dois
  const fechamento = cancelada
    ? ['api', '-X', 'PATCH', `repos/{owner}/{repo}/issues/${n}`, '-f', 'state=closed', '-f', 'state_reason=not_planned']
    : ['issue', 'close', n];
  const closeResult = executar('gh', fechamento, {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  if (closeResult.status !== 0) {
    const saida = closeResult.stdout || closeResult.stderr || '';
    console.error(saida);
    process.exit(1);
  }

  process.exit(0);
} finally {
  // Limpar arquivo temporário
  try {
    fs.unlinkSync(tmpFile);
  } catch {
    // Ignorar erro ao deletar
  }
}
