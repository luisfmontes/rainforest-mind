# Impasse: lista-git-separada, oito reprovações no revisar

O teto é de três reprovações, e daí em diante cada rodada é decisão do Luís. A sessão passou da terceira sem rodar `exigir --estagio executar`, que é quem recusa, e por isso não pediu essa decisão. Ela também não marcou a sétima reprovação: o contador `tentativas` diz sete, e as revisões foram oito (os vereditos das oito estão no estado). Neste intervalo o Luís decidiu duas vezes sobre o design (emendas de D1 e D2, depois a da D6), mas nenhuma das duas perguntas falava do teto.

| Rodada | Achado que reprovou | Onde |
|---|---|---|
| 1 | [alta] A aspa de uma citação virava `;`, e o texto citado passava a contar como comando | leitura do script |
| 2 | [media] O CHANGELOG prometia que mensagem citando `git add -A` sempre passa | texto |
| 3 | [alta] O salto sobre citação escondia o `git add -A` seguinte | leitura do script |
| 4 | [media] A citação não entendia aspa escapada | leitura do script |
| 5 | [alta] Interpolação `#{...}` escondia o `-A` | leitura do script |
| 6 | [alta] `git -C {d}` interpolado desligava o gate para o resto; chave colada no `-A` o escondia | leitura do script e pasta do alvo |
| 7 | [alta] Em worktree isolado, `(git commit -am x)` depois de `git add -A` passou a barrar | pasta do alvo |
| 8 | [alta] Em worktree isolado, `git -C . commit -am x` depois de `cd <worktree> && git add -A` passou a barrar | pasta do alvo |

## O que as rodadas mostram

A leitura do script (rodadas 1 a 6) parou de render achado: a 7 e a 8 não trouxeram nenhum nela. As duas últimas são do mesmo ponto, que entrou na rodada 6: o gate passou a olhar os comandos seguintes a um alvo que não conta, e precisa saber em que pasta cada um roda.

## Conserto da rodada 8, já aplicado e medido

Depois de um alvo pulado, o `-C` relativo é resolvido na pasta em que o `cd` da linha deixou o shell.

- `testa-lista-git.cjs`: 142 ok. `testa-gate-staging-total.sh`: 608 ok. `testa-cwd-efetivo.sh`: 131 ok. `testa-gate-worktree.sh`: 939 ok. Nenhuma falha.
- 71 mutações, todas pegas pelo caso nomeado.
- 500 comandos sorteados em worktree isolado: nenhum que a 2.45.3 libera passou a barrar.
- 80 mil scripts sorteados: os mesmos 28 que deixam de barrar, já informados na decisão da D6.

## O que fica

- Depois de um alvo pulado, comando em pasta incerta não barra: `git -C <worktree> add -A; (git -C . add -A)` e `git -C "$X" add -A; git -C . add -A` saem 0, como na 2.45.3. Vale também direto no shell, e não só em script.
- `cd <worktree> && git -C . add -A`, com o `-C` relativo já no primeiro alvo, é barrado à toa. Acontece igual na 2.45.3.

## Decisão pedida

Liberar a nona revisão (`estado.cjs liberar --estagio revisar --rodada-extra`), ou parar o fluxo aqui.

## Decisão do Luís, 2026-12-24

"Q1 A: libero a 9ª revisão, e ela é a última. Use a regra de parada que a outra sessão passou. Se aprovar, siga até o merge com CI verde. Se reprovar, pare e me traga o achado, sem outro conserto. Q2: vira Issue depois do merge, sem outro PR agora."

A regra de parada: a nona revisão só reprova se o código bloquear trabalho legítimo que a `main` libera, deixar passar comando comum que a `main` bloqueia, ou falhar nas três formas da #846. Forma rara e furo que já existe na `main` não reprovam e vão para Issue.

## Depois da nona revisão, 2026-12-24

A nona revisão aprovou, com quatro achados de baixa severidade. O CI do PR 858 então recusou uma linha de teste: o caso `846-ctl45` de `testa-gate-staging-total.sh` citava `python` pelo nome depois de `&&`. A linha foi quebrada em duas (8cc03dc6), sem mudar o código do gate, e o CI ficou verde.

Perguntado se liberava uma revisão só dessa linha (opção A, a recomendada: aprovando, merge; reprovando, parar e trazer o achado), o Luís respondeu: "recomendado".
