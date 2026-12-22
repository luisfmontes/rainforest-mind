# Design: o orquestrador é barrado uma vez quando não despacha

Fluxo `2026-12-22-trava-orquestrador`. Vem depois da 2.42.2 e segue o design `2026-12-21-orquestrador-despacha`.

## Objetivo

O aviso da 2.42.0 (`hooks/aviso-orquestrador.cjs`) informa a janela principal quando ela passa de 10 chamadas seguidas sem despachar agente, com 120 mil tokens de contexto ou mais. Em 7 dias ele disparou 86 vezes, e só 7 foram seguidas de despacho em até 5 chamadas. O usuário aprovou trocar o primeiro aviso por uma recusa, uma vez por sequência, e reescrever a `description` dos agentes, que é o texto que o modelo lê para decidir se delega.

Medição que decide o desenho (22/12/2026, transcritos dos últimos 7 dias, 12.617 chamadas da janela principal com ferramenta): 347 sequências passaram do gatilho. A mediana delas seguiu por mais 9 chamadas, e o percentil 90 por mais 44.

| Ferramentas cobertas | recusa já na 1ª chamada | até a 3ª | até a 5ª | nunca | processos extras em 7 dias |
|---|---|---|---|---|---|
| `Bash`, `PowerShell` | 273 | 312 | 322 | 8 | 10.512 |
| as mesmas, mais leitura, busca e web | 316 | 341 | 344 | 3 | 13.313 |

## Decisões fechadas

### Aprovadas pelo usuário (não reabrir)

- **D1 — Com 10 ou mais chamadas seguidas sem despachar e 120 mil tokens ou mais de contexto, um gate recusa a chamada uma vez e pede para despachar ou seguir.** — porquê: o aviso é ignorado em 9 de cada 10 vezes. Uma recusa obriga a decidir, e só custa uma chamada quando seguir era o certo. Isto substitui a D2 do design de 21/12 ("só avisa, não trava"); a parada declarada na D10 dele mandava voltar ao brainstorm, que é este fluxo.
- **D2 — A `description` de `executor`, `revisor`, `tester`, `depurador` e `documentador` passa a trazer o gatilho e "use proativamente".** — porquê: a doc oficial diz "To encourage proactive delegation, include phrases like "use proactively" in your subagent's description field" (https://code.claude.com/docs/en/sub-agents, conferida em 22/12/2026), e as descrições atuais dizem o que o agente é antes de dizer quando usá-lo.

### Decididas aqui (técnicas, para veto no PR)

- **D3 — O gate é um hook `PreToolUse` novo, `hooks/gate-orquestrador.cjs`, que recusa com exit 2.** — porquê: no `PostToolBatch`, onde mora o aviso, recusar "stops the agentic loop before the next model call", ou seja, para o trabalho. No `PreToolUse`, "Claude sees the stderr message as the denial reason" e segue (as duas frases conferidas em https://code.claude.com/docs/en/hooks em 22/12/2026).
- **D4 — O `matcher` é `Bash|PowerShell`.** — porquê: cobre 312 das 347 sequências em até 3 chamadas, e mantém em zero o teto de hooks de `Read`, `Grep`, `Glob`, `WebFetch` e `WebSearch` que a D3 do design `2026-12-18-gates-matcher` fixou. O teto de `Bash` vai de 14 para 15 e o de `PowerShell` de 8 para 9. Um hook desses levou 129 ms na mediana nesta máquina, contra 73 ms de um `node` vazio. Leitura, busca, edição e MCP nunca são recusados, mas contam na sequência; a que não tem comando nenhum continua recebendo o aviso.
- **D5 — A contagem sai do aviso para `hooks/lib/sequencia-orquestrador.cjs`, usada pelos dois hooks, sem mudar o que conta e o que zera (D4, D5 e D7 do design de 21/12).** — porquê: dois contadores divergiriam. A função devolve também se o gate já recusou na sequência e se a leitura parou no limite de 4 MiB antes de achar o ponto de zerar.
- **D6 — A chamada em curso não entra na conta do gate: a mensagem do transcrito que contém o `tool_use_id` do payload é descontada inteira, com todos os blocos dela.** — porquê: a doc avisa que o transcrito "may lag the in-memory conversation", então a mensagem atual pode ou não estar lá. Descontá-la dá o mesmo resultado nos dois casos. Com o padrão, a recusa cai na 11ª chamada, a mesma do primeiro aviso.
- **D7 — "Uma vez" é sem estado em disco: se a sequência já tem um `tool_result` com `is_error` verdadeiro cujos primeiros 500 caracteres trazem `trava do orquestrador:`, o gate deixa passar. E só recusa nas 5 primeiras chamadas de cada dezena (10 a 14, 20 a 24...).** — porquê: o transcrito já registra a recusa com a mensagem do hook (sondado em 22/12/2026), e arquivo de estado traria corrida e lixo por sessão. A marca é texto nosso, não o envelope do harness, que pode mudar. A janela é a segunda defesa: se a marca não for achada, o pior caso é 5 recusas, não uma trava sem saída. Com `orquestrador-chamadas` menor que 10, a janela encolhe para a metade do limite, arredondada para baixo; com limite 1 o gate não recusa e sobra o aviso. Medida nas mesmas 347 sequências, a janela de 5 mantém as 322 recusas até a 5ª chamada. Despacho ou pedido novo zera a sequência e rearma o gate. Chamadas paralelas da mesma mensagem podem ser recusadas juntas; é aceito.
- **D8 — O aviso cala no primeiro toque (chamada 11) quando o gate já recusou na sequência; os seguintes (21, 31...) continuam.** — porquê: dizer a mesma coisa duas vezes seguidas é ruído. Como a linha da recusa pode ainda não estar no transcrito, o aviso procura a marca também no `tool_calls` do próprio payload. Se o gate não recusou, porque está desligado ou não houve comando, o aviso funciona como hoje.
- **D9 — Chave booleana `orquestrador-trava`, padrão ligada, sem entrevista; `orquestrador-chamadas` e `orquestrador-contexto-tokens` valem para os dois hooks, e `0` em qualquer uma desliga os dois. `RAINFOREST_GATE_OFF` também desliga o gate.** — porquê: quem quer só o aviso precisa de um jeito de voltar a ele. A mensagem de recusa cita a chave, como nos outros gates.
- **D10 — A mensagem diz a contagem, o contexto, o agente de cada caso e que repetir a chamada passa.** — porquê: sem a saída escrita, a recusa vira pergunta ao usuário ou tentativa de contorno. Texto, com os números preenchidos: `trava do orquestrador: 10 chamadas seguidas sem despachar agente, com 126 mil tokens de contexto. Se ainda falta trabalho que pede umas 8 chamadas, despache agora: leitura e busca para o Explore, execução mecânica para o rainforest-mind:executor. Se falta pouco, ou se o trabalho depende desta conversa, repita a chamada: ela passa. Esta recusa acontece uma vez por sequência; a chave orquestrador-trava desliga.`
- **D11 — Subagente (`agent_id` no payload), payload ilegível ou sem `tool_use_id`, transcrito ausente, leitura que parou nos 4 MiB sem achar o ponto de zerar, ferramenta fora do `matcher` ou qualquer erro: exit 0, sem saída.** — porquê: subagente não despacha, e defeito na trava não pode parar o trabalho.
- **D12 — Modelo de ameaça: hábito, não adversário.** — porquê: despachar um agente trivial só para zerar a conta, ou repetir a chamada sem pensar, passa, e é aceito. O gate também não julga se a tarefa devia ter ido para agente. Parada declarada: se pedirem recusa repetida ou contagem por conteúdo, volta ao brainstorm.
- **D13 — Textos das descrições:**
  - `executor`: `Executa trabalho mecânico já decidido: implementar, editar, configurar, rodar comandos e colher a saída. Use proativamente, sem esperar pedido, sempre que a tarefa for passar de umas 8 chamadas ou de 3.000 tokens. Haiku, com o método de trabalho do rainforest-mind embutido.`
  - `revisor`: `Revisa código, diff, plano ou entrega de outro agente contra o artefato real. Use proativamente logo depois de uma entrega e antes de integrar, sem esperar pedido. Sonnet, com o método de revisão do rainforest-mind embutido.`
  - `tester`: `Escreve os testes que faltam numa entrega e tenta quebrá-la exercitando o comportamento real. Use proativamente depois de código novo sem teste e antes de integrar. Sonnet, com o método de teste do rainforest-mind embutido.`
  - `depurador`: `Investiga a causa do que está quebrado, falha, dá erro, ficou lento ou intermitente, ou não reproduz. Use proativamente ao topar com o defeito, sempre antes de propor conserto. Ao despachá-lo, despache junto o diagnóstico cego de skills/depurar/references/diagnostico-cego.md, porque ele não tem Agent. Sonnet, executa a skill depurar do rainforest-mind.`
  - `documentador`: `Atualiza README, comentário ou doc de referência a partir do diff real. Use proativamente depois de uma entrega de código que mudou o que a doc descreve — nunca para descrever comportamento de memória. Haiku, do rainforest-mind.`
- **D14 — Versão MINOR 2.43.0.** — porquê: hook novo e chave nova, pela tabela do `CONTRIBUTING.md`.

## Avaliado e descartado

- **Recusar pelo `PostToolBatch`, dentro do hook que já existe:** não custaria processo, mas encerra o laço (D3).
- **Cobrir leitura, busca e web:** ganha 29 sequências em 347 (até a 3ª chamada), custa 2.800 processos por semana e reabre uma decisão fechada (D4).
- **Filtro `if` do hook, para não subir processo:** ele filtra pelo conteúdo do comando, e aqui o que decide é o histórico.
- **Recusar em toda chamada até despachar:** trava trabalho legítimo no fim da tarefa e convida ao despacho de fachada.
- **Arquivo de estado para o "uma vez":** ver D7.

## Fora de escopo

- As descrições dos outros agentes do plugin, que não são os do dia a dia.
- O texto do núcleo da regra 10, que já tem os dois limiares.
- O despachante único (#811, P1), que está na branch `fluxo/despachante-unico` e reescreve o `PreToolUse` do `hooks/hooks.json`. Quem entrar depois resolve o conflito; o PR avisa.
- Medir o efeito: fica para uma semana de uso, com a mesma sonda (86 avisos, 7 despachos é a linha de base).

## Varredura

`docs/rainforest/varredura/2026-12-22-trava-orquestrador.txt`. Nenhuma issue ou PR aberto cobre o assunto; o PR #836 é a origem do aviso. Quatro ideias plantadas descrevem o mesmo hábito (os títulos não entram aqui, pela regra da 2.42.1); uma delas, a de recusa que virou pergunta ao usuário, é o motivo da D10.

## Em aberto

Nada.
