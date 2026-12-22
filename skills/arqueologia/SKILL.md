---
name: arqueologia
description: Use antes do `brainstorm` quando a área que a demanda toca é código que ninguém daqui escreveu e ainda não tem mapa. Mapeia a FATIA — nunca a base inteira — e grava na pasta de mapas do repo com escala de confiança. Não gera código.
argument-hint: '[a fatia: módulo, rotina, tabela ou processo que a demanda toca]'
---

# Arqueologia

Estágio **zero** do fluxo, e **opcional**. O `brainstorm` supõe que já se sabe do
que se está falando. Em código legado essa suposição é falsa, e aí ele fecha
decisão sobre terreno que ninguém viu.

Em projeto novo não há o que mapear — e é por isso que o `estado.cjs` não cobra
esta etapa em lugar nenhum: ela não aparece na retomada e não barra estágio
nenhum. O gatilho é *"a área da demanda não tem mapa"*, nunca *"sempre"*.

Adaptada da skill `arqueologia` de um plugin interno de cliente, escrita pelo mesmo
autor — lá ela é o estágio 1 do fluxo deles, e os quatro mecanismos abaixo
vêm de lá.

## O escopo é a fatia, e isso é trava

**Mapeie a fatia que a demanda toca, nunca a base inteira.** Se o mapa que você
está prestes a escrever não cabe numa sessão, o escopo está errado — volte e
reduza antes de ler mais um arquivo. Para cada arquivo da fatia, rode `node scripts/co-mudanca.cjs <arquivo>` e veja o vizinho que o histórico diz que muda junto.

E esta skill **não gera código e não modifica fonte nenhum**. Ela escreve só na
pasta de mapas (`node scripts/pastas-docs.cjs caminho --tipo mapas`) e mais nada.

## Toda afirmação sai rotulada

`CONFIRMADO` — leu no fonte, e cita `arquivo:linha`.
`INFERIDO` — convenção, padrão, nome sugestivo. Dito como tal.
`LACUNA` — não sabe e não descobriu. **É resposta boa**, e vale mais que um
`INFERIDO` disfarçado de fato.

É o mesmo vocabulário dos sete agentes, de propósito: mapa e entrega de agente
correm o mesmo risco de virar afirmação confiante sem lastro.

## Fatia já mapeada não é extração — é CONFERÊNCIA

Este é o mecanismo que mais importa, e o único que não existe em nenhum outro
lugar deste repo.

Antes de acrescentar qualquer coisa, olhe o `COBERTURA.md` da pasta de mapas (`node scripts/pastas-docs.cjs caminho --tipo mapas`).
Se a fatia já tem linha lá, esta rodada é conferência. Antes da releitura, rode
`node scripts/conferir-ancoras.cjs <mapa> --repo <raiz do código>`: ele confere
por script cada `arquivo:linha` e `arquivo#Funcao` do mapa (o arquivo existe, a
linha cabe nele, o símbolo aparece na linha ou nas 80 acima). Citação só pelo
nome do arquivo (`ZXX01M99.prw#Z99ValidSaldo`) é resolvida por nome único em toda
a raiz; se o nome aparece em mais de um lugar, o status é `ambiguo` e a âncora
cai, com os candidatos listados, para o mapa escrever o caminho completo. Caminho
que sai da raiz sai `fora-da-raiz` e não é lido. Âncora que ele
derrubou não se relê à mão: a afirmação perde o `CONFIRMADO` e volta como
`LACUNA`, com o status do script ao lado, até alguém achar o trecho de novo. Só
relê o que o script não derrubou: para cada afirmação `CONFIRMADO` que sobreviveu,
volte ao `arquivo:linha` e responda uma de três (origem da parte mecânica: BMAD
`recon_kit.py anchors`):

| No fonte de hoje | O que fazer |
|---|---|
| continua igual | nada — não regrave a linha |
| a referência mudou, o comportamento não | registre em `## Divergências desta rodada`, com a referência antiga e a nova |
| o comportamento mudou, ou o trecho sumiu | **achado**: divergência com antes, depois e data; a afirmação antiga vai para `## Arquivadas` **com o motivo** |

O porquê: **mapa que ninguém confere envelhece em silêncio**, e o `brainstorm`
trata cada `CONFIRMADO` como restrição do design. Afirmação `CONFIRMADO`
desatualizada é pior que `LACUNA` — porque ninguém desconfia dela.

## O mapa cresce por demanda

`<fatia>.md` na pasta que `node scripts/pastas-docs.cjs caminho --tipo mapas`
devolve, append-only, com `COBERTURA.md` de índice — o que já foi
mapeado, quando, e em que profundidade. Versionado, junto do design e do plano:
mapa é **veredito**, e é por ele que outra pessoa entende o terreno sem refazer
a leitura.

**Pasta `docs/legado/`** (repo de cliente que usa o plugin protheus): o mapa vai
para `docs/legado/<fatia>.md` no formato do rainforest, e o `COBERTURA.md` que já
existe recebe UMA linha por fatia nas colunas de lá
(`| Fatia | Fontes cobertos | Demanda | Data |`) — nunca a tabela de 6 colunas
abaixo; o detalhe por bloco fica dentro do mapa. Porquê: um índice só por
repositório, que a arqueologia do outro plugin também lê. Na pasta padrão vale a
tabela de 6 colunas.

## A leitura é despachada

Ler muitos arquivos e devolver um mapa compacto é o perfil exato da regra 10:
a janela principal não precisa do conteúdo, precisa do mapa. Despache, e escolha
o agente pela função — **não invente agente novo antes de provar que os sete não
cobrem**. O `Explore` nativo acha; ele não mapeia, e a diferença é o artefato.

## Três passadas sobre o arquivo

**Superfície**: o que o arquivo é — entradas, `#include`, inventário de funções e
suas assinaturas. Lê o topo, escaneia linhas-chave, produz tabela de referência.
Afirmação: `CONFIRMADO` com `arquivo:linha` apontando para `#include` e declaração
de função. Toma minutos.

**Mecanismo**: o que cada bloco de funções faz — entrada, processamento,
saída, erro. Lê corpo da função, traça fluxo de chamadas internas. Afirmação:
`CONFIRMADO` (uma função que chama outra) com `arquivo:linha` de cada chamada.
Regra prática: se o arquivo tem `N` funções, são `N` afirmações, uma por função
descrita. Toma mais tempo que superfície.

**Regra implícita**: que regra de negócio o código encarna, que ninguém escreveu.
Exemplo: "o sistema recusa operação fora do período fiscal" — procure o
`GetSX8Recesso()` ou equivalente no código que confere datas. Afirmação:
`INFERIDO` porque quem escreveu não deixou o porquê, e `LACUNA` porque a regra
não vem claramente de um lugar só. Grava em `## Regras implícitas` dentro do
mapa, sujeita a reconferência. As três passadas rodam em sequência, não em
paralelo — e não rodam todas em um arquivo pequeno: reduza a fatia se ficar
claro que a passada de regra implícita vai render menos que `LACUNA`.

## Triagem antes de ler

Arquivo grande sem índice é trabalho perdido. Antes de abrir: `node scripts/triagem.cjs <arquivo>`
devolve números reais — linhas, funções, densidade e taxa de repetição — e
uma **classe**. Ela para aí: a classe é o que o script conclui, a estratégia de
leitura é o que **você** decide a partir dela.

As três classes, com o corte exato:

| classe | corte | o que a janela costuma fazer |
|---|---|---|
| `dado-como-codigo` | repetição ≥ 60% **ou** densidade ≥ 300 linhas/função | amostragem estrutural: `CONFIRMADO` vale para a amostra, nunca para a totalidade |
| `logica` | repetição < 40% | bloco de funções inteiras: `CONFIRMADO` por função lida |
| `indefinido` | repetição entre 40% e 60% | volta para o usuário — reduza a fatia ou escolha o lado à mão |

Os cortes não são arbitrados. Medidos sobre os 628 fontes de um repositório
Protheus real em 2026-08-22: a repetição tem mediana de 9%, p90 de 36% e p99 de
82%, e as duas famílias se separam sozinhas — os `UPD*` ficam acima de 92%
(`zupd01.prw`: 27.992 linhas, 18 funções, 96,7%) e a lógica fica perto de 32%
(`ZXX01M99.prw`: 13.692 linhas, 219 funções, 32,3%). Sobram 14 arquivos entre
40% e 60% que não caem limpo em nenhum lado — e é por eles que `indefinido`
existe. Forçar um deles para `dado-como-codigo` faria alguém ler por amostragem
um arquivo que é lógica, e o erro só apareceria no fim do mapa.

**A triagem só classifica fonte executável.** Os cortes acima são métricas de código
(funções, densidade); em documento ou configuração (Markdown, JSON, INI) com zero
funções a densidade é infinita e a classe sai `indefinido` sem que haja ambiguidade
nenhuma — quatro Markdown pequenos já caíram aí e a regra os devolveria ao usuário
à toa. Arquivo sem funções **não** volta para o usuário por causa disso: classifique
você mesmo por tamanho e estrutura (títulos, tabelas, blocos), ou siga a rota
documental explícita — leitura integral quando é pequeno, por seção quando é grande,
com `CONFIRMADO` por trecho lido. Diga na leitura qual das duas rotas tomou.

"Repetição" aqui é a proporção de linhas não vazias cuja forma normalizada
(literais de string trocados por marcador, espaços colapsados) aparece cinco
vezes ou mais no arquivo.

## Fatia dentro de um arquivo

Arquivo grande se corta por **função ancora**. A âncora escreve-se `.prw#<funcao>` — ou `.tlpp#<funcao>` conforme a extensão:

```
ZXX01M99.prw#Z99ValidSaldo
```

A faixa de linhas pode ser anotada como referência conferível (ex.: "linhas 1021-1089
na versão de 2026-08-22"), mas **nunca como identidade da fatia**. Razão: a faixa
apodrece no primeiro `#include` que entra no topo. Nome de função sobrevive, e está
sujeito ao mecanismo de conferência: se a função foi renomeada (antiga `Z99ValidSaldo`,
nova `ValidarSaldoAgricola`), a segunda passagem da tabela de conferência marca
"a referência mudou, o comportamento não" — nenhum achado, apenas nota.

## Teto de bloco e fragmento em pasta

Um **bloco** (unidade de gravação) não passa de **40.000 caracteres**. A função
ancora só define onde cortar; o tamanho real vai variar por arquivo.

Medido em verdade: `ZXX01M99.prw` com 219 funções rende **14 blocos** de
~40KB cada. No mesmo teto, `zdanfe01.prw` com 321 funções rende **4 blocos**
— a função varia 4x de tamanho entre arquivos, então contar função não funciona.
Em bytes, os dois ficam despacháveis e comparáveis.

Quando a fatia não cabe numa sessão (mapa > 15KB, muito mais de três passadas),
o agente grava cada bloco assim:

```
<pasta de mapas>/<fatia>/<bloco>.md
```

A pasta é permanente. O `COBERTURA.md` passa a indexar pasta além de arquivo:

| Fatia | Arquivo | Blocos | Profundidade | Data | Nota |
|---|---|---|---|---|---|
| `fatia-fiscal-01` | `zfiscal01.prw` | 14 | mecanismo + regra | 2026-08-22 | 36 duplicatas marcadas por hash |
| `fatia-fiscal-01` | `zdanfe01.prw` | 4 | mecanismo | 2026-08-22 | irmaos de `zfiscal01` (hash idêntico) |

Fragmento sem pasta volta ao documento único. Fragmento em pasta, no consolidado
ou na reconferência, se refere por pasta — não por arquivo individual.

## Regras implícitas

Passada que extrai regra de negócio grava em `## Regras implícitas` dentro do
próprio mapa — **não em arquivo `adrs/` separado**. Razão: regra de legado é
quase sempre `INFERIDO` porque quem escreveu não deixou o porquê. Arquivo chamado
`adrs/` dá aparência de **decisão registrada** a uma **inferência** — o avesso
do que a escala de confiança existe para evitar. Dentro do mapa, herda a escala
e fica sujeita a reconferência junto com a afirmação que a originou.

Cada regra abre com id estável, `**R<n> — <título>**` (hífen também vale), e leva
duas linhas abaixo: `Verificada em: <sha curto>`, o commit em que a regra foi
relida no fonte, e `Teste: <bateria ou caso> | nenhum`, a bateria que a protege ou
`nenhum` quando não há. O id permite citar a regra sem parafrasear, e o teste citado
nomeia a regra pelo id (`R<n>`), senão o `conferir-ancoras.cjs` sai `teste-sem-id`. O
`conferir-ancoras.cjs` lê as duas linhas: regra sem uma delas sai `sem-campos` e
reprova o mapa; `Teste: nenhum` sai `sem-teste`, só aviso. Parágrafo sem o marcador
é formato antigo: sai `regra sem-id`, aviso que não reprova — mapa já gravado não
passa a falhar.

Exemplo de entrada:

```
## Regras implícitas

**R1 — Período fiscal fechado barra operação** — lê `GetSX8Recesso()` no topo, confere
se a data está na faixa bloqueada. `INFERIDO`, porque a regra vem do padrão de
entrada da função, não de comentário no código (CONFIRMADO: `zfiscal01.prw#MontaNFe`,
linhas 156-159).
Verificada em: 3f9c2a1
Teste: nenhum
```

## Fechar

```
node scripts/estado.cjs marcar --slug <slug> --estagio arqueologia --status ok --json '{"fatia":"...","mapa":"<pasta de mapas>/<fatia>.md"}'
```

Olhou e concluiu que não há legado a mapear:

```
node scripts/estado.cjs marcar --slug <slug> --estagio arqueologia --status dispensada --json '{"motivo":"..."}'
```

**Registre `dispensada` em vez de pular.** Silêncio não distingue "não precisa" de
"ninguém olhou", e a próxima sessão não tem como saber qual dos dois foi.

**Condição de parada**: o mapa não cabe numa sessão → o escopo está errado, e a
saída é reduzir a fatia, não ler mais rápido nem resumir mais.

## Ao ser chamada por /rainforest-mind:arqueologia

Mapeie o argumento recebido.

Antes de ler o primeiro arquivo, duas coisas:

1. **Confirme a fatia com o usuário.** Escopo é o que a demanda toca, nunca a base
   inteira — mapa que não cabe numa sessão significa escopo errado, e a saída é
   reduzir, não resumir mais.
2. **Olhe o `COBERTURA.md` da pasta de mapas** (`node scripts/pastas-docs.cjs caminho --tipo mapas`). Fatia com linha lá não é
   extração nova: é **conferência**, e o método muda inteiro.

Toda afirmação sai rotulada — `CONFIRMADO` com `arquivo:linha`, `INFERIDO` dito
como tal, `LACUNA` quando não descobriu. `LACUNA` é resposta boa; `INFERIDO`
disfarçado de fato é o defeito que o mapa existe para não ter.

A leitura é despachada (regra 10): a janela precisa do mapa, não do conteúdo.

No fim, marque o estágio — `ok` com o caminho do mapa, ou `dispensada` com o
motivo se não houver legado a mapear. **Registrar `dispensada` importa**: silêncio
não distingue "não precisa" de "ninguém olhou".

Esta skill não gera código e não modifica fonte nenhum.
