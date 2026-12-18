# Plano: memória do subagente chega no modo automático (#810)

Design: `docs/rainforest/design/2026-12-17-memoria-auto.md`

## O que não pode quebrar

- Fora do modo automático, o `PreToolUse` do `Agent` devolve o mesmo `updatedInput` de hoje: `node hooks/testa-memoria-assunto-agente.cjs` segue imprimindo `0 falha(s)` sem edição em nenhum caso existente.
- `Contexto: cego` cala o hook nos dois modos: nem `updatedInput`, nem entrada na fila.
- Nenhum ramo do hook sai com exit ≠ 0 nem escreve no stdout algo que não seja o JSON do evento (D7).
- A escada e o `forma-gates.cjs` continuam registrados no `SubagentStart`: `bash hooks/testa-escada-subagente.sh` termina com `falhou: 0`, `node hooks/testa-forma-gates.cjs` com `0 falha(s)` e `bash hooks/testa-titulo-sessao-registro.sh` sai 0.

## Tarefas

### 1. Ramo auto com fila e entrega no SubagentStart [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6, D7
arquivos: `hooks/memoria-assunto-agente.cjs`, `hooks/hooks.json`, `hooks/testa-memoria-assunto-auto.cjs`
depende de: nenhuma
busca:
- repo | rg "renameSync|tmpdir\(\)" hooks | escrita atômica por temporário e rename em hooks/lib/ledger-fluxos.cjs, hooks/lib/projetos.cjs e hooks/portaria.cjs; nenhuma fila com reivindicação
- catalogo | listar --raiz hooks | escreverAtomico de hooks/lib/ledger-fluxos.cjs:146 não é exportado; o padrão (temporário ao lado + renameSync) se repete no hook, sem fila equivalente
desfecho: estender
mutacao:
  arquivo: `hooks/memoria-assunto-agente.cjs`
  de: `const modoAuto = payload.permission_mode === 'auto';`
  para: `const modoAuto = false;`
  bateria: `node hooks/testa-memoria-assunto-auto.cjs`
  fixture: `testa-memoria-assunto-auto.cjs, caso "auto: PreToolUse sai sem updatedInput e grava uma entrada na fila"`
prova: `node hooks/testa-memoria-assunto-auto.cjs`
pronto quando: com o payload real do `PreToolUse` do `Agent` em modo automático (campos `session_id`, `prompt_id`, `permission_mode: "auto"`, `tool_input` com `description`, `prompt`, `subagent_type`, `model`, e `tool_use_id`, sonda de 17/12) seguido do payload real do `SubagentStart` da mesma sessão (`session_id`, `prompt_id`, `agent_id`, `agent_type`, `transcript_path`, `cwd`), o `PreToolUse` sai 0 com stdout vazio e o `SubagentStart` sai 0 com stdout exatamente `{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":<texto>}}`, onde o texto contém `## Memória do assunto` e a linha `Memória de outro assunto:` — provado por `node hooks/testa-memoria-assunto-auto.cjs` imprimindo `0 falha(s)`, com os casos nomeados abaixo, e por `node hooks/testa-memoria-assunto-agente.cjs` imprimindo `0 falha(s)` sem caso editado.

Forma do código (a mutação depende dela; nenhum caso de teste lê o texto do fonte):

- `executar()`, nesta ordem: lê o payload; se `payload.hook_event_name === 'SubagentStart'`, devolve `entregarNoSubagentStart(payload)`; senão segue o caminho de hoje sem mudança de ordem (`tool_name`, prompt, `session_id`, `Contexto: cego`, blocos, `blocos.length === 0` devolve `''`). Logo depois desse retorno, uma linha só: `const modoAuto = payload.permission_mode === 'auto';`. Com `modoAuto`, grava `blocos.join('\n\n')` na fila e devolve `''`; sem, segue o `updatedInput` de hoje. Entrada vazia nunca é gravada.
- Constantes: `VALIDADE_FILA_MS = 10 * 60 * 1000` (D5) e `TIPO_PADRAO = 'general-purpose'` (D4). O tipo no `PreToolUse` é `tool_input.subagent_type`; no `SubagentStart`, `agent_type`; vazio ou ausente vale `TIPO_PADRAO`.
- Pasta: `path.join(os.tmpdir(), 'rainforest-fila-subagente', session_id)`, criada com `mkdirSync(..., { recursive: true })`. O `session_id` já passou por `^[A-Za-z0-9_-]+$` antes de chegar aqui, nos dois eventos.
- Nome da entrada: `<Date.now() com 15 dígitos, zeros à esquerda>-<process.pid>-<6 caracteres aleatórios base36>.json`. O `prompt_id` e o tipo não entram no nome. Conteúdo: `{"prompt_id": <string ou null>, "tipo": <string>, "bloco": <string>}`. Grava em `.<nome>.tmp` na mesma pasta e faz `renameSync` para `<nome>.json`.
- Chave (D4): casa quando `tipo` é igual e, se as duas pontas têm `prompt_id`, ele é igual. Se uma das pontas não tem `prompt_id`, casa só pelo tipo.
- `tirarDaFila(sessao, promptId, tipo)`: lista os `*.json` da pasta em ordem alfabética do nome (a ordem cronológica, pelo prefixo). Para cada um: se `Date.now() - mtimeMs > VALIDADE_FILA_MS`, apaga e passa ao próximo, seja qual for a chave (D5). Se não casa, passa. Se casa, `renameSync(arq, arq + '.' + process.pid + '.reivindicada')`; se o rename falha, outro processo levou e passa ao próximo; se dá certo, lê o `bloco`, apaga o reivindicado e devolve o bloco. Sem entrada, devolve `''`. Reivindicado de processo morto não é recolhido (fica no tmp do sistema, sem `.json`, e nunca mais é lido).
- `entregarNoSubagentStart(payload)`: valida o `session_id` (fora do padrão devolve `''`), tira da fila e, com bloco, devolve `JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: bloco } })`.
- Toda exceção sai pelo `try/catch` que já existe no fim do arquivo: stdout vazio, exit 0 (D7).
- `hooks/hooks.json`: terceiro item do array `hooks` do grupo existente do `SubagentStart`, depois do `forma-gates`, com `"command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/memoria-assunto-agente.cjs\""` e `"timeout": 5`.
- O comentário de cabeçalho do hook é da tarefa 2; a tarefa 1 não o edita. `scripts/tempos-baterias.json` não é tocado (bateria sem peso entra pela mediana no repartir).

Casos que a bateria nova tem (cada um roda o hook como processo filho, `windowsHide: true`, sandbox com `RFM_ROOT` próprio e `TMP`, `TEMP` e `TMPDIR` apontando para uma pasta do sandbox, banco do `criarSchema` real com o mesmo corpus da bateria irmã):
- auto: `PreToolUse` sai sem `updatedInput` (stdout vazio, exit 0) e grava uma entrada na fila.
- auto + `SubagentStart` com o mesmo `prompt_id` e `agent_type` igual ao `subagent_type`: entrega o bloco, o objeto tem só `hookEventName` e `additionalContext`, e a pasta fica vazia (consumo único).
- segundo `SubagentStart` com a mesma chave depois do consumo: stdout vazio.
- `subagent_type` ausente no `PreToolUse` casa com `agent_type: "general-purpose"` (D4).
- `prompt_id` diferente ou tipo diferente: não entrega e a entrada continua na fila.
- sem `prompt_id` nos dois lados: casa só pelo tipo (D4).
- duas entradas da mesma chave: o primeiro `SubagentStart` leva a mais antiga (D4, D6).
- entrada com `mtime` de 11 minutos atrás: não entrega e é apagada (D5).
- entrada velha de outra chave ao lado de uma nova da chave pedida: entrega a nova e apaga a velha (D5).
- `Contexto: cego` em modo auto: nada na fila.
- modo `default` e `permission_mode` ausente: `updatedInput` como hoje, nada na fila (D1).
- `session_id` fora do padrão nos dois eventos: sai 0 calado e nada fora da pasta da fila (D7).
- pasta da fila impossível de criar (um arquivo comum no lugar da pasta `rainforest-fila-subagente`): os dois eventos saem 0 calados (D7).
- `hooks.json`: o `SubagentStart` registra `memoria-assunto-agente.cjs` uma vez, sem matcher e com `timeout`, e a escada e o `forma-gates` seguem lá (D3).

Contornos que a bateria fecha: consumo duplo (caso de consumo único), entrada parcial (gravação por `.tmp` e rename), entrada velha de outro despacho (D5). A prova de que o harness entrega o `additionalContext` ao subagente e de que `agent_type` vem igual ao `subagent_type` é a tarefa 3.

### 2. Versão 2.34.0 e documentação [tipo: docs]
atende: D8
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `README.en.md`, `CHANGELOG.md`, `hooks/memoria-assunto-agente.cjs`, `docs/runtime-e-orcamento.md`
depende de: 1
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter; a coerência se mede por grep e pela leitura contra o design.
pronto quando: com a branch no estado entregue: os dois `plugin.json` e o badge do `README.md` dizem `2.34.0` e não `2.33.2`; o `CHANGELOG.md` abre com `## 2.34.0 — 2026-12-17`, no padrão das entradas 2.33.x (frase de resumo e marcadores), dizendo que no modo automático a memória vai ao subagente pelo `SubagentStart` e não pelo briefing, com a validade de 10 minutos (D5) e o limite de despachos paralelos do mesmo tipo (D6); na linha **Subagente** da tabela `### Memória pelo assunto: três canais` do `README.md` e na linha **Subagent** de `### Memory by subject: three channels` do `README.en.md` entra a mesma informação, e o parágrafo seguinte deixa de dizer que os hooks só gravam a lista de ids (agora há também a fila em `os.tmpdir()`); o cabeçalho do hook descreve o ramo auto e deixa de afirmar "nao escreve arquivo nenhum" — provado por `grep -c "2.34.0" .claude-plugin/plugin.json .codex-plugin/plugin.json README.md` com 1 em cada, `grep -c "2.33.2" .claude-plugin/plugin.json .codex-plugin/plugin.json` com 0 em cada, `head -14 CHANGELOG.md | grep -c "^## 2.34.0 — 2026-12-17"` com 1, `grep -c "SubagentStart" README.md README.en.md` maior que antes da tarefa, e `grep -n "nao escreve arquivo nenhum" hooks/memoria-assunto-agente.cjs` sem saída.

### 3. Sonda real em modo automático [tipo: pesquisar]
atende: D2, D3
arquivos: nenhum versionado; sandbox numa pasta `sonda-810` do scratchpad da sessão
depende de: 1
mutacao: n/a
  motivo: a sonda mede o harness real, não código desta branch; a mutação do ramo auto está na tarefa 1.
pronto quando: com `claude -p --model haiku --permission-mode auto --plugin-dir <worktree>` e o plugin instalado desligado para a rodada (`--settings` com `enabledPlugins` `"rainforest-mind@rainforest-mind": false`), `RFM_ROOT` de sandbox com cópia do banco, pedindo um despacho de `Agent` cujo subagente responde com a linha que começa por `Memória de outro assunto:` que recebeu, a rodada sai 0, sem `auto_mode_unchecked`, e a resposta contém a linha — provado pela saída do comando colada no verificar. Depois da sonda, o processo `memoria.cjs manutencao` órfão da sandbox é procurado pelo PID gravado no banco e encerrado, e a sandbox é apagada.
