# Contrato do território (`versao_contrato: 0`)

Referência de como o rainforest lê o mapa de estágios que um plugin de território declara.
Descreve o que o código faz hoje (`scripts/territorio.cjs`, `hooks/lib/territorio.cjs`,
`hooks/lib/conducao.cjs` e o trecho do território em `scripts/estado.cjs`), não o que o design
sugere. Designs de origem: `docs/rainforest/design/2026-10-05-mapa-de-estagios-do-territorio.md` e,
para a condução, `docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md`.

Um **território** é um plugin de domínio (uma linguagem, uma plataforma) que diz, por estágio do
fluxo, quais agentes despachar, quais tools de MCP e skills consultar e quais comandos rodar. O
rainforest guarda só o contrato genérico; o mapa de cada território mora no plugin dele.

## Versão e promoção

- Este contrato é `versao_contrato: 0`: **experimental**. Um manifesto com qualquer outro valor
  (inclusive a chave ausente) torna o plugin inválido: `territorio.cjs` sai 2 se ele for o
  território do repositório; senão o ignora com aviso.
- Ele é exercitado por um território sintético nos testes
  (`test/fixtures/territorio/sintetico/territorio.json`, reproduzido abaixo) e validado por um
  território real.
- **Vira `v1` quando um segundo território real o implementar** (D10). Até lá, campo novo ou
  mudança de significado pode acontecer sem aviso de compatibilidade.

## Onde o manifesto mora

Arquivo `territorio.json` na **raiz do plugin de território**. Não existe manifesto dentro do
repositório de trabalho: o repositório só pode ter o apontamento `.rainforest/territorio` (abaixo).

## Exemplo completo

Território sintético dos testes, sem condução (o que declara condução está em
`test/fixtures/territorio/conduzido/territorio.json`):

```json
{
  "versao_contrato": 0,
  "nome": "sintetico",
  "deteccao": { "extensoes": [".abc"], "arquivos": [] },
  "variaveis": ["lint"],
  "estagios": {
    "brainstorm": {
      "mcp": [
        { "tool": "mcp__srv__consulta" },
        { "tool": "mcp__srv__dicionario", "quem": "agente", "obrigatorio": true }
      ],
      "skills": ["sintetico:conhecimento"]
    },
    "executar": {
      "modo": "substitui",
      "agentes": [{ "tipo": "sintetico:executor", "mcp": "agente", "obrigatorio": true }]
    },
    "revisar": {
      "modo": "soma",
      "agentes": [{ "tipo": "sintetico:revisor" }]
    },
    "verificar": {
      "comandos": [{ "id": "lint", "comando": "{lint} {arquivo}", "obrigatorio": true }]
    }
  }
}
```

## Campos do manifesto

`<estagio>` é um de `brainstorm`, `executar`, `revisar`, `verificar`. Estágio sem bloco no
manifesto imprime `estagio sem declaracao`. Campo omitido tem o padrão da coluna da direita;
`obrigatorio` só vale com o valor exato `true` (qualquer outra coisa conta como `false`).

| Campo | Significado | Se omitido |
|---|---|---|
| `versao_contrato` | Número do contrato. Tem de ser `0`. | Exit 2. |
| `nome` | Nome do território. Casa com o apontamento `.rainforest/territorio` e nomeia o config local. | O apontamento nunca o acha e o config local vira `undefined.json`. Sempre declare. |
| `deteccao.extensoes[]` | Extensões (com ponto, ex. `.abc`) que fazem o território casar com o repositório, sem diferenciar maiúscula. | Lista vazia: não casa por extensão. |
| `deteccao.arquivos[]` | Caminhos relativos à raiz do repositório; basta um existir. Opcional, ausente do exemplo (a lista do exemplo está vazia). | Lista vazia: não casa por arquivo. |
| `variaveis[]` | Nomes das variáveis que o território espera no config local. Documentação: o script não lê este campo; as variáveis exigidas são as que aparecem como `{nome}` em algum comando. | Sem efeito. |
| `estagios.<estagio>.modo` | `substitui` (o agente declarado toma o lugar do papel do rainforest) ou `soma` (roda junto). O script só imprime `modo: <valor>`; quem age é a skill do estágio. | Nenhuma linha `modo:` é impressa. |
| `conducao` | Bloco que põe o rainforest para conduzir o repositório. Ver "Condução", abaixo. | O repositório não é conduzido; nada muda. |
| `estagios.<estagio>.agentes[].tipo` | Agente no formato `<plugin>:<agente>`. | Mapa inválido; sempre declare. |
| `estagios.<estagio>.agentes[].obrigatorio` | Agente obrigatório indisponível (plugin ausente ou desabilitado) faz o script sair 2. | `false`: indisponível vira uma linha `aviso:` e exit 0. |
| `estagios.<estagio>.agentes[].mcp` | Quem consulta o MCP para esse agente: `orquestrador` ou `agente`. | `orquestrador`. |
| `estagios.<estagio>.agentes[].extensoes[]` | Extensões (com ponto) a que o agente se aplica. O `marcar` só cobra o item obrigatório quando a demanda traz arquivo com uma delas, sem diferenciar maiúscula. Lista vazia ou texto sem o ponto torna o mapa inválido. | O item vale sempre. |
| `estagios.<estagio>.mcp[].tool` | Nome completo da tool de MCP (`mcp__<servidor>__<tool>`). | Sempre declare. |
| `estagios.<estagio>.mcp[].quem` | Quem consulta: `orquestrador` ou `agente`. Com `agente`, o item não entra na evidência do estágio: quem consulta é o agente, e o `marcar` não a cobra do orquestrador, mesmo com `obrigatorio` (D8). | `orquestrador`. |
| `estagios.<estagio>.mcp[].obrigatorio` | Item obrigatório precisa de evidência no `marcar` (abaixo). | `false`. |
| `estagios.<estagio>.skills[]` | Skills no formato `<plugin>:<skill>` que o estágio deve consultar. Skill nunca é obrigatória nem exigida no `marcar`. | Lista vazia. |
| `estagios.<estagio>.comandos[].id` | Identificador do comando; é a chave da evidência no `marcar`. | Sempre declare. |
| `estagios.<estagio>.comandos[].comando` | Linha de comando com variáveis `{nome}`. `{arquivo}` vem de `--arquivo`; as demais, do config local. | Mapa inválido; sempre declare. |
| `estagios.<estagio>.comandos[].obrigatorio` | Comando obrigatório precisa de evidência (comando, saída e exit) no `marcar`. | `false`. |
| `estagios.<estagio>.comandos[].extensoes[]` | O mesmo que em `agentes[]`. Com `--arquivo` de outra extensão, o comando não é impresso e a variável dele não é cobrada. | O item vale sempre. |

## Descoberta do território

`node scripts/territorio.cjs estagio <estagio> [--raiz <repo>]` (raiz padrão: diretório atual):

1. **Candidatos.** Lê `plugins/installed_plugins.json` do config dir da sessão
   (`CLAUDE_CONFIG_DIR`, senão `~/.claude`) e, de cada plugin instalado, o `territorio.json` da
   raiz de instalação. Um plugin com chave `false` em `enabledPlugins` do `settings.json` do mesmo
   config dir fica de fora (chave ausente = habilitado). Registro ilegível ou ausente = nenhum
   candidato.
2. **Contrato.** A descoberta nunca falha. Manifesto ilegível, que não é objeto (`null`, lista,
   número) ou com `versao_contrato` diferente de 0 marca o candidato como **inválido**, com o
   motivo. Na escolha (abaixo), inválido que **não** casa com o repositório é ignorado com a linha
   `aviso: plugin <plugin> ignorado: <motivo>` no stderr (também com `--json`) e o script segue;
   inválido que **casa** (apontamento com o `nome` dele, ou detecção casando quando o manifesto é
   objeto com `deteccao`) sai 2 nomeando o plugin.
3. **Escolha.** Se o repositório tem `.rainforest/territorio` (primeira linha = `nome`), esse
   apontamento **vence** a detecção: escolhe o candidato de mesmo `nome`; nome sem candidato sai 2
   nomeando o `nome`. Sem apontamento, vale o primeiro candidato cuja detecção casa: alguma
   extensão de `deteccao.extensoes` em algum arquivo até 5 níveis abaixo da raiz (em repositório git, só os
   versionados e os novos que o `.gitignore` não cobre, entrando em submódulo e em clone aninhado não
   ignorado, cada um com o próprio `.gitignore`; fora dele, ou em pasta que o repositório de cima
   ignora, o disco, sem `.git` e `node_modules`), ou algum caminho de `deteccao.arquivos` existente.
4. **Sem território**, o script imprime `sem territorio` e sai 0; as skills seguem como sempre.

Saída com território: `territorio: <nome>`, depois, na ordem, `modo: ...`, uma linha por agente
(`agente: <tipo> obrigatorio=<bool> mcp=<quem>`), por tool (`mcp: <tool> quem=<quem>
obrigatorio=<bool>`), por skill (`skill: <id>`) e por comando (`comando: <id> <comando resolvido>
obrigatorio=<bool>`). Agente ou skill indisponível (plugin ausente ou desabilitado) vira a linha
`aviso: agente <tipo> indisponivel, papel padrao do rainforest` (ou `aviso: skill <nome>
indisponivel, papel padrao do rainforest`), nomeando o item, exceto agente obrigatório, que sai 2.

## Condução

O bloco `conducao` diz que o rainforest conduz o repositório do design ao PR, e que o plugin do
território entra como caixa de ferramentas:

```json
"conducao": {
  "estado": "local",
  "docs": "gates-v2",
  "extensoes_exclusivas": [".prw", ".prx", ".tlpp", ".ch"],
  "escritor": "caixa:escritor"
}
```

| Campo | Valor aceito | O que faz |
|---|---|---|
| `estado` | `"local"`, único valor | O estado do fluxo fica fora do git do time (`info/exclude`). |
| `docs` | `"gates-v2"`, único valor | Design, plano e gates saem no formato que o time já usa em `docs/plans`. |
| `extensoes_exclusivas[]` | Lista não vazia de extensões com ponto | Só o `escritor` grava arquivo com elas. É regra de despacho: nenhum hook barra. |
| `escritor` | `<plugin>:<agente>` | O agente que grava essas extensões, despachado pelo nome. |

**Bloco malformado não derruba o mapa.** Sai `aviso: conducao ignorada no territorio <nome>:
<motivo>` no stderr, o bloco é descartado e o repositório fica como não conduzido.

**Quando o repositório é conduzido.** As três condições juntas:

1. há trilho protheus: algum `*.gates.json` em `docs/plans`, na raiz ou numa pasta do primeiro
   nível;
2. um mapa instalado e válido com `conducao` é o do repositório, pelo apontamento
   `.rainforest/territorio` ou, sem ele, pela detecção;
3. a chave `fluxo` do config não está em `false`.

A varredura que não acha nada fica guardada por 24 h em `rainforest-conducao.json`, no diretório
git comum, e é descartada quando se grava arquivo de extensão exclusiva. Qualquer erro no caminho
dá "não conduzido".

**O que o `estagio` imprime a mais**, logo depois de `territorio: <nome>` e também em estágio sem
declaração:

```
conducao: rainforest
conducao: escritor caixa:escritor exclusivo de .prw,.prx,.tlpp,.ch
conducao: todo despacho com model explicito, sonnet ou haiku
conducao: referencia <caminho>/repo-conduzido.md
```

O passo a passo do fluxo conduzido está em `skills/executar/references/repo-conduzido.md`.

## Variáveis e config local

- `{arquivo}` é substituída pelo valor de `--arquivo <caminho>`; sem a opção, o texto `{arquivo}`
  fica como está. O caminho entra **citado para shell POSIX**: só com letras, dígitos e
  `_ . / : @ % + = , -` sai cru; qualquer outro caractere põe o valor entre aspas simples. O
  nome de arquivo vem do repositório em que se trabalha e a linha impressa é executada pela
  skill — sem a citação, `x$(cmd).prw` vira comando. Por isso o manifesto não põe aspas em
  volta de `{arquivo}`.
- Qualquer outra `{nome}` usada em um comando do estágio vem do config local
  `~/.rainforest/territorios/<nome do território>.json`, um objeto `{ "<variavel>": "<valor>" }`
  com valores em texto. Esse arquivo é por máquina e fica fora de qualquer repositório; o manifesto
  nunca carrega caminho de máquina.
- Variável usada sem valor (arquivo ausente, chave ausente, valor não textual, vazio ou só
  espaços) sai **3**, com a
  mensagem `variavel sem valor em <arquivo>: <variaveis>` no stderr. Config local ilegível sai 2.

### Respostas do dev: `local gravar` e `local ler`

```
node scripts/territorio.cjs local gravar --chave <chave> --valor <valor> [--raiz <repo>]
node scripts/territorio.cjs local ler --chave <chave> [--raiz <repo>]
```

Gravam e leem no mesmo `~/.rainforest/territorios/<nome>.json`, preservando as outras chaves. Valem
em qualquer repositório com território, conduzido ou não. Chaves aceitas:

| Chave | Valor | Para quê |
|---|---|---|
| `sem_probat` | `sim` ou `nao` | Dispensa os testes PROBAT nas demandas deste dev. |
| `ambientes_proprios` | Nomes separados por vírgula, com letras, dígitos, `_`, `.` e `-` | Ambientes em que compilar e publicar não pedem autorização a cada vez. |

`gravar` imprime `gravado: <chave>`; `ler` imprime o valor.

## Saídas do `territorio.cjs`

| Exit | Quando |
|---|---|
| 0 | Bloco impresso, ou `sem territorio`. |
| 1 | Uso errado (subcomando diferente de `estagio` e `local`, estágio faltando, `--chave` ou `--valor` faltando) ou chave local desconhecida. |
| 2 | Contrato violado pelo território que casa com o repositório (manifesto ilegível ou `versao_contrato` diferente de 0; plugin inválido que não casa só gera aviso), apontamento para território inexistente, config local ilegível, agente obrigatório indisponível. No `local`, também valor fora do formato e repositório sem território. |
| 3 | Variável de comando sem valor no config local. No `local ler`, chave nunca respondida; no `local gravar`, falha ao gravar. |

Com `--json`, o script imprime uma linha
`{"territorio":"<nome>"|null,"itens":[{"classe","id","obrigatorio","disponivel"}]}` com `classe`
em `agente` (id = `tipo`), `mcp` (id = `tool`), `skill` (id = o texto da skill, sempre
`obrigatorio: false`) e `comando` (id = `id`). Não resolve variáveis nem falha por item
indisponível ou variável faltando; só valem os exits 1 e 2 da descoberta. Sem território,
`territorio` é `null` e `itens` é vazio. Agente e comando que declaram `extensoes` a repassam no
item. Em repositório conduzido vem também a chave `conducao`, com `escritor`,
`extensoes_exclusivas` e `referencia`; fora dele a chave não existe. É a interface que o
`estado.cjs` lê.

## Evidência no `marcar` (D9)

Ao fechar um estágio com `node scripts/estado.cjs marcar`, o `estado.cjs` consulta o mapa do
estágio correspondente (`design` lê `brainstorm`; `executar`, `revisar` e `verificar` leem o
próprio nome) e confere o campo `territorio` do `--json` do `marcar`:

```json
"territorio": {
  "agentes":  [{ "tipo": "<plugin>:<agente>" }],
  "mcp":      [{ "tool": "<tool>" }],
  "comandos": [{ "id": "<id>", "comando": "<comando>", "saida": "<saida>", "exit": 0 }]
}
```

- Item **obrigatório** (agente, mcp ou comando) sem evidência: **recusa com exit 2** e a mensagem
  `RECUSADO: item obrigatorio do territorio sem evidencia: <ids>`. Evidência de agente é o `tipo`,
  de mcp é a `tool`; de comando exige `id`, `comando` e `saida` não vazios e `exit` numérico.
- Item com `extensoes` só entra na conta quando a demanda traz arquivo com uma delas. Se a lista de
  arquivos da demanda não puder ser lida, o item é cobrado.
- Item opcional sem evidência: só uma linha `aviso:` no stderr, exit 0.
- Skills do território não entram na exigência.
- `territorio.cjs` saindo 2 (contrato violado) recusa o `marcar` com `RECUSADO: territorio invalido`.
- O campo `territorio` fica gravado no JSON de estado do estágio, como qualquer outro campo do
  `--json`.
- Sem território no repositório, ou sem o `territorio.cjs` ao lado do `estado.cjs`, o `marcar`
  se comporta como antes.

## Aceite

O contrato só se considera aceito por comportamento, não por suíte verde: o benchmark já pegou
uma promessa de integração que não mudava nada (D11).

**Protocolo (3ª rodada do benchmark, em chamado novo).** Duas execuções do mesmo chamado, com o
plugin de território e o rainforest habilitados nas duas: braço **com mapa** (território real com
`territorio.json` publicado) e braço **sem mapa** (mesmo repositório, sem o manifesto). Mesmo
modelo, mesma entrada, N igual nos dois braços, júri cego dos resultados.

Três critérios, todos exigidos:

1. **Despacho:** todo agente declarado nos estágios percorridos aparece despachado no transcript
   do braço com mapa (conta por `tipo`; o critério é 100% dos declarados, contra zero despachos
   observados sem mapa nas rodadas 1 e 2).
2. **Qualidade:** a nota do júri cego no braço com mapa **não cai** em relação ao braço sem
   mapa (média com mapa >= média sem mapa).
3. **Custo:** o custo total do braço com mapa é **<= +30%** do braço sem mapa.

Falhar em qualquer um reprova o aceite.

## Onde mora o mapa real

O mapa do território real (agentes, tools, comandos e variáveis dele) mora **no repositório do
plugin desse território**, nunca neste (D13). Isso inclui o bloco `conducao`: sem mapa instalado que
o declare, nenhum repositório é conduzido. Aqui ficam só este contrato, os scripts, as skills
ligadas e os dois territórios de teste. O aceite acima roda quando os dois
existirem.
