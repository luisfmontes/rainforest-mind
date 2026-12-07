# Lente ICM: como a semear mede o contexto do repo

<!-- indice -->
- Para que serve
- Caminhos citados
- Tamanho por camada
- Agente sem memória
- O que ficou plantado
- Agente não vira pasta
- Limites
<!-- /indice -->

## Para que serve

A lente é a medição que a `semear` usa para propor a organização do contexto
do repo. A régua vem do ICM (Interpretable Context Methodology): o que carrega
na abertura, de que tamanho, e se o caminho citado existe.

Ela roda só quando o dev chama `/semear`. Não há hook nem vigia. Uma lente que
rodasse em toda sessão gastaria o contexto que ela aponta como defeito.

O comando é `node scripts/lente-icm.cjs [--raiz <dir>]`. Sem `--raiz`, mede o
diretório atual. Sai com exit 0 quando mediu, e com exit 1 em erro de uso.
Ele mede e não propõe. Cada proposta que sair dela cola o `comando:` e as
linhas da medição.

## Caminhos citados

Duas checagens. A primeira confere a citação com linha ou símbolo
(`arquivo.ext:N` ou `arquivo.ext#Simbolo`), reaproveitando
`scripts/conferir-ancoras.cjs`. A segunda confere o caminho simples entre
crases, com `/` e extensão.

Cada achado sai com uma destas marcas:

- `quebrado`: o caminho não existe no lugar citado, mas o nome existe em outro
  lugar do repo. Ou a âncora tem linha ou símbolo errado. É defeito real.
  Exemplo medido no rainforest-mind na 2.26.0 (corrigido na 2.27.0): `skills/modo-dev/SKILL.md:74` cita
  `references/regra-10-runtime.md`, que mora em
  `skills/rainforest-mind/references/`.
- `sem-alvo`: o nome não existe em nenhum lugar do repo. Costuma ser exemplo
  em prosa, como `src/math.js`, ou arquivo de outro repo, como o de um projeto
  alvo. A janela julga. Na regra, `sem-alvo` não vira proposta sem conferir.
- `linha-fora`, `ambiguo`, `fora-da-raiz` e `simbolo-ausente`: a âncora existe,
  mas não bate com o arquivo. Saem com o próprio status e contam em `quebrados`.
- `arquivo-ausente` (âncora cujo arquivo não existe, vindo do `conferir-ancoras`):
  sai como `sem-alvo`, porque o nome não aparece em nenhum lugar do repo.

O lugar citado vale em três bases: a raiz do repo, a pasta do arquivo que cita
e a raiz do plugin que contém esse arquivo, que é a pasta mais próxima com
`.claude-plugin/`. A terceira base entrou na 2.27.1: em repo de vários
plugins, `hooks/x.cjs` citado numa skill é relativo ao plugin, e saía
`quebrado` sem ser.

A última linha da seção é `caminhos: N citados, Q quebrados, S sem alvo no repo`.

## Tamanho por camada

Cada arquivo que carrega na abertura é medido em tokens estimados, pela fórmula
bytes/4 (bytes dividido por 4). Não é contagem de tokenizer, e a saída diz isso
na linha 3.

- **L0**: `CLAUDE.md` e `AGENTS.md` da raiz. Faixa 300-800 tokens.
- **L2**: todo `SKILL.md` e `CONTEXT.md`, e também `AGENTS.md` fora da raiz.
  Faixa 200-500 tokens.

A faixa vem de `_core/CONVENTIONS.md:7-35` do RinDig/Interpretable-Context-Methodology.

A situação é `acima` quando passa do teto, `abaixo` quando fica sob o piso, e
`dentro` nos outros casos. A tabela sai em ordem decrescente de tokens, sem
veredito de passou ou falhou. Faixa ultrapassada é fato para a janela julgar,
não erro. O próprio exemplo do ICM estoura a régua dele, medido no relatório.

## Agente sem memória

Só roda quando o dev pede, porque custa um subagente. Os passos:

1. A janela escolhe até 3 perguntas do tipo "onde mora X", tiradas da
   documentação do próprio repo.
2. Despacha um agente de leitura sem a conversa. Ele responde cada pergunta e
   conta as leituras que fez.
3. Pergunta que pede mais de 2 leituras vira medição para proposta. O caminho
   até o fato está ruim.

## O que ficou plantado

Duas checagens do ICM ficaram de fora da primeira versão. Não foram descartadas,
e ficam como gancho para depois:

- arquivo de roteamento não carrega conteúdo;
- fato não mora em dois arquivos.

O porquê: em prosa, as duas exigem julgamento. Numa checagem por script,
dariam alarme falso. Alarme falso ensina a desligar o instrumento.

## Agente não vira pasta

O ICM troca vários agentes por um modelo só, andando numa árvore de pastas. O
rainforest diverge de propósito. Revisor, leitor cego, diagnóstico cego e
tester nascem separados, porque quem escreveu é o pior juiz do próprio
trabalho. Por isso a lente nunca propõe trocar agente por pasta, nem juntar
esses papéis.

A fonte que o argumento "a Anthropic disse que pasta é melhor que agente" cita
é a palestra "Don't Build Agents, Build Skills Instead", de Barry Zhang e Mahesh
Murag (Anthropic, AI Engineer Code 2025, YouTube `CEvIs9y1uog`). A comunidade
do Van Clief a repostou com esse título. A legenda foi baixada pelo Sabiá. O
que ela critica é o agente montado para cada domínio:

- [00:01:20]–[00:01:35]: *"We used to think agents in different domains will look very different. Each one will need its own tools and scaffolding and that means we'll have a separate agent for each use case for each domain. [...] The agent underneath is actually more universal than we thought."*
- [00:03:00]–[00:03:07]: *"Skills are organized collections of files [...] In other words, they're folders."*
- [00:15:53]: *"it's time to stop rebuilding agents and start building skills instead."*

Em nenhum trecho a palestra fala de subagente com contexto próprio para revisar
ou investigar. O rainforest já é o desenho que ela defende: um agente geral com
as skills em pastas. Os agentes dele não são agentes por domínio; eles separam
papel e contexto. A mesma Anthropic mede essa separação em "How we built our
multi-agent research system": um líder com subagentes de contexto próprio
superou o agente único em 90,2% na avaliação interna de pesquisa, a cerca de
15 vezes o custo em token.

O lado OpenAI não foi achado. A documentação do Codex trata skills (pastas com
`SKILL.md`) e multiagente como recursos separados, e nenhuma fonte achada diz
que um substitui o outro.

## Limites

- Nome de arquivo comum, como `index.md`, pode fazer um exemplo sair `quebrado`.
  O `existe em` mostra só o primeiro achado em ordem alfabética.
- Caminho com `..` é conferido como escrito, e pode apontar para fora do repo.
- Crase solta pareia com a próxima, como no markdown. Crase dupla pareia com a
  de mesmo tamanho.
