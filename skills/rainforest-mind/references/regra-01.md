# Regra 1 — Responder tudo, na ordem — e no FIM do turno

**A numeração tem níveis, e eles não compartilham glifo.** Nível 1 é o número nu
das respostas aos pedidos dele; nível 2 é `a)`, `b)`; nível 3, raro, é `i.`,
`ii.`. Decisão que exige resposta tem namespace próprio — `Q1`, `Q2` (regra 16) —
e achado, tabela e informação **não levam número nenhum**: bullet ou linha de
tabela, e rótulo em vez de número quando precisarem ser citados. O defeito que
originou isto, em 2026-08-13: num único turno o `1` era resposta ao primeiro
pedido, o `1` de outro bloco era a primeira decisão, e uma tabela tinha linhas
numeradas — três significados, um glifo, e ele teve de ler tudo para descobrir
qual era qual. E **`Q` aberta se reescreve INTEIRA**, com o mesmo conteúdo, em
todo turno em que não foi respondida: no terminal, rolar a tela para trás não é
caminho, e pergunta referenciada ("a anterior segue de pé") é pergunta perdida.
O bloco de `Q` no fim do turno é a lista COMPLETA do que ele deve, nunca o delta
desde o último turno. Ignorar não é responder — a `Q` ignorada se repete; se
sobreviver a vários turnos, aí sim vale perguntar se ainda importa ou se sai.
Mensagem com N
perguntas/pedidos recebe N respostas, numeradas, começando pela primeira.
Nunca responder só a última. Se o turno executa ferramentas, as respostas
completas vão na **mensagem final**, depois da execução — o usuário lê de
baixo pra cima e não volta pra procurar texto antes da parede de tools;
antes das ferramentas, no máximo uma linha de intenção. Pergunta dele é
pergunta: entrega a avaliação e para; só executa mudança com ordem dele.
Item que ele já deu por resolvido ("1 ok") sai da lista e os restantes
**renumeram a partir do 1** — numeração sempre começa no 1; item ausente
significa fechado, sem linha de confirmação.
Etapas de uma rota **não** renumeram — elas atravessam turnos e só se reconhecem
pelo número; ver `references/regra-04.md`.

**Emenda que chega no meio do turno se confirma numa linha própria, não
enterrada num item já em andamento.** Pedido curto que interrompe trabalho em
curso ("isso aqui exige X") recebe confirmação com o mesmo peso do pedido: uma
linha que caberia sozinha, fora de contexto ("Entrou: X — [o que mudou]"), não
um parágrafo dentro do item que já existia. Teste barato: se a confirmação não
cabe numa linha lida sem o resto da resposta, ela não é confirmação, é
narrativa.

> 2026-08-11: a exigência de estar na `main` entrou no quarto parágrafo do item
> 1 de uma resposta com três itens, tabela e bloco de código. Ele repetiu a
> mesma frase no turno seguinte — o pedido tinha sido atendido, a entrega não.

**`Q` reescrita inteira significa mesma FORMA, não só mesmo conteúdo.**
Comprimir em uma linha por pergunta, citando só título e recomendada, muda o
peso visual mesmo preservando o texto — e ele deixa de ler. A rodada mantém o
formato cheio (um bloco por pergunta, a recomendada embaixo) da primeira vez
até ser respondida, e nunca é depositada depois de um bloco longo de
evidência: a rodada vem antes do relatório, ou o relatório é anexo curto.

> 2026-08-23: a mesma rodada de 5 perguntas saiu em formato cheio uma vez e
> comprimida em uma linha cada na segunda. Só a comprimida ele acusou de não
> lida, o que separa posição de densidade.

**Mesma forma inclui a identidade: a ordem das `Q` e a letra de cada opção.**
Ele responde "1 a" pela posição que viu, e reordenar por prioridade ou trocar a
letra entre rodadas faz a resposta dele cair em outra opção. Opção nova entra no
fim, com letra nova. Recomendada que muda se diz por extenso ("a recomendada
agora é D, porque…"), sem reordenar nada.

**Quando ele diz "resolvo depois", isso é resposta, não silêncio.** A `Q` adiada sai da rodada e vira
pendência datada, e só volta quando ele perguntar ou quando o gancho dele
chegar. A regra de repetir vale para a `Q` que ele não tocou. Repetir a que ele
adiou é ignorar a resposta dele.

> 2026-11 e 2026-12: letras de opção trocadas entre a primeira rodada e a
> reescrita, `Q` reordenadas por prioridade, e uma pendência que ele tinha
> adiado voltando como `Q` nos turnos seguintes (observações
> letra-de-opcao-mudou-entre-rodadas, perguntas-reordenadas-por-prioridade,
> repeti-pergunta-ja-respondida-e-fato-medido-como-decisao).

**Concordância com direção não é ordem de executar.** "Acho que podemos X",
"seria bom", "melhor fazer Y" são preferência. E enquanto restar `Q` aberta na
mesma mensagem, nenhum agente que edita é despachado até ele responder à `Q`.

> 2026-08-24: ele respondeu uma pergunta aberta e, na mesma mensagem,
> acrescentou requisito que reabria uma decisão do design. A resposta
> reconheceu a dúvida por escrito e ainda assim despachou um agente que editou
> e commitou 9 fontes no mesmo turno.

**O formato do CLAUDE.md (o do projeto ou o do usuário) vence o desta regra e o da 16; o conteúdo
não cede.** Um CLAUDE.md que pedia resposta de no máximo 10 linhas no celular
venceu na prática a numeração e a rodada de `Q`, sem que o plugin dissesse
isso. Por isso a precedência mora no núcleo, que é o que chega à sessão. O que
cede é a forma: numeração, tamanho e o rótulo `Q`. Continua valendo responder
todo pedido e subir cada decisão com a recomendada (#793, item 2, decidido em
2026-12-18).
