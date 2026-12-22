# Plano: o orquestrador é barrado uma vez quando não despacha

Design: `docs/rainforest/design/2026-12-22-trava-orquestrador.md`

## O que não pode quebrar

- Os casos que já existem em `hooks/testa-aviso-orquestrador.cjs` passam sem edição: a contagem e o que zera não mudam.
- `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite` e MCP continuam com zero hooks de `PreToolUse` (`hooks/testa-gates-matcher.cjs`), e nenhum bloco de `PreToolUse` fica sem `matcher` (`hooks/testa-config.sh`).
- O gate nunca recusa em subagente nem em erro, e nunca deixa a sessão sem saída: no pior caso são 5 recusas por dezena de chamadas (com limite menor que 10, metade do limite).
- `skills/rainforest-mind/references/regra-10.md` fica abaixo de 11500 B (hoje 10573 B). O núcleo em `skills/rainforest-mind/SKILL.md` não é tocado.

Modelo de ameaça e parada (D12): hábito, não adversário. Contornar por despacho trivial é aceito e não vira caso de teste. Pedido de recusa repetida ou de julgar o conteúdo da tarefa volta ao `brainstorm`.

## Tarefas

### 1. Chave de config `orquestrador-trava` [tipo: implementar]
atende: D9
arquivos: `hooks/lib/config.cjs`, `hooks/testa-config.sh`, `skills/setup/SKILL.md`
depende de: nenhuma
busca:
- catalogo | pulado: só acrescenta uma entrada ao objeto CHAVES, sem criar função
desfecho: estender
mutacao:
  arquivo: `hooks/lib/config.cjs`
  de: `'orquestrador-trava': { tipo: 'boolean', padrao: true,`
  para: `'orquestrador-trava': { tipo: 'boolean', padrao: false,`
  bateria: `bash hooks/testa-config.sh`
  fixture: `testa-config.sh, caso "(e) orquestrador-trava padrao ligada"`
prova: `node -e "process.exit(require('./hooks/lib/config.cjs').CHAVES['orquestrador-trava']?0:1)"`
pronto quando: com `.rainforest/config.json` do projeto trazendo `{"orquestrador-trava":false}`, `resolverConfig` devolve `false` com origem `projeto`, e sem o arquivo devolve `true` com origem `padrao` — provado por `bash hooks/testa-config.sh` imprimindo `ok` nas duas linhas novas e saindo 0, e por `node scripts/conferir-setup.cjs` imprimindo `ok: 56 chaves conferidas (catalogo e SKILL.md)` (eram 55).

Forma:

- `hooks/lib/config.cjs`: logo depois da entrada `'orquestrador-contexto-tokens': { ... },` e antes do comentário `// CODEX COMO RUNTIME`, acrescente esta linha única:
  `  'orquestrador-trava': { tipo: 'boolean', padrao: true, descricao: 'recusa uma vez o comando de terminal da janela principal que passou das chamadas seguidas sem despachar agente; desligada, sobra só o aviso', entrevista: null },`
- Nas descrições de `orquestrador-chamadas` e `orquestrador-contexto-tokens`, troque o final `0 desliga o aviso` por `0 desliga o aviso e a trava`. Nada mais nelas muda.
- `skills/setup/SKILL.md`: na linha de `orquestrador-chamadas`, troque `é avisada; padrão 10, `0` desliga` por `é avisada e barrada uma vez; padrão 10, `0` desliga os dois`; na de `orquestrador-contexto-tokens`, troque `esse aviso vale; padrão 120000, `0` desliga` por `o aviso e a trava valem; padrão 120000, `0` desliga os dois` (crases simples no arquivo). Logo depois da linha de `orquestrador-contexto-tokens`, acrescente:
  `` | `orquestrador-trava` | — | recusa uma vez o comando de terminal da janela principal que passou dessas chamadas sem despachar agente; desligada, sobra só o aviso | ``
- `hooks/testa-config.sh`: logo depois da linha `igual "(e) orquestrador-contexto-tokens zero vale" ...`, acrescente:

```
igual "(e) orquestrador-trava padrao ligada" "true padrao" "$(chave16 '{}' orquestrador-trava)"
igual "(e) orquestrador-trava desligada no projeto vale" "false projeto" "$(chave16 '{"orquestrador-trava":false}' orquestrador-trava)"
```

### 2. Contagem em módulo próprio, e o aviso que cala depois da recusa [tipo: implementar]
atende: D5, D6, D7, D8
arquivos: `hooks/lib/sequencia-orquestrador.cjs`, `hooks/aviso-orquestrador.cjs`, `hooks/testa-sequencia-orquestrador.cjs`, `hooks/testa-aviso-orquestrador.cjs`
depende de: nenhuma
busca:
- repo | rg "medirSequencia" hooks scripts | só hooks/aviso-orquestrador.cjs, de onde a função sai
- catalogo | listar --raiz hooks | reaproveito medirSequencia de hooks/aviso-orquestrador.cjs:68, movida para o módulo
- doc | https://code.claude.com/docs/en/hooks | o transcrito é gravado de forma assíncrona e pode não trazer ainda as mensagens mais recentes do turno; PreToolUse recebe tool_use_id
desfecho: estender
mutacao:
  arquivo: `hooks/lib/sequencia-orquestrador.cjs`
  de: `chamadas: vistas.size - (vistas.has(idIgnorado) ? 1 : 0)`
  para: `chamadas: vistas.size`
  bateria: `node hooks/testa-sequencia-orquestrador.cjs`
  fixture: `testa-sequencia-orquestrador.cjs, caso "mensagem em curso com dois comandos paralelos é descontada pelo primeiro e pelo segundo id"`
prova: `node hooks/testa-sequencia-orquestrador.cjs`
pronto quando: com um transcrito no formato do Claude Code (uma linha por bloco, `message.id` repetido) de 10 mensagens com `tool_use` mais a mensagem em curso, `medirSequencia(caminho, { ignorarToolUse: <id do bloco em curso> })` devolve `chamadas: 10`, com ou sem a mensagem em curso gravada, e `recusou: true` só quando há um `tool_result` de erro com a marca — provado por `node hooks/testa-sequencia-orquestrador.cjs` e `node hooks/testa-aviso-orquestrador.cjs`, os dois imprimindo `0 falha(s)` e saindo 0.

Forma:

- **`hooks/lib/sequencia-orquestrador.cjs`** (novo, CommonJS, sem marca `@categoria`, como os outros de `hooks/lib/`). Mova para ele, sem reescrever: `CHUNK`, `MAX_BYTES`, `ehPedidoDoUsuario`, `ehPedidoNaFila`, `blocosDe`, `despachaAgente`, `medirSequencia` e o `require` de `promptDoUso` (o caminho passa a ser `path.join(__dirname, '..', '..', 'scripts', 'lib', 'uso-contexto.cjs')`). Exporta `{ MARCA_RECUSA, ehRecusa, medirSequencia }`.
- `const MARCA_RECUSA = 'trava do orquestrador:';`
- `ehRecusa(reg, marca = MARCA_RECUSA)`: verdadeiro quando `reg.type === 'user'`, `reg.isSidechain !== true` e algum bloco de `reg.message.content` (array) tem `type === 'tool_result'`, `is_error === true` e texto cujos primeiros 500 caracteres incluem `marca`. O texto do bloco é `content` quando é string, ou a junção dos `.text` quando é array de blocos `text`. Conteúdo ausente ou de outro tipo: falso, sem lançar.
- `medirSequencia(caminho, { ignorarToolUse } = {})` devolve `{ chamadas, uso, recusou, truncado }`. Em relação à atual:
  - `let recusou = false; let idIgnorado = null;` no topo. Em `trataLinha`, depois do teste de pedido do usuário, `if (ehRecusa(reg)) recusou = true;`.
  - No ramo do assistente, antes do teste de `despachaAgente`: se `ignorarToolUse` é string e algum bloco `tool_use` da linha tem `id === ignorarToolUse`, `idIgnorado` recebe o id da MENSAGEM (a variável `id` que já existe ali, `reg.message.id || reg.uuid`), não o do bloco.
  - Os dois `return` finais viram um só objeto, montado por uma função interna `const fecha = (truncado) => ({ chamadas: vistas.size - (vistas.has(idIgnorado) ? 1 : 0), uso, recusou, truncado });`. Ponto de zerar achado: `fecha(false)`. Fim do laço: `return fecha(pos > 0);` como última instrução DENTRO do `try`, logo depois do `while` (`pos` é declarado ali e não existe depois do `finally`); o `return` que hoje fica depois do `finally` sai. O valor é `pos > 0` porque `pos > 0` quer dizer que parou no limite de bytes.
  - O desconto é feito no fim, e não durante a leitura, porque os blocos da mesma mensagem ocupam várias linhas e o do payload pode vir antes ou depois dos irmãos.
  - `uso` continua sendo o da mensagem mais recente, inclusive a em curso.
- **`hooks/aviso-orquestrador.cjs`**: passa a usar `const { MARCA_RECUSA, medirSequencia } = require(path.join(__dirname, 'lib', 'sequencia-orquestrador.cjs'));` e perde o que foi movido, inclusive o `require` de `promptDoUso`. A chamada vira `const { chamadas, uso, recusou } = medirSequencia(payload.transcript_path);`. Depois da condição que já decide se avisa, acrescente: `if (chamadas === limite + 1 && (recusou || JSON.stringify(payload.tool_calls || '').includes(MARCA_RECUSA))) process.exit(0);`. No comentário do topo, acrescente uma linha: o primeiro aviso cala quando `hooks/gate-orquestrador.cjs` já recusou na sequência (D8 do design 2026-12-22-trava-orquestrador).
- **`hooks/testa-sequencia-orquestrador.cjs`** (novo): mesma forma de `checa`/`assert`/caixa temporária de `hooks/testa-aviso-orquestrador.cjs` (copie os ajudantes de montar linha), chamando o módulo direto. Termina com `console.log(`${ok} ok, ${falhas} falha(s)`)` e exit 1 se houver falha. Casos:
  1. `dez mensagens sem ignorar contam dez`.
  2. `mensagem em curso ausente do transcrito: conta dez` (`ignorarToolUse` com id que não está no arquivo).
  3. `mensagem em curso com dois comandos paralelos é descontada pelo primeiro e pelo segundo id`: 10 mensagens mais uma em curso com dois `tool_use` `Bash` em linhas separadas; o resultado é 10 com o id do primeiro e com o do segundo.
  4. `mensagem em curso que também despacha Agent zera`: dá 0.
  5. `recusa real do harness é reconhecida`: a linha da fixture abaixo, dentro da sequência, dá `recusou: true`.
  6. `a mesma recusa antes do último pedido do usuário não conta`: `recusou: false`.
  7. `tool_result sem is_error com a marca não é recusa` e 8. `is_error sem a marca não é recusa`.
  9. `recusa com content em array de texto é reconhecida`.
  10. `marca depois dos 500 primeiros caracteres não é recusa`.
  11. `arquivo de mais de 4 MiB sem ponto de zerar devolve truncado`, e o mesmo com um pedido do usuário no fim devolve `truncado: false`.
  12. Controle positivo com dado real, `real: recusa de outro gate`: nos 30 `.jsonl` mais recentes de `~/.claude/projects/*/` (respeite `CLAUDE_CONFIG_DIR`), procure linhas `user` com `isSidechain !== true` e um bloco `tool_result` com `is_error === true`, texto começando em `PreToolUse:` e `BLOQUEADO` nos primeiros 500 caracteres; achando ao menos uma, `ehRecusa(reg, 'BLOQUEADO')` tem de ser verdadeiro para a primeira. Sem nenhuma, imprime `real: pulada, 0 recusas` e não conta como ok. Nunca imprima o conteúdo da linha.
- Fixture da recusa (envelope copiado de um transcrito real de 22/12/2026, com a mensagem deste gate):

```
{"isSidechain":false,"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"PreToolUse:Bash hook error: [node \"C:\\Users\\X\\.claude\\plugins\\cache\\rainforest-mind\\rainforest-mind\\2.43.0/hooks/gate-orquestrador.cjs\"]: trava do orquestrador: 10 chamadas seguidas sem despachar agente, com 126 mil tokens de contexto.","is_error":true,"tool_use_id":"toolu_x"}]}}
```

  Grave-a no teste com `JSON.stringify` de um objeto, não como texto com barras escapadas à mão.
- **`hooks/testa-aviso-orquestrador.cjs`**: não edite caso existente. Antes do caso `registro em hooks.json`, acrescente: `recusa do gate na sequência cala o aviso da 11ª chamada` (11 chamadas, com a linha de recusa depois da última: nada); `recusa só no payload cala o aviso da 11ª chamada` (`tool_calls` com `tool_response` contendo a marca: nada); `depois da recusa, o aviso da 21ª chamada continua` (21 chamadas com a recusa no meio: aviso com `21 chamadas seguidas`).

### 3. Gate `gate-orquestrador.cjs`, com bateria, registro e contagens [tipo: implementar]
atende: D1, D3, D4, D6, D7, D9, D10, D11, D12
arquivos: `hooks/gate-orquestrador.cjs`, `hooks/testa-gate-orquestrador.cjs`, `hooks/hooks.json`, `hooks/testa-gates-matcher.cjs`, `hooks/testa-titulo-sessao-registro.sh`, `scripts/testa-conferir-categoria.sh`, `hooks/testa-gate-worktree.sh`, `scripts/testa-setup-entrevista.sh`
depende de: 1, 2
busca:
- repo | rg "sequencia-orquestrador|orquestrador-chamadas" hooks | a contagem e as chaves já existem; nenhum gate usa histórico da sessão
- catalogo | listar --raiz hooks | nada equivalente; o gate só junta medirSequencia, resolverConfig e a forma dos gates irmãos
- doc | https://code.claude.com/docs/en/hooks | PreToolUse com exit 2 nega a chamada e o modelo vê o stderr como motivo; PostToolBatch com exit 2 encerra o laço
desfecho: compor
mutacao:
  arquivo: `hooks/gate-orquestrador.cjs`
  de: `!recusou && !truncado`
  para: `!truncado`
  bateria: `node hooks/testa-gate-orquestrador.cjs`
  fixture: `testa-gate-orquestrador.cjs, caso "repetir a chamada depois da recusa passa"`
prova: `node hooks/testa-gate-orquestrador.cjs`
pronto quando: com o payload de `PreToolUse` que o harness manda (`session_id`, `transcript_path`, `cwd`, `hook_event_name`, `tool_name`, `tool_input`, `tool_use_id`) e um transcrito com 10 mensagens de ferramenta desde o último pedido e 126 mil tokens de contexto, o hook sai 2 com o texto da D10 no stderr e stdout vazio; com a linha dessa recusa gravada no transcrito, a chamada seguinte sai 0 sem escrever nada — provado por `node hooks/testa-gate-orquestrador.cjs` imprimindo `0 falha(s)`, `node hooks/testa-gates-matcher.cjs` saindo 0, `bash hooks/testa-titulo-sessao-registro.sh` saindo 0, `bash scripts/testa-conferir-categoria.sh` saindo 0 com `conta as 73 pecas`, e `node scripts/conferir-caixas.cjs --base origin/main` saindo 0. O que a pessoa e o modelo precisam ler na recusa é: por que parou, para qual agente mandar cada tipo de trabalho, e que repetir passa; a bateria falha se um dos três sumir.

Forma:

- **`hooks/gate-orquestrador.cjs`** (novo): `#!/usr/bin/env node`, segunda linha `// @categoria: guia`, comentário com quatro partes: o que nega; `Protege contra:` o hábito de a janela principal trabalhar sozinha; `Não protege contra:` despacho trivial, repetição sem pensar e sequência só de leitura; `Design: docs/rainforest/design/2026-12-22-trava-orquestrador.md`. Requires: `const fs = require('node:fs'); const path = require('node:path'); const { resolverConfig } = require(path.join(__dirname, 'lib', 'config.cjs')); const { MARCA_RECUSA, medirSequencia } = require(path.join(__dirname, 'lib', 'sequencia-orquestrador.cjs'));`. Ordem do `main()`, tudo dentro de `try { main(); } catch { process.exit(0); }`:
  1. lê o stdin e faz `JSON.parse`; vazio ou inválido, exit 0;
  2. exit 0 se `tool_name` não é `Bash` nem `PowerShell`; se o payload tem a chave `agent_id` (presença, não valor); se `process.env.RAINFOREST_GATE_OFF`; se `tool_use_id`, `transcript_path` ou `cwd` não são strings não vazias; se o transcrito não existe;
  3. `const valores = resolverConfig({ projeto: payload.cwd }).valores;` `limite` é `valores['orquestrador-chamadas']` e `limiar` é `valores['orquestrador-contexto-tokens']`, com 10 e 120000 quando `undefined`. Exit 0 se `valores['orquestrador-trava'] === false`, ou se `orquestrador-chamadas` ou `orquestrador-contexto-tokens` não é inteiro ou é 0;
  4. `const { chamadas, uso, recusou, truncado } = medirSequencia(payload.transcript_path, { ignorarToolUse: payload.tool_use_id });`
  5. `const recusa = !recusou && !truncado && uso !== null && uso >= limiar && chamadas >= limite && (chamadas - limite) % limite < janela;`, com `const janela = Math.min(5, Math.floor(limite / 2));` (com limite 10 dá 5; com 5 dá 2; com 1 dá 0 e o gate nunca recusa);
  6. se `recusa`, `fs.writeSync(2, mensagem + '\n'); process.exit(2);`. Senão exit 0. O `process.exit` dentro do `try` não é capturado; não o troque por exceção.
- Mensagem, uma linha, começando pela constante `MARCA_RECUSA` do módulo: `${MARCA_RECUSA} ${chamadas} chamadas seguidas sem despachar agente, com ${Math.round(uso / 1000)} mil tokens de contexto. Se ainda falta trabalho que pede umas 8 chamadas, despache agora: leitura e busca para o Explore, execução mecânica para o rainforest-mind:executor. Se falta pouco, ou se o trabalho depende desta conversa, repita a chamada: ela passa. Esta recusa acontece uma vez por sequência; a chave orquestrador-trava desliga.`
- **`hooks/hooks.json`**: no bloco de `PreToolUse` com `"matcher": "Bash|PowerShell"` que termina em `gate-matar-por-nome.cjs`, acrescente ao fim da lista `hooks` a entrada `{ "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/gate-orquestrador.cjs\"", "timeout": 5 }`, na mesma indentação das vizinhas. Nada mais muda no arquivo.
- **`hooks/testa-gate-orquestrador.cjs`** (novo): leia `hooks/testa-aviso-orquestrador.cjs` (molde: caixa temporária, `RFM_ROOT` e os ajudantes `assist`, `toolUse`, `resultado`, `humano`, `lote`, `agente`, `transcrito`, `pastaComConfig`; copie-os) e `hooks/testa-sequencia-orquestrador.cjs`, de onde copia o objeto da linha de recusa. Os dois já existem na base desta tarefa e não são editados. O envelope da linha é `{ isSidechain: false, type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'PreToolUse:Bash hook error: [node "..."]: ' + <stderr real que o gate acabou de escrever>, is_error: true, tool_use_id: <id recusado> }] } }`. Roda o hook real em processo filho (`spawnSync(process.execPath, ...)`, `windowsHide: true`, `RFM_ROOT` na caixa, sem `RAINFOREST_GATE_OFF` no ambiente). Nenhum caso lê o texto do fonte. Use 126000 de contexto e `tool_input: { command: 'ls' }`. Casos que recusam (exit 2, stdout vazio, stderr começando em `trava do orquestrador:`):
  - `décima primeira chamada é recusada, com a mensagem em curso ausente` e `... com a mensagem em curso gravada`; o stderr traz `10 chamadas seguidas`, `126 mil tokens`, `Explore`, `rainforest-mind:executor`, `repita a chamada: ela passa` e `orquestrador-trava`;
  - `PowerShell também é recusado`;
  - `dois comandos paralelos na mensagem em curso: os dois ids são recusados`;
  - `contexto que só passa do limiar na 21ª chamada ainda recusa` (20 mensagens antes);
  - `despacho rearma: recusa, Agent e mais dez chamadas recusa de novo`;
  - `tool_result que só cita a marca, sem is_error, não conta como recusa`: com ele no meio da sequência, a chamada seguinte ainda é recusada;
  - `limite 4: com 4 e 5 mensagens antes recusa` (`orquestrador-chamadas: 4` no projeto).
  Casos que passam (exit 0, stdout e stderr vazios):
  - `repetir a chamada depois da recusa passa` (10 mensagens, a mensagem recusada, a linha de recusa da fixture da tarefa 2, e uma nova chamada em curso);
  - `décima chamada passa` (9 mensagens antes); `contexto 119999 passa`;
  - `limite 4: com 6 mensagens antes passa`, e `limite 1 nunca recusa`;
  - `sem a marca, a recusa para na janela`: 15 mensagens antes, sem linha de recusa, passa; com 14, recusa;
  - `pedido novo do usuário zera`; `Agent em paralelo com o comando na mensagem em curso passa`;
  - `subagente passa` (`agent_id: ''`); `Read passa mesmo com a sequência cheia`; `sem tool_use_id passa`; `transcrito ausente passa`; `stdin vazio e stdin que não é JSON passam`; `RAINFOREST_GATE_OFF=1 passa`;
  - `orquestrador-trava false passa`; `orquestrador-chamadas 0 passa`; `orquestrador-contexto-tokens 0 passa`;
  - `transcrito de mais de 4 MiB sem ponto de zerar passa`: nesta ordem no arquivo, pedido do usuário, mais de 4 MiB de linhas de enchimento sem `tool_use` e, no fim, 10 mensagens de ferramenta. A cauda lida tem 10 chamadas, e só `truncado` segura a recusa.
  - Seção `real`, como na bateria do aviso: os 3 transcritos mais recentes, com `tool_name: 'Bash'`, `tool_use_id: 'toolu_teste'` e `cwd` na caixa temporária; exige exit 0 ou 2, stdout vazio, e stderr vazio quando 0. Sem transcritos, `real: pulada, 0 transcritos`.
- **`hooks/testa-gates-matcher.cjs`**: em `TETOS`, `Bash: 14` vira `Bash: 15` e `PowerShell: 8` vira `PowerShell: 9`. Em `EXAMINA`, acrescente `'gate-orquestrador.cjs': SHELL,`. No comentário do topo, acrescente: `// 2026-12-22 (trava-orquestrador, D4): Bash 14 -> 15 e PowerShell 8 -> 9 com gate-orquestrador.cjs; leitura e busca seguem em 0.`. O laço "ignora" manda `agent_id`, então para este gate ele não prova nada; o controle é o caso `Read passa mesmo com a sequência cheia` da bateria própria.
- **`hooks/testa-gate-worktree.sh` e `scripts/testa-setup-entrevista.sh`** (emenda da integração): as duas copiam `hooks/lib` inteiro sem `scripts/lib`, e o `conferir-caixas` acusa o require do módulo da tarefa 2. Nenhuma carrega o módulo; cada uma ganha uma linha `# caixa-sem: scripts/lib/uso-contexto.cjs — <motivo>` antes do `cp`.
- **`hooks/testa-titulo-sessao-registro.sh`**: `"PreToolUse":19` vira `"PreToolUse":20`, com a linha de comentário antes do `if`: `# Em 2026-12-22 (trava-orquestrador): PreToolUse 19 -> 20 com hooks/gate-orquestrador.cjs (matcher Bash|PowerShell, no fim do grupo).`
- **`scripts/testa-conferir-categoria.sh`**: 72 vira 73 e 28 guia vira 29 no título da seção 1, na linha `conta as 72 pecas`, no `if`, na mensagem de ok e na de falha. No histórico do topo, depois da linha `72 e 41 sensor desde 2026-12-21`, acrescente `#      73 e 29 guia desde 2026-12-22: entrou hooks/gate-orquestrador.cjs, hook de PreToolUse (recusa uma vez, antes do ato) — guia.`

### 4. Descrições dos cinco agentes [tipo: configurar]
atende: D2, D13
arquivos: `agents/executor.md`, `agents/revisor.md`, `agents/tester.md`, `agents/depurador.md`, `agents/documentador.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto do frontmatter que só o modelo lê; não há comportamento do repo a inverter
pronto quando: com os cinco arquivos lidos como o Claude Code lê (frontmatter YAML), cada `description` é igual, caractere por caractere, ao texto da D13 do design, e as outras linhas não mudam — provado por `git diff --numstat HEAD -- agents`, rodado antes do commit, com 5 linhas `1 1`, e por `grep -c "Use proativamente" agents/executor.md agents/revisor.md agents/tester.md agents/depurador.md agents/documentador.md` dando 1 em cada.

Forma: troque a linha 3 inteira de cada arquivo por esta, sem mudar mais nada (o `executor` vai entre aspas duplas porque tem dois-pontos seguido de espaço, que quebra YAML sem aspas):

`agents/executor.md`:

```
description: "Executa trabalho mecânico já decidido: implementar, editar, configurar, rodar comandos e colher a saída. Use proativamente, sem esperar pedido, sempre que a tarefa for passar de umas 8 chamadas ou de 3.000 tokens. Haiku, com o método de trabalho do rainforest-mind embutido."
```

`agents/revisor.md`:

```
description: Revisa código, diff, plano ou entrega de outro agente contra o artefato real. Use proativamente logo depois de uma entrega e antes de integrar, sem esperar pedido. Sonnet, com o método de revisão do rainforest-mind embutido.
```

`agents/tester.md`:

```
description: Escreve os testes que faltam numa entrega e tenta quebrá-la exercitando o comportamento real. Use proativamente depois de código novo sem teste e antes de integrar. Sonnet, com o método de teste do rainforest-mind embutido.
```

`agents/depurador.md`:

```
description: Investiga a causa do que está quebrado, falha, dá erro, ficou lento ou intermitente, ou não reproduz. Use proativamente ao topar com o defeito, sempre antes de propor conserto. Ao despachá-lo, despache junto o diagnóstico cego de skills/depurar/references/diagnostico-cego.md, porque ele não tem Agent. Sonnet, executa a skill depurar do rainforest-mind.
```

`agents/documentador.md`:

```
description: Atualiza README, comentário ou doc de referência a partir do diff real. Use proativamente depois de uma entrega de código que mudou o que a doc descreve — nunca para descrever comportamento de memória. Haiku, do rainforest-mind.
```

### 5. Documentação e versão 2.43.0 [tipo: docs]
atende: D1, D4, D8, D9, D14
arquivos: `docs/travas-mecanicas.md`, `README.md`, `skills/rainforest-mind/references/regra-10.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 3, 4
mutacao: n/a
  motivo: documentação e número de versão, sem comportamento a inverter
pronto quando: com o texto lido ao lado de `hooks/gate-orquestrador.cjs`, os números da doc são os do código (10 chamadas, 120 mil tokens, uma vez por sequência, `Bash` e `PowerShell`, chave `orquestrador-trava`) e nenhum trecho ainda diz que o orquestrador só recebe aviso — provado por `node scripts/conferir-versao.cjs` saindo 0, `node scripts/conferir-indice-referencias.cjs` saindo 0, `wc -c skills/rainforest-mind/references/regra-10.md` abaixo de 11500.

Forma:

- **`regra-10.md`**, parágrafo `**Quando despachar — 8 chamadas.**`: troque `e avisa, sem barrar, quando a janela principal passa` por `e avisa quando a janela principal passa`. Depois da frase que termina em `repete a cada 10 chamadas.`, insira: `No mesmo ponto, o `hooks/gate-orquestrador.cjs` (`PreToolUse` em `Bash` e `PowerShell`) recusa uma vez o comando e pede a decisão: despachar, ou repetir a chamada, que passa. Recusa não é pergunta ao usuário: quem decide é a janela.` (crases simples no arquivo). Troque `ajustam os dois números, e `0` desliga.` por `ajustam os dois números, e `0` desliga os dois hooks; `orquestrador-trava` em `false` deixa só o aviso.`
- **`docs/travas-mecanicas.md`**, linha nova logo depois da de `gate-teto-despachos.cjs`:

```
| `gate-orquestrador.cjs` (`PreToolUse` em `Bash`/`PowerShell`) | o comando de terminal da janela principal depois de 10 chamadas seguidas ao modelo sem despachar agente, com 120 mil tokens de contexto ou mais. Recusa **uma vez** por sequência: a própria recusa, gravada no transcript, libera a repetição; se ela não for achada, a recusa vale só para as 5 primeiras chamadas de cada dezena. Despacho de `Agent` e pedido novo do usuário zeram a conta. Desligável por `orquestrador-trava` em `false` (sobra o aviso), por `orquestrador-chamadas` ou `orquestrador-contexto-tokens` em `0` (desliga também o aviso) ou por `RAINFOREST_GATE_OFF` | **o orquestrador**, só na janela principal (o payload de subagente traz `agent_id`). Não julga se a tarefa devia ter ido para agente, não vê sequência só de leitura e, com erro ou sem transcript, deixa passar. |
```

  Na linha de `aviso-orquestrador.cjs`, depois de `repete a cada 10.`, insira `O primeiro aviso cala quando o gate-orquestrador já recusou na sequência.`; e troque `Desligável por` por `Desligável, junto com o gate, por`. Na tabela por regra, linha 10, acrescente `hooks/gate-orquestrador.cjs` (entre crases, como os vizinhos, seguido de vírgula) antes de `hooks/aviso-orquestrador.cjs`.
- **`README.md`**, linha nova logo depois da de `gate-matar-por-nome.cjs`:

```
| `gate-orquestrador.cjs` | o comando `Bash`/`PowerShell` da janela principal depois de 10 chamadas seguidas sem despachar agente, com 120 mil tokens de contexto ou mais. Recusa uma vez por sequência e pede a escolha: despachar, ou repetir a chamada, que passa. Subagente não é barrado, e erro deixa passar. Toggle `orquestrador-trava` |
```

  No parágrafo que começa em `aviso-orquestrador.cjs`, depois de `Repete a cada 10 chamadas.`, insira `O primeiro aviso cala quando o gate-orquestrador já recusou na sequência.`; e troque o final `em qualquer uma desliga.` por `em qualquer uma desliga o aviso e o gate.`. Selo da linha 7 para 2.43.0 nos dois lugares.
- **`CHANGELOG.md`**, acima da 2.42.2:

```
## 2.43.0 — 2026-12-22

- **A janela principal é barrada uma vez quando trabalha sozinha tempo demais (D1 a D7).** Depois de 10 chamadas seguidas sem despachar agente, com 120 mil tokens de contexto ou mais, o próximo comando de terminal é recusado e a mensagem pede a escolha: despachar, ou repetir a chamada, que passa. O aviso de antes foi seguido de despacho em 7 de 86 vezes. Custo: um processo a mais por comando `Bash` ou `PowerShell` (129 ms na mediana na máquina medida); leitura, busca e edição continuam sem ele.
- **Chave `orquestrador-trava` (D9).** Padrão ligada; `false` deixa só o aviso. `orquestrador-chamadas` ou `orquestrador-contexto-tokens` em `0` desligam os dois.
- **Descrição de cinco agentes reescrita (D2, D13).** `executor`, `revisor`, `tester`, `depurador` e `documentador` dizem quando usar e pedem uso proativo, como a doc oficial recomenda.
```

- **`plugin.json`** (os dois): `"version": "2.43.0"`.
