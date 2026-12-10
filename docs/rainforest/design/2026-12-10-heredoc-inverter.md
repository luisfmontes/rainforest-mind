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
- **D13 — Versão MINOR (2.29.0)** — o contrato de sete gates muda (`CONTRIBUTING.md:319`). README e CHANGELOG acompanham. (Decidido pela sessão.)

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

## Em aberto

- (vazio)
