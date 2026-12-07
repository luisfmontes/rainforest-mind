# Lente ICM na semear: propor a organização do contexto do repo, sem aplicar

## Objetivo
A `semear` ganha uma segunda fonte de proposta. Hoje ela olha o que o repositório já sofreu. Com a lente, ela passa a olhar também como o contexto do repositório está organizado, pela régua do ICM (Interpretable Context Methodology): o que carrega na abertura, de que tamanho, e se o caminho citado existe. A lente só propõe, nunca aplica. O primeiro caso é o próprio rainforest-mind.

A origem é o relatório `~/.rainforest/relatorios-repos/2026-12-06-icm-van-clief.md`, decidido com o Luís em 2026-12-06: Q1 = A, lente como classe de proposta na `semear`; Q2 = A, construir aqui e usar o rainforest como primeiro caso.

## Decisões fechadas
- **D1 — Sob demanda, para o dev no próprio repo.** A lente roda quando ele chama `/semear`. Não há hook nem vigia. Porquê: uma lente que rodasse em toda sessão gastaria contexto, que é justamente o defeito que ela aponta.
- **D2 — A evidência é registro ou medição.** A regra da `semear` ("toda proposta cita o registro que a origina") passa a ser "toda proposta cita o registro que a origina, ou a medição colada (comando e saída) que a sustenta". Proposta da lente sem medição deste repositório não sai, e boa prática genérica continua fora. Porquê: é isso que mantém a skill diferente do recomendador oficial (`claude-automation-recommender`).
- **D3 — O script mede e a janela propõe.** Um script novo, `scripts/lente-icm.cjs`, junta as medições e as imprime compactas, cada uma com o comando que a reproduz. Julgar e propor fica na janela, como já acontece com o `semear.cjs`. O detalhe da lente mora em `skills/semear/references/lente-icm.md`. O `SKILL.md` ganha só a seção que aponta para ele e a regra do D2. Porquê: é divulgação progressiva, o próprio princípio do ICM, e o `SKILL.md` está em 120 linhas.
- **D4 — Três checagens na primeira versão.**
  - **(a) Caminho citado existe.**
    - **O que lê:** os arquivos que carregam na abertura (D4b) e os `SKILL.md`, `CONTEXT.md` e `AGENTS.md` do repositório.
    - **Citação com linha ou símbolo** (`arquivo.ext:N`, `arquivo.ext#Simbolo`): o script reaproveita o `scripts/conferir-ancoras.cjs`, que aceita qualquer markdown como entrada.
    - **Caminho simples entre crases** (com `/` e extensão): o script confere se ele existe sob a raiz.
    - **O que sai:** cada caminho quebrado, com `arquivo:linha` de onde foi citado.
  - **(b) Tamanho do que carrega na abertura.**
    - **Faixas:** cada arquivo é medido em tokens estimados (bytes / 4, avisando que é estimativa) e comparado com a faixa da camada do ICM. L0 é `CLAUDE.md` ou `AGENTS.md` da raiz, de 300 a 800 tokens. L2 é o `CONTEXT.md` ou `SKILL.md` de cada estágio ou skill, de 200 a 500 tokens.
    - **O que sai:** a tabela ordenada do maior para o menor, com a faixa ao lado, sem veredito de passou ou falhou.
    - **Porquê:** o teto de 80/200 linhas que estava na mesa não tinha fonte achada; a faixa do ICM tem (`_core/CONVENTIONS.md:7-35`). E faixa ultrapassada é fato para a janela julgar, não erro: o próprio exemplo do ICM estoura a régua dele (medido no relatório).
  - **(c) Agente sem memória acha o caminho.**
    - **Quando roda:** só quando o dev pede, porque custa um subagente.
    - **Como roda:** a janela escolhe até 3 perguntas de "onde mora X" a partir da documentação do próprio repositório. Despacha um agente de leitura sem a conversa, que responde cada uma e conta as leituras que fez.
    - **O que sai:** pergunta que pede mais de 2 leituras vira medição para proposta.
  - **Plantadas, não descartadas:** "arquivo de roteamento não carrega conteúdo" e "fato não mora em dois arquivos". Em prosa, os dois exigem julgamento e dariam alarme falso numa checagem por script.
- **D5 — A lente nunca propõe trocar agente por pasta.** O ICM troca vários agentes por um modelo só andando numa árvore de pastas. O rainforest diverge de propósito: revisor, leitor cego, diagnóstico cego e tester nascem separados porque quem escreveu é o pior juiz do próprio trabalho. Proposta que tire um desses agentes ou junte os papéis deles está fora da lente, e o `references/lente-icm.md` diz isso com esse porquê. Porquê: o Luís perguntou, em 2026-12-06, se a lente removeria os agentes. Não remove, e a resposta fica escrita para a próxima leitura do ICM não reabrir a dúvida.

  **A fonte que o argumento "a Anthropic disse que pasta é melhor que agente" cita** é a palestra "Don't Build Agents, Build Skills Instead", de Barry Zhang e Mahesh Murag (Anthropic, AI Engineer Code 2025, YouTube `CEvIs9y1uog`). A comunidade do Van Clief a repostou com esse título. A legenda foi baixada pelo Sabiá. O que ela critica é o agente montado para cada domínio:

  - [00:01:20]–[00:01:35]: *"We used to think agents in different domains will look very different. Each one will need its own tools and scaffolding and that means we'll have a separate agent for each use case for each domain. [...] The agent underneath is actually more universal than we thought."*
  - [00:03:00]–[00:03:07]: *"Skills are organized collections of files [...] In other words, they're folders."*
  - [00:15:53]: *"it's time to stop rebuilding agents and start building skills instead."*

  Em nenhum trecho a palestra fala de subagente com contexto próprio para revisar ou investigar. O rainforest já é o desenho que ela defende: um agente geral com as skills em pastas. Os agentes dele não são agentes por domínio; eles separam papel e contexto. A mesma Anthropic mede essa separação em "How we built our multi-agent research system": um líder com subagentes de contexto próprio superou o agente único em 90,2% na avaliação interna de pesquisa, a cerca de 15 vezes o custo em token.

  O lado OpenAI não foi achado. A documentação do Codex trata skills (pastas com `SKILL.md`) e multiagente como recursos separados, e nenhuma fonte achada diz que um substitui o outro.
- **D6 — O rainforest-mind é o primeiro caso, e o caso é a prova.** Rodar a lente no rainforest-mind é o critério do `verificar`. As propostas que saírem vão ao Luís para escolher, e o fluxo não aplica nenhuma. As que ele não escolher são plantadas com gancho, como manda o fechamento da `semear`.

## Avaliado e descartado
- **Lente na `arqueologia`:** a arqueologia mapeia a fatia que uma demanda vai tocar. A lente olha o repo inteiro e roda sem demanda. Além disso, Q1 = A já pôs a lente na `semear`.
- **Skill nova:** seria mais uma entrada para o dev lembrar que existe, fazendo quase o mesmo que a `semear`.
- **Teste do agente sem memória sempre ligado:** custa um subagente a cada `/semear`.
- **Enxertar o `memory-check` do `faundr-dev/faundr-plugin`** (lido em 2026-12-06 e registrado no livro): ele acha memória repetida ou superada e regra contrariada pelo código. Mas quem julga é o modelo, sobre a memória da própria plataforma Faundr (conta e dashboard). Não há mecanismo no código para virar checagem por script. Confirma a decisão de plantar "fato não mora em dois arquivos" (D4): é julgamento, e no Faundr também é.

## Fora de escopo
- Aplicar qualquer proposta: a `semear` propõe e para.
- Reorganizar o rainforest-mind em camadas L0–L4: se aparecer, será uma proposta para o Luís escolher, não uma entrega deste fluxo.
- O `quotes.py` (citação de fita) e a seção "Atinge / Não atinge" da arqueologia: já estão plantados pelo relatório do ICM, em ideias próprias.

## Varredura
`docs/rainforest/varredura/2026-12-06-lente-icm-na-semear.txt`. A única relação achada é o PR #781 (fechado sem merge, conteúdo migrado no #782), com o relatório de origem. Não há Issue, branch nem ideia aberta sobre lente, ICM ou roteamento de contexto. O `deriva` sobre `skills/semear/SKILL.md` não acha decisão ancorada.

## Em aberto
- Nada. A fronteira esvaziou com as respostas de 2026-12-06 (Q1 a Q5 como recomendado) e a pergunta sobre agentes, que virou o D5.
