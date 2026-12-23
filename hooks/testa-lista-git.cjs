#!/usr/bin/env node
'use strict';
// Bateria curta da leitura de git em lista (#801, #846): script de outra linguagem
// que chama `git add -A` por lista, lido pelo gate-staging-total num repo com arquivo sujo. A bateria
// longa do gate (testa-gate-staging-total.sh) espelha estes casos, menos o 846-d1, de custo; esta existe para a mutacao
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
  const js = (...corpo) => ["cat > t.cjs <<'EOF'", ...corpo, 'EOF', 'node t.cjs'];

  caso("737-d1 os.execvp('git',['git','add','-A']) barra", 2, py('import os', "os.execvp('git',['git','add','-A'])"), repo, dados);
  caso('737-d2 caminho com espaço até git.exe barra', 2, py('import subprocess', "subprocess.run(['C:/Program Files/Git/cmd/git.exe','add','-A'])"), repo, dados);
  caso('737-d3 comentário # entre os literais barra', 2, py('import os', "os.execvp('git', [", "  'git', # c", "  'add', '-A'])"), repo, dados);
  caso('737-d4 %w[git add -A] do Ruby barra', 2, rb('exec(*%w[git add -A])'), repo, dados);
  caso("737-d5 comentário // entre os literais barra", 2, js("require('child_process').spawnSync('git', [", "  'add', // todos", "  '-A'])"), repo, dados);
  caso("737-d6 barra invertida e GIT.EXE barra", 2, py("import subprocess", "subprocess.run(['C:\\\\Program Files\\\\Git\\\\cmd\\\\GIT.EXE','add','-A'])"), repo, dados);
  caso("737-d7 %W[] do Ruby barra", 2, rb("exec(*%W[git add -A])"), repo, dados);
  caso("737-ctl4 comentário com aspas depois da lista passa", 0, py("import subprocess", "subprocess.run(['git','add','f.txt'])  # don't -A it's ok"), repo, dados);
  caso("737-d8 %w citado numa string barra (falha fechado)", 2, rb("puts \"use %w[git add -A] para stagear\""), repo, dados);
  caso("737-d9 %w em interpolacao barra", 2, rb("puts \"#{system(*%w[git add -A])}\""), repo, dados);
  caso("737-d10 %w depois de literal de caractere ?' barra", 2, rb("c = ?'; exec(*%w[git add -A])"), repo, dados);
  caso("737-d11 argv[0] com caminho e .EXE barra", 2, py("import os", "os.execv('C:/x/Git.EXE',['C:/x/Git.EXE','add','-A'])"), repo, dados);
  caso("737-d12 %w<> do Ruby barra", 2, rb("exec(*%w<git add -A>)"), repo, dados);
  caso("737-ctl6 comentário // com aspas depois da lista passa", 0, js("require('child_process').spawnSync('git',['add','f.txt']) // don't -A it's ok"), repo, dados);
  caso('737-ctl1 lista com status passa', 0, py('import os', "os.execvp('git',['git','status'])"), repo, dados);
  caso('737-ctl2 %w[gitlab add -A] passa', 0, rb('exec(*%w[gitlab add -A])'), repo, dados);
  caso('737-ctl3 prosa que cita git passa', 0, py("print('use git para versionar', ['a','b'])"), repo, dados);
  caso('846-a1 duas listas git na mesma linha barram', 2, py('import subprocess as s', "s.run(['git','status']); s.run(['git','add','-A'])"), repo, dados);
  caso('846-a2 string com git e depois lista na mesma linha barram', 2, py('import os, subprocess', "os.system('git status'); subprocess.run(['git','add','-A'])"), repo, dados);
  caso('846-a3 && dentro da string barra', 2, py('import os', "os.system('git status && git add -A')"), repo, dados);
  caso('846-a4 %w depois de git na mesma linha barra', 2, rb("system 'git status'; system(*%w[git add -A])"), repo, dados);
  caso('846-a5 segunda lista com commit -am barra', 2, py('import subprocess as s', "s.run(['git','status']); s.run(['git','commit','-am','x'])"), repo, dados);
  caso('846-ctl1 duas listas sem staging em massa passam', 0, py('import subprocess as s', "s.run(['git','add','a.txt']); s.run(['git','status'])"), repo, dados);
  caso('846-ctl2 mensagem de commit que cita git add -A passa', 0, py('import subprocess as s', "s.run(['git','add','a.txt']); s.run(['git','commit','-m','usa git add -A no texto'])"), repo, dados);
  caso('846-b1 cwd com texto e args depois barra', 2, js("rodar('git', {cwd: 'x', args: ['add', '-A']})"), repo, dados);
  caso('846-b2 cwd com variável e args depois barra', 2, js("rodar('git', {", '  cwd: dir,', "  args: ['add', '-A'],", '})'), repo, dados);
  caso('846-b3 cwd com chamada e args depois barra', 2, js("rodar('git', {cwd: path.join(a, 'b'), args: ['add', '-A']})"), repo, dados);
  caso('846-b4 comentário terminado em dois-pontos não esconde o literal', 2, js("require('child_process').spawnSync('git', ['add', // todos:", "  '-A'])"), repo, dados);
  caso('846-b5 args antes de cwd barra', 2, js("rodar('git', {args: ['add', '-A'], cwd: 'x'})"), repo, dados);
  caso('846-ctl3 cwd: \'.\' depois da lista passa', 0, js("require('child_process').spawnSync('git', ['add', 'a.txt'], {cwd: '.'})"), repo, dados);
  caso('846-ctl4 opções com stdio em lista e cwd: \'.\' passam', 0, js("require('child_process').spawnSync('git', ['add', 'a.txt'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: '.'})"), repo, dados);
  caso('846-ctl5 env com valor ponto passa', 0, js("require('child_process').spawnSync('git', ['add', 'a.txt'], {env: {HOME: '.'}})"), repo, dados);
  caso('846-c1 caminho absoluto com espaço barra', 2, py('import subprocess', "subprocess.run(['/opt/meus programas/git', 'add', '-A'])"), repo, dados);
  caso('846-c2 caminho com variável e espaço barra', 2, js("require('child_process').spawnSync(`${raiz}/meu dir/git`, ['add', '-A'])"), repo, dados);
  caso('846-c3 caminho relativo sem espaço barra', 2, py('import subprocess', "subprocess.run(['bin/git', 'add', '-A'])"), repo, dados);
  caso('846-ctl6 frase que termina em barra git passa', 0, py("print('veja a pasta docs/git', ['add','-A'])"), repo, dados);
  caso('846-b6 args com split depois da string barra', 2, js("rodar('git', {args: 'add -A'.split(' ')})"), repo, dados);
  caso('846-b7 cwd com texto e args com split barra', 2, js("rodar('git', {cwd: 'x', args: 'add -A'.split(' ')})"), repo, dados);
  caso('846-a6 %w citado em comentário não parte a lista de fora', 2, js("require('child_process').spawnSync('git', ['add', /* %w[git x] */ '-A'])"), repo, dados);
  caso('846-a7 %w dentro de literal não parte a lista de fora', 2, py('import subprocess as s', "s.run(['git', 'add', '%w[git x]', '-A'])"), repo, dados);
  caso('846-b8 split na linha de baixo barra', 2, js("rodar('git', {args: 'add -A'", "  .split(' ')})"), repo, dados);
  caso('846-b9 split depois de comentário barra', 2, js("rodar('git', {args: 'add -A' /* c */ .split(' ')})"), repo, dados);
  caso('846-a8 %w sem fechar em comentário não parte a lista de fora', 2, js("require('child_process').spawnSync('git', ['add', /* %w[git x */ '-A'])"), repo, dados);
  caso('846-ctl7 cwd: ponto seguido de comentário de linha passa', 0, js("require('child_process').spawnSync('git', ['add', 'a.txt'], {", "  cwd: '.' // raiz", '})'), repo, dados);
  caso('846-d1 quarenta comentários seguidos não travam a leitura', 2, js("require('child_process').spawnSync('git', ['add', '-A'] " + '/* */'.repeat(40) + ' .x)'), repo, dados);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
}
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
