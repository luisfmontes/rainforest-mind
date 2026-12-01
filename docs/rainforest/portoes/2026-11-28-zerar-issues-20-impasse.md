# Impasse da rodada 20: teto de 3 reprovações no revisar

## O que aconteceu

Três voltas do revisor do fluxo reprovaram. Todas pelo mesmo motivo: o conserto da #743
(tirar a opção de `cd -P M` e ler `cd M`) dava cwd certo onde o shell real fica parado,
em formas que a base `41165e1e` lia certo, por acaso.

| volta | head | achado que reprovou | conserto |
|---|---|---|---|
| 1 | `ca5e945e` | `cd -P # c` (comentário virava destino); NBSP/FF entre opção e destino no bash | tarefas 7 e 8 |
| 2 | `7430ffda` | `cd -- -- M` e `cd -L -L M` (PowerShell), argumento a mais; NBSP entre nome e opção | tarefas 10 a 12 |
| segurança | `ea10bfd0` | `cd -P -- -x`: destino único depois do `--` lido como cwd de antes | tarefa 13 |
| 3 | `7effd0c6` | branco Unicode em qualquer outro ponto do segmento (antes do nome, depois do destino...) | tarefa 14 |

## Estado depois da tarefa 14 (não revisado)

Medido contra a verdade do bash real e do PowerShell 5.1 dos conjuntos dos revisores:

- `sweep` (1280 formas de branco), `fz` (3954), `fy` (2500), `g3` (4000, duas leituras), `lead2`: **0 regressões** contra a base.
- `g4` (1378): **32 regressões**, todas a família do achado 2 da volta 3, `[preexistente]`. São `cd` com opção num pipeline (`cd -P M | cat`), em segundo plano (`cd -P M &`) ou com `\ ` no fim. O shell roda o `cd` num subshell ou num diretório com espaço e fica parado. A lib move com certeza, como já fazia na base para `cd M | cat` sem opção.

## A decisão que sobe

Liberar uma quarta volta do revisor sobre a tarefa 14, com a família pipeline/segundo plano/`\ ` declarada como resíduo (o preço da D1: o mesmo mapa de `cd M`, que a base já erra) e plantada como Issue para todos os movedores. Ou consertar essa família nesta rodada, o que muda o mapa de `cd M | cat` também sem opção, em todos os gates.
