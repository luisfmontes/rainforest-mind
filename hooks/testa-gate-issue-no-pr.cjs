#!/usr/bin/env node
/**
 * Bateria para gate-issue-no-pr.cjs (S6 do plano 2026-12-04-gates-comportamento).
 *
 * Caixa de repositório em mkdtempSync, FORA do repo, com um bare como origin e a
 * branch fluxo/x que muda scripts/a.cjs. Nada escreve em ~/.rainforest (RFM_ROOT
 * aponta para uma pasta vazia).
 *
 * Casos:
 *   A: corpo cita scripts/a.cjs:12 (no diff)           → exit 2, nomeia o arquivo e Fora deste PR:
 *   B: mesmo corpo + linha `Fora deste PR: <motivo>`    → exit 0
 *   C: corpo cita scripts/b.cjs (fora do diff)          → exit 0
 *   D: corpo cita só docs/design.md e scripts/testa-a.sh → exit 0
 *   E: na branch padrão (main)                          → exit 0
 *   F: --repo outro/repo                                → exit 0
 *   G: --body-file com o corpo do A                     → exit 2
 *   H: scripts/c.cjs editado e não commitado            → exit 2
 *   I: chave gate-issue-no-pr desligada no projeto      → exit 0
 *   J: squash da branch já em origin/main                → exit 0
 *   K: idem, e a main mudou o arquivo de novo           → exit 0
 *   L: idem, e a branch commitou outra versão           → exit 2
 *   M: idem ao J, com o arquivo editado sem commit      → exit 2
 *   N: a branch apaga o arquivo: exit 2 antes do merge, 0 depois
 *   O: o squash foi revertido na main                    → exit 2
 *   P: só um commit de dentro de um merge alheio tinha a versão da branch → exit 2
 *   Q: a branch muda conteúdo e modo, a main só o conteúdo → exit 2
 *   R: hooks.json registra o gate no matcher Bash       → presente
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { caminhoExecutavel } = require('./lib/resolver-executavel.cjs');

const GIT = caminhoExecutavel('git');
const hookPath = path.join(__dirname, 'gate-issue-no-pr.cjs');
const hooksJsonPath = path.join(__dirname, 'hooks.json');

let ok = 0;
let falha = 0;

function teste(nome, fn) {
  try {
    fn();
    console.log(`  ok   ${nome}`);
    ok++;
  } catch (e) {
    console.error(`  FALHA ${nome}: ${e.message}`);
    falha++;
  }
}

function assert(condicao, msg) {
  if (!condicao) throw new Error(msg);
}

function git(cwd, args) {
  const r = spawnSync(GIT, args, {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} falhou: ${r.stderr}`);
  return r.stdout;
}

// Caixa: repo de trabalho, bare como origin, branch fluxo/x, c.cjs editado sem commit.
const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-issue-no-pr-'));
const trabalho = path.join(caixa, 'trabalho');
const raizDados = path.join(caixa, 'dados');
fs.mkdirSync(path.join(trabalho, 'scripts'), { recursive: true });
fs.mkdirSync(raizDados, { recursive: true });

git(caixa, ['init', '--bare', '-q', path.join(caixa, 'origin.git')]);
git(caixa, ['init', '-q', '-b', 'main', trabalho]);
git(trabalho, ['config', 'user.email', 'teste@example.invalid']);
git(trabalho, ['config', 'user.name', 'teste']);
git(trabalho, ['config', 'commit.gpgsign', 'false']);
for (const nome of ['a', 'b', 'c']) {
  fs.writeFileSync(path.join(trabalho, 'scripts', `${nome}.cjs`), `// ${nome} v1\n`);
}
git(trabalho, ['add', 'scripts/a.cjs', 'scripts/b.cjs', 'scripts/c.cjs']);
git(trabalho, ['commit', '-q', '-m', 'base']);
git(trabalho, ['remote', 'add', 'origin', path.join(caixa, 'origin.git')]);
git(trabalho, ['push', '-q', '-u', 'origin', 'main']);
// Depois do push, o origin aponta para um slug de GitHub: o gate compara `--repo` com ele.
git(trabalho, ['remote', 'set-url', 'origin', 'https://github.com/o/r.git']);
git(trabalho, ['checkout', '-q', '-b', 'fluxo/x']);
fs.writeFileSync(path.join(trabalho, 'scripts', 'a.cjs'), '// a v2\n');
git(trabalho, ['add', 'scripts/a.cjs']);
git(trabalho, ['commit', '-q', '-m', 'mudanca a']);
// c.cjs modificado e não commitado: só o `git diff HEAD` o enxerga.
fs.writeFileSync(path.join(trabalho, 'scripts', 'c.cjs'), '// c v2 sem commit\n');

function rodaGate(comando, cwd = trabalho) {
  const env = { ...process.env, RFM_ROOT: raizDados };
  delete env.RAINFOREST_GATE_OFF;
  const payload = { tool_name: 'Bash', tool_input: { command: comando }, cwd };
  return spawnSync(process.execPath, [hookPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env,
    timeout: 30000,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

const CORPO_A = 'Defeito em scripts/a.cjs:12 no caminho feliz';

teste('A: corpo cita scripts/a.cjs:12 (no diff) → exit 2, nomeia o arquivo e Fora deste PR:', () => {
  const r = rodaGate(`gh issue create --repo o/r --title "Bug" --body "${CORPO_A}"`);
  assert(r.status === 2, `esperava exit 2, veio ${r.status} (stderr: ${r.stderr})`);
  assert(r.stderr.includes('scripts/a.cjs'), `stderr sem scripts/a.cjs: ${r.stderr}`);
  assert(r.stderr.includes('Fora deste PR:'), `stderr sem a linha de saída: ${r.stderr}`);
});

teste('B: mesmo corpo + linha Fora deste PR: → exit 0', () => {
  const corpo = `${CORPO_A}\nFora deste PR: outro repo de cliente`;
  const r = rodaGate(`gh issue create --repo o/r --title "Bug" --body "${corpo}"`);
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
});

teste('C: corpo cita scripts/b.cjs (fora do diff) → exit 0', () => {
  const r = rodaGate('gh issue create --repo o/r --title "Bug" --body "Defeito em scripts/b.cjs:3"');
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
});

teste('D: corpo cita só docs/design.md e scripts/testa-a.sh → exit 0', () => {
  const r = rodaGate('gh issue create --repo o/r --title "Bug" --body "Veja docs/design.md e scripts/testa-a.sh"');
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
});

teste('E: na branch padrão (main) → exit 0', () => {
  git(trabalho, ['checkout', '-q', 'main']);
  try {
    const r = rodaGate(`gh issue create --repo o/r --title "Bug" --body "${CORPO_A}"`);
    assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
  } finally {
    git(trabalho, ['checkout', '-q', 'fluxo/x']);
  }
});

teste('F: --repo outro/repo → exit 0', () => {
  const r = rodaGate(`gh issue create --repo outro/repo --title "Bug" --body "${CORPO_A}"`);
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
});

teste('G: --body-file com o corpo do A → exit 2', () => {
  fs.writeFileSync(path.join(trabalho, 'corpo.md'), `${CORPO_A}\n`);
  const r = rodaGate('gh issue create --repo o/r --title "Bug" --body-file corpo.md');
  assert(r.status === 2, `esperava exit 2, veio ${r.status} (stderr: ${r.stderr})`);
  assert(r.stderr.includes('scripts/a.cjs'), `stderr sem scripts/a.cjs: ${r.stderr}`);
});

teste('H: scripts/c.cjs editado e não commitado → exit 2', () => {
  const r = rodaGate('gh issue create --repo o/r --title "Bug" --body "Defeito em scripts/c.cjs:7"');
  assert(r.status === 2, `esperava exit 2, veio ${r.status} (stderr: ${r.stderr})`);
  assert(r.stderr.includes('scripts/c.cjs'), `stderr sem scripts/c.cjs: ${r.stderr}`);
});

teste('I: chave gate-issue-no-pr desligada no projeto → exit 0', () => {
  fs.mkdirSync(path.join(trabalho, '.rainforest'), { recursive: true });
  fs.writeFileSync(path.join(trabalho, '.rainforest', 'config.json'), JSON.stringify({ 'gate-issue-no-pr': false }));
  try {
    const r = rodaGate(`gh issue create --repo o/r --title "Bug" --body "${CORPO_A}"`);
    assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
  } finally {
    fs.rmSync(path.join(trabalho, '.rainforest'), { recursive: true, force: true });
  }
});

// #862: o merge por squash cria um commit novo na main, e o diff da branch segue inteiro.
// Os casos avançam a main por um segundo worktree e publicam em refs/remotes/origin/main,
// que é o que o `git fetch` faria.
const daMain = path.join(caixa, 'da-main');
git(trabalho, ['worktree', 'add', '-q', daMain, 'main']);
function avancaMain(arquivo, conteudo, mensagem) {
  const alvo = path.join(daMain, 'scripts', arquivo);
  if (conteudo === null) fs.rmSync(alvo);
  else fs.writeFileSync(alvo, conteudo);
  git(daMain, ['add', '-u', '--', `scripts/${arquivo}`]);
  git(daMain, ['commit', '-q', '-m', mensagem]);
  git(trabalho, ['update-ref', 'refs/remotes/origin/main', 'main']);
}
const rodaA = () => rodaGate(`gh issue create --repo o/r --title "Bug" --body "${CORPO_A}"`);
const esperaExit = (r, n) => assert(r.status === n, `esperava exit ${n}, veio ${r.status} (stderr: ${r.stderr})`);

teste('J: squash da branch já em origin/main → exit 0', () => {
  avancaMain('b.cjs', '// b v2\n', 'outro assunto');
  esperaExit(rodaA(), 2); // main andou sem o arquivo da branch: continua recusando
  avancaMain('a.cjs', '// a v2\n', 'squash do PR');
  esperaExit(rodaA(), 0);
  const r = rodaGate(`gh issue create --repo o/r --title "Bug" --body "${CORPO_A}"`, path.join(trabalho, 'scripts'));
  esperaExit(r, 0); // de uma subpasta, o caminho citado segue relativo à raiz
});

teste('K: a main mudou o arquivo de novo depois do squash → exit 0', () => {
  avancaMain('a.cjs', '// a v3\n', 'outro PR');
  esperaExit(rodaA(), 0);
});

teste('M: squash na main e o arquivo editado sem commit → exit 2', () => {
  fs.writeFileSync(path.join(trabalho, 'scripts', 'a.cjs'), '// a v4 sem commit\n');
  try {
    esperaExit(rodaA(), 2);
  } finally {
    git(trabalho, ['checkout', '-q', '--', 'scripts/a.cjs']);
  }
});

teste('L: squash na main e a branch commitou outra versão → exit 2', () => {
  fs.writeFileSync(path.join(trabalho, 'scripts', 'a.cjs'), '// a v5\n');
  git(trabalho, ['commit', '-q', '-m', 'depois do merge', '--', 'scripts/a.cjs']);
  esperaExit(rodaA(), 2);
});

teste('N: a branch apaga o arquivo → exit 2 antes do merge, exit 0 depois', () => {
  git(trabalho, ['rm', '-q', '--', 'scripts/b.cjs']);
  git(trabalho, ['commit', '-q', '-m', 'apaga b']);
  const roda = () => rodaGate('gh issue create --repo o/r --title "Bug" --body "Defeito em scripts/b.cjs:3"');
  esperaExit(roda(), 2);
  avancaMain('b.cjs', null, 'squash que apaga b');
  esperaExit(roda(), 0);
});

// Os três casos abaixo usam uma branch nova por arquivo, saída da main de agora.
function branchCom(nome, conteudo, { executavel = false } = {}) {
  git(trabalho, ['checkout', '-q', '-f', '-b', `fluxo/${nome}`, 'origin/main']);
  fs.writeFileSync(path.join(trabalho, 'scripts', 'a.cjs'), conteudo);
  git(trabalho, ['add', '--', 'scripts/a.cjs']);
  if (executavel) {
    git(trabalho, ['config', 'core.fileMode', 'false']);
    git(trabalho, ['update-index', '--chmod=+x', 'scripts/a.cjs']);
  }
  git(trabalho, ['commit', '-q', '-m', nome]);
}

teste('O: PR revertido na main volta a contar → exit 2', () => {
  const antes = fs.readFileSync(path.join(daMain, 'scripts', 'a.cjs'), 'utf8');
  branchCom('o', '// a o\n');
  avancaMain('a.cjs', '// a o\n', 'squash do O');
  esperaExit(rodaA(), 0);
  avancaMain('a.cjs', antes, 'revert do O');
  esperaExit(rodaA(), 2);
});

teste('P: versão que só passou por dentro de um merge alheio não entrou → exit 2', () => {
  branchCom('p', '// a p\n');
  git(daMain, ['checkout', '-q', '-b', 'alheia']);
  for (const v of ['// a p\n', '// a p final\n']) {
    fs.writeFileSync(path.join(daMain, 'scripts', 'a.cjs'), v);
    git(daMain, ['commit', '-q', '-m', 'alheio', '--', 'scripts/a.cjs']);
  }
  git(daMain, ['checkout', '-q', 'main']);
  git(daMain, ['merge', '-q', '--no-ff', '-m', 'merge alheio', 'alheia']);
  git(trabalho, ['update-ref', 'refs/remotes/origin/main', 'main']);
  esperaExit(rodaA(), 2);
});

teste('Q: a main recebeu o conteúdo, mas não o modo → exit 2', () => {
  branchCom('q', '// a q\n', { executavel: true });
  avancaMain('a.cjs', '// a q\n', 'só o conteúdo');
  esperaExit(rodaA(), 2);
});

// Desde 2026-12-20 (#811 P1) o gate roda dentro de hooks/despachante.cjs: a tabela
// hooks/despachante-gates.json diz o matcher dele, e o bloco do despachante no hooks.json
// precisa casar Bash para o processo do despachante subir.
teste('R: despachante-gates.json registra o gate com matcher Bash e o bloco do despachante casa Bash', () => {
  const tabela = JSON.parse(fs.readFileSync(path.join(__dirname, 'despachante-gates.json'), 'utf8'));
  const entrada = tabela.find((g) => g.arquivo === 'hooks/gate-issue-no-pr.cjs');
  assert(entrada && entrada.matcher === 'Bash', 'gate-issue-no-pr.cjs não está na tabela do despachante com matcher Bash');
  const hj = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  const bloco = hj.hooks.PreToolUse.find((g) => g.hooks.some((h) => h.command.includes('despachante.cjs')));
  assert(bloco && new RegExp(`^(?:${bloco.matcher})$`).test('Bash'), 'bloco do despachante no hooks.json não casa Bash');
});

fs.rmSync(caixa, { recursive: true, force: true });

console.log(`\n== resultado: ${ok} ok, ${falha} falha(s) ==`);
process.exit(falha > 0 ? 1 : 0);
