# Plano: Livro de repos fora do git, em ~/.rainforest

Design: docs/rainforest/design/2026-12-06-livro-fora-do-git.md

Base: `origin/main` em `75678132`. A tabela de origem da migração é a da branch `origin/fluxo/livro-icm` (`ce43c080`). Ela tem 95 linhas de dado: as 93 da main e as 2 do ICM.

Os 18 relatórios de repo do D4 são chamados de **LISTA-D4** abaixo. Os 17 primeiros estão em `origin/main:relatorios/`; o último está só na `origin/fluxo/livro-icm`:
`2026-08-21-batedor-proposta-de-testador-robusto.md`, `2026-08-25-avaliacao-christopherkahler-base.md`, `2026-08-26-batedor-seis-repos-indicados.md`, `2026-08-28-batedor-repos.md`, `2026-09-23-batedor-doze-repos-indicados.md`, `2026-09-23-fast-jev-e-laya-poda-por-classificador.md`, `2026-09-29-batedor-strands-reef-flowsint.md`, `2026-10-09-batedor-revisitas-e-busca.md`, `2026-10-10-anti-slop-tres-repos.md`, `2026-10-10-claude-cockpit-troca-de-conta.md`, `2026-10-16-batedor-buscas-e-revisitas.md`, `2026-10-17-buildpartner-plugin.md`, `2026-10-23-batedor-ronda.md`, `2026-10-24-releitura-do-livro.md`, `2026-11-06-salvos-instagram.md`, `2026-12-02-harness2.md`, `2026-12-02-obscura.md`, `2026-12-06-icm-van-clief.md`.

## O que não pode quebrar
- O `ideias.jsonl` e os outros arquivos da raiz de dados não são tocados. A tarefa 7 grava só `livro-de-repos.jsonl`, `.livro-backups/` e `relatorios-repos/`.
- `conferir-livro-de-repos.cjs --arquivo <tabela.md>` continua aceitando a tabela markdown, porque as fixtures da bateria e a migração usam esse formato.
- Nenhum dado se perde. A tarefa 8 só apaga a tabela e os relatórios do repo depois que a tarefa 7 provar 95 linhas, 18 relatórios e todo `relatorio` apontando para arquivo existente.
- O batedor sem `relatorios-repos/` na raiz continua devolvendo as propostas de `relatorios/` do plugin, sem erro.
- O backup leva os 11 itens de hoje e mais 2: `livro-de-repos.jsonl` e `relatorios-repos`.

## Tarefas

### 1. conferir-livro-de-repos lê JSONL e exporta o classificador [tipo: implementar]
atende: D2, D8
arquivos: `scripts/conferir-livro-de-repos.cjs`, `scripts/testa-conferir-livro-de-repos.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz scripts | reaproveito classificarVeredito de scripts/conferir-livro-de-repos.cjs:173 e extrairTabelaAvaliados de scripts/conferir-livro-de-repos.cjs:232
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-livro-de-repos.cjs`
  de: `cels: [o.repo, o.data, o.veredito]`
  para: `cels: [o.repo, o.data, "fora da ancora"]`
  bateria: `bash scripts/testa-conferir-livro-de-repos.sh`
  fixture: `testa-conferir-livro-de-repos.sh, caso novo "JSONL: veredito fora do vocabulario pos-corte sai exit 2"`
prova: `bash -c 'd=$(mktemp -d); printf "%s\n" "{\"repo\":\"a/b\",\"data\":\"2026-12-01\",\"veredito\":\"talvez\"}" > "$d/l.jsonl"; node scripts/conferir-livro-de-repos.cjs --arquivo "$d/l.jsonl"; r=$?; rm -rf "$d"; test $r -eq 2'`
pronto quando:
- com um `.jsonl` de uma linha `{"repo":"a/b","data":"2026-12-01","veredito":"Instalar: talvez"}`, o `conferir-livro-de-repos.cjs --arquivo <arquivo>` imprime `VEREDITO FORA DO VOCABULÁRIO (1)` e sai com exit 2;
- com `"veredito":"Instalar → Enxertar: enxerta"`, imprime `APROVADO` e sai com exit 0;
- com uma segunda linha `{quebrado`, sai com exit 1 e cita `linha 2`;
- com `RFM_ROOT` numa pasta vazia e sem `--arquivo`, imprime `livro vazio: <RFM_ROOT>/livro-de-repos.jsonl` e sai com exit 0.

Provado pelo comando da `prova:` e pelos casos novos da bateria.

Forma exigida:
- Nova função `linhasDoJsonl(texto)`, que devolve `{ linhas }` ou `{ erro }`:
  - cada linha não vazia vira `{ numeroNoArquivo: i + 1, cels: [o.repo, o.data, o.veredito], bruta: linha }`, com a expressão `cels:` escrita literalmente assim, porque ela é o alvo da mutação;
  - linha que não é JSON dá `{ erro: "linha <n> não é JSON válido: <trecho>" }`;
  - arquivo sem linha nenhuma dá `{ linhas: [] }`, e o `main` imprime `APROVADO — nenhuma recusa entre as 0 linha(s)...` com exit 0.
- No `main`, `.jsonl` no fim do caminho chama `linhasDoJsonl`; qualquer outro caminho chama `extrairTabelaAvaliados`, que fica como está.
- O padrão sem `--arquivo` vira `path.join(RAIZ, "livro-de-repos.jsonl")`. O `RAIZ` é montado exatamente como em `scripts/ideias.cjs:31` (`resolverRaiz({ plugin: path.resolve(__dirname, "..") }).raiz`, caindo na pasta do plugin se falhar).
- Se o padrão não existe, imprime `livro vazio: <caminho>` e sai com exit 0. Se for um `--arquivo` explícito que não existe, continua saindo com exit 1, como hoje.
- `main()` só roda com `if (require.main === module) main();`.
- No fim do arquivo: `module.exports = { classificarVeredito, extrairTabelaAvaliados, linhasDoJsonl, CORTE_PADRAO };`.
- O cabeçalho (linhas 4-5 e 55) e o texto `USO` (linhas 83-87) passam a dizer que o padrão é `<raiz>/livro-de-repos.jsonl` e que `--arquivo` aceita `.jsonl` ou a tabela `.md`.

O caso de integração do fim da bateria, que lia o livro real, passa a ler um `.jsonl` criado no `mktemp`. Ele tem uma linha datada de 2026-08-20 com `"veredito":"olhar de perto"` e uma de 2026-12-01 com veredito válido, e espera exit 0. É o mesmo invariante de hoje: linha pré-corte não é rejulgada.

### 2. livro.cjs: registrar, listar e buscar [tipo: implementar]
atende: D2, D5, D7
arquivos: `scripts/livro.cjs`, `scripts/testa-livro.sh`, `scripts/tempos-baterias.json`
depende de: 1
busca:
- repo | rg "registrar|livro-de-repos.jsonl" scripts hooks | nada sobre o livro; os "registrar" achados são de outros assuntos (ferramentas, encoding, mutação)
- catalogo | listar --raiz scripts | reaproveito gravarBackup de scripts/lib/backup-rotativo.cjs:45 e classificarVeredito de scripts/conferir-livro-de-repos.cjs:173
- catalogo | listar --raiz hooks | reaproveito comTrava de hooks/lib/trava-jsonl.cjs:165 e lerVivo de hooks/lib/trava-jsonl.cjs:175
desfecho: compor
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `const c = classificarVeredito(novo.veredito);`
  para: `const c = { tipo: "ok" };`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "registrar recusa veredito fora do vocabulario pos-corte"`
prova: `bash scripts/testa-livro.sh`
pronto quando: com `RFM_ROOT` numa pasta temporária vazia:
- `echo '{"repo":"a/b","data":"2026-12-01","veredito":"Instalar: instala","reprovou_em":"—","ultimo_push":"2026-11-30"}' | node scripts/livro.cjs registrar` sai com exit 0 e cria `<RFM_ROOT>/livro-de-repos.jsonl` com 1 linha;
- a mesma entrada de novo sai com exit 2 e a mensagem cita `--revisita`;
- com `--revisita`, sai com exit 0, e a linha 2 tem `"revisita_de":"2026-12-01"`;
- com `"veredito":"Instalar: talvez"`, sai com exit 2 e cita `instala | nao instala`; com `"veredito":"talvez"` (sem trilha), também sai com exit 2, com o motivo de trilha ausente do classificador;
- `node scripts/livro.cjs buscar A/B` imprime as 2 linhas;
- `node scripts/livro.cjs listar --contar` imprime `2`;
- `listar` sem o arquivo imprime `livro vazio` e sai com exit 0.

Provado pelos casos homônimos da bateria, lidos linha a linha.

Forma exigida:
- **Raiz:** `RAIZ` como em `scripts/ideias.cjs:31`; `ALVO = <RAIZ>/livro-de-repos.jsonl`; backups em `<RAIZ>/.livro-backups`; trava `<RAIZ>/.livro.lock`, via `comTrava` de `hooks/lib/trava-jsonl.cjs`.
- **Subcomandos:** `registrar [--revisita]`, `listar [--contar]`, `buscar <termo>`, `importar --tabela <arquivo.md>` (tarefa 3) e `--help`. Subcomando desconhecido ou ausente imprime o uso e sai com exit 1.
- **Entrada do `registrar`:** um objeto JSON lido inteiro do stdin. `--revisita` é flag sem valor.
- **Campos aceitos:** `repo`, `data`, `veredito` (obrigatórios) e `reprovou_em`, `ultimo_push`, `relatorio` (opcionais, string). O `revisita_de` é escrito pelo script, nunca pela entrada. Nenhum outro campo é aceito.
- **Gravação:** copia a `gravar()` de `scripts/ideias.cjs:252`: escrita em `.tmp` + `renameSync`, releitura, conferência byte a byte das linhas não-alvo e reversão pelo backup se algo falhar. **Exceção:** se o `ALVO` não existe, cria a raiz com `fs.mkdirSync(RAIZ, { recursive: true })`, pula o `gravarBackup` (ele lança erro quando a origem não existe, `scripts/lib/backup-rotativo.cjs:49`) e grava direto. Quando há backup, ele usa `gravarBackup(ALVO, DIR_BACKUP, { teto: 10, prefixo: 'livro' })`.
- **Validação do `registrar`, nesta ordem:**

  | condição | exit | mensagem começa com |
  |---|---|---|
  | stdin não é JSON, ou não é um objeto | 2 | `entrada não é um objeto JSON` |
  | campo fora da lista aceita | 2 | `campo desconhecido: <nome>` |
  | falta `repo`, `data` ou `veredito`, ou algum é string vazia | 2 | `campo obrigatório ausente: <nome>` |
  | `data` fora de `^\d{4}-\d{2}-\d{2}$` | 2 | `data inválida` |
  | `data > CORTE_PADRAO` e `classificarVeredito` não dá `ok` | 2 | `veredito recusado: <motivo do classificador>` |
  | repo já presente sem `--revisita` | 2 | `repo já registrado em <data>; use --revisita` |
  | `--revisita` sem registro anterior do repo | 2 | `--revisita sem registro anterior de <repo>` |

  A checagem de vocabulário é a linha literal `const c = classificarVeredito(novo.veredito);`, seguida de `if (c.tipo !== "ok")`.
- **Mesmo repo:** a comparação usa `repo.trim().toLowerCase()`, e o valor é gravado como veio. Com `--revisita`, `revisita_de` recebe a `data` da última linha do arquivo com o mesmo repo.
- **Saída:** `listar` imprime cada linha do JSONL como está, na ordem do arquivo. `listar --contar` imprime só o número de linhas não vazias. `buscar <termo>` imprime as linhas cujo `repo` contém o termo, sem diferença de maiúsculas e na ordem do arquivo; sem resultado, imprime `nenhum` e sai com exit 0. Sem o arquivo, `listar` e `buscar` imprimem `livro vazio` e saem com exit 0.
- **`tempos-baterias.json`:** ganha `"scripts/testa-livro.sh": <segundos medidos>`.
- **Bateria:** fixtures em `mktemp -d` com `trap` de limpeza e `RFM_ROOT` apontando para lá. Não usa `python3`, e o comentário não cita outra bateria com extensão.

### 3. livro.cjs importar a tabela markdown [tipo: implementar]
atende: D3, D4
arquivos: `scripts/livro.cjs`, `scripts/testa-livro.sh`
depende de: 2
busca:
- repo | rg "importar|migrar" scripts | nada que leia a tabela do livro, fora o conferir-livro-de-repos
- catalogo | listar --raiz scripts | reaproveito extrairTabelaAvaliados de scripts/conferir-livro-de-repos.cjs:232
desfecho: estender
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `if (vivas.length > 0) throw new Erro(`
  para: `if (false) throw new Erro(`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "importar recusa destino que ja tem linhas"`
prova: `bash scripts/testa-livro.sh`
pronto quando: com uma tabela de fixture de 4 linhas sob `## Avaliados`, em que:
- `x/y` aparece em 2026-08-01, 2026-09-01 e 2026-10-01;
- uma linha cita `relatorios/2026-10-10-anti-slop-tres-repos.md`, que está na LISTA-D4;
- outra cita `relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md`, que está fora dela,

o resultado de `node scripts/livro.cjs importar --tabela <fixture.md>` é:
- imprime `importadas: 4` e grava as 4 linhas na ordem da tabela;
- as linhas de 2026-09-01 e 2026-10-01 de `x/y` levam `revisita_de` `2026-08-01` e `2026-09-01`, respectivamente;
- a linha da LISTA-D4 leva `"relatorio":"relatorios-repos/2026-10-10-anti-slop-tres-repos.md"`;
- a linha do trava-verde leva `"relatorio":"relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md"`;
- os textos de `reprovou_em` ficam idênticos às células da tabela;
- rodar de novo sai com exit 2 e não muda o arquivo: o sha256 é o mesmo antes e depois.

Provado pelos casos da bateria.

Forma exigida:
- **Leitura da tabela:** `extrairTabelaAvaliados`, importada de `./conferir-livro-de-repos.cjs`.
- **Colunas para campos:** `Repo`→`repo` (sem as crases das pontas; o resto fica como está, inclusive ` (ex-...)`), `Data`→`data`, `Veredito`→`veredito`, `Reprovou em`→`reprovou_em` e `Último push visto`→`ultimo_push`. Coluna vazia ou `—` é gravada como está.
- **`relatorio`:** é o primeiro `relatorios/<nome>.md` citado em qualquer célula da linha. Se `<nome>.md` está na LISTA-D4, vira `relatorios-repos/<nome>.md`; se não está, fica `relatorios/<nome>.md`; sem citação, o campo fica ausente. A LISTA-D4 é uma constante no `livro.cjs`, com os 18 nomes do topo deste plano.
- **`revisita_de`:** para a 2ª ocorrência em diante do mesmo repo (comparado como na tarefa 2), recebe a `data` da ocorrência anterior mais próxima na ordem da tabela.
- **Sem rejulgar:** o `importar` não aplica a checagem de vocabulário nem a de duplicata, porque o D3 proíbe rejulgar.
- **Destino com linhas:** `vivas` são as linhas não vazias do `ALVO` atual, e a recusa é a linha literal `if (vivas.length > 0) throw new Erro(`, com exit 2. A gravação usa a mesma rotina da tarefa 2, inclusive a exceção do arquivo que ainda não existe.

### 4. Backup leva o livro e os relatórios de repo [tipo: implementar]
atende: D5
arquivos: `scripts/backup.cjs`, `scripts/testa-backup-gravar.sh`
depende de: nenhuma
busca:
- catalogo | pulado: só acrescenta dois nomes a uma lista que já existe
desfecho: estender
mutacao:
  arquivo: `scripts/backup.cjs`
  de: `  'livro-de-repos.jsonl',`
  para: `  'livro-de-repos-fora.jsonl',`
  bateria: `bash scripts/testa-backup-gravar.sh`
  fixture: `testa-backup-gravar.sh, caso (b), verdade "livro-de-repos.jsonl presente"`
prova: `bash -c 'grep -qF "livro-de-repos.jsonl" scripts/backup.cjs'`
pronto quando: com uma origem temporária contendo `FOCO.md`, `livro-de-repos.jsonl` e `relatorios-repos/a.md`, `node scripts/backup.cjs gravar --origem <origem> --destino <origem>/dest` e depois `unzip -Z1 <origem>/dest/*.zip` listam `livro-de-repos.jsonl` e a entrada de `relatorios-repos` (o `Compress-Archive` grava `relatorios-reposa.md`, com barra invertida, como já faz com `referencias`). Na base, a mesma sequência lista só `FOCO.md`; foi medido na janela principal em 2026-12-06.

Forma exigida:
- `ITENS_BACKUP` (linha 37) ganha `'livro-de-repos.jsonl',` depois de `'ideias.jsonl',` e `'relatorios-repos',` depois de `'relatorios',`, e passa de 11 para 13 itens. A lista já aceita diretório (`'referencias'` e `'relatorios'`).
- A `criarOrigem` da bateria (linhas 70-72) cria `livro-de-repos.jsonl` e `relatorios-repos/rr1.txt`, e o caso (b) ganha `verdade "livro-de-repos.jsonl presente"` e `verdade "relatorios-repos/ presente"`, no formato das linhas 126-129.

### 5. Batedor lê o livro e os relatórios de repo pela raiz de dados [tipo: implementar]
atende: D6
arquivos: `vigias/dados-batedor-repos.js`, `scripts/testa-dados-batedor-repos.sh`, `vigias/batedor-repos.md`
depende de: 2
busca:
- catalogo | listar --raiz vigias | reaproveito propostasDeRelatorio de vigias/dados-batedor-repos.js:108
desfecho: estender
mutacao:
  arquivo: `vigias/dados-batedor-repos.js`
  de: `const dirs = [path.join(PLUGIN, 'relatorios'), path.join(RAIZ_DADOS || PLUGIN, 'relatorios-repos')];`
  para: `const dirs = [path.join(PLUGIN, 'relatorios')];`
  bateria: `bash scripts/testa-dados-batedor-repos.sh`
  fixture: `testa-dados-batedor-repos.sh, caso novo "proposta em <raiz>/relatorios-repos aparece"`
prova: `bash -c 'grep -qF "relatorios-repos" vigias/dados-batedor-repos.js'`
pronto quando:
- **Com relatório na raiz:** com `RFM_ROOT` numa raiz fabricada que tem `relatorios-repos/2026-12-06-z.md` contendo `**P1 — Proposta da raiz**`, a saída do `dados-batedor-repos.js` lista `Proposta da raiz`.
- **Sem a pasta:** a mesma execução sem `relatorios-repos/` lista as propostas do plugin fabricado como hoje, sem nenhuma linha nova no stderr.

Provado pelos dois casos da bateria.

Forma exigida em `vigias/dados-batedor-repos.js`:
- Em `propostasDeRelatorio()` (linha 108), a linha `const dir = path.join(PLUGIN, 'relatorios');` vira a linha literal `const dirs = [path.join(PLUGIN, 'relatorios'), path.join(RAIZ_DADOS || PLUGIN, 'relatorios-repos')];`.
- Cada pasta é lida com o mesmo `try/catch` de hoje, e pasta ausente conta como vazia.
- Os arquivos `.md` das duas pastas são unidos em pares `{ dir, f }`, ordenados por `f` em ordem decrescente (o `.sort().reverse()` de hoje sobre o nome), e os 4 primeiros são pegos.
- Nome repetido nas duas pastas conta duas vezes.
- O campo `relatorio` da proposta continua sendo o nome sem `.md`.
- Os comentários da linha 10 (fonte 2) e das linhas 106-107 passam a dizer: os relatórios de avaliação de repo moram em `<raiz de dados>/relatorios-repos/` (D4), e os outros em `relatorios/` do plugin.

Forma exigida em `vigias/batedor-repos.md`:
- **Linhas 40-42:** a leitura do livro vira "Rode `node C:\Projetos\rainforest-mind\scripts\livro.cjs buscar <owner/repo>`: repo que já aparece não se reavalia nesta ronda". As referências às seções de método do livro (linhas 30-32, 46-51, 58, 65 e 84) continuam apontando para `vigias/livro-de-repos.md`, porque o método fica no repo.
- **Linhas 53-56:** o relatório passa a ser gravado em `<raiz de dados>/relatorios-repos/AAAA-MM-DD-batedor-<assunto>.md`, e cada repo avaliado é registrado com `node C:\Projetos\rainforest-mind\scripts\livro.cjs registrar`, um objeto JSON por repo no stdin, com os campos da tarefa 2.
- **Linhas 63-70:** a catraca manual sai. O `registrar` já recusa o veredito errado com exit 2; corrija a entrada e registre de novo.
- **Linhas 72-74:** o passo "Commite e publique os dois" sai inteiro. O dado mora fora do git.
- **Seção 5 (linhas 76-87):** a saída (a), "atualize só data e push visto", vira "registre de novo com `livro.cjs registrar --revisita`".

### 6. conferir-versao deixa de isentar o livro [tipo: implementar]
atende: D8
arquivos: `scripts/conferir-versao.cjs`, `scripts/testa-conferir-versao.sh`
depende de: nenhuma
busca:
- catalogo | pulado: troca o conteúdo de uma constante que já existe
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-versao.cjs`
  de: `const ARQUIVOS_REGISTRO = [];`
  para: `const ARQUIVOS_REGISTRO = ["vigias/livro-de-repos.md"];`
  bateria: `bash scripts/testa-conferir-versao.sh`
  fixture: `testa-conferir-versao.sh, bloco "so livro de repos e relatorio mudaram" (linhas 473-488 na base)`
prova: `bash -c '! grep -qF "\"vigias/livro-de-repos.md\"" scripts/conferir-versao.cjs'`
pronto quando:
- **Livro e relatório:** num clone de fixture em que só mudaram `vigias/livro-de-repos.md` e `relatorios/x.md`, `node scripts/conferir-versao.cjs --teto 999` sai com exit 2 e `nao e' maior`. O livro agora é método e chega ao cache.
- **Só relatório:** com só `relatorios/x.md` mudado, sai com exit 0 e `nada que o cache execute`.

Provado pelos dois casos da bateria.

Forma exigida:
- A linha 223, hoje `const ARQUIVOS_REGISTRO = ["vigias/livro-de-repos.md"];`, vira `const ARQUIVOS_REGISTRO = [];`.
- O comentário das linhas 218-221 ganha a frase: "Em 2026-12-06 o livro saiu desta lista: os dados foram para a raiz de dados (design livro-fora-do-git, D1) e o que sobrou no repo é método, que chega ao cache."
- Toda mensagem do arquivo que diga que o livro dispensa bump passa a citar só `relatorios/` e o estado de fluxo.
- Na bateria, o bloco das linhas 473-488 passa a esperar exit 2 e `nao e' maior`. Um caso novo, só com `relatorios/x.md`, espera exit 0 e `nada que o cache execute`. O caso das linhas 490-498 (livro mais vigia) continua esperando exit 2.

### 7. Migração real para a raiz do Luís [tipo: configurar]
atende: D3, D4, D5
arquivos: `<raiz>/livro-de-repos.jsonl`, `<raiz>/relatorios-repos/` (fora do repo; quem roda é a janela principal, não o executor)
depende de: 3, 4
mutacao: n/a
  motivo: operação única sobre o dado do usuário; o comportamento que ela usa (importar) já tem a mutação da tarefa 3
pronto quando: com a tabela de `git show origin/fluxo/livro-icm:vigias/livro-de-repos.md` gravada no scratchpad:
- `node scripts/livro.cjs importar --tabela <ela>` imprime `importadas: 95`;
- `node scripts/livro.cjs listar --contar` imprime `95`;
- `node scripts/conferir-livro-de-repos.cjs` sem flags, lendo o JSONL da raiz, imprime `APROVADO` e sai com exit 0;
- `ls ~/.rainforest/relatorios-repos | wc -l` imprime `18`;
- o sha256 de cada um dos 18 bate com o do `git show <ref>:relatorios/<nome>` correspondente: `origin/main` para os 17 e `origin/fluxo/livro-icm` para o do ICM;
- um laço `node -e` sobre o JSONL confere que todo `relatorio` presente aponta para arquivo existente: `relatorios-repos/*` em `~/.rainforest` e `relatorios/*` no repo. Ele imprime `relatorios ok: <n>` e `quebrados: 0`.

### 8. Livro no repo fica só com o método, e os relatórios de repo saem [tipo: docs]
atende: D1, D4
arquivos: `vigias/livro-de-repos.md`, `relatorios/2026-08-21-batedor-proposta-de-testador-robusto.md`, `relatorios/2026-08-25-avaliacao-christopherkahler-base.md`, `relatorios/2026-08-26-batedor-seis-repos-indicados.md`, `relatorios/2026-08-28-batedor-repos.md`, `relatorios/2026-09-23-batedor-doze-repos-indicados.md`, `relatorios/2026-09-23-fast-jev-e-laya-poda-por-classificador.md`, `relatorios/2026-09-29-batedor-strands-reef-flowsint.md`, `relatorios/2026-10-09-batedor-revisitas-e-busca.md`, `relatorios/2026-10-10-anti-slop-tres-repos.md`, `relatorios/2026-10-10-claude-cockpit-troca-de-conta.md`, `relatorios/2026-10-16-batedor-buscas-e-revisitas.md`, `relatorios/2026-10-17-buildpartner-plugin.md`, `relatorios/2026-10-23-batedor-ronda.md`, `relatorios/2026-10-24-releitura-do-livro.md`, `relatorios/2026-11-06-salvos-instagram.md`, `relatorios/2026-12-02-harness2.md`, `relatorios/2026-12-02-obscura.md`
depende de: 7
mutacao: n/a
  motivo: remoção de dado e de prosa; o comportamento de quem lê o livro é mutado nas tarefas 1, 2 e 5
pronto quando:
- **Seções que ficam:** em `vigias/livro-de-repos.md` continuam, com o texto intacto, o topo (título e parágrafos até a primeira `##`) e as 8 seções de método: "Trilha: a âncora escolhe antes da busca", "Cascata: Instalar → Enxertar → Ler", "Perguntas de Enxertar e de Ler", "Vocabulário de veredito: sete strings, fechado", "Formato da linha: o caminho da cascata", "Revisita por trilha final", "As seis perguntas" e "Por que a pergunta 4 aceita código, e não só issue (2026-08-12)". Prova: o `git diff origin/main -- vigias/livro-de-repos.md` não tem linha `-` dentro delas.
- **Seções que saem:** "Fila da primeira rodada do batedor — encerrada em 2026-08-12", "Rodada apoio-ao-dev, lote 1 (2026-10-24)" e "Rodada salvos-instagram (2026-11-06)".
- **Seção "## Avaliados":** fica sem nenhuma linha de tabela. Prova: `awk '/^## Avaliados/{f=1;next} /^## /{f=0} f && /^\| /' vigias/livro-de-repos.md | wc -l` imprime `0`. No lugar entra um parágrafo que diz:
  - onde o dado mora: `<raiz de dados>/livro-de-repos.jsonl`, e os relatórios em `<raiz de dados>/relatorios-repos/`;
  - como registrar: `node scripts/livro.cjs registrar`, com `--revisita` para reavaliação;
  - como consultar: `listar` e `buscar`;
  - o que o `registrar` recusa: veredito fora do vocabulário em data posterior a 2026-08-25, e repo repetido sem `--revisita`. Ele não promete conferir o texto do motivo, o que fica com a regra 12 (D7).
- **Relatórios:** os 17 listados em `arquivos:` saem com `git rm`. `relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md` continua lá. Prova: `ls relatorios | wc -l` imprime `26`, contra 43 na base.

### 9. Consumidores, README e versão [tipo: docs]
atende: D8
arquivos: `skills/plano/references/campo-busca.md`, `GLOSSARIO.md`, `scripts/validar-colhidas.py`, `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `vigias/livro-de-repos.md`, `vigias/batedor-repos.md`
depende de: 2, 6, 8
mutacao: n/a
  motivo: prosa e um predicado de colheita sem bateria; os comportamentos novos são mutados nas tarefas 1 a 6
pronto quando:
- **`campo-busca.md`:** na linha 28, o exemplo vira `- livro | livro.cjs buscar search-first | ECC skills/search-first é prosa sem checador`. Na linha 63, o canal `livro` passa a ser descrito como `node scripts/livro.cjs buscar <termo>`. A linha 175, que aponta o método de `enxertar` em `vigias/livro-de-repos.md`, fica como está.
- **`GLOSSARIO.md`:** na linha 39, "a linha dele em `vigias/livro-de-repos.md` tem o veredito" vira "o registro dele no livro (`livro.cjs buscar trailhq/Graft`) tem o veredito". A linha 38 ("Onde mora") fica, porque o método continua em `vigias/livro-de-repos.md`. `node scripts/conferir-glossario.cjs --exigir --caminhos` sai com exit 0.
- **`scripts/validar-colhidas.py`:** na linha 170, `existe("vigias/livro-de-repos.md")` vira `existe("scripts/livro.cjs")`.
- **README:** a tabela de scripts ganha a linha do `scripts/livro.cjs`, com os subcomandos `registrar [--revisita]`, `listar [--contar]`, `buscar <termo>` e `importar --tabela`, e com os exits 0, 1 e 2 como a tarefa 2 define. Cada subcomando e flag citados aparecem na saída de `node scripts/livro.cjs --help`.
- **Versão:** `.claude-plugin/plugin.json` vai para `2.25.0`, e o `CHANGELOG.md` ganha uma entrada `2.25.0` no topo, no formato das anteriores, dizendo que o livro de repos foi para a raiz de dados.
- **`node scripts/conferir-versao.cjs`:** sai com exit 0 na branch.
- **Citações que a tarefa 8 deixou sem alvo** (emenda de 2026-12-06, achada na integração da 8):
  - `vigias/livro-de-repos.md:25`: `É o defeito que a seção "Fila da primeira rodada", mais abaixo neste livro, já documenta:` vira `É o defeito que a primeira rodada do batedor, encerrada em 2026-08-12, documentou:`; o resto do parágrafo fica.
  - `vigias/batedor-repos.md:32`: `o defeito que a seção "Fila da primeira rodada" do mesmo livro já` vira `o defeito que a primeira rodada do batedor, encerrada em 2026-08-12, já`; o resto da frase fica.
  - `vigias/batedor-repos.md:55`: o trecho `<raiz de dados>/relatorios-repos/` vira `<raiz>/relatorios-repos/`, e logo depois da frase entra: `A raiz é ~/.rainforest, ou a pasta de RFM_ROOT quando definida.`
  - `vigias/batedor-repos.md:56`: `com os campos da tarefa 2 (data, veredito, **em` + `qual pergunta reprovou**, último push visto)` vira `com os campos repo, data, veredito, reprovou_em (**em qual pergunta reprovou**), ultimo_push e, havendo relatório, relatorio`.
  - Prova: `grep -n -e "Fila da primeira rodada" -e "tarefa 2" -e "raiz de dados>" vigias/livro-de-repos.md vigias/batedor-repos.md` não imprime nada (exit 1).

### 10. Correções da revisão, rodada 1 [tipo: implementar]
atende: D1, D2, D3, D5, D6, D8
arquivos: `.codex-plugin/plugin.json`, `README.md`, `vigias/livro-de-repos.md`, `vigias/batedor-repos.md`, `docs/vigias.md`, `scripts/backup.cjs`, `scripts/livro.cjs`, `scripts/conferir-livro-de-repos.cjs`, `scripts/testa-livro.sh`, `scripts/testa-conferir-livro-de-repos.sh`, `.gitignore`
depende de: 9
busca:
- catalogo | listar --raiz scripts | reaproveito extrairTabelaAvaliados de scripts/conferir-livro-de-repos.cjs:232
desfecho: estender
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `if (!cabecalhoOk) throw new Erro(`
  para: `if (false) throw new Erro(`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "importar recusa tabela com cabecalho fora da ordem"`
prova: `bash scripts/testa-versao.sh`
pronto quando: cada item abaixo, provado pelo comando ao lado.

1. **Versão em todo lugar:** `.codex-plugin/plugin.json` passa para `"version": "2.25.0"`, e o selo da linha 7 do `README.md` também (o `2.24.0` do `src` e o do `alt`). Prova: `bash scripts/testa-versao.sh` sai com exit 0 e `falhou: 0`.
2. **Sobras de texto no livro:** em `vigias/livro-de-repos.md`:
   - na linha 159, as duas ocorrências de `<raiz de dados>/` viram `<raiz>/`;
   - na linha 90, `das 40 linhas com data da tabela "Avaliados" abaixo,` vira `das 40 linhas com data que o livro tinha naquela época,`;
   - na linha 99, `A linha da tabela "Avaliados" registra` vira `Cada registro do livro (\`scripts/livro.cjs\`) registra`;
   - na linha 139, `e a tabela "Avaliados" que segue,` vira `e os registros do livro,`.

   Prova: `grep -n -e 'tabela "Avaliados"' -e "raiz de dados>" vigias/livro-de-repos.md` não imprime nada.
3. **Outras sobras de texto:**
   - `docs/vigias.md:10`: `com o veredito acumulado em \`vigias/livro-de-repos.md\`` vira `com o veredito acumulado no livro de repos da raiz de dados (\`scripts/livro.cjs\`)`.
   - `scripts/backup.cjs:9-11`: a lista do comentário ganha `livro-de-repos.jsonl` depois de `ideias.jsonl,` e `relatorios-repos/` depois de `relatorios/`.
   - `vigias/batedor-repos.md`, no passo 5 (linha 65): depois de `No livro, só é devida quando` entra a frase `(liste os candidatos com \`node C:\Projetos\rainforest-mind\scripts\livro.cjs listar\`)`.
4. **Raiz sem marcador:** em `scripts/livro.cjs` e `scripts/conferir-livro-de-repos.cjs`, a montagem do `RAIZ` deixa de cair na pasta do plugin. A forma vira `resolverRaiz({ plugin }).raiz || path.join(os.homedir(), ".rainforest")`, e o `catch` cai no mesmo `path.join(os.homedir(), ".rainforest")`. O `.gitignore` ganha, junto das linhas do `ideias.jsonl` (linhas 13-30), `livro-de-repos.jsonl`, `.livro-backups/`, `.livro.lock` e `relatorios-repos/`. Prova: `git check-ignore livro-de-repos.jsonl .livro-backups/x .livro.lock relatorios-repos/x.md` imprime as 4 entradas.
5. **`importar` confere a tabela:**
   - **Cabeçalho:** a primeira linha da tabela tem de ter, normalizadas por `trim`, as células `Repo`, `Data` e `Veredito` nas posições 1 a 3. Se não tiver, exit 1 com `cabeçalho da tabela inesperado: <células>`, pela linha literal `if (!cabecalhoOk) throw new Erro(`. Isso cobre também a tabela sem cabeçalho.
   - **Linhas de dado:** cada linha tem `repo` não vazio (sem as crases) e `data` em `AAAA-MM-DD`. Se não tiver, exit 1 com `linha <n> da tabela: <motivo>`, e nada é gravado.

   O `Erro` aqui é o mesmo que o handler trata sem stack (item 6).
6. **Linha JSON que não é objeto e erro sem stack:**
   - **No `livro.cjs`:** a leitura do livro trata como corrompida a linha cujo `JSON.parse` não devolve um objeto simples (`null`, número, string, array). Nesse caso sai com exit 1 e `erro: livro corrompido na linha <n>`.
   - **No `conferir-livro-de-repos.cjs`:** `linhasDoJsonl` devolve `{ erro: "linha <n> não é objeto JSON" }` (exit 1).
   - **Handler do `livro.cjs`:** imprime `erro: <mensagem>` sem stack, com exit 1, para qualquer erro que não seja recusa de validação, inclusive o `Erro` da `hooks/lib/trava-jsonl.cjs` e o erro de reversão da gravação. As recusas de validação da tarefa 2 continuam com exit 2.
7. **Data de verdade:** no `registrar`, a `data` que passa pela regex também precisa ser uma data real. O teste é `new Date(data + "T00:00:00Z").toISOString().slice(0, 10) === data`. Se não for, exit 2 com `data inválida`.
8. **Bateria:** `scripts/testa-livro.sh` ganha os casos:
   - "importar recusa tabela com cabecalho fora da ordem";
   - "importar recusa tabela sem cabecalho";
   - "importar recusa linha de dado sem data valida";
   - "livro com linha null sai 1 sem stack" (o stderr não contém `    at `);
   - "registrar recusa data 2026-13-45".

   `scripts/testa-conferir-livro-de-repos.sh` ganha o caso "JSONL com linha null sai 1". As duas saem com exit 0.

### 11. Achados baixos da revisão, rodada 2 [tipo: implementar]
atende: D1, D5, D8
arquivos: `scripts/livro.cjs`, `scripts/testa-livro.sh`, `scripts/conferir-livro-de-repos.cjs`, `README.md`, `vigias/batedor-repos.md`, `vigias/livro-de-repos.md`
depende de: 10
busca:
- catalogo | pulado: correções de texto e um caso de bateria, sem função nova
desfecho: estender
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `return resolverRaiz({ plugin }).raiz || path.join(os.homedir(), ".rainforest");`
  para: `return resolverRaiz({ plugin }).raiz || plugin;`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "sem RFM_ROOT nem marcador, registrar grava em HOME/.rainforest"`
prova-na-base: verde — a base do fluxo ainda não tem livro.cjs; o caso novo só faz sentido sobre o código da tarefa 10
pronto quando:
1. **Caso novo da bateria:** `scripts/testa-livro.sh` ganha o caso "sem RFM_ROOT nem marcador, registrar grava em HOME/.rainforest". Ele roda o `registrar` com `RFM_ROOT` removida do ambiente (`env -u RFM_ROOT`) e com `HOME` e `USERPROFILE` apontando para uma pasta do `mktemp -d` da bateria, a partir de um cwd que também é pasta vazia do `mktemp`. Depois afirma que `<HOME>/.rainforest/livro-de-repos.jsonl` existe com 1 linha e que nenhum `livro-de-repos.jsonl` foi criado na pasta do plugin copiado para a caixa. A catraca da mutação acima fica vermelha nesse caso.
2. **`README.md:269`:**
   - a raiz passa a ser descrita como "`RFM_ROOT`; sem ela, `<projeto>/.rainforest` quando tem `FOCO.md` ou `ideias.jsonl`, senão `~/.rainforest`";
   - os exits passam a ser "**0** ok; **2** recusa de validação (veredito fora do classificador, repo repetido sem `--revisita`, data inválida) e `importar` em livro que já tem linhas; **1** uso, tabela recusada no `importar`, livro corrompido ou gravação revertida".
3. **`vigias/batedor-repos.md:56-57`:**
   - `e, havendo relatório, relatorio.` vira `e, havendo relatório, relatorio (caminho relativo à raiz, como relatorios-repos/AAAA-MM-DD-batedor-<assunto>.md).`;
   - `A raiz é ~/.rainforest, ou a pasta de RFM_ROOT quando definida.` vira `A raiz é a pasta de RFM_ROOT quando definida; senão, <projeto>/.rainforest quando tem FOCO.md ou ideias.jsonl; senão, ~/.rainforest.`.
4. **`scripts/conferir-livro-de-repos.cjs:330`:** `na tabela "Avaliados"` vira `no livro`.
5. **`vigias/livro-de-repos.md:103`:** `A coluna "Reprovou em" passa a ser lida` vira `O campo \`reprovou_em\` passa a ser lido`.

Provas:
- `bash scripts/testa-livro.sh` com exit 0, contendo o caso novo;
- `grep -n 'na tabela "Avaliados"' scripts/conferir-livro-de-repos.cjs` sem saída;
- `grep -n 'coluna "Reprovou em"' vigias/livro-de-repos.md` sem saída.

## Fora do plano (janela principal, no fechar)
- **Memória `repo-que-ele-traz-vai-pro-livro`:** passa a dizer "registrar pelo `livro.cjs`, relatório em `<raiz>/relatorios-repos/`".
- **Branch `fluxo/livro-icm` e worktree `livro-icm`:** removidos por caminho depois que a tarefa 7 conferir as 2 linhas e o relatório do ICM na raiz.
- **Ideia `fila-do-livro-de-repos-e-prosa-que-ninguem-le`:** colhida, porque a Fila saiu do repo.

## Desvio do D8, aprovado pelo Luís em 2026-12-06
O D8 dizia que o caso de integração passaria a usar "uma fixture com as 93 linhas". Essa cópia devolveria o histórico ao repo público, que é justamente o que o D1 tira de lá. A tarefa 1 usa uma fixture pequena com o mesmo invariante, e o livro real é conferido pela tarefa 7.
