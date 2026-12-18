# Plano: gates do PreToolUse só nas ferramentas que examinam (#811, P2 e P3)

Design: `docs/rainforest/design/2026-12-18-gates-matcher.md`

## O que não pode quebrar

- Toda ferramenta que um gate examina hoje continua casando o `matcher` dele: Bash, PowerShell, Write, Edit, MultiEdit e NotebookEdit, conforme a D1.
- `bash hooks/testa-config.sh` sai com 0 falhas. O caso "os oito gates sem matcher" passa a fixar zero gates sem matcher.
- `node hooks/testa-portaria-portoes.cjs` sai com 0 falhas. Ele lê o `matcher` da portaria, que não muda.

## Tarefas

### 1. Matcher por gate e bateria de orçamento [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `hooks/hooks.json`, `hooks/testa-gates-matcher.cjs`, `hooks/testa-config.sh`
depende de: nenhuma
busca:
- repo | rg "matcher" hooks/testa-*.cjs hooks/testa-*.sh | hooks/testa-portaria-portoes.cjs:413 lê o matcher como `^(?:m)$`, e a bateria nova lê igual; hooks/testa-config.sh:251 conta os gates sem matcher
- catalogo | listar --raiz hooks | nenhuma bateria conta processos por ferramenta; testa-gates-matcher.cjs é nova
desfecho: estender
mutacao:
  arquivo: `hooks/hooks.json`
  de: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit"`
  para: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit"`
  bateria: `node hooks/testa-gates-matcher.cjs`
  fixture: `testa-gates-matcher.cjs, caso "gate-worktree casa NotebookEdit"`
prova: `node hooks/testa-gates-matcher.cjs`
pronto quando: `node hooks/testa-gates-matcher.cjs` imprime `0 falha(s)` e sai 0. Na base, a bateria não existe, e a prova sai diferente de 0.

**Forma do `hooks/hooks.json`.** O bloco sem `matcher` do `PreToolUse` dá lugar a cinco blocos, no começo da lista e nesta ordem, cada um com os gates na ordem de hoje:
1. `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit"`: `gate-worktree.cjs`.
2. `"matcher": "Bash|PowerShell"`: `gate-staging-total.cjs`, `gate-verificador-staged.cjs`, `gate-mensagem-commit.cjs` e `gate-fechar-issue.cjs`.
3. `"matcher": "Bash"`: `gate-git-verificacao.cjs`.
4. `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit"`: `gate-publicacao-destino.cjs`.
5. `"matcher": "Write|Edit|MultiEdit|NotebookEdit"`: `gate-repo-alheio.cjs`.

São cinco blocos. O `gate-git-verificacao` fica num bloco próprio, separado do bloco `Bash` que já existe e que o `hooks/testa-config.sh` fixa como o bloco do `ferramentas-consulta`. Os outros blocos do `PreToolUse` não mudam.

**`hooks/testa-gates-matcher.cjs`.** É um node puro: lê `hooks/hooks.json` e imprime `ok   <caso>` ou `FALHA <caso> — <detalhe>`. Uma função `processos(ferramenta)` devolve os comandos dos hooks do `PreToolUse` cujo `matcher` casa `new RegExp('^(?:' + matcher + ')$')`, e bloco sem `matcher` casa tudo. Os casos:

- **Teto por ferramenta.** Um caso `teto <ferramenta>: <n>` para cada par, em que `processos(f).length` tem de ser menor ou igual ao teto:

  | Ferramenta | Teto |
  |---|---|
  | `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite` | 0 |
  | `mcp__x__y` | 0 |
  | `Bash` | 14 |
  | `PowerShell` | 8 |
  | `Write`, `Edit`, `MultiEdit` | 4 |
  | `NotebookEdit` | 3 |
  | `Task`, `Agent` | 3 |

- **Direção.** Um caso `<gate> casa <ferramenta>` para cada ferramenta que o gate examina, conforme a tabela da D1. O caso confere que o comando do gate está em `processos(ferramenta)`. Para o `gate-worktree`, o caso de `NotebookEdit` se chama exatamente `gate-worktree casa NotebookEdit`.
- **Segurança do corte.** Para cada um dos 8 gates e cada ferramenta de `Read`, `Grep`, `mcp__x__y` e `Task`:
  - o gate roda por `spawnSync(process.execPath, [<gate>], { input, windowsHide: true, timeout: 30000 })`;
  - o payload é `{"hook_event_name":"PreToolUse","tool_name":<f>,"tool_input":{"file_path":<arquivo do repo tmp>,"command":"git add -A","pattern":"x"},"cwd":<repo tmp>,"agent_id":"a1","agent_type":"x","session_id":"s1"}`;
  - o repo tmp nasce por `fs.mkdtempSync` e `git init`, e o `RFM_ROOT` aponta para uma pasta vazia;
  - o caso `<gate> ignora <f>` passa com exit 0 e stdout vazio.
  - **Por que este caso existe:** ele prova que tirar a ferramenta do `matcher` não muda o que o gate decide.

A bateria imprime `<n> ok, <m> falha(s)` e sai 1 se houver falha.

**`hooks/testa-config.sh`.** O caso "os oito gates sem matcher" passa a esperar `0`. O texto do `ok` vira `nenhum gate do PreToolUse sem matcher (#811)`, e o do `FALHA` vira `gates sem matcher: $OUTROS, esperava 0`. O comentário acima ganha uma linha sobre a #811.

**Mutações adicionais**, rodadas por `node scripts/conferir-mutacao.cjs --arquivo hooks/hooks.json --bateria "node hooks/testa-gates-matcher.cjs"`:
- No bloco do `gate-repo-alheio`, `"matcher": "Write|Edit|MultiEdit|NotebookEdit"` → `"matcher": "Write|Edit|MultiEdit"`. Fica vermelho o caso `gate-repo-alheio casa NotebookEdit`. O `--de` leva o trecho até o nome do gate, porque o bloco do `aviso-fluxo` tem o mesmo `matcher`.
- `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit"` → `"matcher": ".*"`. Fica vermelho o caso `teto Read: 0`.

### 2. Versão, CHANGELOG e documentação [tipo: docs]
atende: D5
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`, `docs/runtime-e-orcamento.md`
depende de: 1
mutacao: n/a
  motivo: número de versão e texto, sem comportamento.
pronto quando: os dois `plugin.json` e o badge do `README.md` trazem a versão MINOR seguinte à da `main` no momento do fechamento, lida de `origin/main:.claude-plugin/plugin.json` depois de `git fetch`. O `CHANGELOG.md` abre com ela e diz que os 8 gates passaram a disparar só nas ferramentas que examinam, e que uma leitura deixou de subir processo do plugin. O `docs/runtime-e-orcamento.md` ganha uma linha com o teto da bateria. Provado por `node scripts/conferir-versao.cjs` saindo 0.
