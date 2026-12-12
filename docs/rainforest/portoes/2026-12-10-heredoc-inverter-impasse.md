# Impasse: heredoc-inverter, três reprovações no revisar

As três revisões reprovaram por **tempo**, cada uma num eixo que a rodada anterior não mediu. A lógica de segurança passou nas três: nenhuma achou regressão de detecção, e a terceira rodou 109 contornos sem achar um que a base barrasse e o HEAD deixasse passar.

| Rodada | Achado que reprovou | Conserto aplicado |
|---|---|---|
| 1 | [alta] A classificação recursiva era exponencial no número de heredocs: 10 heredocs levavam 93 s no staging, e no teto de profundidade a máscara deixava de valer | Ponto fixo, calculado uma vez por comando |
| 2 | [media] Custo por tamanho: 16 heredocs de 4 KB levavam 40 s no `gate-fechar-issue`, que refaz o ponto fixo a cada heredoc | Orçamento de 16 heredocs e 400.000 em heredocs² × bytes; fora dele, tudo analisado. O plano ganhou critério de custo: HEAD menos base abaixo de 1,5 s |
| 3 | [media] Fora do orçamento, todo corpo é analisado e segmentado linha a linha, e o `cwdDoSegmento` do `gate-subagente-sem-gh` e do `gate-fechar-issue` varre o mapa de cwd (e a reserva crua da #789) a cada segmento | Pendente |

Medidas da rodada 3:
- 16 corpos de 60 KB: +7,7 s no `subagente-sem-gh` e +4,0 s no `fechar-issue`;
- 1 MB: fura 1,5 s em 5 de 11 repetições.

O custo quadrático é anterior a esta rodada: a base também varre a lista. Só que, na base, esses corpos eram dado e não viravam segmentos.

## O que falta e quanto custa

Indexar os dois mapas de cwd por texto do segmento (um `Map`), nos dois gates, em vez de varrer a lista. Com isso a busca fica constante, e o caminho fora do orçamento volta a ser linear no número de segmentos. Também entram no roteiro de tempo do plano os cenários novos do revisor: 16 × 60 KB, 16 × 40 KB, 16 × 20 KB e 10 × 100 KB.

## Decisão pedida

Liberar a quarta rodada (`estado.cjs liberar --rodada-extra`) para o conserto acima, ou parar o fluxo aqui.

## Rodada 4 (liberada pelo Luís)

O índice por texto entrou no `gate-subagente-sem-gh` e no `gate-fechar-issue`, e o critério de custo passou a valer só dentro do orçamento, por decisão do Luís. A revisão 4 achou a detecção idêntica à base em 112 pares e reprovou por tempo no `gate-publicacao-destino`: um heredoc único analisado de 390 KB levava +13 s, e um maior estourava a memória. O `cwdsDoSegmentoGh` filtra o mapa a cada segmento e acumula cwds repetidos. Esse é o último gate com o padrão.

A quinta rodada foi liberada pelo Luís: índice por texto e cwds sem repetição nesse gate, mais um caso de bateria de heredoc único grande.

## Rodada 5

O índice do `gate-publicacao-destino` guardava as entradas brutas, e a deduplicação ainda percorria as 13.000 cópias por segmento. O índice passou a guardar os pares já sem repetição. Com 1 MB analisado, o `gate-subagente-sem-gh` levava +2,7 s: ele calculava o mapa cru igual ao mascarado e desescapava todo token. Agora reaproveita o mapa e pula o token que não pode virar `gh`.

## Revisão 5: o padrão não converge

A revisão 5 reprovou com dois achados que existem desde a rodada 3 e que nenhuma revisão anterior mediu:

- **Detecção:** `${G} issue close 7` num corpo executado barrava na base, porque o corpo era lido como texto, e no HEAD passa pelo `gate-subagente-sem-gh`.
- **Custo:** no `gate-publicacao-destino`, o mesmo `gh` em cwds distintos dentro de um corpo analisado é quadrático (`textosDoSegmentoGh` refaz `corposEmbutidos(cmd)` para cada cwd). Com 7 KB são +4,2 s, e com 248 KB o gate morre sem memória (exit 134), o que deixa o comando passar.

O gate também ficou sem tarefa no plano (creep).

Cinco rodadas, cada uma achando o gate seguinte. A causa comum é que a inversão expõe como código, a gates escritos para corpo-dado, texto que antes eles nunca segmentavam. O custo e a cobertura de cada gate sobre corpo analisado nunca foram desenhados: entraram rodada a rodada, por achado.

## Rodada 6 (redesenho D14 a D18) e revisão 6

O redesenho entrou: teto de 32 KB ou 1.000 linhas de corpo analisado (acima disso os sete gates barram), `${G}` reconhecido no topo, deduplicação do `gh` repetido no `gate-publicacao-destino` e a bateria `testa-heredoc-custo.cjs`. A revisão 6 confirmou a régua de detecção nos 260 pares (nenhum par com base 2 e HEAD 0 nas formas da D17) e reprovou com três achados altos e um baixo:

1. **Detecção:** `${x}gh issue close 7` (e a família `x=1 ${x}gh`, `${x}${y}gh`, `${x}'gh'`, `${x}gh.exe`, `env ${x}gh`) barra na base e passa no HEAD no `gate-subagente-sem-gh`. O `indiceSequenciaGh` só aceita a variável sozinha no token.
2. **Custo:** o teto mede bytes, não o número de heredocs. 1.000 heredocs vazios levam 5,5 s no `fechar-issue` e no `subagente-sem-gh`; 20.000 estouram o tempo do hook e o comando passa.
3. **Custo:** 700 heredocs de uma linha publicando, dentro do teto de bytes, levam 46 s no `gate-publicacao-destino` (a base passa de 60 s; não é regressão, mas o teto não cobre).
4. **[baixa]** A mensagem do teto não cita a contagem de heredocs.

## O que falta e quanto custa

Os achados 2 e 3 têm o mesmo conserto: o teto passa a contar também o número de heredocs (máximo no corpus de 9.335 comandos: 8; teto proposto: 64). O achado 1 é normalizar o token antes de comparar com `gh`: tirar `${NOME}`/`$NOME` e aspas. Estimativa: uma rodada, sem mexer em decisão do design além de estender a D14.

## Decisão pedida

Liberar a sétima rodada para o conserto acima, ou parar o fluxo e abrir o PR com o que está (os achados 2 e 3 viram Issue; o 1 é regressão e precisaria entrar).

## Rodada 7 e revisão 7

A sétima rodada foi liberada pelo Luís ("pode fazer enquanto achar que é valido"). Ela fechou os quatro achados da revisão 6: o teto passou a contar heredocs (16) e `${x}gh` voltou a barrar. A revisão 7 reprovou com dois achados altos:
1. **Cabeça do `gh`:** `${x}$'g'h`, `g\h` atrás de wrapper e `sudo $'g'h` num `cat > t.sh` executado davam 2 na base e 0 no HEAD. Foi a terceira revisão seguida com uma grafia nova da mesma classe.
2. **Contagem:** `posicoesDeOperadorHeredoc` pula `${...}` e aspas duplas, mas o laço dos gates não. Com 20.000 heredocs dentro de `${y:-$(...)}`, o hook estourava o tempo.

## Rodada 8 (liberada pela mesma autorização)

Como a classe se repetiu, o conserto passou a cobri-la inteira, sem tapar a forma:
- a cabeça do `gh` falha fechada, com três leituras do token;
- o corpo analisado também passa pela varredura de texto da base, nos dois gates;
- a bateria gera 450 casos (grafia × wrapper × contexto);
- a contagem usa os heredocs que os gates processam, com a contagem bruta fora dos corpos de dado como piso.

Nenhuma forma do revisor 7 ficou com 2 na base e 0 no HEAD, e as sete baterias de gate fecham com 0 falhas.

## Revisão 8 e rodada 9

A revisão 8 não achou nenhuma regressão de detecção em 2.338 formas, nem falso positivo em comando comum. Ela reprovou só por custo, e o defeito nasceu na própria rodada 8: os regex `[^}]*` da cabeça do `gh` eram quadráticos num token com milhares de `${` sem `}`. O token levava 45 s no topo e chegava a SIGTERM dentro do teto. A rodada 9 trocou esses regex por varredura linear, e o mesmo token agora leva menos de 0,75 s. Os casos de custo entraram na bateria. É conserto mecânico, sem decisão nova, e continua valendo a autorização do Luís.

## Revisão 9 e rodada 10

A revisão 9 confirmou o conserto da rodada 9 e não achou regressão nas 1.114 formas da classe já conhecida. Os achados novos foram defeitos que já estavam no fluxo e que nenhuma revisão anterior tinha medido:
- o regex cúbico do `case ... esac` e o laço quadrático do `gate-staging-total`;
- `${x}$y'gh'`, que perdia a fronteira da aspa no tokenizador.

A revisão de segurança automática achou também as chaves aninhadas. A rodada 10 conserta os quatro e mantém a mesma classe de bateria. Sinal de convergência a acompanhar: desde a revisão 8, os achados vêm de partes do código que as revisões anteriores não atacavam, e não da classe consertada na rodada anterior.

## Revisão 10 e rodada 11

A revisão 10 não achou perda de detecção nem falso positivo novo. Ela reprovou por um laço quadrático no `parenteseDeProsa` do `gate-staging-total`, com parênteses de prosa aninhados: 47 s em 98 KB no topo. A rodada 11 casa os parênteses numa passada só, e a equivalência com a versão antiga foi conferida em 47.243 casos aleatórios, sem nenhuma diferença. Também faz a varredura de chaves falhar fechada depois de 16 passadas. A convergência segue a mesma tendência: o achado veio de um ponto que nenhuma revisão anterior tinha atacado, e a classe já consertada não voltou.

## Revisão 11 e verificar

A revisão 11 aprovou. O `verificar` recusou na catraca de mutações duas tarefas, e o defeito era do teste, não do gate. Na tarefa 10, o caso de 32 KB não separava mais o gate com o atalho do gate sem ele: o mutado levava 3,7 s, abaixo dos 5 s. Na tarefa 9, a bateria mutada passava dos 300 s. A rodada 12 troca a fixture da tarefa 10 por um caso de 64 KB no topo, que leva 0,7 s sem a mutação e 12,9 s com ela, e dá `timeout` de 20 min à mutação da tarefa 9. O código dos gates não muda.

## Revisão 12 e a segunda passada do verificar

A revisão 12 aprovou. A segunda passada do verificar ainda recusou a tarefa 19 por tempo: a bateria mutada passou dos 300 s, depois de ter ficado vermelha na primeira passada. As mutações de custo das tarefas 17, 18 e 19 levam de 137 a 271 s e ganham o mesmo `timeout` de 20 min da tarefa 9. Só o plano muda.
