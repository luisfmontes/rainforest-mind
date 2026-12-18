#!/usr/bin/env node
'use strict';
// Bateria curta das quatro formas da #801 (design 2026-12-18-lista-git): script de outra linguagem
// que chama `git add -A` por lista, lido pelo gate-staging-total num repo com arquivo sujo. A bateria
// longa do gate (testa-gate-staging-total.sh) tem os mesmos sete casos; esta existe para a mutacao
// rodar em segundos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const GATE = path.join(__dirname, 'gate-staging-total.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-lista-git-'));
let ok = 0, falha = 0;

function git(dir, ...args) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + r.stderr);
}

function caso(nome, esperado, linhas, repo, dados) {
  const command = linhas.join('\n');
  const payload = JSON.stringify({ cwd: repo, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  const env = { ...process.env, RFM_ROOT: dados };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [GATE], { input: payload, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (r.status === esperado) { ok++; console.log(`ok   ${nome} (exit ${r.status})`); }
  else { falha++; console.log(`FALHA ${nome}: esperava ${esperado}, veio ${r.status}`); }
}

try {
  const repo = path.join(tmp, 'repo');
  const dados = path.join(tmp, 'dados');
  fs.mkdirSync(repo);
  fs.mkdirSync(dados);
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 't@t');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'v1\n');
  git(repo, 'add', 'a.txt');
  git(repo, 'commit', '-qm', 'base');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'v2\n');

  const py = (...corpo) => ["python - <<'PY'", ...corpo, 'PY'];
  const rb = (...corpo) => ["ruby - <<'RB'", ...corpo, 'RB'];

  caso("737-d1 os.execvp('git',['git','add','-A']) barra", 2, py('import os', "os.execvp('git',['git','add','-A'])"), repo, dados);
  caso('737-d2 caminho com espaço até git.exe barra', 2, py('import subprocess', "subprocess.run(['C:/Program Files/Git/cmd/git.exe','add','-A'])"), repo, dados);
  caso('737-d3 comentário # entre os literais barra', 2, py('import os', "os.execvp('git', [", "  'git', # c", "  'add', '-A'])"), repo, dados);
  caso('737-d4 %w[git add -A] do Ruby barra', 2, rb('exec(*%w[git add -A])'), repo, dados);
  caso('737-ctl1 lista com status passa', 0, py('import os', "os.execvp('git',['git','status'])"), repo, dados);
  caso('737-ctl2 %w[gitlab add -A] passa', 0, rb('exec(*%w[gitlab add -A])'), repo, dados);
  caso('737-ctl3 prosa que cita git passa', 0, py("print('use git para versionar', ['a','b'])"), repo, dados);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
}
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
