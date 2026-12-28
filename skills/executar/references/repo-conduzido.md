# Repositório conduzido: o rainforest no trilho de um plugin de domínio

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não leu os gates nem o fechamento. Seções na ordem; cada item é o começo da seção, sem a marcação:

- Quando vale
- Papéis
- Respostas permanentes do dev
- Brainstorm
- Plano
- Executar
- Gates
- Revisar e verificar
- Fechar
<!-- /indice -->

## Quando vale

`node scripts/territorio.cjs estagio executar` imprime `conducao: rainforest`. Sem essa linha, nada daqui se aplica. Depois do `iniciar`, quem responde é o campo `conducao` do estado, não o mapa.

Isto **soma** ao `SKILL.md` de cada estágio, não o troca: o `exigir` de abertura e os campos que o `marcar` cobra no `--json` continuam os de lá. `scripts/` é a pasta do plugin, que o repositório do time não tem: rode com o caminho completo, `node <plugin>/scripts/...`, de dentro do worktree da demanda.

O time lê quatro coisas no git, na pasta do cliente: `docs/plans/<slug>-design.md`, `<slug>-plan.md`, `<slug>.gates.json` e `<slug>-evidencias/`. O resto (`docs/rainforest/`) é local e o `iniciar` o põe no `info/exclude`. Caminho exato de cada um:

```
node scripts/pastas-docs.cjs caminho --tipo design|planos|plano-time|gates|evidencias --slug <slug>
```

O dev para duas vezes por demanda: aprova o design e dá a conferência final (`verify`). Compilar, publicar e testar nos ambientes próprios não pedem licença. Fora isso, só falta de insumo (`blocked`) ou ambiente que não é dele.

## Papéis

| Quem | Faz |
|---|---|
| sessão com o rainforest | planeja, despacha, integra, grava gate, abre o PR |
| `conducao.escritor` do mapa (`protheus:protheus-implementer`) | escreve os arquivos das extensões exclusivas; nenhum hook barra outro agente, então confira no despacho |
| `protheus:protheus-reviewer` | confere todo diff ADVPL antes de compilar |
| `rainforest-mind:executor`, `tester` | o resto do código (Python, JS, Dart) |
| `rainforest-mind:revisor` | compara com design e plano e dá o `VEREDITO` |

`protheus-spec-reviewer` e `protheus:writer` ficam de fora. Todo despacho leva `model` explícito, `sonnet` ou `haiku`: sem ele, ou com `fork`, o hook do plugin nega.

## Respostas permanentes do dev

Moram na máquina dele, nunca no mapa, que é compartilhado. `ler` sai 3 quando a pergunta nunca foi respondida: pergunte uma vez e grave.

```
node scripts/territorio.cjs local ler --chave sem_probat
node scripts/territorio.cjs local gravar --chave sem_probat --valor sim
node scripts/territorio.cjs local gravar --chave ambientes_proprios --valor <AMB1>,<AMB2>
```

## Brainstorm

O `iniciar` recusa na branch padrão: crie o worktree antes e entre nele.

```
git worktree add .claude/worktrees/<slug> -b fluxo/<slug> origin/main
node scripts/estado.cjs iniciar --slug <AAAA-MM-DD-tema> --titulo "<título>" --pasta <cliente>
```

Demanda que começou em outra máquina: na branch dela, o mesmo `iniciar` recria o estado e preserva o `.gates.json`. O design aprovado no git continua valendo, sem frase nova do dev. A varredura e o plano de máquina são locais e se refazem. Os gates de máquina e o `verify` também se gravam de novo: o `fechar` recusa os que vieram de outra máquina.

Mais de um `docs/plans` no repositório sem `--pasta` é recusa, com a lista. O design sai no formato do time, no caminho de `--tipo design`:

```markdown
# <título>

## Objetivo

## Decisões

| # | Ponto | Decisão | Quem |
|---|---|---|---|
| D1 | <ponto> | <decisão>. Descartado: <alternativa> | <quem> |

## 4.1 — Visão geral
## 4.2 — Estrutura de funções
## 4.3 — Acesso a dados
## 4.4 — Tratamento de erros
## 4.5 — Checklist de conformidade
## 4.6 — Premissas e aceites registrados

## Fora do escopo
```

A varredura continua obrigatória, mas só no arquivo local (`docs/rainforest/varredura/<slug>.txt`, gravado pelo `varrer.cjs`): o design não a cita. Primeira parada: com o "ok" do dev, o `marcar` leva a frase dele e a decisão principal, e grava o gate `design`:

```
node scripts/estado.cjs marcar --slug <slug> --estagio design --status aprovado --json '{"doc":"<caminho do design>","ok":"<frase do dev>","decisao":{"escolha":"<o que>","alternativa_descartada":"<o quê>","motivo":"<por quê>","quem":"<dev>"}}'
```

## Plano

O plano de máquina (`--tipo planos`) é a fonte e leva, antes do primeiro `##`, as linhas `Design:`, `Módulo:` e `Regressão:`. Tarefa ADVPL declara `mutacao: n/a` com motivo. O critério dela é o harness vermelho com o fonte da base e verde com a correção. O `-plan.md` do time é gerado, nunca escrito, e vem antes do `marcar`, que grava o gate `plan`:

```
node scripts/plano-time.cjs gerar --slug <slug>
node scripts/estado.cjs marcar --slug <slug> --estagio plano --status ok --json '{"arquivo":"<plano de máquina>","tarefas":<N>,"paralelas":[]}'
```

Colega editou o `-plan.md`: o `marcar` e o `fechar` recusam. Leve a mudança ao plano de máquina e gere de novo com `--sobrescrever`.

## Executar

**Teste antes do despacho.** O `protheus-implementer` devolve BLOCKED se o briefing não disser qual é o teste nem apontar a dispensa, e ele a lê no `.gates.json` versionado. Há teste por REST: o briefing dá o comando dele, e `tests_unit` só entra como `ok` depois que passar. Não há, e `sem_probat` vale `sim`: grave a dispensa e faça o commit antes de despachar:

```
node scripts/gates-time.cjs gravar --slug <slug> --gate tests_unit --status dispensado
```

**Briefing do escritor.** O worktree isolado dele não tem `docs/rainforest/`. O briefing leva:

- a tarefa inteira do plano de máquina colada, nunca o caminho dela;
- os caminhos versionados do design e do `-plan.md`, já commitados;
- `model` explícito, `isolation: "worktree"` e o preparo de base da regra 11;
- uma linha de teste: `Teste: <comando do harness>. Não crie fonte PROBAT` ou `Testes dispensados: ver tests_unit em <gates.json>. Não crie fonte PROBAT`;
- `Não compile: a compilação vem depois da revisão do código`.

**Ordem por diff ADVPL**: integrar, `lint`, `protheus-reviewer`, `ambiente`, compilar, harness. O `protheus-reviewer` só lê arquivo: o briefing dele leva os caminhos absolutos no worktree do fluxo e o `git diff` colado. Achado crítico volta ao escritor em despacho novo, e o parecer que vale é o do diff final.

**Prova da correção**: rode o harness com o fonte da base compilado (vermelho), compile a correção e rode de novo (verde). Guarde as duas saídas.

**Compilar só depois de o ambiente sair 0:**

```
node scripts/gates-time.cjs ambiente --slug <slug> --nome <AMBIENTE>
node scripts/gates-time.cjs autorizar --slug <slug> --ambiente <AMBIENTE> --ok '<frase do dev>'
```

O primeiro sai 0 para ambiente próprio ou já autorizado e 2 para os demais: aí é ambiente de cliente. Peça o ok, rode o segundo e siga; o ok vale até o fim da demanda.

O `marcar ok` declara os agentes que o mapa exige: `"territorio":{"agentes":[{"tipo":"protheus:protheus-implementer"},{"tipo":"protheus:protheus-reviewer"}]}`. Demanda sem arquivo de extensão exclusiva não os declara.

## Gates

O `.gates.json` só se grava por `gates-time.cjs`: ele valida com o validador do plugin e não troca o arquivo se reprovar. Forma: `node scripts/gates-time.cjs gravar --slug <slug> --gate <gate> --status <status> [...]`. Cada gate tem o cenário que o produz:

| Gate e status | Quando | Resto da linha |
|---|---|---|
| `design`, `plan`, `spec_review` | o `marcar` de `design`, `plano` e `revisar` grava | nenhum comando à parte |
| `lint` `ok` | `advpls appre` saiu 0 nos fontes | `--json '{"comando":"<comando>","exit":0}'` |
| `code_review` `ok` | parecer do `protheus-reviewer` sem crítico | `--json '{"agente":"protheus:protheus-reviewer"}'` |
| `ambiente` `ok` | AppServer interno do dev | `--json '{"tipo":"cliente","url":"<url>","justificativa":"ambiente interno de desenvolvimento da equipe"}'` |
| `ambiente` `ok` | AppServer do cliente, já autorizado | `--json '{"tipo":"cliente","url":"<url>","justificativa":"<quem autorizou e por quê>"}'` |
| `ambiente` `ok` | pilha em Docker | `--json '{"tipo":"sandbox","stack":"<pilha>"}'` |
| `compile` `ok` | `advpls cli` saiu 0 e o log foi lido | `--ambiente <AMBIENTE> --json '{"comando":"<comando>","exit":0}'` |
| `tests_unit` `ok` | teste por REST passou | `--json '{"evidencia":"<caminho>"}'` |
| `tests_unit` `dispensado` | `sem_probat` vale `sim` | sem `--json` |
| `deploy` `ok` | artefato conferido no ambiente | `--ambiente <AMBIENTE> --json '{"validated":true}'`; `patch` é opcional |
| `qa_e2e` `ok` | teste no navegador passou | `--json '{"url":"<url>"}'` |
| `evidence` `ok` | todo passo com print em `<slug>-evidencias/` | `--json '{"url":"<url>","steps_without_print":0}'` |
| `verify` `aprovado` | segunda parada: o dev conferiu | `--ok '<frase do dev>'` |
| `blocked` `aberto` | falta acesso, credencial ou URL | `--json '{"waiting_input":"<o que falta>"}'` |
| `blocked` `limpo` | o insumo chegou | sem `--json` |

Demanda sem ADVPL não grava `lint`, `compile` nem `code_review`. Não grave status sem o cenário: exit 2 é recusa por regra e 3 é falta de ambiente (validador, Python, `jsonschema`) ou de resposta do dev. Nos dois casos nada foi gravado, e nada se instala sem perguntar.

**Evidência sem credencial.** `Authorization`, senha e token saem mascarados (`***`), e o script do teste lê a credencial de fora do repositório. O gravador recusa senha, token, cookie e `Authorization` nas formas comuns. Ele não lê imagem nem formato próprio de ferramenta (HAR, `curl -v`, tabela do PowerShell, Postman): olhe cada print e cada arquivo desses antes do commit. Demanda sem tela ainda precisa de um print: abra no navegador a requisição e a resposta reais do harness e fotografe.

## Revisar e verificar

O briefing do `revisor` leva a linha `Slug: <slug>` e pede o `VEREDITO:` no fim; sem elas o veredito não é gravado. Ele recebe o diff, o design e o `-plan.md`. O plano de máquina vai colado. Aprovado, o `marcar --estagio revisar` grava `spec_review`. Durante a revisão nada mais é gravado.

`deploy`, `qa_e2e`, `evidence` e `verify` entram depois, e commit só desses arquivos do slug não reabre o ciclo. Conserto em fonte reabre: `reabrir` e `reprovado` tiram do `.gates.json` o `verify` e os gates de máquina (ficam `design`, `plan`, `ambiente` e a dispensa de `tests_unit`), e cada um se grava de novo sobre o código novo, com nova frase do dev no `verify`. Mesmo sem `reabrir`, o `fechar` recusa gate de máquina ou `verify` gravado antes do último commit de código: faça o commit do código primeiro e grave o gate depois. Com ADVPL no diff, o `marcar --estagio verificar` leva também o lint do mapa: `"territorio":{"comandos":[{"id":"lint","comando":"<comando>","saida":"<saída>","exit":0}]}`.

## Fechar

1. Peça a conferência final, grave `verify`, faça o commit e confira:

```
node scripts/gates-time.cjs conferir --slug <slug> --pronto
```

2. Abra o PR com `git push -u origin <branch>`, na forma do estágio `fechar`. O diff só pode ter código, design, `-plan.md`, `.gates.json` e evidências.
3. Com o PR mergeado e o estágio `fechar` em `ok`, copie o rastro local para o checkout principal. **Só remova o worktree se o `copiar` saiu 0**: arquivo ignorado some com ele. Exit 2 por destino diferente nomeia o arquivo: compare os dois, junte ou renomeie, e copie de novo. O `copiar` só leva o rastro do slug: veja antes, com `git status --short --untracked-files=all --ignored`, se há outro arquivo ignorado seu. Rode o `remove` do checkout principal; de dentro do worktree ele falha no Windows.

```
node scripts/rastro-local.cjs copiar --slug <slug>
git worktree remove <caminho>
```
