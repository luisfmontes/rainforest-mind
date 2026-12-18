# Plano: abertura fora de repo git e aviso de revisão só para quem mantém (#793, itens 1 e 3)

Design: `docs/rainforest/design/2026-12-18-abertura-fora-git.md`

## O que não pode quebrar

- Dentro de repo git, a abertura sai byte a byte igual à de hoje (`montarContexto` sem `foraDeGit`, ou com `false`).
- A linha da #565 no bloco de dependências continua saindo fora de repo (`hooks/testa-contexto-sessao.sh`, casos `#565`).
- `node hooks/testa-mod-abertura.cjs` continua encontrando `Elaboração inteira das regras 16, 12, 11, 17` quando roda dentro do repo.

## Tarefas

### 1. Regra 11 em uma linha fora de git, e aviso de revisão só no repo do plugin [tipo: implementar]
atende: D1, D2, D3, D4, D5
arquivos: `hooks/lib/contexto-sessao.cjs`, `hooks/foco-session-start.cjs`, `hooks/testa-abertura-fora-git.cjs`
depende de: nenhuma
busca:
- repo | rg "semRegrasDeFoco|dentroDeRepoGit|não é revisada" hooks | semRegrasDeFoco em hooks/lib/contexto-sessao.cjs:236 é o molde do filtro por número; dentroDeRepoGit em hooks/foco-session-start.cjs:330 é a medição que a D3 reaproveita; o aviso mora em hooks/foco-session-start.cjs:261
- catalogo | listar --raiz hooks | reaproveito dentroDeRepoGit e INICIO_REGRA de hooks/lib/contexto-sessao.cjs; ehRepoDoPlugin e avisoDeRevisao são novas
desfecho: estender
mutacao:
  arquivo: `hooks/lib/contexto-sessao.cjs`
  de: `if (o.foraDeGit) regrasTexto = regra11ForaDeGit(regrasTexto);`
  para: `if (false) regrasTexto = regra11ForaDeGit(regrasTexto);`
  bateria: `node hooks/testa-abertura-fora-git.cjs`
  fixture: `testa-abertura-fora-git.cjs, caso "fora de git: núcleo da 11 vira a linha da D1"`
prova: `node hooks/testa-abertura-fora-git.cjs`
pronto quando: `node hooks/testa-abertura-fora-git.cjs` imprime `0 falha(s)` e sai 0. A bateria cobre a função pura e o hook real. Com `CLAUDE_PROJECT_DIR` numa pasta temporária fora de git, o `additionalContext` de `node hooks/foco-session-start.cjs` traz a linha da D1, não traz `**11. Worktree: isolado` e traz `**10.`. Dentro do worktree do repo, ele traz `**11. Worktree: isolado`. Na base, a bateria não existe, e a prova sai diferente de 0.

Forma do código (as mutações dependem dela):
- **Em `hooks/lib/contexto-sessao.cjs`:**
  - Entra a constante `LINHA_REGRA_11_FORA_DE_GIT`, com o texto da D1.
  - Entra `function regra11ForaDeGit(regrasTexto)`, no molde de `semRegrasDeFoco`. Ela parte o texto em `INICIO_REGRA` e troca o bloco que casa `/^\*\*11\./` pela constante.
  - Em `montarContexto`, o `regrasTexto` vira `let`, e logo depois de calculado entra a linha `if (o.foraDeGit) regrasTexto = regra11ForaDeGit(regrasTexto);`.
  - `inteiras` passa a filtrar `e.n !== 11` quando `o.foraDeGit`.
- **`function avisoDeRevisao(skillText, agora, mantenedor)`:**
  - Devolve `''` se `!mantenedor`, com a linha `if (!mantenedor) return '';`.
  - Senão, devolve o mesmo texto de hoje quando a data de `Última revisão:` tem mais de 60 dias, e `''` nos outros casos.
- **`function ehRepoDoPlugin(dir)`:**
  - Sobe de `dir` até a raiz do disco. Em cada nível, lê `.claude-plugin/plugin.json` e devolve `true` se o `name` do manifesto for `rainforest-mind`, com a comparação `=== 'rainforest-mind'`.
  - Erro de leitura ou de parse conta como `false`, e a subida continua.
- As três funções e a constante entram no `module.exports`.
- **Em `hooks/foco-session-start.cjs`:**
  - O `revisao` passa a sair de `avisoDeRevisao(skill, Date.now(), ehRepoDoPlugin(process.env.CLAUDE_PROJECT_DIR || process.cwd()))`.
  - Em `doConsoleLog`, `const foraDeGit = !dentroDeRepoGit(...)` é medido uma vez. Ele serve à linha da #565 e entra no `montarContexto` como `foraDeGit`.

`hooks/testa-abertura-fora-git.cjs` é um node puro, com `spawnSync` e `windowsHide: true`. As pastas temporárias saem de `fs.mkdtempSync(os.tmpdir())` e são apagadas num `finally`. Os casos:
- **Função pura:**
  - `fora de git: núcleo da 11 vira a linha da D1`: `montarContexto` com o `SKILL.md` real e `foraDeGit: true` contém a constante e não contém `**11. Worktree: isolado`.
  - `fora de git: regra 10 fica`: contém `**10. Agentes baratos`.
  - `fora de git no mod: elaboração da 11 sai`: com `destino: 'mod'`, `tetosMod` vazio e `elaboracoes` de 12 e 11 (textos `# R12 marca` e `# R11 marca`), não contém `R11 marca`, contém `R12 marca` e traz `Elaboração inteira das regras 12`.
  - `dentro de git: igual a sem o parâmetro`: a saída com `foraDeGit: false` é idêntica à saída sem o campo.
- **`avisoDeRevisao`:**
  - `revisão vencida no repo do plugin avisa`: skill com data 200 dias antes de `agora` e `mantenedor` `true` contém `não é revisada há`.
  - `revisão vencida fora do repo do plugin cala`: com `mantenedor` `false`, sai `''`.
  - `revisão em dia não avisa`: com data 10 dias antes e `mantenedor` `true`, sai `''`.
- **`ehRepoDoPlugin`:**
  - `manifesto rainforest-mind é o repo do plugin`: o temporário com `.claude-plugin/plugin.json` `{"name":"rainforest-mind"}` dá `true`.
  - `subpasta do repo do plugin também é`: a subpasta `a/b` do mesmo temporário dá `true`.
  - `manifesto de outro plugin não é`: com `{"name":"outro"}`, dá `false`.
  - `pasta sem manifesto não é`: dá `false`.
- **Hook real:** roda com `RFM_ROOT` numa pasta vazia, `CLAUDE_CONFIG_DIR` numa pasta com `settings.json` `{}`, `RFM_SETTINGS_PATH` apontando para ele e `WHATSAPP_API_BASE_URL` removido do env.
  - `hook fora de git traz a linha da D1`: com `CLAUDE_PROJECT_DIR` no temporário sem git, depois de confirmar por `git -C <dir> rev-parse` que ele está fora de repo, ou pular o caso dizendo por quê.
  - `hook dentro de git traz a 11 inteira`: com `CLAUDE_PROJECT_DIR` no toplevel do worktree.

Imprime `<n> ok, <m> falha(s)` e sai 1 com falha.

Mutações adicionais, rodadas na integração por `node scripts/conferir-mutacao.cjs --arquivo hooks/lib/contexto-sessao.cjs --bateria "node hooks/testa-abertura-fora-git.cjs"`:
- **D5:** `if (!mantenedor) return '';` → `if (false) return '';`. Fica vermelho o caso `revisão vencida fora do repo do plugin cala`.
- **D4:** `=== 'rainforest-mind'` → `!== undefined`. Fica vermelho o caso `manifesto de outro plugin não é`.

### 2. Documentação, versão e CHANGELOG [tipo: docs]
atende: D6
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `README.en.md`, `CHANGELOG.md`, `docs/runtime-e-orcamento.md`
depende de: 1
mutacao: n/a
  motivo: número de versão e texto, sem comportamento.
pronto quando: os dois `plugin.json` e o badge do `README.md` trazem a versão MINOR seguinte à da `main`, lida de `origin/main:.claude-plugin/plugin.json` depois de `git fetch`. O `CHANGELOG.md` abre com ela e diz as duas mudanças da abertura. `docs/runtime-e-orcamento.md:78` passa a dizer que o aviso de 60 dias só sai no repositório do plugin. Provado por `node scripts/conferir-versao.cjs` saindo 0 e por `grep -c` da versão nova dando 1 em `CHANGELOG.md` e em `.claude-plugin/plugin.json`.
