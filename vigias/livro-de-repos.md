<!-- @categoria: dado -->

# Livro de repos do batedor

Uma linha por repo avaliado. **Repo não se aposenta aqui** — repo melhora todo dia.
O que a linha guarda é: a data da avaliação, o veredito, **em qual das seis perguntas
reprovou** e o **último push visto naquela data**. É isso que faz a revisita ser barata:
repo não se reavalia inteiro, se reavalia na pergunta que perdeu.

**Gatilho de revisita — duplo, e os dois são obrigatórios:** 60+ dias desde a avaliação
**E** push posterior ao registrado. Sem os dois não é devida. Repo parado não mudou de
ideia sozinho, e gatilho só de calendário é outra forma de mandar o agente achar alguma
coisa. Teto de **3 revisitas por rodada**.

Repo **adotado** tem pergunta diferente na revisita: não é "melhorou?", é
**"ainda vale o que custa?"**.

## Trilha: a âncora escolhe antes da busca

A trilha (`instalar` | `enxertar` | `ler`) é propriedade do **problema**, não do repo, e a
âncora a declara **antes** de a busca começar — nunca no momento de avaliar o candidato.
Trilha escolhida no momento de avaliar é escolhida **depois** de ver o candidato, e aí vira
a trilha em que ele passa.

É o defeito que a seção "Fila da primeira rodada", mais abaixo neste livro, já documenta:
*"o veredito adiantado vira a hipótese que a avaliação tenta confirmar"* — e naquela rodada
**dois dos três candidatos morreram na âncora, não no repo**, com tese escrita a partir de
README, antes de ler código.

## Cascata: Instalar → Enxertar → Ler

A trilha final nasce de uma cascata, e cada degrau carrega veredito próprio: **Instalar**
(`instala` | `nao instala`), **Enxertar** (`enxerta` | `nao enxerta`) e **Ler**
(`vale voltar` | `nao vale voltar`). Sem cascata, um repo que reprova em instalar mas tem
peça forte sairia `não acopla`, que é falso — instalar nunca esteve na mesa, e o veredito
honesto é `não instala, mas enxerta`.

A pergunta 1 (*"resolve o problema ancorado?"*) é comum às três trilhas, e é ela o **freio**
da cascata. Reprovou nela, acabou: sai `fora da ancora`, sem cascata nenhuma, porque não
resolve problema que o usuário tem.

Passou na 1 e reprovou nas perguntas de instalação (2, 3 ou 5)? Aí desce para Enxertar,
porque colisão de hook e granularidade de instalador são irrelevantes para quem vai
reimplementar o mecanismo lido, não instalar o pacote. E há fundo de poço: reprovando
também na pergunta 2 de Ler (*"está legível o bastante para valer voltar?"*), o veredito é
`não vale voltar` — não há degrau mais abaixo.

**Descer exige evidência positiva em cada degrau, nunca só ausência de reprovação no
degrau acima.**

## Perguntas de Enxertar e de Ler

**Enxertar** (reimplementar o mecanismo):

1. resolve o problema ancorado?
2. o mecanismo foi **lido no código**, não no README?
3. o que exatamente a licença proíbe?
4. o custo de reimplementar cabe, contra o que entrega?

**Ler** (só a ideia):

1. resolve o problema ancorado?
2. está legível o bastante para valer voltar?

A pergunta 1 é comum às três trilhas de propósito — é ela o freio da cascata.

A pergunta 3 de Enxertar não reprova: é **fato registrado**, nunca veredito
([[licenca-e-fato-nao-veredito]]), o mesmo princípio que este livro já aplica nas linhas do
`evolution-foundation/evolution-api` e do `volcengine/OpenViking`. O motivo não é só
formal — Enxertar é reimplementar a partir do mecanismo lido, e o que licença proíbe é
**copiar**. Manter a licença como pergunta que reprova recriaria, dentro da trilha nova, o
mesmo erro que a régua por trilha existe para consertar: medir contra um caminho (copiar)
que não está na mesa de quem vai reimplementar.

## Vocabulário de veredito: sete strings, fechado

O veredito de cada trilha só pode ser um destes sete:

```
Instalar   ->  instala      |  nao instala
Enxertar   ->  enxerta      |  nao enxerta
Ler        ->  vale voltar  |  nao vale voltar
terminal   ->  fora da ancora        (reprovou na pergunta 1, sem cascata)
```

**O meio-termo sumiu de propósito.** "Tem peça aproveitável" existia porque não havia
trilha para ela; com a cascata, "tem peça" **é** a trilha Enxertar — deixa de ser
consolação de quem reprovou e vira o resultado de primeira classe.

A evidência é contagem, não opinião: das 40 linhas com data da tabela "Avaliados" abaixo,
**seis** carregam veredito que não é nem `adotado` nem `não acopla` — `olhar de perto`,
`testar, custo zero (npx)`, `ler, não copiar`, `referência de estrutura`,
`índice de descoberta` e `candidato, não avaliado`. Este livro já dizia em prosa qual era
o default e que "tem peça" era veredito legítimo; a prosa teve 40 oportunidades e falhou
em 6.

## Formato da linha: o caminho da cascata

A linha da tabela "Avaliados" registra o **caminho** da cascata, não só a trilha final —
por exemplo `Instalar → Enxertar`. O caminho diz duas coisas que a trilha final sozinha não
diz: que instalar foi avaliado e por onde caiu, e qual pergunta reabre numa revisita.

A coluna "Reprovou em" passa a ser lida **junto** da trilha em que a reprovação
aconteceu — "reprovou em 2 e 3" não significa nada sem saber que era a régua de Instalar.

**A sintaxe da celula, exata**, porque e ela que o `scripts/conferir-livro-de-repos.cjs`
recusa quando nao bate:

```
<Trilha>[ -> <Trilha>...]: <veredito>     ex.: Instalar -> Enxertar: enxerta
fora da ancora                            (reprovou na pergunta 1, sem cascata)
```

O veredito depois dos dois-pontos e o da trilha **final** do caminho, e so pode ser um do
vocabulario fechado dela. Caminho sem veredito, veredito sem caminho, ou veredito que nao
pertence a trilha final: os tres sao recusa, cada um com exit code proprio.

Isto esta escrito **aqui**, e nao no `batedor-repos.md`, de proposito: em 2026-08-25 o
checador nasceu com a sintaxe so dentro do proprio codigo, e quem escrevia o procedimento
nao tinha como saber qual era — duas tarefas paralelas do mesmo plano teriam produzido um
livro que o checador recusa na primeira linha nova de verdade. Regra que mora em dois
lugares diverge; esta mora aqui, e o procedimento aponta.

## Revisita por trilha final

O gatilho continua duplo e obrigatório — 60+ dias **e** push posterior ao registrado —, só
a pergunta muda:

| trilha final | pergunta da revisita |
|---|---|
| Instalar, adotado | "ainda vale o que custa?" |
| Instalar, não instala | "a reprovação caiu?" |
| Enxertar | "a peça já foi enxertada, ou ainda está plantada?" — responde-se no `ideias.jsonl`, não no repo de terceiro |

`Ler` fica fora desta tabela porque **não se revisita**: repo de peça plantada há 60 dias
não pede revisita do repo, pede colheita da ideia; e ponteiro de leitura já respondeu o que
tinha para responder — reavaliá-lo gasta teto de revisita com quem não tem pergunta.

As seis perguntas abaixo, e a tabela "Avaliados" que segue, não mudam com esta régua: elas
estão certas para o modo de uso que medem, e o defeito nunca foi a régua de instalar — foi
aplicá-la a quem não ia instalar.

## As seis perguntas

| # | Pergunta | Reprova quando |
|---|---|---|
| 1 | Resolve o problema ancorado? | não ataca nenhuma ideia/observação aberta |
| 2 | Colide com o que já roda? | disputa SessionStart/Stop, MCP ou agente já carregado |
| 3 | Quanto custa em token por sessão? | acrescenta injeção fixa sem pagar por ela |
| 4 | Windows é caminho de primeira ou segunda classe? | **com evidência de issue ou de código-fonte**, nunca impressão de README — e ausência de issue não é evidência de suporte |
| 5 | Dá pra instalar em pedaço? | é tudo-ou-nada |
| 6 | Está vivo? | último push, cadência de release, arquivado |

**Veredito default é `não acopla`.** Adotar exige as seis passarem; "tem peça aproveitável"
é veredito legítimo e diferente de adotar.

## Avaliados

O livro de repos não mora mais neste arquivo. Cada avaliação é uma linha JSON em `<raiz de dados>/livro-de-repos.jsonl`, e os relatórios de repo ficam em `<raiz de dados>/relatorios-repos/`; a raiz sai da cadeia de níveis de `hooks/lib/raiz.cjs`, com `RFM_ROOT` vencendo tudo. Para registrar uma avaliação, rode `node scripts/livro.cjs registrar` com o objeto JSON no stdin; quando o repo já tem linha e a nova entrada é reavaliação, acrescente `--revisita`. Para consultar, rode `node scripts/livro.cjs listar` (com `--contar`, só o número de linhas) ou `node scripts/livro.cjs buscar <termo>`, que filtra as linhas cujo repo contém o termo. O `registrar` recusa dois casos: veredito fora do vocabulário quando a data é posterior a 2026-08-25, e repo já registrado sem `--revisita`. Ele não promete conferir o texto do motivo do veredito: esse cuidado fica com a regra 12 (D7).

## Por que a pergunta 4 aceita código, e não só issue (2026-08-12)

A redação anterior era "reprova **com evidência de issue**, nunca impressão". Ela nasceu
para barrar impressão de README — e barra. Mas **não admitia prova de código-fonte**, que
é mais dura que issue: issue é relato de terceiro, código é o comportamento.

O caso que forçou a mudança foi o `fockus/claude-skill-find-skill`: **zero issue de
Windows** — o repo tem 1 issue em toda a história, e não é sobre isso — e ainda assim
`src/find_skill_cli/cli.py:38` crava `os.execv("/bin/bash", ...)` com caminho absoluto e
sem detecção de plataforma, o que torna o pacote inutilizável fora de WSL/Git-Bash. Pelo
critério anterior isso não reprovava, e o repo passaria na pergunta 4 por silêncio.

O erro de leitura que a redação antiga induzia: **repo novo, pequeno ou sem usuário de
Windows não tem issue de Windows porque ninguém tentou**, não porque funciona. Ausência
de issue não é evidência de suporte — é ausência de teste.

O que **não** mudou, e é o que a regra sempre quis dizer: impressão de README continua
não valendo. "O README não menciona Windows" não reprova ninguém; `os.execv("/bin/bash")`
reprova. A régua ficou mais dura de satisfazer por acidente, não mais frouxa.

Alterado **depois** da rodada de 2026-08-12 fechar, de propósito — mudar critério de
veredito com a peça em cima da régua é reescrever a medida para caber no que se mediu.
Os vereditos daquela rodada foram dados sob o critério antigo e não foram revisados: o
`find-skill` reprovou em 1, 3 e 6 de qualquer modo.

