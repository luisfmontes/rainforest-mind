# Rainforest conduz repositório Protheus

## Objetivo
O fluxo do rainforest passa a conduzir demanda em repositório Protheus, do design ao PR, e o plugin `protheus` vira caixa de ferramentas. O time continua lendo os mesmos arquivos em `docs/plans`, no mesmo formato, e quem não tem o mapa instalado não percebe diferença nenhuma.

Serve ao Luís, na máquina dele, a cada demanda. Nos repos em que o mapa vale, o fluxo substitui o `/protheus:trabalhar` para ele; para os colegas, os dois convivem.

## Decisões fechadas
- **D1 — O que liga a condução é o mapa de território: `territorio.json` na raiz do plugin `territorio-advpl` instalado, com um bloco opcional novo `conducao`. Sem mapa, ou com mapa sem esse bloco, a portaria e o `iniciar` seguem recusando como hoje** — porquê: escolha do Luís (Q2). O colega segue no `/protheus:trabalhar` com os mesmos arquivos, e o rainforest público continua sem saber nada de Protheus por conta própria. Isto condiciona, sem revogar, o design `2026-12-10-portaria-protheus`.
- **D2 — `conducao` declara `estado: "local"`, `docs: "gates-v2"`, `extensoes_exclusivas: [".prw", ".prx", ".tlpp", ".ch"]` e `escritor: "protheus:protheus-implementer"`. A resolução do mapa sai de `scripts/territorio.cjs` para uma lib em `hooks/lib/`, usada pelo script e pelos hooks. Mapa ilegível ou `conducao` malformada: vale o comportamento sem mapa, com aviso** — porquê: um critério só, sem lista de extensões copiada em cada hook. `versao_contrato` continua 0, porque o bloco é opcional.
- **D3 — A condução vale pelo mapa mais o trilho protheus (`docs/plans` com `.gates.json`, na raiz ou na pasta do cliente), mesmo que `docs/rainforest/estado/` já exista. `"fluxo": false` na config do repo vence tudo** — porquê: o `inovacao` já tem estados do rainforest versionados e hoje conta como repo rainforest comum; decidir pela pasta deixaria justamente o piloto fora do modo novo. O `fluxo: false` mantém o `repositorio` como está até o piloto passar.
- **D4 — Papéis: o rainforest planeja, executa, revisa, verifica e fecha com PR. `protheus:protheus-implementer` escreve ADVPL. `protheus:protheus-reviewer` confere todo diff ADVPL antes de compilar. `rainforest-mind:revisor` compara com o design e o plano e dá o `VEREDITO`, no lugar do `protheus-spec-reviewer`. `protheus:writer` fica fora** — porquê: a escrita e a revisão especializadas continuam lá, e a condução deixa de ser pulada. Os papéis de ADVPL entram no mapa como agentes obrigatórios dos estágios `executar` e `revisar`, e o `marcar` já recusa estágio sem evidência de item obrigatório.
- **D5 — Trava de escrita: em repo conduzido, agente do rainforest que tenta gravar arquivo de `extensoes_exclusivas` é barrado no hook de escrita, com a mensagem apontando o `escritor`. Python, JS e Dart ficam livres** — porquê: a portaria só vê o despacho, não o arquivo; o hook de escrita já recebe `agent_type`.
- **D6 — Modelo de ameaça da D5: protege contra agente errado escrever ADVPL por engano, por ferramenta de edição ou por comando de shell que o parser atual já reconhece como escrita. Ficam fora a conversa principal (só a regra de passar pelo implementer), agente de outro plugin, e desvio deliberado por script, `eval` ou interpretador** — porquê: é trava contra engano, não contra adversário. Revisão que ache só vetor da lista de fora não reprova.
- **D7 — Só design, plano e `.gates.json` vão para o git do time. Estado, varredura, portões, provas e o plano de máquina ficam em `docs/rainforest/`, ignorados por uma linha que o `iniciar` grava no `info/exclude` do clone (idempotente, anunciada na saída). O que o `inovacao` já versionou permanece, e nada novo entra** — porquê: escolha do Luís (Q1). O `info/exclude` vale em todos os worktrees do clone e não aparece no diff (sonda feita), e os leitores do estado não mudam de caminho.
- **D8 — No `fechar`, depois do PR mergeado e antes de remover o worktree, o `docs/rainforest/` local do slug é copiado para o checkout principal, também ignorado. O `limpar-worktrees` segue segurando worktree com esse rastro ainda não copiado** — porquê: arquivo ignorado some com o worktree; a cópia preserva o histórico nesta máquina. Em outra máquina, a retomada parte só do `.gates.json`, custo aceito na Q1.
- **D9 — Um arquivo só de design: `<pasta>/docs/plans/<slug>-design.md`, com as seções que o rainforest valida. Em repo conduzido, a seção `## Varredura` traz o resumo do que foi achado, sem caminho local, e o `conferir-fluxo` confere a existência do `.txt` no disco sem exigir a citação** — porquê: citar arquivo que o colega não tem é ponteiro quebrado no repo dele.
- **D10 — O plano de máquina (com `atende:`, `arquivos:`, `mutacao:`, `prova:`, `pronto quando:`) é local e é a fonte. O `<slug>-plan.md` do time é gerado dele por script, com `**Design:**`, `**Módulo:**`, `**Data:**`, `**Regressão:**`, `**Branch:**`, `## Tasks de Implementação` (`### T0…Tn`) e `## Tasks de Qualidade e Deploy`. O `marcar` de plano e o `fechar` recusam `-plan.md` diferente do gerado** — porquê: dois planos escritos à mão divergem. Se um colega editar o `-plan.md`, a recusa aparece e a mudança é levada ao plano local antes de regerar.
- **D11 — A pasta do cliente vem de `--pasta <cliente>` no `iniciar`, gravada no estado; o resolvedor `pastas-docs` a usa em todo caminho de design, plano e gates. Repo com mais de um `docs/plans` e sem `--pasta` é recusado com a lista** — porquê: `ABAPA/docs/plans` e outros convivem no mesmo repo, e adivinhar grava no cliente errado.
- **D12 — O `.gates.json` tem um escritor único, script novo do rainforest: monta o esquema `schema_version: 2` sem chave extra, valida com o `check-gates.py` do plugin instalado antes de trocar o arquivo e não grava se reprovar. Sem o plugin, sem Python ou sem o pacote `jsonschema`, para e reporta, sem instalar nada** — porquê: 5 dos 12 gates recentes do `inovacao` reprovam no validador, por chave extra na raiz ou dispensa sem o objeto.
- **D13 — Cada gate tem um cenário que o grava:**
  - `design`: `pendente` no `iniciar`; `aprovado` só com a palavra do Luís, com `decisao` preenchida.
  - `plan`: `ok` no `marcar` do plano, com `file` apontando o `-plan.md`.
  - `lint`: `ok` com `advpls appre` em exit 0 nos fontes da demanda.
  - `code_review`: `ok` com o parecer do `protheus-reviewer` sobre o diff final de ADVPL.
  - `compile`: `ok` com `advpls cli` em exit 0 e o log lido.
  - `ambiente`: `sandbox` com `stack`, ou `cliente` com `url` e `justificativa`.
  - `tests_unit`: ver D14.
  - `spec_review`: `ok` com o `VEREDITO` aprovado do `revisor`.
  - `deploy`: `ok` com `validated: true` depois de conferir o artefato no ambiente.
  - `qa_e2e` e `evidence`: `ok` com o teste no navegador e os prints, `steps_without_print: 0`.
  - `verify`: `aprovado` só com a palavra do Luís.
  - `blocked`: falta de insumo (acesso, credencial, URL), limpo quando chega.

  Demanda sem ADVPL não grava `lint`, `compile` nem `code_review` — porquê: status sem cenário vira rótulo que ninguém produz.
- **D14 — PROBAT fora do plano e do código. Com teste por REST, `tests_unit: ok` com a evidência; sem ele, `dispensado` em nome do Luís (`dev` do git, categoria `outro`, motivo "sem PROBAT por decisão do dev"), sem perguntar a cada demanda. O briefing do implementer sempre diz qual é o teste ou aponta a dispensa** — porquê: escolha do Luís (Q4); PROBAT suja o código quando o alvo é `Static Function`. Sem teste nem dispensa no briefing, o implementer devolve BLOCKED. Em tarefa ADVPL, `mutacao: n/a` com motivo, e a prova é o harness vermelho com o fonte da `main` e verde com a correção.
- **D15 — Duas paradas do Luís por demanda: aprovar o design e a conferência final (`verify`). Compilar, gerar patch e E2E rodam sozinhos nos ambientes dele. Ambiente de cliente pede ok próprio, que vale até o fim da demanda** — porquê: parar a cada etapa é a queixa que originou o pedido.
- **D16 — Agente despachado em worktree isolado recebe a tarefa inteira no briefing, mais o design e o `-plan.md` versionados, nunca caminho de arquivo local ignorado. Hook e script que hoje leem o estado de dentro do worktree do agente passam a achá-lo no worktree da sessão** — porquê: arquivo ignorado não acompanha o worktree do agente, e o fluxo pareceria fechado para quem trabalha nele.
- **D17 — Em repo conduzido, a abertura da sessão diz em uma linha que quem conduz é o rainforest e que a instrução "use protheus:trabalhar" não vale ali; o aviso de código sem fluxo manda para o `/brainstorm`** — porquê: o plugin `protheus` injeta a ordem contrária em toda abertura, e duas ordens é o que faz um dos dois ser pulado.
- **D18 — `.dart` entra nas extensões de código do aviso de fluxo, em qualquer repo com fluxo** — porquê: Flutter é um dos tipos de desenvolvimento pedidos e hoje passa sem aviso.
- **D19 — O `territorio.json` real mora em `territorio-advpl/` no repo `tbcagro/claude-plugins`, com PR próprio. Aqui ficam só o contrato e um mapa fictício para as baterias** — porquê: herda a D13 do design `2026-10-05-mapa-de-estagios-do-territorio`; este repo é público.
- **D20 — Aceite: uma demanda real do `inovacao` do design ao PR, com `check-gates.py --pronto-para-subir --exige-tests-unit` em exit 0, nenhum arquivo novo de `docs/rainforest/` no diff e só as paradas da D15. Aprovado o piloto, o `repositorio` sai do `fluxo: false`** — porquê: escolha do Luís (Q5). O piloto roda depois do merge e da instalação do mapa; o PR deste repo se verifica por bateria, com repo Protheus de mentira.

## Avaliado e descartado
- Ligar por chave de config no repo: a config é versionada e compartilhada, então ligaria para os colegas.
- Mudar a pasta do estado para fora do repo: cerca de 14 leitores montam o caminho à mão; o `info/exclude` dá o mesmo resultado sem tocar neles.
- Pôr `docs/rainforest/` no `.gitignore`: aparece no diff do time.
- Trava só na portaria: ela vê o agente, não o arquivo, e barraria também Python e JS.
- Escrever os dois planos à mão, ou usar o `-plan.md` como fonte: o formato do time não tem os campos que o fluxo cobra.
- Gravar o `.gates.json` à mão em cada estágio: é como 5 de 12 ficaram fora do esquema.

## Fora de escopo
- Rainforest em Linux, com CI em Ubuntu: próxima entrega, necessária para a VPS.
- Corte de outras paradas do fluxo fora de repo Protheus.
- Fluig e RM: usam `.gates.json` com regras próprias.
- Mudar o plugin `protheus` ou o validador dele.
- Contrato de território v1: espera o segundo território.

## Varredura
docs/rainforest/varredura/2026-12-26-rainforest-conduz-protheus.txt — nenhuma Issue aberta nem branch sobre o tema. As fechadas #795 (portaria barra os agentes), #728 e #729 (`.gates.json` na pasta do cliente) e #732 definiram o comportamento atual: a D1 condiciona a primeira e a D3 e a D11 reusam a leitura por pasta de cliente. As decisões com âncora intacta em `caminho-leve.cjs` e `pastas-docs.cjs` continuam valendo; a exceção é o sufixo `-plano.md` (zerar-issues-17 D2), que em repo conduzido vira `-plan.md`.

## Em aberto
