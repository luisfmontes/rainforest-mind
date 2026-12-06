# ICM (RinDig/icm-architect, RinDig/Interpretable-Context-Methodology) e o canal de Jake Van Clief

Avaliado em 2026-12-06, a pedido do Luís, que trouxe os dois repos e o canal no YouTube com
foco na **estrutura de pastas**. Os dois repos foram lidos em clone raso, e os scripts
rodaram em fixture:

- `icm-architect`: `8bc2f56`, push de 2026-10-24, MIT, 13 commits, 1 contribuidor.
- `Interpretable-Context-Methodology`: `02ba5d8`, push de 2026-10-06, MIT, 21 commits.

O paper (arXiv 2603.16021) **não foi lido**. O que está aqui vem do código, dos
templates e das transcrições.

## A ideia

Em vez de construir vários agentes em código (um planejador, um escritor, um revisor), o
ICM aponta **um** modelo com um harness comum (ler, escrever, buscar) para uma árvore de
pastas. Nas palavras dele, os agentes de framework são *"system prompts trapped inside
code"* (vídeo `dZ8P7zevuGw`, [0:17]). A árvore faz o papel do orquestrador:

- a numeração das pastas dá a ordem;
- a hierarquia define o recorte de contexto;
- os arquivos markdown guardam o estado.

Quem abre a pasta vê em que ponto o trabalho está, porque o estado é só o que existe no
disco.

As camadas vêm de `_core/CONVENTIONS.md:7-35` do repo ICM e de
`references/core.md` do architect:

| Camada | Arquivo | Pergunta | Tamanho declarado |
|---|---|---|---|
| L0 | `AGENTS.md` (antes `CLAUDE.md`) | onde estou? | 300–800 tokens |
| L1 | `CONTEXT.md` da raiz | para onde vou? | 200–500 |
| L2 | `CONTEXT.md` do estágio | o que faço? (o **ponto de controle**) | 200–500 |
| L3 | `references/`, `_shared/` | que regras valem? (**fábrica**, estável) | 500–2k |
| L4 | `output/` | com o que trabalho? (**produto**, muda a cada rodada) | varia |

## Mecanismo — `icm-architect` (a skill)

É uma skill no formato Agent Skills (`SKILL.md` + `references/` + `assets/templates/` +
`scripts/`).

O repo ICM era um monorepo de exemplos. O architect é a **versão destilada dele em
método**, e saiu do Claude-only para qualquer agente: o PR #15, `any-harness`, troca
`CLAUDE.md` por `AGENTS.md` e deixa no `CLAUDE.md` só o ponteiro de uma linha,
`@AGENTS.md`.

1. **Dez invariantes** (`SKILL.md`). Cada um vem com a origem declarada (Unix, Parnas,
   Kernighan/Pike, Horvitz/Shneiderman). Os que pesam:
   - *contract* por pasta: `## Inputs` com caminho exato, separando working de reference;
     `## Process`; `## Outputs`; `## Check`;
   - *toda etapa termina numa checagem*: quem checa sem ser pessoa grava `check.md`, com a
     primeira linha `pass` ou `fail: <motivo>`, e o fail para a corrida;
   - *carregue só o que a etapa precisa*, abaixo de ~8.000 tokens;
   - *status mora no disco*;
   - *instancie copiando um template*.

   Invariante quebrado de propósito se justifica no `CONTEXT.md` mais próximo.
2. **Três primitivas**: *sequence* (pastas numeradas), *shelf* (pasta de arquivos com o
   mesmo formato) e *catalog* (arquivo pequeno que só aponta para baixo).

   As **cinco formas** são receitas sobre as três (`references/forms.md`): Pipeline,
   Record library, Knowledge bundle, Context map e System map.
3. **Dois modos**:
   - **Build**: extrai a estrutura do jeito como a pessoa descreve o trabalho: as pausas
     dela viram fronteiras de estágio (`SKILL.md`, *"Their pauses become stage boundaries"*).
   - **Restructure**: inventário sem mexer em nada, depois classificação de cada arquivo
     em catalog/contract/factory/product/dead. Em seguida vem **"ache o que aponta para
     cada arquivo antes de propor mudança"**, inclusive consumidor **de fora** da árvore:
     config, tarefa agendada, outro repo. Esses, só o dono sabe. Depois, proposta com
     mapa de migração aprovada e copia, confere paridade por hash e só então remove.

     O passo 6 traz um cuidado que vale ouro no Windows: renomear para `CONTEXT.md`
     **sobrescreve em silêncio** um `context.md` existente, e nenhum inventário mostra a
     colisão.
4. **Walk test**: um agente frio, sem memória, tem que responder "onde estou e para onde
   vou" com o arquivo de entrada e no máximo mais duas leituras. Tem que dizer o status
   só pelo que está no disco, e nenhum arquivo de roteamento pode carregar conteúdo.
5. **System map** (`references/system-map.md`) é a forma para "mapeie este repo":
   - cartões de **substantivos** (`objects/`) e de **verbos** (`processes/`), mais um
     índice de impacto `effects/CONTEXT.md` ("vai mudar X, abra estes cartões");
   - cada cartão classifica o que descreve em três universos: `live` (vale), `leftover`
     (ainda existe, não é o caminho principal) e `ghost` (nomeado mas não ligado: stub,
     tipo morto, doc de função que não existe);
   - a seção **"If you change this: Hits / Does not hit"**, só de primeira ordem. O "Does
     not hit" nomeia o próximo substantivo óbvio que é o **errado**;
   - `status: verified` só com data, commit e citação.

   A falha que eles nomeiam: *"An `effects/` index that only walks outward. What points
   INTO the tree from outside is invisible from inside it."*
6. **Knowledge bundle from sources** (`references/bundle-from-sources.md`) é a forma para
   transcrição, entrevista e pesquisa que vão virar palestra, roteiro ou doc:
   - `sources/raw/` fica **verbatim e nunca editado**;
   - cada `concepts/` traz uma ideia, com "In their words" citado como
     `"linha literal" (chave posição)` e um "Where it stops" com os limites e ressalvas do
     próprio falante;
   - `claims/` guarda fato externo, conferido **antes** do plano;
   - `plans/` guarda a rota de um artefato pelos conceitos, com uma lista Open dividida
     entre o que só o falante supre e o que só o autor decide;
   - pessoas por papel, nunca por nome;
   - `_meta/keep-out.txt` lista as frases que não podem sair de `raw/`.
7. **Scripts** (Python, só stdlib):
   - `links.py`: todo link relativo e todo caminho de Inputs resolve, e o input
     *reference* tem que existir;
   - `index.py`: gera o `_index.md` do frontmatter, que nunca se edita à mão;
   - `quotes.py`: cada citação existe palavra por palavra na fonte, perto do carimbo;
   - `viz.py`: grafo em HTML.

## Mecanismo — repo ICM (o monorepo de exemplos)

Ele tem quatro workspaces (`course-deck-production`, `script-to-animation`,
`voice-driven-animation`, `workspace-builder`) e `_core/CONVENTIONS.md` com **15
padrões**. Os que o architect não repete com o mesmo peso:

- **Padrão 3, referência de mão única.** Se A aponta B, B não aponta A, para o grafo não
  crescer N².
- **Padrão 4, roteamento por seção.** O Inputs diz *qual seção* do arquivo carregar, não
  só o arquivo: `voice-rules.md | "Hard Constraints" through "What the Voice Is NOT"`.
- **Padrão 14, docs em vez de outputs.** O agente **não** lê saída anterior para aprender
  padrão: *"Early outputs are the worst outputs. If future agents learn from them,
  quality never improves."*
- **Padrões 11 e 12.** Checkpoint é tabela `Após o passo | O agente apresenta | O humano
  decide`; auditoria é tabela `Checagem | Condição de passe`, rodada antes de gravar em
  `output/`.
- **Padrão 8, questionário de setup.** É plano e respondido de uma vez, configura só a
  fábrica, nunca a rodada, e o que se deriva não se pergunta.
- **Tetos.** `CONTEXT.md` abaixo de 80 linhas e referência abaixo de 200.

O `workspace-builder` é um workspace cuja saída é um workspace. O estágio
`05-validation` traz 13 checagens, todas **em prosa para o modelo executar**:
cross-reference, DAG sem ciclo, cobertura de placeholder, cadeia de handoff, pureza do
`CONTEXT.md`, contagem de linhas. O architect transformou parte disso em script
(`links.py`).

## Medido aqui (rodado, não lido)

1. **O `links.py` do architect é cego ao formato canônico do repo-irmão.** O
   `CONVENTIONS.md` (Padrão 1) manda Inputs em **tabela**. O `links.py` só olha **item de
   lista** sob `## Inputs` (`re.match(r"\s*[-*]\s", line)`).

   A mutação: troquei dois inputs de tabela do `stages/02-script/CONTEXT.md` do
   `voice-driven-animation` por caminhos inexistentes. Saiu `32 files, 12 links and inputs
   checked, 0 broken`, **exit 0**. O mesmo caminho quebrado escrito como item de lista deu
   `1 broken`, **exit 1**. É deriva de formato entre os dois repos, não defeito do script
   no próprio template, que usa lista.
2. **O `quotes.py` funciona em inglês e falha calado em português.** Em fixture com fonte
   de carimbo `[m:ss]`, quatro casos se comportaram como o docstring promete, com exit 1:
   - citação real passa;
   - citação inventada sai `not found near that position`;
   - corte que derruba `never` sai `a cut drops a negation`;
   - nome da `keep-out.txt` fora de `raw/` sai `contains a phrase`.

   Em português, duas falhas:
   - **corte que tira o "não"** (`"o cliente ... vai aprovar o orçamento"` contra `o
     cliente não vai aprovar o orçamento`) **passa com exit 0**, porque a lista de
     negação é só em inglês;
   - **citação sem acento** (`nao`, `orcamento`) **reprova**, porque o `norm()` troca todo
     caractere fora de `[a-z0-9]` por espaço e `não` vira `n o`.

   Isso inverte o sentido de uma fala e passa verde.
3. **A régua de ~8.000 tokens por etapa é promessa do autor, e o próprio exemplo dele a
   estoura.** No `voice-driven-animation/02-script`, a soma de L0 + L1 + L2 + os inputs
   de referência dá **21,5 KB** (cerca de 5k tokens): cabe.

   No `course-deck-production/04-generation`, só os arquivos marcados "Full file" mais
   L0–L2 já somam **36,7 KB** (cerca de 9k tokens): `html2pptx.md` 20.483 B,
   `frontend-design/SKILL.md` 4.482, `build-conventions.md` 2.477, `CLAUDE.md` 4.558. Isso
   antes do outline do estágio anterior e da seção do `pptx/SKILL.md`, que tem 26 KB.
   O cálculo usa 4 caracteres por token, estimativa e não contagem de tokenizer.
4. **O `links.py` sai com exit 1 no próprio `icm-architect`** (`assets/templates/entry.md:
   setup/questionnaire.md`). É falso positivo de template, não defeito: o link é relativo
   ao destino da cópia, e `assets/templates` não está no `SKIP`.

## Onde encaixa no rainforest

O ICM e o rainforest chegaram, por caminhos diferentes, a quase o mesmo desenho. O ICM é
o método para **workspace de produção de conteúdo**; o rainforest é o mesmo princípio
aplicado ao **fluxo de desenvolvimento**.

| ICM | No rainforest | Situação |
|---|---|---|
| catálogo pequeno + prateleira lida sob demanda (L0–L3) | núcleo das regras injetado + `references/regra-<n>.md`; `divulgacao-progressiva-no-skill-md` (colhida) | já existe |
| contrato de estágio com Inputs/Process/Outputs/Check | as sete skills do fluxo + `estado.cjs marcar`; `verificar` roda o critério do plano | já existe; o estado é JSON, não "o que existe no disco" |
| `check.md` com `pass`/`fail` na primeira linha | `VEREDITO:` na última linha do revisor (`veredito-em-negrito-vira-invalido`) | já existe |
| walk test com agente frio | leitor cego do plano (`skills/plano/references/leitor-cego.md`) | já existe, só no plano |
| System map: `live`/`leftover`/`ghost`, citação com data e commit | `arqueologia`: `CONFIRMADO`/`INFERIDO`/`LACUNA`, `Verificada em: <sha>`, `conferir-ancoras.cjs`, `co-mudanca.cjs` | **parcial**: faltam "Atinge / Não atinge", o universo fantasma e a pergunta pelo consumidor de fora |
| `quotes.py` | regra 12, parágrafo "grep de cada uma contra a fonte", **feito à mão**; `conferir-ancoras.cjs:26` exclui horário de propósito | **falta**; candidato a enxerto |
| `keep-out.txt` | `scripts/conferir-publicacao.cjs:544-551` lê `~/.rainforest/termos-proibidos.txt`, fora da árvore, e recusa a publicação | já existe, e melhor: a lista não fica versionada |
| docs em vez de outputs, referência de mão única | — | não há equivalente explícito |

**Onde o rainforest diverge de propósito.** O ICM elimina o multiagente: um modelo só
atravessa todos os estágios, e a checagem pode ser "um modelo pequeno", sem exigência de
contexto zerado. O rainforest usa agente separado justamente para ter independência
(revisor, leitor cego, diagnóstico cego): quem escreveu é o pior juiz.

O próprio README do ICM põe fora do escopo a ramificação automática no meio do pipeline e
a concorrência. É o mesmo limite que o rainforest cruza com o `estado.cjs` e os
worktrees. Não há conflito, são classes de problema diferentes. Mas "use pastas em vez de
agentes" não se aplica às etapas de revisão daqui.

## Vídeos do canal

Vi **9** dos cerca de 50 vídeos longos do canal, sempre pela transcrição (legenda automática). Citação literal só
aparece entre aspas em inglês, com carimbo; o resto, inclusive o que está entre aspas em português, é
paráfrase:

- os três que ele indicou: `m7en7ugujlI`, `dZ8P7zevuGw` e `MkN-ss2Nl10`;
- seis escolhidos pelo título: `n1qE6NU7K_4`, `FYLbILHbJgI`, `qzVXfVvXbXU`, `956DPSPX4wg`,
  `KFmnlS9Y3qo` e `hbIReftG6Js`.

As 18 citações destes seis foram conferidas com `grep -F` contra a transcrição gravada, e cada uma
aparece uma vez. O vídeo `n1qE6NU7K_4` foi puxado de novo direto da ferramenta, e os mecanismos citados dele abaixo
foram conferidos nessa segunda cópia. Ficaram **sem ver** estes vídeos do mesmo tema (a segunda leva, mais abaixo, cobriu outros quatro):

- `0fCQ-4J_jzk`, "Why I Stopped Building AI Agents and Started Using Claude Cowork";
- `-CUsfao6m7E`, "Your Second Brain Is Not a Notes App";
- `oBgIrK3uOgs`, "The only MCP you will ever need".

Os demais tratam de história da computação, consultoria, voz e aulas ao vivo.

- **`MkN-ss2Nl10`, "Stop Building AI Agents. Use This Folder System Instead."** (o mais visto,
  168 mil): a versão para leigos. Tem três camadas:
  - um `CLAUDE.md` que funciona como planta baixa;
  - um `CONTEXT.md` por "sala" (writing room, production, community);
  - os arquivos de trabalho.

  O padrão que ele chama de mais importante é a tabela "para esta tarefa, leia estes, pule
  aqueles, use estas skills" (perto de [12:45]). A convenção de nome entra no lugar de banco de
  dados (`2026-03-launch-week.md`). O template mostrado é pago ([22:44]), e **não foi conferido em
  código**.
- **`dZ8P7zevuGw`, "ICM Explained in Five Minutes"**: o resumo. Agentes de framework são *"system
  prompts trapped inside code"* ([0:17]); um modelo, um harness e uma pasta.
- **`m7en7ugujlI`, "Do You Actually Need AI Agents?"**: 42 minutos. Os 10 primeiros armam a tese
  ("pasta de instruções no lugar de conector + agente por tarefa"); o resto é história (Jacquard,
  Lovelace, Turing, Hopper) para dizer que a linguagem natural é a próxima camada de compilador.
  Não traz mecanismo além dos outros.
- **`n1qE6NU7K_4`, "Isn't an AI Workspace Just a Folder Structure?"**: **o mais útil**, porque
  mostra a pasta real de produção dele.
  - O mapa roteia por **evento**, não por tarefa: *"Route by what just happened."* ([1:19]).
  - O contrato tem quatro títulos: input, do, output e **human check** ([2:10]).
  - O `transcribe.sh` **termina imprimindo a próxima ação humana**: "Now clean raw.txt into
    cleaned.md. Human pass." ([2:59]–[3:15]). A parada fica ali porque é na transcrição que nome sai
    errado e aparece o que não pode ir a público.
  - Um `audit.sh` de ~20 linhas procura travessão. As frases de contraste viram só aviso, com
    orçamento no `voice.md`.
  - Os subagentes recebem uma pasta de saída exclusiva cada.
  - Ele mesmo achou deriva entre o mapa (HTML) e um template velho (PowerPoint), e a lição que
    tira é *"So, keep each fact in one file."* ([8:20]).
- **`956DPSPX4wg`, "You're Automating The Wrong Layer"**: *"intent is carried in the
  conversation."* ([8:03]). Um cofundador fez uma ferramenta que tira de um chat as decisões
  (metas, restrições, suposições) separando o que o usuário decidiu do que o modelo decidiu, e
  isso vira markdown de método. É o mesmo movimento da regra 13 e do `ideias.jsonl` daqui; o
  mecanismo da ferramenta **não foi visto**.
- **`hbIReftG6Js`, "Your Opinion Is the Next Programming Language"**: o filtro "tem resposta certa
  vira script; é opinião vira markdown". O resto é opinião.
- **`FYLbILHbJgI` e `qzVXfVvXbXU`**: a plataforma comercial dele. Ele sobe o zip da pasta, e cada
  uso roda numa cópia isolada em container Docker
  ([4:49], *"copies of that workflow, of that ICM template"*). Os segredos ficam fora da pasta
  ([12:54]). Há travas de edição por parte da pasta e um ICM que audita o ICM do usuário. É
  produto, não convenção.
- **`KFmnlS9Y3qo`**: perguntas e respostas sobre subagentes. A única ideia é que a mesma
  estrutura serve para "rode tudo" ou "só o estágio 1", porque a pasta decide *"where and when do
  you want the gates to be"* ([9:14]).

### Segunda leva (4 vídeos curtos, vistos a pedido do Luís em 2026-12-06)

- **`YETgVWRHilw`, "The Future of Programming Is Programming Opinions"**: **é o que mais conversa com
  o rainforest**, porque aplica o ICM a uma **base de código**.
  - Uma chamada de arquitetura vira transcrição, e dela se extraem as decisões: *"pull out the
    architectural design choices and feature choices we made from this transcript"* ([0:46]).
  - As decisões vão para um `vision.md` que referencia docs de feature e de estratégia.
  - Ele tem um ICM de `developer-docs` para fazer o onboarding de dev novo:
    *"because the codebase has the vision as the ICM's built into it"* ([13:48]).
  - Tem também um **teste por defeito plantado no markdown**: *"sometimes I'll add bugs in not just
    into my code, but into the markdown files"* ([14:05]). Ele planta uma regra contraditória e vê
    se a IA (ou um script) pega. É a mutação da regra 12 aplicada ao contexto, não ao código.
- **`hALln9wrrQo`, "How I Run Creative, Software, and Business Work as One System"**: três apostas
  de memória, *"OpenBrain is content addressed. Karpathy's wiki is link addressed. The folder system
  is position addressed."* ([4:51]). O caminho do arquivo já carrega cliente, projeto e convenção,
  e o `CLAUDE.md` da raiz desce em cascata.
- **`XIk-Ru85xmA`, "Your Start Up is going to be Replaced by a Folder"**: *"You need the
  organization of the library and one good librarian"* ([0:48]). O resto é a plataforma dele: o
  template enviado é imutável, *"That initial upload is version one."* ([5:27]), e cada uso é uma
  cópia.
- **`JPJ0gbCUSQk`, "Why Building AI Agents Is (Mostly) a Waste of Time"**: a tese em 4 minutos,
  *"As the AI travels through your folder, it becomes the agent you need"* ([3:12]–[3:28]).
  Não traz mecanismo novo.

As quatro transcrições foram puxadas direto da ferramenta nesta janela, e as citações foram
copiadas delas.

**O que os vídeos acrescentam aos repos.** Três coisas:

- roteamento por **evento** ("o que acabou de acontecer") em vez de por tarefa;
- script que **termina dizendo a próxima ação humana** em vez de só sair 0;
- **template imutável, cópia de trabalho isolada** por uso.

As três já têm parente aqui:

- o `estado.cjs exigir` recusa o estágio cujo anterior não fechou e diz qual falta;
- os gates já imprimem o comando de saída (visto nesta sessão no `gate-mensagem-commit`);
- o worktree é a cópia isolada.

Por isso não foi plantada ideia nova vinda dos vídeos.

## Peças plantadas

- `conferir-citacoes-de-fita-por-script`: o `quotes.py` reimplementado em node, com as
  duas correções para português medidas acima (negação PT e normalização que tira acento dos
  dois lados). Gancho: próxima ata ou entrega de agente com citação de fita.
- `arqueologia-atinge-nao-atinge-e-consumidor-de-fora`: a seção de impacto de primeira
  ordem, o universo fantasma e a pergunta ao dono por quem aponta para dentro da fatia.
  Gancho: próxima arqueologia em repo de cliente.

Ainda **não plantadas**, esperando decisão do Luís (são inventário, não descarte):

- docs em vez de outputs;
- referência de mão única;
- roteamento por seção;
- a colisão de maiúsculas no Windows ao renomear (`context.md` → `CONTEXT.md`).
