# Plano: o gate de mensagem avisa quando só o `git diff` falha

Design: `docs/rainforest/design/2026-12-23-gate-diff-mudo.md`.

## O que não pode quebrar

- `gitDeHook` devolve `null` em toda falha, e quem não passa `aoFalhar` não vê diferença.
- Fora de repositório o gate sai com 0 e stderr vazio.
- O aviso de quando o git inteiro não responde (`git nao respondeu para`) continua com o mesmo texto.

## Tarefas

### 1. Aviso com o motivo da falha [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `hooks/lib/resolver-executavel.cjs`, `hooks/gate-mensagem-commit.cjs`, `hooks/testa-gate-mensagem-commit.sh`
depende de: nenhuma
busca:
- repo | rg "aoFalhar" hooks scripts | nada; a opção é nova
- repo | rg "acharGitAcima" hooks | reaproveito hooks/lib/caminho-real.cjs:29
- catalogo | pulado: só acrescenta uma opção a `gitDeHook` e uma função local de aviso ao gate
desfecho: estender
mutacao:
  arquivo: `hooks/gate-mensagem-commit.cjs`
  de: `} else if (fs.existsSync(cwdDoRepo) && acharGitAcima(cwdDoRepo)) {`
  para: `} else if (false) {`
  bateria: `bash hooks/testa-gate-mensagem-commit.sh`
  fixture: `testa-gate-mensagem-commit.sh, caso "indice corrompido -> exit 0 com aviso"`
prova: `H="$PWD/hooks/gate-mensagem-commit.cjs"; D=$(mktemp -d) && git init -q "$D" && printf lixo > "$D/.git/index" && cd "$D" && printf '%s' '{"tool_name":"Bash","tool_input":{"command":"git commit -m Assunto"}}' | node "$H" 2>&1 | grep -q "nao consegui medir o stage de"`
pronto quando: num repositório com 4 arquivos em stage, `git commit -m "Assunto valido"` dá exit 2; com o `.git/index` trocado por lixo, o mesmo comando dá exit 0 e o stderr traz uma vez só `nao consegui medir o stage de` e `etapa diff, status 128`; com o `.git/config` inválido, idem com `etapa config`; com filtro de nome fora do UTF-8, o aviso diz isso; sem git no PATH, sai uma vez `git nao respondeu para`; fora de repositório o stderr sai vazio — provado por `bash hooks/testa-gate-mensagem-commit.sh` imprimindo `0 falha(s)` e saindo 0.

### 2. Documentação e versão [tipo: docs]
atende: D1
arquivos: `README.md`, `docs/travas-mecanicas.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1
mutacao: n/a
  motivo: documentação e número de versão, sem comportamento a inverter
prova: `node scripts/conferir-versao.cjs`
pronto quando: a linha do gate no README e em `docs/travas-mecanicas.md` diz que a falha do `git diff` libera com aviso, a versão é o PATCH seguinte ao da `main` nos dois manifestos, no selo do README e no CHANGELOG — provado por `node scripts/conferir-versao.cjs` e `bash scripts/testa-versao.sh` saindo 0.
