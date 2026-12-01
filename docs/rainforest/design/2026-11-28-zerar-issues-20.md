# Rodada 20: `cd` e `pushd` com opção no `cwd-efetivo` (#743)

## Objetivo

Fazer `hooks/lib/cwd-efetivo.cjs` seguir `cd`/`pushd` com opção antes do destino como o shell segue. Medido em 2026-11-28 no `main` `41165e1e`, com `cwdPorSegmento("<forma> M\ntouch f", W)` (sonda em scratchpad):

| forma | bash real | PowerShell 5.1 real | lib hoje (bash / PS) |
|---|---|---|---|
| `cd -P M`, `cd -L M`, `cd -e M`, `cd -LP M`, `cd -Pe M`, `cd -P -L M`, `cd -P -- M` | move (rc 0) | `-P`, `-e`: erro, fica; `-L`: move | W / W, sem incerto |
| `cd -@ M`, `cd -x M` | erro, fica (rc 2) | erro, fica | W / W |
| `cd -Li M`, `cd -Pat M` | — | move (prefixo de `-LiteralPath` / `-Path`) | W / W |
| `cd -Pa M` | — | erro, fica (ambíguo) | W / W |
| `pushd -- M` | move | move | W / W |
| `pushd -n M` | não move (só empilha) | — | W / W |
| `Set-Location -L M`, `Set-Location -Pat M` | — | move | W / W |
| `cd M`, `pushd M` (controle) | move | move | M / M |

A regex `CD` aceita só `--` antes do destino, e `PUSHD`, `SET_LOCATION` e `PUSH_LOCATION` não aceitam nem isso: com opção, o destino casa como a própria opção, ou a regex não casa. O segmento vira não-movedor e o cwd segue o de antes, com `incerto:false`. No `gate-worktree`, um subagente com `cd -P <principal> && touch f` escreve no principal e o gate julga a escrita no worktree.

Pedido do Luís em 2026-11-28 ("recomendado, faz no automatico"). Modo autônomo: as decisões são da sessão, e ele as revisa no PR.

## Decisões fechadas

- **D1 — Opção que o shell aceita e que só muda COMO o `cd` resolve o caminho é seguida com certeza; o mapa fica igual ao de `cd M`.** Bash: no `cd`, palavras de opção só com as letras `L`, `P` e `e` (`-P`, `-L`, `-e`, `-LP`, `-Pe`, repetidas ou não), seguidas ou não de `--`; no `pushd`, só `--`. PowerShell (`ehPowerShell` verdadeiro): no `cd`/`Set-Location`/`sl`/`chdir` e no `pushd`/`Push-Location`, `--` e prefixo sem ambiguidade de `-LiteralPath` (`-L`, `-Li`, ...) ou de `-Path` a partir de `-Pat`, com ou sem `:`.
  - **Porquê:** é o que o shell faz (tabela do Objetivo). Marcar incerto não basta: o `gate-staging-total` usa o cwd do evento no incerto (`gate-staging-total.cjs:371`, D1 da rodada 19), e `cd -P <principal> && git add -A` seguiria passando.
  - **Régua:** equivalência, não "base barra ⇒ head barra": `cwdPorSegmento("<forma> M\n...")` dá o mesmo mapa de `cd M` / `pushd M`, por dialeto e nas duas leituras de `segmentosComAspas`. O exit dos gates segue o mapa nos dois sentidos: do principal, `cd -P <worktree> && git add -A` passa de 2 para 0, porque o shell está no worktree.
- **D2 — Qualquer outra opção antes do destino é movedor INCERTO, nunca "não moveu".** Bash: `cd -@ M`, `cd -x M`, `pushd -n M`, `pushd -P M` e combinações com outras letras. PowerShell: `-P`, `-Pa`, `-e` e qualquer palavra que comece com `-` e não esteja na D1. O cwd vai para o destino resolvido e o segmento fica `incerto:true`, como no destino que não existe em disco.
  - **Porquê:** o resultado depende da plataforma (`-@` existe no bash do Linux com xattr e falha no MSYS) ou do parâmetro (`pushd -n` empilha sem mover). Os gates que barram no incerto (`gate-worktree`) barram, e nenhum gate deduz um cwd certo errado.
  - **Modelo de ameaça (D1 e D2):** protege contra o comando de baixo julgado num diretório onde o shell não está, quando o movedor leva opção. Fica fora, como resíduo declarado:
    - o `gate-staging-total` e os gates que tratam incerto como cwd do evento, nas formas da D2: mesma política de `cd $VAR`, anterior e inalterada;
    - no `gate-worktree`, escrita genérica (`touch`, redirecionamento) depois de movedor incerto não barra; só `git` e CLI que escreve barram no incerto. `cd $V && touch f` já sai 0 no `main` `41165e1e`. Emenda da integração da tarefa 4: o design dizia que o `gate-worktree` barrava todo incerto;
    - os gates que chamam `cwdPorSegmento` sem dialeto (`gate-fechar-issue`, `gate-subagente-sem-gh`) e recebem comando da ferramenta PowerShell: `cd -P B` é lido como bash e segue B, e o PowerShell fica (erro de parâmetro ambíguo). É a classe do "dialeto desconhecido" da rodada 19;
    - `cd` sem destino depois das opções (`cd -P`, vai para o home): segue como hoje, destino `-P` incerto. `cd -P --` e `cd -P -` seguem como na base: a regex não casa e o cwd fica o de antes sem incerto, embora o bash vá para o home ou para o `OLDPWD` (observação da segunda volta do revisor do fluxo);
    - branco que o bash não conta entre o nome e o destino SEM opção (`cd<FF>M`): a base já movia com certeza e o bash dá rc 127. A entrega não piora (medido contra o bash real em 6454 formas pela segunda volta do revisor: 0 regressões);
    - comentário, `--` seguido de outra opção, NBSP/FF depois da opção e parâmetro de caminho repetido no PowerShell voltam ao mapa da base ou ficam incertos (tarefas 7, 8, 10 a 12, emendas da primeira e da segunda volta do revisor do fluxo);
    - branco que o bash não conta em qualquer ponto do segmento cru deixa as opções no lugar, e o segmento é lido como na base (tarefa 14, terceira volta do revisor do fluxo). Isso vale também para o branco dentro do comentário (`cd -P M # c<NBSP>`), que a base erra igual (quarta volta, comentado na Issue #746);
    - `cd` com opção num pipeline (`cd -P M | cat`), em segundo plano (`cd -P M &`) ou com `\ ` no fim: o shell fica, e a lib move com certeza, como a base já faz para `cd M | cat` sem opção. É o preço da régua da D1 (o mesmo mapa de `cd M`). Resíduo aceito pelo Luís em 2026-11-28 (Q1 A do impasse), plantado na Issue #746 para todos os movedores;
    - opção entre aspas (`cd '-P' M`) e destino que começa com `-` depois de parâmetro de caminho do PowerShell (`cd -L -x`) seguem o cwd de antes, igual à base (terceira volta do revisor do fluxo).
- **D3 — Carona da ideia `catraca-staging-perto-do-teto`:** a tarefa do plano que roda `hooks/testa-gate-staging-total.sh` mede o tempo dela com e sem a mutação e grava os dois números no estado. A tarefa leva `timeout: 1200000`, como as tarefas de staging da rodada 19. Se o tempo com mutação passar de 60% desse teto, a medida vira ideia de cortar a propriedade da bateria.
  - **Emenda do plano (leitor cego, 2026-11-28):** a primeira versão punha o `timeout:` só se o tempo passasse de 60% de 900000 ms, mas a rodada 19 já usou 1200000 nas tarefas de staging, e decidir o teto depois da catraca rodar não tem efeito nela.
  - **Porquê:** é o gancho da ideia ("próximo fluxo que mexer na testa-gate-staging-total.sh"), e esta rodada mexe nela.
- **D4 — Versão 2.17.6 (PATCH).** Conserto de trava que já existia, sem contrato novo (`CONTRIBUTING.md`).

## Avaliado e descartado

- **Tirar toda palavra que começa com `-` antes do destino e seguir com certeza:** `cd -@ M` e `cd -x M` falham no bash medido e o shell fica; `pushd -n M` não move. Seguir com certeza erraria nos dois sentidos.
- **Só incerto para qualquer opção:** o staging trata incerto como cwd do evento, e `cd -P <principal> && git add -A` seguiria passando (medido na D1 da rodada 19 para `cd X #c`).
- **#732 nesta rodada:** o caso dela tem a mesma forma do teste `O5` de `hooks/testa-portaria-fluxo-pulado.cjs` (trilho rainforest na raiz, `.gates.json` recente sem vínculo, branch sem fluxo), que a emenda da D1.3 de `portaria-publicacao`, aceita pelo Luís em 2026-11-18, manda barrar. Classificar o trilho por branch abriria o `O5`. A #732 sobe como pergunta, com a recomendada (sinal de recência pelo git em vez do mtime).

## Fora de escopo

- **`cd X <# c #>` e comentário de bloco no PowerShell:** segue como na rodada 19.
- **`popd -n`, `popd +N`, `pushd +N`:** a pilha que a lib não vê já vira incerto (`popd` sem `pushd`, destino `+N` inexistente em disco).
- **Política de incerto do `gate-staging-total`:** anterior, inalterada.

## Varredura

docs/rainforest/varredura/2026-11-28-zerar-issues-20.txt — só a #743 aberta no tema `cwd-efetivo`; a #530 e a #736 (fechadas) são a mesma família e deixaram as regras que esta rodada herda (prefixo sintático, comentário como último grupo de captura, dialeto em `resolverMovedor`). `deriva` em `hooks/lib/cwd-efetivo.cjs`: 11 decisões intactas, 1 perdida (revisita-context-mode D2, sumida antes). A varredura de `portaria` trouxe a #728/#729 e o design `2026-11-18-portaria-publicacao`, que tira a #732 desta rodada. Ideia `catraca-staging-perto-do-teto` casou e entra como D3.

## Em aberto

(nada)

## Pronto quando

- D1: em `hooks/testa-cwd-efetivo.sh`, cada forma da D1 dá o mesmo mapa (cwd e incerto) de `cd M` / `pushd M`, no dialeto em que ela vale e nas duas leituras.
- D2: as formas da D2 dão o destino com `incerto:true`, nunca o cwd de antes com `incerto:false`.
- Em `hooks/testa-gate-worktree.sh`, um subagente com `cd -P <principal> && touch f` sai com exit 2. Em `hooks/testa-gate-staging-total.sh`, do worktree, `cd -P <principal> && git add -A` sai 2.
- `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-worktree.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-fechar-issue.sh`, `node hooks/testa-gate-subagente-sem-gh.cjs`, `bash hooks/testa-gate-publicacao-destino.sh` e `hooks/testa-gate-mensagem-commit.sh` com 0 falhas.
- D3: os dois tempos da bateria de staging (com e sem mutação) gravados no estado.
