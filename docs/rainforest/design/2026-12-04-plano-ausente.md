# marcar plano ok recusa doc declarado que não existe (#771)

## Objetivo
O `marcar --estagio plano --status ok --json '{"doc":"<caminho>"}'` passa a recusar quando o caminho declarado não existe, como o `design` já faz. Hoje ele grava ok, e todas as checagens do plano (prova, busca, cobertura, portões) são puladas sem aviso.

## Decisões fechadas
- **D1 — a checagem de arquivo declarado lê `doc` também no `plano`** — porquê: `scripts/estado.cjs:3393` já recusa arquivo declarado ausente, mas para `plano` ela só lê o campo `arquivo`, enquanto para `design` aceita `doc` ou `arquivo`. O `doc` é o que o brainstorm e o skill `plano` gravam (`docDoEstagio`, em `scripts/estado.cjs:1719-1720`, lê `doc` primeiro). Com isso, o `{"doc": ...}` passava pela checagem sem ser olhado. O conserto alinha o `plano` ao `design`: usa `doc` quando ele vem, senão `arquivo`.
- **D2 — sem caminho declarado, nada muda** — porquê: nenhuma bateria passa `doc` ao marcar `plano` (`grep` em `scripts/testa-*` e `hooks/testa-*` deu 0), e dezenas marcam `plano ok` em caixa sem arquivo. O que se recusa é o caminho declarado que não existe, não a falta de plano.

## Avaliado e descartado
- **Recusar `plano ok` sempre que o arquivo derivado do slug não existe** (o conserto óbvio da #771): quebraria as baterias que marcam `plano` em caixa sem plano, como os helpers `prepara_s5` e `backstop-*` de `scripts/testa-estado.sh`.

## Fora de escopo
- Avisar quando nenhum caminho é declarado e o plano derivado não existe: muda o comportamento das baterias e do uso sem `--json`.

## Varredura
docs/rainforest/varredura/2026-12-04-plano-ausente.txt — só a própria #771 aberta. Casou a #578 fechada (docDoEstagio devolvia caminho errado), que explica por que `doc` virou o campo canônico. Não muda a decisão.

## Em aberto
- Nada.
