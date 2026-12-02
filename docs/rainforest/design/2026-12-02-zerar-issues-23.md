# Rodada 23: gates de `gh` leem `>|` como redirecionamento (#752)

## Objetivo

Fazer os três gates de `gh` (`gate-fechar-issue`, `gate-subagente-sem-gh` e `gate-publicacao-destino`) lerem o `>|` como redirecionamento com noclobber, e não como pipeline. Hoje a palavra seguinte ao `>|` vira comando, e o gate julga o `gh` no cwd errado (#752).

Medido em 2026-12-02 no `main` `17cc196a`, chamando `cwdPorSegmento` da lib direto. O cwd do evento é o worktree, e `<P>` é o checkout principal:

| comando | bash | leitura antiga (gates de `gh`) | leitura nova (staging, worktree) |
|---|---|---|---|
| `echo a >\| cd <P>; gh pr create --body-file corpo.txt` | worktree (`cd` é o nome do arquivo) | `<P>`, errado | evento, certo |
| `cd <P> >\| /dev/null; gh pr create ...` | `<P>` | `<P>`, certo por acaso: segmenta `cd <P> >` e `/dev/null` | `<P>`, certo |
| `echo a >\| f; gh pr create ...` | worktree | evento, certo | evento, certo |
| `cd <P> \| cat; gh pr create ...` | worktree | evento **incerto** | evento |
| `cd <P> & gh pr create ...` | worktree | evento | evento |

As duas últimas linhas mostram que o pipeline e o segundo plano já são tratados na leitura antiga desde a rodada 22 (#746). O defeito que resta é só o `>|`.

O mapa de cwd vem da lib, mas cada gate segmenta o comando com o próprio `segmentosParaGate`. Há um no `gate-fechar-issue` e outro no `gate-subagente-sem-gh`, e o `gate-publicacao-destino` reusa o deste último. O cwd de um segmento é procurado no mapa pelo texto do segmento (`cwdDoSegmento`). Os dois segmentadores também cortam no `|` do `>|`.

## Decisões fechadas

Modo autônomo (o Luís escolheu em 2026-12-02 "1 A": rodada 23 = #752, em modo autônomo). Cada decisão abaixo vai no PR em "Decidido sem você", para veto.

Para quem e quando: para o agente que escreve um comando `gh` com `>|` no Bash, no momento em que o gate decide. A rotina convive com a existente: a leitura antiga continua igual para quem não pede a opção.

- **D1 — Opção `noclobber` na leitura antiga da lib.** `cwdPorSegmento(comando, cwd, ehPowerShell, { noclobber: true })` faz a leitura antiga deixar de cortar no `|` colado depois de `>`. Também faz o movedor seguido de `>| arquivo` (`cd <P> >| /dev/null`) tirar o redirecionamento antes de ler o destino. Sem a opção, nada muda.
  - **Porquê:** a leitura antiga é a referência da invariante D4 da bateria de staging ("o que a base `e9d2b14e` barra, o head barra"), e por isso continua cortando em `>|` para quem não pede a opção. Os gates de `gh` usam a leitura antiga para casar o texto dos segmentos com o próprio segmentador, e a opção mantém esse casamento.
  - Só vale fora da ferramenta PowerShell: lá o `>|` não é operador, e a linha segue como hoje.
- **D2 — Os dois `segmentosParaGate` deixam de cortar no `|` do `>|`.** O do `gate-fechar-issue` e o do `gate-subagente-sem-gh` (este também serve ao `gate-publicacao-destino`). Os três gates passam `{ noclobber: true }` à lib quando a ferramenta não é PowerShell.
  - **Porquê:** o cwd do segmento do `gh` é achado pelo texto. Se a lib parar de cortar e o gate continuar, o texto `echo a >` não existe no mapa. O gate então cai no caminho conservador e nunca chega a ler o `gh` no cwd certo.
  - Com contrabarra (`echo a\>| cd <P>`), o bash corta (pipeline) e a leitura antiga, que não lê escape, não corta. O texto do segmento do `gh` é o mesmo nas duas, e o cwd dele também (o `cd` do pipeline não move), então o resultado do gate é o certo.
- **D3 — Modelo de ameaça.** Os três gates protegem contra o agente de boa-fé que escreve um comando cujo corpo ou destino o gate leria no lugar errado: fechar Issue sem evidência, `gh` de escrita num subagente, publicação no remoto errado.
  - Fora: ofuscação deliberada (montar o `>|` por variável, `eval` de texto calculado) e qualquer forma do `>|` além de `>|` colado, com ou sem espaço depois. Isso inclui `> |` com espaço no meio, que no bash é erro de sintaxe (medido: exit 2, nada da linha roda) e por isso não tem cwd a acertar.
- **D4 — Prova por gate.** Cada gate ganha na bateria o caso da #752, vermelho com a leitura de hoje, e o caso `cd <P> >| /dev/null`, que continua movendo. A lib ganha os dois em `testa-cwd-efetivo.sh`, com a opção e sem ela (sem ela, o corte de hoje fica fixado).
- **D5 — Versão PATCH, 2.18.3.** Conserto de leitura nos gates, sem contrato novo.

## Avaliado e descartado

- **Levar os gates de `gh` para a leitura nova.** A leitura nova já lê o `>|` certo, mas também muda o texto de outros segmentos (o `&` depois de `}` e de `)` passa a separar, rodada 22, tarefa 10). Os segmentadores próprios dos gates não acompanham essas mudanças, e cada texto que deixa de casar cai no caminho conservador. Isso trocaria um defeito pontual por uma frente de casamento de texto em três gates. A #752 já dizia o mesmo.
- **Mudar a leitura antiga para todos.** Quebra a referência da invariante D4 da bateria de staging.

## Fora de escopo

- `\>|` com contrabarra lida por escape na leitura antiga: o resultado dos gates já sai certo (D2), e a leitura antiga continua sem escape.
- PowerShell: o `>|` não é operador lá.

## Varredura

`docs/rainforest/varredura/2026-12-02-zerar-issues-23.txt`: a única Issue que casa é a própria #752. Os PRs casados (#741, que criou as duas leituras, e #753, a rodada 22) explicam por que a leitura antiga existe e por que ela ficou de fora do conserto do `>|`. A varredura não trouxe ideia nem decisão nova. O `deriva` dos quatro arquivos não achou âncora perdida.

## Em aberto

Nada.
