# Rodada 22: `cd` em pipeline, em segundo plano e com barra-espaço no fim (#746)

## Objetivo

Fazer `hooks/lib/cwd-efetivo.cjs` parar de dar como certo um `cd` que o shell não aplica (#746), e fechar o caso do comentário da issue: um NBSP dentro do comentário desliga a retirada de opção da #743.

Medido em 2026-12-01 no `main` `0944793a`, com um script em arquivo no bash real (Git Bash) e no PowerShell 5.1, num diretório `med746` com a pasta `M`:

| forma | bash real | `cwdPorSegmento` hoje |
|---|---|---|
| `cd M \| cat` | `med746` | `M`, certo nos dois segmentos |
| `cd M &` e `cd M & true` | `med746` | `M`, certo |
| `cd M\ ` | `med746` (o destino é `M `, que não existe) | `M`, certo |
| `cd M \|& cat`, `true \| cd M` | `med746` | `M`, certo |
| `pushd M \| cat`, `cd -P M \| cat`, `cd -P M &` | `med746` | `M`, certo |
| `cd M; true`, `cd M # x` (controles) | `M` | `M` (certo) |
| `cd M & git add -A` | `med746` | o `git add -A` sai em `M`, certo |

PowerShell 5.1: `cd M | Out-Null` e `Set-Location M | Out-Null` **movem** (o pipeline roda no mesmo runspace). `cd M &` é erro de parse no 5.1: nada da linha roda. No PowerShell 7, o `&` no fim põe o comando num job, que não move.

O `cd M\ ` sai certo porque a regex `CD` captura `M\` e `path.resolve` tira a barra do fim. A conferência `fs.existsSync` não pega, porque o destino resolvido é `M`, que existe.

## Decisões fechadas

Modo autônomo (o Luís autorizou em 2026-12-01: "se tiver mais melhorias/correção pode fazer no automatico"). Cada decisão abaixo vai no PR em "Decidido sem você", para veto.

- **D1 — Segmento isolado não move o shell.** Um segmento é isolado quando:
  - no bash, está num pipeline: o separador antes ou depois dele é `|` ou `|&`;
  - nos dois dialetos, termina em `&` simples (segundo plano).
  
  O `segmentosComAspas` passa a registrar o separador de cada fronteira. O `cwdPorSegmento` guarda o estado antes do segmento isolado e o devolve depois. O próprio segmento continua com o cwd que o movedor deu (é o cwd dentro do subshell); os seguintes voltam ao de antes. O `incerto` que o segmento isolado marcou fica marcado.
  - **Porquê:** o bash roda cada elemento do pipeline e o job em segundo plano num subshell. Sem `lastpipe` (desligado no bash interativo e no `bash -c`), o último elemento também.
  - **PowerShell:** pipeline não isola, porque o 5.1 medido move. O `&` isola, porque no 7 vira job, e no 5.1 nada roda.
- **D2 — Destino que termina em barra, no bash, é incerto.** `cd M\ `, `pushd M\ ` e as formas com opção: o argumento de verdade é `M ` (com espaço). O movedor marca `incerto` sem decidir se `M ` existe.
  - **Porquê:** no Windows, `fs.existsSync("M ")` também dá verdadeiro para `M`, porque o sistema tira o espaço do fim. Então só o incerto é seguro.
  - Não vale no PowerShell: lá a barra não escapa nada, e `cd M\ ` vai para `M`.
- **D3 — O teste de branco que o bash não conta olha o segmento sem o comentário.** `brancoDoBash` (`resolverMovedor`) passa a testar o segmento cru cortado em `inicioDoComentarioCru`.
  - Com isso, `cd -P M # c<NBSP>` e `cd -P M 2>&1 # a<NBSP>b` vão para `M` com certeza, como o bash.
  - NBSP colado antes do `#` continua no texto testado, porque aí o `#` não abre comentário (`inicioDoComentarioCru` exige espaço ou tab antes).
- **D4 — Efeito em cada consumidor, nos dois sentidos.** Todos leem o `cwd` e o `incerto` de cada segmento. Depois de um `cd` isolado, o segmento seguinte passa a ser julgado no cwd de antes, que é onde o shell está.
  - `gate-staging-total`: do principal, `cd <worktree> & git add -A` passa a sair 2 (hoje 0). Do worktree, `cd <principal> | cat; git add -A` passa a sair 0, porque o `git add` roda no worktree.
  - `gate-worktree` (subagente): `cd <worktree> & git commit` rodado de fora do worktree passa a ser julgado no cwd de antes. Se `cd <principal> & git commit` do subagente continua barrado pela regra de citação do caminho do principal, que não depende do cwd, o plano mede antes de afirmar.
  - `gate-fechar-issue` (repositório do `gh pr merge`), `gate-publicacao-destino` (repositório de destino) e `gate-subagente-sem-gh`: o repositório resolvido passa a ser o do cwd de antes do `cd` isolado.
  - `heredoc.cjs` e `tokens-comando.cjs` só repassam o resultado.
- **D5 — Comentário desatualizado de `hooks/testa-bloqueio-fluxo.cjs:377`.** "sem ele, vale o mtime < 24 h" passa a dizer a recência pelo git da rodada 21.
- **D6 — Versão PATCH.** Conserto de leitura, sem contrato novo. Sobe uma casa a partir da versão da `main` no fim da rodada (a 2.18.1 do PR #751 está em CI).

## Fora de escopo

- `lastpipe`: vem desligado em todo bash. Uma linha que liga `shopt -s lastpipe` antes e põe o `cd` no fim do pipeline mudaria de verdade o cwd. A D1 dá o cwd de antes com certeza nesse caso. Resíduo aceito: é forma deliberada, e a portaria protege contra esquecimento, não contra contorno.
- `coproc` e substituição de processo (`<(cd M)`): já marcados incertos pelo `contemSubshellOuGrupo` ou fora da família da #746.

## Avaliado e descartado

- **Marcar incerto todo segmento depois de um `cd` isolado, em vez de voltar ao cwd de antes.** Seria mais simples, mas o incerto faz os gates somarem o principal aos alvos, e o `git add -A` legítimo do worktree depois de um `cd X | cat` passaria a barrar. O bash não deixa dúvida aqui: o shell fica onde estava.
- **Tratar o pipeline como isolado também no PowerShell.** A medição do 5.1 mostrou que `cd M | Out-Null` move. Isolar ali daria o cwd errado com certeza.
- **Conferir se o diretório `M ` (com espaço) existe para o `cd M\ `.** No Windows, `existsSync("M ")` responde pelo `M`, então a conferência mentiria justamente no caso medido.

## Varredura

docs/rainforest/varredura/2026-12-01-zerar-issues-22.txt: só a #746 aberta no tema. A #743 (PR #747) e a #736 (PRs #741 e #744) fecharam a retirada de opção do movedor e o comentário depois dele; esta rodada não mexe nas duas regras, só no que vem depois do segmento isolado e no teste de branco. A única ideia casada no `ideias.jsonl` (`pipeline-livros-planilha-obsidian`) é de outro assunto.

## Em aberto

(nada)
