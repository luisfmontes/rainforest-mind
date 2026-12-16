# Teto de despachos conta por sessão dentro do fluxo (#812)

## Objetivo

O `hooks/gate-teto-despachos.cjs` passa a comparar o teto com os despachos da **sessão atual** naquele fluxo, e não com a soma da vida inteira do fluxo. Em 16/12/2026 ele negou o `protheus-reviewer` de um fluxo aberto em outubro, no 8º despacho de trabalho da sessão, porque a soma de dois meses tinha chegado a 60.

Brainstorm conduzido em modo autônomo: o Luís pediu a melhoria "no modo automatico". Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto. O sinal dele sobre o teto, no mesmo dia, ao liberar aquele fluxo: "1 sim tira o limite".

## Decisões fechadas

- **D1 — O teto compara com os despachos da sessão (`session_id` do payload) naquele fluxo** — porquê: o teto existe para frear despacho sem fim no run autônomo, sem ninguém olhando (D2 e D3 do flaky-teto), e esse laço acontece dentro de uma sessão. Das 13 negações do teto nos transcritos da janela desde 10/10/2026, nenhuma era laço, e nas 4 do fluxo painel-divergencia que estavam em sessão curta a sessão tinha de 1 a 8 despachos. Subagente traz o `session_id` da janela que o despachou, então conta na mesma sessão. (Decidido pela sessão.)
- **D2 — O `despachos.json` guarda `{"total": N, "sessoes": {"<session_id>": n}}`; o `total` segue somando o fluxo inteiro, só para informar** — arquivo antigo, sem `sessoes`, vale como sessão em zero. Porquê: o contador antigo não diz de quem foi cada despacho, e tratá-lo como da sessão atual manteria travado justo o fluxo que a #812 relata. (Decidido pela sessão.)
- **D3 — `sessoes` presente e ilegível nega; payload sem `session_id` utilizável compara com o `total`** — ilegível é `sessoes` que não é objeto, ou a contagem da sessão atual que não é inteiro não negativo. `session_id` utilizável casa `^[A-Za-z0-9-]{1,128}$`. Porquê: mantém o fail-closed da D12 do flaky-teto. Sem sessão conhecida, o `total` é o limite mais restritivo, e o formato fechado impede chave como `__proto__`. (Decidido pela sessão.)
- **D4 — A negação diz os dois números: os despachos da sessão contra o teto, e o total do fluxo** — porquê: o dono já leu o teto como "agentes simultâneos" (#612). Sem o rótulo "nesta sessao", o número novo repetiria a confusão. (Decidido pela sessão.)
- **D5 — O valor do teto não muda: `max(40, 1,5 × tarefas)`, o `teto-despachos: N` do plano e o +10 do `liberar-teto` passam a valer por sessão** — emenda a D10 do flaky-teto (a conta era do fluxo inteiro) e não reabre a D13 nem a D15: segue sem liga/desliga. Porquê: nos fluxos tae-separar e app-qbens a sessão passou de 40 de verdade, e é esse tamanho que o teto deve continuar perguntando. (Decidido pela sessão.)
- **D6 — Modelo de ameaça: protege contra laço de despacho dentro de uma sessão; não protege contra gasto espalhado por várias sessões** — porquê: cada sessão nova é aberta por uma pessoa, que está olhando. Script que abre sessões em série (`claude -p` num laço) escapa, e isso fica aceito: não há caso medido, e o `total` continua gravado para quem quiser auditar. (Decidido pela sessão.)
- **D7 — As baterias ganham os casos da sessão, e as sementes `{"total":40}` passam a declarar a sessão** — positivos: sessão nova com `total` 60 sai 0 e grava 61 no total e 1 na sessão; arquivo antigo sem `sessoes` sai 0. Negativos: a mesma sessão com 40 sai 2; subagente da sessão cheia sai 2; `sessoes` ilegível sai 2; payload sem `session_id` com `total` 40 sai 2. (Decidido pela sessão.)
- **D8 — Versão MINOR 2.33.0, com README (pt e en), CHANGELOG, `docs/travas-mecanicas.md` e as duas referências de skill** — porquê: todos dizem hoje "conta cumulativa por fluxo", e o contrato muda. (Decidido pela sessão.)

## Avaliado e descartado

- **Descontar do contador os respondedores antigos do WhatsApp:** descartado pela medição. Foram 5 ou 6 antes da 2.31.0, num total de 60. O fluxo voltaria a ser negado poucos despachos depois.
- **Subir o piso de 40:** descartado. Só adia: o contador vitalício cresce com a idade do fluxo, qualquer que seja o número.
- **Zerar o contador a cada mensagem do dono:** descartado. O evento de prompt também dispara em aviso de tarefa concluída, então o contador zeraria sozinho no meio do laço que ele deve frear.
- **Remover o teto:** descartado. O run autônomo sem ninguém olhando continua existindo, e uma sessão em laço é o caso que nenhuma outra trava pega.

## Fora de escopo

- **Despacho negado por outro hook continua contando (D17 do flaky-teto):** com a conta por sessão, o efeito fica pequeno.
- **O `teto-despachos: 9999` que ficou no plano do painel-divergencia:** é de outro repositório e não atrapalha.
- **Custo de tokens do respondedor do WhatsApp:** é a luisfmontes/whatsapp-mcp#66.

## Varredura

docs/rainforest/varredura/2026-12-16-teto-sessao.txt — do teto, achou a #612 (proporcional às tarefas), a #805 (respondedor fora da conta) e os PRs #499, #676 e #806. Nenhuma propõe conta por sessão. As decisões D9 a D17 do `2026-10-10-flaky-teto` ficam herdadas, e só a D10 é emendada (D5 acima).

## Em aberto

- (vazio)
