# Plano: aviso de gate que chega a quem está na sessão

Design: `docs/rainforest/design/2026-12-23-aviso-gate-visivel.md`.

## O que não pode quebrar

- O veredito e o stderr do despachante continuam iguais, byte a byte, aos dos gates rodados sozinhos.
- O `ferramentas-consulta` sai 0 sempre e só grava no catálogo o que a sonda achou.
- O `gate-mensagem-commit` lê a mensagem de `-F` com caminho relativo, absoluto do Windows e do Linux.

## Tarefas

### 1. Aviso no stdout do despachante [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `hooks/despachante.cjs`, `hooks/testa-despachante.cjs`
depende de: nenhuma
busca:
- repo | rg "additionalContext|systemMessage" hooks | outros hooks já emitem o campo, cada um no próprio processo; no despachante não havia
- repo | rg "TETO" hooks/lib/bytes.cjs | corta por bytes e mora em `lib`, que as cópias do despachante nas baterias não têm
- catalogo | pulado: uma função local no despachante
desfecho: estender
mutacao:
  arquivo: `hooks/despachante.cjs`
  de: `const aviso = codigo === 0 ? avisoEmJson(stderr) : '';`
  para: `const aviso = '';`
  bateria: `node hooks/testa-despachante.cjs`
  timeout: 300000
  fixture: `testa-despachante.cjs, caso "aviso: exit 0 com aviso leva o texto nos dois campos"`
prova: `printf '%s' '{"tool_name":"Bash","cwd":".","tool_input":{"command":"foo-bar-xyz-fake arg"}}' | node hooks/despachante.cjs 2>/dev/null | grep -q '"additionalContext":"\[ferramentas-consulta\]'`
pronto quando: com um gate que avisa e sai 0, o stdout é um JSON com o mesmo texto do stderr em `systemMessage` e `additionalContext` e sem `permissionDecision`; sem aviso, e nos exits 1 e 2, o stdout sai vazio; aviso de 30 mil caracteres sai com menos de 10.000 por campo — provado por `node hooks/testa-despachante.cjs` imprimindo `0 falha(s)` e saindo 0.

### 2. Extração do executável pelos lexers dos gates [tipo: implementar]
atende: D5, D6
arquivos: `hooks/ferramentas-consulta.cjs`, `hooks/testa-ferramentas-consulta.sh`
depende de: nenhuma
busca:
- repo | rg "segmentosComAspas|posicaoDeComando|corpoDeHeredoc" hooks/lib | reaproveito `cwd-efetivo.cjs`, `tokens-comando.cjs` e `heredoc.cjs`
- repo | rg "normalizarMsys" hooks/lib | reaproveito `cwd-efetivo.cjs`
- catalogo | pulado: troca o extrator local pelos lexers que já existem
desfecho: estender
mutacao:
  arquivo: `hooks/ferramentas-consulta.cjs`
  de: `if (DO_SHELL.has(alvo) || funcoes.has(alvo)) continue;`
  para: `if (funcoes.has(alvo)) continue;`
  bateria: `bash hooks/testa-ferramentas-consulta.sh`
  fixture: `testa-ferramentas-consulta.sh, caso "for nao e executavel, o comando de dentro e"`
prova: `printf '%s' '{"tool_name":"Bash","cwd":".","tool_input":{"command":"for f in a b; do nao-existe-abc $f; done"}}' | node hooks/ferramentas-consulta.cjs 2>&1 | grep -q "'nao-existe-abc'"`
pronto quando: `for`, `if`, `$((...))`, `${...}`, função da linha, corpo de heredoc, `case`, caminho relativo e caminho absoluto que existe não geram aviso; o comando inexistente dentro de `for`, `$(...)`, `sudo` e `timeout` gera — provado por `bash hooks/testa-ferramentas-consulta.sh` imprimindo `0 falha(s)` e saindo 0.

### 3. Caminho do Git Bash e aviso único no gate de mensagem [tipo: implementar]
atende: D7
arquivos: `hooks/gate-mensagem-commit.cjs`, `hooks/testa-gate-mensagem-commit.sh`
depende de: nenhuma
busca:
- repo | rg "avisaGitMudo" hooks | reaproveito, com o nome `avisaInativo`
- repo | rg "normalizarMsys" hooks/lib | reaproveito `cwd-efetivo.cjs`
- catalogo | pulado: usa duas funções que o gate já tem à mão
desfecho: estender
mutacao:
  arquivo: `hooks/gate-mensagem-commit.cjs`
  de: `if (!avisouInativo) process.stderr.write(`
  para: `if (true) process.stderr.write(`
  bateria: `bash hooks/testa-gate-mensagem-commit.sh`
  timeout: 300000
  fixture: `testa-gate-mensagem-commit.sh, caso "arquivo do -F ausente -> um aviso so"`
prova: `printf '%s' '{"tool_name":"Bash","cwd":".","tool_input":{"command":"git commit -F nao-existe.txt"}}' | node hooks/gate-mensagem-commit.cjs 2>&1 | grep -c "nao consegui ler" | grep -qx 1`
pronto quando: `-F` com arquivo ausente sai 0 com um aviso só, que diz para gravar o arquivo antes; no Windows, `-F /c/...` com assunto terminado em ponto sai 2 — provado por `bash hooks/testa-gate-mensagem-commit.sh` imprimindo `0 falha(s)` e saindo 0.

### 4. Documentação e versão [tipo: docs]
atende: D1, D5, D7
arquivos: `README.md`, `skills/rainforest-mind/references/regra-14.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3
mutacao: n/a
  motivo: documentação e número de versão, sem comportamento a inverter
prova: `node scripts/conferir-versao.cjs`
pronto quando: o README e a regra 14 dizem que o aviso de gate aparece na tela e chega ao Claude, e a versão é o PATCH seguinte ao da `main` nos dois manifestos, no selo do README e no CHANGELOG — provado por `node scripts/conferir-versao.cjs` e `bash scripts/testa-versao.sh` saindo 0.
