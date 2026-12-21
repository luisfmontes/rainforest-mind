# Enxertos do fork rainforest-e e dos repos creditados

## Objetivo
Trazer num PR só o que a revisita de 2026-12-21 achou de útil no fork `johnworkson/rainforest-e` (`be30fa14`) e nos repos creditados no README. São dois defeitos nossos, três melhorias plantadas e três mudanças de regra que o Luís aprovou em 2026-12-21 ("recomendado, vamos fazer tudo só em uma PR").

## Decisões fechadas
- **D1 — A catraca de mutação reconhece a linha final do `pytest`** — porquê: `mediuEFalhou('1 failed, 4 passed in 2.31s')` devolve `false`, e uma mutação legítima que falha rápido sai como "suspeita de corte de shell". Conta só com `failed` maior que zero e `in <n>s` no fim; erro de coleta sem `failed` não conta.
- **D2 — A recusa da catraca diz o que aconteceu em cada tarefa** — porquê: `estado.cjs` manda revisar "mutante sobrevivente" mesmo quando nenhum sobreviveu e a bateria nem rodou. O `conferir-fluxo.cjs mutacoes` passa a fechar com uma linha por causa (mutante sobrevivente, sem medição, ambiente), e a recusa do `estado.cjs` aponta para elas. O exit code continua 1: quem lê o exit não muda.
- **D3 — O gate de mensagem aceita leituras do git e caminho entre aspas antes do commit por heredoc** — porquê: `git status --short && git commit -F - <<'EOF'` sai 2 sem ganho. O fork mediu 270 bloqueios em um mês, dos quais 239 passariam. A lista continua branca, também para as opções do `git commit` e do `git push` da mesma linha. **Modelo de ameaça:** o mesmo da D4 de `2026-11-17-gates-sem-ruido`: o gate protege a forma da mensagem, não a segurança. Fica fora quem esconde o commit de propósito.
- **D4 — `--amend` com mensagem nova é conferido** — porquê: hoje `git commit --amend -m '<126 colunas>'` sai 0. O desvio de reuso vale só quando não há `-m` nem `-F`: `--amend --no-edit`, `-C` e `-c` continuam passando. Isto revoga, para a mensagem nova, o resíduo aceito em `2026-11-17-gates-sem-ruido.md`. Diferente do fork, que recusa `--amend -F -`, aqui a mensagem é lida.
- **D5 — O gate de mensagem mede o repositório do `cd` da própria linha** — porquê: `cd <worktree> && git commit` media o stage do diretório da sessão. `cd` sob condição, separado por `;` ou com `||` na linha não conta, e vale o diretório do evento, como hoje.
- **D6 — Worktree com arquivo ignorado pelo git que não é descartável deixa de ser "limpo"** — porquê: o `git status --porcelain` não mostra arquivo ignorado, e o `--remover` o apaga junto. Ele passa a "sujo", com o nome no detalhe, e só sai por `--remover-sujo` com a frase. Uma lista fechada de descartáveis (dependência, saída de build, cache e rastro de execução deste plugin) não conta. **Modelo de ameaça:** protege contra perda acidental de entregável ignorado. Fica fora arquivo útil guardado dentro de pasta descartável.
- **D7 — O subagente recebe só memória do projeto da sessão e dos projetos que o briefing cita** — porquê: hoje a busca serve qualquer projeto, inclusive de outro cliente, e a abertura já é só do próprio desde a 2.22.0. Citar é escrever o slug, o caminho ou um nome composto que case com um só projeto. Substitui, no canal do subagente, a D5 de `2026-10-08-memoria-por-assunto`. O canal do pedido continua mostrando todos.
- **D8 — Os sete `commands/` com nome de skill saem, e o texto deles vai para a skill** — porquê: o comando esconde a skill de mesmo nome, e a lista mostra a descrição dele no lugar do gatilho "Use quando". Medido em 2026-12-21 com `claude -p`: sem os arquivos, os sete nomes seguem disponíveis, e `/rainforest-mind:regua` responde em 1 turno em vez de 2. Uma bateria impede que o par volte.
- **D9 — A rodada de perguntas espera a busca terminar** — porquê: a resposta da busca costuma mudar a pergunta. O `mattpocock/skills`, de onde copiamos "busca rodando não trava a rodada", voltou atrás nisso (`72188b2`). Muda a regra 16 e o `brainstorm`. Ferramenta fora do ar não é busca rodando: vira pendência e não segura a rodada. O `brainstorm` também só fecha com todo fato conferido (`1fffdf0`).
- **D10 — Revisor e tester testam os vizinhos de cada limite, e dublê só faz o que a dependência real faz** — porquê: `ponytail` `c11c373` e `mattpocock/skills` `5bcbaba`. Os dois agentes citam limite só como borda, e nada fala de dublê infiel.
- **D11 — Um PR só, versão 2.41.0, com crédito no README** — porquê: pedido do Luís. A 2.40.0 está reservada pelo fluxo `despachante-unico`, ainda aberto noutro worktree. Há código copiado do fork, que é MIT, então ele entra nos créditos.

## Avaliado e descartado
- **Tirar da lista do modelo as skills sem uso, como o fork fez**: as nossas regras mandam o modelo carregar `modo-dev`, `divergir` e outras.
- **Aceitar `& "$d\...\go.exe"` no `gate-fechar-issue`**: `2026-11-17-gates-sem-ruido` já descartou, depois de três revisões de segurança.
- **Aceitar comentário depois do `gh pr merge`**: só serve a quem tem o gate de suíte pessoal do dono do fork.
- **Exit code próprio para falha de ambiente na catraca**: nenhum consumidor nosso precisa dele; a mensagem resolve.

## Fora de escopo
- Hash da definição do portão (`unlazy`) e diff de skill pronto (`task-observer`): já têm ideia plantada.
- `foco.cjs` com data em negrito: o foco está desligado.
- `hooks/hooks.json`: é do fluxo `despachante-unico`.

## Varredura
docs/rainforest/varredura/2026-12-21-enxertos-fork-e-creditos.txt — achou os PRs #479 e #603, que ensinaram a catraca a ler `node --test` e `vitest` (a D1 segue a mesma função), e o #767, que limitou a abertura ao projeto atual (base da D7).

## Em aberto
- Nada.
