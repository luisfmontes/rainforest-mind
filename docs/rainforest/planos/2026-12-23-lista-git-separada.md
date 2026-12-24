# Plano: leitura de git em lista separa comandos, pula opção e não lê frase como caminho (#846)

Design: `docs/rainforest/design/2026-12-23-lista-git-separada.md`

## O que não pode quebrar

- Os 17 casos `737-*` de `node hooks/testa-lista-git.cjs`, sem mudar nome, entrada nem exit esperado.
- `bash hooks/testa-gate-staging-total.sh` termina com `0 falha(s)` (de 220 a 290 s na main, mais com os casos novos; roda uma vez, na integração, com timeout de 1800 s).
- `node hooks/testa-heredoc-classes.cjs` e `node hooks/testa-heredoc-custo.cjs` (cerca de 90 s) saem 0.
- O texto mascarado conserva o comprimento e as quebras de linha do original.

## Tarefas

### 1. Separar comandos, pular opção escalar e exigir raiz no caminho com espaço [tipo: implementar]
atende: D1, D2, D3, D4, D6
arquivos: `hooks/lib/heredoc.cjs`, `hooks/lib/cwd-efetivo.cjs`, `hooks/gate-staging-total.cjs`, `hooks/testa-lista-git.cjs`, `hooks/testa-gate-staging-total.sh`
depende de: nenhuma
busca:
- repo | rg "trechosDeListaGit|mascaraSoGit" hooks | só hooks/lib/heredoc.cjs define e usa; o gate-staging-total é o único consumidor
- catalogo | listar --raiz hooks | reaproveito trechosDeListaGit de hooks/lib/heredoc.cjs:733, que esta tarefa estende
desfecho: estender
mutacao:
  arquivo: `hooks/lib/heredoc.cjs`
  de: `chars[lista.ini] = chars[lista.fim - 1] = ";";`
  para: `void 0;`
  bateria: `node hooks/testa-lista-git.cjs`
  fixture: `testa-lista-git.cjs, caso "846-a1 duas listas git na mesma linha barram"`
prova: `set -o pipefail; node hooks/testa-lista-git.cjs | grep -c "ok   846-"`
pronto quando: com o payload `PreToolUse` do `Bash` num repositório git com arquivo sujo, `node hooks/gate-staging-total.cjs` sai 2 nos casos `846-a*`, `846-b*` e `846-c*` e 0 nos `846-ctl*` — provado por `node hooks/testa-lista-git.cjs` imprimindo `142 ok, 0 falha(s)`. A `prova:` imprime `125` depois da tarefa. Quem integra, e não quem implementa, roda uma por vez `bash hooks/testa-gate-staging-total.sh` (timeout de 1800 s), `node hooks/testa-heredoc-classes.cjs` e `node hooks/testa-heredoc-custo.cjs` (timeout de 300 s), todas terminando em `0 falha(s)` ou exit 0.

Os casos `846-a*`, `846-b*` e `846-c*` são as tentativas de contorno; os `846-ctl*` são o trabalho legítimo que passa perto. Parada: a do design (nenhum parser). Caso que não couber nas edições abaixo vira achado no relatório, sem mexer no regex.

**Passo 1 — casos primeiro.** Em `hooks/testa-lista-git.cjs`, insira as linhas abaixo logo depois da linha do caso `737-ctl3` e antes de `} finally {`, copiadas sem mudar nada:

```js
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
  caso('846-a44 primeiro alvo com -C relativo é julgado na pasta da sessão, como na 2.45.3', 2, [`cd ${wt} && git -C . add -A`], repo, dados);
  // Custo da leitura: oito vezes mais texto pode levar umas oito vezes mais tempo, nao sessenta e quatro.
  const tempoDe = (trecho, n) => {
    const corpo = py(trecho.repeat(n)).join('\n');
    let menor = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = process.hrtime.bigint();
      mascararCorposDeHeredoc(corpo, { scriptNaoShell: true, soGitNoAnalisado: true });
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
  custo('846-d5 custo de comentarios abertos na mesma linha cresce em linha reta', "'git' /* ", 2000);
```

No cabeçalho do mesmo arquivo, troque `Bateria curta das quatro formas da #801 (design 2026-12-18-lista-git): script de outra linguagem` por `Bateria curta da leitura de git em lista (#801, #846): script de outra linguagem`, e `tem os mesmos sete casos; esta existe` por `espelha estes casos, menos os 846-d*, de custo; esta existe`. Os casos `846-d2` a `846-d5` chamam a máscara direto, e por isso o arquivo importa `mascararCorposDeHeredoc` de `./lib/heredoc.cjs`.

Rode `node hooks/testa-lista-git.cjs` antes de mexer no código: tem de sair 1 (na primeira entrega, com os 36 casos de então, `23 ok, 13 falha(s)`).

**Passo 2 — código.** Em `hooks/lib/heredoc.cjs`, as edições abaixo, já na forma aprovada depois da primeira revisão (opção A do Luís, 2026-12-23). Fora elas e a frase do docblock indicada no fim deste passo, nada muda no arquivo; `NOME_GIT` fica como está.

Em `trechosDeListaGit`, a linha `const re` (D3) passa a ser, com o comentário acima dela:

```js
  // #846 D3: caminho com espaco so conta se comeca por raiz (unidade, barra, ponto, til, variavel);
  // sem isso a frase "veja a pasta docs/git" virava o programa git.
  const re = /(['"`])((?:(?:[A-Za-z]:|[\\/.~$%{#])[^'"`\n]*[\\/]|[^\s'"`]*[\\/])?git(?:\.exe)?)\1/gi;
```

Logo depois de `NOME_GIT`, o leitor de lista (D2), que substitui a linha `const seguinte` de `trechosDeListaGit` e o comentário da #801 D3 acima dela:

```js
// Pecas do leitor de lista (#846 D2).
const TEXTO_ENTRE_ASPAS = /'[^'"`\n]*'|"[^'"`\n]*"|`[^'"`\n]*`/.source;
const NOME_OU_CHAMADA = /[\w$.]+(?:\([^()\n]*\)|(?![\w$.(]))(?!\s*:)/.source;
// Escalar e o valor com virgula, fechamento ou comentario logo depois: 'add -A'.split(' ') nao e.
const FIM_DO_ESCALAR = /(?=\s*(?:[,)}\]#]|\/[/*]|$))/.source;

/**
 * Regex que vai do fim de um literal ao fim do proximo da mesma lista, ou ao comentario que vier antes dele
 * (grupo 1, que `proximoLiteral` pula). #846 D2: `chave: valor` com valor escalar (cwd: '.') e opcao e sai
 * inteira; nos outros casos so a chave sai e o valor continua lido. Nao sao opcao a chave que carrega o comando
 * (args, argv, arguments) nem o valor 'git', que comeca outro comando. As duas alternativas de chave se excluem.
 * O literal lido pode trazer as outras aspas ("don't") e o prefixo de string do Python (f'...').
 */
function leitorDeLista(escalar) {
  const opcao = "(?!(?:args|argv|arguments)\\b)\\w+\\s*:\\s*(?!['\"`]git(?:\\.exe)?['\"`])(?:"
    + escalar + ")" + FIM_DO_ESCALAR;
  return new RegExp("(?:[\\s,[\\](){}]|(?!" + opcao + ")\\w+\\s*:|" + opcao
    + ")*(?:(#|\\/[/*])|[rbfu]{0,2}(['\"`])((?:\\\\.|(?!\\2)[^\\\\\\n])*)\\2)", "iy");
}

/** `indexOf` que reusa a ultima busca da mesma marca: um `git` atras do outro na mesma linha buscava o mesmo fim. */
function proximaMarca(texto, marca, de, lidos) {
  const ultima = lidos.get(marca);
  if (ultima && ultima.de <= de && (ultima.em === -1 || de <= ultima.em)) return ultima.em;
  const em = texto.indexOf(marca, de);
  lidos.set(marca, { de, em });
  return em;
}

/**
 * Proximo literal da lista a partir de `p` (`{ ini, fim, texto }`, com o miolo) ou null. #801 D3: comentario entre os
 * literais (# do Python e do Ruby, // e bloco do JS) e separador e sai inteiro. O pulo e por indexOf, e `lidos`
 * guarda o que cada posicao ja deu: com cada `git` relendo os comentarios seguintes, 128 KB levavam 35 s (#846).
 */
function proximoLiteral(texto, p, leitor, lidos) {
  const passou = [];
  while (!lidos.has(p)) {
    passou.push(p);
    leitor.lastIndex = p;
    const s = leitor.exec(texto);
    const fim = leitor.lastIndex;
    const bloco = s && s[1] === "/*";
    const fimDoComentario = s && s[1] ? proximaMarca(texto, bloco ? "*/" : "\n", fim, lidos) : -1;
    if (fimDoComentario === -1) {
      lidos.set(p, s && !s[1] ? { ini: fim - 1 - s[3].length, fim, texto: s[3] } : null);
      break;
    }
    p = fimDoComentario + (bloco ? 2 : 0);
  }
  const achado = lidos.get(p);
  for (const q of passou) lidos.set(q, achado);
  return achado;
}
// Antes do primeiro argumento, nome, numero e chamada tambem sao opcao ({cwd: dir, args: [...]}). Depois dele a
// leitura para ali: seguir levava a listas que nao sao do git ({timeout: 5000, ignore: ['.']}).
const LEITOR_ANTES_DO_ARGUMENTO = leitorDeLista(TEXTO_ENTRE_ASPAS + "|" + NOME_OU_CHAMADA);
const LEITOR_DEPOIS_DO_ARGUMENTO = leitorDeLista(TEXTO_ENTRE_ASPAS);
// Opcao do git cujo valor e prosa, nunca comando (-m, -am, --message, --grep).
const OPCAO_DE_TEXTO = /^(?:-[a-z]*m|--message|--grep)$/;
// A mesma opcao com o valor colado no literal: "-mtexto", "--message=texto".
const TEXTO_COLADO = /^(?:-[a-z]*m|--(?:message|grep)=)/;
```

Em `trechosDeListaGit`, o cabeçalho do laço dos literais passa a ser (com `const lidosAntes = new Map();` e `const lidosDepois = new Map();` logo depois de `const achados = [];`):

```js
    while ((s = (primeiro
      ? proximoLiteral(texto, fim, LEITOR_ANTES_DO_ARGUMENTO, lidosAntes)
      : proximoLiteral(texto, fim, LEITOR_DEPOIS_DO_ARGUMENTO, lidosDepois))) !== null) {
      // #846 D2: 'git' numa lista aberta depois do primeiro argumento comeca outro comando
      // ([['git','status'],['git','add','-A']]); na mesma lista e argumento (['git','add','git','-A']).
      if (!primeiro && NOME_GIT.test(s.texto) && /[[({]/.test(texto.slice(fim, s.ini - 1))) break;
```

Logo abaixo, no lugar de `const fimLiteral` (com `let anterior = "";` declarado junto de `let primeiro = true;`):

```js
      // #846 D2: literal com aspa dentro so e texto como valor de mensagem; em 'git rebase --exec "git commit -am 'x'"'
      // ou no trecho entre duas strings que sobra de "usa 'git'", encerra a leitura e o resto e lido como comando.
      const comAspa = /['"`]/.test(s.texto);
      const colado = OPCAO_DE_TEXTO.test(anterior) ? [""] : TEXTO_COLADO.exec(s.texto);
      if (comAspa && !colado) break;
      anterior = s.texto;
```

E a linha que guarda o miolo do literal passa a dizer onde começa a mensagem com aspa dentro (e `fim = fimLiteral;` vira `fim = s.fim;`):

```js
      if (!(primeiro && NOME_GIT.test(s.texto))) conteudos.push([s.ini, s.fim - 1, comAspa ? s.ini + colado[0].length : Infinity]);
```

No docblock de `trechosDeListaGit`, `o miolo de cada literal` passa a descrever os três campos de cada literal: início e fim do miolo e onde começa a mensagem com aspa dentro (senão `Infinity`).

Antes do docblock de `mascaraSoGit`, a função nova (D1):

```js
/**
 * Onde acaba o comando git que parou numa aspa em `p` (#846 D1). A aspa que abre uma citacao dentro da
 * string em volta nao encerra: em "git commit -m 'veja git add -A'" a mensagem e argumento, e o comando segue
 * depois dela ate `;`, `|`, `&`, `)`, fim de linha ou a aspa de fora. A citacao que passaria de `fimDaString`
 * (Infinity fora de string, como no heredoc de shell) ou que nao fecha encerra. So abre citacao a aspa depois de
 * espaco, `=`, `:`, `$`, `-m`, `-S` ou `-G`: colada na palavra, como em sh('git status'), ela fecha a string, e tambem
 * fecha a que e igual a de antes do `git` (`abre`), como em sh('git status ' + x). A citacao so decide onde vai o
 * `;`: o texto pulado continua lido, entao citacao mal pareada deixa a leitura como era antes da #846, sem
 * esconder comando.
 */
function fimDoComando(texto, p, fimDaString, abre) {
  // Aspa escapada fecha na proxima escapada. Aspa comum pula os escapes ("o \"x\"") e segue pela emenda do shell
  // que poe a propria aspa na palavra: 'don'\''t', 'don'"'"'t' (com barra a mais quando o comando esta numa string).
  const citacao = /(?<=[\s=:$]\\?|\s-(?:[a-zA-Z]*m|[SG])\\?)(?:(?<=\\)(["'`])(?:(?!\\\1)[^\n])*\\\1|(?<!\\)(["'`])(?:\\[^\n]|(?!\2)[^\\\n]|\2(?:\\{1,2}\2|\\{0,2}(?!\2)(["'])\2\\{0,2}\3)\2)*\2)[^'"`;|&)\n]*/y;
  while (/["'`]/.test(texto[p] || "")) {
    if (texto[p] === abre && texto[p - 1] !== "\\") return p;
    citacao.lastIndex = p;
    if (!citacao.test(texto) || citacao.lastIndex > fimDaString) return p;
    p = citacao.lastIndex;
  }
  return p;
}
```

Em `mascaraSoGit` (D1), do `let m` até o `for` que escreve os conteúdos:

```js
  // Strings na ordem do texto (so as de aspa tripla e crase atravessam linha): dizem onde fecha a string em
  // volta de cada comando.
  const strings = /\\[\s\S]|("""|'''|`)(?:\\[\s\S]|(?!\1)[^\\])*\1|(["'])(?:\\.|(?!\2)[^\\\n])*\2/g;
  let volta = strings.exec(trecho);
  let citado = 0;
  let m;
  while ((m = re.exec(trecho)) !== null) {
    // Interpolacao (#{dir}, ${dir}, {dir}) e argumento: as chaves saem como `_`, senao o segmentador partia o
    // comando no `}` e o "-A" que vinha depois se perdia. A troca esconde o "-A" colado nela (`-A{x}`) e junta os
    // blocos de `if (1) {git status} else {git add -A}`: o staging le tambem com `chavesIntactas` (#846 D6).
    const visivel = chavesIntactas ? m[0] : m[0].replace(/\{[^{}]*\}/g, (g) => "_" + g.slice(1, -1) + "_");
    for (let k = 0; k < visivel.length; k++) chars[m.index + k] = visivel[k];
    while (volta && strings.lastIndex <= m.index) volta = strings.exec(trecho);
    const aspa = volta && volta.index < m.index ? volta[1] || volta[2] : "";
    // #846 D1: o que encerra o comando vira `;`. Em branco, dois comandos da mesma linha viravam um so.
    // Dentro da citacao de um comando anterior (`citado`) nao separa: o `git` dali e texto do argumento.
    if (m.index < citado) continue;
    // Aspa dobrada antes do `git` e a tripla do Python, que admite a simples dentro.
    const abre = trecho[m.index - 2] === trecho[m.index - 1] ? "" : trecho[m.index - 1];
    citado = fimDoComando(trecho, m.index + m[0].length, aspa ? strings.lastIndex - aspa.length : Infinity, abre);
    if (citado < trecho.length && trecho[citado] !== "\n") chars[citado] = ";";
  }
  const listas = trechosDeListaGit(trecho);
  const interior = new Uint8Array(trecho.length);
  for (const lista of listas) interior.fill(1, lista.ini + 1, lista.fim);
  for (const lista of listas) {
    for (let k = lista.ini; k < lista.fim; k++) chars[k] = " ";
    // #846 D1: abertura e fechamento nunca sao conteudo. Lista que comeca dentro de outra nao separa: o `;`
    // partiria a de fora.
    if (!interior[lista.ini]) chars[lista.ini] = chars[lista.fim - 1] = ";";
    for (const [a, z, mensagem] of lista.conteudos) {
      // #846 D2: mensagem com aspa dentro ("don't use git add -A") conta como um argumento, sem ser lida;
      // a opcao colada nela ("-amdon't") continua visivel, separada por espaco. Chave e separador do shell num
      // argumento ("a (b); c") saem como `_`, senao partem o comando. Com `shell: true` eles separam de verdade
      // (['git','status','&&','git','add','-A']), e quem ve isso e a leitura com `chavesIntactas` (D6).
      // A string com prefixo do Python (f'./{d}') nao era lida na 2.45.3; nela a troca vale nas duas leituras.
      const comoEsta = chavesIntactas && !/[a-z]['"]$/i.test(trecho.slice(Math.max(0, a - 2), a));
      const separador = comoEsta ? /(?!)/ : /[{}();|&]/;
      for (let k = a; k < z; k++) chars[k] = k >= mensagem ? (k === mensagem && k > a ? " " : "_") : trecho[k] === "\n" ? " " : separador.test(trecho[k]) ? "_" : trecho[k];
    }
```

Ainda em `heredoc.cjs` (D6), `mascaraSoGit(trecho, chavesIntactas)` ganha o segundo parâmetro, e `mascararCorposDeHeredoc` repassa `opcoes.chavesIntactas` nas duas chamadas dela.

Em `hooks/lib/cwd-efetivo.cjs` (D6), o retorno do `git -C` resolvido, em `cwdDeUmSegmento`, ganha a pasta sem o `-C`. O campo é novo, e os outros gates que usam a lib não o leem:

```js
      // `cwdDoShell` e o diretorio sem o `-C`, para quem resolve o `-C` por conta propria (#846).
      return { seg, cwd: cwdSegmento, cwdDoShell: mov.cwd, incerto: estado.incerto, estouro: estado.estouro };
```

Em `hooks/gate-staging-total.cjs` (D6), a conferência do repositório sai do fim de `main` para uma função, antes dela:

```js
/** Quantos alvos diferentes (`git -C`, `cd`) o gate consulta numa chamada. */
const MAX_ALVOS = 10;
let avisouTeto = false;

/** Raiz do repositorio de `dir`, ou null quando o staging em massa ali nao barra. */
function raizQueBarra(dir) {
  const gitDir = git(dir, ["rev-parse", "--git-dir"]);
  if (gitDir === null) {
    // Fora de repo git o comando falha sozinho. Mas se o git nao respondeu por
    // ambiente quebrado, o gate libera FALANDO — foi liberar calado que fez a
    // bateria do gate-worktree passar verde testando nada, em 2026-08-09.
    if (git(process.cwd(), ["--version"]) === null) {
      process.stderr.write(
        `[gate-staging-total] git nao respondeu para '${dir}' — gate INATIVO nesta chamada.\n`
      );
    }
    return null;
  }
  // Worktree linkado e isolado: so o dono escreve la, nao ha alheio para varrer.
  if (gitDir.replace(/\\/g, "/").includes("/worktrees/")) return null;
  return git(dir, ["rev-parse", "--show-toplevel"]) || dir;
}
```

Dentro de `main`, antes de `procurarMotivo`, entra `ondeBarra`, com o comentário do cwd por segmento (H1) que estava embaixo:

```js
  // Devolve a raiz do repositorio em que o segmento barra, ou null (fora de repo, worktree linkado).
  const cwds = new Map();
  const raizes = new Map();
  function ondeBarra(texto, idx, dirC, pulou) {
    let dir = dirC;
    // Depois de um alvo pulado, o `-C` relativo tambem segue o `cd` da linha: `cd <worktree> && git add -A &&
    // git -C . commit -am x` roda no worktree. O primeiro alvo continua julgado como sempre foi.
    if (!dir || (pulou && !path.isAbsolute(dir))) {
      if (!cwds.has(texto)) cwds.set(texto, cwdPorSegmento(texto, cwdDoEvento, ehPowerShell, { ferramentaPowerShell: ev.tool_name === "PowerShell" }));
      const doSegmento = cwds.get(texto)[idx] || { cwd: cwdDoEvento, incerto: true };
      // Depois de um alvo pulado, "incerto" quase sempre e o proprio alvo: `cd <worktree> && git add -A &&
      // (git commit -am x)`. Julgar o grupo no diretorio da sessao barraria quem trabalha no worktree isolado.
      if (pulou && doSegmento.incerto) return null;
      dir = dirC ? path.resolve(doSegmento.cwdDoShell || doSegmento.cwd, dirC) : doSegmento.incerto ? cwdDoEvento : doSegmento.cwd;
    }
    if (raizes.has(dir)) return raizes.get(dir);
    // Cada alvo novo chama o git. Com 50 `-C` que nao resolvem o hook passaria do prazo dele, e hook que estoura libera
    // tudo: depois do teto so o diretorio da sessao ainda e consultado, e o gate diz que parou.
    if (raizes.size >= MAX_ALVOS && dir !== cwdDoEvento) {
      if (!avisouTeto) process.stderr.write(`[gate-staging-total] mais de ${MAX_ALVOS} alvos sem staging a barrar — os seguintes nao foram conferidos.\n`);
      avisouTeto = true;
      return null;
    }
    raizes.set(dir, raizQueBarra(dir));
    return raizes.get(dir);
  }
  // Um texto, uma passada: segmenta e procura o primeiro segmento que barra. O segmento cujo alvo nao
  // barra (`ondeBarra` nulo) nao encerra a busca (#846 D6): `git -C nao_existe add -A` escondia o
  // `git add -A` da linha seguinte.
```

`procurarMotivo` passa a devolver `{ motivo, toplevel, segmento }` e segue para o próximo segmento quando `ondeBarra` dá nulo. Pulado um alvo, `pulou` manda `ondeBarra` ignorar o segmento de diretório incerto e resolver o `-C` relativo a partir do `cd` da linha (emendas da D6). O laço, depois do comentário do `ultimoDirC`:

```js
    let ultimoDirC = null;
    let pulou = false;
    // `ferramentaPowerShell`: o mesmo corte que `cwdPorSegmento` faz abaixo (o `&` depois de `}`).
    const segs = segmentos(texto, ehPowerShell, { ferramentaPowerShell: ev.tool_name === "PowerShell" });
    for (let idx = 0; idx < segs.length; idx += 1) {
      if (ehPontoForaDePosicaoDeComando(texto, segs, idx)) continue;
      const g = analisaSegmentoGit(segs[idx], ev.tool_name);
      if (!g) continue;
      if (g.dirC) ultimoDirC = g.dirC;
      if (g.incerto) {
        const toplevel = ondeBarra(texto, idx, ultimoDirC, pulou);
        if (toplevel) return {
          motivo: "comando dinamico (eval/bash -c/Invoke-Expression/iex/pwsh -Command/cmd /c) com " +
            "conteudo nao resolvivel — pode esconder git add -A/commit -a",
          toplevel, segmento: segs[idx],
        };
        pulou = true;
        continue;
      }
      const m = motivoDe(g);
      if (!m) continue;
      const toplevel = ondeBarra(texto, idx, g.dirC, pulou);
      if (toplevel) return { motivo: m, toplevel, segmento: segs[idx] };
      pulou = true;
    }
    return null;
  }
```

A busca corre sobre quatro leituras:

```js
  // #846 (D6): as mesmas duas, com a chave e o separador da mensagem como estao no script. Trocados por
  // `_`, o "-A" de `git add {dir} -A` aparece, mas o de `git add -A{x}` some. Barra se qualquer uma barrar.
  const intactas = { scriptNaoShell: true, chavesIntactas: true };
  const leituras = new Set([
    cmdParaAnalise, cmdSoGit,
    mascararCorposDeHeredoc(cmd, intactas), mascararCorposDeHeredoc(cmd, { ...intactas, soGitNoAnalisado: true }),
  ]);
  let achado = null;
  for (const texto of leituras) if ((achado = procurarMotivo(texto))) break;
  if (!achado) process.exit(0);
```

No docblock de `mascaraSoGit`, troque ` * para a analise ler um comando so. Comprimento preservado;` por estas linhas, mantendo o que vem depois:

```js
 * para a analise ler um comando so. As pontas do intervalo e o caractere que encerra um
 * comando corrido (`fimDoComando`) viram `;`, para dois comandos da mesma linha nao virarem um (#846).
 * Comprimento preservado;
```

Rode `node hooks/testa-lista-git.cjs`: tem de sair 0 com `142 ok, 0 falha(s)`.

**Passo 3 — espelho na bateria longa.** Em `hooks/testa-gate-staging-total.sh`, insira as linhas abaixo logo depois da linha do caso `737-ctl3` e antes da linha do caso `780-1`, copiadas sem mudar nada. Confira com `bash -n hooks/testa-gate-staging-total.sh` (exit 0); quem roda a bateria inteira é a integração.

```bash
gate "846-a1 duas listas git na mesma linha barram (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'status'"'"']); s.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-a2 string com git e depois lista na mesma linha barram (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os, subprocess' 'os.system('"'"'git status'"'"'); subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-a3 && dentro da string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git status && git add -A'"'"')' 'PY')")"
gate "846-a4 %w depois de git na mesma linha barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system '"'"'git status'"'"'; system(*%w[git add -A])' 'RB')")"
gate "846-a5 segunda lista com commit -am barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'status'"'"']); s.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-am'"'"','"'"'x'"'"'])' 'PY')")"
gate "846-ctl1 duas listas sem staging em massa passam (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"']); s.run(['"'"'git'"'"','"'"'status'"'"'])' 'PY')")"
gate "846-ctl2 mensagem de commit que cita git add -A passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"']); s.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'usa git add -A no texto'"'"'])' 'PY')")"
gate "846-b1 cwd com texto e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', args: ['"'"'add'"'"', '"'"'-A'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b2 cwd com variável e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {' '  cwd: dir,' '  args: ['"'"'add'"'"', '"'"'-A'"'"'],' '})' 'EOF' 'node t.cjs')")"
gate "846-b3 cwd com chamada e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: path.join(a, '"'"'b'"'"'), args: ['"'"'add'"'"', '"'"'-A'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b4 comentário terminado em dois-pontos não esconde o literal (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', // todos:' '  '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-b5 args antes de cwd barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: ['"'"'add'"'"', '"'"'-A'"'"'], cwd: '"'"'x'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl3 cwd: '.' depois da lista passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {cwd: '"'"'.'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl4 opções com stdio em lista e cwd: '.' passam (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {encoding: '"'"'utf8'"'"', stdio: ['"'"'ignore'"'"', '"'"'pipe'"'"', '"'"'pipe'"'"'], cwd: '"'"'.'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl5 env com valor ponto passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {env: {HOME: '"'"'.'"'"'}})' 'EOF' 'node t.cjs')")"
gate "846-c1 caminho absoluto com espaço barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'/opt/meus programas/git'"'"', '"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-c2 caminho com variável e espaço barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync(`${raiz}/meu dir/git`, ['"'"'add'"'"', '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-c3 caminho relativo sem espaço barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'bin/git'"'"', '"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-ctl6 frase que termina em barra git passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'print('"'"'veja a pasta docs/git'"'"', ['"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-b6 args com split depois da string barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-b7 cwd com texto e args com split barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', args: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-a6 %w citado em comentário não parte a lista de fora (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', /* %w[git x] */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-a7 %w dentro de literal não parte a lista de fora (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"', '"'"'add'"'"', '"'"'%w[git x]'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-b8 split na linha de baixo barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'' '  .split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-b9 split depois de comentário barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"' /* c */ .split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-a8 %w sem fechar em comentário não parte a lista de fora (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', /* %w[git x */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-ctl7 cwd: ponto seguido de comentário de linha passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {' '  cwd: '"'"'.'"'"' // raiz' '})' 'EOF' 'node t.cjs')")"
gate "846-ctl8 mensagem de commit entre aspas dentro da string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'veja git add -A'"'"'")' 'PY')")"
gate "846-ctl9 mensagem com aspa escapada passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync("git commit -m \"veja git add -A\"")' 'EOF' 'node t.cjs')")"
gate "846-ctl10 mensagem de commit em string multilinha passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""' 'git commit -m '"'"'veja git add -A'"'"'' '""")' 'PY')")"
gate "846-a9 comando depois da mensagem entre aspas barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'x'"'"' && git add -A")' 'PY')")"
gate "846-a10 comando depois da mensagem em string multilinha barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""' 'git commit -m '"'"'x'"'"' && git add -A' '""")' 'PY')")"
gate "846-a11 segunda string com git add -A na mesma linha barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git status'"'"'); os.system('"'"'git add -A'"'"')' 'PY')")"
gate "846-a12 template multilinha e segunda chamada na mesma linha barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x(`' 'git status`); b(`git add -A`)' 'EOF' 'node t.cjs')")"
gate "846-ctl11 lista de outra opção depois do git passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {timeout: 5000, ignore: ['"'"'.'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b10 args com texto inteiro barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-b11 argv com texto inteiro depois de cwd barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', argv: '"'"'add -A'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-b12 lista de listas barra no segundo comando (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [['"'"'git'"'"','"'"'status'"'"'],['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"']]: roda(c)' 'PY')")"
gate "846-b13 dois objetos com cmd git barram no segundo (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar([{cmd: '"'"'git'"'"', args: ['"'"'status'"'"']}, {cmd: '"'"'git'"'"', args: ['"'"'add'"'"', '"'"'-A'"'"']}])' 'EOF' 'node t.cjs')")"
gate "846-ctl12 lista de listas sem staging em massa passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"'],['"'"'git'"'"','"'"'status'"'"']]: roda(c)' 'PY')")"
gate "846-a13 template multilinha com espaço antes da crase barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x(`' 'git status `); b(`git add -A`)' 'EOF' 'node t.cjs')")"
gate "846-a14 aspa sem par dentro da string não esconde a chamada seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git log --grep=" x'"'"'); os.system("git add -A")' 'PY')")"
gate "846-b14 pasta de nome git na mesma lista barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'git'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-b15 mensagem de commit igual a git barra o -a seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'git'"'"','"'"'-a'"'"'])' 'PY')")"
gate "846-b16 lista de tuplas barra no segundo comando (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [('"'"'git'"'"','"'"'status'"'"'),('"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"')]: roda(c)' 'PY')")"
gate "846-b17 outra chave com split barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cmd: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-ctl13 mensagem com apóstrofo em lista passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'commit'"'"', '"'"'-m'"'"', "don'"'"'t use git add -A"])' 'EOF' 'node t.cjs')")"
gate "846-ctl14 mensagem com aspa e separador em lista passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(["git","commit","-m","veja '"'"'git add -A'"'"'; use -a"])' 'PY')")"
gate "846-ctl15 mensagem em f-string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', f'"'"'trava {x}: git add -A'"'"'])' 'PY')")"
gate "846-b18 -a depois de mensagem com apóstrofo barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'commit'"'"', '"'"'-m'"'"', "don'"'"'t", '"'"'-a'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-b19 argumento com prefixo de string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"', f'"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-a15 duas interpolações no mesmo template barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x = `${execSync('"'"'git add a.txt'"'"')} ${execSync('"'"'git add .'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a16 crase solta em comentário não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '// o ` abre' 'execSync('"'"'git add a.txt'"'"'); execSync('"'"'git add .'"'"');' '// e o ` fecha' 'EOF' 'node t.cjs')")"
gate "846-ctl16 mensagem com apóstrofo colada na opção passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "--message=don'"'"'t use git add -A"])' 'PY')")"
gate "846-a17 git entre aspas dentro de um texto não esconde a chamada seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'print("usando '"'"'git'"'"'"); os.system('"'"'git add -A'"'"'); print("ok")' 'PY')")"
gate "846-b20 comando com aspa em outra opção barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'rebase'"'"','"'"'--exec'"'"', "git commit -am '"'"'x'"'"'"])' 'PY')")"
gate "846-ctl17 mensagem de commit em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<EOF' 'git commit -m "nunca use git add -A"' 'EOF')")"
gate "846-ctl18 script de shell com mensagem que cita git add -A passa (#846)" 0 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add a.txt' 'git commit -m '"'"'cita git add -A'"'"'' 'EOF' 'bash t.sh')")"
gate "846-ctl19 mensagem com dois git e ponto e vírgula passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'veja git status; git add -A'"'"'")' 'PY')")"
gate "846-ctl20 mensagem que começa por ponto e vírgula passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'; nunca git add -A'"'"'")' 'PY')")"
gate "846-ctl21 mensagem com apóstrofo colada no -m passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-mdon'"'"'t use git add -A"])' 'PY')")"
gate "846-ctl22 mensagem que começa por dois traços passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', "-- don'"'"'t: git add -A"])' 'PY')")"
gate "846-b21 -a depois de mensagem colada no -m barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-mdon'"'"'t", '"'"'-a'"'"'])' 'PY')")"
gate "846-a18 quebra escapada depois de caminho entre aspas barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git add '"'"'a.txt'"'"'\n git add -A")' 'PY')")"
gate "846-a19 apóstrofo em comentário não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '/* don'"'"'t */ sh("git add a.txt" + x); sh("git add -A") /* won'"'"'t */' 'EOF' 'node t.cjs')")"
gate "846-a20 crase solta e soma não escondem a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '// o ` abre' 'execSync('"'"'git add a.txt'"'"' + x); execSync('"'"'git add .'"'"');' '// e o ` fecha' 'EOF' 'node t.cjs')")"
gate "846-a21 código dentro de string não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git add a.txt'"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-a22 duas interpolações com git status na primeira barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'git status'"'"' + x)} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a23 código dentro de string com git status na primeira barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git status'"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-b22 -am colado em mensagem com apóstrofo barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-amdon'"'"'t"])' 'PY')")"
gate "846-ctl23 -m colado na aspa em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m"nunca use git add -A"' 'EOF')")"
gate "846-ctl24 mensagem que começa por -am passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', "-am don'"'"'t"])' 'PY')")"
gate "846-a24 interpolação com git status e espaço na primeira barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'git status '"'"' + x)} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a25 código dentro de string com --grep= concatenado barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git log --grep='"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-a26 interpolação com cd antes do git status na primeira barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'cd a && git status'"'"')} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-ctl25 mensagem com aspa simples dentro de aspa tripla passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""git commit -m "veja git add -A" """)' 'PY')")"
gate "846-ctl26 mensagem com aspa escapada em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m "o \"modo\" nao usa git add -A"' 'EOF')")"
gate "846-ctl27 mensagem com apóstrofo emendado por barra passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'\'"'"''"'"'t use git add -A'"'"'' 'EOF')")"
gate "846-ctl28 mensagem com apóstrofo emendado por aspas passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'"'"'"'"'"'"'t use git add -A'"'"'' 'EOF')")"
gate "846-ctl29 apóstrofo emendado com barra dobrada numa string passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'execSync("git commit -m '"'"'don'"'"'\\'"'"''"'"'t use git add -A'"'"'")' 'EOF' 'node t.cjs')")"
gate "846-ctl30 mensagem em \$'...' passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m $'"'"'nunca git add -A'"'"'' 'EOF')")"
gate "846-ctl31 texto colado no -S passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git log -S'"'"'git add -A'"'"' --oneline' 'EOF')")"
gate "846-ctl32 texto depois de dois-pontos no --pretty passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git log --pretty=format:'"'"'%h git add -A'"'"'' 'EOF')")"
gate "846-ctl33 mensagem com aspa escapada dentro da string passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'execSync('"'"'git commit -m "o \"x\" nao usa git add -A"'"'"')' 'EOF' 'node t.cjs')")"
gate "846-ctl34 mensagem com aspa escapada e texto depois do -A passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync("git commit -m \"nao use o git add -A nunca\" a.txt")' 'EOF' 'node t.cjs')")"
gate "846-a27 comando depois da mensagem emendada barra (#846)" 2 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'\'"'"''"'"'t'"'"' -m '"'"'x'"'"'; git add -A' 'EOF')")"
gate "846-a28 barra dobrada antes da aspa não esconde o comando seguinte (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x('"'"'git log --grep="\\""; git add -A; echo "x"'"'"')' 'EOF' 'node t.cjs')")"
gate "846-b23 comentários de bloco e de linha entre os literais barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', /* [a] */ ['"'"'add'"'"', // x' '  /* b */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-a29 interpolação do Ruby antes do -A barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system("git add #{path} -A")' 'RB')")"
gate "846-a30 interpolação do Ruby entre crases barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' '`git add #{f} -A`' 'RB')")"
gate "846-a31 bloco com git entre chaves dentro da string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'pwsh -c if (1) {git status} else {git add -A}'"'"')' 'PY')")"
gate "846-a32 mensagem com git depois de separador e shell=True barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'x; git add -A'"'"'], shell=True)' 'PY')")"
gate "846-a33 && como argumento da lista com shell: true barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'status'"'"', '"'"'&&'"'"', '"'"'git'"'"', '"'"'add'"'"', '"'"'-A'"'"'], {shell: true})' 'EOF' 'node t.cjs')")"
gate "846-b24 interpolação na mensagem em lista não esconde o -a (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system('"'"'git'"'"', '"'"'commit'"'"', '"'"'-m'"'"', "release #{version}", '"'"'-a'"'"')' 'RB')")"
gate "846-b25 separador na mensagem em lista não esconde o -a (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'notas (v2); fim'"'"','"'"'-a'"'"'])' 'PY')")"
gate "846-b26 interpolação em argumento da lista antes do -A barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system('"'"'git'"'"', '"'"'add'"'"', "#{dir}", '"'"'-A'"'"')' 'RB')")"
gate "846-ctl35 apóstrofo emendado por aspas escapadas numa string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'don'"'"'\"'"'"'\"'"'"'t git add -A'"'"'")' 'PY')")"
gate "846-a34 -C com interpolação que não resolve não esconde o comando seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'for d in r:' '    os.system(f"git -C {d} add -A")' 'os.system("git add -A")' 'PY')")"
gate "846-a35 interpolação colada no -A barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git add -A{x}")' 'PY')")"
gate "846-a36 -C que não resolve não esconde o comando da linha seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git -C nao_existe add -A")' 'os.system("git add -A")' 'PY')")"
gate "846-a37 -C que não resolve não esconde o comando seguinte no shell (#846)" 2 "$(b 'git -C nao_existe add -A; git add -A')"
gate "846-a38 GIT maiúsculo na mensagem com shell=True barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'x && GIT add -A'"'"'], shell=True)' 'PY')")"
gate "846-a39 doze -C que não resolvem não escondem o git add -A da sessão (#846)" 2 "$(b 'git -C nao1 add -A; git -C nao2 add -A; git -C nao3 add -A; git -C nao4 add -A; git -C nao5 add -A; git -C nao6 add -A; git -C nao7 add -A; git -C nao8 add -A; git -C nao9 add -A; git -C nao10 add -A; git -C nao11 add -A; git -C nao12 add -A; git add -A')"
gate "846-b27 interpolação colada no -A em lista barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A{}'"'"'.format(x)])' 'PY')")"
gate "846-b28 chave colada no -A em script de Lua barra (#846)" 2 "$(b "$(hd 'lua - <<'"'"'LUA'"'"'' 'os.execute("git add -A{}")' 'LUA')")"
gate "846-b29 parêntese no nome do arquivo não esconde o -A (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'a(1).txt'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-ctl36 caminho relativo com interpolação em lista passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"',f'"'"'./{d}'"'"'])' 'PY')")"
gate "846-ctl37 -C com interpolação que não resolve sozinho passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git -C {d} add -A")' 'PY')")"
gate "846-ctl38 caminho que começa por interpolação passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git add {d}/a.txt")' 'PY')")"
gate "846-ctl39 mensagem em f-string que cita git add -A passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"',f'"'"'x {a}; git add -A'"'"'])' 'PY')")"
gate "846-ctl40 grupo depois do add em worktree isolado passa (#846)" 0 "$(b 'cd '"$WT"' && git add -A && (git commit -am x || true)')"
gate "846-ctl41 worktree isolado em variável passa (#846)" 0 "$(b 'W='"$WT"'; git -C "$W" add -A; cd "$W"; git commit -am x')"
gate "846-ctl42 worktree criado no próprio comando passa (#846)" 0 "$(b 'git worktree add '"$RAIZ"'/novo846 && git -C '"$RAIZ"'/novo846 add -A && (cd '"$RAIZ"'/novo846 && git commit -am x)')"
gate "846-ctl43 bloco do PowerShell depois do add em worktree isolado passa (#846)" 0 "$(p 'Set-Location '"$WT"'; git add -A; if ($?) { git commit -am x }')"
gate "846-a40 voltar do worktree isolado para o principal barra (#846)" 2 "$(b 'cd '"$WT"' && git add -A && cd '"$R"' && git add -A')"
gate "846-a41 -C em worktree isolado não esconde o add no principal (#846)" 2 "$(b 'git -C '"$WT"' add -A; git add -A')"
mkdir -p "$R/sub846"
gate "846-ctl44 -C relativo depois do add em worktree isolado passa (#846)" 0 "$(b 'cd '"$WT"' && git add -A && git -C . commit -am x')"
gate "846-ctl45 -C relativo em script depois do cd para o worktree passa (#846)" 0 "$(b "$(hd 'cd '"$WT"' &&' 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'subprocess.run(['"'"'git'"'"','"'"'-C'"'"','"'"'.'"'"','"'"'commit'"'"','"'"'-am'"'"','"'"'x'"'"'])' 'PY')")"
gate "846-ctl46 -C relativo num bloco do PowerShell depois do worktree passa (#846)" 0 "$(p 'Set-Location '"$WT"'; git add -A; if ($?) { git -C . commit -am x }')"
gate "846-a42 -C relativo do principal depois do worktree isolado barra (#846)" 2 "$(b 'git -C '"$WT"' add -A; git -C sub846 add -A')"
gate "846-a43 -C do principal em grupo depois do worktree isolado barra (#846)" 2 "$(b 'cd '"$WT"' && git add -A; (git -C '"$R"' add -A)')"
cd "$R" # o harness roda o hook na pasta da sessao
gate "846-a44 primeiro alvo com -C relativo é julgado na pasta da sessão, como na 2.45.3 (#846)" 2 "$(b 'cd '"$WT"' && git -C . add -A')"
cd "$SRC"
```

Mutações adicionais, rodadas na integração por `node scripts/conferir-mutacao.cjs --arquivo hooks/lib/heredoc.cjs --bateria "node hooks/testa-lista-git.cjs"` (cada uma deixa vermelho o caso nomeado):
- D1, comando corrido: `chars[citado] = ";"` → `chars[citado] = " "` — caso `846-a3`.
- D1, aspa interna: `` while (/["'`]/.test(texto[p] || "")) { `` → `while (false) {` — caso `846-ctl8`.
- D1, fim da string em volta: `aspa ? strings.lastIndex - aspa.length : Infinity` → `0` — caso `846-ctl8`.
- D1, citação fora de string: `aspa.length : Infinity` → `aspa.length : -1` — caso `846-ctl17`.
- D1, git dentro da citação não separa: `if (m.index < citado) continue;` → vazio — caso `846-ctl19`.
- D1, texto pulado continua lido: `if (citado < trecho.length && ` → `re.lastIndex = citado; if (citado < trecho.length && ` — caso `846-a18`.
- D1, comando depois da citação: `` [^'"`;|&)\n]*/y `` → `` [^'"`\n]*/y `` — caso `846-a9`.
- D1, aspa colada na palavra fecha a string: `(?<=[\s=:$]\\?|\s-(?:[a-zA-Z]*m|[SG])\\?)` → vazio — caso `846-a26`.
- D1, aspa igual à de antes do git fecha a string: `if (texto[p] === abre && texto[p - 1] !== "\\") return p;` → vazio — caso `846-a24`.
- D1, aspa tripla admite a simples dentro: `trecho[m.index - 2] === trecho[m.index - 1] ? "" : ` → vazio — caso `846-ctl25`.
- D1, citação que passa do fim da string: `citacao.lastIndex > fimDaString` → `false` — caso `846-a14`.
- D1, string de várias linhas: `(?!\1)[^\\])*\1|` → `(?!\1)[^\\\n])*\1|` — caso `846-a13`.
- D1, lista dentro de outra: `if (!interior[lista.ini]) ` → vazio — caso `846-a6`.
- Custo das listas: `if (!interior[lista.ini])` → `if (!listas.some((o) => o.ini < lista.ini && lista.ini < o.fim))` — caso `846-d2`.
- D2, argumento com outra aspa: `((?:\\\\.|(?!\\2)[^\\\\\\n])*)` → ``([^'\"`\\n]*)`` — caso `846-b18`.
- D2, argumento opaco: `k >= mensagem ? (k === mensagem && k > a ? " " : "_") : ` → vazio — caso `846-b18`.
- D2, opção colada na mensagem: `(k === mensagem && k > a ? " " : "_")` → `"_"` — caso `846-b22`.
- D2, só mensagem é opaca: `TEXTO_COLADO.exec(s.texto);` → `TEXTO_COLADO.exec(s.texto) || [""];` — caso `846-a17`.
- D2, mensagem colada na opção: `TEXTO_COLADO.exec(s.texto);` → `null;` — caso `846-ctl16`.
- D2, mensagem colada no `-m`: `/^(?:-[a-z]*m|--(?:message|grep)=)/` → `/^--(?:message|grep)=/` — caso `846-ctl21`.
- D2, prefixo de string: `[rbfu]{0,2}` → vazio — caso `846-b19`.
- D2, valor em texto: `leitorDeLista(TEXTO_ENTRE_ASPAS + "|" + NOME_OU_CHAMADA)` → `leitorDeLista("NUNCA")` — caso `846-b1`.
- D2, valor em nome: `leitorDeLista(TEXTO_ENTRE_ASPAS + "|" + NOME_OU_CHAMADA)` → `leitorDeLista(TEXTO_ENTRE_ASPAS)` — caso `846-b2`.
- D2, opção depois do argumento: `leitorDeLista(TEXTO_ENTRE_ASPAS);` → `leitorDeLista("NUNCA");` — caso `846-ctl3`.
- D2, parada em valor não textual: `leitorDeLista(TEXTO_ENTRE_ASPAS);` → `LEITOR_ANTES_DO_ARGUMENTO;` — caso `846-ctl11`.
- D2, valor composto: `+ escalar + ")" + FIM_DO_ESCALAR;` → `+ escalar + ")";` — caso `846-b17`.
- D2, chave de comando: `(?!(?:args|argv|arguments)\\b)` → vazio — caso `846-b10`.
- D2, outro git na lista: `if (!primeiro && NOME_GIT.test(s.texto) && ` → `if (false && ` — caso `846-b12`.
- D2, git como argumento da mesma lista: ` && /[[({]/.test(texto.slice(fim, s.ini - 1))` → vazio — caso `846-b14`.
- D2, lista de tuplas: `/[[({]/` → `/[[{]/` — caso `846-b16`.
- D2, valor git: `` (?!['\"`]git(?:\\.exe)?['\"`]) `` → vazio — caso `846-b13`.
- D2, fim do comentário de bloco: ` + (bloco ? 2 : 0)` → vazio — caso `846-a6`.
- D1, escape dentro da citação: `(?:\\[^\n]|(?!\2)[^\\\n]|` → `(?:(?!\2)[^\n]|` — caso `846-ctl26`.
- D1, emenda por barra: `(?:\\{1,2}\2|\\{0,2}(?!\2)(["'])\2\\{0,2}\3)` → `(?:(?!\2)(["'])\2\3)` — caso `846-ctl27`.
- D1, emenda por aspas: `(?:\\{1,2}\2|\\{0,2}(?!\2)(["'])\2\\{0,2}\3)` → `(?:\\{1,2}\2)` — caso `846-ctl28`.
- D1, emenda com barra dobrada: `\\{1,2}\2` → `\\\2` — caso `846-ctl29`.
- D1, citação aberta por aspa escapada: `(?:(?!\\\1)[^\n])*\\\1|(?<!\\)` → `(?!)|(?<!\\)` — caso `846-ctl34`.
- Custo dos comentários abertos na mesma linha: `if (ultima && ultima.de <= de` → `if (false && ultima.de <= de` — caso `846-d5`.
- D1, citação depois de $: `[\s=:$]\\?|` → `[\s=:]\\?|` — caso `846-ctl30`.
- D1, citação depois de dois-pontos: `[\s=:$]\\?|` → `[\s=$]\\?|` — caso `846-ctl32`.
- D1, texto colado no -S: `(?:[a-zA-Z]*m|[SG])` → `(?:[a-zA-Z]*m)` — caso `846-ctl31`.
- D2, comentário depois do valor: `#]|\/[/*]|$))/.source` → `]|$))/.source` — caso `846-ctl7`.
- custo das linhas comentadas: `for (const q of passou) lidos.set(q, achado);` → vazio — caso `846-d3`.
- D3: `(?:[A-Za-z]:|` → `(?:[A-Za-z]|` — caso `846-ctl6`.
- D1, emenda com barra a mais: `(?:\\{1,2}\2|\\{0,2}(?!\2)(["'])\2\\{0,2}\3)` → `(?:\\{1,2}\2|(?!\2)(["'])\2\3)` — caso `846-ctl35`.
- D1, interpolação no comando corrido: `chavesIntactas ? m[0] : m[0].replace(/\{[^{}]*\}/g, (g) => "_" + g.slice(1, -1) + "_")` → `m[0]` — caso `846-a29`.
- D2, chave em argumento de lista: `/[{}();|&]/` → `/[();|&]/` — caso `846-b24`.
- D2, separador na mensagem: `/[{}();|&]/` → `/[{}]/` — caso `846-b25`.
- D2, separador em argumento comum: `/[{}();|&]/` → `/[{}]/` — caso `846-b29`.
- D6, f-string em lista fica com `_`: ` && !/[a-z]['"]$/i.test(trecho.slice(Math.max(0, a - 2), a))` → vazio — caso `846-ctl36`.
- D6, chave intacta em argumento de lista: `comoEsta ? /(?!)/ : ` → vazio — caso `846-b27`.
- D6, leitura intacta em script que roda: `mascaraSoGit(corpo, opcoes.chavesIntactas) : ` → `mascaraSoGit(corpo) : ` — caso `846-a35`.
- D6, leitura intacta em script gravado: `mascarado = mascaraSoGit(corpo, opcoes.chavesIntactas);` → `mascarado = mascaraSoGit(corpo);` — caso `846-b28`.

E com `--arquivo hooks/gate-staging-total.cjs`, na mesma bateria:
- D6, as duas leituras intactas: `mascararCorposDeHeredoc(cmd, intactas), mascararCorposDeHeredoc(cmd, { ...intactas, soGitNoAnalisado: true }),` → vazio — casos `846-a35`, `846-a31`, `846-a32`, `846-a33` e `846-a38`.
- D6, alvo que não resolve encerra a busca: `if (toplevel) return { motivo: m, toplevel, segmento: segs[idx] };` → `if (m) return toplevel ? { motivo: m, toplevel, segmento: segs[idx] } : null;` — caso `846-a36`.
- D6, teto de alvos poupa o diretório da sessão: `raizes.size >= MAX_ALVOS && dir !== cwdDoEvento` → `raizes.size >= MAX_ALVOS` — caso `846-a39`.
- D6, segmento incerto depois de alvo pulado: `if (pulou && doSegmento.incerto) return null;` → vazio — casos `846-ctl40`, `846-ctl41` e `846-ctl42`.
- D6, alvo pulado encerra a busca, a mesma mutação do `846-a36` — casos `846-a40` e `846-a41`.
- D6, `-C` relativo ignora o `cd` da linha: `(pulou && !path.isAbsolute(dir))` → `false` — casos `846-ctl44` e `846-ctl45`.
- D6, `-C` aplicado duas vezes: `doSegmento.cwdDoShell || doSegmento.cwd` → `doSegmento.cwd` — caso `846-a42`.
- D6, `-C` absoluto também espera o `cd`: `(pulou && !path.isAbsolute(dir))` → `pulou` — caso `846-a43`.
- D6, primeiro alvo muda de julgamento: `(pulou && !path.isAbsolute(dir))` → `!path.isAbsolute(dir)` — caso `846-a44`.

Os casos `846-a6` a `846-a8`, `846-b6` a `846-b9` e `846-ctl7`, o terminador do escalar e o teste de lista aninhada entraram depois da primeira entrega do executor, a partir de duas revisões de segurança do diff. Aplicados pela janela principal; precisam D1 e D2, não os mudam.

Os casos `846-ctl8` a `846-ctl12`, `846-a9` a `846-a14`, `846-b10` a `846-b17` e `846-d2` entraram depois da primeira revisão do fluxo, que reprovou com cinco achados. Mudam D1 e D2, com a opção A aprovada pelo Luís em 2026-12-23.

Os casos `846-ctl13` a `846-ctl15`, `846-a15`, `846-a16`, `846-b18` e `846-b19` entraram depois da segunda revisão do fluxo, que reprovou com um achado: mensagem de commit em lista com aspa dentro, ou em f-string, passava e tinha virado barreira. O `846-ctl16`, o `846-a17` e o `846-b20` vieram da revisão de segurança desse commit: só o valor de `-m`, `--message` e `--grep` é tratado como texto.

Os casos `846-ctl17` a `846-ctl22`, `846-a18` a `846-a21` e `846-b21` entraram depois da terceira revisão do fluxo, que reprovou com três achados altos de uma causa só: a máscara pulava o texto da citação sem o deixar lido. Agora a citação só decide onde vai o `;`. Fora das listas, trocar `;` por espaço na máscara nova devolve a máscara da 2.44.2 (400 mil entradas sorteadas, nenhuma diferença).

Os casos `846-ctl26` a `846-ctl33`, `846-a27`, `846-a28`, `846-b23`, `846-d3` e `846-d4` entraram depois da quarta revisão do fluxo, que reprovou com dois achados: mensagem com aspa escapada ou apóstrofo emendado passava e tinha virado barreira, e `'git',a:1 #` repetido numa linha levava 35 s em 128 KB. O comentário saiu do regex e é pulado por `indexOf`, com memória por posição; `'git' #` repetido, que levava 9 s na 2.44.2, cai para menos de 0,2 s. A conferência das mutações, antes da quinta revisão, somou dois casos: `846-ctl34`, porque a mutação da citação aberta por aspa escapada passava pelo `846-ctl9` sem ser pega, e `846-d5`, porque a busca do fim do comentário ainda relia a linha inteira a cada `git` (2 s em 700 KB) e agora reusa a anterior. O `846-d2` ficou com listas menores, para a mutação do custo ser pega com folga.

Os casos `846-a29` a `846-a33`, `846-b24` a `846-b26` e `846-ctl35` entraram depois da quinta revisão do fluxo, que reprovou com três achados. O mais grave: `git add #{path} -A` barrava e tinha passado a sair 0, porque a análise do gate parte o comando no `}`. As chaves e, na mensagem de uma lista, os separadores do shell saem agora como `_`. Nos outros argumentos o separador fica, apontado pela revisão de segurança desse commit: com `shell: true`, o `&&` da lista separa dois comandos (`846-a33`). O segundo (apóstrofo emendado com barras a mais) foi corrigido, e o terceiro (dois comentários em volta de um valor sem aspas) ficou declarado no design. O `846-b25` veio de um sorteio de 8 mil scripts com veredito conhecido, comparado com a 2.44.2.

Os casos `846-a34` a `846-a39`, `846-b27` a `846-b29` e `846-ctl36` a `846-ctl39` entraram depois da sexta revisão do fluxo, que reprovou com quatro achados, dois deles altos e da troca da chave por `_`: o `-A` de `git add -A{x}` sumia, e `git -C {d}` virava um alvo que não existe e encerrava a busca antes do `git add -A` seguinte. A D6 nasce daí, e com ela saíram três exceções da troca (chave com `git` dentro, mensagem com `git` e separador só na mensagem), que a leitura intacta cobre. O sorteio que não os tinha visto aceitava a troca da chave como diferença legítima e respondia a qualquer `-C`; corrigido, ele acusa 331 perdas em 4 mil scripts no código anterior, e no atual 5 em 8 mil, todas da forma da Issue #855.

Os casos `846-a40`, `846-a41` e `846-ctl40` a `846-ctl42` (e o `846-ctl43`, de PowerShell, só na bateria longa) entraram depois da sétima revisão do fluxo, que reprovou com um achado alto: a busca que segue depois de um worktree isolado julgava o grupo ou bloco seguinte no diretório da sessão e barrava trabalho legítimo. A emenda da D6 foi aprovada pelo Luís em 2026-12-24.

Os casos `846-ctl44`, `846-ctl45` e `846-a42` a `846-a44` (e o `846-ctl46`, de PowerShell, só na bateria longa) entraram depois da oitava revisão do fluxo, que reprovou com um achado alto: a mesma busca lia o `-C` relativo a partir da pasta da sessão, e `cd <worktree> && git add -A && git -C . commit -am x` passou a barrar. Em 500 comandos sorteados que só tocam o worktree, o código anterior barrava 164 que a 2.45.3 liberava; o atual, nenhum. A bateria curta passou a rodar o hook na pasta do repositório, como o harness faz: o `846-a44` depende disso.

O `846-a39` guarda o teto de alvos: sem ele, 50 `-C` que não resolvem levavam 14 s, mais que o prazo do hook, e agora levam 2 s.

O `846-d1` cobre um defeito que já existia na 2.44.2, na mesma expressão: 28 comentários `/* */` seguidos levavam 10 s e o tempo dobrava a cada comentário. A sonda de custo do terminador novo o achou. Como o comentário não é mais lido pelo regex, não há mutação que o traga de volta; o caso fica como guarda.

### 2. Versão e CHANGELOG [tipo: docs]
atende: D5
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1
mutacao: n/a
  motivo: número de versão e nota de atualização, sem comportamento.
pronto quando: com a `main` em 2.45.3 (quem integra reconfere no fechamento), os dois `plugin.json` e o badge do `README.md` (URL e `alt`) trazem 2.45.4, e o `CHANGELOG.md` ganha a seção abaixo imediatamente acima da seção mais nova da `main` — provado por `node scripts/conferir-versao.cjs` saindo 0 e por `grep -c "2\.45\.4" .claude-plugin/plugin.json .codex-plugin/plugin.json README.md CHANGELOG.md` dando 1 em cada arquivo.

```markdown
## 2.45.4 — 2026-12-24

O gate de staging lê melhor o git chamado por lista dentro de script Python, Ruby ou JS (#846).

- **Dois comandos na mesma linha.** `s.run(['git','status']); s.run(['git','add','-A'])` passava, porque os dois eram lidos como um só. Agora barra, e também a lista de listas (`[['git','status'],['git','add','-A']]`) e o `&&` dentro da string. Mensagem de commit que cita `git add -A` numa string só continua passando, na mesma linha do `git commit`, também com aspa escapada ou apóstrofo emendado (`'don'\''t'`). Em troca, passa a barrar o `git add -A` citado depois de outro `git` na mesma linha, como já barrava sozinho: num texto, num comentário ou numa mensagem montada por concatenação (`msg + ' (git add -A)'`). A f-string do Python dentro de lista, que não era lida, agora é.
- **Interpolação e pontuação não escondem o que vem depois.** `git add {dir} -A` dentro de um script e `['git','commit','-m','notas; fim','-a']` passavam, porque a chave e o `;` partiam o comando. Agora barram.
- **Alvo que não conta não encerra mais a busca.** Em `git -C pasta_que_nao_existe add -A; git add -A` o gate parava no primeiro, que falha sozinho, e não via o segundo. Agora barra, e também quando o primeiro é num worktree isolado (`git -C <worktree> add -A; git add -A`). O grupo ou bloco depois do worktree, `cd <worktree> && git add -A && (git commit -am x)`, continua passando, e o `git -C .` depois dele também. Depois de dez alvos que não contam, só a pasta da sessão ainda é conferida, e o gate avisa.
- **`cwd: '.'` não é mais caminho.** `spawnSync('git', ['add','a.txt'], {cwd: '.'})` era barrado como `git add .`. O valor de uma opção agora é pulado, e `{cwd: 'x', args: ['add','-A']}`, que passava, barra. Em Ruby sem parênteses (`system 'git', 'add', 'a.txt', chdir: '.'`) ainda barra; com parênteses, passa.
- **Frase que termina em `/git` não é mais o programa.** `print('veja a pasta docs/git', ['add','-A'])` era barrado. Em troca, caminho relativo com espaço (`'meu dir/git'`) deixa de ser reconhecido.
- **Comentários seguidos não travam mais o gate.** Um script com 28 comentários `/* */` em sequência levava 10 s para ser lido, e o tempo dobrava a cada comentário a mais. Também ficou em linha reta o custo de um script com milhares de `git` antes ou dentro de comentários de linha, que levava 9 s ou mais em 128 KB.
```
