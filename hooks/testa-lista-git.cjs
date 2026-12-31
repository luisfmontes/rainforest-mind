#!/usr/bin/env node
'use strict';
// Bateria curta da leitura de git em lista (#801, #846): script de outra linguagem
// que chama `git add -A` por lista, lido pelo gate-staging-total num repo com arquivo sujo. A bateria
// longa do gate (testa-gate-staging-total.sh) espelha estes casos, menos os 846-d*, de custo;
// esta existe para a mutacao rodar em segundos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { mascararCorposDeHeredoc } = require('./lib/heredoc.cjs');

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
  const r = spawnSync(process.execPath, [GATE], { input: payload, cwd: repo, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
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
  caso('846-ctl8 mensagem de commit entre aspas dentro da string passa', 0, py('import os', 'os.system("git commit -m \'veja git add -A\'")'), repo, dados);
  caso('846-ctl9 mensagem com aspa escapada passa', 0, js('require(\'child_process\').execSync("git commit -m \\"veja git add -A\\"")'), repo, dados);
  caso('846-ctl10 mensagem de commit em string multilinha passa', 0, py('import os', 'os.system("""', "git commit -m 'veja git add -A'", '""")'), repo, dados);
  caso('846-a9 comando depois da mensagem entre aspas barra', 2, py('import os', 'os.system("git commit -m \'x\' && git add -A")'), repo, dados);
  caso('846-a10 comando depois da mensagem em string multilinha barra', 2, py('import os', 'os.system("""', "git commit -m 'x' && git add -A", '""")'), repo, dados);
  caso('846-a11 segunda string com git add -A na mesma linha barra', 2, py('import os', "os.system('git status'); os.system('git add -A')"), repo, dados);
  caso('846-a12 template multilinha e segunda chamada na mesma linha barram', 2, js('x(`', 'git status`); b(`git add -A`)'), repo, dados);
  caso('846-ctl11 lista de outra opção depois do git passa', 0, js("require('child_process').spawnSync('git', ['add', 'a.txt'], {timeout: 5000, ignore: ['.']})"), repo, dados);
  caso('846-b10 args com texto inteiro barra', 2, js("rodar('git', {args: 'add -A'})"), repo, dados);
  caso('846-b11 argv com texto inteiro depois de cwd barra', 2, js("rodar('git', {cwd: 'x', argv: 'add -A'})"), repo, dados);
  caso('846-b12 lista de listas barra no segundo comando', 2, py("for c in [['git','status'],['git','add','-A']]: roda(c)"), repo, dados);
  caso('846-b13 dois objetos com cmd git barram no segundo', 2, js("rodar([{cmd: 'git', args: ['status']}, {cmd: 'git', args: ['add', '-A']}])"), repo, dados);
  caso('846-ctl12 lista de listas sem staging em massa passa', 0, py("for c in [['git','add','a.txt'],['git','status']]: roda(c)"), repo, dados);
  caso('846-a13 template multilinha com espaço antes da crase barra', 2, js('x(`', 'git status `); b(`git add -A`)'), repo, dados);
  caso('846-a14 aspa sem par dentro da string não esconde a chamada seguinte', 2, py('import os', 'os.system(\'git log --grep=" x\'); os.system("git add -A")'), repo, dados);
  caso('846-b14 pasta de nome git na mesma lista barra', 2, py('import subprocess', "subprocess.run(['git','add','git','-A'])"), repo, dados);
  caso('846-b15 mensagem de commit igual a git barra o -a seguinte', 2, py('import subprocess', "subprocess.run(['git','commit','-m','git','-a'])"), repo, dados);
  caso('846-b16 lista de tuplas barra no segundo comando', 2, py("for c in [('git','status'),('git','add','-A')]: roda(c)"), repo, dados);
  caso('846-b17 outra chave com split barra', 2, js("rodar('git', {cmd: 'add -A'.split(' ')})"), repo, dados);
  caso('846-ctl13 mensagem com apóstrofo em lista passa', 0, js("require('child_process').spawnSync('git', ['commit', '-m', \"don't use git add -A\"])"), repo, dados);
  caso('846-ctl14 mensagem com aspa e separador em lista passa', 0, py("import subprocess", "subprocess.run([\"git\",\"commit\",\"-m\",\"veja 'git add -A'; use -a\"])"), repo, dados);
  caso('846-ctl15 mensagem em f-string passa', 0, py("import subprocess", "subprocess.run(['git','commit','-m', f'trava {x}: git add -A'])"), repo, dados);
  caso('846-b18 -a depois de mensagem com apóstrofo barra', 2, js("require('child_process').spawnSync('git', ['commit', '-m', \"don't\", '-a'])"), repo, dados);
  caso('846-b19 argumento com prefixo de string barra', 2, py("import subprocess", "subprocess.run(['git', f'add', '-A'])"), repo, dados);
  caso('846-a15 duas interpolações no mesmo template barram', 2, js("x = `${execSync('git add a.txt')} ${execSync('git add .')}`;"), repo, dados);
  caso('846-a16 crase solta em comentário não esconde a segunda chamada', 2, js("// o ` abre", "execSync('git add a.txt'); execSync('git add .');", "// e o ` fecha"), repo, dados);
  caso('846-ctl16 mensagem com apóstrofo colada na opção passa', 0, py("import subprocess", "subprocess.run(['git','commit', \"--message=don't use git add -A\"])"), repo, dados);
  caso('846-a17 git entre aspas dentro de um texto não esconde a chamada seguinte', 2, py("import os", "print(\"usando 'git'\"); os.system('git add -A'); print(\"ok\")"), repo, dados);
  caso('846-b20 comando com aspa em outra opção barra', 2, py("import subprocess", "subprocess.run(['git','rebase','--exec', \"git commit -am 'x'\"])"), repo, dados);
  caso('846-ctl17 mensagem de commit em heredoc de shell passa', 0, ["bash <<EOF", "git commit -m \"nunca use git add -A\"", "EOF"], repo, dados);
  caso('846-ctl18 script de shell com mensagem que cita git add -A passa', 0, ["cat > t.sh <<'EOF'", "git add a.txt", "git commit -m 'cita git add -A'", "EOF", "bash t.sh"], repo, dados);
  caso('846-ctl19 mensagem com dois git e ponto e vírgula passa', 0, py("import os", "os.system(\"git commit -m 'veja git status; git add -A'\")"), repo, dados);
  caso('846-ctl20 mensagem que começa por ponto e vírgula passa', 0, py("import os", "os.system(\"git commit -m '; nunca git add -A'\")"), repo, dados);
  caso('846-ctl21 mensagem com apóstrofo colada no -m passa', 0, py("import subprocess", "subprocess.run(['git','commit', \"-mdon't use git add -A\"])"), repo, dados);
  caso('846-ctl22 mensagem que começa por dois traços passa', 0, py("import subprocess", "subprocess.run(['git','commit','-m', \"-- don't: git add -A\"])"), repo, dados);
  caso('846-b21 -a depois de mensagem colada no -m barra', 2, py("import subprocess", "subprocess.run(['git','commit', \"-mdon't\", '-a'])"), repo, dados);
  caso('846-a18 quebra escapada depois de caminho entre aspas barra', 2, py("import os", "os.system(\"git add 'a.txt'\\n git add -A\")"), repo, dados);
  caso('846-a19 apóstrofo em comentário não esconde a segunda chamada', 2, js("/* don't */ sh(\"git add a.txt\" + x); sh(\"git add -A\") /* won't */"), repo, dados);
  caso('846-a20 crase solta e soma não escondem a segunda chamada', 2, js("// o ` abre", "execSync('git add a.txt' + x); execSync('git add .');", "// e o ` fecha"), repo, dados);
  caso('846-a21 código dentro de string não esconde a segunda chamada', 2, py("exec(\"sh('git add a.txt' + x); sh('git add -A')\")"), repo, dados);
  caso('846-a22 duas interpolações com git status na primeira barram', 2, js("const r = `${sh('git status' + x)} ${sh('git add -A')}`;"), repo, dados);
  caso('846-a23 código dentro de string com git status na primeira barra', 2, py("exec(\"sh('git status' + x); sh('git add -A')\")"), repo, dados);
  caso('846-b22 -am colado em mensagem com apóstrofo barra', 2, py("import subprocess", "subprocess.run(['git','commit', \"-amdon't\"])"), repo, dados);
  caso('846-ctl23 -m colado na aspa em heredoc de shell passa', 0, ["bash <<'EOF'", "git commit -m\"nunca use git add -A\"", "EOF"], repo, dados);
  caso('846-ctl24 mensagem que começa por -am passa', 0, py("import subprocess", "subprocess.run(['git','commit','-m', \"-am don't\"])"), repo, dados);
  caso('846-a24 interpolação com git status e espaço na primeira barra', 2, js("const r = `${sh('git status ' + x)} ${sh('git add -A')}`;"), repo, dados);
  caso('846-a25 código dentro de string com --grep= concatenado barra', 2, py("exec(\"sh('git log --grep=' + x); sh('git add -A')\")"), repo, dados);
  caso('846-a26 interpolação com cd antes do git status na primeira barra', 2, js("const r = `${sh('cd a && git status')} ${sh('git add -A')}`;"), repo, dados);
  caso('846-ctl25 mensagem com aspa simples dentro de aspa tripla passa', 0, py("import os", "os.system(\"\"\"git commit -m \"veja git add -A\" \"\"\")"), repo, dados);
  caso('846-ctl26 mensagem com aspa escapada em heredoc de shell passa', 0, ["bash <<'EOF'", 'git commit -m "o \\"modo\\" nao usa git add -A"', 'EOF'], repo, dados);
  caso('846-ctl27 mensagem com apóstrofo emendado por barra passa', 0, ["bash <<'EOF'", "git commit -m 'don'\\''t use git add -A'", 'EOF'], repo, dados);
  caso('846-ctl28 mensagem com apóstrofo emendado por aspas passa', 0, ["bash <<'EOF'", "git commit -m 'don'\"'\"'t use git add -A'", 'EOF'], repo, dados);
  caso('846-ctl29 apóstrofo emendado com barra dobrada numa string passa', 0, js("execSync(\"git commit -m 'don'\\\\''t use git add -A'\")"), repo, dados);
  caso("846-ctl30 mensagem em $'...' passa", 0, ["bash <<'EOF'", "git commit -m $'nunca git add -A'", 'EOF'], repo, dados);
  caso('846-ctl31 texto colado no -S passa', 0, ["bash <<'EOF'", "git log -S'git add -A' --oneline", 'EOF'], repo, dados);
  caso('846-ctl32 texto depois de dois-pontos no --pretty passa', 0, ["bash <<'EOF'", "git log --pretty=format:'%h git add -A'", 'EOF'], repo, dados);
  caso('846-ctl33 mensagem com aspa escapada dentro da string passa', 0, js("execSync('git commit -m \"o \\\"x\\\" nao usa git add -A\"')"), repo, dados);
  caso('846-ctl34 mensagem com aspa escapada e texto depois do -A passa', 0, js('require(\'child_process\').execSync("git commit -m \\"nao use o git add -A nunca\\" a.txt")'), repo, dados);
  caso('846-a27 comando depois da mensagem emendada barra', 2, ["bash <<'EOF'", "git commit -m 'don'\\''t' -m 'x'; git add -A", 'EOF'], repo, dados);
  caso('846-a28 barra dobrada antes da aspa não esconde o comando seguinte', 2, js("x('git log --grep=\"\\\\\"\"; git add -A; echo \"x\"')"), repo, dados);
  caso('846-b23 comentários de bloco e de linha entre os literais barram', 2, js("require('child_process').spawnSync('git', /* [a] */ ['add', // x", "  /* b */ '-A'])"), repo, dados);
  caso('846-a29 interpolação do Ruby antes do -A barra', 2, rb('system("git add #{path} -A")'), repo, dados);
  caso('846-a30 interpolação do Ruby entre crases barra', 2, rb('`git add #{f} -A`'), repo, dados);
  caso('846-a31 bloco com git entre chaves dentro da string barra', 2, py('import os', 'os.system(\'pwsh -c if (1) {git status} else {git add -A}\')'), repo, dados);
  caso('846-a32 mensagem com git depois de separador e shell=True barra', 2, py('import subprocess', 'subprocess.run([\'git\',\'commit\',\'-m\',\'x; git add -A\'], shell=True)'), repo, dados);
  caso('846-a33 && como argumento da lista com shell: true barra', 2, js('require(\'child_process\').spawnSync(\'git\', [\'status\', \'&&\', \'git\', \'add\', \'-A\'], {shell: true})'), repo, dados);
  caso('846-b24 interpolação na mensagem em lista não esconde o -a', 2, rb('system(\'git\', \'commit\', \'-m\', "release #{version}", \'-a\')'), repo, dados);
  caso('846-b25 separador na mensagem em lista não esconde o -a', 2, py('import subprocess', 'subprocess.run([\'git\',\'commit\',\'-m\',\'notas (v2); fim\',\'-a\'])'), repo, dados);
  caso('846-b26 interpolação em argumento da lista antes do -A barra', 2, rb('system(\'git\', \'add\', "#{dir}", \'-A\')'), repo, dados);
  caso('846-ctl35 apóstrofo emendado por aspas escapadas numa string passa', 0, py('import os', 'os.system("git commit -m \'don\'\\"\'\\"\'t git add -A\'")'), repo, dados);
  caso('846-a34 -C com interpolação que não resolve não esconde o comando seguinte', 2, py('import os', 'for d in r:', '    os.system(f"git -C {d} add -A")', 'os.system("git add -A")'), repo, dados);
  caso('846-a35 interpolação colada no -A barra', 2, py('import os', 'os.system(f"git add -A{x}")'), repo, dados);
  caso('846-a36 -C que não resolve não esconde o comando da linha seguinte', 2, py('import os', 'os.system("git -C nao_existe add -A")', 'os.system("git add -A")'), repo, dados);
  caso('846-a37 -C que não resolve não esconde o comando seguinte no shell', 2, ['git -C nao_existe add -A; git add -A'], repo, dados);
  caso('846-a38 GIT maiúsculo na mensagem com shell=True barra', 2, py('import subprocess', 'subprocess.run([\'git\',\'commit\',\'-m\',\'x && GIT add -A\'], shell=True)'), repo, dados);
  caso('846-a39 doze -C que não resolvem não escondem o git add -A da sessão', 2, ['git -C nao1 add -A; git -C nao2 add -A; git -C nao3 add -A; git -C nao4 add -A; git -C nao5 add -A; git -C nao6 add -A; git -C nao7 add -A; git -C nao8 add -A; git -C nao9 add -A; git -C nao10 add -A; git -C nao11 add -A; git -C nao12 add -A; git add -A'], repo, dados);
  caso('846-b27 interpolação colada no -A em lista barra', 2, py('import subprocess', 'subprocess.run([\'git\',\'add\',\'-A{}\'.format(x)])'), repo, dados);
  caso('846-b28 chave colada no -A em script de Lua barra', 2, ['lua - <<\'LUA\'', 'os.execute("git add -A{}")', 'LUA'], repo, dados);
  caso('846-b29 parêntese no nome do arquivo não esconde o -A', 2, py('import subprocess', 'subprocess.run([\'git\',\'add\',\'a(1).txt\',\'-A\'])'), repo, dados);
  caso('846-ctl36 caminho relativo com interpolação em lista passa', 0, py('import subprocess', 'subprocess.run([\'git\',\'add\',f\'./{d}\'])'), repo, dados);
  caso('846-ctl37 -C com interpolação que não resolve sozinho passa', 0, py('import os', 'os.system(f"git -C {d} add -A")'), repo, dados);
  caso('846-ctl38 caminho que começa por interpolação passa', 0, py('import os', 'os.system(f"git add {d}/a.txt")'), repo, dados);
  caso('846-ctl39 mensagem em f-string que cita git add -A passa', 0, py('import subprocess', 'subprocess.run([\'git\',\'commit\',\'-m\',f\'x {a}; git add -A\'])'), repo, dados);
  // Worktree isolado: o segmento seguinte de diretorio incerto (grupo, variavel) nao volta para o da sessao.
  const wt = path.join(tmp, 'wt').split(path.sep).join('/'), novo = path.join(tmp, 'novo').split(path.sep).join('/');
  const principal = repo.split(path.sep).join('/');
  git(repo, 'worktree', 'add', '-q', '-b', 'trabalho', wt);
  caso('846-ctl40 grupo depois do add em worktree isolado passa', 0, [`cd ${wt} && git add -A && (git commit -am x || true)`], repo, dados);
  caso('846-ctl41 worktree isolado em variável passa', 0, [`W=${wt}; git -C "$W" add -A; cd "$W"; git commit -am x`], repo, dados);
  caso('846-ctl42 worktree criado no próprio comando passa', 0, [`git worktree add ${novo} && git -C ${novo} add -A && (cd ${novo} && git commit -am x)`], repo, dados);
  caso('846-a40 voltar do worktree isolado para o principal barra', 2, [`cd ${wt} && git add -A && cd ${principal} && git add -A`], repo, dados);
  caso('846-a41 -C em worktree isolado não esconde o add no principal', 2, [`git -C ${wt} add -A; git add -A`], repo, dados);
  fs.mkdirSync(path.join(repo, 'sub'), { recursive: true });
  caso('846-ctl44 -C relativo depois do add em worktree isolado passa', 0, [`cd ${wt} && git add -A && git -C . commit -am x`], repo, dados);
  caso('846-ctl45 -C relativo em script depois do cd para o worktree passa', 0, [`cd ${wt} && python - <<'PY'`, 'import subprocess', "subprocess.run(['git','add','-A'])", "subprocess.run(['git','-C','.','commit','-am','x'])", 'PY'], repo, dados);
  caso('846-a42 -C relativo do principal depois do worktree isolado barra', 2, [`git -C ${wt} add -A; git -C sub add -A`], repo, dados);
  caso('846-a43 -C do principal em grupo depois do worktree isolado barra', 2, [`cd ${wt} && git add -A; (git -C ${principal} add -A)`], repo, dados);
  caso("860-ctl1 -C relativo depois do cd para o worktree passa", 0, [`cd ${wt} && git -C . add -A`], repo, dados);
  caso("860-ctl2 -C absoluto e outro relativo no worktree passa", 0, [`cd ${principal} && git -C ${wt} -C . add -A`], repo, dados);
  caso("860-ctl3 -C relativo em bash -c no worktree passa", 0, [`cd ${wt} && bash -c "git -C . add -A"`], repo, dados);
  caso("860-a1 -C .. da subpasta do principal barra", 2, [`cd sub && git -C .. add -A`], repo, dados);
  caso("860-a2 -C seguidos partem um do outro depois do worktree", 2, [`git -C ${wt} add -A; git -C ${principal} -C . add -A`], repo, dados);
  caso("860-a3 cd para o worktree e -C seguidos para o principal barra", 2, [`cd ${wt} && git -C ${principal} -C . add -A`], repo, dados);
  caso("860-a4 cd para o principal dentro de bash -c barra", 2, [`cd ${wt} && bash -c "cd ${principal} && git -C . add -A"`], repo, dados);
  caso("860-a5 cd para o principal dentro de bash -c, sem -C, barra", 2, [`cd ${wt} && bash -c "cd ${principal} && git add -A"`], repo, dados);
  caso("860-a14 segundo git de bash -c roda no principal e barra", 2, [`bash -c "cd ${wt} && git -C . add -A; cd ${principal}; git add -A"`], repo, dados);
  caso("860-a15 segundo git de bash -c, com a sessão no worktree, barra", 2, [`cd ${wt} && bash -c "git add -A; cd ${principal}; git add -A"`], repo, dados);
  caso("860-ctl4 dois git de bash -c no worktree passam", 0, [`bash -c "cd ${wt} && git -C . add -A; git -C . commit -am x"`], repo, dados);
  caso("860-a6 -C com variável não deixa incerto o comando seguinte", 2, [`git -C "$X" add -A; git add -A`], repo, dados);
  caso("860-a7 cd para pasta que não existe e -C relativo barra", 2, [`cd /nao/existe; git -C . add -A`], repo, dados);
  caso("860-a8 -C seguidos que voltam ao principal barra", 2, [`git -C sub -C .. add -A`], repo, dados);
  caso("860-a9 -C vazio é o próprio principal", 2, [`git -C "" add -A`], repo, dados);
  caso("860-a10 commit -C reusa a mensagem, não é pasta", 2, [`git commit -C HEAD -a`], repo, dados);
  caso("860-a11 -C dentro da mensagem não é pasta", 2, [`git commit -am "x -C ${wt} y"`], repo, dados);
  if (process.platform === 'win32') caso("860-a12 -C em /c/ do Git Bash barra", 2, [`git -C ${principal.replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase())} add -A`], repo, dados);
  caso("860-a13 bash -c com aspa escapada em script barra", 2, py('import os', 'os.system("bash -c \\"git add -A\\"")'), repo, dados);
  caso("860-b1 --work-tree e --git-dir do principal, com a sessão no worktree, barram", 2, [`cd ${wt} && git --git-dir=${principal}/.git --work-tree=${principal} add -A`], repo, dados);
  caso("860-b2 --work-tree do principal separado por espaço barra", 2, [`cd ${wt} && git --work-tree ${principal} add -A`], repo, dados);
  caso("860-b3 --work-tree do principal dentro de bash -c barra", 2, [`cd ${wt} && bash -c "git --git-dir=${principal}/.git --work-tree=${principal} add -A"`], repo, dados);
  caso("860-b4 -C com variável seguido de -C relativo barra", 2, [`X=${principal}; git -C "$X" -C . add -A`], repo, dados);
  caso("860-b10 cd para o worktree e -C com variável seguido de -C relativo barra", 2, [`X=${principal}; cd ${wt} && git -C "$X" -C . add -A`], repo, dados);
  caso("860-b11 git do principal num segundo bash -c, depois de dez alvos no primeiro, barra", 2, [`bash -c "${Array.from({ length: 10 }, (_, i) => `git -C /n${i} add -A`).join("; ")}"; bash -c "git -C ${principal} add -A"`], wt, dados);
  const pastas = Array.from({ length: 12 }, (_, i) => { const d = path.join(tmp, "p" + i); fs.mkdirSync(d); return d.split(path.sep).join("/"); });
  caso("860-b12 git do principal depois de doze bash -c com cd barra", 2, [pastas.map((d) => `bash -c "cd ${d} && git add -A"`).join("; ") + `; git -C ${principal} add -A`], wt, dados);
  caso("860-b13 git do principal depois de doze --work-tree barra", 2, [pastas.map((d) => `git --work-tree=${d} add -A`).join("; ") + `; git -C ${principal} add -A`], wt, dados);
  caso("860-b14 cd para o principal num bash -c, depois de doze git em outro, barra", 2, [`bash -c "${Array.from({ length: 12 }, (_, i) => `git -C /n${i} add -A`).join("; ")}"; bash -c "cd ${principal} && git add -A"`], wt, dados);
  caso("860-b15 --work-tree do principal depois de doze git num bash -c barra", 2, [`bash -c "${Array.from({ length: 12 }, (_, i) => `git -C /n${i} add -A`).join("; ")}"; git --work-tree=${principal} add -A`], wt, dados);
  caso("860-b16 cd para o principal num bash -c, depois de doze cd noutro, barra", 2, [`bash -c "git add -A; ${pastas.map((d) => `cd ${d} && git add -A`).join("; ")}"; bash -c "cd ${principal} && git add -A"`], wt, dados);
  caso("860-b17 segundo git de um bash -c no principal, depois de doze --work-tree, barra", 2, [pastas.map((d) => `git --work-tree=${d} add -A`).join("; ") + `; bash -c "git add -A; cd ${principal} && git add -A"`], wt, dados);
  caso("860-ctl8 doze pastas fora de repo e git no worktree passa", 0, [pastas.map((d) => `git -C ${d} add -A`).join("; ") + `; git -C ${wt} add -A`], wt, dados);
  if (process.platform === "win32") for (const fim of [".", " ", "..."]) caso(`860-b18 -C do principal com "${fim}" no fim do nome barra`, 2, [`git -C "${principal}${fim}" add -A`], wt, dados);
  if (process.platform === "win32") {
    caso("860-b19 -C do principal com ::$INDEX_ALLOCATION barra", 2, [`git -C '${principal}::$INDEX_ALLOCATION' add -A`], wt, dados);
    caso("860-b20 -C do principal depois de doze pastas inexistentes com ponto no fim barra", 2, [Array.from({ length: 12 }, (_, i) => `git -C C:/n${i}. add -A`).join("; ") + `; git -C ${principal} add -A`], wt, dados);
  }
  const comCifrao = path.join(principal, "p$x").split(path.sep).join("/");
  fs.mkdirSync(comCifrao);
  caso("860-b21 -C entre aspas simples em pasta com cifrão no nome barra", 2, [`git -C '${comCifrao}' add -A`], wt, dados);
  const wtDentro = path.join(principal, ".claude", "worktrees", "dentro").split(path.sep).join("/");
  git(repo, "worktree", "add", "-q", "--detach", wtDentro);
  for (const [n, volta] of [["b22", ".."], ["b23", "../"], ["b24", "./.."]]) {
    caso(`860-${n} -C com variável e depois -C ${volta} num worktree dentro do principal barra`, 2, [`X=${principal}/sub; git -C "$X" -C ${volta} add -A`], wtDentro, dados);
  }
  caso("860-ctl9 -C com variável e .. que fica no próprio worktree passa", 0, [`D=a; git -C "$D/.." add -A`], wtDentro, dados);
  caso("860-ctl10 -C com variável e .. num worktree de fora passa", 0, [`D=a/b; git -C "$D/../.." add -A`], wt, dados);
  caso("860-b25 -C em pasta com cifrão no nome e .. no fim barra", 2, [`git -C '${comCifrao}/..' add -A`], wt, dados);
  caso("860-b26 -C com .. antes da pasta com cifrão no nome barra", 2, [`git -C '${principal}/sub/../p$x' add -A`], wt, dados);
  caso("860-b27 -C relativo em pasta com cifrão no nome e .. barra", 2, [`git -C 'p$x' -C .. add -A`], repo, dados);
  caso("860-b28 -C com variável e .. no mesmo argumento, do principal, barra", 2, [`X=${principal}/sub; git -C "$X/.." add -A`], repo, dados);
  caso("860-b29 cd para o principal e -C em pasta com cifrão e .. barra", 2, [`cd ${principal} && git -C 'p$x/..' add -A`], repo, dados);
  git(repo, "worktree", "remove", "--force", wtDentro);
  fs.rmdirSync(comCifrao);
  caso("860-b5 eval depois de -C relativo e cd para o principal barra", 2, [`cd ${wt} && git -C . status && cd ${principal} && eval "$X"`], repo, dados);
  caso("860-b8 source dentro de bash -c depois do cd para o principal barra", 2, [`cd ${wt} && bash -c "cd ${principal} && source ./x.sh"`], repo, dados);
  caso("860-b9 source depois de -C relativo e de cd dentro de bash -c barra", 2, [`cd ${wt} && git -C . status && bash -c "cd ${principal} && source ./x.sh"`], repo, dados);
  caso("860-ctl7 source dentro de bash -c no worktree passa", 0, [`cd ${principal} && git -C ${wt} status && cd ${wt} && bash -c "source ./x.sh"`], repo, dados);
  caso("860-b6 dez git dentro de bash -c não escondem o do principal", 2, [`bash -c "${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `git -C /n${n} add -A`).join("; ")}"; git -C ${principal} add -A`], wt, dados);
  caso("860-b7 cd para um arquivo e -C relativo barra", 2, [`cd ${wt}/.git; git -C . add -A`], repo, dados);
  caso("860-ctl5 --work-tree do próprio worktree passa", 0, [`cd ${wt} && git --work-tree=${wt} add -A`], repo, dados);
  caso("860-ctl6 eval depois de -C relativo no worktree passa", 0, [`cd ${wt} && git -C . status && eval "$X"`], repo, dados);
  // #892: o `cwd` literal do script só vale numa chamada só, sem mais nada no corpo.
  const CP = "require('child_process')";
  const no = (antes, ...corpo) => [`${antes}node - <<'JS'`, ...corpo, "JS"];
  const addWt = `git -C ${wt} add -A && `;
  caso("892-ctl1 execSync com cwd literal no worktree passa", 0, no(addWt, `${CP}.execSync('git commit -am x', {cwd: '${wt}'})`), repo, dados);
  caso("892-ctl2 execSync importado, dentro de console.log, passa", 0, no(addWt, `const { execSync } = ${CP};`, `console.log(execSync('git add -A', { cwd: "${wt}" }).toString());`), repo, dados);
  caso("892-ctl3 spawnSync com vetor e cwd no worktree passa", 0, no("", `const cp = require("node:child_process");`, `cp.spawnSync('git', ['add', '-A'], { cwd: '${wt}', stdio: 'inherit' });`), repo, dados);
  caso("892-ctl4 execFileSync com vetor e cwd no worktree passa", 0, no(addWt, `${CP}.execFileSync('git', ['commit', '-am', 'um texto'], { encoding: 'utf8', cwd: '${wt}' })`), repo, dados);
  for (const [n, nome, ...corpo] of [
    ["a1", "cwd do principal", `${CP}.execSync('git commit -am x', {cwd: '${principal}'})`],
    ["a2", "cwd em variável", `const d = '${wt}';`, `${CP}.execSync('git commit -am x', {cwd: d})`],
    ["a3", "sem cwd", `${CP}.execSync('git commit -am x')`],
    ["a4", "dois git no corpo", `const cp = ${CP};`, `cp.execSync('git add -A', {cwd: '${wt}'});`, "cp.execSync('git commit -am x')"],
    ["a5", "cwd só no comentário", `${CP}.execSync('git add -A') // {cwd: '${wt}'}`],
    ["a6", "cwd em template", `const d = '${wt}';`, `${CP}.execSync('git add -A', {cwd: \`\${d}\`})`],
    ["a7", "cwd concatenado", `${CP}.execSync('git add -A', {cwd: '${wt}' + '/../repo'})`],
    ["a8", "cwd repetido", `${CP}.execSync('git add -A', {cwd: '${wt}', cwd: '${principal}'})`],
    ["a9", "cwd fora da chamada", `const o = {cwd: '${wt}'};`, `${CP}.execSync('git add -A')`],
    ["a10", "process.chdir", `process.chdir('${principal}');`, `${CP}.execSync('git add -A', {cwd: '.'})`],
    ["a11", "bash -c com cd no texto", `${CP}.execSync('bash -c "cd ${principal} && git add -A"', {cwd: '${wt}'})`],
    ["a12", "-C do principal no texto", `${CP}.execSync('git -C ${principal} add -A', {cwd: '${wt}'})`],
    ["a13", "--git-dir do principal no texto", `${CP}.execSync('git --git-dir=${principal}/.git --work-tree=${principal} add -A', {cwd: '${wt}'})`],
    ["a14", "env na chamada", `${CP}.execSync('git add -A', {cwd: '${wt}', env: {GIT_DIR: '${principal}/.git'}})`],
    ["a15", "função que descarta o cwd", `const cp = ${CP};`, "const execSync = (c, o) => cp.execSync(c);", `execSync('git add -A', {cwd: '${wt}'})`],
    ["a16", "cwd numa pasta que não existe", `${CP}.execSync('git add -A', {cwd: '${wt}/nao'})`],
    ["a17", "cwd que volta ao principal", `${CP}.execSync('git add -A', {cwd: '${wt}/../repo'})`],
    ["a18", "-C no vetor", `${CP}.spawnSync('git', ['-C', '${principal}', 'add', '-A'], {cwd: '${wt}'})`],
    ["a19", "shell na chamada", `${CP}.spawnSync('git', ['add', '-A'], {cwd: '${wt}', shell: true})`],
  ]) caso(`892-${n} ${nome} barra`, 2, no(addWt, ...corpo), repo, dados);
  const comCwd = `${CP}.execSync('git add -A', {cwd: '${wt}'})`;
  caso("892-a20 GIT_DIR antes do node barra", 2, no(`GIT_DIR=${principal}/.git `, comCwd), repo, dados);
  caso("892-a21 export GIT_DIR antes do node barra", 2, no(`export GIT_DIR=${principal}/.git; `, comCwd), repo, dados);
  caso("892-a22 heredoc sem aspas no delimitador barra", 2, ["node - <<JS", comCwd, "JS"], repo, dados);
  caso("892-a23 git do principal depois do script barra", 2, [...no("", comCwd), "git add -A"], repo, dados);
  caso("892-a24 git do principal na linha do heredoc barra", 2, ["node - <<'JS' && git add -A", comCwd, "JS"], repo, dados);
  caso("892-ctl5 saída do script para o tail passa", 0, ["node - <<'JS' 2>&1 | tail -3", comCwd, "JS"], repo, dados);
  caso("892-a25 saída do script gravada e executada depois barra", 2, ["node - <<'JS' | tee t.sh; sh t.sh", comCwd, "JS"], repo, dados);
  caso("892-a26 comando de shell na mensagem do vetor barra", 2, no("", `${CP}.execFileSync('git', ['commit', '-am', 'x; cd /'], {cwd: '${wt}'})`), repo, dados);
  // #887: --git-dir e --work-tree com -C, eval depois do cd, e a pilha do pushd.
  const [gd, tr] = [`--git-dir=${principal}/.git`, `--work-tree=${principal}`];
  for (const [n, sessao] of [["w", wt], ["p", repo]]) {
    caso(`887-a1${n} -C no worktree com --git-dir e --work-tree do principal barra`, 2, [`git -C ${wt} ${gd} ${tr} add -A`], sessao, dados);
    caso(`887-a2${n} as duas opções antes do -C barram`, 2, [`git ${gd} ${tr} -C ${wt} add -A`], sessao, dados);
    caso(`887-a3${n} as duas opções com espaço barram`, 2, [`git -C ${wt} --git-dir ${principal}/.git --work-tree ${principal} add -A`], sessao, dados);
    caso(`887-a4${n} --git-dir do principal sozinho barra`, 2, [`git -C ${wt} ${gd} commit -am x`], sessao, dados);
    caso(`887-a5${n} opções relativas partem do -C e barram`, 2, [`git -C ${wt} --git-dir=../repo/.git --work-tree=../repo add -A`], sessao, dados);
    caso(`887-a6${n} dentro de bash -c barra`, 2, [`bash -c "git -C ${wt} ${gd} ${tr} add -A"`], sessao, dados);
    caso(`887-a7${n} vale o último --git-dir`, 2, [`git -C ${wt} --git-dir=${wt}/.git ${gd} add -A`], sessao, dados);
    caso(`887-b1${n} eval depois do cd para o principal barra`, 2, [`git -C ${wt} status && cd ${principal} && eval "$X"`], sessao, dados);
    caso(`887-b2${n} source depois do cd para o principal barra`, 2, [`git -C ${wt} status; cd ${principal}; source ./x.sh`], sessao, dados);
    caso(`887-b3${n} ponto depois do pushd para o principal barra`, 2, [`git -C ${wt} status && pushd ${principal} && . ./x.sh`], sessao, dados);
    caso(`887-b4${n} source em bash -c depois do cd para o principal barra`, 2, [`git -C ${wt} status && bash -c "cd ${principal} && source ./x.sh"`], sessao, dados);
    caso(`887-c1${n} popd -n fica no worktree do pushd e passa`, 0, [`pushd ${wt}; popd -n; git add -A`], sessao, dados);
    caso(`887-c2${n} popd -n fica no principal do pushd e barra`, 2, [`pushd ${principal}; popd -n; git add -A`], sessao, dados);
    caso(`887-c3${n} popd -n +1 fica no principal e barra`, 2, [`cd ${wt}; pushd ${principal}; popd -n +1; git add -A`], sessao, dados);
    caso(`887-c4${n} popd +1 fica no principal e barra`, 2, [`cd ${wt}; pushd ${principal}; popd +1; git add -A`], sessao, dados);
    caso(`887-c5${n} popd -0 fica no principal e barra`, 2, [`cd ${wt}; pushd ${principal}; popd -0; git add -A`], sessao, dados);
    caso(`887-c6${n} popd vai para a pasta do pushd -n e barra`, 2, [`cd ${wt}; pushd -n ${principal}; popd; git add -A`], sessao, dados);
    caso(`887-c7${n} pushd sozinho volta ao principal e barra`, 2, [`cd ${principal}; pushd ${wt}; pushd; git add -A`], sessao, dados);
  }
  caso("887-ctl1 --git-dir e --work-tree do próprio worktree passam", 0, [`git -C ${wt} --git-dir=${wt}/.git --work-tree=${wt} add -A`], repo, dados);
  caso("887-ctl2 --git-dir da pasta do worktree dentro do .git passa", 0, [`git -C ${wt} --git-dir=${principal}/.git/worktrees/wt add -A`], wt, dados);
  caso("887-ctl3 eval depois de -C no worktree, sem cd, passa", 0, [`git -C ${wt} add f && eval "$X"`], repo, dados);
  caso("887-ctl4 eval depois do cd para o worktree passa", 0, [`git -C ${wt} status && cd ${wt} && eval "$X"`], repo, dados);
  caso("887-ctl5 eval depois de -C no worktree, com a sessão nele, passa", 0, [`git -C ${wt} add f && eval "$X"`], wt, dados);
  caso("887-c8 popd depois de popd -n não tem para onde ir e passa", 0, [`pushd ${wt}; popd -n; popd; git add -A`], repo, dados);
  caso("887-c10 popd -n com a pilha vazia falha, o cd não roda, e barra", 2, [`popd -n && cd ${wt}; git add -A`], repo, dados);
  caso("887-c11 popd com variável antes do popd -n barra", 2, [`pushd ${wt}; popd $N; popd -n; git add -A`], repo, dados);
  caso("887-c12 pushd que não roda antes do popd -n barra", 2, [`false && pushd ${wt}; popd -n; git add -A`], repo, dados);
  caso("887-c9 popd sem -n volta ao principal e barra", 2, [`pushd ${wt}; popd; git add -A`], repo, dados);
  // Depois de `--` o bash nao le opcao: `popd -- -n` tira a pasta do alto e vai para ela.
  for (const [n, linha] of [
    ["c13 popd -- -n sai do worktree", `popd -n; pushd ${wt}; popd -- -n; git add -A`],
    ["c14 popd -- -0 sai do worktree", `popd -n; pushd ${wt}; popd -- -0; git add -A`],
    ["c15 popd -- -n vai para a pasta do pushd -n --", `cd ${wt}; pushd -n -- ${principal}; popd -- -n; git add -A`],
    ["c16 popd -- -n depois do giro da pilha", `pushd -n ${wt}; pushd +1; popd -- -n; git add -A`],
    ["c17 popd -- -n com saida descartada e commit", `popd -n 2>/dev/null; pushd ${wt}; popd -- -n; git commit -am x`],
    ["c18 pushd -- +1 falha e fica no principal", `popd -n; pushd ${wt}; pushd ${principal}; pushd -- +1; git add -A`],
    ["c19 pushd +1 ignora a pasta que vem depois", `popd -n; pushd ${wt}; pushd +1 ${wt}; git add -A`],
    ["c21 pushd com duas pastas falha e nao empilha", `pushd -n ${wt}; pushd -- -- ${wt}; pushd -2 +1; popd -n; git add -A`],
    ["c22 pushd para arquivo falha e nao empilha", `popd -n; pushd ${wt}; pushd ${principal}/f; popd; git add -A`],
    ["c23 pushd com opcao desconhecida falha e nao empilha", `popd -n; pushd ${wt}; pushd -x ${wt}; popd; git add -A`],
    ["c24 pushd com um dos numeros alem do fundo falha", `pushd ${wt}; pushd; pushd -3 -0; popd -n; git add -A`],
  ]) caso(`887-${n} e barra`, 2, [linha], repo, dados);
  caso("887-ctl6 popd -n -- +1 fica no worktree e passa", 0, [`pushd ${wt}; popd -n -- +1; git add -A`], repo, dados);
  caso("887-ctl7 popd -- -n que volta ao worktree passa", 0, [`cd ${wt}; pushd ${principal}; popd -- -n; popd -n; git add -A`], repo, dados);
  // #897: o bash aceita outro sinal depois do primeiro. "++0" vale "+0", "-+1" vale "-1", e "+-1" falha.
  for (const [n, linha] of [
    ["c1 popd ++0 sai do worktree", "popd -n; pushd WT; popd ++0; git add -A"],
    ["c2 popd +-0 sai do worktree", "popd -n; pushd WT; popd +-0; git add -A"],
    ["c3 pushd ++1 gira ate o principal", "popd -n; pushd PR; pushd WT; pushd ++1; git add -A"],
    ["c4 popd ++0 sem popd -n antes", "pushd WT; popd ++0; git add -A"],
    ["c5 popd +0 sem popd -n antes", "pushd WT; popd +0; git add -A"],
    ["c6 popd -+1 sai do worktree", "pushd WT; popd -+1; git add -A"],
    ["c7 numero com espaco entre aspas", "pushd WT; popd '+ 0'; git add -A"],
    ["c8 pushd +-1 falha e fica no principal", "popd -n; pushd WT; pushd PR; pushd +-1; git add -A"],
    ["c9 pushd --0 vai para o fundo da pilha", "pushd WT; pushd --0; git add -A"],
  ]) caso("897-" + n + " e barra", 2, [linha.split("WT").join(wt).split("PR").join(principal)], repo, dados);
  for (const [n, linha] of [
    ["ctl1 popd +-1 falha e fica no worktree", "popd -n; pushd WT; popd +-1; git add -A"],
    ["ctl2 popd ++1 tira a de baixo e fica no worktree", "popd -n; pushd WT; popd ++1; git add -A"],
    ["ctl3 popd -n ++1 fica no worktree", "pushd WT; popd -n ++1; git add -A"],
  ]) caso("897-" + n + " e passa", 0, [linha.split("WT").join(wt)], repo, dados);
  caso("887-c20 cd sem pasta antes do popd -n barra", 2, [`cd ${wt}; cd; popd -n; git add -A`], repo, dados);
  const bare = path.join(tmp, "dots.git").split(path.sep).join("/");
  git(tmp, "init", "-q", "--bare", bare);
  caso("887-ctl8 --git-dir de repo bare com outra --work-tree passa", 0, [`git --git-dir=${bare} --work-tree=${tmp.split(path.sep).join("/")} commit -am x`], tmp, dados);
  caso("887-a8 --git-dir de repo bare com --work-tree do principal barra", 2, [`git --git-dir=${bare} --work-tree=${principal} add -A`], tmp, dados);
  const inicio = Date.now();
  caso("887-d1 quarenta mil popd num argumento, e git do principal, barra", 2, [`cd ${wt}; echo ${"popd ".repeat(40000)}; cd ${principal}; git add -A`], repo, dados);
  const levou = Date.now() - inicio;
  if (levou < 4000) { ok++; console.log("ok   887-d2 custo de muitos popd cresce em linha reta"); }
  else { falha++; console.log(`FALHA 887-d2 custo de muitos popd: ${levou} ms`); }
  caso("855-a1 chave no meio do add barra", 2, ["git add {x} -A"], repo, dados);
  caso("855-a2 chave solta colada no argumento barra", 2, ["git add x} -A"], repo, dados);
  caso("855-a3 chave no argumento dentro de bash -c barra", 2, ["bash -c \"git add {x} -A\""], repo, dados);
  caso("855-a4 -a depois da mensagem citada em script barra", 2, ["python - <<'PY'","import os","os.system('git commit -m \"fix\" -a')","PY"], repo, dados);
  caso("855-a5 -A depois de caminho citado em script barra", 2, ["python - <<'PY'","import os","os.system(\"git add 'a b' -A\")","PY"], repo, dados);
  caso("855-a6 ponto citado em script barra", 2, ["python - <<'PY'","import os","os.system(\"git add '.'\")","PY"], repo, dados);
  caso("855-a7 -a antes da mensagem citada segue barrando", 2, ["python - <<'PY'","import os","os.system('git commit -a -m \"fix\"')","PY"], repo, dados);
  caso("855-a8 grupo com chaves segue barrando", 2, ["{ git add -A; }"], repo, dados);
  caso("855-a9 funcao com chaves segue barrando", 2, ["f() { git add -A; }; f"], repo, dados);
  caso("855-ctl1 mensagem que cita git add -A passa", 0, ["git commit -m \"veja git add -A\""], repo, dados);
  caso("855-ctl2 mensagem que cita git add -A em script passa", 0, ["python - <<'PY'","import os","os.system('git commit -m \"veja git add -A\"')","PY"], repo, dados);
  caso("855-ctl3 mensagem que cita -a em script passa", 0, ["python - <<'PY'","import os","os.system('git commit -m \"use -a aqui\" -- a.txt')","PY"], repo, dados);
  caso("855-ctl4 chave em argumento sem staging em massa passa", 0, ["git add {x} a.txt"], repo, dados);
  caso("855-ctl5 chave no argumento de outro comando passa", 0, ["git add a.txt; echo {x} -A"], repo, dados);
  caso("855-ctl6 -a de outra string do script passa", 0, ["python - <<'PY'","import os","os.system('git commit -m \"fix\"'); print(\"-a\")","PY"], repo, dados);
  caso("855-b1 -a depois da mensagem com aspa escapada em script barra", 2, ["python - <<'PY'","import os","os.system(\"git commit -m \\\"fix\\\" -a\")","PY"], repo, dados);
  caso("855-b2 ponto com aspa escapada em script barra", 2, ["python - <<'PY'","import os","os.system(\"git add \\\".\\\"\")","PY"], repo, dados);
  caso("855-b3 aspa em comentario nao esconde a chave de argumento", 2, ["# don't","git add {x} -A"], repo, dados);
  caso("855-b4 aspa escapada em $'...' nao esconde a chave de argumento", 2, ["echo $'\\''; git add {x} -A"], repo, dados);
  caso("855-b5 chave de argumento dentro de function f barra", 2, ["function f { git add {x} -A; }; f"], repo, dados);
  caso("855-ctl7 mensagem com aspa escapada que cita -a passa", 0, ["python - <<'PY'","import os","os.system(\"git commit -m \\\"use -a aqui\\\" -- a.txt\")","PY"], repo, dados);
  caso("855-ctl8 chave em comentario passa", 0, ["# don't {x} -A","git add a.txt"], repo, dados);
  caso("855-ctl9 function com add de um arquivo passa", 0, ["function f { git add {x} a.txt; }; f"], repo, dados);
  // Custo da leitura: oito vezes mais texto pode levar umas oito vezes mais tempo, nao sessenta e quatro.
  const tempoDe = (trecho, n) => {
    const corpo = py(trecho.repeat(n)).join('\n');
    let menor = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = process.hrtime.bigint();
      mascararCorposDeHeredoc(corpo, { scriptNaoShell: true, soGitNoAnalisado: true });
      mascararCorposDeHeredoc(corpo, { scriptNaoShell: true, soGitNoAnalisado: true, restoDoComando: true });
      menor = Math.min(menor, Number(process.hrtime.bigint() - t) / 1e6);
    }
    return menor;
  };
  const custo = (nome, trecho, n) => {
    const razao = tempoDe(trecho, 8 * n) / tempoDe(trecho, n);
    if (razao < 24) { ok++; console.log('ok   ' + nome); }
    else { falha++; console.log(`FALHA ${nome}: 8x mais texto levou ${razao.toFixed(0)}x mais tempo`); }
  };
  custo('846-d2 custo de milhares de listas cresce em linha reta', "['git','x'];", 3000);
  custo('846-d3 custo de git em linhas comentadas cresce em linha reta', "#'git'\n", 1000);
  custo('846-d4 custo de chave e comentario na mesma linha cresce em linha reta', "'git',a:1 #", 1000);
  custo('855-d1 custo de muitos comandos com citacao cresce em linha reta', "os.system('git commit -m \"fix\" -x')\n", 1000);
  const longa = (n) => "os.system('git commit -m \"" + 'a'.repeat(n) + "\"')";
  const razaoLonga = tempoDe(longa(8 * 12000), 1) / Math.max(tempoDe(longa(12000), 1), 1);
  if (razaoLonga < 24) { ok++; console.log('ok   855-d2 custo de uma citacao longa cresce em linha reta'); }
  else { falha++; console.log(`FALHA 855-d2 custo de uma citacao longa: 8x mais texto levou ${razaoLonga.toFixed(0)}x mais tempo`); }
  custo('846-d5 custo de comentarios abertos na mesma linha cresce em linha reta', "'git' /* ", 2000);
  const barras = (n) => 'os.system("git add ' + '\\'.repeat(n) + 'x\\"")';
  const razaoBarras = tempoDe(barras(8 * 12000), 1) / Math.max(tempoDe(barras(12000), 1), 1);
  if (razaoBarras < 24) { ok++; console.log('ok   860-d1 custo de muitas contrabarras cresce em linha reta'); }
  else { falha++; console.log(`FALHA 860-d1 custo de muitas contrabarras: 8x mais texto levou ${razaoBarras.toFixed(0)}x mais tempo`); }
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
}
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
