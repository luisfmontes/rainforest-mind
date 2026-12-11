# Máscara de heredoc: corpo é dado só quando vai para consumidor conhecido (#737, #789, #790)

## Objetivo

Inverter o padrão da máscara de heredoc (`hooks/lib/heredoc.cjs`). Hoje o corpo é dado, e só é analisado quando a lib reconhece um jeito de executar o arquivo gravado, uma lista que não fecha: 24+ formas apareceram em revisões. Pelo desenho novo, o corpo só é dado quando vai para um consumidor de uma lista fechada. No mesmo passo, os três gates da #789 passam a montar o mapa de cwd sobre o texto mascarado, e as duas formas da #790 (delimitador sem aspas e `.` solto) deixam de manter o corpo como código.

Brainstorm em modo autônomo: o Luís mandou seguir pelas recomendadas até o merge. Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto. Os fatos vêm do levantamento de 2026-12-10, sobre 8.625 comandos Bash únicos com `<<` nos transcripts desde 01/11. O medidor é uma cópia da lib conferida com 0 divergências contra a lib real. Os scripts estão no scratchpad da sessão (`heredoc-medida/`).

## Decisões fechadas

- **D1 — Três classes de destino, não duas: `inerte`, `naoshell`, `analisado`** — uma função nova, exportada, `classificarDestinoDoHeredoc(cmd, i, h, fimH)`, troca a cadeia de condições de `mascararCorposDeHeredoc` (`hooks/lib/heredoc.cjs:848-870`). A assinatura de `mascararCorposDeHeredoc` e a opção `scriptNaoShell` ficam como estão. Porquê: a regra literal da #737 manda `python -` e `node -` para "analisado", e o corpo deles volta a ser lido como shell. Isso desfaz o conserto da #780: medido, `cd r && python - <<'PY'` com `print(f(1))` deixa o `gh` seguinte incerto. E desfaz a D6 da zerar-issues-17: `os.system('git add -A')` passa de exit 2 para exit 0 no `gate-staging-total`. Com três classes, 47 das 51 formas da #737 barram; a literal barra 27, e hoje barram 10. (Decidido pela sessão.)
- **D2 — Lista fechada de consumidores `inerte`** (corpo é dado em todos os gates):
  1. `git commit -F -` e `git commit -F <arq>`;
  2. `gh … --body-file -`, `--body-file <arq>`, `-F` e `--notes-file`;
  3. `cat` ou `tee` para arquivo, quando todo uso do nome é inerte, sem pipe nem `$(`/crase antes;
  4. `cat` em stdout no topo;
  5. leitores isolados do arquivo (`cat head tail wc ls rm stat test [ grep file sha256sum md5sum du od cygpath echo printf true`), fora de pipe e de `$(…)`;
  6. `git` com subcomando interno, sem `-c`, `--config-env` ou `GIT_CONFIG_*`;
  7. nenhum uso do nome, com o resto do comando todo feito de comandos conhecidos.

  Porquê: é a lista que o levantamento mediu. Fora dela, o destino é `naoshell` ou `analisado`. (Decidido pela sessão.)
- **D3 — `naoshell` é o stdin ou o arquivo executado só por `python`, `python3`, `py`, `node`, `perl`, `ruby`, `deno` ou `bun`** (`INTERPRETADORES_NAO_SHELL`, `hooks/lib/heredoc.cjs:637`). O mesmo vale para interpretador não-shell no resto que não nomeia o arquivo. O corpo é dado em todos os gates, e o `gate-staging-total` lê só os trechos `git` dele (`mascaraSoGit`). Porquê: é a D6 da zerar-issues-17, generalizada. Com isso, 1.436 heredocs de hoje (`cat > t.py` + `python t.py`, lidos como shell) passam a dado. Esse afrouxamento é aceito, pela mesma lógica da #780. (Decidido pela sessão.)
- **D4 — O resto do comando é julgado inteiro, não só pelo nome do arquivo.** Comando desconhecido no resto faz o corpo ser `analisado`. Porquê: com uso só literal escapam `node t`, `python -m t`, `sh *.sh`, `while read`, `git config alias`, `awk -f` e `lua`. Julgar o resto inteiro fecha 7 formas a mais (de 32 para 39) e custa cerca de 76 heredocs no corpus. (Decidido pela sessão.)
- **D5 — Construções duvidosas na linha do heredoc tornam o corpo `analisado`:**
  - `${` multilinha ou com aspa solta;
  - crase;
  - `$((`;
  - `<(` e `>(`;
  - aspa desbalanceada depois do delimitador;
  - `>&N` com N ≥ 3 (forma nova, `exec 3>t.sh` + `cat >&3`);
  - heredoc sem fechamento.

  O `${` vale só multilinha ou com aspa solta, para o controle `R3b` (`${x:-$'\''}<<'A'`) continuar passando. Porquê: a #737 pede isso, e o `${` simples de uma linha não é o vetor. (Decidido pela sessão.)
- **D6 — Delimitador sem aspas cujo corpo não tem `$` nem crase segue as mesmas classes do citado (#790, item 1).** Com `$` ou crase no corpo, ele é `analisado`. Porquê: um corpo sem expansão é idêntico ao citado. No corpus são 141 heredocs desse tipo, e 6 não têm expansão. A fixture `736-b4` do `gate-bateria-sem-timeout` ganha `$(bash hooks/testa-…)` no corpo para manter a intenção do D3 dela. (Decidido pela sessão.)
- **D7 — O `.` só conta como `source` em posição de comando, na máscara e no `gate-staging-total` (#790, item 2).** Porquê: o `.` como argumento (`ls .`, `find .`) mantinha o corpo como código. E 81 dos 104 bloqueios novos que a inversão causaria no staging são prosa com `.` no começo de frase lida como `source`. Sem este conserto, o custo da inversão cairia quase todo aí. (Decidido pela sessão.)
- **D8 — Os gates da #789 montam o mapa de cwd sobre o texto mascarado, com o cru de reserva** (a forma da #780). São eles `gate-fechar-issue`, `gate-subagente-sem-gh` e `gate-worktree`. `gate-fechar-issue` e `gate-subagente-sem-gh` trocam `linhaDoHeredocTemInterpretador` pela classe da D1. No `gate-worktree`, o `porSegmento` usa o mesmo texto do `procuraCLI`. Porquê: com a D1, o texto mascarado preserva os segmentos de fora do corpo, e o casamento por texto (`item.seg.trim() === alvo`) continua valendo. (Decidido pela sessão.)
- **D9 — No `gate-staging-total`, o corpo `analisado` ganha uma segunda leitura "só trechos git", por duas passadas** (`hooks/lib/duas-leituras.cjs`), não por texto anexado. Porquê: fecha `awk -f`, `sed -f`, `npx tsx`, `lua` e `php` sem quebrar a invariante de mesmo comprimento da máscara. (Decidido pela sessão.)
- **D10 — Dado de stdin de executor com script próprio continua passando** (`python script.py < dados.txt`, `cat dados.txt | node x.js`, `sh x.sh < dados.txt`), reusando `executorDeStdin` (`hooks/lib/heredoc.cjs:507`). Porquê: são seis casos da `testa-gate-staging-total.sh` que o protótipo quebrava por não distinguir o heredoc que é o script do heredoc que é o dado. Esses casos não mudam de fixture. (Decidido pela sessão.)
- **D11 — Critério de pronto: uma seção nova em `hooks/testa-gate-staging-total.sh` com as 47 formas saindo exit 2**, e os controles saindo 0: `git commit -F -`, `cat > n.md` + `gh --body-file`, só gravar, e `python - <<'PY'` com `print(1)`. As baterias dos sete consumidores da lib terminam com 0 falhas. Porquê: é o critério da #737 sem as quatro formas da D12. (Decidido pela sessão.)
- **D12 — As quatro formas que dependem de código de outra linguagem chamando git saem desta rodada e viram Issue própria:** `os.execvp('git',['git','add','-A'])`, caminho com espaço, comentário entre os literais e `%w[]` do Ruby. Porquê: elas dependem do `trechosDeListaGit` (D5 da zerar-issues-17, `hooks/lib/heredoc.cjs:736`), não da classe do destino. A inversão não as alcança. (Decidido pela sessão.)
- **D13 — Versão MINOR (2.30.0)** — o contrato de sete gates muda (`CONTRIBUTING.md:319`). README, CHANGELOG e os dois manifestos (Claude e Codex) acompanham. Era 2.29.0; o PR #802 (endereço de sessão no mod) ficou com ela. (Decidido pela sessão; número corrigido em 11/12.)
- **D14 — Teto de corpo analisado: acima dele, os sete gates barram antes de segmentar.** A lib exporta `tetoDoAnalisado(cmd)`, que soma bytes e linhas dos corpos de classe `analisado` (a mesma `classesDoComando`, com cache; fora do orçamento de heredocs, todo corpo conta). Os sete consumidores (`gate-bateria-sem-timeout`, `gate-fechar-issue`, `gate-mensagem-commit`, `gate-publicacao-destino`, `gate-staging-total`, `gate-subagente-sem-gh` e `gate-worktree`) chamam-na na entrada, antes de qualquer trabalho por segmento, e barram com exit 2 e a mensagem "corpo de heredoc lido como código passa de <teto>; grave o script com a ferramenta Write e rode o arquivo noutro comando". Os valores moram em constantes da lib e saem da calibração da D15, com piso de 32 KB e 1.000 linhas. Porquê: escolha A da Q1 da revisão 5, decidida pelo Luís ("segue no automático", 11/12). No corpus de 9.335 comandos com `<<` desde 01/11, o maior corpo analisado tem 29,8 KB, 840 linhas, 7 `cd` e 6 `gh`, e nenhum comando passa do orçamento de heredocs: o piso não barra nenhum. O medidor foi conferido com controle positivo (17 heredocs → fora do orçamento, `analisado`) e controle inerte, e com 0 comandos em erro. (Decidido pelo Luís.)
  - **Emenda da revisão 6: o teto conta também os heredocs.** Acima de `TETO_HEREDOCS = 16` operadores `<<` (de qualquer classe), `tetoDoAnalisado` excede antes de classificar, e a mensagem cita a contagem. Porquê: o teto de bytes não pegava muitos heredocs pequenos. Com 1.000 vazios, dois gates levavam 5,5 s. Com 20.000, o hook estourava o tempo e o comando passava. No corpus, o máximo é 15 operadores num comando. Com 64, o pior caso medido leva 15 s no `gate-worktree`. Com 16, que é o mesmo número do orçamento da lib, leva 3,5 s. (Decidido pela sessão, na sétima rodada liberada pelo Luís: "pode fazer enquanto achar que é valido".)
- **D15 — A calibração é uma bateria, não um roteiro solto: `hooks/testa-heredoc-custo.cjs`.** Os casos: linhas repetidas; `cd d$i` distintos com o mesmo `gh`; `cd x` relativo repetido; N heredocs grandes; heredoc único analisado; e os doze cenários de `tempo-todos.cjs`. Todo payload é montado dentro do node e vai pelo stdin, nunca por argumento (acima do limite do Windows o caso media payload vazio). No teto, cada gate sai em até 5 s absolutos, com exit 0 ou 2. Uma linha acima do teto sai exit 2 nos sete. A mutação que desliga a checagem do teto num gate deixa a bateria vermelha. O critério "HEAD menos base abaixo de 1,5 s no teto" é medido no `verificar` pelo roteiro de tempo, contra a base exportada por `git archive 9d1e9588`. Gate acima disso no teto se conserta dentro da lista fechada (7 gates × as formas acima) ou baixa o teto, sem cair do piso. Porquê: cinco rodadas acharam o custo pelo revisor, um gate de cada vez. A bateria fecha a lista antes da revisão. (Decidido pela sessão.)
- **D16 — Nenhum gate sai com código fora de 0 ou 2 no conjunto adversário, até o teto e acima dele.** Exit 134, timeout ou exceção são reprovação da bateria. Porquê: gate que morre não bloqueia, e o `PreToolUse` segue (timeout padrão de 600 s, que não barra). (Decidido pela sessão.)
- **D17 — Corpo analisado nunca é mais fraco que o topo, e o topo lê `${G}` como lê `$G`.** Medido em 11/12, base `9d1e9588` contra o HEAD, no `gate-subagente-sem-gh`: `cat > t.sh <<'EOF'` / `${G} issue close 7` / `EOF` / `bash t.sh` sai 2 na base e 0 no HEAD (a perda da revisão 5). Na base o corpo era texto e barrava por isso. No topo, `${G} issue close 7` sai 0 nas duas versões e `$G issue close 7` sai 2: a lacuna do `${…}` na posição do executável é anterior a esta rodada. O conserto fecha as duas coisas de uma vez:
  - no topo, `${NOME}` (e `${NOME}…` colado) na posição do executável é ilegível como `$NOME`, no `gate-subagente-sem-gh`;
  - os segmentos de corpo analisado passam pelas mesmas checagens do texto de fora.
  - **Emenda da revisão 6:** a variável colada ao executável (`${x}gh`, `$x${y}gh`, `env ${x}gh`) sai da comparação com `gh`, porque pode valer vazio. A junção do `${NOME}` deixou de partir o token nas chaves, e na base era a quebra que barrava essa forma.

  A prova tem duas réguas. A primeira é dentro do HEAD: para as 26 grafias do `gh` de `rev5-pares.cjs`, `bash <<'EOF'` / `cd a && <grafia> issue close 7` / `EOF` sai com o mesmo exit de `<grafia> issue close 7` no topo, nos dois gates (`gate-subagente-sem-gh` e `gate-fechar-issue`). A segunda é contra a base: nos 260 pares de `rev5-pares.cjs` (26 grafias × 5 formas × 2 gates), nenhum sai 2 na base e 0 no HEAD. Porquê: o diferencial base × HEAD da revisão 4 (112 pares) não tinha a forma `${G}`, e a régua só contra o topo não a pegaria, porque o topo também deixava passar. (Decidido pela sessão.)
- **D18 — `gate-publicacao-destino` ganha tarefa própria no plano.** `textosDoSegmentoGh` calcula `corposEmbutidos(cmd)` uma vez por comando, não por cwd (o N² da revisão 5: 7 KB dava +4,2 s, 248 KB dava exit 134). Ele entra nas baterias D15 a D17 como os outros seis. Porquê: o gate foi mexido nas rodadas 4 e 5 sem tarefa no plano (creep da revisão 5). (Decidido pela sessão.)

## Avaliado e descartado

- **A regra literal da #737 (`python -`/`node -` analisados):** medida em 950 candidatos, ela dá +76 bloqueios no staging, 27 de 51 formas e o retorno do sintoma da #780. Também contraria o "Avaliado e descartado" da zerar-issues-17 ("ler o corpo de script não-shell como shell de novo").
- **Uso só literal do nome do arquivo (sem julgar o resto):** deixa escapar `# don't` antes do executor, `node t`, `sh *.sh`, `git config alias` e `awk -f`. Cobre 32 de 51 formas.
- **Remover `executaNoShellAtual` e `somarCru` do `gate-publicacao-destino`:** a dispensa é `INFERIDA` no levantamento, não medida. Eles ficam. Tirá-los é uma rodada de limpeza à parte, com a medida na mão.

## Fora de escopo

- As quatro implementações paralelas de "tirar corpo de heredoc", fora da lib: `gate-git-verificacao.cjs:456`, `gate-matar-por-nome.cjs:92`, `gate-busca-raiz.cjs:37` e a primeira leitura do `gate-bateria-sem-timeout.cjs:33`. A inversão da lib não as alcança, e cada uma tem contrato próprio.
- As formas da D12, que vão para a Issue própria.
- A grafia com aspa ou contrabarra de palavras no texto de fora (`\cd`, `'cd'`, `"source"`). Esse resíduo é da regex `executaNoShellAtual` do gate de publicação, não da máscara.

## Varredura

`docs/rainforest/varredura/2026-12-10-heredoc-inverter.txt`: acha as rodadas `zerar-issues-17`, `-18` e `-24` e a família #722, #724, #737, #780, #789 e #790. O que mudou o desenho: o "Avaliado e descartado" da zerar-issues-17 já recusava ler script não-shell como shell. Isso, mais a medida da #780, levou às três classes da D1 em vez da regra literal da #737. O `deriva` de `hooks/lib/heredoc.cjs` lista 12 decisões, todas intactas. As decisões D5 e D6 da zerar-issues-17 são herdadas, e a D3 as generaliza.

## Revisão 5 e o redesenho de custo (11/12)

As D14 a D18 entram depois de cinco reprovações do `revisar`, todas por custo ou cobertura de um gate sobre corpo analisado. O histórico rodada a rodada está em `docs/rainforest/portoes/2026-12-10-heredoc-inverter-impasse.md`. O handover está em `relatorios/2026-12-11-handover-heredoc-inverter-custo.md`. A medida do corpus foi refeita em 11/12 sobre 9.335 comandos, extraídos dos transcripts por `extrair.cjs` do handoff, com a lib do branch.

Avaliado e descartado: **sem teto, memória por texto e cwd em cada gate** (opção B da Q1). Cobre comando grande legítimo, mas é o caminho das cinco rodadas: cada gate novo achado vira rodada nova, e acima de qualquer tamanho não medido o gate pode morrer e liberar.

## Em aberto

- (vazio)
