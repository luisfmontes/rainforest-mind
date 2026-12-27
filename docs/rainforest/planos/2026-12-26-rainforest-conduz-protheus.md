# Plano: o rainforest conduz repositório Protheus

Design: `docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md`

teto-despachos: 45

## O que não pode quebrar

- Repositório sem mapa com `conducao` se comporta como hoje, inclusive o de trilho protheus: mesmos exits e mesmas mensagens.
- Fluxo aberto antes desta entrega, sem o campo `conducao` no estado, segue lendo design e plano nos caminhos de hoje, mesmo depois de o mapa ligar o repositório.
- As caixas de bateria que copiam só `estado.cjs`, `caminho-leve.cjs` ou `pastas-docs.cjs` continuam rodando: lib nova entra por `require` tardio, condicionado a `fs.existsSync`, como a das checagens baratas em `scripts/estado.cjs`.
- Nenhum nome de cliente, caminho de máquina ou texto do plugin `protheus` (validador, esquema, mapa real) entra neste repositório, que é público. As baterias usam um validador de mentira escrito aqui, só com a biblioteca padrão do Python.
- O `territorio.cjs estagio` mantém a saída e os exits de hoje para mapa sem `conducao`.

## Regras comuns a todas as tarefas

Esta seção e a de cima vão coladas no briefing de cada tarefa, junto com o texto dela.

- "Conduzido" tem uma definição só: `conducaoDe(gitTop)` da tarefa 1. Hook e `iniciar` perguntam a ela. Depois do `iniciar`, script pergunta ao ESTADO (campo `conducao`), nunca ao mapa.
- Forma do campo no estado: `conducao: { "territorio": "<nome>", "pasta": "<pasta do cliente, '' quando é a raiz>", "branch": "<branch>", "docs": "gates-v2" }`.
- Arquivos do time, relativos à raiz do repositório, com `<base>` = `docs/plans` quando `pasta` é vazia e `<pasta>/docs/plans` quando não é: `<base>/<slug>-design.md`, `<base>/<slug>-plan.md`, `<base>/<slug>.gates.json`, `<base>/<slug>-evidencias/`. Tudo o mais fica em `docs/rainforest/`.
- Linha citada em `de:` de código que ainda não existe é a forma da expressão a escrever. Nenhum caso de teste lê o texto do fonte.
- Toda bateria nova cria o repositório de mentira numa pasta temporária própria, aponta `CLAUDE_CONFIG_DIR`, `USERPROFILE` e `HOME` para dentro dela e apaga tudo ao sair. Nenhuma lê a config real da máquina.

## Tarefas

### 1. Lib de território e o predicado de condução [tipo: implementar]
atende: D1, D2, D3
arquivos: `hooks/lib/territorio.cjs`, `hooks/lib/conducao.cjs`, `scripts/territorio.cjs`, `hooks/testa-conducao.cjs`, `test/fixtures/territorio/conduzido/territorio.json`, `scripts/testa-territorio.sh`, `scripts/testa-estado-territorio.sh`, `hooks/testa-glossario-prompt.cjs`
depende de: nenhuma
busca:
- repo | rg "installed_plugins.json" hooks scripts | a leitura do registro com o mapa só existe em `territorio.cjs`; ela muda de lugar, não se duplica
- catalogo | listar --raiz scripts | reaproveito resolver de scripts/territorio.cjs:171
desfecho: estender
mutacao:
  arquivo: `hooks/lib/conducao.cjs`
  de: `if (!temTrilhoProtheus(gitTop)) return null;`
  para: `if (false) return null;`
  bateria: `node hooks/testa-conducao.cjs`
  fixture: `testa-conducao.cjs, caso "repo sem gates.json nao e conduzido, mesmo com mapa que casa"`
prova: `node hooks/testa-conducao.cjs`
pronto quando: com um repositório git cuja pasta `cliente-a/docs/plans` tem um `.gates.json`, um `.prw` e um plugin instalado com `territorio.json` que declara `conducao`, `conducaoDe(gitTop)` devolve `{ estado, docs, extensoes_exclusivas, escritor, nome, raizPlugin }`, e devolve `null` em cada caso abaixo — provado por `node hooks/testa-conducao.cjs` imprimindo `0 falha(s)` e saindo 0.

O que fazer:
- Mover para `hooks/lib/territorio.cjs`, sem mudar comportamento, `configDir`, `desabilitados`, `lerRegistro`, `pluginsDisponiveis`, `validarForma`, `descobrirCandidatos`, `temExtensao`, `detecta`, `lerApontamento` e `resolver`; `scripts/territorio.cjs` passa a importá-las. As três baterias que copiam o script para caixa passam a copiar a lib.
- `validarForma` valida `conducao` quando presente: objeto com `estado: "local"`, `docs: "gates-v2"`, `extensoes_exclusivas` lista não vazia de textos que começam com ponto, `escritor` no formato `<plugin>:<agente>`. Malformada invalida só a condução: o mapa segue valendo sem ela, com `aviso:` no stderr.
- `conducaoDe(gitTop, { gravando } = {})` faz nesta ordem: `temTrilhoProtheus(gitTop)` (algum `.gates.json` em `docs/plans` da raiz ou de uma pasta do primeiro nível); registro com algum plugin que tenha `territorio.json`; config `fluxo` diferente de `false`; apontamento; negativo guardado; varredura por extensão.
- O negativo da varredura fica em `<git common dir>/rainforest-conducao.json` por 24 h, com chave que inclui topo do worktree, caminho e `version` do plugin. `gravando` com arquivo de extensão exclusiva apaga o negativo e responde sem varrer. Positivo não se guarda.
- Erro de leitura em qualquer passo devolve `null`; nunca lança.

Casos: sem `.gates.json`; sem plugin com mapa; mapa sem `conducao`; mapa ilegível; `conducao` malformada (avisa); `fluxo: false`; plugin desabilitado; apontamento para outro território; repositório que já tem `docs/rainforest/estado/` e segue conduzido; negativo guardado reaproveitado; negativo de 25 h ignorado; negativo apagado por `gravando` de `.prw`; repositório sem `.gates.json` com `CLAUDE_CONFIG_DIR` apontando para um arquivo em vez de pasta (a checagem barata vem primeiro e nada é lido dali).

### 2. Caminhos dos documentos seguem o estado conduzido [tipo: implementar]
atende: D7, D9, D11
arquivos: `hooks/lib/pastas-docs.cjs`, `scripts/pastas-docs.cjs`, `scripts/testa-pastas-conducao.sh`
depende de: nenhuma
busca:
- repo | rg "caminhoDoc" scripts hooks | todo leitor já passa por essa função com a raiz, então a mudança fica num lugar só
- catalogo | listar --raiz hooks/lib | reaproveito caminhoDoc de hooks/lib/pastas-docs.cjs:45
desfecho: estender
mutacao:
  arquivo: `hooks/lib/pastas-docs.cjs`
  de: `const conducao = conducaoDoEstado(raiz, slug);`
  para: `const conducao = null;`
  bateria: `bash scripts/testa-pastas-conducao.sh`
  fixture: `testa-pastas-conducao.sh, caso "estado conduzido com pasta: design no cliente, plano de maquina local"`
prova: `bash scripts/testa-pastas-conducao.sh`
pronto quando: com um estado `docs/rainforest/estado/<slug>.json` que tem `conducao.pasta: "cliente-a"`, `node scripts/pastas-docs.cjs caminho --tipo <t> --slug <slug>` imprime `cliente-a/docs/plans/<slug>-design.md` para `design`, `docs/rainforest/planos/<slug>.md` para `planos`, e os três caminhos do time para os tipos novos `plano-time`, `gates` e `evidencias`; com o estado sem `conducao`, `design` e `planos` saem como hoje e os tipos novos saem com exit 2 dizendo que o fluxo não é conduzido — provado por `bash scripts/testa-pastas-conducao.sh` imprimindo `0 falha(s)` e saindo 0.

O que fazer: `conducaoDoEstado(raiz, slug)` lê o JSON do estado e devolve o campo ou `null` (arquivo ausente, ilegível ou slug com `\u0000`, que o `conferir-fluxo` usa como molde). `pasta` com `..`, caminho absoluto ou barra invertida é tratada como estado inválido e lança. Config `pastas` do usuário não vence o estado conduzido.

### 3. Trilho, avisos e abertura em repositório conduzido [tipo: implementar]
atende: D3, D17, D18
arquivos: `hooks/lib/caminho-leve.cjs`, `hooks/portaria.cjs`, `hooks/aviso-fluxo.cjs`, `hooks/aviso-fluxo-shell.cjs`, `hooks/lib/aviso-fluxo-comum.cjs`, `hooks/forma-gates.cjs`, `hooks/testa-trilho-conduzido.cjs`
depende de: 1
busca:
- repo | rg "detectarTrilho" hooks scripts | três leitores usam a função de `caminho-leve.cjs`; a portaria tem cópia própria, que passa a delegar
- catalogo | listar --raiz hooks | reaproveito detectarTrilho de hooks/lib/caminho-leve.cjs:241
desfecho: estender
mutacao:
  arquivo: `hooks/lib/caminho-leve.cjs`
  de: `if (conduzido(gitTop)) return 'rainforest';`
  para: `if (false) return 'rainforest';`
  bateria: `node hooks/testa-trilho-conduzido.cjs`
  fixture: `testa-trilho-conduzido.cjs, caso "portaria deixa passar o executor do rainforest em repo conduzido"`
prova: `node hooks/testa-trilho-conduzido.cjs`
pronto quando: com o payload `PreToolUse` real de cada hook num repositório conduzido sem fluxo aberto, a portaria não recusa agente do rainforest por trilho, e o aviso de código sem fluxo sai mandando abrir `/rainforest-mind:brainstorm`, sem citar `/protheus:trabalhar`; a abertura (`node hooks/forma-gates.cjs SessionStart`) traz uma linha dizendo que ali quem conduz é o rainforest e que os lembretes do plugin protheus sobre pipeline não valem; `Edit` em `lib/tela.dart` sem fluxo gera o aviso em qualquer repositório com fluxo — provado por `node hooks/testa-trilho-conduzido.cjs` imprimindo `0 falha(s)` e saindo 0.

Pergunta de quem lê: a mensagem basta para a pessoa saber qual comando rodar e de qual plugin? Os casos afirmam que o comando certo aparece e o do outro plugin não.

Vizinhos que não mudam, cada um com caso: repositório protheus sem mapa (a portaria segue recusando e o aviso segue citando `/protheus:trabalhar`); `fluxo: false`; repositório sem fluxo nenhum com `.dart` (silêncio); `SubagentStart` do `forma-gates` sem a linha; `forma-gates` fora de repositório git (saída de hoje, exit 0).

`.dart` entra na lista de extensões de `aviso-fluxo-comum.cjs` e no comentário do topo de `aviso-fluxo.cjs`. O `aviso-fluxo` e o `gate-worktree` chamam `conducaoDe` com `gravando`.

### 4. Território fala de condução e guarda as escolhas do dev [tipo: implementar]
atende: D4, D13, D14, D15
arquivos: `scripts/territorio.cjs`, `hooks/lib/territorio.cjs`, `scripts/testa-territorio-conducao.sh`
depende de: 1
busca:
- repo | rg "territorios" scripts hooks | o arquivo local só é lido, dentro de imprimirEstagio; ninguém grava
- catalogo | listar --raiz scripts | reaproveito gravarAtomico de scripts/conta.cjs:155
desfecho: estender
mutacao:
  arquivo: `scripts/territorio.cjs`
  de: `if (conducao) imprimirConducao(conducao, estagio);`
  para: `if (false) imprimirConducao(conducao, estagio);`
  bateria: `bash scripts/testa-territorio-conducao.sh`
  fixture: `testa-territorio-conducao.sh, caso "estagio executar em repo conduzido imprime escritor e modelo"`
prova: `bash scripts/testa-territorio-conducao.sh`
pronto quando: num repositório conduzido, `node scripts/territorio.cjs estagio executar` imprime linhas `conducao:` com o `escritor`, as extensões exclusivas, a exigência de `model` explícito `sonnet` ou `haiku` e o caminho da referência `skills/executar/references/repo-conduzido.md`; `node scripts/territorio.cjs local gravar --chave sem_probat --valor sim` grava em `~/.rainforest/territorios/<nome>.json` preservando as outras chaves, e `local ler --chave sem_probat` devolve o valor ou sai 3 quando nunca foi respondido — provado por `bash scripts/testa-territorio-conducao.sh` imprimindo `0 falha(s)` e saindo 0.

O que fazer:
- `local gravar` aceita só as chaves `sem_probat` (`sim` ou `nao`) e `ambientes_proprios` (nomes separados por vírgula, cada um só com letras, dígitos, `_`, `.` e `-`); valor sempre texto, porque as variáveis do contrato são texto. Arquivo local ilegível recusa com exit 2 e não é sobrescrito.
- Item de `agentes[]` e de `comandos[]` ganha o campo opcional `extensoes`: lista de extensões que tornam o item aplicável. `--json` repassa o campo; malformado é recusado por `validarForma`. Ausente, vale sempre, como hoje. É ele que deixa a demanda sem ADVPL fechar `executar` sem o agente de ADVPL (D13).
- Repositório não conduzido: nenhuma linha `conducao:`, saída idêntica à de hoje.

### 5. Escritor único do gates.json [tipo: implementar]
atende: D12, D13, D14, D15
arquivos: `scripts/gates-time.cjs`, `scripts/testa-gates-time.sh`, `test/fixtures/territorio/check-gates-falso.py`
depende de: 2, 4
busca:
- repo | rg "gates.json" scripts hooks | há leitores (`caminho-leve.cjs`), nenhum escritor
- catalogo | listar --raiz scripts | reaproveito conferir de scripts/conferir-publicacao.cjs:672
desfecho: construir
mutacao:
  arquivo: `scripts/gates-time.cjs`
  de: `if (validacao.status !== 0) recusar(validacao);`
  para: `if (false) recusar(validacao);`
  bateria: `bash scripts/testa-gates-time.sh`
  fixture: `testa-gates-time.sh, caso "validador reprova: exit 2 e o gates.json fica byte a byte igual"`
prova: `bash scripts/testa-gates-time.sh`
pronto quando: com um estado conduzido e um plugin de mentira que traz `skills/trabalhar/assets/check-gates.py`, `node scripts/gates-time.cjs gravar --slug <slug> --gate lint --status ok --json '{...}'` valida o candidato num arquivo temporário e só então troca o `<slug>.gates.json`, com `schema_version: 2` e sem chave fora da lista do formato; candidato reprovado sai 2 com a mensagem do validador e o arquivo anterior intacto — provado por `bash scripts/testa-gates-time.sh` imprimindo `0 falha(s)` e saindo 0.

Subcomandos e regras:
- `gravar --slug --gate --status [--json]`: gates aceitos são `design`, `plan`, `ambiente`, `lint`, `code_review`, `compile`, `tests_unit`, `spec_review`, `deploy`, `qa_e2e`, `evidence`, `verify` e `blocked`; qualquer outro sai 1. `compile` e `deploy` exigem `--ambiente <nome>`.
- Ambiente (D15): nome que não está em `ambientes_proprios` é de cliente e `compile` ou `deploy` nele sai 2 até existir ok. `autorizar --slug --ambiente <nome> --ok '<frase literal do Luís>'` grava em `docs/rainforest/conducao/<slug>.json`, vale até o fim da demanda e só para aquele nome. `ambiente --slug --nome <nome>` responde antes de compilar: exit 0 próprio ou autorizado, exit 2 cliente sem ok.
- `tests_unit --status dispensado` só com `sem_probat: sim`; o script monta a dispensa com `categoria: "outro"`, `motivo: "sem PROBAT por decisão do dev"`, `tentativa: "nenhuma: PROBAT não usado por decisão do dev"`, `dev` do `git config user.name` e `registrado_em` do dia. `sem_probat` nunca respondido sai 3 com o comando que grava a resposta.
- `design` e `verify` com status `aprovado` exigem `--ok '<frase literal>'`; `design` exige também `decisao` completa no `--json`.
- Evidência em texto dentro de `<slug>-evidencias/` que case com os padrões de credencial de `conferir-publicacao.cjs` recusa `qa_e2e` e `evidence`, com arquivo e linha e sem ecoar o valor. Imagem não é lida: a saída lembra que print se confere a olho.
- `conferir --slug [--pronto]` só roda o validador; `--pronto` acrescenta `--pronto-para-subir --exige-tests-unit`.
- Sem o plugin, sem Python, sem o validador, ou validador que não executa: exit 3 com o que falta e o arquivo intacto. Nunca instala.

Casos de contorno: chave extra no `--json`; `--gate` com `../`; ambiente com diferença de maiúscula (é o mesmo nome); ok de um ambiente não vale para outro. Casos legítimos vizinhos: evidência que cita a palavra "senha" sem valor; `gates.json` escrito pelo time com gates que este script não gravou, que ficam como estavam.

### 6. Decisões em tabela e isenções do time no conferir-fluxo [tipo: implementar]
atende: D9, D20
arquivos: `scripts/conferir-fluxo.cjs`, `scripts/testa-conferir-fluxo-conduzido.sh`
depende de: 2
busca:
- repo | rg "secoes_obrigatorias" scripts | só o `cmdDesign` tem a lista; ganha uma por modo
- catalogo | listar --raiz scripts | reaproveito extrairDecisoes de scripts/conferir-fluxo.cjs:463
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-fluxo.cjs`
  de: `if (conducao) globs_isentos.push(...globsDoTime(slug));`
  para: `if (false) globs_isentos.push(...globsDoTime(slug));`
  bateria: `bash scripts/testa-conferir-fluxo-conduzido.sh`
  fixture: `testa-conferir-fluxo-conduzido.sh, caso "creep isenta gates, plan e evidencias do proprio slug"`
prova: `bash scripts/testa-conferir-fluxo-conduzido.sh`
pronto quando: com um design no formato do time (`## Objetivo`, `## Decisões` com linhas `| D1 | Ponto | Decisão. Descartado: ... | Quem |`, `## 4.1` a `## 4.6`, `## Fora do escopo`) e estado conduzido, `design --slug` sai 0 e `cobertura --slug` cobra tarefa para cada `D<n>` da tabela; falta de seção, número repetido, buraco na sequência ou célula de decisão vazia sai 2 dizendo qual; `creep` isenta os três itens do próprio slug na pasta do cliente e acusa os de outro slug — provado por `bash scripts/testa-conferir-fluxo-conduzido.sh` imprimindo `0 falha(s)` e saindo 0.

O que fazer: uma função única extrai as decisões nas duas formas e é usada por `cmdDesign` e por `extrairDecisoes`, sem duplicar a regex. No modo conduzido, a varredura local precisa existir e não estar vazia, e a citação dela no design não é cobrada, porque o arquivo não está no git do time. Tabela dentro de cerca de código não conta. `verificarMutacao` não muda.

### 7. Trava de extensão exclusiva para agente do rainforest [tipo: implementar]
atende: D5, D6
arquivos: `hooks/gate-worktree.cjs`, `hooks/testa-extensao-exclusiva.cjs`
depende de: 1
busca:
- repo | rg "ehWorktree" hooks | o laço final já tem cada alvo de escrita resolvido, de ferramenta e de shell
- catalogo | listar --raiz hooks | nada equivalente
desfecho: estender
mutacao:
  arquivo: `hooks/gate-worktree.cjs`
  de: `if (agenteDoRainforest(ev.agent_type)) barrarExtensaoExclusiva(alvos);`
  para: `if (false) barrarExtensaoExclusiva(alvos);`
  bateria: `node hooks/testa-extensao-exclusiva.cjs`
  fixture: `testa-extensao-exclusiva.cjs, caso "executor grava .prw em worktree linkado de repo conduzido"`
prova: `node hooks/testa-extensao-exclusiva.cjs`
pronto quando: com o payload `PreToolUse` de `Write` em `cliente-a/Fontes/X.prw`, `agent_type: "rainforest-mind:executor"` e worktree linkado de repositório conduzido, o gate sai 2 e a mensagem manda despachar o `escritor` do mapa; o mesmo payload com `agent_type: "protheus:protheus-implementer"` sai 0 — provado por `node hooks/testa-extensao-exclusiva.cjs` imprimindo `0 falha(s)` e saindo 0.

A checagem entra depois de montar `alvos` e antes do laço que libera worktree linkado, senão nunca dispara.

Contornos que barram: `Edit`, `MultiEdit`, `.PRW` maiúsculo, `.tlpp`, `.ch`, e a escrita por shell que o parser do gate já reconhece (redirecionamento, `cp`, `mv`, `sed -i`). Casos legítimos que passam: `.py`, `.js` e `.dart` no mesmo repositório; `Read` e `grep` em `.prw`; `.prw` citado em texto de mensagem de commit; `.prw` em repositório protheus sem mapa; conversa principal (sem `agent_id`); agente de outro plugin.

Regra de parada (D6): protege do engano, por ferramenta de edição ou pelo shell que o parser já entende. Script, `eval` e interpretador ficam fora; contorno desse tipo achado na revisão é resíduo declarado, não rodada nova de parser.

### 8. Plano do time gerado do plano de máquina [tipo: implementar]
atende: D10
arquivos: `scripts/plano-time.cjs`, `scripts/testa-plano-time.sh`
depende de: 2, 6
busca:
- repo | rg "Tasks de Implementa" scripts skills | nenhum gerador
- catalogo | listar --raiz scripts | reaproveito extrairTarefas de scripts/conferir-fluxo.cjs:491
desfecho: construir
mutacao:
  arquivo: `scripts/plano-time.cjs`
  de: `if (atual !== gerado) divergente(alvo);`
  para: `if (false) divergente(alvo);`
  bateria: `bash scripts/testa-plano-time.sh`
  fixture: `testa-plano-time.sh, caso "colega editou o -plan.md: conferir sai 2"`
prova: `bash scripts/testa-plano-time.sh`
pronto quando: com um plano de máquina de duas tarefas e as linhas `Módulo:` e `Regressão:` antes do primeiro `##`, `node scripts/plano-time.cjs gerar --slug <slug>` grava o `<slug>-plan.md` com `**Design:**`, `**Módulo:**`, `**Data:**`, `**Regressão:**`, `**Branch:**`, `## Tasks de Implementação` com `### T0` e `### T1`, e `## Tasks de Qualidade e Deploy`; duas execuções dão o mesmo arquivo, e `conferir --slug` sai 2 mostrando a primeira linha diferente depois de uma edição à mão — provado por `bash scripts/testa-plano-time.sh` imprimindo `0 falha(s)` e saindo 0.

O que fazer: Data sai do prefixo do slug e Branch do estado, para a saída não depender do dia. Cada `T<n>` leva nome, arquivos, dependências e critério de pronto; `mutacao:`, `prova:`, `busca:` e caminho em `docs/rainforest/` não vazam para o arquivo do time. A comparação ignora CRLF contra LF, porque o clone do time pode converter. Falta de `Módulo:` ou `Regressão:` sai 2 dizendo qual. As tasks de qualidade listam só os gates que valem para a demanda: sem arquivo de extensão exclusiva, não há lint, compile nem code review de ADVPL.

Pergunta de quem lê: o colega que abre só o `-plan.md` sabe o que será feito, em que fonte e como se testa? Um caso afirma que arquivo e critério de cada tarefa aparecem.

### 9. iniciar em repositório conduzido [tipo: implementar]
atende: D1, D3, D7, D11, D13
arquivos: `scripts/estado.cjs`, `scripts/testa-iniciar-conduzido.sh`
depende de: 3, 5
busca:
- repo | rg "info/exclude" scripts hooks | ninguém grava no exclude do clone hoje
- catalogo | listar --raiz scripts | reaproveito repoDoTrilhoProtheus de scripts/estado.cjs:1913
desfecho: estender
mutacao:
  arquivo: `scripts/estado.cjs`
  de: `if (conducao) garantirExclude(top);`
  para: `if (false) garantirExclude(top);`
  bateria: `bash scripts/testa-iniciar-conduzido.sh`
  fixture: `testa-iniciar-conduzido.sh, caso "depois do iniciar, git status nao mostra docs/rainforest"`
prova: `bash scripts/testa-iniciar-conduzido.sh`
pronto quando: num worktree de repositório conduzido, `node scripts/estado.cjs iniciar --slug <slug> --titulo t --pasta cliente-a` sai 0, grava o estado com `conducao`, cria `cliente-a/docs/plans/<slug>.gates.json` com `design: pendente` e deixa `git status --porcelain` mostrando só esse arquivo — provado por `bash scripts/testa-iniciar-conduzido.sh` imprimindo `0 falha(s)` e saindo 0.

Casos:
- Na branch padrão sai 2 com o `git worktree add` pronto para colar, porque o estado é local e não acompanharia um worktree criado depois.
- Dois `docs/plans` sem `--pasta`: exit 2 com a lista. `--pasta` inexistente, com `..` ou absoluta: exit 2. Um só `docs/plans`: a pasta sai dele. `--pasta` em repositório não conduzido: exit 2.
- A linha `/docs/rainforest/` entra uma vez no `info/exclude` do git common dir, mesmo com dois `iniciar`, preserva o que já havia (inclusive arquivo sem quebra de linha no fim) e é anunciada na saída.
- Falha do escritor de gates (sem plugin, sem Python) sai com a mensagem dele e não deixa estado gravado pela metade.
- A saída não manda commitar o estado; diz que ele é local.
- Repositório protheus sem mapa continua recusado como hoje; repositório comum continua igual.

### 10. marcar grava os gates e cobra o plano do time [tipo: implementar]
atende: D4, D10, D13, D14, D20
arquivos: `scripts/estado.cjs`, `scripts/testa-marcar-conduzido.sh`
depende de: 6, 8, 9
busca:
- repo | rg "libChecagensBaratas" scripts | o `marcar` já tem o padrão de checagem opcional por existência de arquivo
- catalogo | listar --raiz scripts | reaproveito conferirFechamento de scripts/estado.cjs:1796
desfecho: estender
mutacao:
  arquivo: `scripts/estado.cjs`
  de: `if (estado.conducao) conferirPlanoDoTime(slug, estagio);`
  para: `if (false) conferirPlanoDoTime(slug, estagio);`
  bateria: `bash scripts/testa-marcar-conduzido.sh`
  fixture: `testa-marcar-conduzido.sh, caso "marcar plano ok com -plan.md editado a mao sai 2"`
prova: `bash scripts/testa-marcar-conduzido.sh`
pronto quando: num fluxo conduzido, `marcar --estagio plano --status ok` recusa `-plan.md` ausente ou diferente do gerado e, aceito, deixa `plan` com status `ok` e `file` no `.gates.json`; `marcar --estagio design --status aprovado` grava `design` com a `decisao` do `--json`; `marcar --estagio revisar --status ok` grava `spec_review` só depois de conferir o instantâneo da revisão, e o commit seguinte com só gates, `-plan.md` e evidências do próprio slug não derruba `verificar` nem `fechar` — provado por `bash scripts/testa-marcar-conduzido.sh` imprimindo `0 falha(s)` e saindo 0.

Regras:
- A gravação do gate vem depois das recusas do `marcar` e antes de gravar o estado; se o escritor falhar, o estágio não fecha e a mensagem é a dele.
- `design` aprovado sem `decisao` completa ou sem `ok` (a frase do Luís) no `--json` sai 2, dizendo os campos.
- `fechar` recusa `-plan.md` divergente e `verify` que não esteja `aprovado` no `.gates.json`.
- Agente ou comando obrigatório do mapa com `extensoes` só é cobrado quando o diff da branch contra a base tem arquivo com uma delas. Diff ilegível cobra. Caso com `.prw` sem evidência do escritor sai 2; caso só com `.py` sai 0.
- Fluxo sem `conducao` não chama nada disto, com caso próprio.

### 11. Rastro local vai para o principal antes de remover o worktree [tipo: implementar]
atende: D8
arquivos: `scripts/rastro-local.cjs`, `scripts/limpar-worktrees.cjs`, `scripts/testa-rastro-local.sh`
depende de: 2
busca:
- repo | rg "ignored=matching" scripts | o `limpar-worktrees` já segura worktree com ignorado; falta soltar o que já foi copiado
- catalogo | listar --raiz scripts | reaproveito ehDescartavel de scripts/limpar-worktrees.cjs:68
desfecho: construir
mutacao:
  arquivo: `scripts/limpar-worktrees.cjs`
  de: `if (rastroCopiado(dir, caminho)) return false;`
  para: `if (true) return false;`
  bateria: `bash scripts/testa-rastro-local.sh`
  fixture: `testa-rastro-local.sh, caso "worktree com rastro nao copiado continua seguro"`
prova: `bash scripts/testa-rastro-local.sh`
pronto quando: num worktree com `docs/rainforest/` ignorado e o fluxo fechado, `node scripts/rastro-local.cjs copiar --slug <slug>` leva para o checkout principal os arquivos do slug (estado, plano, varredura, portões, provas, `conducao`), conferidos por hash, e o `limpar-worktrees` passa a dar o worktree como limpo; antes da cópia, ou com um arquivo alterado depois dela, ele continua seguro — provado por `bash scripts/testa-rastro-local.sh` imprimindo `0 falha(s)` e saindo 0.

Casos: estado ainda aberto sai 2 e nada é copiado, porque o principal passaria a mostrar fluxo aberto; destino já existente e diferente sai 2 sem sobrescrever; rodar duas vezes sai 0; `docs/rainforest/` versionado no git (como neste repositório) sai 0 dizendo que não há o que copiar; worktree com outro arquivo ignorado além do rastro segue seguro; rastro de outro slug no mesmo worktree também segura.

### 12. Estado local é achado a partir do worktree do agente [tipo: teste]
atende: D16
arquivos: `hooks/testa-estado-ignorado-worktree.cjs`, `hooks/portaria.cjs`, `hooks/veredito-revisor.cjs`, `hooks/lib/estagio-ativo.cjs`
depende de: 3, 10
mutacao:
  arquivo: `hooks/veredito-revisor.cjs`
  de: `if (linha.startsWith('worktree ')) juntar(`
  para: `if (false) juntar(`
  bateria: `node hooks/testa-estado-ignorado-worktree.cjs`
  fixture: `testa-estado-ignorado-worktree.cjs, caso "veredito do revisor em worktree isolado cai no estado da sessao"`
prova: `node hooks/testa-estado-ignorado-worktree.cjs`
pronto quando: com o estado ignorado pelo git só no worktree da sessão e um segundo worktree do mesmo clone como `cwd` do agente, o veredito do revisor é gravado no estado da sessão, a portaria enxerga o estágio `executar` aberto no despacho e o `estagio-ativo` consultado do worktree do agente não responde que o fluxo está fechado — provado por `node hooks/testa-estado-ignorado-worktree.cjs` imprimindo `0 falha(s)` e saindo 0.

A portaria e o `veredito-revisor` já procuram em outros worktrees; a bateria mede cada um com o estado ignorado, e só o que ficar vermelho se conserta, na mesma função de busca. Dois worktrees com fluxos diferentes abertos: vale o do slug do briefing, nunca o primeiro achado.

### 13. Referência do repositório conduzido e ponteiros nas skills [tipo: docs]
atende: D4, D13, D14, D15, D16
arquivos: `skills/executar/references/repo-conduzido.md`, `skills/executar/SKILL.md`, `skills/plano/SKILL.md`, `skills/fechar/SKILL.md`, `skills/brainstorm/SKILL.md`
depende de: 4, 10, 11
mutacao: n/a
  motivo: texto de skill, sem comportamento a inverter; os comandos citados são medidos nas tarefas 4, 5, 10 e 11 e percorridos na 14
pronto quando: com a referência aberta por quem só tem o design, cada papel da D4, cada cenário de gate da D13, a dispensa da D14, as duas paradas da D15 e o conteúdo do briefing da D16 têm o comando que os realiza, e todo comando citado roda na forma literal contra o repositório de mentira da tarefa 14 — provado pela leitura da referência contra as cinco decisões e por `bash scripts/testa-teto-skills.sh` saindo 0.

A referência diz, por estágio, o que muda: formato do design do time; `plano-time gerar` antes do `marcar`; briefing do escritor com `model`, a tarefa inteira, o design e o `-plan.md` e a linha de teste ou dispensa; `protheus-reviewer` no diff de ADVPL antes de compilar; prova vermelha na base e verde com a correção pelo harness, com `mutacao: n/a`; compilar só depois de `gates-time ambiente` sair 0; evidência sem credencial; `gates-time conferir --pronto` antes do PR; `rastro-local copiar` antes do `git worktree remove`. Cada skill ganha só uma linha apontando para ela.

### 14. Uma demanda inteira num repositório Protheus de mentira [tipo: teste]
atende: D1, D4, D7, D8, D10, D13, D14, D15, D21
arquivos: `scripts/testa-repo-conduzido.sh`
depende de: 7, 10, 11, 12, 13
mutacao:
  arquivo: `scripts/estado.cjs`
  de: `if (conducao) garantirExclude(top);`
  para: `if (false) garantirExclude(top);`
  bateria: `bash scripts/testa-repo-conduzido.sh`
  fixture: `testa-repo-conduzido.sh, caso "o PR do time so tem design, plano, gates, evidencias e codigo"`
prova: `bash scripts/testa-repo-conduzido.sh`
pronto quando: com um clone de mentira com dois clientes, mapa fictício e validador falso, a sequência `iniciar`, design, plano, executar, revisar, verificar e fechar sai 0 em cada passo; o `git diff --name-only` contra a base lista só fonte, design, `-plan.md`, `.gates.json` e evidências; o `.gates.json` final passa em `gates-time conferir --pronto`; e o rastro chega ao principal com o fluxo fechado — provado por `bash scripts/testa-repo-conduzido.sh` imprimindo `0 falha(s)` e saindo 0.

Roda duas demandas: uma com `.prw`, com `sem_probat: sim` e um ambiente de cliente recusado e depois autorizado, e outra só com `.py`, que fecha sem lint, compile, code review e sem o agente de ADVPL. O piloto no repositório de verdade (D21) vem depois do merge e não é critério deste PR.

### 15. Contrato, README e versão [tipo: docs]
atende: D2, D4, D19
arquivos: `docs/rainforest/referencia/contrato-territorio.md`, `README.md`, `CHANGELOG.md`, `AGENTS.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 14
mutacao: n/a
  motivo: documentação e número de versão, sem comportamento a inverter
pronto quando: o contrato descreve `conducao`, `extensoes` de item e `local gravar` com os mesmos nomes, padrões e exits que os scripts das tarefas 1 e 4 produzem, continua em `versao_contrato: 0`, e diz que o mapa real mora no plugin do território — provado pela leitura do contrato contra a saída de `territorio.cjs` na fixture conduzida e por `node scripts/conferir-versao.cjs` saindo 0.
