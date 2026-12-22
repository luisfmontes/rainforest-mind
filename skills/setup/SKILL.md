---
name: setup
description: Carregue na primeira vez que o rainforest roda numa máquina — conduz a entrevista guiada que monta a pasta de dados e decide o que fica ligado — ou quando o usuário quiser mudar uma peça, por projeto ou para tudo. Também quando o `/saude` acusar que a pasta de dados não existe ou é a do plugin.
argument-hint: '[vazio conduz a entrevista ou mostra o estado; ou "desliga o gate de staging aqui"]'
---

# Setup

Na primeira vez, o setup é uma **entrevista**: uma pergunta por vez, só o que é decisão
de quem instala, com opções tiradas da máquina dele, e **nada gravado até ele ver o
diff**. Depois disso, é o estado mais "mudar uma parte". **Idempotente**: rodar de novo
não recomeça nada.

Quem faz o trabalho é `node scripts/setup.cjs` — ele detecta, valida e grava. Esta skill
só conversa, e **para nos pontos em que a decisão é dele**.

## Primeira vez ou de novo?

```
node scripts/setup.cjs --plano-entrevista
```

Não escreve nada. Devolve um JSON com `primeira_vez`, os `passos` na ordem da entrevista
(cada chave com valor atual, origem, `detectado` e `perguntar`), as `fixas` (o que não
vira pergunta) e as `sugestoes` de projeto.

- **`primeira_vez: true`** — pasta de dados ausente, vazia (sem `FOCO.md`) ou com
  `nivel: plugin`: conduza a entrevista abaixo. Se for `nivel: plugin`, diga com estas
  palavras: o foco e as ideias que aparecem na abertura são **de quem publicou o
  plugin**, não dele — é dado de outra pessoa entrando na sessão.
- **`primeira_vez: false`** — o setup já foi feito. Pergunte com `AskUserQuestion`:
  **"Mudar uma parte"** (recomendada) ou **"Refazer a entrevista"**. Quem já configurou
  não atravessa a entrevista para trocar uma chave.

Para o ritmo de cada passo e o fechamento da entrevista, leia `skills/setup/references/entrevista.md`.

## Ordem da entrevista

### dados — pasta de dados

Diga onde a pasta de dados vai morar (`~/.rainforest/` quando não há outra) e o que ela
guarda: o foco, as ideias, os projetos e a configuração dele. Não é pergunta, é aviso: a
pasta nasce no fim, com o resto, pelo próprio `--aplicar`.

### idioma — idioma das respostas

Sugira o idioma em que ele está escrevendo para você agora. Nunca copie texto da
CLAUDE.md nem da memória dele para inferir nada: só a língua da conversa.

### projetos — os repositórios dele

Ofereça as `sugestoes.projetos` (pastas onde ele já trabalhou com o Claude Code, que
existem e são repositório git) como `multiSelect`, com o slug sugerido de cada uma. Ele
marca os que quer registrar e pode corrigir o slug. O slug é o vocabulário do campo
`projeto` das ideias: **um slug por repositório**.

### ferramentas — o que depende de programa instalado

As chaves do grupo `ferramentas` com `perguntar: true`: pontes (Codex, Gemini, Claude sem
o plugin), conselho com Codex ou Gemini, transferência e revisão pelo Codex, integrações
(WhatsApp, Sabiá) e vigias. Agrupe por ferramenta — "você usa o Codex aqui?" cobre
`ponte-codex`, `conselho-codex` e `transfer-codex` — e diga em uma linha o que cada uma
faz ligada. **`gate-review-codex` é pergunta própria**, nunca carona no "uso o Codex":
ligada, ela barra o fim do turno quando o Codex falha (falha fechada), e gate que bloqueia
se liga com a palavra dele sobre o bloqueio, não sobre a ferramenta. Vigias: a geral liga
as rondas; as cinco `vigia-*` vêm ligadas e servem para calar uma ronda só.

### fechar — como o fluxo termina

`fechar-mergear` (o fluxo mergeia o PR depois do CI verde, ou para no PR aberto) e
`executar-autonomo` (do plano aprovado ao merge sem perguntar entre estágios). As duas
vêm desligadas; diga o que muda em cada lado.

### estrategia — as frentes dele (opcional)

"Quer declarar suas frentes agora?" — com opção clara de **pular**. Quem está começando
raramente tem; pergunta obrigatória vira resposta inventada. Com resposta, ela vira o
`ESTRATEGIA.md`, que só nasce se ainda não existir.

### foco — o primeiro foco

Pergunte primeiro se ele liga o foco. Com ele desligado, o foco declarado não
entra na abertura da sessão. Sim → `"foco": true` nas `chaves` do payload. Não
→ não grave nada. Em ambos os casos siga com o resto do grupo, inclusive a
pergunta abaixo.

Pergunte em que ele está trabalhando agora. **Não grave**: o dono do `FOCO.md` é o
`/foco`. Guarde o texto e, depois do `--aplicar`, rode `/foco <texto>`. Sem foco
declarado o radar de escopo não tem contra o que medir.

## Chaves

A coluna **Grupo** diz em que passo da entrevista a chave vira pergunta; `—` é chave fixa
(fica no padrão, aparece no resumo e muda só por "mudar uma parte"). O
`node scripts/conferir-setup.cjs` confere que o conjunto de chaves desta tabela é o do
catálogo de `hooks/lib/config.cjs` — chave nova sem linha aqui reprova — e que a ordem
dos passos acima é a do catálogo. A coluna **Grupo** e a descrição são escritas à mão:
o grupo que vale é o do campo `entrevista` no catálogo.

| Chave | Grupo | O que ela faz |
|---|---|---|
| `gate-worktree` | — | barra escrita de subagente fora de worktree isolado |
| `gate-staging` | — | barra `git add -A` e `git commit -a` |
| `gate-publicacao` | — | barra escrita de dados sensíveis em arquivo rastreado |
| `gate-repo-alheio` | — | barra escrita cujo destino está dentro de outro repositório git |
| `gate-git-verificacao` | — | barra pulo de verificação no git (`--no-verify`, `-n` em commit, `--no-gpg-sign`) |
| `gate-fechar-issue` | — | barra `gh issue close` direto, palavra-chave falsa e `gh pr`/`gh issue` de escrita sem evidência |
| `gate-issue-no-pr` | — | barra `gh issue create` cujo corpo cita código que a branch em curso já muda (o erro se corrige na branch, sem Issue) |
| `gate-merge-auto` | — | barra `gh pr merge --auto`, que sem check obrigatório mergeia sem esperar o CI |
| `gate-agente-em-voo` | — | barra sessão quando há agente em voo que morreu |
| `gate-turno-prometido` | — | barra turno que promete despacho ou espera de máquina sem concretizar, ou que pede licença para seguir com `executar-autonomo` ligada |
| `aviso-termo-recusado` | — | avisa o modelo, uma vez por turno, quando o texto reaparece com termo que o Luís já recusou (`hooks/termos-recusados.json`) |
| `gate-pergunta-memoria` | — | barra uma vez o turno com `Q<n>` que a memória do projeto já responde, e aponta sessões vivas de outros repos |
| `gate-verificador-staged` | — | barra commit quando o `verificador-staged` do config reprova o staged |
| `contrato-veredito` | — | grava o veredito de uma linha do revisor em SubagentStop |
| `contrato-relato-executor` | — | devolve a vez ao executor de fluxo que termina sem a linha `ENTREGA:` em SubagentStop |
| `agente-folha` | — | a portaria nega Agent vindo de dentro de subagente |
| `busca-na-raiz` | — | nega `find` a partir da raiz do disco dentro de subagente |
| `bateria-sem-timeout` | — | nega bateria sem timeout explícito dentro de subagente |
| `subagente-sem-gh` | — | nega `gh` de escrita dentro de subagente |
| `subagente-sem-instalar` | — | nega instalação de pacotes e desligamento de gate dentro de subagente |
| `matar-por-nome` | — | barra matar processo por nome; mata-se pelo PID |
| `aviso-fluxo` | — | bloqueia edição e despacho que escreve, e avisa código novo deixado pelo shell, sem fluxo aberto nem `leve`, quando o repo tem fluxo |
| `aviso-duplicata` | — | avisa, na edição, função ou classe que já está definida em outro arquivo rastreado (reusar antes de duplicar) |
| `fluxo` | — | os sete estágios (brainstorm → plano → … → fechar) |
| `vigias` | ferramentas | as rondas headless agendadas (exigem PowerShell, `claude.exe` e destino de envio) |
| `foco` | foco | o foco na abertura: radar de escopo, jornada e janelas paralelas (regras 3, 8 e 17); nasce desligado |
| `vigia-batedor-repos` | ferramentas | ronda batedor-repos; só roda com `vigias` também ligado |
| `vigia-jardineiro-ideias` | ferramentas | ronda jardineiro-ideias; só roda com `vigias` também ligado |
| `vigia-revisao-bimestral` | ferramentas | ronda revisao-bimestral; só roda com `vigias` também ligado |
| `vigia-sentinela-foco` | ferramentas | ronda sentinela-foco; só roda com `vigias` e `foco` ligados |
| `vigia-tickets` | ferramentas | ronda vigia-tickets; só roda com `vigias` também ligado |
| `ponte-claude` | ferramentas | gera CLAUDE.md para Claude Code sem o plugin (regras sem as travas) |
| `ponte-codex` | ferramentas | gera AGENTS.md para o Codex |
| `ponte-gemini` | ferramentas | gera GEMINI.md para o Gemini CLI |
| `branch-forcar` | — | usa `git branch -D` (apaga sem conferir merge) em vez de `-d` |
| `conselho-codex` | ferramentas | Codex participa do conselho como membro externo (exige `codex`) |
| `conselho-gemini` | ferramentas | Gemini participa do conselho como membro externo (exige `GEMINI_API_KEY`) |
| `principal-livre` | — | libera `estado.cjs iniciar` no checkout principal fora da branch padrão |
| `poda` | — | passthrough de proxy medido: escreve `metricas.jsonl` e `contexto.json` |
| `integracao-whatsapp-mcp` | ferramentas | MCP para a bridge WhatsApp local |
| `integracao-sabia` | ferramentas | Sabiá: transcrição local de reunião com diarização |
| `visibilidade-repo` | — | declara o repositório privado quando o `gh` não o enxerga |
| `idioma` | idioma | idioma preferido para respostas na compactação |
| `pastas` | — | pastas de mapas/design/planos quando o repo já usa outras |
| `saude-ignorar-config-dirs` | — | padrões de nome de config dir que o `/saude` não compara (`*` curinga); nulo = `*bench*` e `*.aposentada` |
| `codex-modelo-haiku` | — | modelo do Codex para agente `haiku` (vazio = `~/.codex/config.toml`) |
| `codex-modelo-sonnet` | — | modelo do Codex para agente `sonnet` (vazio = `~/.codex/config.toml`) |
| `codex-modelo-opus` | — | modelo do Codex para agente `opus` (vazio = `~/.codex/config.toml`) |
| `transfer-codex` | ferramentas | transfere a sessão para uma thread Codex, sob demanda |
| `gate-review-codex` | ferramentas | o revisor em Codex revisa a última resposta no Stop; falha fechada |
| `contexto-alto-tokens` | — | tokens de contexto a partir dos quais o `exigir` avisa na fronteira de estágio; padrão 310000, `0` desliga |
| `orquestrador-chamadas` | — | chamadas seguidas ao modelo sem despachar agente a partir das quais a janela principal é avisada e barrada uma vez; padrão 10, `0` desliga os dois |
| `orquestrador-contexto-tokens` | — | tokens de contexto a partir dos quais o aviso e a trava valem; padrão 120000, `0` desliga os dois |
| `orquestrador-trava` | — | recusa uma vez o comando de terminal da janela principal que passou dessas chamadas sem despachar agente; desligada, sobra só o aviso |
| `fechar-mergear` | fechar | o `fechar` mergeia o PR (squash) depois do CI verde; desligada, para no PR aberto |
| `executar-autonomo` | fechar | do plano ok ao merge, decide sem perguntar e registra com `estado.cjs decidir` |

Para mudar uma parte, a portaria de subagente e o que este setup não faz, leia `skills/setup/references/manutencao.md`.

## Ao ser chamada por /rainforest-mind:setup

Conduza o argumento recebido — ou, se vazio, comece pela pergunta
"primeira vez ou de novo?" desta skill.

Comece **sempre** por `node scripts/setup.cjs --plano-entrevista`, que não escreve
nada. Com `primeira_vez: true`, a skill conduz a entrevista: uma pergunta por vez, e
tudo gravado de uma vez no fim, por `--aplicar`, depois de ele ver o `--ensaio`. Com
`primeira_vez: false`, mostre o estado (`node scripts/setup.cjs`, que diz o que está
ligado e **de onde veio cada valor**) e mude só a parte que ele pedir.

Dois pontos param e esperam a palavra dele, e não são formalidade:

- **`nivel: plugin`** na pasta de dados significa que o foco e as ideias que
  aparecem na abertura são **de quem publicou o plugin**, não dele. Diga assim.
- **`--escopo projeto`** grava dentro do repositório e pode acabar no commit de
  outra pessoa. A pergunta é "só aqui ou em tudo?", e o padrão é `usuario`.

**Caminho de projeto também é setup.** A seção `PROJETOS` do estado mostra o
vocabulário de slugs (`slug -> pasta`), que é o que vai no campo `projeto` das
ideias e o que o `semear` usa para traduzir pasta em slug:

```
node scripts/setup.cjs --projeto <slug> --caminho <dir> [--apelido a,b]
node scripts/setup.cjs --remover-projeto <slug>
```

Duas coisas que o estado já denuncia e você deve ler em voz alta quando
aparecerem: caminho marcado **`<- NAO EXISTE nesta maquina`** (o `semear` nunca
vai casar aquela pasta com o slug, e o erro é silencioso), e **um slug por
repositório** — frente, cliente ou branch dentro do repo vão no `projeto_nota`,
não em slug novo.

**As pontes também são setup.** A seção `PONTES` diz quais agentes recebem as
regras deste plugin (`ponte-claude`, `ponte-codex`, `ponte-gemini`, todas
desligadas por padrão) — e é o que o `/ponte` usa como alvo quando ninguém passa
`--agente`. O que o `/setup` **não** guarda, de propósito: em quais repositórios a
ponte já foi gerada. Isso é estado que envelhece sem ninguém conferir, e o arquivo
no repo (com o marcador `rainforest-mind:inicio`) é a fonte da verdade.

**Os vigias nascem desligados.** As rondas exigem PowerShell agendado, um
`claude.exe` no caminho e um destino de envio configurado; quem não tem isso não
deve descobrir por erro em tarefa agendada. Ligar é escolha dele:
`--ligar vigias`. Com a chave desligada o `run-vigia.ps1` sai limpo (exit 0) e
**não** escreve em `vigias/ERROS.md`. Cada ronda tem também a chave dela
(`vigia-batedor-repos`, `vigia-jardineiro-ideias`, `vigia-revisao-bimestral`,
`vigia-sentinela-foco`, `vigia-tickets`), ligada por padrão: desligar uma cala só
aquela ronda, com a mesma saída limpa.

O que criar de automação neste projeto é outra pergunta e tem dono oficial: a
skill `claude-automation-recommender`, do plugin `claude-code-setup`. Aponte
para ela em vez de opinar.
