# Rodada 24: o gate de publicação lê o heredoc como dado no mapa de cwd e diz o que concluiu (#780)

## Objetivo

Fazer o `gate-publicacao-destino` achar o repositório certo do `gh` quando um heredoc vem antes dele no mesmo comando, e fazer a mensagem de bloqueio dizer o que o gate concluiu sobre cada destino, e por quê (#780).

Medido em 2026-12-07 no `main` `d3b79717`. A caixa de areia tem um repositório com remoto `github.com/dono/priv`, com um worktree, e um termo sintético na lista privada. O `gh` é um dublê que registra cada chamada. O comando é `cd <rascunho> && python - <<'PY'` + corpo + `PY` + `cd <worktree> && gh pr edit 609 --body-file <corpo com termo>`, e o cwd do evento é o checkout principal:

| corpo do heredoc | `gh` respondendo privado | `gh` respondendo público | `gh repo view` chamado |
|---|---|---|---|
| `p = 1` | exit 0 | exit 2 "público" | sim |
| `print("it's ok")` | **exit 2 "desconhecida"** | exit 2 "desconhecida" | **não** |
| `# don't` | exit 0 | **exit 0** | **não** |
| (sem heredoc, `cd <worktree> && gh ...`) | exit 0 | exit 2 "público" | sim |

A causa é uma só. O mapa de cwd por segmento (`cwdPorSegmento`, leitura antiga) lê o corpo do heredoc como shell:

- com parêntese no corpo (`f(1)` basta), tudo o que vem depois sai `incerto`. Com destino incerto, `visibilidadeDoDestino` devolve `desconhecida` sem perguntar ao `gh`. Esse é o caso da #780, e pega quase todo heredoc de Python;
- com uma aspa simples solta num comentário (`# don't`), o segmento do `gh` casa com um trecho cujo cwd é a pasta de rascunho, que não é repositório. Sem destino, o gate libera. **É falha aberta**: o termo privado vai para um repositório público com exit 0.

## Decisões fechadas

Modo autônomo: o Luís respondeu "vai no automatic" à rodada Q1 a Q4 de 2026-12-07, e as quatro seguiram pelas recomendadas. Cada decisão vai no PR em "Decidido sem você", para veto.

Para quem e quando: para o agente que publica texto por `gh` num comando com heredoc antes, no momento em que o gate decide. A rotina convive com a existente: comando sem heredoc lê o mesmo mapa de hoje.

- **D1 — O mapa de cwd do gate é montado sobre o texto com os corpos de heredoc mascarados.** `conferirGhLeitura` chama o `cwdPorSegmento` com o resultado de `mascararCorposDeHeredoc` (o mesmo `mascarado` que já calcula para o `GH_REPO`), não com o texto cru. Segmento que não casa no mapa mascarado procura no mapa cru, como hoje.
  - **Porquê:** a máscara já é o contrato dos outros quatro gates sobre o que é dado e o que é código. Ela mantém como código o corpo que vai para shell. Medido no spike: `. /dev/stdin <<'EOF'`, `source /dev/stdin <<EOF`, `cat > t.sh <<'EOF'` seguido de `. t.sh` e `bash <<'EOF'` com `cd <outra pasta>` no corpo dão a mesma pasta nos dois mapas.
  - O mapa cru como reserva cobre o `gh` citado dentro de um corpo de dado (`cat > n.md <<'EOF'` + `gh pr edit 1 --body termo`). No mapa mascarado esse texto some, e sem a reserva o segmento sairia incerto: barraria num repositório privado, o que hoje não acontece.
  - A segmentação continua sobre o texto cru, como manda o comentário de `conferirGhLeitura` (o `gh` das linhas depois do delimitador não pode sumir).
- **D2 — Só o gate de publicação muda (Q1 A).** A lib `cwd-efetivo` fica como está. Uma tarefa mede os outros sete consumidores dela (`gate-bateria-sem-timeout`, `gate-fechar-issue`, `gate-issue-no-pr`, `gate-mensagem-commit`, `gate-staging-total`, `gate-subagente-sem-gh`, `gate-worktree`) com o corpo `print("it's ok")` e com `# don't`. Consumidor com o mesmo defeito vira Issue, com a medida.
  - **Porquê:** a lib tem oito consumidores e duas leituras. Mudar ali mexe no contrato de todos, e a falha aberta medida é deste gate.
- **D3 — Modelo de ameaça.** O gate protege contra o agente de boa-fé que publica, por `gh`, texto com termo da lista privada num repositório público, porque o gate leu o repositório errado. Também protege contra o efeito oposto: barrar publicação legítima em repositório privado.
  - **Fora:** corpo de heredoc que muda o diretório do shell atual por um consumidor que a máscara não reconhece (as formas da #737), e ofuscação deliberada (montar o `cd` por variável, `eval` de texto calculado). Essas ficam com a #737, que inverte o padrão da máscara.
- **D4 — A mensagem de bloqueio ganha o bloco "Como o gate concluiu" (Q2).** Uma linha por destino considerado, com o lugar (pasta, `owner/repo` do `--repo`, do `GH_REPO` ou da URL), a conclusão (privado, público ou desconhecido) e o motivo. Os motivos cobrem todo ramo que dá `desconhecida`:
  - destino incerto: "o comando muda de diretório num trecho que o gate não acompanha; o `gh` não foi consultado", com a pasta que o gate considerou;
  - pasta sem repositório git, ou repositório sem remoto do GitHub (com o `gitTop` usado);
  - para cada `owner/repo` (com o nome do remoto, quando vem de remoto): a resposta do `gh repo view`, que pode ser privado, público, público por cache, exit N, `gh` não encontrado ou resposta ilegível;
  - `RAINFOREST_GATE_SEM_REDE=1`: rede desligada, o `gh` não foi consultado;
  - repositório `?` (`--repo`, `GH_REPO` ou URL que o gate não lê): "destino não legível".
  - **Porquê:** o pedido 2 da #780. Sem o motivo, quem recebe o bloqueio não sabe se a trava é real ou é falha do gate, e o caso da #780 terminou com o gate desligado no projeto.
- **D5 — O bloco entra nos três caminhos que podem dar `desconhecida` (Q3).** São o `gh` segmentado (`conferirGhLeitura`), a rede do `gh` perdido (`conferirGhPerdido`) e o bloqueio de arquivo ou commit (`bloqueia` → `mensagemBloqueio`). No último, o bloco substitui a linha "visibilidade desconhecida — bloqueado por precaução" e mantém a sugestão de `visibilidade-repo` para repositório sem remoto do GitHub.
  - **Porquê:** os três caminhos dão a mesma conclusão com a mesma mensagem muda. Consertar só o do `gh` deixaria o commit com o defeito que a #780 descreve.
- **D6 — Prova na bateria `hooks/testa-gate-publicacao-destino.sh`, pelo `confere702`.**
  - O caso da #780 (corpo `print("it's ok")`) sai exit 0 com o `gh` respondendo privado e registra `repo view` no arquivo de invocações; com o `gh` respondendo público, sai exit 2 com "público".
  - O caso da falha aberta (`# don't`) sai exit 2 com o `gh` respondendo público.
  - Os quatro guardas do D1 saem exit 2: cwd do evento privado, corpo com `cd <repo público>`, `gh` com termo depois. O destino é decidido por `GH_RESPONSES` por `owner/repo`.
  - O `gh` citado num corpo de dado, em repositório privado, sai exit 0.
  - A mensagem: o caso incerto nomeia a pasta e "não foi consultado"; o `gh` com exit 1 nomeia o `owner/repo` e o exit; o repositório sem remoto do GitHub nomeia o `gitTop`; `RAINFOREST_GATE_SEM_REDE=1` diz que a rede estava desligada.
  - **Mutação:** voltar o `cwdPorSegmento` para o texto cru deixa vermelho o caso da #780 com `gh` privado.
- **D7 — Versão PATCH, 2.27.2.** Conserto de leitura e de mensagem, sem contrato novo.

## Emenda da revisão de segurança do commit `057f2edf` (2026-12-07)

A revisão automática apontou que o mapa mascarado esconde o `cd` de um corpo que roda no shell atual por um caminho que a máscara não segue. Medido com o cwd do evento num repo privado, corpo `cd <repo público>` gravado em `t.sh` por `cat > t.sh <<'EOF'`, e `gh pr edit` com termo:

| depois do heredoc | base `d3b79717` | `057f2edf` |
|---|---|---|
| `f=t.sh; source "$f" && gh ...` | exit 2 (consulta `dono/publico780`) | **exit 0** (só `dono/priv`) |
| `eval "$(cat t.sh)" && gh ...` | exit 2 | **exit 0** |

Isso é regressão desta rodada, não resíduo da #737: a base barrava. O D1 ganha a soma condicional. Quando o texto que a máscara apagou tem `cd`, `pushd`, `popd`, `chdir` ou `Set-Location`, e o texto fora dos corpos tem `source`, `.`, `eval` ou `exec`, o mapa cru **soma** aos destinos do segmento, e o pior decide. Sem as duas condições, vale o D1 como estava. A união incondicional, a outra sugestão da revisão, foi descartada (ver abaixo). O resíduo do D3 encolhe: a forma que muda o diretório sem nenhuma das palavras acima (ex.: `cd` montado por variável dentro do corpo) continua com a #737.

A segunda revisão automática, sobre a própria emenda, apontou grafias que a regex não reconhece. São `\cd`, `'cd'`, `"source"` e `\eval`, além do corpo referenciado depois por caminho ou variável. Ela sugeriu `somarCru = textoDoMapa !== texto`, isto é, somar o mapa cru sempre que a máscara mudou algo. A sugestão foi descartada: todo heredoc mascarado voltaria a trazer o incerto do mapa cru, e a #780 reabriria inteira.

**A emenda foi simplificada pela terceira revisão (commit `bc596f59`).** A condição sobre o corpo saiu: o mapa cru soma sempre que há corpo mascarado **e** o texto de fora tem `source`, `.`, `eval` ou `exec`. Isso remove uma regex em vez de somar outra, e fecha as grafias do `cd` (`\cd`, `'cd'`, `cd` por variável). O caso da #780 não tem nenhuma das palavras, e continua saindo 0. O custo é um falso positivo possível, só com termo privado no texto: heredoc com parêntese seguido de `source venv/bin/activate`. As grafias ofuscadas da palavra de execução (`\source`, `"eval"`) e o corpo executado por referência sem nenhuma delas ficam como resíduo da #737, pela regra de parada do plano.

## Emenda da revisão do fluxo (2026-12-07)

O revisor do fluxo aprovou (`VEREDITO: ok`) com quatro achados.

- **O `.` como argumento (achado 1, tarefa 6) fica como falso positivo aceito.** O `executaNoShellAtual` casa o `.` como argumento (`find .`, `ls .`, `git add .`). Isso soma o mapa cru e devolve o sintoma da #780 nesse caso.
  - Medido: `find . -name x` numa linha antes do heredoc com `print(f(1))`, em repo privado, sai 2.
  - A primeira tentativa restringiu o `.` à posição de comando (`9f7ccbbe`). A revisão de segurança apontou `if . f`, `builtin . f` e a crase; o `1fd8ad13` acrescentou essas. A revisão seguinte apontou `case ... )`, `time -p` e `command -p`.
  - Enumerar as posições de comando do shell com regex não converge. A regra volta à forma fechada: o `.` conta em qualquer posição depois de espaço, separador ou crase.
  - O falso positivo só morde com três coisas no mesmo comando: heredoc com parêntese no corpo, um `.` como argumento e termo privado no texto publicado. O contorno é rodar o `find .` ou o `git add .` em comando separado.
  - Os guardas `. "$f"`, `builtin . "$f"` e `if . "$f"` entram na bateria.
- **O `.` na mesma linha do heredoc** (`ls . ; python - <<'PY'`) faz a própria máscara manter o corpo como código, porque ela lê o `.` como possível `source`. É contrato da `hooks/lib/heredoc.cjs`, fora do diff, e foi para a #790.
- **Delimitador sem aspas (`<<PY`) com `# don't` no corpo e destino público sai 0, na base e no head (achado 3, preexistente).** A máscara só vale com delimitador entre aspas. É falha aberta anterior a esta rodada, fora do diff, e foi para a #790.
- **O bloco da mensagem no caminho do `gh` perdido ganhou caso na bateria (achado 4).**
- **`\source` ofuscado (achado 2)** é o resíduo da #737 já declarado.

## Avaliado e descartado

- **União incondicional dos mapas mascarado e cru (sugestão da revisão de segurança).** Devolve a #780: o mapa cru põe o `gh` do caso `print("it's ok")` como incerto, e o pior decide. A soma fica condicionada a um corpo que muda de diretório e a uma execução no shell atual.

- **Consertar na lib (`cwdPorSegmento` ignorando corpo de heredoc para todos).** Descartado pelo D2. A lib tem oito consumidores e a leitura antiga é referência da invariante D4 da bateria de staging (rodada 23). Mudar ali é outro fluxo, com a medida do D2 como entrada.
- **Só o mapa mascarado, sem reserva no mapa cru.** Medido no spike: o `gh` citado dentro de um corpo de dado fica sem casamento e sairia incerto, um falso positivo novo em repositório privado.
- **Tratar `incerto` como "perguntar ao `gh` pelo cwd provável".** Descartado: `incerto` é exatamente o caso em que o gate não sabe qual é a pasta, e perguntar pela pasta errada é a falha aberta que o caso `# don't` mostrou.

## Fora de escopo

- **A inversão da máscara de heredoc (#737).** É decisão de contrato dos quatro gates e tem o próprio brainstorm, o próximo depois deste fluxo (Q4). Os furos dela são o resíduo declarado no D3.
- **O `mudaDir` da rede do `gh` perdido.** Continua marcando incerto com qualquer `cd` no texto, corpo de heredoc incluído. A rede só roda quando a segmentação perdeu um `gh`; com o D5, a mensagem passa a dizer que foi isso.
- **Religar o `gate-publicacao` no projeto em que foi desligado em 2026-12-05.** É do usuário. O PR lembra.
- **A #762** espera a leitura do critério ao fim da janela de 56 dias do ranking ligado em 2026-12-04 (por volta de 2027-01-29).

## Varredura

docs/rainforest/varredura/2026-12-07-zerar-issues-24.txt — termos `cwdPorSegmento`, `heredoc`, `visibilidade desconhecida`, `gate-publicacao`. Não achou Issue, PR nem ideia sobre o mapa de cwd ler corpo de heredoc. A única ideia casada (`gate-publicacao-nao-tem-como-confirmar-que-e-id`) é de outro detector. O `deriva` dos dois arquivos lista as decisões do `gate-publicacao-gh` (D1 a D4) intactas no gate. O D4 de lá ("o cwd é o do segmento: `cd` antes do `gh` conta", emenda de 2026-11-13) é o que este D1 conserta, porque o heredoc antes do `cd` tirava o cwd certo do segmento.

## Medida do D2

Medido em 2026-12-07, base `d3b79717`, chamando o `cwdPorSegmento` com a mesma leitura e as mesmas opções de cada gate. O comando é `cd <rascunho> && python - <<'PY'` + corpo + `PY` + `cd <worktree> && <comando conferido>`. Cada coluna de heredoc diz o que o segmento do comando conferido recebe, por casamento exato do texto. Com o corpo `p = 1`, todos recebem o worktree.

| gate | chamada ao mapa | texto | heredoc print(it's) | heredoc # don't | conclusão |
|---|---|---|---|---|---|
| gate-bateria-sem-timeout | hooks/gate-bateria-sem-timeout.cjs:337 (só `segmentosComAspas`) | não usa o mapa | — | — | não afetado |
| gate-fechar-issue | hooks/gate-fechar-issue.cjs:2150 | cru, leitura antiga | worktree, incerto (`cwdDoSegmento` devolve null) | sem casamento exato (null) | afetado: o `gh issue close` perde o cwd, #789 |
| gate-issue-no-pr | só `normalizarMsys` | não usa o mapa | — | — | não afetado |
| gate-mensagem-commit | hooks/gate-mensagem-commit.cjs:323 (só `segmentosComAspas`, texto mascarado) | não usa o mapa | — | — | não afetado |
| gate-staging-total | hooks/gate-staging-total.cjs:371 | mascarado | worktree | worktree | não afetado |
| gate-subagente-sem-gh | hooks/gate-subagente-sem-gh.cjs:934 | cru, leitura antiga | worktree, incerto | sem casamento exato (cai no cwd do payload) | afetado: arquivo executado resolvido no cwd do payload, #789 |
| gate-worktree | hooks/gate-worktree.cjs:2262 | cru, leitura nova | worktree, incerto (CLI que escreve barra) | worktree | afetado: falso positivo com parêntese no corpo, #789 |

## Em aberto
