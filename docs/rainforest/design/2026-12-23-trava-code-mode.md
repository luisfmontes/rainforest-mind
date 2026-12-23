# A trava do orquestrador conta cada script do code mode como uma chamada

## Objetivo

No code mode (`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`) o modelo escreve um script na ferramenta `REPL`, e o script faz as chamadas de `Bash`, `Read` e `Agent`. A trava e o aviso do orquestrador contam cada chamada do script como se fosse uma chamada ao modelo, e a trava recusa comandos no meio do script. A conta volta a medir o que ela existe para medir: quantas vezes o contexto foi relido sem despachar agente.

## Decisões fechadas

- **D1 — Mensagem gravada pelo script não entra na conta.** Uma mensagem do transcrito é do script quando a linha traz `isVirtual: true` ou quando o id do `tool_use` começa com `repl_` ou `toolu_cc_`. — porquê: ela não relê o contexto. Medido em 23/12/2026 no transcrito de uma sessão com code mode: 416 chamadas gravadas pelo script, todas com `isVirtual: true`, e 119 blocos do modelo, nenhum com ele. Em 60 transcritos sem code mode, 2613 de 2613 chamadas têm id `toolu_` sem `toolu_cc_`, e nenhuma é virtual. Os dois sinais ficam porque cada um cobre um buraco: o prefixo é o que a doc promete (https://code.claude.com/docs/en/code-mode, "filter on `tool_use_id` values that start with `repl_` or `toolu_cc_`"), e o `isVirtual` pega a linha de erro do script, que vem com id `repl-error-` (4 das 416).
- **D2 — `Agent` despachado pelo script continua zerando a conta, e recusa gravada pelo script continua valendo como recusa.** — porquê: o despacho aconteceu, e foi o que a trava pediu.
- **D3 — A trava passa a examinar `REPL`: a recusa cai no script inteiro, antes de ele começar.** `REPL` entra no `matcher` do despachante no `hooks/hooks.json` e no do `gate-orquestrador` em `hooks/despachante-gates.json`. — porquê: no code mode o modelo quase não chama `Bash` direto; sem isto, a D4 deixaria a trava muda ali. A doc prevê `PreToolUse` em `REPL`.
- **D4 — Chamada feita de dentro do script (`tool_use_id` com `repl_` ou `toolu_cc_`) nunca é recusada pela trava.** — porquê: a recusa no meio derruba o script com parte do trabalho feita, e só vai para o transcrito quando o script termina. Até lá a trava não sabe que já recusou e recusa de novo: foram 13 recusas naquela sessão, até 5 no mesmo script. O payload não traz `isVirtual`, então aqui vale só o prefixo.
- **D5 — Mensagem só com `Poll` conta.** — porquê: `Poll` é o modelo esperando um script longo, e cada um relê o contexto. São 7 de 64 mensagens do modelo naquela sessão; as outras 53 vêm na mesma mensagem do `REPL` e já contam uma vez só. `Poll` não passa pela trava, como `Read` e `Grep`.
- **D6 — Só a trava do orquestrador muda.** Os outros gates seguem sem examinar `REPL` e barrando o comando que o script faz, um por um. — porquê: eles protegem o repositório, e o comando de dentro do script chega a eles pelo nome de sempre.
- **D7 — Modelo de ameaça: hábito, não adversário (herdado da D12 do `2026-12-22-trava-orquestrador`).** Ficam fora, declarados: (a) script que ele próprio despacha agente pode ser recusado uma vez, porque a trava não lê o código do script; repetir passa; (b) script longo que faz em série o trabalho de um agente conta como uma chamada; (c) script só de leitura também pode ser recusado uma vez; (d) se o harness deixar de disparar `PreToolUse` em `REPL`, a trava fica muda no code mode e sobra o aviso. Parada: pedido de julgar o conteúdo do script volta ao `brainstorm`.
- **D8 — Versão PATCH, e a entrega entra depois da #846.** — porquê: conserta conta errada, sem chave nem hook novo. A #846 está em outra branch com a próxima versão e mexe no mesmo `CHANGELOG.md` e `README.md`.

## Avaliado e descartado

- Reconhecer a chamada do script só pelo prefixo: a linha `repl-error-` escapa e conta a mais.
- Reconhecer só pelo `isVirtual`: a doc não promete o campo, e o payload do `PreToolUse` não o traz.
- Ignorar a mensagem com uso zerado ou modelo `<synthetic>`: mensagem de erro da API também é sintética, e o critério seria mais largo que o problema.
- Guardar em disco que a trava já recusou, para calar as repetições dentro do script: é estado novo, com limpeza, e a D7 do design anterior o descartou. A D4 resolve sem ele.
- Bloco separado para `REPL` no `hooks.json`: guardaria a âncora do `2026-12-18-gates-matcher`, mas contraria a D2 dele e a D3 do `2026-12-20-despachante-unico` (uma entrada só, com a união dos `matcher`).

## Fora de escopo

- Ligar o code mode como padrão, ou ensinar o plugin a usá-lo.
- As outras recusas que atrapalharam aquela sessão (`gate-fechar-issue`, gate de worktree, bateria sem timeout): são de outros gates, e nenhuma nasce da contagem.

## Varredura

docs/rainforest/varredura/2026-12-23-trava-code-mode.txt — nenhuma Issue, PR ou branch trata do code mode; o que casa é a própria trava (PRs #841 e #842) e coincidências de "REPL" e "mode". O `deriva` lista decisões intactas nos quatro arquivos. A mudança do `matcher` da D3 troca o texto que o `2026-12-18-gates-matcher` e o `2026-12-20-despachante-unico` usam como âncora no `hooks/hooks.json`: depois dela o `deriva` acusa essas âncoras como perdidas, sem que as decisões tenham mudado.

## Em aberto

Nada. A prova ao vivo do `PreToolUse` em `REPL` depende de uma sessão com code mode e do plugin instalado, e fica para depois do merge: com a conta em 10 ou mais e 120 mil tokens de contexto, o script seguinte vem com `PreToolUse:REPL hook error` e a marca `trava do orquestrador:`, e a repetição roda.
