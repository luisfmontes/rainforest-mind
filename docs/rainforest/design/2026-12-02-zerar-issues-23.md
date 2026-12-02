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
- **D2 — Os três gates passam `{ noclobber: true }` à lib, e os segmentadores próprios deixam de cortar no `>|` (forma corrigida na emenda da volta 1, abaixo).** O texto a seguir é a forma refutada, mantida como registro: O `gate-fechar-issue` (mapa do comando e mapa do arquivo de `source`), o `gate-subagente-sem-gh` e o `gate-publicacao-destino` pedem a opção. Os `segmentosParaGate` do `gate-fechar-issue` e do `gate-subagente-sem-gh` continuam cortando no `|` do `>|`.
  - **Porquê:** o cwd do segmento do `gh` é achado pelo texto, e esse texto é o mesmo com ou sem o corte no `>|`. Em `echo a >| cd <P>; gh pr create ...`, o gate tem `echo a >`, `cd <P>` e `gh pr create ...`; a lib com a opção tem `echo a >| cd <P>` e `gh pr create ...`. O `gh` casa nos dois e recebe o cwd do evento.
  - Os textos que deixam de casar (`echo a >`, `cd <P>`) não são de `gh`, e o gate não busca cwd para eles. Com o `gh` logo depois do `>|` (`echo a >| gh pr create`), o gate continua conferindo o `gh` como comando, embora o bash o tome por nome de arquivo. É falso positivo, e conservador.
  - Mudar os segmentadores tiraria do gate o texto depois do `>|`. Um erro na leitura do escape esconderia um `gh` de verdade (`echo a\>| gh issue close 1`, em que o bash roda o `gh` no pipeline).
  - Com a opção, a lib lê o escape do `>` também na leitura antiga: `\>|` é `>` literal seguido de pipeline, como no bash; `\\>|` é redirecionamento.
- **D3 — Modelo de ameaça.** Os três gates protegem contra o agente de boa-fé que escreve um comando cujo corpo ou destino o gate leria no lugar errado: fechar Issue sem evidência, `gh` de escrita num subagente, publicação no remoto errado.
  - Fora: ofuscação deliberada (montar o `>|` por variável, `eval` de texto calculado) e qualquer forma do `>|` além de `>|` colado, com ou sem espaço depois. Isso inclui `> |` com espaço no meio, que no bash é erro de sintaxe (medido: exit 2, nada da linha roda) e por isso não tem cwd a acertar.
- **D4 — Prova por gate.** Cada gate ganha na bateria o caso da #752, vermelho com a leitura de hoje, e o caso `cd <P> >| /dev/null`, que continua movendo. A lib ganha os dois em `testa-cwd-efetivo.sh`, com a opção e sem ela (sem ela, o corte de hoje fica fixado).
- **D5 — Versão PATCH, 2.19.1.** Conserto de leitura nos gates, sem contrato novo. (Nasceu 2.18.3; a `main` subiu para 2.19.0 com a #755 durante a rodada, e a PATCH passou a ser sobre ela.)

## Emenda da volta 1 do revisor do fluxo (2026-12-02)

A segunda forma da D2 ("os segmentadores próprios ficam como estão") foi refutada pelo revisor, e a D2 volta à forma original: **os segmentadores dos gates também deixam de cortar no `|` do `>|`, com a mesma regra de escape da lib.**

- **O que a premissa esqueceu:** a D2 olhou só o texto que vem depois do `>|`. O caso comum é o comando antes dele, como `cmd >| log`. A lib devolve `bash ./s.sh >| out.txt` inteiro, enquanto o gate procura `bash ./s.sh >`. Sem casar o texto:
  - o `gate-subagente-sem-gh` cai no cwd do evento. Medido: de B, `cd A && bash ./s.sh >| out.txt` passou de 2 para 0, e o `s.sh` de A fecha a Issue;
  - o `gate-fechar-issue` barra por cwd incerto. `gh pr create --body-file corpo.txt >| log.txt` passou de 0 para 2.
- **A regra única:** o `|` colado num `>` é redirecionamento quando o número de contrabarras logo antes do `>` é par. A lib exporta `pipeDeNoclobber(cmd, i)`, e os dois segmentadores e a leitura antiga com a opção usam a mesma função.
  - Com isso, `echo a\>| gh issue close 1` continua cortado: o `gh` roda no pipeline, e o gate o confere.
  - `echo a >| gh issue close 1` deixa de ser cortado: ali o `gh` é o nome do arquivo e não roda.
- **Na ferramenta PowerShell, nenhum dos segmentadores muda:**
  - o do `gate-fechar-issue` olha a ferramenta (`FERRAMENTA`);
  - o do `gate-subagente-sem-gh` recebe `{ powershell: true }` do `gate-publicacao-destino` quando a linha vem do PowerShell.
- **Volta 2 do revisor:** o mapa do arquivo carregado por `.` ou `source` no `gate-fechar-issue` pedia `noclobber` também na ferramenta PowerShell, e o texto deixava de casar com o do segmentador. Passa a pedir com a mesma condição do segmentador (`FERRAMENTA !== "PowerShell"`). Tarefa 9 do plano.

## Avaliado e descartado

- **Levar os gates de `gh` para a leitura nova.** A leitura nova já lê o `>|` certo, mas também muda o texto de outros segmentos (o `&` depois de `}` e de `)` passa a separar, rodada 22, tarefa 10). Os segmentadores próprios dos gates não acompanham essas mudanças, e cada texto que deixa de casar cai no caminho conservador. Isso trocaria um defeito pontual por uma frente de casamento de texto em três gates. A #752 já dizia o mesmo.
- **Mudar a leitura antiga para todos.** Quebra a referência da invariante D4 da bateria de staging.

## Fora de escopo

- `\>|` com contrabarra lida por escape na leitura antiga: o resultado dos gates já sai certo (D2), e a leitura antiga continua sem escape.
- PowerShell: o `>|` não é operador lá.
- O `cwdDoSegmento` do `gate-subagente-sem-gh` cai no cwd do evento quando o texto não casa (`return projeto`), mesmo depois de um `cd`. Isso é preexistente; a emenda da volta 1 só tira o `>|` dos descasamentos.

## Varredura

`docs/rainforest/varredura/2026-12-02-zerar-issues-23.txt`: a única Issue que casa é a própria #752. Os PRs casados (#741, que criou as duas leituras, e #753, a rodada 22) explicam por que a leitura antiga existe e por que ela ficou de fora do conserto do `>|`. A varredura não trouxe ideia nem decisão nova. O `deriva` dos quatro arquivos não achou âncora perdida.

## Em aberto

Nada.
