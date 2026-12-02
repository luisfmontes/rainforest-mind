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

- **D1 — Trecho isolado não move o shell.** O `segmentosComAspas` passa a registrar o separador de cada fronteira, e o `cwdPorSegmento` reconhece dois trechos isolados:
  - **pipeline** (só bash): o segmento com `|` ou `|&` antes ou depois. O pipeline liga mais forte que `&&` e `||`, então em `cd M && true | cat` o `cd` move (medido: `M`);
  - **lista em segundo plano** (os dois dialetos): todos os segmentos desde a última fronteira `;`, quebra de linha ou `&` até o `&` simples que a fecha. O `&` pega a lista E/OU inteira. Medido no bash: `cd M && true & x=1`, `true && cd M & x=1` e `cd M || true & x=1` ficam em `med746`, e `cd x; cd ../M && true & x=1` fica em `x`.

  O estado (`atual` e `pilhaPushd`) é guardado no começo do trecho e devolvido no fim dele. Dentro do trecho, cada segmento segue o cwd do subshell; os segmentos depois dele voltam ao de antes. `incerto` e `estouro` marcados dentro do trecho ficam marcados.
  - **Porquê:** o bash roda cada elemento do pipeline e a lista em segundo plano num subshell. Sem `lastpipe` (desligado no bash interativo e no `bash -c`), o último elemento do pipeline também.
  - **PowerShell:** pipeline não isola, porque o 5.1 medido move. O `&` isola, porque no 7 vira job, e no 5.1 nada da linha roda.
  - **Chamador sem dialeto.** O `gate-fechar-issue` (linhas 1949 e 2136) e o `gate-subagente-sem-gh` (linha 926) chamam `cwdPorSegmento` sem o terceiro argumento, também pela ferramenta PowerShell. Para eles, o pipeline devolve o cwd de antes **e marca incerto**, porque no PowerShell o `cd` do pipeline move. Quem passa o dialeto (`gate-staging-total`, `gate-worktree`, `gate-publicacao-destino`) recebe o cwd de antes com certeza no bash. O `&` dá o cwd de antes com certeza nos dois casos. O `cwdPorSegmento` distingue pelo tipo do argumento: booleano é dialeto dado; ausente é desconhecido.
  - **Leitura antiga** (`comLeituraAntiga`): a D1 vale igual, porque as duas leituras passam pelo mesmo laço de fronteiras.
- **D2 — Destino que termina em barra, no bash, é incerto.** `cd M\ `, `pushd M\ ` e as formas com opção: o argumento de verdade é `M ` (com espaço). O movedor marca `incerto` sem decidir se `M ` existe. Vale nas duas leituras.
  - **Porquê:** a regex `CD` captura `M\`, e o `path.resolve` tira a barra. O que vem depois dela (espaço, tab ou o fim da linha) muda o destino, e a regex não vê.
  - Não vale no PowerShell: lá a barra não escapa nada, e `cd M\ ` vai para `M`.
  - Só vale com número ímpar de barras no fim (4ª volta do revisor). Em `cd M\\ `, a primeira barra escapa a segunda, e o bash vai para `M\`, que no Windows é `M`. Isso foi medido no bash real. Marcar incerto ali fazia o gate julgar o comando no cwd do evento, e do worktree ele liberava `cd <principal>\\ ; git add -A`, que a base barrava.
- **D3 — O teste de branco que o bash não conta olha o segmento sem o comentário (nas duas leituras).** `brancoDoBash` (`resolverMovedor`) passa a testar o segmento cru cortado em `inicioDoComentarioCru`.
  - Com isso, `cd -P M # c<NBSP>` e `cd -P M 2>&1 # a<NBSP>b` vão para `M` com certeza, como o bash.
  - NBSP colado antes do `#` continua no texto testado, porque aí o `#` não abre comentário (`inicioDoComentarioCru` exige espaço ou tab antes).
- **D4 — Efeito em cada consumidor, nos dois sentidos.** Todos leem o `cwd` e o `incerto` de cada segmento. Depois de um `cd` isolado, o segmento seguinte passa a ser julgado no cwd de antes, que é onde o shell está.
  - `gate-staging-total`: do principal, `cd <worktree> & git add -A` passa a sair 2 (hoje 0). Do worktree, `cd <principal> | cat; git add -A` passa a sair 0, porque o `git add` roda no worktree. Na leitura antiga ele passa `false` também pela ferramenta PowerShell (`gate-staging-total.cjs:342`), e então `cd <principal> | Out-Null; git add -A` isolaria ali. A leitura nova, com o dialeto certo, não isola e barra, e `hooks/lib/duas-leituras.cjs` barra quando qualquer uma das duas barra.
  - `gate-worktree` (subagente): as camadas de git (`alvosBash`) e de escrita (`alvosBashEscrita`) têm laço próprio sobre `resolverMovedor`, fora do `cwdPorSegmento`, e tinham o mesmo defeito. Sonda de 2026-12-01 (repo e worktree de teste, gate da `origin/main` extraído por `git archive` contra o da branch): do principal, `cd <wt> & git commit -m x`, `cd <wt> && true & git commit -m x`, `cd <wt> | cat; git commit -m x` e `cd <wt> & echo x > f` saíam 0 na base. Por isso a peça do isolamento sai como helper da lib (`isoladorDeTrechos`) e os dois laços o usam; com ele, as quatro saem 2. Os controles com `;` continuam 0, e do worktree `cd <principal> | cat; touch f` continua 2 pela citação do caminho do principal. A camada de citação (`segmentosDaRede`) fica sem isolamento: ali ele só deixaria passar mais.
  - `gate-fechar-issue` (repositório do `gh pr merge`), `gate-publicacao-destino` (repositório de destino) e `gate-subagente-sem-gh`: o repositório resolvido passa a ser o do cwd de antes do `cd` isolado.
  - `heredoc.cjs` e `tokens-comando.cjs` só repassam o resultado.
- **D5 — Comentário desatualizado de `hooks/testa-bloqueio-fluxo.cjs:377`.** "sem ele, vale o mtime < 24 h" passa a dizer a recência pelo git da rodada 21.
- **D7 — Revisor e tester não abrem janela nem rodam carga em paralelo** (decidido pelo Luís em 2026-12-01: "não deixa repetir de novo"). Na 4ª revisão, o revisor rodou quatro cópias de um harness com `spawnSync` sem `windowsHide`, mais uma bateria em paralelo. Isso abriu 72 janelas do Windows Terminal que ele não conseguia fechar, e o PC travou. `agents/revisor.md` (e4) e `agents/tester.md` passam a exigir `windowsHide: true` em todo processo disparado por harness próprio e uma bateria ou lote por vez.
- **D6 — Versão PATCH.** Conserto de leitura, sem contrato novo. Sobe uma casa a partir da versão da `main` no fim da rodada (a 2.18.1 do PR #751 está em CI).

## Emenda da volta 2 do revisor do fluxo (2026-12-01)

- **O `&` só fecha o grupo colado a ele.** Com `;` ou quebra de linha entre o `}`/`)` e o `&` (`if ($true) { 1 }; & $g add -A`), o `&` é o call operator do PowerShell, e a emenda da volta 1 o comia: o staging deixou de ver o comando dinâmico (base 2, branch 0). Entre o fecho do grupo e o `&` passa a valer só espaço ou tab.
- **A barra no fim também não escapa na leitura antiga vinda do PowerShell.** A opção da volta 1 passa a se chamar `ferramentaPowerShell` e desliga as duas leituras de bash que não valem ali: o isolamento do pipeline e a D2. Do principal, `cd <wt>\; git add -A` voltou a sair 0.
- **`\>|` é um `>` literal seguido de pipeline**, e **`>& arquivo` é redirecionamento** (a forma antiga de `&>`; preexistente na base, que não reconhecia `cd X >& f` como movedor). Medido no bash real: `echo a\>| cd M; x` fica onde estava, e `cd M >& f; x` vai para `M`.

## Emenda da revisão de segurança do commit 123a5dfb (2026-12-01)

- **O `|` de `>|` não corta o segmento.** As voltas 1 e 2 cortavam a linha em `>|` e classificavam o corte como `;`. Assim, em `echo a >| cd <wt>; git add -A`, o `cd` virava comando e movia, e o staging liberava o `git add -A`. No bash, o `cd` é o arquivo do `>|` e o `git add -A` roda no principal (base 2, branch 0). O `|` depois de `>` não escapado fica no segmento, e `semRedirecionamentos` consome `>| arquivo`.
- **O escape se conta, não se adivinha.** O segmentador guarda as posições que o escape tornou literais (`escapados`). `\>|` é pipeline; `\\>|` é redirecionamento, porque a contrabarra dupla escapa a si mesma. Medido no bash real: `echo a\\>| cd M; x` fica, `echo a\\>| f; cd M; x` vai para `M`, e `cd M >|f; x` vai para `M`.
- **Só a leitura nova junta o `>|`.** A leitura antiga carrega a invariante da bateria do staging: o que a base `e9d2b14e` barra, o head barra. A base cortava em `>|` e barrava `>|git add echo -A`. Com as duas leituras juntando, o head liberou esse comando, e a propriedade reprovou. Pelo bash o head estava certo (o comando é `add`), mas a invariante não afrouxa: a leitura antiga continua cortando ali, e o gate barra se qualquer leitura barrar.

## Emenda da volta 3 do revisor do fluxo (2026-12-01, quarta rodada decidida pelo Luís)

- **No PowerShell, o `&` depois de `}` é sempre o call operator.** `fechaGrupo` (tarefas 10 e 11) só olhava o que havia entre o `}` e o `&`. Com só espaço no meio (`if ($true) { 1 } & $g add -A`), ele comia o `&`, e o staging deixava de ver o `git` dinâmico (base 2, head 0). O segmentador passa a saber se a linha veio do PowerShell, pelo dialeto ou pela ferramenta na leitura antiga (`ferramentaPowerShell`), e ali não consulta `fechaGrupo`. No bash, `{ true; } & git add -A` continua separando.
- **O `gate-fechar-issue` passa a ferramenta à lib**, como o staging já fazia. Sem ela, `cwdPorSegmento` não sabia o dialeto, e `Set-Location X | Out-Null` virava incerto no PowerShell: a `--body-file` relativa barrava sem motivo. Com a ferramenta, o pipeline move no PowerShell. No Bash o gate segue sem dialeto, e o `cd` de pipeline fica incerto. Com `shopt -s lastpipe`, o último elemento do pipeline move de verdade, e neste gate errar para o lado de barrar custa pouco (revisão de segurança do commit `0d0e8f2b`).
- **O `&` depois de grupo no PowerShell não abre brecha.** A revisão de segurança do `0d0e8f2b` notou que, no pwsh 7, `(cd X) & y` põe o grupo em segundo plano, e o call operator leria o `cd` como aplicado. Só que o `cd` dentro de grupo já marca incerto (`contemSubshellOuGrupo`), e com cwd incerto o gate julga na pasta do evento. Medido na lib com `(cd A)`, `{ cd A }`, `& { cd A }`, `if (...) { cd A }` e `(Set-Location A)`, cada um seguido de `& git add -A`: incerto nas duas leituras. O caso 746-st17 do staging fixa o comportamento.
- **A pilha de `pushd` não se copia a cada trecho isolado.** O isolador copiava e comparava a pilha inteira em todo pipe, e o custo crescia com a pilha vezes os pipes (120 KB: 5,9 s contra 1,2 s da base). Agora o `resolverMovedor` registra cada push e cada pop num diário, e o isolador desfaz só o que veio depois da marca. O `path.resolve` também só roda quando o texto do cwd mudou. Medido com 6.000 `pushd` e 6.000 pipes: 1,5 s, contra 1,9 s da base e 83 s do HEAD anterior.
- **A Issue #752 trata os gates de `gh` que só usam a leitura antiga** e ainda cortam em `>|`. Eles estão fora deste diff, e levá-los à leitura nova é outra frente.

## Fora de escopo

- `git > f add -A` (preexistente na base): o `analisaGit` do staging lê o redirecionamento antes do subcomando como se fosse o subcomando, e o `add` passa. A forma exige um redirecionamento entre o `git` e o verbo, e a família é a do leitor de subcomando do staging, não a do isolamento da #746. Resíduo aceito, medido pela volta 3 do revisor.

- `}` solto como argumento (`cd M && echo } & y`, `echo } | cd M; y`): o segmentador o corta como fecho de grupo, e o separador da lista se perde. A base erra igual, e a forma exige `}` sem aspas fora de grupo. Resíduo aceito, medido pela volta 2 do revisor.

- `lastpipe`: vem desligado em todo bash. Uma linha que liga `shopt -s lastpipe` antes e põe o `cd` no fim do pipeline mudaria de verdade o cwd. A D1 dá o cwd de antes com certeza nesse caso. Resíduo aceito: é forma deliberada, e a portaria protege contra esquecimento, não contra contorno.
- `coproc` e substituição de processo (`<(cd M)`): já marcados incertos pelo `contemSubshellOuGrupo` ou fora da família da #746.

## Emenda da volta 1 do revisor do fluxo (2026-12-01)

- **`>|` não é pipeline.** O `|` do redirecionamento com noclobber fechava o segmento como `"|"`, e `cd <principal> >| /dev/null; git add -A` do worktree passou de 2 para 0 no staging. Medido no bash real: `cd M >| /dev/null` vai para `M`. O separador depois de `>` passa a ser `";"`, como a base lia.
- **Na leitura antiga do staging, o pipeline do PowerShell move.** O `gate-staging-total` segmenta a ferramenta PowerShell como bash na leitura antiga (`ehPowerShell` falso), e a D1 isolava ali. `Push-Location <wt> | Out-Null; git add -A` do principal passou de 0 para 2. O `cwdPorSegmento` ganha a opção `ferramentaPowerShell`, e o staging a passa quando a ferramenta é PowerShell.
- **`&` depois de `}` ou `)` fecha o grupo** (preexistente na base `c4bff912`). O `&` grudava no comando seguinte (`" & git add -A"`), e o staging não via o git: `{ true; } & git add -A` do principal saía 0. O `&` passa a marcar o segmento do grupo como `"&"`. `{ cd X; } & y` dá `y` incerto, porque o `cd` do grupo já marca incerto.
- **Comparação do pipeline por `path.resolve`.** Com o cwd do chamador em barra normal, `cd . | cat` sem dialeto marcava incerto.

## Avaliado e descartado

- **Marcar incerto todo segmento depois de um `cd` isolado, em vez de voltar ao cwd de antes.** Seria mais simples, mas o incerto faz os gates somarem o principal aos alvos, e o `git add -A` legítimo do worktree depois de um `cd X | cat` passaria a barrar. O bash não deixa dúvida aqui: o shell fica onde estava.
- **Tratar o pipeline como isolado também no PowerShell.** A medição do 5.1 mostrou que `cd M | Out-Null` move. Isolar ali daria o cwd errado com certeza.
- **Resolver `M ` (com espaço) e deixar o `existsSync` decidir, para o `cd M\ `.** Daria certo no caso medido (`existsSync` de `M ` dá falso), mas depende de a lib reconstruir o argumento que o bash monta depois da barra. O incerto não depende.
- **Isolar só o segmento que termina em `&`.** Foi a primeira versão desta D1. A medição mostrou que o `&` põe a lista E/OU inteira em segundo plano, e `cd <worktree> && true & git add -A` do principal continuaria saindo 0.

## Varredura

docs/rainforest/varredura/2026-12-01-zerar-issues-22.txt: só a #746 aberta no tema. A #743 (PR #747) e a #736 (PRs #741 e #744) fecharam a retirada de opção do movedor e o comentário depois dele; esta rodada não mexe nas duas regras, só no que vem depois do segmento isolado e no teste de branco. A única ideia casada no `ideias.jsonl` (`pipeline-livros-planilha-obsidian`) é de outro assunto.

## Em aberto

(nada)
