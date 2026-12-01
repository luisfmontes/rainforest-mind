# Impasse — zerar-issues-22, revisar reprovado 3 vezes (2026-12-01)

## O que reprovou
As três reprovações vieram do segmentador de `hooks/lib/cwd-efetivo.cjs`, nas bordas do isolamento de pipeline e de segundo plano (#746, D1).

1. **Revisão 1:** `>|` lido como pipeline, pipeline do PowerShell isolado na leitura antiga do staging, `&` depois de `}`/`)` sem separar (preexistente) e um teste com `cd X &; x`. Consertados nas tarefas 8 a 10.
2. **Revisão 2:** `fechaGrupo` comia o call operator do PowerShell depois de `};`, a D2 valia na leitura antiga vinda do PowerShell, `\>|` e `>& arquivo` (preexistente). Consertados nas tarefas 11 a 13. O `}` solto ficou como resíduo aceito.
3. **Entre as revisões 2 e 3:** a revisão de segurança do commit 123a5dfb pegou `echo a >| cd <wt>; git add -A`, e a propriedade D4 reprovou o primeiro conserto. Tarefas 14 e 15.
4. **Revisão 3:**
   - **[media]** Com só espaço entre o `}` e o `&` (`if ($true) { 1 } & $g add -A`), o PowerShell ainda perde o call operator. O staging e o worktree saem 0, e a base saía 2. Conferido na fonte pela janela principal: head 0, base 2; com `;` no meio, os dois saem 2.
   - **[media][preexistente]** Os gates que usam só a leitura antiga (gate-fechar-issue, gate-subagente-sem-gh, gate-publicacao-destino) ainda cortam em `>|`.
   - **[baixa]** O gate-fechar-issue chama `cwdPorSegmento` sem dialeto nem ferramenta. Na ferramenta PowerShell, isso gera um falso positivo novo.
   - **[baixa]** Custo quadrático da pilha de `pushd` no `isoladorDeTrechos`.
   - **[baixa][preexistente]** `git > f add -A` esconde o `add` no `analisaGit`.

O resto da revisão 3 passou:
- os itens 1 a 4 do critério;
- cerca de 2.000 formas comparadas com o bash real;
- 0 falso negativo em 1.250 casos gerados contra o bash real;
- nenhum creep;
- a família do `}` solto, sem forma nova.

## Decisão do usuário
2026-12-01: o Luís escolheu a (a) ("recomendado"). A quarta rodada tem escopo fechado: achados 1, 3 e 4. O achado 2 vira Issue e o achado 5 vira resíduo aceito no design.

- **(a), recomendada: quarta rodada com escopo fechado.** Conserta:
  - o achado 1: `fechaGrupo` deixa de valer no dialeto PowerShell, com os casos `if ($true) { 1 } & $g add -A` nas três baterias;
  - o achado 3: o gate-fechar-issue passa a ferramenta, como o staging já faz;
  - o achado 4: só compara a pilha quando ela mudou.

  O achado 2 vira Issue, porque está em arquivos fora do diff e é outra frente: levar a leitura nova aos gates de `gh`. O achado 5 vira resíduo aceito no design.
- **(b):** tirar desta entrega o `&` depois de grupo (tarefas 10 e 11, preexistente na base). O achado 1 some com elas, e o defeito `{ true; } & git add -A` volta para uma Issue.

## Revisão 4 (2026-12-01)
Os critérios 1 a 8 passaram:
- o `&` depois de `}` no PowerShell;
- o fechar-issue com a ferramenta;
- o custo da pilha de `pushd`;
- os agentes sem janela.

Achou uma regressão, **[media]**. A D2 (tarefa 4) marcava incerto também a barra **dupla** no fim (`cd <principal>\\ ; git add -A`). Nesse caso o bash vai para `<principal>\`, e o gate liberava o comando vindo do worktree: base 2, head 0, no staging e no gate-worktree.

O conserto está na tarefa 20: só a barra ímpar do fim deixa o destino incerto. Casos 746e, 746-st18 e 746-wt12. Staging 407 ok, worktree 935 ok, catraca vermelha.

A primeira tentativa da revisão 4 foi interrompida: o revisor abriu 72 janelas de terminal. Disso saiu a tarefa 19 (D7).

## Decisão do usuário (quinta rodada)
2026-12-01: o Luís escolheu a (a) ("recomendado"). A quinta rodada revisa só a tarefa 20 (commit `caa2afa1`): a contagem par ou ímpar das barras no fim do destino. O revisor roda com as mesmas restrições de janela e de paralelismo.
