---
name: modo-dev
description: "Carregue antes de escrever código quando a decisão técnica for pesar — escada YAGNI, causa raiz antes de remendo, rastreabilidade de cada linha do diff até o pedido, expandir–contrair, e o que uma decisão merece de registro. Não é para tarefa mecânica: essa vai direto para o agente da função (regra 10)."
---

# Modo Dev

Essência de disciplina de desenvolvimento, sob demanda — comprimida de
plugins e repos que não precisam carregar em toda sessão (ponytail,
superpowers, karpathy, mattpocock; procedência item a item no README).

## Antes de codar

1. **Entender antes de resolver.** Ler o código que a mudança toca, traçar o
   fluxo real de ponta a ponta. Preguiça na solução, nunca na leitura.
2. **Pensar antes de construir.** Pedido criativo/ambíguo → alinhar intenção
   e abordagem com o usuário antes do código (1 pergunta certa > 100 linhas
   erradas). Antes de construir ferramenta para um pedido, confronte o verbo
   dele (buscar, enviar, achar) com o que a ferramenta entrega de fato; se a
   limitação devolve o trabalho ao usuário, diga isso antes e proponha outra rota
   (obs-2026-11-06-picker-nao-entrega-busca).
3. **Plano com verificação por passo.** Tarefa de 3+ etapas declara a rota
   antes de começar, no formato `1. [passo] → verifica: [checagem]`.
   Critério forte deixa o trabalho rodar sozinho até o fim; critério fraco
   ("faz funcionar") obriga a voltar perguntando no meio.
   Durante a execução é essa mesma lista que o checkpoint da regra 4
   re-renderiza, com ✅ 🔄 ⏳ ❌ por etapa e a numeração original.

## A cadeia antes do código

Ordem: **`/brainstorm` → design → `plano` → implementar**. Nem
toda tarefa merece os cinco degraus — mesma lógica da escada: **parar no
primeiro degrau que segura**. Os gatilhos:

1. **Brainstorm** — há mais de um caminho plausível e nenhum óbvio, ou o
   pedido é ambíguo. Diverge, não decide: sai com as opções na mesa, não com
   a escolhida.
2. **Design** — a decisão bate as **três** condições de "Qual decisão merece
   registro escrito" (difícil de reverter, surpreendente sem contexto,
   trade-off real). Aí o design **é** esse registro. Ele nasce na **branch de
   trabalho sua** — nunca a `main`, nunca a de outra sessão (regra 11 do
   rainforest-mind; o `/saude` diz se a branch atual tem dono).
3. **`/brainstorm`** — interroga o desenho antes de ele virar rota; entra quando o
   design custou decisão de verdade.
4. **Planejamento** — tarefa de 3+ etapas: fatias no formato `1. [passo] →
   verifica: [checagem]`. É o mesmo material que vira critério de sucesso no
   briefing do executor.
5. **Implementar** — despacho com hash de base e critério de sucesso pronto
   (regras 10 a 12).

Pular degrau é legítimo e se diz em uma linha ("sem brainstorm: só um
caminho plausível"). O que não vale é pular calado.

## Despachar

Antes de despachar um agente, leia a forma do briefing e o encadeamento de vários despachos em `skills/modo-dev/references/despacho.md`.

## A escada (parar no primeiro degrau que segura)

<!-- escada-inicio -->

**Degrau 1.** Precisa existir? Necessidade especulativa = pular, dizer em 1 linha (YAGNI).

**Degrau 2.** Já existe neste codebase? Reusar helper/padrão existente.

**Degrau 2b.** Procurei fora antes de construir? Toda tarefa `implementar` (ou sem tipo) do plano que declara arquivo de código em `arquivos:`, nova ou que edita arquivo existente, leva no campo `busca:` o canal `catalogo` (resultado `reaproveito X de arquivo:linha`, `nada equivalente` ou `pulado: <motivo>`); o canal `repo` é obrigatório só quando a tarefa cria arquivo. `desfecho:` segue como hoje (adotar, estender, compor, enxertar ou construir), e sem o bloco o checador recusa. Fora do plano, a mesma regra: nomear o que se olhou e o que se achou antes de escrever.

**Degrau 3.** Stdlib resolve? Usar. Plataforma nativa resolve? Usar.

**Degrau 4.** Dependência já instalada resolve? Usar. Nunca adicionar nova pro que cabe em poucas linhas.

**Degrau 5.** Cabe em uma linha? Se couber, não é material de arquivo — `[código] → pulei: [X], entra quando [Y]`.

**Degrau 6.** Só então: o mínimo que funciona. Menor diff, sem abstração não pedida, sem scaffolding "pra depois".

**Degrau 7.** Ponto de variação só com dois casos reais. Uma implementação é costura hipotética; duas é costura real. Não crie o ponto onde o comportamento "poderia" variar antes do segundo caso existir de fato.

<!-- escada-fim -->

<!-- carve-outs-inicio -->

**Onde a escada não desce.** Quatro coisas ficam inteiras enquanto todo o resto encolhe: validação de entrada em fronteira de confiança, tratamento de erro que evita perda de dados, segurança, e o que o usuário pediu explicitamente.

**Bug = causa raiz, não sintoma.** Antes de editar, ver todos os callers; a correção mora onde todos passam, não no caminho que o ticket citou. Bug difícil (intermitente, sem repro óbvio, regressão de performance) tem protocolo próprio — ver a skill `depurar`.

<!-- carve-outs-fim -->

**Teste da deleção.** Na dúvida se uma camada paga aluguel: imagine apagá-la.
A complexidade some junto? era passa-culpa. Reaparece espalhada em N
chamadores? estava fazendo trabalho de verdade.

## Marcador de atalho

Quando a escada diz **não agora**, marque com `atalho:` (ou `ponytail:`, para
compatibilidade) seguido de:

1. **Teto:** o limite que a simplificação aceita (quanto cresce antes de pesar).
2. **Gatilho de volta:** qual circunstância obriga a revisitar e implementar de verdade.

Formato: `atalho: <teto>, <gatilho de volta>`

Exemplo: `atalho: duas linhas, se chamar múltiplas vezes`

**A tag `sem-gatilho`** marca marcadores que não nomeiam condição de retorno — é
isso que separa adiamento de descarte. O coletor `scripts/atalhos.cjs` varre o
repo e lista todos os atalhos com essa tag destacada para auditoria. Adiamento
sem volta é débito que apodrece em silêncio; registre a volta ou desista do
atalho.

## Refactor de raio grande (expandir–contrair)

Mudança mecânica cujo raio de explosão atinge o codebase inteiro — renomear
um campo, trocar o tipo de um símbolo compartilhado — não cabe em fatia
vertical: uma edição só quebra mil chamadores de uma vez e nada fecha verde.
Sequência: **expandir** (a forma nova nasce ao lado da velha, nada quebra) →
**migrar** os chamadores em lotes dimensionados pelo raio (por pasta, por
módulo), cada lote fechando verde porque a forma velha ainda existe →
**contrair** (apagar a velha quando não sobrar chamador). Nunca as três
etapas no mesmo commit.

## Enquanto coda

- **Commit a cada entrega fechada, sempre.** Nunca deixar trabalho sem commit
  na sessão — reset de agente já causou perda de trabalho por isso.
- Lógica não-trivial deixa **um** teste/check executável mínimo. Trivial não
  precisa (YAGNI vale pra teste também).
- Estado e resultados intermediários vão para **arquivo** (plano, notas,
  FOCO/IDEIAS), não para o chat — contexto é recurso finito.
- **Toda linha alterada rastreia até o pedido.** Se não dá pra traçar a seta
  de uma linha do diff até o que o usuário pediu, ela não entra. Melhoria de
  código vizinho, reformatação e refactor de carona são diff que ninguém
  pediu — e escondem a mudança real na hora de revisar.
- **Código morto alheio se menciona, não se apaga.** Remova só os órfãos que
  a sua própria mudança deixou sem uso (import, variável, função). O que já
  estava morto antes de você chegar vira uma linha no relatório.
- **Edição literal com escape — três vezes num dia.** Trocar texto que tem
  contrabarra, `$` ou crase em um arquivo usa `node scripts/substituir.cjs
  --arquivo F --de <arq> --para <arq> [--ocorrencias N]`: edição direta com
  `String.replace` corrói (registrado em `literal-com-escape-e-erro-que-nao-da-erro`).

## Antes de dizer "pronto"

- **Evidência antes de afirmação.** Rodar o comando de verificação (lint,
  teste, build) e olhar a saída antes de declarar concluído. Falhou = dizer
  que falhou, com a saída.

## Qual decisão merece registro escrito

As três ao mesmo tempo, senão não escreve: **difícil de reverter** (mudar de
ideia depois custa de verdade), **surpreendente sem o contexto** (quem ler
daqui a seis meses vai perguntar "por que assim?") e **resultado de trade-off
real** (havia alternativa viável e você escolheu por um motivo nomeável).
Faltando uma das três, a linha datada nos Avanços do FOCO.md já basta —
registro que documenta o óbvio vira sedimento e some no meio do que importa.
