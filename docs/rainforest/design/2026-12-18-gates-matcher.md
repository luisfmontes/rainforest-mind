# Design: gates do PreToolUse só nas ferramentas que examinam (#811, P2 e P3)

Fluxo `2026-12-18-gates-matcher`. A #811 mediu 8 processos `node` do plugin em cada chamada de `Read`, e 15 no `PreToolUse` de `Bash`. Este fluxo faz a P2 (`matcher` por gate) e a P3 (bateria com teto de processos por ferramenta). A P1 (despachante único) fica para um fluxo próprio.

## Objetivo

Os 8 gates sem `matcher` em `hooks/hooks.json` passam a disparar só nas ferramentas que o código deles examina. Uma chamada de `Read`, `Grep`, `Glob` ou de ferramenta de MCP deixa de subir esses 8 processos. Nenhuma trava afrouxa: cada gate já sai 0, sem efeito, nas ferramentas que ficam de fora.

## Decisões fechadas

### Decidido sem você (modo autônomo)

- **D1 — O `matcher` de cada gate é o conjunto de ferramentas que o código dele examina hoje, lido no fonte:**
  - `gate-staging-total`, `gate-verificador-staged`, `gate-mensagem-commit` e `gate-fechar-issue`: `Bash|PowerShell`. Os quatro saem 0 em qualquer outra ferramenta, em `hooks/gate-staging-total.cjs:411`, `hooks/gate-verificador-staged.cjs:262`, `hooks/gate-mensagem-commit.cjs:317` e `hooks/gate-fechar-issue.cjs:2157`.
  - `gate-git-verificacao`: `Bash` (`hooks/gate-git-verificacao.cjs:1069`).
  - `gate-worktree`: `Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit`. A janela principal só passa pela sessão co-locada, que sai sem Bash ou PowerShell (`hooks/gate-worktree.cjs:1473`). O subagente passa pelo ramo de escrita e pelo de shell (`hooks/gate-worktree.cjs:2217-2220`).
  - `gate-publicacao-destino`: `Bash|PowerShell|Write|Edit|MultiEdit`. Ele confere `gh` e commit só em Bash e PowerShell, e o resto só nas ferramentas de escrita (`hooks/gate-publicacao-destino.cjs:1727-1730`).
  - `gate-repo-alheio`: `Write|Edit|MultiEdit|NotebookEdit` (`hooks/gate-repo-alheio.cjs:175`).
  - **Por que pelo código e não pelo nome:** o `matcher` só pode cortar o que o gate já ignora. Qualquer ferramenta que o fonte examina continua no `matcher`.
- **D2 — Um bloco por `matcher` distinto,** com os gates na mesma ordem de hoje dentro de cada bloco.
- **D3 — A bateria nova (P3) lê o `hooks/hooks.json` e conta os processos do plugin por ferramenta, com tetos:** `Read` 0, `Grep` 0, `Glob` 0, `mcp__x__y` 0. Os tetos de `Bash`, `PowerShell`, `Write`, `Edit` e `Task` são os números medidos depois da mudança. O `matcher` é lido como o harness lê, `^(?:<matcher>)$`, como em `hooks/testa-portaria-portoes.cjs:413`.
  - **Mesmo teste, outra direção:** para cada gate, a ferramenta que o fonte examina tem de casar o `matcher` dele. Isso pega um `matcher` estreito demais, que é o risco da P2.
- **D4 — A P1 (despachante único) fica fora deste fluxo.** A Issue continua aberta com a P1, e o PR traz `Refs #811`.
- **D5 — Versão MINOR,** porque muda quando os gates disparam.

## Avaliado e descartado

- **`matcher` pelo nome do gate** (por exemplo, "gate-repo-alheio é só de escrita"): descartado pela D1. O que conta é o filtro do fonte.
- **Fazer a P1 junto:** descartado pela D4. O despachante muda como todos os gates são carregados, e a P2 já tira os 8 processos de cada leitura sem esse risco.

## Fora de escopo

- A P1, o despachante único.
- `PostToolUse` e os outros eventos: a Issue mediu só o `PreToolUse`.
- O `gate-publicacao-destino` não examinar `NotebookEdit`: é uma lacuna anterior a este fluxo. O `matcher` não a muda, porque reproduz o conjunto de hoje.

## Varredura

`docs/rainforest/varredura/2026-12-18-gates-matcher.txt`, com os termos `matcher`, `processos por chamada`, `despachante` e `811`.
- A única Issue aberta é a própria #811.
- O design `2026-08-25-catalogo-de-ferramentas` já tinha registrado o custo de um processo por chamada para todo gate sem matcher, e por isso o `ferramentas-consulta` nasceu com matcher `Bash`.
- Nenhum PR ou branch aberto mexe no `hooks/hooks.json`.

## Em aberto

Nada.

## Pronto quando

- Uma chamada de `Read` não casa nenhum gate do plugin no `PreToolUse`.
- A bateria nova sai 0, e sai vermelha com um `matcher` estreitado (por exemplo, `gate-worktree` sem `NotebookEdit`).
- `hooks/testa-config.sh` passa a fixar os blocos novos no lugar de "oito gates sem matcher".
