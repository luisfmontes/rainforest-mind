#!/usr/bin/env node
// Bateria: a config do repositório medido não roda programa dentro de um gate.
//
// O PreToolUse roda antes da aprovação do comando. Um repositório clonado com `core.fsmonitor` ou
// com `core.sshCommand` e um objeto faltando num clone parcial rodava o programa da config quando o
// gate media o diff. Achado da revisão de segurança de 2026-12-22, reproduzido em três gates.
//
// Cada vetor tem controle positivo: o mesmo git, sem a proteção, tem de rodar o programa. Sem ele, a
// marca ausente não provaria nada.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const norm = (p) => p.replace(/\\/g, '/');
const CAIXA = norm(fs.mkdtempSync(path.join(os.tmpdir(), 'git-sem-programa-')));
const MARCA = `${CAIXA}/marca.txt`;
let ok = 0;
let falhas = 0;

function caso(nome, passou, detalhe) {
  if (passou) {
    ok++;
    console.log(`  ok    ${nome}`);
  } else {
    falhas++;
    console.log(`  FALHA ${nome} — ${detalhe}`);
  }
}

const AMBIENTE = { ...process.env, HOME: CAIXA, USERPROFILE: CAIXA, RAINFOREST_HOME: `${CAIXA}/dados` };
for (const v of ['GIT_NO_LAZY_FETCH', 'RAINFOREST_GATE_OFF', 'GIT_DIR', 'GIT_WORK_TREE']) delete AMBIENTE[v];

function git(dir, args) {
  return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: AMBIENTE, windowsHide: true, timeout: 30000 });
}

function gitOk(dir, args) {
  const r = git(dir, args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** Repo com um arquivo commitado e uma mudança no índice. */
function repo(nome) {
  const dir = `${CAIXA}/${nome}`;
  fs.mkdirSync(dir);
  gitOk(dir, ['init', '-q', '-b', 'main']);
  gitOk(dir, ['config', 'user.name', 'teste']);
  gitOk(dir, ['config', 'user.email', 'teste@example.invalid']);
  gitOk(dir, ['config', 'commit.gpgsign', 'false']);
  gitOk(dir, ['config', 'core.autocrlf', 'false']);
  fs.writeFileSync(`${dir}/a.txt`, 'um\ndois\ntres\n');
  gitOk(dir, ['add', 'a.txt']);
  gitOk(dir, ['commit', '-qm', 'base']);
  const blob = gitOk(dir, ['rev-parse', 'HEAD:a.txt']);
  fs.appendFileSync(`${dir}/a.txt`, 'quatro\n');
  gitOk(dir, ['add', 'a.txt']);
  return { dir, blob };
}

// O git entrega estes dois valores ao shell dele, e o node existe em todo runner.
const PROGRAMA = `${CAIXA}/programa.cjs`;
fs.writeFileSync(PROGRAMA, `require('fs').appendFileSync(${JSON.stringify(MARCA)}, 'rodou\\n');\nprocess.exit(1);\n`);
const COMANDO_DA_CONFIG = `node "${PROGRAMA}"`;

function repoFsmonitor() {
  const { dir } = repo('fsmonitor');
  gitOk(dir, ['config', 'core.fsmonitor', COMANDO_DA_CONFIG]);
  return dir;
}

function repoParcial() {
  const { dir, blob } = repo('parcial');
  fs.rmSync(`${dir}/.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`, { force: true });
  const config = [
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.url', 'ssh://exemplo.invalid/x'],
    ['remote.origin.promisor', 'true'],
    ['core.sshCommand', COMANDO_DA_CONFIG],
  ];
  for (const [chave, valor] of config) gitOk(dir, ['config', chave, valor]);
  return dir;
}

const rodou = () => fs.existsSync(MARCA);
const limpar = () => fs.rmSync(MARCA, { force: true });

function gate(arquivo, dir, payload) {
  limpar();
  return spawnSync(process.execPath, [path.join(__dirname, arquivo)], {
    input: JSON.stringify({ session_id: 's', hook_event_name: 'PreToolUse', cwd: dir, ...payload }),
    encoding: 'utf8',
    env: AMBIENTE,
    cwd: dir,
    windowsHide: true,
    timeout: 60000,
  });
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

try {
  const fsm = repoFsmonitor();
  const parcial = repoParcial();

  console.log('== controle: sem a protecao, o git roda o programa da config ==');
  const controles = [
    ['fsmonitor no diff', fsm, ['diff', '--cached', '--numstat']],
    ['fsmonitor no status', fsm, ['status', '--porcelain']],
    ['fsmonitor no check-ignore', fsm, ['check-ignore', 'a.txt']],
    ['fetch tardio no diff', parcial, ['diff', '--cached', '--numstat']],
  ];
  for (const [nome, dir, args] of controles) {
    limpar();
    git(dir, args);
    caso(`controle: ${nome} roda o programa`, rodou(), 'o programa nao rodou; o caso abaixo nao mede nada');
  }

  console.log('== gate: a config do repositorio medido nao roda programa ==');
  const commit = bash("git commit -m 'Ajusta o arquivo de teste'");
  const casos = [
    ['gate-mensagem-commit.cjs', 'fsmonitor', fsm, commit, 0],
    ['gate-mensagem-commit.cjs', 'fetch tardio', parcial, commit, 0],
    ['gate-publicacao-destino.cjs', 'fsmonitor', fsm, commit, 0],
    ['gate-publicacao-destino.cjs', 'fetch tardio', parcial, commit, 0],
    ['gate-staging-total.cjs', 'fsmonitor', fsm, bash('git add -A'), 2],
  ];
  for (const [arquivo, vetor, dir, payload, saida] of casos) {
    const r = gate(arquivo, dir, payload);
    caso(`${arquivo}: ${vetor} nao roda o programa`, !rodou() && r.status === saida,
      `rodou=${rodou()}; exit ${r.status}, esperado ${saida}; ${r.stderr}`);
  }
} finally {
  fs.rmSync(CAIXA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

console.log(`\n== resultado: ${ok} ok, ${falhas} falha(s) ==`);
process.exitCode = falhas === 0 ? 0 : 1;
