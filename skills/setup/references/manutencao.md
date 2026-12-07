# Setup: mudar uma parte, portaria e limites

## Mudar uma parte

Comece por `node scripts/setup.cjs`, que não escreve nada: ele diz onde está a pasta de
dados, o que está ligado e **de onde veio cada valor** — projeto, usuário ou padrão. Leia
isso antes de propor mudança: metade das vezes o que ele quer já está do jeito que quer.

```
node scripts/setup.cjs --desligar <chave> [--escopo projeto|usuario]
node scripts/setup.cjs --ligar    <chave> [--escopo projeto|usuario]
node scripts/setup.cjs --projeto <slug> --caminho <dir> [--apelido a,b]
node scripts/setup.cjs --remover-projeto <slug>
```

**O escopo é a parte que exige a palavra dele**: *isto vale só neste repositório, ou em
tudo?* `--escopo projeto` vence o de usuário e grava dentro do repo — pode acabar no
commit de alguém. Diga isso antes de gravar. O padrão é `usuario`; não adivinhe
`projeto` só porque a conversa começou dentro de um repositório. Na primeira vez o
escopo é sempre `usuario`.

## A portaria de subagente não se liga — ela já está ligada

Não há chave para ela, de propósito. A portaria está registrada no `hooks/hooks.json` do
**plugin**, com matcher `Task|Agent`: decide em toda sessão em que o plugin está
habilitado, em qualquer repositório — é o que a regra 10 promete.

**Não há nada a instalar, e é isso que o usuário precisa ouvir.** O manifesto que ela lê
vem embarcado no plugin, em `.rainforest/agentes.padrao.json`: repo sem manifesto próprio
é o caso **normal**. Um repositório que queira outra lista cria o próprio
`.rainforest/agentes.json`, e ele **substitui o padrão por inteiro** — não soma; um agente
que ele não declarar não volta pelo padrão. É assim que um repo consegue *barrar* um
agente.

O portão exige manifesto **e** estágio ativo. Num repositório sem fluxo aberto não há
estágio, e o caminho é a autorização explícita do usuário na própria sessão — que
dispensa o portão de estágio e **só** ele. Quando um despacho for negado, o stderr diz
qual manifesto foi lido e de qual nível; leia essa linha antes de propor mudança.

## O que este setup NÃO faz

**Não instala manifesto de agentes.** Se a portaria acusar `instalacao incompleta do
rainforest-mind`, é o `.rainforest/agentes.padrao.json` ausente da instalação do plugin:
o conserto é atualizar ou reinstalar o plugin, nunca criar arquivo no repo do usuário.

**Não recomenda automação para o projeto** — hooks, MCP, subagentes, skills novas. Isso
tem dono oficial: a skill `claude-automation-recommender`, do plugin `claude-code-setup`
da Anthropic. Aponte para ela.

**Não conserta instalação**: `claude doctor` faz isso, e `/saude` cobre o que nenhum dos
dois sabe.

**Condição de parada**: nada é gravado sem ele ter visto o diff e dito "gravar". Setup que
escolhe sozinho vira configuração que ninguém lembra de ter feito — e configuração
esquecida é indistinguível de defeito.
