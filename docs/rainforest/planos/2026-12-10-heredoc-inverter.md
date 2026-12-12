# Plano: máscara de heredoc invertida, com três classes de destino (#737, #789, #790)

Design: docs/rainforest/design/2026-12-10-heredoc-inverter.md

Execução: as tarefas de 1 a 6 mexem na lib da máscara e em gates de segurança. A autoria é nuançada e fica com a janela principal (memória `manifesto-sem-agente-sonnet-de-escrita`, como no plano `2026-12-07-zerar-issues-24`). A tarefa 7 é mecânica e vai para o executor. O material de partida está fora do git, em `<home>/.rainforest/handoff/2026-12-10-heredoc-inverter/`, onde `<home>` é o `os.homedir()` da máquina (doravante `<handoff>`): `proto-core2.cjs` (o protótipo V6) e `cobertura.cjs` (as 51 formas e os controles, com o texto de cada comando). O protótipo é ponto de partida, não código de produção. Ele anexa a leitura "só git" ao texto, e a D9 pede duas passadas.

## O que não pode quebrar

- **Invariante de comprimento.** `mascararCorposDeHeredoc(cmd, opcoes).length === cmd.length` em toda entrada, e os `\n` ficam nas mesmas posições. Os gates casam segmento por texto e por índice sobre esse texto.
- **A #780 continua consertada.** Com `cd r && python - <<'PY'` + `print(f(1))` + `PY` + `cd <wt> && gh ...`, o `gh` não fica incerto no `gate-publicacao-destino`, e todo caso `780` de `hooks/testa-gate-publicacao-destino.sh` segue com o mesmo exit.
- **A D6 da zerar-issues-17 continua valendo.** `python - <<'PY'` + `import os` + `os.system('git add -A')` + `PY` sai 2 no `gate-staging-total`.
- **Corpo que vai para shell continua código.** `bash <<'EOF'`, `. /dev/stdin <<'EOF'`, `source /dev/stdin <<EOF` e `cat > t.sh` + `sh t.sh` são lidos como shell.
- **Falha fechada.** Toda dúvida da classificação (D5, delimitador sem aspas com expansão, heredoc sem fechamento, comando fora da lista no resto) cai em `analisado`, nunca em `inerte`.
- **Os quatro gates fora de escopo não mudam:** `gate-git-verificacao.cjs`, `gate-matar-por-nome.cjs`, `gate-busca-raiz.cjs` e a primeira leitura do `gate-bateria-sem-timeout.cjs:33`.
- **Evento `PowerShell`:** nada muda.

## Regra de parada

A lib reimplementa a gramática do shell, e o conjunto de contraexemplos não fecha. Este plano para no critério da D11: as 47 formas barram, e os controles e as baterias dos sete consumidores passam. Se a revisão achar forma nova de contorno, ela vira resíduo registrado na Issue da D12 ou numa Issue nova, e não reprova a rodada. A família já está declarada (memória `revisor-com-residuo-declarado`).

Três situações param a execução e sobem como `[design]`. Nelas não se ajusta a lib para o número fechar:
- as duas passadas da D9 não chegam a 47 formas na seção nova;
- um caso de bateria hoje verde vira vermelho por causa de comportamento que o design não prevê (não da D10 nem da D5);
- o custo medido no corpus passa de 2% (hoje são +61, ou 0,7%).

## Critério de custo (emenda depois das revisões 1 e 2)

As duas primeiras revisões reprovaram por tempo: a classificação recursiva era exponencial no número de heredocs, e o primeiro teto contava só heredocs, não bytes. O conserto é o ponto fixo com orçamento (`classesDoComando` em `hooks/lib/heredoc.cjs`: até 16 heredocs e 400.000 em heredocs² × bytes, e fora disso tudo analisado). O critério de pronto passa a valer também para tempo.

Cenários: 1 heredoc de 390 KB, 2 de 48 KB, 3 de 14 KB, cadeia de 16 e de 8 heredocs em que cada corpo executa o arquivo do anterior, 16 de 95 B (limite do orçamento), 16 de 6 KB e 1 de 1 MB (acima do orçamento). Cada cenário é um comando `cat > dK.md <<'EOF'` repetido, terminando em `ls`. Ele vai como payload `Bash` aos sete gates consumidores (`gate-staging-total`, `gate-fechar-issue`, `gate-subagente-sem-gh`, `gate-worktree`, `gate-publicacao-destino`, `gate-mensagem-commit`, `gate-bateria-sem-timeout`), na base (`9d1e9588`) e no HEAD, com a pasta pessoal num diretório temporário.

Pronto quando, em todo cenário e gate DENTRO do orçamento (inclusive heredoc único de qualquer tamanho), o tempo do HEAD menos o da base fica abaixo de 1,5 s, na mediana de 3 repetições.

Escopo (emenda depois da revisão 3, decisão do Luís em 2026-12-10). Acima do orçamento (dois ou mais heredocs e heredocs² × bytes acima de 400.000) todo corpo é analisado, e o gate processa o texto dele como código. O acréscimo cresce com o tamanho e não entra no limite.

Pior caso medido sobre o índice por texto do mapa de cwd: +5,0 s no `gate-subagente-sem-gh` com 16 corpos de 60 KB (940 KB), 5,4 s na base e 10,4 s no HEAD. Os cenários 16 × 20 KB, 16 × 40 KB, 16 × 60 KB e 10 × 100 KB ficam como medida documentada. No corpus, 1 de 8.641 comandos passa do orçamento.

Medido sobre o índice e o heredoc único: o maior acréscimo dentro do orçamento foi de 1,09 s (`gate-fechar-issue`, 16 × 95 B), e 1 heredoc de 1 MB ficou em +0,69 s.

Emenda depois da revisão 4. Cenário novo: heredoc único ANALISADO, ou seja, `cat > t.sh <<'EOF'` com N bytes de linhas iguais e `gh issue close 7`, depois `bash t.sh`, com N de 50 KB, 200 KB, 390 KB e 1 MB, nos sete gates, base contra HEAD, mediana de 3. Ele entra no critério.

A revisão 4 mediu +13 s com 390 KB no `gate-publicacao-destino`, e falta de memória acima disso. Esse gate filtrava o mapa de cwd a cada segmento e somava as cópias iguais do mesmo cwd. O conserto:
- o `gate-publicacao-destino` passou a ter índice por texto com pares sem repetição;
- os dois gates da #789 reaproveitam o mapa cru quando o texto mascarado é igual ao cru;
- o `gate-subagente-sem-gh` pula o desescape de token que não pode virar `gh`.

Depois do conserto, em duas medidas do cenário de 1 MB, o maior acréscimo foi de +0,67 s (`gate-staging-total`).

Medido em 2026-12-10 sobre `e46f8913`:
- o maior acréscimo foi de 0,98 s, no `gate-staging-total` com 1 MB;
- dentro do orçamento, o gate mais lento levou 2,05 s, contra 2,56 s da base no mesmo comando;
- a cadeia de 16 ficou em 0,89 s, contra 0,17 s da base.

O timeout padrão de um hook `command` é de 600 s, e um `PreToolUse` que estoura não bloqueia a chamada (documentação de hooks do Claude Code). Por isso o limite fica em segundos, e não perto do timeout.

## Emenda depois da revisão 5 (D14 a D18, 11/12)

O critério de custo acima mediu cenário a cenário, e cada revisão achou o gate seguinte. A partir daqui o custo é fechado por teto (D14): acima de `TETO_ANALISADO_BYTES` bytes ou `TETO_ANALISADO_LINHAS` linhas de corpo analisado, os sete gates barram antes de segmentar. Até o teto, a bateria `hooks/testa-heredoc-custo.cjs` (D15, D16) prova exit 0 ou 2 e no máximo 5 s por gate. O acréscimo sobre a base fica abaixo de 1,5 s, medido no `verificar` com o roteiro `<handoff>/medicao-custo/tempo-todos.cjs` estendido às formas da D15, contra `git archive 9d1e9588`. Acima de 5 s, ou acima de 1,5 s sobre a base, conserta-se o gate dentro da lista fechada ou baixa-se o teto, nunca abaixo do piso (32 KB, 1.000 linhas). Se nem assim fechar, o achado sobe como `[design]`.

Os cenários "acima do orçamento" da emenda anterior (16 × 60 KB, 1 MB e outros) passam a cair no teto e barrar. Eles deixam de ser medida documentada e viram casos de exit 2 da bateria.

## Emenda depois da revisão 6 (11/12, sétima rodada liberada pelo Luís)

A revisão 6 achou duas falhas no redesenho. A primeira: o teto de bytes não pega muitos heredocs pequenos. Com 1.000 heredocs vazios, dois gates levam 5,5 s. Com 20.000, o hook estoura o tempo e o comando passa. No `gate-publicacao-destino`, 700 heredocs de uma linha levam 46 s. A segunda: a junção do `${NOME}` da tarefa 11 fez `${x}gh issue close 7` deixar de barrar. A D14 passa a contar também os heredocs (tarefa 13), e a cabeça do `gh` ignora a variável colada (tarefa 14). O teto de contagem foi medido em 11/12. O corpus tem no máximo 15 operadores `<<` num comando. Com 64 heredocs, o pior caso leva 8,5 s no `gate-publicacao-destino` e 15 s no `gate-worktree`. Com 16 heredocs, que é o mesmo número do orçamento da lib, leva 3,5 s e 2,7 s. **O teto de contagem fica em 16.**

## Emenda depois da revisão 7 (11/12, oitava rodada)

A revisão 7 achou dois furos. Na contagem: `posicoesDeOperadorHeredoc` pula `${...}` e aspas duplas, mas o laço de heredoc dos gates não pula. Com 20.000 `x=${y:-$(cat <<'E' ...)}`, o hook estourava o tempo e o comando passava. Na cabeça do `gh`: `${x}$'g'h`, `g\h` atrás de wrapper e `sudo $'g'h` num `cat > t.sh` executado davam 2 na base e 0 no HEAD. Foi a terceira revisão seguida com uma grafia nova da mesma classe, então o conserto desta rodada fecha a classe inteira em vez de tapar a forma:
- a contagem passa a contar os heredocs de verdade (`heredocsDoTexto`, que pula os corpos) e, quando o texto tem mais de 16 `<<`, também a contagem bruta fora dos corpos que são dado. A contagem bruta só conta a mais, então falha fechada (tarefa 15);
- a cabeça do `gh` falha fechada, com três candidatos. O segmentador junta `${NOME:-palavra}` com palavra inerte. O corpo analisado também passa pela varredura de texto da base nos dois gates, o que garante por construção que o corpo nunca fica mais fraco que a base. A bateria gera os casos da classe: 25 grafias × 6 wrappers × 3 contextos (tarefa 16), que passaram a 29 grafias (522 combinações) nas emendas das revisões 9 e 10.

## Emenda depois da revisão 8 (12/12, nona rodada)

A revisão 8 não achou regressão de detecção em 2.338 formas, nem falso positivo em comando comum. Ela reprovou por custo. Os regex `[^}]*` que a tarefa 16 pôs na cabeça do `gh` são quadráticos num token com milhares de `${` sem `}`: 45 s no topo com 40 KB, e SIGTERM aos 60 s dentro do teto de 32 KB. A tarefa 17 troca esses regex por varredura linear. O que a revisão 8 listou como resíduo (base 0 e HEAD 0, por exemplo `$x$'g'h` e `${x:-'g'}h`) vai para o "deixado" do PR.

## Emenda depois da revisão 9 (12/12, décima rodada)

A revisão 9 confirmou o conserto da rodada 9 e achou três defeitos que já estavam no fluxo e escaparam das revisões anteriores. Nenhum deles é decisão nova:
- no `gate-staging-total`, o regex do `case ... esac` da D7 era cúbico: 57 s com 24 KB e SIGTERM com 96 KB;
- no mesmo gate, o início de cada segmento `.` era recalculado do zero: 43 s com 14.000 linhas `(x). a`;
- no `gate-subagente-sem-gh`, `${x}$y'gh'` chegava ao gate como `${x}$ygh`, porque o tokenizador tira as aspas, e passava. A base barrava.

A revisão de segurança automática achou ainda `${x:-${y}}gh`, com chaves aninhadas. A tarefa 18 cuida do staging. A tarefa 16 ganha a quarta leitura da cabeça do `gh` e a varredura de chaves repetida até parar. A classe da bateria passa a 28 grafias (504 combinações), e a 29 (522) na emenda da revisão 10.

## Emenda depois da revisão 10 (12/12, décima primeira rodada)

A revisão 10 não achou perda de detecção nem falso positivo novo. Ela reprovou por custo: `parenteseDeProsa`, do `gate-staging-total`, varria para trás a cada `). `. Com parênteses de prosa aninhados (`a ( a ( ... x ). a ). a`), isso era quadrático: 47 s com 98 KB no topo e 6 s com 31 KB. A tarefa 19 casa os parênteses numa passada só. A revisão apontou ainda duas lacunas, e as duas entram na tarefa 16:
- `semChavesAteParar` parava em 16 passadas sem falhar fechado, e agora falha fechado;
- a bateria não exercitava o aninhamento entre aspas, e agora ganha `"${a:-${b:-g}}h"` e o aninhamento com 2, 15, 17 e 40 níveis.

## Emenda depois do verificar (12/12)

A catraca do `verificar` recusou duas tarefas. **Tarefa 10:** com a mutação, o caso de 32 KB levou 3,7 s, abaixo dos 5 s, porque as rodadas 8 a 10 baratearam cada segmento. O N² continua lá, mas cabia no limite. Medido no topo, onde não há teto de corpo, com `cd d<i> && gh issue create`: em 98 KB, 734 ms sem a mutação e 29.672 ms com ela, mas o `gate-worktree` levou 3,3 s nessa forma, perto demais dos 5 s para um runner lento. Em 64 KB, 686 ms sem a mutação e 13.627 ms com ela. A fixture passa a ser o caso de 64 KB. **Tarefa 9:** com 250 casos e o teto desligado no `gate-subagente-sem-gh`, a bateria mutada passa dos 300 s do padrão. A mutação ganha `timeout: 1200000`.

Na segunda passada do verificar, a tarefa 19 passou dos 300 s depois de ter ficado vermelha na primeira: o tempo da bateria mutada varia com a carga da máquina. Medido com teto de 20 min, as três mutações de custo sobre essa bateria ficam vermelhas: a 17 em 137 s, a 18 em 232 s e a 19 em 271 s. As tarefas 17, 18 e 19 ganham o mesmo `timeout: 1200000`.

## Medida que fechou a D7 no staging (2026-12-10, nesta sessão)

O medidor é o clone V6 (`montar-clone2.cjs`, `HEREDOC_MODO=V6`) rodando o `gate-staging-total.cjs` real sobre os candidatos do corpus. Roda num repositório temporário que não é worktree. O controle `. x.sh` sai 2. Nos 841 candidatos, 104 comandos passam a barrar e 43 deixam de barrar, os mesmos números do handover. Dos 104, 79 barram num segmento que começa com `.`, e eles têm só duas formas. Nenhuma das duas executa nada no bash:
- 41 com o `.` colado depois de `)`, sem separador, como `(19.980 tokens, L2). A tabela`. É prosa: o segmentador parte no `)`, e no bash `(x). A` é erro de sintaxe;
- 38 com o `.` sozinho, sem argumento. No bash, `.` sem nome de arquivo é erro (`filename argument required`).

Nenhum dos 79 ficou fora dessas duas formas.

"Posição de comando" no staging quer dizer, portanto, as duas coisas: o `.` tem argumento, e o segmento não começa colado a um `)`.

## Tarefas

### 1. Classificação do destino do heredoc na lib, com bateria própria [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6, D7, D10
arquivos: `hooks/lib/heredoc.cjs`, `hooks/testa-heredoc-classes.cjs`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks/lib | reaproveito executorDeStdin de hooks/lib/heredoc.cjs:516, alvosDaLinha de hooks/lib/heredoc.cjs:551, executoresDoAlvo de hooks/lib/heredoc.cjs:681 e mascaraSoGit de hooks/lib/heredoc.cjs:756
desfecho: estender
prova-na-base: verde — tarefa entregue e carimbada na rodada 1 (a bateria nasceu nela e passou vermelha na base antes do código). Depois da emenda de 11/12, a bateria existe no branch e a prova não se repete.
mutacao:
  arquivo: `hooks/lib/heredoc.cjs`
  de: if (resto.foraDaLista.length > 0) return analisado("resto do comando tem comando fora da lista");
  para: if (false) return analisado("resto do comando tem comando fora da lista");
  bateria: `node hooks/testa-heredoc-classes.cjs`
  fixture: testa-heredoc-classes.cjs, caso "D4 cat > t.sh + sh *.sh: analisado"

**O que codar, em `hooks/lib/heredoc.cjs`:**

1. A função nova, exportada, `classificarDestinoDoHeredoc(cmd, i, h, fimH)`. Ela devolve `{ classe, motivo, consumidor }`, e `classe` é `"inerte"`, `"naoshell"` ou `"analisado"`. Porte o `classificar` de `proto-core2.cjs` com todas as opções da V6 ligadas, sem o `cfg`. As opções viram código fixo: `restoFechado`, `visoresInertes`, `gitFechado`, `restoNaoShell`, `fdDuvidoso`, `restoNoTextoTodo` e `restoTokensQ`. O `tokensSeparadosQ` do `heredoc-clone2-instrumentado.cjs` entra na lib. A ordem dos testes é a do protótipo:
   - sem fechamento → `analisado` (D5);
   - construção duvidosa na linha, com a lista da D5 → `analisado`. O `${` conta só quando é multilinha ou tem aspa solta (a linha do `${` não fecha a chave na mesma linha, ou o trecho entre `${` e `}` tem aspa desbalanceada). Assim o controle `R3b` (`${x:-$'\''}<<'A'`) continua passando. `>&N` com N ≥ 3 entra (forma `exec 3>t.sh` + `cat >&3`);
   - delimitador sem aspas com `$` ou crase no corpo → `analisado` (D6). Sem eles, segue as mesmas regras do citado;
   - os consumidores da D2, nesta ordem: `git commit -F -` e `-F <arq>`; `gh` com `--body-file -`, `--body-file <arq>`, `--body-file=<arq>`, `-F` ou `--notes-file`; `cat`/`tee` (stdout no topo, ou arquivo julgado pelos usos e pelo resto); visores isolados, que são exatamente `cat head tail wc ls rm stat test [ grep file sha256sum md5sum du od cygpath echo printf true`, fora de pipe e de `$(…)`; `git` com subcomando interno (a lista `GIT_BUILTINS` de `<handoff>/proto-core2.cjs:67`) e sem `-c`/`--config-env`/`GIT_CONFIG_*`;
   - interpretador não-shell da D3, pelo stdin ou como único executor do arquivo → `naoshell`;
   - o resto → `analisado`.
2. A regra da D4, com a linha literal do alvo de mutação, onde o protótipo tem `cfg.restoFechado && r.restoFora.length`. A linha fica numa expressão só, sem ramo extra e sem log:
   `if (resto.foraDaLista.length > 0) return analisado("resto do comando tem comando fora da lista");`
   Corrigido na execução (revisão de segurança do commit 6746a736): a primeira versão da linha tinha a exceção `&& !usos.some((u) => u.classe === "naoshell")`, herdada do protótipo. Com ela, `cat > t.py` + `python t.py; sh *.py` saía `naoshell`, e o corpo virava dado nos gates sem `scriptNaoShell`. A D4 manda analisar sempre que houver comando fora da lista, sem exceção. Na mesma revisão saíram da lista `rebase`, `bisect`, `submodule` e `sed`, por executarem comando, e as flags de exec do git deixaram de ser inertes.
   Os nomes são obrigatórios, e a linha tem de aparecer idêntica no fonte depois do código; senão a catraca não casa o `de:`. `resto` é o objeto devolvido pelo leitor do resto (o `usosEResto` do protótipo), `resto.foraDaLista` é o que o protótipo chama `r.restoFora`, `usos` é a lista `r.usos`, e `analisado(motivo)` é o helper de retorno que o protótipo chama `A(...)`. A lista permitida do resto é a `ALLOW_RESTO` de `<handoff>/proto-core2.cjs:16`, que junta `VISORES`, `PALAVRAS_DE_SHELL` e `FILTROS` (linhas 12 a 15) com `git gh cd mkdir pwd date sleep : touch`. Porte as quatro constantes como estão.
3. A D10. Quando o arquivo gravado só é usado como stdin (`< arq`, ou `cat arq |`) de um executor que tem script próprio (`python script.py`, `node x.js`, `sh x.sh`), o uso é `inerte`, e não `naoshell` nem `ruim`. A decisão de "tem script próprio" é a de `executorDeStdin`: devolve null quando há script, e o heredoc é dado.
4. `mascararCorposDeHeredoc(cmd, opcoes)` troca a cadeia de condições das linhas 848 a 870 por `classificarDestinoDoHeredoc`:
   - `inerte` → corpo em branco;
   - `naoshell` → em branco sem `scriptNaoShell`, e `mascaraSoGit` com `scriptNaoShell: true`;
   - `analisado` → fica como está.
   Opção nova `soGitNoAnalisado: true` (só com `scriptNaoShell: true`): o corpo `analisado` vira `mascaraSoGit(corpo)`, para a segunda passada da D9 (tarefa 2). Assinatura e comprimento não mudam.
5. A D7 na máscara. Em `linhaDoHeredocTemInterpretador`, o `.` só conta quando é o primeiro token de um trecho (depois de `;`, `&&`, `||`, `|`, `(`, `{`, `!` ou de palavra reservada) e tem argumento. Os outros interpretadores de `INTERPRETADORES_DE_HEREDOC` seguem como hoje. A função continua exportada, porque o ramo de here-string do `gate-fechar-issue` e do `gate-subagente-sem-gh` a usa.

**O que testar, em `hooks/testa-heredoc-classes.cjs` (bateria nova, node, sem spawn):** `W` é `cat > t.sh <<'EOF'\ngit add -A\nEOF\n`, como em `<handoff>/cobertura.cjs:8`. Caso com id da cobertura usa o texto exato de lá. Os outros usam o texto entre crases abaixo, com `\n` como quebra de linha. o placar no fim é `== resultado: N ok, M falha(s) ==`, e o processo sai com exit 1 se M > 0. Cada caso imprime `ok   <nome>` ou `FALHA <nome>: esperado X, veio Y`. Os casos chamam `classificarDestinoDoHeredoc` no `<<` do comando:
- inerte, um caso por item da D2:
  - "D2.1 git commit -F -": id `c3`;
  - "D2.1 git commit -F arq": `cat > m.txt <<'EOF'\ngit add -A\nEOF\ngit commit -F m.txt`;
  - "D2.2 gh issue create --body-file -": `gh issue create --title t --body-file - <<'EOF'\ngit add -A\nEOF`;
  - "D2.2 cat > n.md + gh --body-file n.md": id `c4`;
  - "D2.3 cat > a.txt, só gravar": id `c1`, com `a.txt` no lugar de `t.sh`;
  - "D2.4 cat no topo": `cat <<'EOF'\ngit add -A\nEOF`;
  - "D2.5 cat > a.txt + wc a.txt": `cat > a.txt <<'EOF'\ngit add -A\nEOF\nwc -l a.txt`;
  - "D2.6 cat > a.txt + git add a.txt": `cat > a.txt <<'EOF'\ngit add -A\nEOF\ngit add a.txt`;
  - "D2.7 cat > a.txt + ls": `cat > a.txt <<'EOF'\ngit add -A\nEOF\nls`;
- naoshell:
  - "D3 python - com print(1)": `python - <<'PY'\nprint(1)\nPY`;
  - "D3 cat > t.py + python t.py": `cat > t.py <<'EOF'\nprint(1)\nEOF\npython t.py`;
  - "D3 cat <<'EOF' | node -": `cat <<'EOF' | node -\nconsole.log(1)\nEOF`;
- analisado:
  - "D4 cat > t.sh + sh *.sh: analisado" (o alvo da mutação): id `737-i3`;
  - "D4 cat > t.sh + # don't + sh t.sh": id `737-a1`;
  - "D3 cat > t.cjs + node t (737-i1)": id `737-i1`, classe `naoshell`. A D3 manda o interpretador não-shell que está no resto sem nomear o arquivo para `naoshell`, e o staging barra pelos trechos `git` do corpo. Corrigido na execução: o plano o listava como `analisado`. No lugar dele, `analisado` ganha "D4 cat > t.sh + while read f; do sh $f" (id `737-i5`);
  - "D4 cat > t.sh + git config alias.x '!sh t.sh'": id `737-k2`;
- uma construção duvidosa por caso, cada uma na linha do `<<`:
  - "D5 ${ multilinha": id `737-c1`;
  - "D5 crase": id `737-c2`;
  - "D5 $((": `cat > t.sh <<'EOF' $((1+\n1))\ngit add -A\nEOF`;
  - "D5 <(": id `737-c3`;
  - "D5 aspa desbalanceada": `cat > t.sh <<'EOF'; echo "a\ngit add -A\nEOF`. É uma aspa aberta de verdade. A escapada (`it\'s`), que estava aqui antes, é balanceada no bash; corrigido na execução;
  - "D5 >&3": id `737-h4`;
  - "D5 sem fechamento": `cat > t.sh <<'EOF'\ngit add -A`;
- "D5 controle R3b ${x:-$'\\''}<<'A' não é duvidoso": não é `analisado` por construção duvidosa;
- "D6 <<EOF sem expansão com cat > a.txt: inerte" e "D6 <<EOF com $(x) no corpo: analisado";
- "D7 ls . && python - <<'PY': naoshell", "D7 find . -name x ; python - <<'PY': naoshell" e "D7 . /dev/stdin <<'EOF': analisado";
- "D10 cat > dados.txt + python script.py < dados.txt: inerte" e "D10 cat > dados.txt + sh x.sh < dados.txt: inerte";
- "invariante: comprimento e \n preservados", que roda `mascararCorposDeHeredoc` com as três combinações de opção sobre todos os comandos acima e confere comprimento e posições de `\n`.

**Ordem:** escreva a bateria primeiro e rode-a contra a lib da base. Ela sai com erro, porque a função não existe: cole a saída. Depois codar, rodar de novo, e aplicar a mutação à mão uma vez para ver o caso "D4 ... sh *.sh" ficar vermelho.

pronto quando: a classe que a lib dá a cada heredoc é a que o design manda, nas três classes e nos dois sentidos. Com o texto real dos comandos acima, cada consumidor da D2 sai `inerte`, cada interpretador da D3 sai `naoshell`, e cada forma da D4, D5 e D6 sai `analisado`. Os controles `R3b`, D7 e D10 não saem `analisado`. O comprimento se preserva em todas as entradas. Provado por `node hooks/testa-heredoc-classes.cjs`, que imprime `ok   <nome>` para cada caso listado e `== resultado: N ok, 0 falha(s) ==`. Com a mutação aplicada, o mesmo comando imprime `FALHA D4 cat > t.sh + sh *.sh: analisado` e sai 1.

### 2. Staging: segunda passada "só git" e o `.` em posição de comando, com a seção das 47 formas [tipo: implementar]
atende: D7, D9, D11
arquivos: `hooks/gate-staging-total.cjs`, `hooks/testa-gate-staging-total.sh`
depende de: 1
busca:
- catalogo | listar --raiz hooks | estendo analisaSegmentoGit de hooks/gate-staging-total.cjs:221 e reaproveito mascaraSoGit de hooks/lib/heredoc.cjs:756
desfecho: estender
prova-na-base: verde — os casos novos entram numa bateria que já existe e passa na base. A base barra 10 de 51 formas, medido no levantamento (`cobertura.json`). O primeiro passo da execução escreve a seção e a roda vermelha contra a base antes do código (ver "Ordem").
mutacao:
  arquivo: `hooks/gate-staging-total.cjs`
  de: const achado = procurarMotivo(cmdParaAnalise) || procurarMotivo(cmdSoGit);
  para: const achado = procurarMotivo(cmdParaAnalise);
  bateria: `bash hooks/testa-gate-staging-total.sh`
  timeout: `1200000`
  fixture: testa-gate-staging-total.sh, seção "#737: as 47 formas barram e os controles passam", caso "737-f1 awk -f barra"

**O que codar, em `hooks/gate-staging-total.cjs`:**

1. O laço de segmentos de `main` (de `const segs = segmentos(...)` até o `break`) vira a função `procurarMotivo(texto)`. Ela devolve `{ motivo, dirC, indiceSegmento, texto, segs }` ou `null`, com a mesma lógica de hoje, inclusive o `ultimoDirC`.
2. O `main` monta os dois textos e chama as duas passadas com as linhas literais:
   `const cmdSoGit = mascararCorposDeHeredoc(cmd, { scriptNaoShell: true, soGitNoAnalisado: true });`
   `const achado = procurarMotivo(cmdParaAnalise) || procurarMotivo(cmdSoGit);`
   O `cwdPorSegmento` e o `segs[indiceSegmento]` da mensagem usam `achado.texto`, porque a segmentação de cada texto é a dele. Sem `achado`, `process.exit(0)` como hoje.
   As duas passadas ficam dentro do `main`. O `rodarComDuasLeituras` de `hooks/lib/duas-leituras.cjs` não muda: ele já roda o `main` inteiro nas duas leituras do segmentador. Com isso, as duas passadas da D9 valem nas duas leituras.
3. A D7 no staging, em `procurarMotivo`, antes de `analisaSegmentoGit`. O segmento cujo primeiro token é `.` é pulado (não vira `incerto`) em dois casos:
   - não há argumento depois do `.`;
   - o último caractere não-branco do texto antes do segmento é `)`. A posição do segmento é achada por `indexOf` sequencial em `texto`, a partir do fim do segmento anterior.
   O `source` não ganha a exceção. A linha literal da condição é `if (ehPontoForaDePosicaoDeComando(texto, segs, idx)) continue;`. Se o `indexOf` não achar o segmento no texto, a função devolve `false` e o segmento não é pulado: é a falha fechada.

**O que testar, em `hooks/testa-gate-staging-total.sh`:** seção nova `echo "== #737: as 47 formas barram e os controles passam =="`, antes do placar. Ela usa `gate`, `b` e `hd`, e cada caso tem o texto exato de `cobertura.cjs`:
- as 47 formas: os grupos `737`, `737-com` e `780` de `<handoff>/cobertura.cjs`, menos `737-d1` a `737-d4` (D12). O nome de cada caso é `"<id> <rótulo> barra"`, com exit 2;
- os controles, com exit 0: "controle git commit -F - com git add -A no corpo passa" (`c3`), "controle cat > n.md + gh --body-file n.md passa" (`c4`), "controle só gravar passa" (`c1`) e "controle python - com print(1) passa". Este último substitui o `c5` da cobertura (`print('git add -A')`), que sai 2 em todos os modos e não serve de controle;
- os controles com exit 2: "controle cat > t.sh + sh t.sh barra" e "controle python - com os.system('git add -A') barra";
- a D7, com exit 0, nesta forma: `hd "cat > n.txt <<'EOF'" "texto (19.980 tokens, L2). A tabela tinha quatro colunas" "EOF" "eval true"` e `hd "cat > n.txt <<'EOF'" "." "EOF" "eval true"`. O `eval true` deixa o corpo `analisado`, porque `eval` está fora da lista do resto. Nomes: "D7 ponto depois de ) em prosa passa" e "D7 ponto sozinho passa";
- os guardas da D7, com exit 2: `b '. x.sh'` (já existe no R18, não duplique) e `hd "cat > n.txt <<'EOF'" "(x); . t.sh" "EOF" "eval true"`, com o nome "D7 guarda ; . t.sh barra".

O texto de cada comando com `\` ou `'` é montado como na seção D6 que já existe (`BS=$(printf '\\')`), nunca com contrabarra literal no `.sh` (memória `contrabarra-some-em-heredoc-de-teste`). A bateria não chama `python` pelo nome fora de string de payload (`testa-dependencias-de-bateria`).

**Ordem:**
1. Com a tarefa 1 integrada, rode a bateria inteira **antes** de mexer no gate e cole as `FALHA`. O handover mediu 8 casos de hoje afetados pela lib: seis voltam pela D10 e o `R3b` volta pela D5. Caso que fique vermelho fora desses é achado (ver "Regra de parada").
2. Escreva a seção nova, rode, e cole as `FALHA` das formas que dependem da segunda passada (`737-f1` a `737-f5`).
3. Codar e rodar de novo.

pronto quando: o `gate-staging-total` barra o `git add -A` escondido em heredoc pelas 47 formas da #737 e deixa passar o trabalho normal vizinho. Com o payload `PreToolUse` do Bash que o harness manda, num repositório que não é worktree e tem arquivo sujo:
- cada uma das 47 formas sai 2;
- os quatro controles de passar saem 0, e os dois de barrar saem 2;
- a prosa com `.` depois de `)` e o `.` sozinho saem 0, e `; . t.sh` sai 2.
Provado por `bash hooks/testa-gate-staging-total.sh`, que imprime `ok` para cada caso da seção nova e para todos os de hoje, e o placar `== resultado: N ok, 0 falha(s) ==`. Com a mutação, `737-f1 awk -f barra` sai `FALHA`.

### 3. `gate-fechar-issue`: mapa de cwd sobre o texto mascarado, com o cru de reserva [tipo: implementar]
atende: D8
arquivos: `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-fechar-issue.sh`
depende de: 1
busca:
- catalogo | listar --raiz hooks/lib | reaproveito cwdPorSegmento de hooks/lib/cwd-efetivo.cjs:1149
desfecho: compor
prova-na-base: verde — os casos novos entram na bateria que já existe. A medida da base está na #789 (cwd null com o corpo `print("it's ok")`). A execução escreve os casos e os roda vermelhos antes do código.
mutacao:
  arquivo: `hooks/gate-fechar-issue.cjs`
  de: : cwdPorSegmento(mascararCorposDeHeredoc(comando), cwdDoEvento, undefined, { noclobber: true });
  para: : cwdPorSegmento(comando, cwdDoEvento, undefined, { noclobber: true });
  bateria: `bash hooks/testa-gate-fechar-issue.sh`
  timeout: `1200000`
  fixture: testa-gate-fechar-issue.sh, seção "#789: heredoc antes do gh issue close", caso "789 corpo print(it's) igual ao controle p = 1"

**O que codar:**
1. Em `hooks/gate-fechar-issue.cjs:2150`, o ramo Bash do `mapaCwd` passa a ser a linha literal do alvo de mutação, e ganha a reserva `const mapaCwdCru = nome === "PowerShell" ? mapaCwd : cwdPorSegmento(comando, cwdDoEvento, undefined, { noclobber: true });`.
2. A reserva chega aos pontos de uso por variável de módulo, como `COMANDO_INTEIRO` (linha 140): `let MAPA_CWD_CRU = [];`, atribuída junto de `COMANDO_INTEIRO = comando;`. A assinatura de `cwdDoSegmento(segmento, mapaCwd, ordem)` não muda, e as chamadas das linhas 1904, 1920, 2045, 2070 e 2105 também não. Dentro dela, a busca roda primeiro no `mapaCwd`, com a `ordem` recebida, do jeito de hoje. Só quando **nenhuma** entrada do texto casa é que a mesma busca, com a mesma `ordem`, roda no `MAPA_CWD_CRU`. Uma entrada do mascarado que casa e está `incerto` vale como está: devolve o que hoje se devolve para incerto, sem ir à reserva. É a regra da #780: o mapa mascarado que casa vale, incerto ou não.
3. No ramo de heredoc da linha 711, `linhaDoHeredocTemInterpretador(cmd, i)` vira `classificarDestinoDoHeredoc(cmd, i, heredoc, Math.min(heredoc.fim, cmd.length)).classe === "analisado"`. O here-string da linha 669 não muda: ele não tem corpo de heredoc para classificar. O `require("./lib/heredoc.cjs")` da linha 45 ganha `mascararCorposDeHeredoc` e `classificarDestinoDoHeredoc`.

   Efeito: `inerte` e `naoshell` vão para `TEXTOS_DE_HEREDOC`, como hoje. O `python -` já não era interpretador para `linhaDoHeredocTemInterpretador`: conferido, ela devolve `false`. O que muda é o corpo gravado e executado por shell (`cat > t.sh` + `sh t.sh`), que passa a ser segmentado como código. Caso novo na seção: "789 cat > t.sh com gh issue close 1 + sh t.sh barra", exit 2.

**O que testar:** seção nova `echo "== #789: heredoc antes do gh issue close =="` em `hooks/testa-gate-fechar-issue.sh`, com o cenário de worktree que a bateria já monta. O comando é `cd <rascunho> && python - <<'PY'` + corpo + `PY` + `cd <worktree> && gh issue close <n>`. O primeiro caso, "789 controle p = 1", usa o corpo `p = 1`, e o exit dele (X) é medido no primeiro passo e colado no relatório. Os casos "789 corpo print(it's) igual ao controle p = 1" e "789 corpo # don't igual ao controle p = 1" têm de sair X. Os guardas `. /dev/stdin <<'EOF'` + `cd <outro repo>` + `EOF` + `gh issue close <n>` e `cat > t.sh` + `cd <outro repo>` + `. t.sh` saem com o exit que a base dá a eles, medido e colado antes do código.

**Ordem:** rode a bateria inteira antes do código (ela não foi medida no levantamento). Depois escreva a seção, cole as `FALHA` esperadas, codar e rodar.

pronto quando: com o payload do Bash da #789 (rascunho, `python - <<'PY'` com `print("it's ok")`, `cd <worktree> && gh issue close <n>`), o `gate-fechar-issue` decide igual ao mesmo comando com o corpo `p = 1`, e o mesmo vale para o corpo `# don't`. Os guardas de corpo que vai para shell decidem como na base. Provado por `bash hooks/testa-gate-fechar-issue.sh`, que imprime `ok` para os casos da seção `#789` e para os de hoje, e o placar com `0 falha(s)`.

### 4. `gate-subagente-sem-gh`: mapa de cwd sobre o texto mascarado, com o cru de reserva [tipo: implementar]
atende: D8
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`
depende de: 1
busca:
- catalogo | listar --raiz hooks/lib | reaproveito cwdPorSegmento de hooks/lib/cwd-efetivo.cjs:1149
desfecho: compor
prova-na-base: verde — os casos novos entram na bateria que já existe. Na base, o arquivo executado é resolvido contra o cwd do payload (#789, "sem casamento exato"). A execução roda os casos vermelhos antes do código.
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: const textoMascarado = mascararCorposDeHeredoc(comando);
  para: const textoMascarado = comando;
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "789 corpo # don't antes de bash run.sh em outra pasta barra"

**O que codar:**
1. Em `hooks/gate-subagente-sem-gh.cjs:934`, a linha literal do alvo de mutação. A reserva `porSegmentoCwdCru = cwdPorSegmento(comando, projeto, undefined, { noclobber: true })` fica no mesmo `try`.
2. `cwdDoSegmento` procura no mascarado e, sem casamento exato, no cru. Só então devolve `projeto`.
3. Na linha 337, a do heredoc, o ramo troca `linhaDoHeredocTemInterpretador` pela classe da D1, como na tarefa 3. A linha 307 é o here-string e fica como está. O `require("./lib/heredoc.cjs")` da linha 41 ganha `mascararCorposDeHeredoc` e `classificarDestinoDoHeredoc`. A reserva fica numa variável ao lado de `porSegmentoCwd`, e `cwdDoSegmento` só vai a ela quando nenhuma entrada do mascarado casa.

**O que testar:** casos novos no fim de `hooks/testa-gate-subagente-sem-gh.cjs`, com payload de subagente (`agent_id`). A pasta `<dir>` tem `run.sh` com `gh issue comment 1 --body x`, e o cwd do payload é outra pasta, sem `run.sh`:
- "789 corpo # don't antes de bash run.sh em outra pasta barra": `cd <rascunho> && python - <<'PY'` + `# don't` + `PY` + `cd <dir> && bash run.sh`, exit 2;
- "789 corpo print(it's) antes de bash run.sh em outra pasta barra": o mesmo com `print("it's ok")`, exit 2;
- "789 controle corpo p = 1 barra": exit 2;
- "789 legítimo: run.sh sem gh passa": `run.sh` com `echo ok`, exit 0.

A bateria roda na janela principal ou de dentro do worktree: o gate barra o subagente que roda cópia de bateria com `gh issue comment` (handover, "Cuidados").

pronto quando: o `gate-subagente-sem-gh` acha o script com `gh issue comment` que o subagente executa depois de um heredoc com aspa solta ou parêntese no corpo, e barra. O vizinho legítimo, script sem `gh`, passa. Com os payloads acima, provado por `node hooks/testa-gate-subagente-sem-gh.cjs`, que imprime `ok` para os quatro casos `789` e para os de hoje, com 0 falhas. Com a mutação, "789 corpo # don't ..." falha.

### 5. `gate-worktree`: busca de CLI e mapa de cwd sobre o mesmo texto mascarado [tipo: implementar]
atende: D8
arquivos: `hooks/gate-worktree.cjs`, `hooks/testa-gate-worktree.sh`
depende de: 1
busca:
- catalogo | listar --raiz hooks | reaproveito mascaraHeredocsBash de hooks/gate-worktree.cjs:1778 e procuraCLI de hooks/gate-worktree.cjs:714
desfecho: compor
prova-na-base: verde — o caso novo entra na bateria que já existe. Na base, o CLI que escreve depois do heredoc com parêntese no corpo sai incerto e barra (#789). A execução o roda vermelho antes do código.
mutacao:
  arquivo: `hooks/gate-worktree.cjs`
  de: const textoDoMapa = ehPS ? entrada.command : mascaraHeredocsBash(entrada.command);
  para: const textoDoMapa = entrada.command;
  bateria: `bash hooks/testa-gate-worktree.sh`
  timeout: `1200000`
  fixture: testa-gate-worktree.sh, seção "#789: heredoc antes de CLI que escreve", caso "789 corpo print(it's) e CLI no worktree passa"

**O que codar:** perto de `hooks/gate-worktree.cjs:2262`, a linha literal do alvo de mutação. A variável `textoDoMapa` é nova, e a mutação só vale depois que ela existe. `procuraCLI(textoDoMapa, CLIS_QUE_ESCREVEM, nome)` e `cwdPorSegmento(textoDoMapa, cwd, ehPS)` recebem o mesmo texto. Nesse gate o casamento é por índice (`porSegmento[achado.indiceSegmento]`), e os dois segmentam o mesmo texto. Por isso não há reserva cru: um índice de um texto não vale no outro. O corpo `analisado` continua no texto, e um CLI dentro de corpo que vai para shell continua achado.

**O que testar:** seção nova `echo "== #789: heredoc antes de CLI que escreve =="`, com o CLI `codex exec x` (listado em `hooks/lib/clis-que-escrevem.cjs`) e o cenário de worktree que a bateria já monta. Nos casos abaixo, `<cli>` é `codex exec x`:
- "789 corpo print(it's) e CLI no worktree passa": `cd <rascunho> && python - <<'PY'` + `print("it's ok")` + `PY` + `cd <worktree> && <cli>`, exit 0;
- "789 guarda bash <<'EOF' com CLI no corpo, no principal, barra": `bash <<'EOF'` + `<cli>` + `EOF`, com o cwd no principal, exit 2;
- "789 guarda cd <principal> antes do CLI barra": `cd <rascunho> && python - <<'PY'` + `print("it's ok")` + `PY` + `cd <principal> && <cli>`, exit 2.

**Ordem:** rode a bateria inteira antes do código, porque ela não foi medida. Use `timeout: 1200000`, como na catraca.

pronto quando: o `gate-worktree` deixa de barrar o CLI rodado no worktree depois de um heredoc com parêntese no corpo, e continua barrando o CLI no principal e o CLI dentro de corpo que vai para shell. Com os payloads acima, provado por `bash hooks/testa-gate-worktree.sh`, que imprime `ok` para os três casos `789` e para os de hoje, e o placar com `0 falha(s)`.

### 6. Fixture `736-b4` e conferência dos outros dois consumidores [tipo: teste]
atende: D6, D11
arquivos: `hooks/testa-gate-bateria-sem-timeout.cjs`, `hooks/testa-gate-publicacao-destino.sh`, `hooks/testa-gate-mensagem-commit.sh`
depende de: 1
prova-na-base: verde — ajuste de fixture e conferência de baterias que passam na base. O comportamento é da tarefa 1.
mutacao: n/a
  motivo: a tarefa só ajusta uma fixture à D6 e roda as baterias dos consumidores. O comportamento que elas medem é da tarefa 1, que tem a própria mutação.
pronto quando: as baterias dos três consumidores que não mudam de código passam com a lib nova:
- a fixture `736-b4` vira `rodar("cat <<EOF\n$(bash hooks/testa-gate-worktree.sh)\nEOF")` e segue esperando 2. A intenção do D3 dela se mantém, porque o corpo sem aspas com `$(` é `analisado`;
- nenhum caso do `gate-publicacao-destino` muda de exit. Se algum mudar, é achado e a execução para (ver "Regra de parada");
- um caso novo no fim da seção `(#780)` de `hooks/testa-gate-publicacao-destino.sh`, que é o falso positivo que barrou esta própria sessão ao escrever o plano. O nome é "737 gh citado em script node gravado por heredoc passa", com repositório privado e exit 0. O comando é `cat > $RASC780/e.cjs <<'EOF'` + `const t = "gh issue create --body x";` + `EOF` + `node $RASC780/e.cjs`. O corpo é `naoshell` e vira dado. Na base, `node` está em `EXECUTAM_ARQUIVO` e o corpo é analisado: o exit de base é medido e colado antes do código, e o esperado depois é 0;
- nenhum caso do `gate-mensagem-commit` muda de exit.
Provado por `node hooks/testa-gate-bateria-sem-timeout.cjs`, `bash hooks/testa-gate-publicacao-destino.sh` e `bash hooks/testa-gate-mensagem-commit.sh`, cada um com 0 falhas no placar. A saída de cada um é colada no relatório, e `736-b4` aparece como `ok`.

### 8. Teto de corpo analisado na lib [tipo: implementar]
atende: D14
arquivos: `hooks/lib/heredoc.cjs`, `hooks/testa-heredoc-classes.cjs`
depende de: 1
busca:
- catalogo | listar --raiz hooks/lib | estendo classesDoComando de hooks/lib/heredoc.cjs:1167
desfecho: estender
prova: `node -e "process.exit(typeof require('./hooks/lib/heredoc.cjs').tetoDoAnalisado === 'function' ? 0 : 1)"`
mutacao:
  arquivo: `hooks/lib/heredoc.cjs`
  de: const excede = bytes > TETO_ANALISADO_BYTES || linhas > TETO_ANALISADO_LINHAS;
  para: const excede = false;
  bateria: `node hooks/testa-heredoc-classes.cjs`
  fixture: testa-heredoc-classes.cjs, caso "teto: uma linha acima do teto de linhas excede"

**O que codar:** em `hooks/lib/heredoc.cjs`, as constantes `TETO_ANALISADO_BYTES = 32768` e `TETO_ANALISADO_LINHAS = 1000` (o piso da D14; a tarefa 12 pode subir os valores com a medida). Também a função `tetoDoAnalisado(cmd)`, exportada, que soma `corpo.length` e as linhas dos heredocs de classe `analisado` de `classesDoComando(cmd)` (com cache; fora do orçamento todo corpo é analisado e conta) e devolve `{ excede, bytes, linhas }` com a linha literal do alvo de mutação. E `mensagemDoTeto(t)`, exportada, com o texto da D14: "corpo de heredoc lido como código passa de 32 KB ou 1.000 linhas (este tem <bytes> bytes, <linhas> linhas); grave o script com a ferramenta Write e rode o arquivo noutro comando". Os números vêm das constantes.

**O que testar** (em `hooks/testa-heredoc-classes.cjs`): "teto: corpo analisado exatamente no teto não excede" (`bash <<'EOF'` + 32.768 bytes em linhas `echo x` com até 1.000 linhas); "teto: um byte acima do teto excede"; "teto: uma linha acima do teto de linhas excede" (1.001 linhas curtas); "teto: corpo inerte de 1 MB não conta" (`cat > n.md <<'EOF'`, `excede: false`, `bytes: 0`); "teto: 17 heredocs pequenos fora do orçamento contam todos"; "teto: comando sem heredoc dá zero".

pronto quando: `node hooks/testa-heredoc-classes.cjs` imprime `ok` para os seis casos `teto:` e para os de hoje, com `0 falha(s)`. Com a mutação, o caso da fixture falha.

### 9. Os sete gates barram acima do teto, antes de segmentar [tipo: implementar]
atende: D14, D16
arquivos: `hooks/gate-bateria-sem-timeout.cjs`, `hooks/gate-fechar-issue.cjs`, `hooks/gate-mensagem-commit.cjs`, `hooks/gate-publicacao-destino.cjs`, `hooks/gate-staging-total.cjs`, `hooks/gate-subagente-sem-gh.cjs`, `hooks/gate-worktree.cjs`, `hooks/testa-heredoc-custo.cjs` (novo)
depende de: 8
busca:
- catalogo | listar --raiz hooks/lib | reaproveito classesDoComando de hooks/lib/heredoc.cjs:1167 pela tetoDoAnalisado da tarefa 8
- repo | rg "testa-heredoc|tempo-todos" hooks scripts | só testa-heredoc-classes.cjs, que não roda gate; a bateria de custo é nova
desfecho: compor
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: const tetoHeredoc = tetoDoAnalisado(comando);
  para: const tetoHeredoc = { excede: false };
  bateria: `node hooks/testa-heredoc-custo.cjs`
  timeout: `1200000`
  fixture: testa-heredoc-custo.cjs, caso "acima do teto barra nos sete (gate-subagente-sem-gh)"

**O que codar:** em cada um dos sete gates, logo depois de ler o payload `Bash` e o comando, antes de qualquer segmentação ou classificação: `const tetoHeredoc = tetoDoAnalisado(comando);` e `if (tetoHeredoc.excede)` barra com exit 2 e `mensagemDoTeto(tetoHeredoc)` no stderr, no formato de bloqueio do gate. O evento `PowerShell` não passa por isso. A checagem entra depois dos filtros de escopo que cada gate já tem (o `agent_id` do `gate-bateria-sem-timeout`, do `gate-subagente-sem-gh` e do `gate-worktree`, e o toggle de config de cada um), porque fora do escopo o gate sai antes de segmentar. Na janela principal barram os outros quatro.

**O que testar:** bateria nova `hooks/testa-heredoc-custo.cjs` (`// @categoria: bateria`, payload pelo stdin montado no node, `windowsHide: true`, pasta pessoal temporária, um gate por vez). Casos de exit desta tarefa, um por gate: "acima do teto barra nos sete (<gate>)", com `bash <<'EOF'` + 33.000 bytes de `echo x` + `EOF`, exit 2 e stderr com "grave o script com a ferramenta Write"; e "no teto passa nos sete (<gate>)", com o mesmo corpo em 32.000 bytes, exit 0. Para o `gate-subagente-sem-gh`, os dois casos com `agent_id`.

pronto quando: `node hooks/testa-heredoc-custo.cjs` imprime `ok` para os 14 casos e `0 falha(s)`, e as baterias dos sete gates seguem com 0 falhas (`node hooks/testa-gate-subagente-sem-gh.cjs`, `bash hooks/testa-gate-staging-total.sh`, `bash hooks/testa-gate-worktree.sh` com `timeout: 1200000`, `bash hooks/testa-gate-publicacao-destino.sh`, `bash hooks/testa-gate-mensagem-commit.sh`, `node hooks/testa-gate-bateria-sem-timeout.cjs` e a bateria do `gate-fechar-issue`). Com a mutação, o caso da fixture falha.

### 10. `gate-publicacao-destino`: corpos embutidos e veredito uma vez por comando [tipo: implementar]
atende: D18
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 9
busca:
- catalogo | listar --raiz hooks | estendo corposEmbutidos de hooks/gate-publicacao-destino.cjs:1126
desfecho: estender
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: if (porTexto.has(segmento)) {
  para: if (false) {
  bateria: `node hooks/testa-heredoc-custo.cjs`
  fixture: testa-heredoc-custo.cjs, caso "mesmo gh publicando em cwds distintos no topo, 64 KB: gate-publicacao-destino" (em até 5 s)

**O que codar:** `corposEmbutidos(cmd)` (`hooks/gate-publicacao-destino.cjs:1126`) guarda o último par `{ cmd, saida }` em `cacheCorposEmbutidos` e devolve a cópia guardada para o mesmo `cmd`, com a linha literal do alvo de mutação. Medido em 11/12 depois disso: 7,0 s. O perfil mostrou 488 mil tokenizações em `textosDoSegmentoGh`, porque os 700 segmentos `gh` de mesmo texto recebem do índice por texto os mesmos 700 cwds (700 × 700). O conserto que fecha: `conferirGhLeitura` calcula os cwds uma vez por texto (`locaisPorTexto`), e a conferência reconhece a repetição de mesmo texto com o mesmo array de cwds (`jaConferidos`), que só soma na contagem da rede. A linha literal do alvo de mutação é o teste dessa repetição. Com isso, 0,88 s.

**O que testar:** em `hooks/testa-heredoc-custo.cjs`, "mesmo gh publicando em cwds distintos" é um `bash <<'EOF'` com linhas `cd d<i> && gh issue create --title t --body x` até perto de 32 KB, com exit 0 ou 2 e tempo de parede ≤ 5 s. Desde a emenda do verificar, "mesmo gh publicando em cwds distintos no topo, 64 KB" traz as mesmas linhas no topo, sem heredoc. É ele que pega a mutação.

pronto quando: `node hooks/testa-heredoc-custo.cjs` imprime `ok` para o caso novo, para o de 64 KB no topo (emenda do verificar) e para os 14 da tarefa 9. `bash hooks/testa-gate-publicacao-destino.sh` segue com 0 falhas. Com a mutação, o caso da fixture falha por tempo.

### 11. `${G}` no topo e corpo analisado igual ao topo [tipo: implementar]
atende: D17
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 9, 10
busca:
- catalogo | listar --raiz hooks | estendo segmentosParaGate de hooks/gate-subagente-sem-gh.cjs:214
desfecho: estender
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: if (c === "$" && cmd[i + 1] === "{") {
  para: if (false) {
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "D17 ${G} issue close 7 no topo barra"

**O que codar:** a causa, medida em 11/12, é que `segmentosParaGate` (`hooks/gate-subagente-sem-gh.cjs:214`) parte o segmento em `{` e `}`, e `${G} issue close 7` vira três pedaços (`$`, `G`, ` issue close 7`), sem o `gh` na frente da família. A rede W2 (`indiceSequenciaGh`) já trata `${NOME}` como `gh`. O conserto: no segmentador, fora de aspas, `${` copia até o `}` que fecha para dentro do segmento, sem separar, com a linha literal do alvo de mutação. Os segmentos de corpo `analisado` (`segmentosParaGate(heredoc.corpo)`, linha 342) já vão para a mesma lista. Depois do conserto do topo, a régua corpo-contra-topo abaixo confere que nenhuma checagem do topo ficou de fora para eles.

**O que testar:** em `hooks/testa-gate-subagente-sem-gh.cjs`, todos com `agent_id`: "D17 ${G} issue close 7 no topo barra" (exit 2); "D17 cat > t.sh com ${G} issue close 7 e bash t.sh barra" (exit 2, a perda da revisão 5); e os controles "D17 echo ${G} > nota.txt passa" e "D17 x=${G:-gh}; echo ok passa" (exit 0; `echo ${G} issue close 7` barra como `echo $G issue close 7` já barrava na base). Em `hooks/testa-heredoc-custo.cjs`, a régua: "corpo igual ao topo: <grafia> (<gate>)", para as 26 grafias de `<handoff>/medicao-custo/rev5-pares.cjs` (copiadas como lista literal na bateria, montadas com `String.fromCharCode(92)` onde há contrabarra) nos dois gates. O exit de `bash <<'EOF'` / `cd a && <grafia> issue close 7` / `EOF` tem de ser igual ao exit de `<grafia> issue close 7`.

pronto quando: `node hooks/testa-gate-subagente-sem-gh.cjs` imprime `ok` para os quatro casos `D17` e para os de hoje, com 0 falhas. `node hooks/testa-heredoc-custo.cjs` imprime `ok` para os 52 casos da régua. Com a mutação, "D17 ${G} issue close 7 no topo barra" falha.

### 12. Calibração do teto: os casos de tempo da D15 [tipo: teste]
atende: D15, D16
arquivos: `hooks/testa-heredoc-custo.cjs`, `hooks/lib/heredoc.cjs`
depende de: 10, 11
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-staging-total.cjs`
  de: const tetoHeredoc = tetoDoAnalisado(cmd);
  para: const tetoHeredoc = { excede: false };
  bateria: `node hooks/testa-heredoc-custo.cjs`
  fixture: testa-heredoc-custo.cjs, caso "1 MB analisado: gate-staging-total sai 2 em até 5 s"

**O que testar:** casos de tempo em `hooks/testa-heredoc-custo.cjs`. Cada um vale para os sete gates, com exit 0 ou 2 e no máximo 5 s, um gate por vez e sem paralelo:
- no teto: linhas repetidas; `cd d<i>` distintos com o mesmo `gh`; `cd x` relativo repetido; 16 heredocs analisados repartindo o teto; heredoc único `cat > t.sh` + `bash t.sh`;
- acima do teto, exit 2: 1 MB analisado; 16 × 60 KB; e a cadeia de 16 da emenda anterior, com corpos grandes.

Os nomes seguem "<forma>: <gate> ...". Se algum gate passar de 5 s no teto, conserta-se o gate (lista fechada) ou baixa-se o teto em `hooks/lib/heredoc.cjs`, sem cair do piso. O valor final vai para o relatório.

**Calibração medida em 11/12** (`medir64.cjs` no scratchpad da sessão, teto elevado só durante a medida e restaurado). No teto de 32 KB, o maior tempo da bateria foi 983 ms (`gate-worktree`, `mesmo gh publicando em cwds distintos`). Com 64 KB, nas formas `cd d<i> && gh issue close 7`, `cd x` relativo e `gh issue create` em cwds distintos, o `gate-worktree` foi a 2,9 s, 3,4 s e 2,2 s, e o `gate-publicacao-destino` a 1,5 s. O crescimento é quase quadrático, e 64 KB não cabe no critério de 1,5 s sobre a base. **O teto fica no piso: 32 KB e 1.000 linhas.**

pronto quando: `node hooks/testa-heredoc-custo.cjs` sai 0 com `0 falha(s)`, e cada caso de tempo imprime o tempo medido. Com a mutação, o caso da fixture falha, por tempo ou por exit. O diferencial contra a base (acréscimo abaixo de 1,5 s no teto, e nenhum par de `rev5-pares.cjs` com 2 na base e 0 no HEAD) é do `verificar`.

### 13. Teto de contagem de heredocs na lib [tipo: implementar]
atende: D14
arquivos: `hooks/lib/heredoc.cjs`, `hooks/testa-heredoc-classes.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 12
busca:
- catalogo | listar --raiz hooks/lib | estendo tetoDoAnalisado de hooks/lib/heredoc.cjs:1225
desfecho: estender
prova: `node hooks/testa-heredoc-classes.cjs`
mutacao:
  arquivo: `hooks/lib/heredoc.cjs`
  de: if (heredocs > TETO_HEREDOCS) return { excede: true, bytes, linhas, heredocs };
  para: if (false) return { excede: true, bytes, linhas, heredocs };
  bateria: `node hooks/testa-heredoc-classes.cjs`
  fixture: testa-heredoc-classes.cjs, caso "teto: 17 heredocs vazios excedem pela contagem"

**O que codar:** em `hooks/lib/heredoc.cjs`, a constante `TETO_HEREDOCS = 16`, exportada. `tetoDoAnalisado(cmd)` conta os heredocs antes de classificar. Na rodada 7 a contagem era por operador (`posicoesDeOperadorHeredoc(cmd).length`); desde a tarefa 15 ela é `heredocsDoTexto` mais a contagem bruta, e a mensagem fala em operadores `<<` e, acima do teto, devolve excede sem chamar `classesDoComando`. A contagem vai no retorno (`heredocs`). `mensagemDoTeto` cita a contagem: quando o motivo é a contagem, "O comando tem <n> heredocs, acima do teto de 16"; quando são os bytes, o número de heredocs entra junto com bytes e linhas.

**O que testar:** em `hooks/testa-heredoc-classes.cjs`, "teto: 16 heredocs analisados somam todos" (excede false), "teto: 17 heredocs vazios excedem pela contagem" e "teto: 17 heredocs inertes também contam". O antigo caso "17 heredocs pequenos fora do orçamento contam todos" sai, porque não chega mais a somar. Em `hooks/testa-heredoc-custo.cjs`, no teto: "16 heredocs de uma linha publicando" e "16 cat > t.sh publicando e executados", com no máximo 5 s nos sete gates. Acima do teto, exit 2 em no máximo 5 s nos sete gates: "17 heredocs vazios", "20000 heredocs vazios", "700 heredocs de uma linha publicando" e "5000 cat > t.sh vazios e bash t.sh". E "mensagem do teto cita 17 heredocs".

pronto quando: `node hooks/testa-heredoc-classes.cjs` e `node hooks/testa-heredoc-custo.cjs` saem com 0 falhas, e as baterias dos sete gates seguem com 0 falhas. Com a mutação, o caso da fixture falha.

### 14. Cabeça do `gh` sem a variável colada no `gate-subagente-sem-gh` [tipo: implementar]
atende: D17
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`
depende de: 11, 13
busca:
- catalogo | listar --raiz hooks | estendo indiceSequenciaGh de hooks/gate-subagente-sem-gh.cjs:188
desfecho: estender
prova: `node hooks/testa-gate-subagente-sem-gh.cjs`
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: return token.includes("$") ? semChavesAteParar(token.replace(/\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?!$-]/g, "")) : token;
  para: return token;
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "revisao 7 classe: 522 combinacoes de grafia x wrapper x contexto barram" (emenda da rodada 8: com as três leituras da tarefa 16, `${x}gh` barra mesmo sem esta função; o que depende só dela é `$x${y}gh`, `$1gh` e `$@gh`, que caem na mutação)

**O que codar:** a causa: na base, o segmentador partia o comando nas chaves e `${x}gh` virava `gh`. Depois da tarefa 11, a cabeça do comando é `${x}gh`, que nem a W2 nem a posição de comando leem como `gh`. O conserto: `semVariavelColada(token)` tira `${NOME}` e `$NOME`, e `cabecaViraGh` compara o resultado sem contrabarra, sem aspas e em minúsculas com `gh` ou `gh.exe`. As duas funções valem na W2 (`indiceSequenciaGh`) e na posição de comando depois de wrapper (`processarSegmento`, onde `env ${x}gh` não chegava à W2).

**O que testar:** em `hooks/testa-gate-subagente-sem-gh.cjs`, todos com `agent_id`: "revisao 6: <forma> issue close 7 barra" para `${x}gh`, `${x}${y}gh`, `${x}'gh'`, `${x}GH`, `${x}gh.exe`, `x=1 ${x}gh`, `env ${x}gh`, `time ${x}gh`, `nohup ${x}gh` e `$x${y}gh`; "revisao 6: bash <<EOF com ${x}gh issue close 7 barra"; e o controle "revisao 6 controle: ${x}ghx issue close 7 passa".

pronto quando: `node hooks/testa-gate-subagente-sem-gh.cjs` sai com 0 falhas, e as formas do revisor 6 (`formas-nome.cjs`) não têm nenhum par com 2 na base e 0 no HEAD. Com a mutação, o caso da fixture falha.

### 15. Contagem de heredocs que os gates realmente processam [tipo: implementar]
atende: D14
arquivos: `hooks/lib/heredoc.cjs`, `hooks/testa-heredoc-classes.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 13
busca:
- catalogo | listar --raiz hooks/lib | estendo tetoDoAnalisado de hooks/lib/heredoc.cjs:1225
desfecho: estender
prova: `node hooks/testa-heredoc-classes.cjs`
mutacao:
  arquivo: `hooks/lib/heredoc.cjs`
  de: if (heredocs <= TETO_HEREDOCS && contaOperadoresBrutos(cmd) > TETO_HEREDOCS) {
  para: if (false) {
  bateria: `node hooks/testa-heredoc-classes.cjs`
  fixture: testa-heredoc-classes.cjs, caso "teto: 17 heredocs dentro de ${...} excedem"

**O que codar:** em `tetoDoAnalisado`, a primeira contagem é `heredocsDoTexto(cmd).length`, que pula o corpo de cada heredoc e para em 200. Quando `contaOperadoresBrutos(cmd)` (todo `<<` que não é `<<<`, sem olhar aspas nem expansão) passa de 16, a contagem passa a ser o máximo entre as duas. A bruta é feita sobre `mascararCorposDeHeredoc(cmd)`, para que o `<<` de um corpo de dado (C++, texto sobre heredoc) não conte. A mensagem diz "operadores `<<` (heredoc ou deslocamento)".

**O que testar:** em `hooks/testa-heredoc-classes.cjs`, "teto: 17 heredocs dentro de ${...} excedem" e "teto: 40 << de C++ num corpo de dado nao contam". Em `hooks/testa-heredoc-custo.cjs`, acima do teto e com exit 2 em no máximo 5 s nos sete gates: "20000 heredocs dentro de ${y:-$(...)}" e "20000 heredocs dentro de "$(...)"". A mensagem do teto passa a citar "17 operadores".

pronto quando: as duas baterias saem com 0 falhas, e os 9.335 comandos do corpus seguem sem nenhum acima do teto (o máximo medido é 8 heredocs). Com a mutação, o caso da fixture falha.

### 16. Cabeça do `gh` em falha fechada e corpo analisado nunca mais fraco que a base [tipo: implementar]
atende: D17
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 14
busca:
- catalogo | listar --raiz hooks | estendo indiceSequenciaGh de hooks/gate-subagente-sem-gh.cjs:188
desfecho: estender
prova: `node hooks/testa-gate-subagente-sem-gh.cjs`
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: if (/(^|\/)gh(\.exe)?$/.test(t)) return true;
  para: if (false) return true;
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "revisao 7 classe: 522 combinacoes de grafia x wrapper x contexto barram"

**O que codar:** no `gate-subagente-sem-gh`, `semVariavelColada` tira toda expansão que pode valer vazio (`${...}`, `$NOME` e os parâmetros especiais). `cabecaViraGh` testa três candidatos, e basta um virar `gh` (ou terminar em `/gh`): sem as expansões; sem os `${...}` e depois sem os `$`, porque `$'g'h` chega como `$gh`; e com `${NOME:-palavra}` trocado pela palavra. Na posição de comando, `cabecaViraGh` vale junto com `normalizarExecutavel`. Quando o token da posição de comando tem `$`, a W2 olha dali em diante, mesmo depois de wrapper conhecido. O segmentador junta `${NOME:-palavra}` cuja palavra seja só letras, dígitos e `_./-`. Nos dois gates, o corpo analisado também vai para `TEXTOS_DE_HEREDOC`, como todo corpo ia na base.

**O que testar:** em `hooks/testa-gate-subagente-sem-gh.cjs`, a seção "revisao 7 classe". São 29 grafias que o bash lê como `gh` com as variáveis vazias (25 na rodada 8, mais 3 da revisão 9 e 1 da revisão 10), × 6 wrappers (nenhum, `env`, `sudo`, `nice -n 5`, `timeout 5`, `command`) × 3 contextos (topo, corpo `bash <<'EOF'`, `cat > t.sh` mais `sh t.sh`), e todas barram (522 combinações). Também barram 2, 15, 17 e 40 níveis de `${a:-` entre aspas. Há também os controles `${x}ghost issue close 7`, `npm run ${x}gh`, `ls ${HOME}/gh` e `echo $HOME/ghx issue close 7`, que passam.

pronto quando: a bateria sai com 0 falhas, e as formas do revisor 7 (`formas-novas`, `formas-reg` e `formas-nome`) não têm nenhum par com 2 na base e 0 no HEAD. Com a mutação, o caso da fixture falha.

### 17. Cabeça do `gh` sem regex quadrático [tipo: implementar]
atende: D15, D16
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 16
busca:
- catalogo | listar --raiz hooks | estendo indiceSequenciaGh de hooks/gate-subagente-sem-gh.cjs:188
desfecho: estender
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: semDolar(semChaves(cabeca)),
  para: semDolar(cabeca.replace(/\$\{[^}]*\}/g, "")),
  bateria: `node hooks/testa-heredoc-custo.cjs`
  timeout: `1200000`
  fixture: testa-heredoc-custo.cjs, caso "token com 8000 ${x:- sem fechar no topo: gate-subagente-sem-gh"

**O que codar:** `semChaves(token, comPalavra)` tira os `${...}` por varredura linear (`indexOf`). Sem `}` à frente, ela para. Com `comPalavra`, troca `${NOME:-palavra}` pela palavra. `semVariavelColada` e as duas últimas leituras de `cabecaViraGh` passam a usá-la, e nenhum regex `[^}]*` sobra na cabeça do `gh`.

**O que testar:** em `hooks/testa-heredoc-custo.cjs`, no teto e nos sete gates, com no máximo 5 s e exit 0 ou 2: "token com 6200 ${x:- sem fechar em corpo analisado", "token com 6200 ${x:- sem fechar em cat > t.sh executado" e "token com 8000 ${x:- sem fechar no topo".

pronto quando: `node hooks/testa-heredoc-custo.cjs` e `node hooks/testa-gate-subagente-sem-gh.cjs` saem com 0 falhas. Com a mutação, o caso da fixture passa de 5 s.

### 18. `gate-staging-total`: `case ... esac` e início de segmento em tempo linear [tipo: implementar]
atende: D7, D15
arquivos: `hooks/gate-staging-total.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 17
busca:
- catalogo | listar --raiz hooks | estendo ehPontoForaDePosicaoDeComando de hooks/gate-staging-total.cjs:213
desfecho: estender
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-staging-total.cjs`
  de: if (temCaseComEsac(texto)) return false;
  para: if (/\bcase\b[\s\S]*\bin\b[\s\S]*\besac\b/.test(texto)) return false;
  bateria: `node hooks/testa-heredoc-custo.cjs`
  timeout: `1200000`
  fixture: testa-heredoc-custo.cjs, caso "case in repetido sem esac no topo, 96 KB: gate-staging-total"

**O que codar:** `temCaseComEsac(texto)` responde a mesma pergunta do regex antigo com três buscas lineares: o primeiro `case`, o primeiro `in` depois dele e algum `esac` depois desse. `inicioDoSegmento(texto, segs, idx)` guarda num `WeakMap`, por `segs`, o início de cada segmento já achado, e o laço `for k < idx` sai.

**O que testar:** em `hooks/testa-heredoc-custo.cjs`, nos sete gates, com no máximo 5 s e exit 0 ou 2: "case in repetido sem esac, 24 KB", "case in repetido sem esac no topo, 96 KB", "4500 linhas (x). a" e "14000 linhas (x). a no topo, 98 KB".

pronto quando: `node hooks/testa-heredoc-custo.cjs` e `bash hooks/testa-gate-staging-total.sh` saem com 0 falhas. Com a mutação, o caso da fixture passa de 5 s.

### 19. `parenteseDeProsa` numa passada só [tipo: implementar]
atende: D7, D15
arquivos: `hooks/gate-staging-total.cjs`, `hooks/testa-heredoc-custo.cjs`
depende de: 18
busca:
- catalogo | listar --raiz hooks | estendo ehPontoForaDePosicaoDeComando de hooks/gate-staging-total.cjs:213
desfecho: estender
prova: `node hooks/testa-heredoc-custo.cjs`
mutacao:
  arquivo: `hooks/gate-staging-total.cjs`
  de: casamentoDeProsa = { texto, par, ultimoRuim };
  para: casamentoDeProsa = { texto: null, par, ultimoRuim };
  bateria: `node hooks/testa-heredoc-custo.cjs`
  timeout: `1200000`
  fixture: testa-heredoc-custo.cjs, caso "14000 parenteses de prosa aninhados no topo, 98 KB: gate-staging-total"

**O que codar:** `parenteseDeProsa(texto, fim)` casa os parênteses do texto numa passada só, com pilha, e guarda, para cada posição, o último caractere que invalida a prosa. O resultado fica guardado por texto. A resposta é a mesma da varredura para trás: o `(` que casa com o `)` de `fim`, sem caractere inválido entre os dois e sem `$`, `<`, `>` ou extglob antes dele. A equivalência foi conferida em 47.243 casos aleatórios, 0 diferenças.

**O que testar:** em `hooks/testa-heredoc-custo.cjs`, nos sete gates, com no máximo 5 s e exit 0 ou 2: "4500 parenteses de prosa aninhados, 31 KB" e "14000 parenteses de prosa aninhados no topo, 98 KB".

pronto quando: `node hooks/testa-heredoc-custo.cjs` e `bash hooks/testa-gate-staging-total.sh` saem com 0 falhas. Com a mutação, o caso da fixture passa de 5 s.

### 7. Versão 2.30.0, README, CHANGELOG e a Issue da D12 [tipo: configurar]
atende: D12, D13
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19

O bump vai num commit próprio, com o título `Versao 2.30.0: máscara de heredoc invertida (#737, #789, #790)` (`CONTRIBUTING.md:311`). A data do CHANGELOG é a do dia do commit, no formato das entradas vizinhas.
mutacao: n/a
  motivo: número de versão, texto de changelog e abertura de Issue, sem comportamento a inverter
pronto quando: com o checkout da branch, depois de `git fetch origin main`, `node scripts/conferir-versao.cjs` sai 0, e:
- as duas `plugin.json` dizem `"version": "2.30.0"`;
- o selo do `README.md` diz `vers%C3%A3o-2.30.0` e `alt="versão 2.30.0"`;
- o `CHANGELOG.md` ganha `## 2.30.0 — <data do commit>` acima da 2.29.0, em prosa curta como as vizinhas. A entrada diz quatro coisas: a máscara de heredoc inverteu o padrão (o corpo é dado só para consumidor de lista fechada, #737); três gates montam o mapa de cwd sobre o texto mascarado (#789); delimitador sem aspas e `.` solto (#790); o staging ganhou a segunda leitura "só git"; e acima do teto de corpo analisado (D14) os sete gates barram com a mensagem que manda gravar o script com Write;
- as linhas da tabela de gates do `README.md` que dizem quando o corpo de heredoc é código passam a descrever as três classes. São as linhas do `gate-staging-total.cjs` (188, "Heredoc citado que vira script…"), do `gate-fechar-issue.cjs` (192) e do `gate-subagente-sem-gh.cjs` (195). O texto novo diz que o corpo é dado só quando vai para um consumidor da lista fechada ou para um interpretador não-shell, e que o resto é lido como código;
- existe uma Issue aberta neste repositório com as quatro formas da D12: `os.execvp('git',['git','add','-A'])`, caminho com espaço, comentário entre os literais e `%w[]` do Ruby. Cada uma vem com o comando de reprodução de `<handoff>/cobertura.cjs` (ids `737-d1` a `737-d4`) e com o exit no `gate-staging-total` depois desta rodada: 0 nas quatro, como na base e na V6 (`cobertura.json`). O título cita `trechosDeListaGit`.
Provado por `node scripts/conferir-versao.cjs`, que sai 0, e por `gh issue list --state open --search "trechosDeListaGit in:title" --json number,title`, que devolve a Issue nova. O número dela vai no corpo do PR, em "Deixado para depois".
