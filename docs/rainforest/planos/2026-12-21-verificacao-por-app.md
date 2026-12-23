# Plano: Verificação por app: a skill que sobe, dirige e prova cada app

Design: docs/rainforest/design/2026-12-21-verificacao-por-app.md

## O que não pode quebrar
- `marcar --estagio verificar --status ok` continua gravando em todo projeto, com ou sem skill de verificação: o que entra é um aviso no stderr, nunca uma recusa.
- Nenhuma das baterias que copiam `scripts/estado.cjs` para uma caixa quebra por falta de arquivo novo: a lib do aviso só é carregada se existir ao lado.
- Nenhum dos arquivos versionados cita cliente, credencial ou detalhe interno do projeto piloto: este repositório é público.

## Quem faz o quê
As tarefas 1 e 2 são código e vão para o `executor`. As tarefas 3 a 6 são da janela principal: são texto de método e o piloto, que pede navegador e o contexto do projeto. Elas não são briefing de agente.

## Tarefas

### 1. Conferidor da skill de verificação [tipo: implementar]
atende: D2, D4, D5, D11
arquivos: `scripts/lib/skill-de-app.cjs`, `scripts/conferir-skill-de-app.cjs`, `scripts/testa-conferir-skill-de-app.cjs`, `scripts/testa-conferir-categoria.sh`, `scripts/testa-backup-estado.sh`, `scripts/testa-estado-principal.sh`, `scripts/testa-importar-claude-mem.sh`, `scripts/testa-registrar-erro.sh`
depende de: nenhuma
busca:
- repo | rg "verificar-|SECOES|skills/verificar" scripts hooks | nada que leia skill de projeto; conferir-glossario.cjs é o molde de CLI com exit 0/1/2
- catalogo | listar --raiz scripts | nada equivalente; `ehPasta` e `ehArquivo`, de uma linha, existem em conferir-caixas.cjs, que roda ao ser carregado e não os exporta: cópia mantida, para a lib não depender de uma CLI
- repo | rg "taskkill|pkill" hooks | `formaPorNome`, de `hooks/gate-matar-por-nome.cjs`: já reconhece as formas de matar por nome; a lib reusa, para o conferidor não aprovar o que o gate barra
- livro | livro.cjs buscar pstack | cursor/plugins: a skill de lá é só prosa, sem conferidor
desfecho: construir
mutacao:
  arquivo: `scripts/lib/skill-de-app.cjs`
  de: `const SECOES_SKILL = ['Subir', 'Conferir', 'Dirigir', 'Prova', 'Limpar', 'Ajudantes'];`
  para: `const SECOES_SKILL = ['Subir', 'Conferir', 'Dirigir', 'Prova', 'Ajudantes'];`
  bateria: `node scripts/testa-conferir-skill-de-app.cjs`
  fixture: caso "sem a seção Limpar é recusada"
prova: `node scripts/testa-conferir-skill-de-app.cjs`
pronto quando: com uma pasta `.claude/skills/verificar-loja/` completa num repositório temporário, `conferir` sai 0; e com cada defeito da lista abaixo plantado, um por vez, ele sai 1 nomeando o arquivo e a linha — provado por `node scripts/testa-conferir-skill-de-app.cjs` devolvendo `0 falhas` na última linha e exit 0

Contrato de `scripts/lib/skill-de-app.cjs` (CommonJS, `fs`, `path` e o predicado `formaPorNome` do gate, este carregado só na hora de conferir comando; sem git), que exporta `detectar`, `conferirPasta`, `ehPasta`, `SECOES_SKILL` e `SECOES_FUNCIONALIDADE`:

- `const SECOES_SKILL = ['Subir', 'Conferir', 'Dirigir', 'Prova', 'Limpar', 'Ajudantes'];` nesta forma literal, numa linha só.
- `const SECOES_FUNCIONALIDADE = ['Partes', 'Como chegar', 'Como dirigir', 'Armadilhas'];`
- `detectar(raiz)` devolve, em ordem alfabética, os caminhos relativos com `/` das pastas `.claude/skills/verificar-*` que têm `SKILL.md`, por exemplo `['.claude/skills/verificar-loja']`. Pasta `.claude/skills` ausente devolve `[]`. `.claude/skills/verificar` (sem hífen e nome) não conta.
- `conferirPasta(pasta)` devolve uma lista de `{ arquivo, linha, motivo }`, vazia quando conforme. `arquivo` é relativo à pasta, com `/`. `linha` começa em 1; para algo que falta, é 1. Todo arquivo é lido como UTF-8, com BOM e CRLF aceitos.

O que `conferirPasta` recusa, com o texto do motivo:

1. `SKILL.md` sem frontmatter (a primeira linha tem de ser `---`, com um `---` de fechamento): `frontmatter ausente`. Dentro dele, `name:` diferente do nome da pasta: `name "<x>" não é o nome da pasta "<y>"`; `name:` ausente é a mesma recusa, com `<x>` vazio. `description:` ausente ou vazia: `description vazia`; `>` ou `|` sozinho, com ou sem indicador (`>-`, `|2`) e comentário depois, também conta como vazia, porque só se aceita descrição numa linha. A `linha` é a do campo, ou 1 quando ele falta. Aspas simples ou duplas em volta do valor são tiradas antes de comparar.
2. Para cada seção de `SECOES_SKILL`, no `SKILL.md`: `falta a seção "## <nome>"`; `seção "## <nome>" repetida`; `seção "## <nome>" vazia`. O título casa o texto inteiro depois de `## `, sem os espaços das pontas. Seção vazia é a que, até o próximo `## ` ou o fim, só tem linha em branco, título `###` ou comentário HTML, de uma ou de várias linhas (tire os `<!-- ... -->` do corpo antes de medir). Seção com bloco de código não é vazia. Seção a mais é aceita.
3. `funcionalidades/README.md` ausente: `falta o índice funcionalidades/README.md`. Nenhum outro `.md` em `funcionalidades/`: `nenhuma funcionalidade mapeada`. Funcionalidade é cada `.md` direto em `funcionalidades/`, menos o `README.md`; subpasta não conta.
4. Índice contra arquivos: os links `](<nome>.md)` do README (aceita `./` na frente e `#ancora` no fim; ignora link com `://` e link que sai da pasta, isto é, com `/` depois de tirado o `./`). Link em comentário HTML, em bloco de código ou entre crases não é link. Arquivo sem link: `funcionalidade "<nome>.md" fora do índice`, apontando o README. Link sem arquivo: `o índice cita "<nome>.md", que não existe`. O mesmo arquivo citado duas vezes: `"<nome>.md" repetido no índice`, na linha da segunda citação.
5. Cada arquivo de funcionalidade leva as seções de `SECOES_FUNCIONALIDADE`, com as mesmas três recusas do item 2.
6. Marcador por preencher, em qualquer `.md` da pasta, dentro ou fora de bloco de código: `TODO:`, `TBD`, `FIXME` (caixa alta exata, palavra inteira), `a definir` (qualquer caixa), `<app>`, `<comando>`, `<funcionalidade>` e `<preencher...>`. Motivo: `marcador por preencher: "<texto achado>"`. `<pid>` e outros parâmetros não contam. "Ajuda a definir o preço" também é recusado: fica assim, porque a recusa diz a linha e trocar a palavra custa menos que deixar passar um passo por preencher.
7. Comando que encerra processo por nome: as mesmas formas que o `gate-matar-por-nome` barra, pelo predicado dele (`taskkill` com `/IM` ou `/FI "IMAGENAME ..."`, `pkill`, `killall`, `Stop-Process` por nome, `Get-Process x | Stop-Process`, `kill $(pgrep x)`, `pgrep x | xargs kill`), mais o `taskkill`, o `pkill`, o `killall` e o `Stop-Process -Name` escritos em qualquer ponto da linha, para pegar o comando partido em argumentos (`spawn('taskkill', ['/IM', ...])`). Vale nas linhas de bloco de código dos `.md` e nas linhas dos arquivos `.sh`, `.bash`, `.ps1`, `.cmd`, `.bat`, `.cjs`, `.mjs`, `.js`, `.ts` e `.py` da pasta, em qualquer subpasta, e também dentro de texto entre aspas. Linha que termina em `\`, crase, `^` ou `|` é lida junto com a de baixo, e a recusa sai na linha em que o comando começa. Motivo: `encerra processo por nome: "<linha>"`. Não vale em prosa nem em crase simples (a skill precisa poder escrever "nunca use `pkill`"), nem em comentário: `#` no shell, `::` e `rem` em `.cmd` e `.bat`, `#`, `//` ou `*` nos demais (`*)` no começo da linha de `.md` é ramo de `case`, não comentário). `kill <nome>` não conta em arquivo de código nem entre aspas, onde costuma ser prosa.

   Ficam de fora, de propósito (D11: isto pega esquecimento, não disfarce): o nome que passa por variável antes (`PIDS=$(pgrep x); kill $PIDS`), o comando partido em argumentos ao longo de várias linhas, o encerramento por porta e o script sem extensão conhecida.

Título dentro de bloco de código cercado (três ou mais crases, ou `~~~`) não conta como seção. A cerca vale também recuada, em item de lista e em citação, e fecha com o mesmo caractere, pelo menos o mesmo comprimento e até 3 colunas além do recuo da abertura. Comentário HTML e bloco de código são lidos juntos, linha a linha: `<!--` dentro de bloco é código, bloco dentro de comentário não é código, e `<!--` entre crases ou sem `-->` adiante é texto. A lista sai em ordem: `SKILL.md` primeiro, depois os outros arquivos em ordem alfabética, e dentro de cada um pela linha.

`scripts/conferir-skill-de-app.cjs` é a linha de comando, com `// @categoria: sensor` na segunda linha, como `scripts/conferir-glossario.cjs`:

- `detectar [--raiz <dir>]`: imprime `skill: <caminho>` por achado, ou `sem skill de verificação`. Exit 0 nos dois casos. Raiz padrão: diretório atual.
- `conferir --pasta <dir>`: sem defeito, imprime `ok: <dir>` e sai 0. Com defeito, imprime cada um no stderr como `<arquivo>:<linha>: <motivo>` e sai 1. Pasta que não existe, ou sem `SKILL.md`, sai 2.
- Verbo desconhecido, flag desconhecida, flag repetida, flag sem valor, `--raiz` que não é pasta ou `conferir` sem `--pasta`: imprime o uso no stderr e sai 2.

A bateria `scripts/testa-conferir-skill-de-app.cjs` monta cada caso em `fs.mkdtempSync(os.tmpdir())`, roda a linha de comando de verdade com `spawnSync(process.execPath, ..., { windowsHide: true })`, apaga a pasta no fim, imprime `ok  <caso>` ou `NOK <caso>: <detalhe>` por caso, fecha com `<n> ok, <m> falhas` e sai 1 se `m > 0`. Casos: a skill completa; uma completa com CRLF e BOM; cada recusa dos itens 1 a 7, conferindo exit 1 e o motivo; os vizinhos legítimos (prosa que proíbe `pkill`, `<pid>`, `Stop-Process -Id`, `taskkill /PID`, `## Limpar` dentro de bloco de código não vale como seção, seção a mais aceita); `detectar` com zero, uma e duas skills e com `.claude/skills/verificar/SKILL.md`; e os usos errados.

As quatro baterias `.sh` de `backup-estado.ps1`, `estado.cjs`, `importar-claude-mem` e `registrar-erro` copiam `scripts/lib` para uma caixa sem `hooks/gate-matar-por-nome.cjs`. Cada uma leva só a linha `# caixa-sem:` com o motivo, que o `conferir-caixas` exige desde que a lib passou a reusar o predicado do gate.

### 2. Aviso do verificar sem prova no app [tipo: implementar]
atende: D10, D11
arquivos: `scripts/lib/aviso-prova-app.cjs`, `scripts/estado.cjs`, `scripts/testa-aviso-prova-app.cjs`
depende de: 1
busca:
- repo | rg "aviso: item opcional" scripts | scripts/estado.cjs, bloco do território: mesmo lugar e mesma forma de aviso
- catalogo | listar --raiz scripts | nada equivalente
desfecho: construir
mutacao:
  arquivo: `scripts/lib/aviso-prova-app.cjs`
  de: `if (skills.length === 0) return null;`
  para: `if (skills.length !== 0) return null;`
  bateria: `node scripts/testa-aviso-prova-app.cjs`
  fixture: caso "skill no projeto e sem prova_app avisa e grava"
prova: `node scripts/testa-aviso-prova-app.cjs`
pronto quando: com um repositório temporário que tem `.claude/skills/verificar-loja/SKILL.md` e um fluxo pronto para fechar o `verificar`, `estado.cjs marcar --estagio verificar --status ok` sem `prova_app` sai 0, grava `ok` e imprime `aviso:` com o nome da skill no stderr; com `prova_app` completo não imprime — provado por `node scripts/testa-aviso-prova-app.cjs` devolvendo `0 falhas` na última linha e exit 0

`scripts/lib/aviso-prova-app.cjs` exporta `avisoProvaApp({ raiz, extra })`, que devolve um texto de uma linha, sem o prefixo `aviso:`, ou `null`:

- `const skills = detectar(raiz);`, com `detectar` de `./skill-de-app.cjs`, e em seguida `if (skills.length === 0) return null;` nesta forma literal.
- `extra.prova_app` ausente ou que não é objeto (lista conta como não-objeto): `o projeto tem skill de verificação (<skills separadas por vírgula>) e o --json veio sem "prova_app": dirija o app e cite {"skill","funcionalidade","evidencia"}, ou declare {"nao_se_aplica":"<motivo>"}`.
- `nao_se_aplica` com texto não vazio: `null`.
- Senão, junta o que falta, nesta ordem, com `; `: `skill` que não é o nome da pasta (`verificar-loja`) nem o caminho de nenhuma das detectadas (`"skill" não é uma das detectadas (<skills>)`); `funcionalidade` vazia (`"funcionalidade" vazia`); `evidencia` vazia ou caminho que não existe, relativo a `raiz` ou absoluto (`"evidencia" não aponta para arquivo ou pasta que existe`). Nada faltando: `null`. Faltando: `prova_app incompleto: <lista>`.

Em `scripts/estado.cjs`, no `marcar`: depois da chave que fecha o `if (estagioDoMapa && fs.existsSync(scriptTerritorio))` e antes da chave que fecha o bloco do status terminal-positivo em volta dele. Fora do `if` do território, porque o aviso não depende do `territorio.cjs`. Só quando `estagio === 'verificar'` e `status === 'ok'`: se `scripts/lib/aviso-prova-app.cjs` existe, carrega e chama com `raiz: raizCodigo || RAIZ` e `extra`, dentro de `try/catch` que troca o erro por uma linha de aviso (o exit não muda, e a falha não some em silêncio), e imprime `aviso: <texto>` no stderr quando vier texto. O `require` usa uma variável com o caminho, na forma que o bloco `libChecagensBaratas` já usa. Nenhum `process.exit` entra.

A bateria monta o repositório em `mkdtemp`, com `git init` e um commit, e usa o `scripts/estado.cjs` real por `spawnSync`, com `RFM_ESTADO_ROOT` apontando para a caixa e `windowsHide: true`. O arquivo `docs/rainforest/estado/<slug>.json` é escrito direto, com `design`, `plano`, `executar` e `revisar` já fechados e sem arquivo de plano no disco (a catraca de mutação só roda quando ele existe); copie o formato do que `scripts/testa-estado-territorio.sh` grava. O `--json` do `verificar` leva `comando` citando um sensor e `saida` não vazia: `{"comando":"node scripts/conferir-skill-de-app.cjs conferir --pasta x","saida":"ok: x","prova_app":...}`. Recusa que não esteja prevista aqui se resolve no estado da caixa, nunca no `estado.cjs`. Casos: sem skill no projeto não avisa; skill e sem `prova_app` avisa e grava; `prova_app` completo não avisa; `nao_se_aplica` com motivo não avisa, e vazio avisa; evidência que não existe avisa; skill que não é a detectada avisa; `status reprovado` não avisa; e outro estágio (`design aprovado` ou `executar`) não avisa. Em todo caso de aviso, confere exit 0 e o estado gravado. Sem a lib ao lado, testada numa cópia de `scripts/` e `hooks/lib/` sem o arquivo, o `marcar` grava sem aviso. Lib que lança erro vira a linha de aviso da falha, e o `marcar` grava. Com `--raiz`, a skill e a evidência são procuradas nessa árvore, não na do estado.

### 3. A skill verificacao-por-app [tipo: docs]
atende: D1, D2, D3, D4, D6, D7, D8, D9, D13, D14
arquivos: `skills/verificacao-por-app/SKILL.md`, `skills/verificacao-por-app/references/manter.md`, `skills/verificacao-por-app/references/exemplo.md`, `scripts/testa-conferir-skill-de-app.cjs`
depende de: 1
mutacao: n/a
  motivo: é texto de método; o que é mecânico nele mora no conferidor da tarefa 1
pronto quando: com o exemplo de `references/exemplo.md` extraído para uma pasta `verificar-loja`, `node scripts/conferir-skill-de-app.cjs conferir --pasta <pasta>` sai 0, e as seções que a skill manda escrever são as mesmas de `SECOES_SKILL` e `SECOES_FUNCIONALIDADE` — provado por `node scripts/testa-conferir-skill-de-app.cjs` devolvendo `0 falhas` com o caso "o exemplo da skill passa no conferidor", e por `bash scripts/testa-teto-skills.sh` saindo 0

Conteúdo: `SKILL.md` traz a escolha do modo, a entrevista do repositório em cinco perguntas (D3), os limites de base, porta, credencial e encerramento (D7, D8), o formato (D4), a rodada de prova antes da entrega (D6), a rota barata (D13) e a origem (D14). `references/manter.md` traz os três resultados e a passada (D9). `references/exemplo.md` traz uma skill inteira de um app fictício: cada arquivo é a linha `<!-- arquivo: <caminho> -->` seguida de um bloco cercado por quatro crases. O extrator é uma função da bateria, acrescentada nesta tarefa junto do caso, que também confere que os títulos do exemplo são exatamente os de `SECOES_SKILL` e `SECOES_FUNCIONALIDADE`.

### 4. O verificar procura a skill do app [tipo: docs]
atende: D10
arquivos: `skills/verificar/SKILL.md`
depende de: 2
mutacao: n/a
  motivo: texto da skill; o comportamento é da tarefa 2
pronto quando: com o texto novo de `skills/verificar/SKILL.md`, os campos citados (`skill`, `funcionalidade`, `evidencia`, `nao_se_aplica`) são os que `scripts/lib/aviso-prova-app.cjs` lê e o texto diz que é aviso, não trava — provado por `bash scripts/testa-teto-skills.sh` devolvendo exit 0 e pela leitura dos dois arquivos no `revisar`

A seção nova, `## Prova no app`, entra entre `## Território` e `## Fechamento`. Diz: como achar a skill (`conferir-skill-de-app.cjs detectar`), quando segui-la (a entrega muda tela ou comportamento que o usuário vê), o campo `prova_app` com um exemplo de `--json`, o `nao_se_aplica` com motivo, e que a falta dele avisa e não trava.

### 5. Piloto num app real [tipo: pesquisar]
atende: D3, D6, D7, D8, D12, D13
arquivos: `docs/rainforest/relatorios/2026-12-21-piloto-verificacao-por-app.md`, `skills/verificacao-por-app/SKILL.md`, `skills/verificacao-por-app/references/manter.md`, `skills/verificacao-por-app/references/exemplo.md`
depende de: 3
mutacao: n/a
  motivo: é o uso da peça num app de verdade; o resultado é o relatório e a skill gerada, que entra pelo PR do projeto piloto
pronto quando: com a skill gerada no projeto piloto seguida do começo ao fim, o app sobe com banco e porta próprios, uma funcionalidade é dirigida pela tela, a prova continua no disco depois da limpeza e a base de desenvolvimento fica igual — provado por `node scripts/conferir-skill-de-app.cjs conferir --pasta <skill gerada>` saindo 0 e pelas saídas coladas no relatório (busca na base de desenvolvimento pelo que só a verificação cria, com zero achados, e lista de containers e portas depois da limpeza)

O critério pedia a contagem das tabelas antes e depois. Foi trocado em 23/12/2026: outra sessão usa a mesma base, e a contagem muda sem culpa da verificação.

O nome e o caminho do piloto ficam fora deste arquivo de propósito: o repositório é público. A skill gerada nasce num worktree do projeto piloto e sai por PR de lá. O relatório tem quatro partes: o que foi gerado, a rodada de ponta a ponta, o que o texto não dizia e foi corrigido, e o que ficou sem prova. Saída colada troca nome de projeto, tabela e container por nome neutro. Base de desenvolvimento parada antes do piloto se confere pelo estado do container (mesmo `FinishedAt`, ainda parado), sem ligá-la para contar tabela. O que o piloto ensinar volta para os três arquivos da skill nesta mesma tarefa (D12).

### 6. Versão, README e notas [tipo: docs]
atende: D1, D5, D10
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 4, 5
mutacao: n/a
  motivo: documentação e número de versão
pronto quando: com a versão 2.45.0 nos dois manifestos, no README e no CHANGELOG, a tabela de skills cita `verificacao-por-app` e a de scripts cita `conferir-skill-de-app.cjs` — provado por `node scripts/conferir-versao.cjs` saindo 0

A versão era a 2.42.0, que saiu em outro PR enquanto este esperava o piloto (23/12/2026). A 2.40.0 continua reservada para o trabalho em andamento em outra branch, e o CHANGELOG já diz isso na 2.41.0. O `README.en.md` fica fora: ele retrata a 2.5.2.
