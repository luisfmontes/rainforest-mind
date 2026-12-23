# Plano: leitura de git em lista separa comandos, pula opção e não lê frase como caminho (#846)

Design: `docs/rainforest/design/2026-12-23-lista-git-separada.md`

## O que não pode quebrar

- Os 17 casos `737-*` de `node hooks/testa-lista-git.cjs`, sem mudar nome, entrada nem exit esperado.
- `bash hooks/testa-gate-staging-total.sh` termina com `0 falha(s)` (de 220 a 290 s; roda uma vez, na integração, com timeout de 600 s).
- `node hooks/testa-heredoc-classes.cjs` e `node hooks/testa-heredoc-custo.cjs` (cerca de 90 s) saem 0.
- O texto mascarado conserva o comprimento e as quebras de linha do original.

## Tarefas

### 1. Separar comandos, pular opção escalar e exigir raiz no caminho com espaço [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `hooks/lib/heredoc.cjs`, `hooks/testa-lista-git.cjs`, `hooks/testa-gate-staging-total.sh`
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
pronto quando: com o payload `PreToolUse` do `Bash` num repositório git com arquivo sujo, `node hooks/gate-staging-total.cjs` sai 2 nos casos `846-a*`, `846-b*` e `846-c*` e 0 nos `846-ctl*` — provado por `node hooks/testa-lista-git.cjs` imprimindo `45 ok, 0 falha(s)`. A `prova:` imprime `28` depois da tarefa. Quem integra, e não quem implementa, roda uma por vez `bash hooks/testa-gate-staging-total.sh` (timeout de 600 s), `node hooks/testa-heredoc-classes.cjs` e `node hooks/testa-heredoc-custo.cjs` (timeout de 300 s), todas terminando em `0 falha(s)` ou exit 0.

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
```

No cabeçalho do mesmo arquivo, troque `Bateria curta das quatro formas da #801 (design 2026-12-18-lista-git): script de outra linguagem` por `Bateria curta da leitura de git em lista (#801, #846): script de outra linguagem`, e `tem os mesmos sete casos; esta existe` por `espelha estes casos, menos o 846-d1, de custo; esta existe`.

Rode `node hooks/testa-lista-git.cjs` antes de mexer no código: tem de sair 1 com `23 ok, 13 falha(s)`.

**Passo 2 — código.** Em `hooks/lib/heredoc.cjs`, quatro edições. Fora elas e a frase do docblock indicada no fim deste passo, nada muda no arquivo; `NOME_GIT` fica como está.

Em `trechosDeListaGit`, a linha `const re` (D3) passa a ser, com o comentário acima dela:

```js
  // #846 D3: caminho com espaco so conta se comeca por raiz (unidade, barra, ponto, til, variavel);
  // sem isso a frase "veja a pasta docs/git" virava o programa git.
  const re = /(['"`])((?:(?:[A-Za-z]:|[\\/.~$%{#])[^'"`\n]*[\\/]|[^\s'"`]*[\\/])?git(?:\.exe)?)\1/gi;
```

Na mesma função, a linha `const seguinte` (D2) passa a ser, com o comentário acima dela e depois do comentário da #801 D3 que já está lá:

```js
  // #846 D2: `chave: valor` com valor escalar (cwd: '.', cwd: dir, cwd: path.join(a, b)) e opcao e sai
  // inteira; com lista, objeto ou valor composto (args: 'add -A'.split(' ')), so a chave sai e o valor
  // continua lido: escalar e o que tem virgula ou fechamento logo depois, pulados espaco e comentario. As duas
  // alternativas de chave se excluem, e o comentario de bloco so casa de um jeito: com sobreposicao, o regex
  // recuava em tempo exponencial (28 comentarios seguidos levavam 10 s).
  const seguinte = /^(?:[\s,[\](){}]|\/\*(?:[^*]|\*(?!\/))*\*\/|#[^\n]*(?=\n|$)|\/\/[^\n]*(?=\n|$)|\w+\s*:(?!\s*(?:'[^'"`\n]*'|"[^'"`\n]*"|`[^'"`\n]*`|[\w$.]+(?:\([^()\n]*\)|(?![\w$.(]))(?!\s*:))(?=(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|(?:\/\/|#)[^\n]*(?![^\n]))*(?:[,)}\]]|$)))|\w+\s*:\s*(?:'[^'"`\n]*'|"[^'"`\n]*"|`[^'"`\n]*`|[\w$.]+(?:\([^()\n]*\)|(?![\w$.(]))(?!\s*:))(?=(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|(?:\/\/|#)[^\n]*(?![^\n]))*(?:[,)}\]]|$)))*(['"`])([^'"`\n]*)\1/;
```

Em `mascaraSoGit` (D1), dentro do `while`, logo depois do `for` que copia o trecho:

```js
    // #846 D1: o que encerra o trecho vira `;`. Em branco, dois comandos da mesma linha viravam um so.
    const depois = m.index + m[0].length;
    if (depois < trecho.length && trecho[depois] !== "\n") chars[depois] = ";";
```

Na mesma função, no laço das listas, logo depois do `for` que apaga o intervalo e antes do que escreve os conteúdos:

```js
    // #846 D1: abertura e fechamento nunca sao conteudo. Lista que comeca dentro de outra nao separa: o `;`
    // partiria a de fora.
    const dentro = listas.some((o) => o.ini < lista.ini && lista.ini < o.fim);
    if (!dentro) chars[lista.ini] = chars[lista.fim - 1] = ";";
```

Para isso a lista de trechos vira variável, e o cabeçalho do laço passa a ser:

```js
  const listas = trechosDeListaGit(trecho);
  for (const lista of listas) {
```

No docblock de `mascaraSoGit`, troque ` * para a analise ler um comando so. Comprimento preservado;` por estas linhas, mantendo o que vem depois:

```js
 * para a analise ler um comando so. As pontas do intervalo e o caractere que encerra um
 * trecho corrido viram `;`, para dois comandos da mesma linha nao virarem um (#846).
 * Comprimento preservado;
```

Rode `node hooks/testa-lista-git.cjs`: tem de sair 0 com `45 ok, 0 falha(s)`.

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
```

Mutações adicionais, rodadas na integração por `node scripts/conferir-mutacao.cjs --arquivo hooks/lib/heredoc.cjs --bateria "node hooks/testa-lista-git.cjs"` (cada uma deixa vermelho o caso nomeado):
- D1, trecho corrido: `chars[depois] = ";"` → `chars[depois] = " "` — caso `846-a3`.
- D2: `|\w+\s*:\s*(?:'` → `|NUNCA\w+\s*:\s*(?:'` — caso `846-b1`.
- D3: `(?:[A-Za-z]:|` → `(?:[A-Za-z]|` — caso `846-ctl6`.
- D2, valor composto: `(?:[,)}\]]|$)))|\w+` → `(?:[,)}\]]|$|)))|\w+` — caso `846-b7`.
- Custo do comentário de bloco: `|\/\*(?:[^*]|\*(?!\/))*\*\/|#` → `|\/\*[\s\S]*?\*\/|#` — caso `846-d1`, que estoura o teto de 20 s do caso.
- D1, lista dentro de outra: `if (!dentro) ` → vazio — casos `846-a6` e `846-a7`.

Os casos `846-a6` a `846-a8`, `846-b6` a `846-b9` e `846-ctl7`, o terminador do escalar e o teste de lista aninhada entraram depois da primeira entrega do executor, a partir de duas revisões de segurança do diff. Aplicados pela janela principal; precisam D1 e D2, não os mudam.

O `846-d1` cobre um defeito que já existia na 2.44.2, na mesma expressão: 28 comentários `/* */` seguidos levavam 10 s e o tempo dobrava a cada comentário. A sonda de custo do terminador novo o achou.

### 2. Versão e CHANGELOG [tipo: docs]
atende: D5
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1
mutacao: n/a
  motivo: número de versão e nota de atualização, sem comportamento.
pronto quando: com a `main` em 2.44.2 (quem integra reconfere no fechamento), os dois `plugin.json` e o badge do `README.md` (URL e `alt`) trazem 2.44.3, e o `CHANGELOG.md` ganha a seção abaixo imediatamente acima de `## 2.44.2 — 2026-12-22` — provado por `node scripts/conferir-versao.cjs` saindo 0 e por `grep -c "2\.44\.3" .claude-plugin/plugin.json .codex-plugin/plugin.json README.md CHANGELOG.md` dando 1 em cada arquivo.

```markdown
## 2.44.3 — 2026-12-23

O gate de staging lê melhor o git chamado por lista dentro de script Python, Ruby ou JS (#846).

- **Dois comandos na mesma linha.** `s.run(['git','status']); s.run(['git','add','-A'])` passava, porque os dois eram lidos como um só. Agora barra, e também quando o `&&` está dentro da string.
- **`cwd: '.'` não é mais caminho.** `spawnSync('git', ['add','a.txt'], {cwd: '.'})` era barrado como `git add .`. O valor de uma opção agora é pulado, e `{cwd: 'x', args: ['add','-A']}`, que passava, barra.
- **Frase que termina em `/git` não é mais o programa.** `print('veja a pasta docs/git', ['add','-A'])` era barrado. Em troca, caminho relativo com espaço (`'meu dir/git'`) deixa de ser reconhecido.
- **Comentários seguidos não travam mais o gate.** Um script com 28 comentários `/* */` em sequência levava 10 s para ser lido, e o tempo dobrava a cada comentário a mais.
```
