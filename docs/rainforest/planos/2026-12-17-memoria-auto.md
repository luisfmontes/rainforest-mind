# Plano: memória do subagente chega no modo automático (#810)

Design: `docs/rainforest/design/2026-12-17-memoria-auto.md`

## O que não pode quebrar

- Fora do modo automático, o `PreToolUse` do `Agent` devolve o mesmo `updatedInput` de hoje: `node hooks/testa-memoria-assunto-agente.cjs` segue verde sem edição em nenhum caso existente.
- `Contexto: cego` cala o hook nos dois modos: nem `updatedInput`, nem entrada na fila.
- Nenhum ramo do hook sai com exit ≠ 0 nem escreve no stdout algo que não seja o JSON do evento (D7).
- A escada (`escada-subagente.cjs`) e o `forma-gates.cjs` continuam registrados no `SubagentStart`, e `node hooks/testa-escada-subagente.sh`, `node hooks/testa-forma-gates.cjs` e `bash hooks/testa-titulo-sessao-registro.sh` seguem verdes.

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
pronto quando: com o payload real do `PreToolUse` do `Agent` em modo automático (campos `session_id`, `prompt_id`, `permission_mode: "auto"`, `tool_input` com `description`, `prompt`, `subagent_type`, `model`, e `tool_use_id`, sonda de 17/12) seguido do payload real do `SubagentStart` da mesma sessão (`session_id`, `prompt_id`, `agent_id`, `agent_type`, `transcript_path`, `cwd`), o `PreToolUse` sai 0 com stdout vazio e o `SubagentStart` sai 0 com `{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":...}}` contendo `## Memória do assunto` e a linha `Memória de outro assunto:` — provado por `node hooks/testa-memoria-assunto-auto.cjs` imprimindo `0 falha(s)`, com os casos nomeados abaixo, e por `node hooks/testa-memoria-assunto-agente.cjs` imprimindo `0 falha(s)` sem caso editado.

Forma do código a nascer (a mutação depende dela): no `executar()`, depois do teste de `Contexto: cego` e antes de montar os blocos, uma linha só `const modoAuto = payload.permission_mode === 'auto';`. O ramo `SubagentStart` é decidido por `payload.hook_event_name === 'SubagentStart'` antes da checagem de `tool_name`. Nenhum caso de teste lê o texto do fonte.

Casos que a bateria nova tem (cada um roda o hook como processo filho, sandbox com `RFM_ROOT` e `TMP`/`TEMP` próprios, banco do `criarSchema` real como na bateria irmã):
- auto: `PreToolUse` sai sem `updatedInput` (stdout vazio, exit 0) e grava uma entrada na fila em `<tmp>/rainforest-fila-subagente/<session_id>/`.
- auto + `SubagentStart` com o mesmo `prompt_id` e `agent_type` igual ao `subagent_type`: entrega o bloco por `additionalContext` e a fila fica vazia (consumo único).
- segundo `SubagentStart` com a mesma chave depois do consumo: stdout vazio.
- `subagent_type` ausente no `PreToolUse` casa com `agent_type: "general-purpose"` (D4).
- `prompt_id` diferente ou tipo diferente: não entrega (stdout vazio) e a entrada continua na fila.
- sem `prompt_id` nos dois lados: casa só pelo tipo (D4).
- duas entradas da mesma chave: o primeiro `SubagentStart` leva a mais antiga (D4, D6).
- entrada com `mtime` de 11 minutos atrás: não entrega e é apagada (D5).
- `Contexto: cego` em modo auto: nada na fila.
- modo `default` (e `permission_mode` ausente): `updatedInput` como hoje, nada na fila (D1).
- `session_id` fora de `^[A-Za-z0-9_-]+$` no `SubagentStart` e na gravação: sai 0 calado e nada fora da pasta da fila (D7).
- pasta da fila impossível de criar (um arquivo comum no lugar da pasta `rainforest-fila-subagente`): `PreToolUse` sai 0 calado (D7).
- `hooks.json`: o `SubagentStart` registra `memoria-assunto-agente.cjs` uma vez, sem matcher e com `timeout`, e a escada e o `forma-gates` seguem lá (D3).

Contornos que a bateria fecha: reivindicação por `rename` (dois consumidores não entregam a mesma entrada: o caso de consumo único cobre), entrada parcial (gravação por temporário fora do padrão `*.json` e `rename`), entrada velha de outro despacho (D5).

### 2. Versão 2.34.0 e documentação [tipo: docs]
atende: D8
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `README.en.md`, `CHANGELOG.md`, `hooks/memoria-assunto-agente.cjs`
depende de: 1
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter; a coerência se mede pelo conferir-versao e pela leitura contra o design.
pronto quando: com a branch no estado entregue, `node scripts/conferir-versao.cjs` sai 0 com 2.34.0 nos dois `plugin.json`, no badge do README e no topo do CHANGELOG; a entrada do CHANGELOG e o parágrafo do README (pt e en) dizem que no modo automático a memória vai pelo `SubagentStart` e não pelo prompt, citam o limite de D6 e a validade de 10 minutos de D5; e o cabeçalho do hook deixa de afirmar "nao escreve arquivo nenhum" — provado por `node scripts/conferir-versao.cjs` e por `grep -n "nao escreve arquivo nenhum" hooks/memoria-assunto-agente.cjs` sem saída.
