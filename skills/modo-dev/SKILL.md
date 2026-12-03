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

## Despachar: a forma do briefing

O limiar de **quando** despachar é a regra 10 (~3.000 tokens). Aqui está o
**como**. Subagente só enxerga o que o briefing dá; cinco blocos, sempre,
nesta ordem:

1. **Contexto** — o que ele vai mexer e onde mora (caminho, branch, hash de
   base da regra 11). A conferência da base vai escrita como **`cd` no worktree
   e `git rev-parse --show-toplevel` antes do `rev-parse HEAD`**, nunca
   `git -C`: fora de um repositório, o `git -C` sobe para o pai em silêncio e
   devolve o hash de lá: a conferência confirma a base errada. A **primeira
   linha** do briefing pode ser `Runtime: codex` ou `Runtime: claude` (default,
   case-insensitive) para despachar o agente via Codex CLI em vez de Claude —
   quando o usuário disser "faz no codex", "roda no codex" ou equivalente, o
   despacho põe essa linha. Quem a lê é o preâmbulo `<!-- ponte-codex -->` do
   próprio `agents/<nome>.md`, que então faz uma chamada só a
   `scripts/despachar-codex.cjs`, commita o que o Codex deixou (o sandbox
   dele não grava em `.git`) e devolve a saída literal; a portaria só
   registra o valor no log. **O preâmbulo sozinho não segura um haiku**: com
   `Runtime: codex`, o briefing leva também o bloco de ponte de
   `references/regra-10-runtime.md`, logo abaixo da linha. Uma linha opcional `Despacho: <caminho>` no
   mesmo bloco aponta o script quando ele não está nem em
   `$CLAUDE_PLUGIN_ROOT` nem na raiz do worktree (branch ainda não
   integrada). Agente **nativo do harness** (`general-purpose`, `Explore`) não
   tem `disallowedTools: Agent` — os 9 agentes do plugin têm, no próprio
   frontmatter; o nativo não. O briefing para ele leva a linha: "Não despache
   agente: você é folha; se não couber, devolva parcial com a lista do que
   não conferiu." (regra 10, agente despachado é folha).
2. **Objetivos** — numerados e concretos, um por linha.
3. **Restrições** — o que olhar e, explicitamente, o que ignorar. E uma pergunta
   **obrigatória**, respondida antes de despachar: *este trabalho precisa tocar
   algo fora do worktree para se validar de ponta a ponta* — diretório de estado
   do usuário, config global, serviço, banco? Se sim, **nomeie o caminho exato e
   proíba**, e prescreva a alternativa isolada (stub, fixture em pasta temporária,
   variável de ambiente de override). Se a ferramenta sob teste não tiver como
   apontar para outro lugar, a resposta é **dispensar o teste de ponta a ponta**
   nessa fatia e dizer isso no briefing — nunca backup-e-restaura em cima do dado
   real. Regra geral em prosa não basta: o caminho tem que estar escrito.
   **Arquivo temporário nunca tem nome genérico** (`$TEMP/msg.txt`): dois agentes
   gravaram a mensagem de commit no mesmo caminho e um commitou a do outro. O
   briefing já escreve o caminho com sufixo único, **literal** (o gate de worktree
   barra redirecionamento cujo destino começa com variável, como `> "$(mktemp)"`
   ou `> "$S/x"`); nome que só se sabe na hora vai pela ferramenta Write. A
   mensagem de commit e o corpo de PR vão no scratchpad da sessão. E **lista de
   detecção de um checker nunca vira lista de prescrição**: o que ele sabe
   reconhecer não é o que o agente deve escrever (uma lista colada assim gravou
   palavra acentuada em atas); o briefing prescreve a forma desejada por conta
   própria.

4. **Formato de saída** — a forma exata que a janela principal quer de volta,
   **e como devolvê-la**. As duas coisas: subagente **anônimo** devolve
   sozinho (o texto final dele é o valor de retorno), mas subagente
   **nomeado** é teammate persistente e só entrega chamando `SendMessage` —
   terminar o trabalho não entrega nada. Nomeou, o briefing manda devolver,
   e diz também que **reportar bloqueio é entrega válida** (ferramenta sem
   credencial, repo que sumiu, rede fechada), com o comando e a saída de
   erro colados. Silêncio não é. **O relatório é curto e tem teto declarado**
   (por exemplo, veredito por critério, comando, saída colada e nada além): a
   janela principal lê o veredito e confere o artefato, não o corpo — relatórios
   inteiros de 20 agentes levaram a janela a 96% de contexto.
5. **Critério de sucesso** — qual comando rodar, qual saída conta como pronto,
   e qual mutação (revertendo o comportamento real) tem que quebrar qual teste.
   O critério nomeia a **entrada real do sistema** e o efeito observável, nunca
   "a bateria sai 0" — essa forma mede o instrumento, e o instrumento é escrito
   por quem precisa dele verde (skill `plano`, seção do `pronto quando:`). E
   "prova por mutação" tem procedimento fechado: editar o **código de
   produção**, rodar a bateria, obter **exit 1**, colar a saída, reverter. Caso
   de teste que aplica a mutação numa cópia e marca `ok` não conta. **O bloco
   manda INVOCAR `node scripts/conferir-mutacao.cjs`** com os campos do bloco
   `mutacao:` do plano (`--arquivo`, `--de`, `--para`, `--bateria`) e colar a
   saída — nunca descrever o procedimento em prosa: prosa produz relato (2 de 3
   executores relataram errado), o script produz exit code.

O bloco 5 não é enfeite: é o que transforma "terminei" em evidência (regra 12),
e sai pronto do passo 4 da cadeia acima. Briefing vago produz trabalho vago, e
o custo de descobrir isso é uma rodada inteira.

**Porte** — quando a tarefa é portar uma implementação entre linguagens
(bash→cjs, py→cjs ou qualquer outro par), o critério de sucesso é **saída byte a byte
igual à do original** sobre os fixtures do original (mesmos argumentos, mesma entrada,
`diff` vazio entre as duas saídas). Testes verdes não é o critério; é o artefato real,
medido na saída dele. Helper de paridade (ordenação, serialização, quebra de linha) é
custo esperado dessa classe de tarefa, não gambiarra — exemplar é o par `conferir-entrega.cjs`
e `conferir-entrega.py` deste repo, que já vivem sob essa regra.

**Na volta, antes de aceitar:** `node scripts/conferir-entrega.cjs --worktree
<wt> --base <hash> --head-antes <hash>` é obrigatório, e **`entrada(s) nao
commitada(s)` é reprovação, não aviso**. Relatório internamente coerente é
indistinguível de relatório verdadeiro por leitura — só a comparação com o
estado do worktree separa os dois. Foi o único instrumento que pegou um agente
que escreveu os testes pedidos, viu que ficavam vermelhos, não commitou, não
mencionou, e entregou o verde das baterias que não exercitam o caminho real.

## Despachar: encadear vários

Vários subagentes em sequência não é loop mecânico. A janela principal despacha
um, **lê a saída**, e só então decide o que o próximo é — próxima fatia, passe
de crítica, refação, verificação, ângulo diferente. Cada prompt é composto na
hora com base no que acabou de voltar; não existe template compartilhado nem
número fixo de rodadas.

O teste que separa: **se as chamadas seriam iguais, era pra ser paralelo.** O
que faz a próxima ser diferente da anterior é a leitura da anterior. Tasks
independentes e sem ordem entre si vão juntas, numa mensagem só.

**Fechar a rodada paralela**: antes de declarar pronto, `ListAgents` e parar o
que a própria janela abriu e sobrou — nunca o que não é dela (regra 10,
fechamento de rodada; incidente 2026-09-23).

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
