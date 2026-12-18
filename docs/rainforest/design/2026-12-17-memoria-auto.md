# Memória do subagente chega no modo automático (#810)

## Objetivo

No modo automático, o despacho de subagente volta a rodar. Hoje o `hooks/memoria-assunto-agente.cjs` acrescenta glossário e memória ao `prompt` do `Agent` por `updatedInput`, e o modo automático recusa a chamada alterada (`auto_mode_unchecked`). Diagnóstico na Issue, com sonda de 17/12/2026: a mesma chamada com `Contexto: cego`, que faz o hook sair sem alterar nada, roda.

Brainstorm conduzido em modo autônomo: o Luís pediu "pega mais issues para resolver no automatico" e depois "pode seguir". Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto.

## Decisões fechadas

- **D1 — Fora do modo automático, nada muda** — o `updatedInput` segue, com as baterias de hoje. Porquê: funciona e está provado. Mudar o caminho de todos para consertar um modo seria risco sem ganho.
- **D2 — Com `permission_mode` igual a `"auto"` no payload do `PreToolUse`, o hook não devolve `updatedInput`: grava o bloco numa fila e sai calado** — o bloco é o mesmo de hoje (glossário, memória, linha de busca ativa). Porquê: o payload real traz `permission_mode: "auto"` (sonda de 17/12), e o input intocado é o que o modo automático consegue conferir.
- **D3 — O mesmo script atende o `SubagentStart`: tira da fila a entrada daquele despacho e a entrega por `additionalContext`** — registrado em `hooks/hooks.json` no `SubagentStart`, ao lado da escada. Porquê: o `SubagentStart` não traz o prompt nem o `tool_use_id`, só `session_id`, `prompt_id` e `agent_type` (payload real). A busca precisa do texto do briefing, então ela acontece no `PreToolUse` e só a entrega muda de evento. Um script só evita mexer nas contagens de hooks que as baterias fixam.
- **D4 — A fila é uma pasta por sessão em `os.tmpdir()/rainforest-fila-subagente/<session_id>/`, um arquivo por despacho, com chave `prompt_id` + tipo do agente** — o tipo vem de `tool_input.subagent_type`, e ausente vale `general-purpose`. O `SubagentStart` pega a entrada mais antiga com a mesma chave e a reivindica por `rename` (só um processo ganha), lê, e apaga. Sem `prompt_id` em qualquer lado, a chave é só o tipo. Porquê: arquivo por entrada com `rename` dispensa trava quando dois subagentes nascem juntos.
- **D5 — Entrada com mais de 10 minutos é descartada sem entrega** — porquê: despacho recusado por outra trava deixa entrada órfã, e ela não pode chegar a outro subagente mais tarde.
- **D6 — Limite aceito: dois despachos paralelos do mesmo tipo no mesmo pedido podem receber o bloco um do outro** — porquê: o bloco é referência ("Memória do assunto — referência histórica"), não instrução, e o par de chamadas é indistinguível no `SubagentStart`. Resíduo declarado na revisão: a corrida de dois `SubagentStart` pela mesma entrada é resolvida pelo `rename` (o perdedor segue para a próxima entrada), sem caso na bateria, porque exigiria dois processos em paralelo; e o `.tmp` de gravação interrompida e o `.reivindicada` de processo morto ficam no tmp do sistema, fora da poda, que só olha `*.json`.
- **D7 — Qualquer falha sai 0 calada, nos dois eventos** — mesma regra D6 do design de origem (2026-10-08-memoria-por-assunto): o despacho nunca quebra por causa da memória.
- **D8 — Versão MINOR 2.34.0, com README (pt e en), CHANGELOG e o comentário de cabeçalho do hook** — porquê: o hook passa a escrever arquivo e a atender um evento novo, e isso é contrato.

## Avaliado e descartado

- **Entregar a memória ao agente pai por `additionalContext` do `PreToolUse`:** descartado. Vai para a sessão que despacha, não para o subagente.
- **Ler o briefing do transcrito no `SubagentStart`:** descartado. Depende de o harness já ter gravado a chamada no transcrito quando o subagente nasce, e com dois despachos pendentes do mesmo tipo a ambiguidade é a mesma de D6.
- **Desligar a memória do subagente no modo automático:** descartado. Resolve a recusa e perde a função.

## Varredura

`docs/rainforest/varredura/2026-12-17-memoria-auto.txt` — termos `updatedInput`, `memoria-assunto-agente`, `SubagentStart`. Nenhuma Issue ou PR aberto além da própria #810. Dois achados:

- O commit `6aa48ecc` (v0.13.0) trocou um hook `SubagentStart` por agente próprio dizendo que ele "nao injeta contexto". Depois disso a escada YAGNI (`140323d8`, `hooks/escada-subagente.cjs`) passou a injetar por `additionalContext` no mesmo evento. É por isso que o critério de pronto exige a sonda real com o subagente repetindo a linha, e não só a bateria.
- A ideia plantada `portaria-injeta-bloco-de-ponte-por-updatedinput` propõe alterar o input do `Agent` pelo mesmo caminho e esbarraria na mesma recusa do modo automático. Fica fora de escopo; a fila desta mudança é o caminho que ela pode reusar.

## Fora de escopo

- O `updatedInput` fora do modo automático (D1).
- Outros hooks que alterem input de ferramenta: nenhum outro do plugin devolve `updatedInput` para `Agent`.
- O ranking da busca de memória (#762).

## Em aberto

Nada. A prova de que o `additionalContext` do `SubagentStart` chega ao subagente fica no critério de pronto, com a sonda real.

## Pronto quando

A sonda da Issue, com o plugin desta branch, roda o despacho em modo automático e o subagente repete a linha `Memória de outro assunto:` que recebeu, e a bateria do hook cobre os dois ramos.
