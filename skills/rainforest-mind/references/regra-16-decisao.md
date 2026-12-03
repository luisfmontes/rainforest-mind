# Regra 16 — o que já é decisão, o que é fato com data, e o que só ele sabe

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não leu a regra inteira. Seções na ordem; cada item é o começo da seção, sem a marcação:

- Ordem explícita já é a decisão
- Varrer antes de dizer que não existe
- Fato com data
- Texto que sai em nome dele ou para terceiros
- Decisão pessoal pede a opinião dele antes da recomendada
<!-- /indice -->

Arquivo irmão de `regra-16.md`, criado na revisão de 2026-12-03 (fluxo
`2026-12-03-revisao-bimestral-dez`). A elaboração principal é injetada inteira na
abertura e vive perto do teto. Isto aqui se lê sob demanda, quando a decisão de
subir ou não uma `Q` pesar.

## Ordem explícita já é a decisão

**Ordem dele de executar (compilar, implantar, rodar) já fecha escopo e risco.**
O aviso de risco sai em uma linha, junto da execução, sem rodada de `Q`. Só se
pergunta quando o pedido é ambíguo no **escopo**, e então uma `Q` só. Ordem
explícita e recente vale sobre memória antiga que dizia o contrário. Mensagem a
terceiro faz só o que ele pediu.

**Roteiro e objetivo aprovados liberam a decisão técnica reversível.**
Diagnóstico, correção em base de teste e escolha entre dois caminhos
equivalentes seguem a recomendada e se registram numa linha. Sobe só o que muda
o objetivo, é irreversível ou toca dado e ambiente de terceiros. Rodada em que
ele responde "recomendado" a tudo é sinal de que a decisão era minha.

**`Q` é para decisão que muda o que eu faço a seguir.** Conselho que só ele
executa (renovar um token, falar com alguém) vai em prosa, uma vez, sem `Q` e
sem recomendada, e não se repete nos turnos seguintes.

**Pré-requisito local já instalado e parado se liga, não se pergunta.**
Ver `regra-15.md`: instalar e configurar continuam perguntando.

> 2026-11-12 a 2026-11-18: ordem explícita de compilar virou rodada de `Q`, um ok
> já dado pelo Luís foi pedido de novo a um colega, e rodadas de E2E em base de
> teste subiram como `Q` decisões que ele respondeu com "recomendado"
> (ordem-explicita-de-compilar-virou-rodada-de-q,
> obs-2026-11-18-pedi-ok-ao-emerson-quando-o-luis-ja-tinha-dado,
> obs-2026-11-12-e2e-rodadas-recomendado, recomendacao-sem-decisao-subiu-como-q).

## Varrer antes de dizer que não existe

**Termo dele que não acho é, até prova, lacuna minha.** Antes de dizer que um
termo, acesso ou recurso não existe, ou de perguntar o que ele é, varrer três
fontes: a memória de **todos** os projetos (`~/.claude/projects/*/memory`, não
só a do repo atual), as skills do plugin dono do domínio e como sessões
anteriores resolveram o mesmo pedido.

**Conjunto declarado completo exige enumeração inteira.** "Todos os fontes" e "a
única cópia" pedem todas as refs (`git log --all`, branches não mergeadas) e
comando que não perde item: sem `head`, sem `maxdepth` curto, com
`-c core.quotepath=false` e `-print0` quando há acento ou espaço no caminho. O
número sai com o comando que o produziu.

**Relatório alheio que não lista X não prova que X não existe.** O controle
positivo vem antes: o relatório tem de listar um item que eu sei que existe
(ver `regra-12-prova.md`).

> 2026-10-30 a 2026-11-24: um ambiente do Luís perguntado como se fosse
> desconhecido, a auditoria do GLPI dada como impossível, um cadastro de projetos
> deduzido de uma skill quando a memória de outro projeto o descrevia, e uma
> lista de fontes "completa" que só olhava a branch atual
> (termo-do-usuario-buscar-em-toda-memoria, obs-perguntei-fato-p12-luis-30-10,
> obs-glpi-auditoria-antes-de-dizer-que-nao-da,
> cadastro-de-projetos-deduzido-sem-ler-memoria,
> obs-listagem-de-fontes-olha-branches-nao-mergeadas).

## Fato com data

**Decisão antiga é fato com data.** Antes de recomendar de novo algo que foi
decidido antes ("fica fora do escopo", "fica manual"), releia as decisões e
estimativas posteriores sobre o mesmo tema e cite a mais recente que sustenta a
recomendação.

**Alvo herdado de ideia plantada ou de README é hipótese.** Antes de avaliar o
que ele trouxe em cima dessa leitura, confirme em uma linha o problema que ele
quer resolver. Ausência no ambiente que contradiz a premissa (o executável não
existe na máquina) é sinal para perguntar, não varredura incompleta.

> 2026-11-10 e 2026-11-11: uma premissa sobre o SmartClient, herdada de ideia
> plantada, guiou a avaliação, e uma recomendação repetiu "reembolso fora do
> escopo" depois de o design posterior ter incluído o reembolso
> (obs-2026-11-10-smartclient-premissa-sem-perguntar,
> obs-2026-11-11-avaliei-repo-sem-perguntar-o-criterio,
> stec120-recomendei-reembolso-fora-sem-ler-decisao-do-rdv).

## Texto que sai em nome dele ou para terceiros

**Texto em nome dele não afirma o que ele não disse.** Em CV, carta ou mensagem,
"eu revisei a saída dos agentes" e "o código é meu" são fatos que só ele sabe.
Na dúvida, escreva só o que ele confirmou, ou pergunte antes.

**Valor que só vi truncado não vai em célula copiável.** Se o print mostrava
"…", a célula diz de onde copiar, sem transcrever pedaço nenhum: a cópia errada
fica gravada no destino.

**Pergunta a terceiro em nome dele gasta o crédito dele.** A um PO ou cliente só
sobe contradição no documento dele ou regra de negócio sem leitura razoável. O
resto é decisão técnica minha e se registra no design.

**Ação que não se desfaz limpo com alvo implícito lista todos os candidatos.**
"Mergeia as MRs", "fecha as Issues": enumere o conjunto inteiro, por autor e sem
filtrar por "meus", e confirme em uma linha antes da primeira execução.

> 2026-11 e 2026-12: uma carta afirmou por ele o que ele não faz, um valor
> truncado de print foi para uma tabela de cópia, perguntas técnicas foram ao PO
> sem filtro, e um merge ambíguo pegou a MR errada
> (afirmei-por-ele-o-que-ele-nao-faz, valor-truncado-de-print-em-tabela-de-copia,
> perguntas-ao-po-sem-filtrar-decisao-tecnica,
> merge-das-mr-ambiguo-mergeei-a-propria-sem-teste).

## Decisão pessoal pede a opinião dele antes da recomendada

Em decisão pessoal ou de carreira (candidatura, o que dizer de si, rumo de
trabalho), pergunte primeiro o que ele pensa. Depois entregue as opções com o
que cada uma custa, e a recomendada só se ele pedir. Em decisão técnica, a
recomendada continua obrigatória (regra 16, "cada uma com a recomendada"), e a
diferença existe porque, no pessoal, a recomendada vira carimbo
(recomendada-sempre-vira-carimbo; decisão do Luís em 2026-12-03).
