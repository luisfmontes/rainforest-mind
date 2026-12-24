# Design: o gate de mensagem avisa quando só o `git diff` falha

Fluxo `2026-12-23-gate-diff-mudo`. Issue #849.

## Objetivo

O `hooks/gate-mensagem-commit.cjs` mede o stage com `git diff --cached --numstat`. Quando só esse comando falha, ele sai com 0 e sem texto, como se a pasta não fosse repositório, e ninguém sabe que o corpo obrigatório deixou de ser cobrado. O gate passa a avisar no stderr, com o motivo da falha.

## Decisões fechadas

- **D1 — Dentro de um repositório, `diff` que falha libera com aviso no stderr, e o aviso traz status, sinal e código de erro do git.** — porquê: é o que a Issue pede, e nada disso ficou registrado no CI do PR #848. O status não diz qual arquivo está corrompido nem por quê: isso só o texto de erro do git diz, e ele fica de fora porque pode trazer texto escolhido pelo repositório para onde o comando aponta. O gate segue liberando: barrar todo commit por falha do git que mede custaria mais que um corpo ausente.
- **D2 — Quem decide se é repositório é o disco (`acharGitAcima`), e não outra chamada ao git.** — porquê: se o git está falhando, perguntar a ele repete a falha. O `gate-worktree.cjs` já decide assim (#671). Fora de repositório, ou em pasta que não existe, o gate segue mudo.
- **D3 — O `gitDeHook` ganha a opção `aoFalhar(resultado)` e continua devolvendo `null` na falha.** — porquê: os outros chamadores dependem do `null`. A opção cobre também a falha ao ler a config, que acontece antes do `diff`.
- **D4 — Modelo de ameaça: falha de ambiente (índice corrompido, git morto por sinal, dono da pasta recusado). Evasão de propósito fica fora.** — porquê: o próprio gate se declara um quebra-molas, não uma fronteira.

## Avaliado e descartado

- Repetir o `diff` uma vez antes de avisar: a causa no CI não é conhecida, e a repetição a esconderia de novo.
- Simular a falha com um `git` falso no PATH: no Windows o `.cmd` não passa pelo `spawnSync` sem shell. Um índice corrompido faz o git de verdade falhar com 128 nos dois sistemas.

## Fora de escopo

- Os outros gates que calam quando o git falha: cada um tem decisão própria sobre liberar ou barrar, e a Issue trata deste.

## Varredura

docs/rainforest/varredura/2026-12-23-gate-diff-mudo.txt — nenhuma Issue ou PR anterior trata desta falha. A ideia que casou fala de `--amend` e heredoc, já entregues, e não muda o desenho.

## Em aberto

- Nada.
