# Design: aviso de gate que chega a quem está na sessão

Fluxo `2026-12-23-aviso-gate-visivel`. Issues #851 e #853.

## Objetivo

Gate do `PreToolUse` que libera e avisa (exit 0) passa a ser lido pelo usuário e pelo Claude. Junto, saem os avisos falsos que passariam a poluir a tela: o `ferramentas-consulta` avisando sobre palavra do shell e o `gate-mensagem-commit` repetindo o aviso e errando caminho do Git Bash.

## Decisões fechadas

- **D1 — O despachante imprime um JSON no stdout quando sai 0 e algum gate escreveu no stderr.** — porquê: o harness descarta o stderr de hook que sai 0 (documentação e sonda no Claude Code 2.1.357). Mudar no despachante cobre todos os gates da tabela sem tocar em cada um.
- **D2 — O JSON leva `systemMessage` e `hookSpecificOutput.additionalContext`, sem `permissionDecision`.** — porquê: o primeiro aparece na tela, o segundo chega ao Claude, e na sonda a permissão do comando não mudou.
- **D3 — O stderr continua byte a byte o de hoje, e o stdout fica vazio sem aviso e nos exits 1 e 2.** — porquê: as baterias e o CI leem o stderr, e o harness só lê JSON no exit 0.
- **D4 — Cada campo é cortado abaixo de 10.000 caracteres, sem partir par substituto.** — porquê: é o teto do harness por campo. O corte mora no próprio despachante, que roda copiado sem `lib` nas baterias.
- **D5 — O `ferramentas-consulta` separa a linha pelos lexers dos gates e pula palavra reservada, builtin e função definida na própria linha.** — porquê: 1.637 de 21.065 comandos de 7 dias (7,8%) recebiam "executável não encontrado" falso. Com a mudança, os mesmos dias dão 22 avisos em 21.482 comandos, 12 deles verdadeiros. `((...))`, `[[ ... ]]` e `a=(...)` são pulados inteiros, até o fecho.
- **D6 — Caminho absoluto se confere no disco, e caminho relativo não gera aviso.** — porquê: o `where` não responde por caminho, e o relativo depende de um `cd` que o hook não segue.
- **D7 — O `gate-mensagem-commit` lê `-F /c/...` do Git Bash, e o aviso de arquivo que não abre sai uma vez só e diz o que fazer.** — porquê: no Windows o caminho não era convertido e o gate ficava inativo com o arquivo existindo. O aviso saía duas vezes porque o gate roda duas leituras por comando.

## Avaliado e descartado

- Esconder da tela o aviso "descoberta e registrada": sai uma vez por executável, porque o catálogo guarda o nome. Foram 5 em 7 dias.
- Só `systemMessage`: na sonda o Claude não leu o texto, e é ele quem refaz o comando.
- Resolver `$VAR` no caminho do `-F`: o aviso é verdadeiro e agora diz para passar o caminho literal.

## Fora de escopo

- Aviso falso em linha com aspas aninhadas dentro de `"$(...)"`, e no argumento depois de `$(...)` que só tem builtin (`echo $(true) foo`): os lexers dos gates não separam essas formas. Foram os 10 falsos da medição, e o aviso não barra nada.
- Comando que o `ferramentas-consulta` deixa de conferir: `$( (cmd) )` e `((cmd); b)`, que se confundem com aritmética, e linha com mais de 8.000 caracteres sem os heredocs (nenhuma nos 7 dias medidos).
- `-F /tmp/...` do Git Bash no `gate-mensagem-commit`: segue sem conferência, e o aviso diz para usar caminho fora de `/tmp`.
- `gate-turno-prometido` e `gate-review-codex` (evento `Stop`): com exit 0 só avisam de payload ou transcrito ilegível.
- `portaria` (`Task` e `Agent`): com exit 0 só avisa quando a gravação do próprio registro falha, e a decisão já valeu.

## Varredura

docs/rainforest/varredura/2026-12-23-aviso-gate-visivel.txt — as Issues que casaram (#76, #208, #240, #810, #811) estão fechadas. Uma ideia registrada confirma que só três eventos aceitam `additionalContext`, e o `PreToolUse` é um deles. Nada mudou o desenho.

## Em aberto

- Nada.
