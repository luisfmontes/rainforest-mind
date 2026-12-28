#!/usr/bin/env node
// @categoria: guia
/**
 * Bloqueio de edição de código sem fluxo e sem caminho leve (#430).
 *
 * Bloqueia (exit 2, mensagem em stderr) o Edit/Write/MultiEdit de arquivo de código
 * fora de docs/ quando o repositório tem fluxo (rainforest ou protheus), nenhum está
 * aberto e a branch não tem o registro `leve` (`estado.cjs leve --motivo`). Repete a
 * cada edição: não há memória por sessão (D8 do design 2026-10-08-fluxo-pulado-bloqueio).
 *
 * A mensagem nomeia as duas saídas com comando pronto (D9): abrir o fluxo, ou o caminho
 * leve declarado. Chave `aviso-fluxo` do config desliga tudo (D4). Subagente (agent_id)
 * não é barrado aqui: quem barra o despacho de agente que edita é a portaria.
 *
 * O repositório é o do ARQUIVO editado, não o do cwd da sessão (emenda 1 do plano, D1/D9):
 * sessão no checkout principal editando um worktree de fluxo aberto passa.
 *
 * Arquivo que o git ignora passa (#623): não chega a commit nem a PR, e barrá-lo só
 * desviava a edição para o shell. Arquivo rastreado que casa com o .gitignore continua barrado.
 *
 * Extensões de código (comparadas em minúsculas): .js .cjs .mjs .ts .tsx .jsx .py .sh .ps1 .psm1 .prw .prx .tlpp .ch .dart .go .rs .java .cs .rb .php .sql .c .h .cpp .bat .cmd
 *
 * Repositório conduzido pelo rainforest (D1 a D3 do design 2026-12-26): o arquivo gravado é
 * passado a conducaoDe, que apaga o negativo da varredura e devolve a condução. O retorno decide o
 * trilho, porque o arquivo ainda não está no disco quando o PreToolUse roda.
 */

const fs = require('node:fs');
const path = require('node:path');
const { gitDeHook } = require('./lib/resolver-executavel.cjs');
const { leveDaBranch } = require('./lib/caminho-leve.cjs');
const { caminhoReal } = require('./lib/caminho-real.cjs');

const {
  EXTENSOES_CODIGO, diretorioExistente, toplevel, branchAtual, ehBranchPadraoDoRepo,
  detectarTrilho, fluXoAberto, mensagemHeadDestacado, mensagemBloqueio,
} = require('./lib/aviso-fluxo-comum.cjs');

// Sem --no-index: arquivo rastreado que casa com o .gitignore sai 1 e continua barrado,
// porque entra no próximo commit. Erro do git (128) também barra: a trava fecha na dúvida.
function ignoradoPeloGit(gitTop, relPath) {
  return gitDeHook(gitTop, ['check-ignore', '-q', '--', relPath]) !== null;
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    process.exit(0); // payload ilegível — não impacta a sessão
  }
  if (!ev || typeof ev !== 'object') process.exit(0);

  // Critério 1: sem agent_id (subagentes são barrados pela portaria, não aqui)
  if (typeof ev.agent_id === 'string' && ev.agent_id) {
    process.exit(0);
  }

  // Critério 2: arquivo com extensão de código
  if (!ev.tool_input || typeof ev.tool_input !== 'object' || !ev.tool_input.file_path) {
    process.exit(0);
  }
  const filePath = ev.tool_input.file_path;
  const ext = path.extname(filePath).toLowerCase();
  if (!EXTENSOES_CODIGO.has(ext)) {
    process.exit(0);
  }

  // Critério 4: repositório git do ARQUIVO (não do cwd): emenda 1 do plano, D1
  if (!ev.cwd) process.exit(0);
  const gitTop = toplevel(diretorioExistente(path.resolve(ev.cwd, filePath)));
  if (!gitTop) process.exit(0);

  // Critério 3: arquivo não sob docs/
  // Caminho real dos dois lados (lib caminho-real): no Windows o temp pode vir em nome curto 8.3
  // (`RUNNER~1`) e o git devolve o longo, e o `relative` subia com `..`.
  const normalize = (p) => p.split(/[\\/]/).join('/');
  const relPath = normalize(path.relative(caminhoReal(gitTop), caminhoReal(path.resolve(ev.cwd, filePath))));
  const partes = relPath.split('/');
  if (partes[0] === 'docs') {
    process.exit(0);
  }

  // Critério 5: repositório com fluxo (rainforest ou protheus). Repositório conduzido: o arquivo
  // gravado vai a conducaoDe, que apaga o negativo da varredura; o retorno decide o trilho.
  const arqConducao = path.join(__dirname, 'lib', 'conducao.cjs');
  const conduzidoAgora = fs.existsSync(arqConducao)
    && require(arqConducao).conducaoDe(gitTop, { gravando: path.resolve(ev.cwd, filePath) }) !== null;
  const trilho = conduzidoAgora ? 'rainforest' : detectarTrilho(gitTop);
  if (!trilho) {
    process.exit(0);
  }

  // Critério 6: config permite a trava (chave `aviso-fluxo`, padrão ligada)
  try {
    if (!require('./lib/config.cjs').ligado('aviso-fluxo', { projeto: gitTop })) {
      process.exit(0);
    }
  } catch {}

  // Critério 7: há fluxo aberto na branch
  if (fluXoAberto(gitTop, trilho)) {
    process.exit(0);
  }

  // HEAD destacado: sem branch não há fluxo nem `leve` possível (o estado.cjs recusa).
  const branch = branchAtual(gitTop);
  const headDestacado = branch === 'HEAD';

  // Critério 8: a branch tem o caminho leve declarado (D6, D7)
  if (!headDestacado && branch && leveDaBranch({ gitTop, branch })) {
    process.exit(0);
  }

  // Critério 9: arquivo ignorado pelo git não chega ao histórico, então não há fluxo a
  // exigir (#623). Por último, para só gastar o processo git onde ia barrar.
  if (ignoradoPeloGit(gitTop, relPath)) {
    process.exit(0);
  }

  // Bloqueio (D7, D9): o leve só é oferecido onde o estado.cjs o aceita.
  const ehBranchPadrao = ehBranchPadraoDoRepo(gitTop, branch);
  const ofereceLeve = !headDestacado && !(trilho === 'rainforest' && ehBranchPadrao);
  const texto = headDestacado
    ? mensagemHeadDestacado(trilho)
    : mensagemBloqueio(trilho, branch || 'desconhecida', ofereceLeve, gitTop);

  // fs.writeSync garante que a mensagem sai antes do exit.
  fs.writeSync(2, texto + '\n');
  process.exit(2); // bloqueio-fluxo
}

main();
