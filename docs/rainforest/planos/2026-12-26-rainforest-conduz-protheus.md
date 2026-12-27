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
- Forma do campo no estado: `conducao: { "territorio": "<nome>", "pasta": "<pasta do cliente, '' quando é a raiz>", "branch": "<branch>", "docs": "gates-v2", "extensoes_exclusivas": [".prw", ".prx", ".tlpp", ".ch"], "escritor": "protheus:protheus-implementer" }`. As duas últimas são cópia do mapa feita pelo `iniciar`.
- Arquivos do time, relativos à raiz do repositório, com `<base>` = `docs/plans` quando `pasta` é vazia e `<pasta>/docs/plans` quando não é: `<base>/<slug>-design.md`, `<base>/<slug>-plan.md`, `<base>/<slug>.gates.json`, `<base>/<slug>-evidencias/`. Tudo o mais fica em `docs/rainforest/`.
- Linha citada em `de:` de código que ainda não existe é a forma da expressão a escrever. Nenhum caso de teste lê o texto do fonte.
- Toda bateria nova cria o repositório de mentira numa pasta temporária própria, aponta `CLAUDE_CONFIG_DIR`, `USERPROFILE` e `HOME` para dentro dela e apaga tudo ao sair. Nenhuma lê a config real da máquina.
- "Arquivo exclusivo" é o de extensão listada em `extensoes_exclusivas`, comparada em minúsculas. Neste plano, "demanda sem ADVPL" quer dizer demanda sem arquivo exclusivo.
- Exits dos scripts novos: 0 feito, 1 uso errado, 2 recusa por regra, 3 falta algo no ambiente ou uma resposta do dev.

## Tarefas

### 1. Lib de território e o predicado de condução [tipo: implementar]
atende: D1, D2, D3
arquivos: `hooks/lib/territorio.cjs`, `hooks/lib/conducao.cjs`, `scripts/territorio.cjs`, `hooks/testa-conducao.cjs`, `test/fixtures/territorio/conduzido/territorio.json`, `scripts/testa-estado-territorio.sh`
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
- Mover para `hooks/lib/territorio.cjs`, sem mudar comportamento, `configDir`, `desabilitados`, `lerRegistro`, `pluginsDisponiveis`, `validarForma`, `descobrirCandidatos`, `temExtensao`, `detecta`, `lerApontamento` e `resolver`; `scripts/territorio.cjs` passa a importá-las. Só `scripts/testa-estado-territorio.sh` copia o script para uma caixa (linha 36), e passa a copiar a lib junto.
- `validarForma` valida `conducao` quando presente: objeto com `estado: "local"`, `docs: "gates-v2"`, `extensoes_exclusivas` lista não vazia de textos que começam com ponto, `escritor` no formato `<plugin>:<agente>`. Malformada invalida só a condução: o mapa segue valendo sem ela, com `aviso:` no stderr.
- `conducaoDe(gitTop, { gravando } = {})`, em que `gravando` é o caminho do arquivo que está para ser gravado, faz nesta ordem: `temTrilhoProtheus(gitTop)` (algum `*.gates.json` em `docs/plans` da raiz ou de uma pasta do primeiro nível, com `pastasDePlans` de `hooks/lib/caminho-leve.cjs`, que passa a ser exportada e já pula pasta com ponto e symlink); registro com algum plugin que tenha `territorio.json`; config `fluxo` diferente de `false`; apontamento; negativo guardado; varredura por extensão.
- O negativo da varredura fica em `<git common dir>/rainforest-conducao.json` por 24 h, com chave que inclui topo do worktree, caminho e `version` do plugin. `gravando` com extensão que esteja nas `extensoes_exclusivas` de um mapa instalado apaga o negativo e responde por aquele mapa sem varrer. Positivo não se guarda.
- Erro de leitura em qualquer passo devolve `null`; nunca lança.

Fixture `test/fixtures/territorio/conduzido/territorio.json`, usada também pelas tarefas 4, 9, 10 e 14:

```json
{
  "versao_contrato": 0,
  "nome": "conduzido",
  "deteccao": {
    "extensoes": [
      ".prw"
    ],
    "arquivos": []
  },
  "variaveis": [
    "lint"
  ],
  "conducao": {
    "estado": "local",
    "docs": "gates-v2",
    "extensoes_exclusivas": [
      ".prw",
      ".prx",
      ".tlpp",
      ".ch"
    ],
    "escritor": "caixa:escritor"
  },
  "estagios": {
    "executar": {
      "modo": "soma",
      "agentes": [
        {
          "tipo": "caixa:escritor",
          "obrigatorio": true,
          "extensoes": [
            ".prw",
            ".prx",
            ".tlpp",
            ".ch"
          ]
        },
        {
          "tipo": "caixa:conferente",
          "obrigatorio": true,
          "extensoes": [
            ".prw",
            ".prx",
            ".tlpp",
            ".ch"
          ]
        }
      ]
    },
    "verificar": {
      "comandos": [
        {
          "id": "lint",
          "comando": "{lint} {arquivo}",
          "obrigatorio": true,
          "extensoes": [
            ".prw",
            ".prx",
            ".tlpp",
            ".ch"
          ]
        }
      ]
    }
  }
}
```

O plugin de mentira se chama `caixa`; a bateria o registra num `installed_plugins.json` próprio (`{"version":2,"plugins":{"caixa@teste":[{"scope":"user","installPath":"<pasta>","version":"0.0.1"}]}}`).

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

O que fazer: `conducaoDoEstado(raiz, slug)` lê o JSON do estado e devolve o campo ou `null` (arquivo ausente, ilegível ou slug com `\u0000`, que o `conferir-fluxo` usa como molde). É exportada por `hooks/lib/pastas-docs.cjs`, e as tarefas 5, 6, 8, 10 e 11 a usam. `pasta` com `..`, caminho absoluto ou barra invertida é tratada como estado inválido e lança. Config `pastas` do usuário não vence o estado conduzido. `evidencias` sai com barra no fim, para valer como prefixo no `globMatches`. A mensagem do exit 2 é `o fluxo <slug> nao e conduzido: o tipo <t> so existe em repositorio conduzido`.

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
pronto quando: com o payload `PreToolUse` real de cada hook num repositório conduzido sem fluxo aberto, a portaria não recusa agente do rainforest por trilho, e o aviso de código sem fluxo sai mandando abrir `/rainforest-mind:brainstorm`, sem citar `/protheus:trabalhar`; a abertura (`node hooks/forma-gates.cjs SessionStart`) traz a linha de precedência transcrita abaixo; `Edit` em `lib/tela.dart` sem fluxo gera o aviso em qualquer repositório com fluxo — provado por `node hooks/testa-trilho-conduzido.cjs` imprimindo `0 falha(s)` e saindo 0.

Pergunta de quem lê: a mensagem basta para a pessoa saber qual comando rodar e de qual plugin? Os casos afirmam que o comando certo aparece e o do outro plugin não.

Vizinhos que não mudam, cada um com caso: repositório protheus sem mapa (a portaria segue recusando e o aviso segue citando `/protheus:trabalhar`); `fluxo: false`; repositório sem fluxo nenhum com `.dart` (silêncio); `SubagentStart` do `forma-gates` sem a linha; `forma-gates` fora de repositório git (saída de hoje, exit 0).

`.dart` entra na lista de extensões de `aviso-fluxo-comum.cjs` e no comentário do topo de `aviso-fluxo.cjs`. O `aviso-fluxo` chama `conducaoDe(gitTop, { gravando: <caminho do arquivo> })`; o `gate-worktree` é da tarefa 7.

Ponto único da mudança: `detectarTrilho(gitTop)` de `caminho-leve.cjs` devolve `rainforest` quando `conduzido(gitTop)`, antes do teste de protheus e depois do `fluxo: false`. `detectarTrilhoFluxo` da `portaria.cjs` passa a chamar essa função. `caminho-leve.cjs` carrega `conducao.cjs` por `require` tardio, só se o arquivo existir, porque as duas se referem.

`forma-gates.cjs` acha a raiz por `CLAUDE_PROJECT_DIR` ou `process.cwd()`, segue sem ler o stdin, e em repositório conduzido acrescenta ao fim do texto do `SessionStart` esta linha, sem crase (o `testa-forma-gates.cjs` roda como comando tudo que está entre crases):

```
- Neste repositório quem conduz é o rainforest-mind, começando por /rainforest-mind:brainstorm. A instrução do plugin protheus de usar /protheus:trabalhar não vale aqui, e as skills que ele sugere a cada mensagem servem só como consulta.
```

O teto de 600 bytes do `testa-forma-gates.cjs` segue valendo fora de repositório conduzido. A bateria nova mede o texto conduzido com teto de 900 bytes.

### 4. Território fala de condução e guarda as escolhas do dev [tipo: implementar]
atende: D4, D13, D14, D15
arquivos: `scripts/territorio.cjs`, `hooks/lib/territorio.cjs`, `scripts/testa-territorio-conducao.sh`, `scripts/lib/gravar-atomico.cjs`, `scripts/conta.cjs`, `scripts/testa-estado-territorio.sh`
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
pronto quando: num repositório conduzido, `node scripts/territorio.cjs estagio executar` imprime linhas `conducao:` com o `escritor`, as extensões exclusivas, a exigência de `model` explícito `sonnet` ou `haiku` e o caminho da referência `skills/executar/references/repo-conduzido.md`, na forma transcrita abaixo; `node scripts/territorio.cjs local gravar --chave sem_probat --valor sim` grava em `~/.rainforest/territorios/<nome>.json` preservando as outras chaves, e `local ler --chave sem_probat` devolve o valor ou sai 3 quando nunca foi respondido — provado por `bash scripts/testa-territorio-conducao.sh` imprimindo `0 falha(s)` e saindo 0.

O que fazer:
- `local gravar` aceita só as chaves `sem_probat` (`sim` ou `nao`) e `ambientes_proprios` (nomes separados por vírgula, cada um só com letras, dígitos, `_`, `.` e `-`); valor sempre texto, porque as variáveis do contrato são texto. Arquivo local ilegível recusa com exit 2 e não é sobrescrito.
- Item de `agentes[]` e de `comandos[]` ganha o campo opcional `extensoes`: lista de extensões que tornam o item aplicável. `--json` repassa o campo; malformado é recusado por `validarForma`. Ausente, vale sempre, como hoje. É ele que deixa a demanda sem ADVPL fechar `executar` sem o agente de ADVPL (D13).
- Em repositório conduzido, `estagio <nome>` imprime logo depois de `territorio: <nome>`, em qualquer estágio, inclusive o que o mapa não declara:

```
conducao: rainforest
conducao: escritor caixa:escritor exclusivo de .prw,.prx,.tlpp,.ch
conducao: todo despacho com model explicito, sonnet ou haiku
conducao: referencia <caminho absoluto de skills/executar/references/repo-conduzido.md no plugin rainforest>
```

- Com `--json`, o objeto de hoje ganha a chave `conducao` com `escritor`, `extensoes_exclusivas` e `referencia`; em repositório não conduzido a chave não existe.
- `local gravar` e `local ler` aceitam `--raiz <repo>` como o `estagio`. Exits: 0 feito; 1 uso errado ou chave desconhecida; 2 valor fora do formato, arquivo local ilegível ou repositório sem território; 3 chave nunca respondida (`ler`).
- `imprimirConducao` só lê o mapa: a referência é da tarefa 13 e pode não existir ainda, então o caminho é impresso sem conferir.
- Repositório não conduzido: nenhuma linha `conducao:`, saída idêntica à de hoje.

### 5. Escritor único do gates.json [tipo: implementar]
atende: D12, D13, D14, D15, D22
arquivos: `scripts/gates-time.cjs`, `scripts/testa-gates-time.sh`, `test/fixtures/territorio/check-gates-falso.py`, `scripts/conferir-publicacao.cjs`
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
  timeout: `1800000`
  fixture: `testa-gates-time.sh, caso "validador reprova: exit 2 e o gates.json fica byte a byte igual"`
prova: `bash scripts/testa-gates-time.sh`
pronto quando: com um estado conduzido e um plugin de mentira que traz `skills/trabalhar/assets/check-gates.py`, `node scripts/gates-time.cjs gravar --slug <slug> --gate lint --status ok --json '{...}'` valida o candidato num arquivo temporário e só então troca o `<slug>.gates.json`, com `schema_version: 2` e sem chave fora da lista do formato; candidato reprovado sai 2 com a mensagem do validador e o arquivo anterior intacto — provado por `bash scripts/testa-gates-time.sh` imprimindo `0 falha(s)` e saindo 0.

Ler antes: decisões D12 a D15 do design; `hooks/lib/pastas-docs.cjs` (`conducaoDoEstado`, `caminhoDoc`); `scripts/territorio.cjs local ler`; `hooks/lib/resolver-executavel.cjs` (`caminhoExecutavel`); `conferir` de `scripts/conferir-publicacao.cjs`.

Formato do `.gates.json`, versão 2. A raiz aceita só `schema_version` (2), `slug` e `design`, obrigatórias, e `branch`, `blocked`, `verify`, `plan`, `ambiente`, `compile`, `lint`, `tests_unit`, `spec_review`, `code_review`, `deploy`, `qa_e2e`, `evidence`. O script grava `schema_version`, `slug`, `branch` (do estado) e, em cada gate, `at` (ISO), `by` e `owner`; o resto vem do `--json`.

| Gate | Status aceitos | `owner` | Campos do `--json` (`*` obrigatório) |
|---|---|---|---|
| `design` | `pendente`, `aprovado`, `reprovado` | `humano` | `doc`; com `aprovado`, `decisao*` |
| `verify` | `pendente`, `aprovado`, `reprovado` | `humano` | nenhum obrigatório |
| `plan` | `ok`, `pendente`, `reprovado` | `maquina` | `file*` |
| `ambiente` | `ok`, `pendente`, `reprovado` | `maquina` | `tipo*` (`sandbox` ou `cliente`); `cliente` pede `url*` e `justificativa*`, `sandbox` pede `stack*`; aceita ainda `empresa` e `hydrated_from`; qualquer outra chave é recusada |
| `lint`, `compile` | `ok`, `pendente`, `reprovado` | `maquina` | `comando*`, `exit*` (com `ok`, tem de ser 0) |
| `code_review`, `spec_review` | `ok`, `pendente`, `reprovado` | `maquina` | `agente*` |
| `deploy` | `ok`, `pendente`, `reprovado` | `maquina` | com `ok`, `validated*: true` |
| `tests_unit` | `ok`, `pendente`, `reprovado`, `dispensado` | `maquina` | com `ok`, `evidencia*`; com `dispensado`, nada: o script monta |
| `qa_e2e` | `ok`, `pendente`, `reprovado` | `maquina` | `url` |
| `evidence` | `ok`, `pendente`, `reprovado` | `maquina` | `url*` e `steps_without_print*` inteiro |

- `decisao` tem `escolha*`, `alternativa_descartada*`, `motivo*`, `quem*` e, se houver, `prompt_id`. A frase do `--ok` vai em `decisao.motivo` só quando o `--json` não trouxe motivo, e fica guardada em `docs/rainforest/conducao/<slug>.json` com data e gate.
- A dispensa fica dentro do gate: `tests_unit.dispensa` = `{ dev, categoria, motivo, tentativa, registrado_em }`, sem outra chave.
- `evidence.prints` nunca vem do `--json`: é a contagem de `.png`, `.jpg`, `.jpeg` e `.webp` em `<slug>-evidencias/`, com subpastas. Zero print com `ok` sai 2.
- `blocked` não tem status: `--status aberto --json '{"waiting_input":"<o que falta>"}'` grava `blocked: { waiting_input, since }`, e `--status limpo` remove a chave.
- `lint`, `compile` e `code_review` saem 2 quando `arquivosDaDemanda` não traz arquivo exclusivo.

`arquivosDaDemanda(raiz)`, exportada para a tarefa 10: caminhos do diff entre `git merge-base HEAD <branch padrão>` e a árvore de trabalho, mais os não rastreados que o git não ignora. A branch padrão é a de `origin/HEAD`, senão `main`, senão `master`. Devolve `null` quando o git não responde.

Como achar e rodar o validador:
- O plugin é o prefixo do `escritor` do estado, procurado no `installed_plugins.json` por `hooks/lib/territorio.cjs`; desabilitado não vale. O validador é `<installPath>/skills/trabalhar/assets/check-gates.py`.
- Interpretador: `python`, `python3` e `py -3`, nessa ordem, só o que responder `-c "import sys"` com exit 0 (o atalho da loja do Windows existe e não executa).
- Exit 0 é aprovado. Exit diferente de 0 com `FALHOU` no stdout é reprovado: exit 2 nosso. Qualquer outro caso (falta de biblioteca, por exemplo) tenta o próximo interpretador e, sem nenhum que sirva, sai 3 com o stderr do último.
- `test/fixtures/territorio/check-gates-falso.py` reproduz essa interface com a biblioteca padrão: recebe arquivos e as opções `--pronto-para-subir` e `--exige-tests-unit`; imprime `FALHOU  <arquivo>` e um motivo por linha abaixo no stdout e sai 1 quando há chave desconhecida na raiz, `schema_version` diferente de 2, falta de `slug` ou `design`, ou status fora da lista; com `--pronto-para-subir` cobra `design` aprovado, `ambiente` ok e `evidence` ok com ao menos um print e zero passo sem print; com `--exige-tests-unit` cobra `tests_unit` ok ou dispensado com a dispensa inteira. Com `CHECK_GATES_FALSO=sem-biblioteca` no ambiente, imprime `erro: jsonschema ausente` no stderr e sai 1.

Subcomandos e regras:
- `gravar --slug --gate --status [--json]`: gates aceitos são `design`, `plan`, `ambiente`, `lint`, `code_review`, `compile`, `tests_unit`, `spec_review`, `deploy`, `qa_e2e`, `evidence`, `verify` e `blocked`; qualquer outro sai 1. `compile` e `deploy` exigem `--ambiente <nome>`.
- Ambiente (D15): nome que não está em `ambientes_proprios` é de cliente e `compile` ou `deploy` nele sai 2 até existir ok. `autorizar --slug --ambiente <nome> --ok '<frase literal do Luís>'` grava em `docs/rainforest/conducao/<slug>.json`, vale até o fim da demanda e só para aquele nome. `ambiente --slug --nome <nome>` responde antes de compilar: exit 0 próprio ou autorizado, exit 2 cliente sem ok.
- `tests_unit --status dispensado` só com `sem_probat: sim`; o script monta a dispensa com `categoria: "outro"`, `motivo: "sem PROBAT por decisão do dev"`, `tentativa: "nenhuma: PROBAT não usado por decisão do dev"`, `dev` do `git config user.name` e `registrado_em` do dia. `sem_probat` nunca respondido sai 3 com o comando que grava a resposta.
- `design` e `verify` com status `aprovado` exigem `--ok '<frase literal>'`; `design` exige também `decisao` completa no `--json`.
- Evidência em texto dentro de `<slug>-evidencias/` que case com os padrões `credencial` ou `chave-conhecida` de `conferir-publicacao.cjs` (os outros, como e-mail e telefone, não contam aqui), ou que traga cabeçalho `Authorization` com valor não mascarado (`Basic` ou `Bearer` seguido de algo diferente de `***` ou `<...>`), recusa `qa_e2e` e `evidence`, com arquivo e linha e sem ecoar o valor. A bateria monta a credencial falsa em execução, por junção de pedaços, para o fonte dela não ser recusado pelo conferidor. Cookie de sessão, URL com login e `curl` com dado de login sem máscara recusam do mesmo jeito; o limite do que o filtro cobre é a D22. Valor mascarado passa em qualquer dessas formas. Imagem não é lida: a saída lembra que print se confere a olho.
- `conferir --slug [--pronto]` só roda o validador; `--pronto` acrescenta `--pronto-para-subir --exige-tests-unit`.
- `gravar` e `conferir` sem estado conduzido: exit 2. Sem o plugin, sem Python, sem o validador, ou validador que não executa: exit 3 com o que falta e o arquivo intacto. Nunca instala.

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

Ler antes: `cmdDesign`, `extrairDecisoes`, `globsIsentos` e `globMatches` em `scripts/conferir-fluxo.cjs`; `arquivosDeCodigoDesde` em `scripts/estado.cjs`, que chama `globsIsentos` direto; `conducaoDoEstado` e `caminhoDoc` da tarefa 2.

A isenção entra dentro de `globsIsentos`, antes do `return`, e não no `creep`: assim a trava de código depois do `revisar`, que chama a mesma função pelo `estado.cjs`, herda. Um caso prova por essa segunda porta: commit só com o `.gates.json` do slug depois do `revisar ok` não derruba `marcar --estagio verificar --status ok`, e commit com o de outro slug derruba.

As seções `## 4.1` a `## 4.6` casam pelo prefixo `## 4.<n>` seguido de espaço ou fim de linha, porque o título depois do número varia. `## Decisões` e `## Decisões fechadas` valem as duas.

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
  de: `if (agenteDoRainforest(ev.agent_type)) barrarExtensaoExclusiva(alvos.filter((a) => !a.naoExtensao).concat(soExtensao));`
  para: `if (false) barrarExtensaoExclusiva(alvos.filter((a) => !a.naoExtensao).concat(soExtensao));`
  bateria: `node hooks/testa-extensao-exclusiva.cjs`
  timeout: `1800000`
  fixture: `testa-extensao-exclusiva.cjs, caso "executor grava .prw em worktree linkado de repo conduzido"`
prova: `node hooks/testa-extensao-exclusiva.cjs`
pronto quando: com o payload `PreToolUse` de `Write` em `cliente-a/Fontes/X.prw`, `agent_type: "rainforest-mind:executor"` e worktree linkado de repositório conduzido, o gate sai 2 e a mensagem manda despachar o `escritor` do mapa; o mesmo payload com `agent_type: "protheus:protheus-implementer"` sai 0 — provado por `node hooks/testa-extensao-exclusiva.cjs` imprimindo `0 falha(s)` e saindo 0.

A checagem entra em `main()`, depois de montar `alvos` e antes do laço que libera worktree linkado (`if (!incerto && estado.ehWorktree) continue;`), senão nunca dispara. Para cada alvo com extensão, ela acha o topo do repositório e chama `conducaoDe(topo, { gravando: alvo.dir })`; só barra se a extensão estiver em `extensoes_exclusivas`. Alvo sem extensão não chama nada.

`agenteDoRainforest(tipo)`: qualquer nome com prefixo `rainforest-mind:`, ou o nome nu dos que a portaria já reconhece em `agenteDoFluxoRainforest` (`planejador`, `executor`, `revisor`, `tester`). Outro prefixo não conta.

Destino que é diretório: em `cp X.prw Fontes/` e `mv X.prw Fontes/`, o alvo do parser é a pasta, então a extensão é a da origem. `alvosDeEscritor` passa a devolver também `pasta/<nome da origem>` nesse caso.

Contornos que barram: `Edit`, `MultiEdit`, `.PRW` maiúsculo, `.tlpp`, `.ch`, e a escrita por shell que o parser do gate já reconhece (redirecionamento, `cp` para arquivo e para pasta, `mv`, `sed -i`). Casos legítimos que passam: `.py`, `.js` e `.dart` no mesmo repositório; `Read` e `grep` em `.prw`; `cp X.prw` para fora do repositório; `.prw` citado em texto de mensagem de commit; `.prw` em repositório protheus sem mapa; conversa principal (sem `agent_id`); agente de outro plugin.

Regra de parada (D6): protege do engano, por ferramenta de edição ou pelo shell que o parser já entende. Script, `eval` e interpretador ficam fora; contorno desse tipo achado na revisão é resíduo declarado, não rodada nova de parser.

### 8. Plano do time gerado do plano de máquina [tipo: implementar]
atende: D10
arquivos: `scripts/plano-time.cjs`, `scripts/testa-plano-time.sh`, `scripts/lib/gravar-atomico.cjs`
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

Ler antes: decisão D10 do design; `extrairTarefas` e `lerMarkdown` de `scripts/conferir-fluxo.cjs`; `caminhoDoc` e `conducaoDoEstado` da tarefa 2.

Exemplo completo. Entrada, o plano de máquina `docs/rainforest/planos/2027-01-05-saldo-lote.md`:

````markdown
# Plano: Saldo por lote

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Consulta de saldo por lote [tipo: implementar]
atende: D1
arquivos: `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: ADVPL, provado pelo harness
prova: `node harness/saldo.cjs`
pronto quando: com o produto P1 em dois lotes, a consulta devolve uma linha por lote — provado por `node harness/saldo.cjs`

### 2. Nota da rotina [tipo: docs]
atende: D2
arquivos: `cliente-a/docs/saldo.md`
depende de: 1
mutacao: n/a
  motivo: texto
pronto quando: a nota descreve os parâmetros da consulta
````

Saída, `cliente-a/docs/plans/2027-01-05-saldo-lote-plan.md`:

````markdown
# Plano: Saldo por lote

**Design:** `2027-01-05-saldo-lote-design.md`
**Módulo:** SIGAEST
**Data:** 2027-01-05
**Regressão:** consulta de saldo sem lote continua igual
**Branch:** `fluxo/saldo-lote`

## Tasks de Implementação

### T0 — Consulta de saldo por lote

- **Fontes:** `cliente-a/Fontes/SALDO.prw`
- **Depende de:** nenhuma
- **Pronto quando:** com o produto P1 em dois lotes, a consulta devolve uma linha por lote

### T1 — Nota da rotina

- **Fontes:** `cliente-a/docs/saldo.md`
- **Depende de:** T0
- **Pronto quando:** a nota descreve os parâmetros da consulta

## Tasks de Qualidade e Deploy

| # | Task | Executor | Bloqueada por | Critério |
|---|---|---|---|---|
| T2 | Lint | máquina | T1 | `advpls appre` sai 0 nos fontes |
| T3 | Revisão do código ADVPL | agente de revisão do plugin | T2 | parecer sem pendência |
| T4 | Compilação | máquina | T3 | `advpls cli` sai 0 e o log foi lido |
| T5 | Revisão contra o design | revisor | T4 | veredito ok |
| T6 | Deploy no ambiente de teste | máquina | T5 | artefato conferido no ambiente |
| T7 | Teste de ponta a ponta com prints | máquina | T6 | nenhum passo sem print |
| T8 | Conferência final | dev | T7 | aprovado por quem pediu |
````

O trecho do critério a partir de ` — provado por` não vai para o arquivo do time. Sem arquivo exclusivo nos `arquivos:` do plano, saem as linhas de lint, revisão de ADVPL e compilação, e a numeração segue contínua. A decisão usa os `arquivos:` do plano e as `extensoes_exclusivas` do estado, porque nessa hora ainda não há diff.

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

Ordem dentro de `iniciar`, em repositório conduzido: slug existente e checkout principal, como hoje; branch; `--pasta`; grava o estado; chama `gates-time gravar --gate design --status pendente`; grava a linha do `info/exclude`; mensagens. Se o `gates-time` falhar, o `iniciar` apaga o estado e o `.gates.json` que ele mesmo criou e sai com o exit e a mensagem do script. A recusa de `repoDoTrilhoProtheus` não vale quando `conducaoDe` responde. O campo `conducao` leva `extensoes_exclusivas` e `escritor` copiados do mapa.

A bateria usa a fixture `conduzido` da tarefa 1 e o validador falso da tarefa 5.

Casos:
- Na branch padrão sai 2 com o `git worktree add` pronto para colar, porque o estado é local e não acompanharia um worktree criado depois.
- Dois `docs/plans` sem `--pasta`: exit 2 com a lista. `--pasta` inexistente, com `..` ou absoluta: exit 2. Um só `docs/plans`: a pasta sai dele. `--pasta` em repositório não conduzido: exit 2.
- A linha `/docs/rainforest/` entra uma vez no `info/exclude` do git common dir, mesmo com dois `iniciar`, preserva o que já havia (inclusive arquivo sem quebra de linha no fim) e é anunciada na saída.
- Falha do escritor de gates (sem plugin, sem Python) sai com a mensagem dele e não deixa nem estado nem `.gates.json`.
- A saída não manda commitar o estado; diz que ele é local.
- Repositório protheus sem mapa continua recusado como hoje; repositório comum continua igual.

### 10. marcar grava os gates e cobra o plano do time [tipo: implementar]
atende: D4, D10, D13, D14, D20, D23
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

Ler antes: decisões D4, D10, D13, D14 e D20 do design; o `marcar` de `scripts/estado.cjs`, em especial o bloco do território e o ponto em que o bloco novo é montado; `verificarMutacao`; `gates-time.cjs` (`gravar`, `arquivosDaDemanda`) e `plano-time.cjs conferir`.

Campos novos do `--json`, só em fluxo conduzido:
- `design`: `{"doc":"<caminho>","ok":"<frase literal do dev>","decisao":{"escolha":"…","alternativa_descartada":"…","motivo":"…","quem":"…"}}`.
- `revisar`: nada novo; `spec_review` leva `agente` do último veredito ok gravado no estado.

Regras:
- `conferirPlanoDoTime(slug, estagio)` age só em `plano` com `ok` e em `fechar` com `ok`; nos outros estágios volta sem fazer nada.
- A gravação do gate vem depois das recusas do `marcar` e antes de gravar o estado; se o escritor falhar, o estágio não fecha e a mensagem é a dele.
- `design` aprovado sem `decisao` completa ou sem `ok` (a frase do Luís) no `--json` sai 2, dizendo os campos.
- `fechar` recusa `-plan.md` divergente e `verify` que não esteja `aprovado` no `.gates.json`.
- Agente ou comando obrigatório do mapa com `extensoes` só é cobrado quando `arquivosDaDemanda(raiz)` da tarefa 5 traz arquivo com uma delas. `null` cobra. Vale também em território sem `conducao`, porque o campo é do item. Caso com `.prw` sem evidência do escritor sai 2; caso só com `.py` sai 0.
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

`rastroCopiado(dir, caminho)`, exportada por `rastro-local.cjs`, recebe a raiz do worktree e o caminho que o `git status --ignored=matching` devolveu (em geral a pasta inteira, `docs/rainforest/`). Só responde `true` quando o caminho é `docs/rainforest/` ou algo abaixo dela, e todo arquivo regular dali existe no checkout principal no mesmo caminho relativo com o mesmo hash. Erro de leitura, symlink ou arquivo sem par responde `false`. Entra no filtro de ignorados do `limpar-worktrees.cjs`, junto do `ehDescartavel`.

Arquivos do slug que `copiar` leva, todos sob `docs/rainforest/`: `estado/<slug>.json`, `planos/<slug>.md`, `varredura/<slug>.txt`, `conducao/<slug>.json`, e o que estiver em `portoes/`, `provas/` e `recibos/` com o nome `<slug>` seguido de `.`, `-` ou `/`. Os nomes das três últimas pastas se conferem em `scripts/estado.cjs` e `scripts/recibo.cjs` antes de escrever; pasta com outro nome entra pelo nome real.

Casos: estado ainda aberto sai 2 e nada é copiado, porque o principal passaria a mostrar fluxo aberto; destino já existente e diferente sai 2 sem sobrescrever; rodar duas vezes sai 0; `docs/rainforest/` versionado no git (como neste repositório) sai 0 dizendo que não há o que copiar; worktree com outro arquivo ignorado além do rastro segue seguro; rastro de outro slug no mesmo worktree também segura.

### 12. Estado local é achado a partir do worktree do agente [tipo: implementar]
atende: D16
arquivos: `hooks/lib/estagio-ativo.cjs`, `hooks/gate-teto-despachos.cjs`, `hooks/testa-estado-ignorado-worktree.cjs`
depende de: 3, 10
busca:
- repo | rg "worktree list" hooks | o `veredito-revisor` já procura o estado do slug nos outros worktrees; o `estagio-ativo` só olha o cwd
- catalogo | listar --raiz hooks | reaproveito raizComEstadoDoSlug de hooks/veredito-revisor.cjs:117
desfecho: estender
mutacao:
  arquivo: `hooks/lib/estagio-ativo.cjs`
  de: `if (!fs.existsSync(dirEstado)) dirEstado = estadoEmOutroWorktree(cwd, branchBase);`
  para: `if (!fs.existsSync(dirEstado)) return null;`
  bateria: `node hooks/testa-estado-ignorado-worktree.cjs`
  fixture: `testa-estado-ignorado-worktree.cjs, caso "worktree da tarefa sem estado acha o da sessao"`
prova: `node hooks/testa-estado-ignorado-worktree.cjs`
pronto quando: com `docs/rainforest/` ignorado e presente só no worktree da sessão (branch `fluxo/saldo-lote`) e um segundo worktree do mesmo clone na branch `fluxo/saldo-lote-t1`, `resolver({ cwd: <segundo worktree> })` devolve o mesmo slug e estágio que no da sessão, e o payload `SubagentStop` do revisor com `cwd` no segundo worktree grava o veredito no estado da sessão — provado por `node hooks/testa-estado-ignorado-worktree.cjs` imprimindo `0 falha(s)` e saindo 0.

Ler antes: decisão D16; `resolver` em `hooks/lib/estagio-ativo.cjs`; `raizComEstadoDoSlug` e `ehWorktreeDeAgente` em `hooks/veredito-revisor.cjs`; `casaSlugComBranch` em `hooks/lib/slug-branch.cjs`.

`estadoEmOutroWorktree(cwd, branchBase)` só procura quando o cwd é worktree linkado e não tem `docs/rainforest/estado`. Percorre `git worktree list --porcelain`, pula worktree de agente, e devolve a pasta de estado do único worktree que tem um arquivo cujo slug casa com a branch. Nenhum, ou mais de um: `null`, e o `resolver` responde `null` como hoje.

Não mudam, e a bateria mede: a portaria, porque quem despacha é a sessão, no worktree dela; o `veredito-revisor`, que já procura nos outros worktrees; branch de agente que não casa com slug nenhum (`worktree-agent-…`), que segue sem estágio; repositório com o estado versionado, em que o cwd já tem a pasta e nada é procurado fora. Dois worktrees com fluxos diferentes abertos: vale o do slug que casa, nunca o primeiro achado.

### 13. Referência do repositório conduzido e ponteiros nas skills [tipo: docs]
atende: D4, D13, D14, D15, D16, D22, D23
arquivos: `skills/executar/references/repo-conduzido.md`, `skills/executar/SKILL.md`, `skills/plano/SKILL.md`, `skills/fechar/SKILL.md`, `skills/brainstorm/SKILL.md`, `scripts/contrato-plugin-codex.cjs`
depende de: 4, 10, 11
mutacao: n/a
  motivo: texto de skill, sem comportamento a inverter; os comandos citados são medidos nas tarefas 4, 5, 10 e 11 e percorridos na 14
pronto quando: com a referência aberta por quem só tem o design, cada papel da D4, cada cenário de gate da D13, a dispensa da D14, as duas paradas da D15 e o conteúdo do briefing da D16 têm o comando que os realiza, e todo comando citado roda na forma literal contra o repositório de mentira da tarefa 14 — provado pela leitura da referência contra as cinco decisões e por `bash scripts/testa-teto-skills.sh` saindo 0.

Ler antes: o design inteiro; a ajuda (`uso:`) e os casos das baterias de `territorio.cjs`, `gates-time.cjs`, `plano-time.cjs` e `rastro-local.cjs`; `docs/rainforest/referencia/contrato-territorio.md`.

Limites: referência com mais de 100 linhas precisa de índice no topo (`bash scripts/testa-indice-referencias.sh`); as skills `plano` e `fechar` têm menos de 400 bytes de folga até o teto de 16384, então a linha de cada uma tem no máximo 200 bytes. A referência é pública: sem nome de cliente e sem endereço de servidor. A justificativa de ambiente interno aparece como modelo: `ambiente interno de desenvolvimento da equipe`.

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

Ler antes: `scripts/testa-estado-so-estado.sh` (percurso até `revisar ok`, com veredito e transcrição), `scripts/testa-achado-preexistente.sh` linhas 110 a 160 (payload `SubagentStop`), `scripts/testa-recibo-fechar.sh` e `scripts/testa-fechar-destino.sh` (fechar com `gh` de mentira), e a referência da tarefa 13.

Preparo: repositório com remoto local (`git init --bare`), `main` com `cliente-a/docs/plans/antigo.gates.json`, `cliente-b/docs/plans/antigo.gates.json` e um `.prw`; plugin `caixa` com a fixture `conduzido` e o validador falso em `skills/trabalhar/assets/check-gates.py`; worktree da demanda na branch `fluxo/saldo-lote`; `gh` de mentira no início do `PATH`, com a prova de que é ele que responde.

Sequência da demanda com `.prw`, todas pelo comando literal, a partir do worktree (`E` é `node scripts/estado.cjs`, `G` é `node scripts/gates-time.cjs`, `S` é o slug):
1. `node scripts/territorio.cjs local gravar --chave sem_probat --valor sim` e `--chave ambientes_proprios --valor INTERNO`.
2. `E iniciar --slug S --titulo t --pasta cliente-a`.
3. Escreve a varredura e o design do time; `E marcar --slug S --estagio design --status aprovado --json` com `doc`, `ok` e `decisao`.
4. Escreve o plano de máquina; `node scripts/plano-time.cjs gerar --slug S`; `E marcar --estagio plano --status ok --json` com `arquivo`, `tarefas` e `paralelas`.
5. `E exigir --estagio executar`; grava o `.prw`; `G gravar` de `lint`, `code_review`; `G ambiente --nome CLIENTE` sai 2; `G autorizar --ambiente CLIENTE --ok`; `G gravar` de `ambiente` e `compile --ambiente CLIENTE`; `G gravar --gate tests_unit --status dispensado`; commit; `E marcar --estagio executar --status ok --json` com `comando`, `saida`, `mutacao` com `resultado` `n/a` e `motivo`, e `territorio.agentes` com os dois tipos da fixture.
6. `E exigir --estagio revisar`; veredito pelo hook `veredito-revisor.cjs` com payload `SubagentStop` real; `E marcar --estagio revisar --status ok --json` com `achados`, `base` e `head`.
7. `G gravar` de `deploy`, `qa_e2e` e `evidence` com um PNG mínimo gerado na hora; commit; `E marcar --estagio verificar --status ok --json` com `criterios`, `sensor_externo` e `territorio.comandos`.
8. `G gravar --gate verify --status aprovado --ok`; commit; `G conferir --slug S --pronto`; `E marcar --estagio fechar --status ok --json` na forma de `testa-recibo-fechar.sh`; `node scripts/rastro-local.cjs copiar --slug S`; `limpar-worktrees` dá o worktree como limpo.

Se um passo recusar por campo que esta lista não previu, o campo se descobre na mensagem e na bateria-modelo; nenhuma trava é afrouxada para a sequência passar.

Roda duas demandas: uma com `.prw`, com `sem_probat: sim` e um ambiente de cliente recusado e depois autorizado, e outra só com `.py`, que fecha sem lint, compile, code review e sem o agente de ADVPL. O piloto no repositório de verdade (D21) vem depois do merge e não é critério deste PR.

### 15. Contrato, README e versão [tipo: docs]
atende: D2, D4, D19
arquivos: `docs/rainforest/referencia/contrato-territorio.md`, `README.md`, `CHANGELOG.md`, `AGENTS.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 14
mutacao: n/a
  motivo: documentação e número de versão, sem comportamento a inverter
pronto quando: o contrato descreve `conducao`, `extensoes` de item e `local gravar` com os mesmos nomes, padrões e exits que os scripts das tarefas 1 e 4 produzem, continua em `versao_contrato: 0`, e diz que o mapa real mora no plugin do território — provado pela leitura do contrato contra a saída de `territorio.cjs` na fixture conduzida e por `node scripts/conferir-versao.cjs` saindo 0.

Versão 2.46.0 (MINOR) nos dois `plugin.json` e no selo do `README.md`. No `CHANGELOG.md`, entrada 2.46.0 na linguagem de quem usa: em repositório Protheus com mapa que declara condução, o rainforest conduz do design ao PR; o que o dev faz diferente (`iniciar --pasta`, `plano-time`, `gates-time`, `rastro-local`); a trava de `.prw` para agente do rainforest; o aviso de código sem fluxo passa a ver `.dart`; sem o mapa, nada muda. No `README.md`, um parágrafo junto do território, se houver seção dele, senão na lista do que o plugin faz. No `AGENTS.md`, uma linha com `scripts/gates-time.cjs`, `scripts/plano-time.cjs`, `scripts/rastro-local.cjs` e a referência `skills/executar/references/repo-conduzido.md`. Nada diz que um repositório real já está ligado: o mapa de verdade vem depois do merge.
