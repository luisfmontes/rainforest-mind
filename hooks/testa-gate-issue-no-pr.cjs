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
