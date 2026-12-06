# Plano: Livro de repos fora do git, em ~/.rainforest

Design: docs/rainforest/design/2026-12-06-livro-fora-do-git.md

Base: `origin/main` em `75678132`. A tabela de origem da migração é a da branch `origin/fluxo/livro-icm` (`ce43c080`): 95 linhas de dado, ou seja, as 93 da main mais as 2 do ICM.

## O que não pode quebrar
- O `ideias.jsonl` e os outros arquivos da raiz de dados não são tocados. A tarefa 7 grava só `livro-de-repos.jsonl` e `relatorios-repos/`.
- `conferir-livro-de-repos.cjs --arquivo <tabela.md>` continua aceitando a tabela markdown, porque as fixtures da bateria e a migração usam esse formato.
- Nenhum dado se perde. A tarefa 8 só apaga a tabela e os relatórios do repo depois que a tarefa 7 provar 95 linhas e 18 relatórios na raiz.
- O batedor sem `relatorios-repos/` na raiz continua devolvendo as propostas de `relatorios/` do plugin, sem erro.
- O backup continua levando os 11 itens de hoje.

## Tarefas

### 1. conferir-livro-de-repos lê JSONL e exporta o classificador [tipo: implementar]
atende: D2, D8
arquivos: `scripts/conferir-livro-de-repos.cjs`, `scripts/testa-conferir-livro-de-repos.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz scripts | reaproveito classificarVeredito de scripts/conferir-livro-de-repos.cjs:157 e extrairTabelaAvaliados de scripts/conferir-livro-de-repos.cjs:216
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-livro-de-repos.cjs`
  de: `cels: [o.repo, o.data, o.veredito]`
  para: `cels: [o.repo, o.data, "fora da ancora"]`
  bateria: `bash scripts/testa-conferir-livro-de-repos.sh`
  fixture: `testa-conferir-livro-de-repos.sh, caso novo "JSONL: veredito fora do vocabulario pos-corte sai exit 2"`
prova: `bash -c 'd=$(mktemp -d); printf "%s\n" "{\"repo\":\"a/b\",\"data\":\"2026-12-01\",\"veredito\":\"talvez\"}" > "$d/l.jsonl"; node scripts/conferir-livro-de-repos.cjs --arquivo "$d/l.jsonl"; r=$?; rm -rf "$d"; test $r -eq 2'`
pronto quando: com um arquivo `.jsonl` com uma linha `{"repo":"a/b","data":"2026-12-01","veredito":"talvez"}`, o `conferir-livro-de-repos.cjs --arquivo <arquivo>` imprime `VEREDITO FORA DO VOCABULÁRIO (1)` e sai com exit 2. Com a mesma linha usando `"veredito":"Instalar → Enxertar: enxerta"`, imprime `APROVADO` e sai com exit 0. Provado pelo comando da `prova:` e pela variante aprovada.

Forma exigida:
- O JSONL é lido por uma função `linhasDoJsonl(texto)`. Ela devolve objetos no mesmo formato de `extrairTabelaAvaliados`, montados pela expressão literal `cels: [o.repo, o.data, o.veredito]`, que é o alvo da mutação.
- A escolha entre JSONL e markdown é feita pela extensão do arquivo (`.jsonl`).
- O padrão sem `--arquivo` passa a ser `<raiz>/livro-de-repos.jsonl`, com a raiz vinda de `resolverRaiz({ plugin })` de `hooks/lib/raiz.cjs`, do mesmo jeito que `scripts/ideias.cjs:31`.
- Se o arquivo padrão não existe, sai com exit 0 e `livro vazio: <caminho>`, porque cada usuário nasce sem livro (D5).
- `main()` só roda com `require.main === module`.
- `module.exports = { classificarVeredito, extrairTabelaAvaliados, linhasDoJsonl, CORTE_PADRAO }`.

O caso de integração do fim da bateria, que lia o livro real, passa a ler um JSONL de fixture criado no `mktemp`, com uma linha pré-corte de veredito livre e uma pós-corte válida. Fica de pé o caso "linha pré-corte com veredito inventado passa". Ver a `Q` no fim do plano sobre esta troca.

### 2. livro.cjs: registrar, listar e buscar [tipo: implementar]
atende: D2, D5, D7
arquivos: `scripts/livro.cjs`, `scripts/testa-livro.sh`, `scripts/tempos-baterias.json`
depende de: 1
busca:
- repo | rg "registrar|livro-de-repos.jsonl" scripts hooks | nada sobre o livro; os "registrar" achados são de outros assuntos (ferramentas, encoding, mutação)
- catalogo | listar --raiz scripts | reaproveito gravarBackup de scripts/lib/backup-rotativo.cjs:45 e classificarVeredito de scripts/conferir-livro-de-repos.cjs:157
- catalogo | listar --raiz hooks | reaproveito comTrava de hooks/lib/trava-jsonl.cjs:165 e lerVivo de hooks/lib/trava-jsonl.cjs:175
desfecho: compor
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `const c = classificarVeredito(novo.veredito);`
  para: `const c = { tipo: "ok" };`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "registrar recusa veredito fora do vocabulario pos-corte"`
prova: `bash scripts/testa-livro.sh`
pronto quando: com `RFM_ROOT` apontando para uma pasta temporária vazia:
- `echo '{"repo":"a/b","data":"2026-12-01","veredito":"Instalar: instala","reprovou_em":"—","ultimo_push":"2026-11-30"}' | node scripts/livro.cjs registrar` sai com exit 0 e cria `<RFM_ROOT>/livro-de-repos.jsonl` com 1 linha;
- a mesma entrada de novo sai com exit 2 e a mensagem cita `--revisita`;
- com `"veredito":"talvez"` sai com exit 2 e cita o vocabulário de `instalar`;
- `node scripts/livro.cjs buscar a/b` imprime a linha;
- `node scripts/livro.cjs listar` sem o arquivo imprime `livro vazio` e sai com exit 0.

Provado pelos casos homônimos em `bash scripts/testa-livro.sh`, lidos linha a linha.

Forma exigida:
- A raiz vem de `resolverRaiz` exatamente como em `scripts/ideias.cjs:31`.
- A gravação copia `gravar()` de `scripts/ideias.cjs:252`: backup com `gravarBackup(..., { prefixo: 'livro' })` em `<raiz>/.livro-backups`, escrita via `.tmp` + `rename`, releitura e conferência de que as linhas não-alvo ficaram idênticas byte a byte. Se falhar, reverte.
- Trava em `<raiz>/.livro.lock`, via `comTrava`.
- Campos: `repo`, `data` (AAAA-MM-DD) e `veredito` são obrigatórios; `reprovou_em`, `ultimo_push`, `relatorio` e `revisita_de` são opcionais.
- A checagem de vocabulário só vale para `data > CORTE_PADRAO` e é a linha literal `const c = classificarVeredito(novo.veredito);`.
- Repo já presente sem `--revisita` dá exit 2. Com `--revisita`, grava `revisita_de` com a data da última linha do mesmo repo.
- `tempos-baterias.json` ganha `"scripts/testa-livro.sh"` com o tempo medido.
- A bateria não usa `python3`, segue a memória `python-pelo-nome-em-caso-de-bateria`, e o comentário dela não cita outra bateria com extensão.

### 3. livro.cjs importar a tabela markdown [tipo: implementar]
atende: D3, D4
arquivos: `scripts/livro.cjs`, `scripts/testa-livro.sh`
depende de: 2
busca:
- repo | rg "importar|migrar" scripts | nada que leia a tabela do livro, fora o conferir-livro-de-repos
- catalogo | listar --raiz scripts | reaproveito extrairTabelaAvaliados de scripts/conferir-livro-de-repos.cjs:216
desfecho: estender
mutacao:
  arquivo: `scripts/livro.cjs`
  de: `if (vivas.length > 0) throw new Erro(`
  para: `if (false) throw new Erro(`
  bateria: `bash scripts/testa-livro.sh`
  fixture: `testa-livro.sh, caso "importar recusa destino que ja tem linhas"`
prova: `bash scripts/testa-livro.sh`
pronto quando: com uma tabela de fixture de 4 linhas, em que uma delas repete o repo de outra e outra cita `relatorios/2026-10-10-x.md`:
- `node scripts/livro.cjs importar --tabela <fixture.md>` grava 4 linhas e imprime `importadas: 4`;
- a segunda ocorrência do repo leva `revisita_de` com a data da primeira;
- a linha que citava o relatório leva `"relatorio":"relatorios-repos/2026-10-10-x.md"`;
- o texto das células `reprovou_em` fica idêntico ao da tabela;
- rodar o `importar` de novo sai com exit 2 sem mudar o arquivo, com o mesmo sha256 antes e depois.

Provado pelos casos do `testa-livro.sh`.

Forma exigida:
- As colunas viram campos na ordem `Repo`→`repo` (sem as crases), `Data`→`data`, `Veredito`→`veredito`, `Reprovou em`→`reprovou_em` e `Último push visto`→`ultimo_push`.
- O `relatorio` é o primeiro `relatorios/<nome>.md` citado em qualquer célula, reescrito para `relatorios-repos/<nome>.md`.
- O `importar` não aplica a checagem de vocabulário, porque o D3 manda não rejulgar.
- A recusa de destino que já tem linhas é a linha literal `if (vivas.length > 0) throw new Erro(`.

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
pronto quando: com uma origem temporária contendo `FOCO.md`, `livro-de-repos.jsonl` e `relatorios-repos/a.md`, `node scripts/backup.cjs gravar --origem <origem> --destino <origem>/dest` e depois `unzip -Z1 <origem>/dest/*.zip` listam `livro-de-repos.jsonl` e `relatorios-repos/a.md`. Na base, a mesma sequência lista só `FOCO.md`; foi medido na janela principal em 2026-12-06. A lista `ITENS_BACKUP` aceita diretório (`'referencias'` e `'relatorios'` já estão lá), então `'relatorios-repos'` entra como diretório. A `criarOrigem` da bateria passa a criar os dois itens, e o caso (b) ganha as duas `verdade`.

### 5. Batedor lê os relatórios de repo pela raiz de dados [tipo: implementar]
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
- **Com relatório na raiz:** com `RFM_ROOT` numa raiz fabricada que tem `relatorios-repos/2026-12-06-z.md` contendo `**P1 — Proposta da raiz**`, a saída do `dados-batedor-repos.js` lista `Proposta da raiz` junto com as propostas de `relatorios/` do plugin fabricado. Os 4 mais recentes são contados sobre a união das duas pastas, ordenada pelo nome do arquivo.
- **Sem a pasta:** a mesma execução sem `relatorios-repos/` lista só as do plugin e não imprime erro.

Provado pelos dois casos da bateria.

O que muda no texto:
- O comentário das linhas 106-107 passa a dizer que os relatórios de avaliação moram na raiz de dados (D4) e os outros no plugin.
- Em `vigias/batedor-repos.md`, a instrução de escrever a linha no livro e rodar a catraca (linhas 58-70) passa a mandar registrar com `node <plugin>/scripts/livro.cjs registrar` e gravar o relatório em `<raiz>/relatorios-repos/`.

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
pronto quando: num clone de fixture em que só mudaram `vigias/livro-de-repos.md` e `relatorios/x.md`, `node scripts/conferir-versao.cjs --teto 999` sai com exit 2 e `nao e' maior`. O livro agora é método e chega ao cache. Com só `relatorios/x.md` mudado, sai com exit 0 e `nada que o cache execute`. Provado pelos dois casos da bateria: o bloco das linhas 473-488 é invertido para esperar exit 2, e ganha o caso só de relatório. O comentário das linhas 218-221 ganha uma linha dizendo que o livro saiu da lista em 2026-12-06 porque os dados foram para a raiz (D1).

### 7. Migração real para a raiz do Luís [tipo: configurar]
atende: D3, D4, D5
arquivos: `<raiz>/livro-de-repos.jsonl`, `<raiz>/relatorios-repos/` (fora do repo; quem roda é a janela principal, não o executor)
depende de: 3, 4
mutacao: n/a
  motivo: operação única sobre o dado do usuário; o comportamento que ela usa (importar) já tem a mutação da tarefa 3
pronto quando: com a tabela de `git show origin/fluxo/livro-icm:vigias/livro-de-repos.md` gravada no scratchpad:
- `node scripts/livro.cjs importar --tabela <ela>` imprime `importadas: 95`;
- `node scripts/livro.cjs listar --contar` imprime `95`;
- `node scripts/conferir-livro-de-repos.cjs`, sem flags, lendo o JSONL da raiz, imprime `APROVADO` e sai com exit 0;
- `ls ~/.rainforest/relatorios-repos | wc -l` imprime `18`.

Os 18 relatórios são os 17 nomeados no D4, copiados de `origin/main:relatorios/`, mais `2026-12-06-icm-van-clief.md`, tirado de `origin/fluxo/livro-icm`. O sha256 de cada cópia é igual ao do `git show` correspondente; a conferência é feita por laço, e a saída é colada na evidência.

### 8. Livro no repo fica só com o método, e os relatórios de repo saem [tipo: docs]
atende: D1, D4
arquivos: `vigias/livro-de-repos.md`, `relatorios/2026-08-21-batedor-proposta-de-testador-robusto.md`, `relatorios/2026-08-25-avaliacao-christopherkahler-base.md`, `relatorios/2026-08-26-batedor-seis-repos-indicados.md`, `relatorios/2026-08-28-batedor-repos.md`, `relatorios/2026-09-23-batedor-doze-repos-indicados.md`, `relatorios/2026-09-23-fast-jev-e-laya-poda-por-classificador.md`, `relatorios/2026-09-29-batedor-strands-reef-flowsint.md`, `relatorios/2026-10-09-batedor-revisitas-e-busca.md`, `relatorios/2026-10-10-anti-slop-tres-repos.md`, `relatorios/2026-10-10-claude-cockpit-troca-de-conta.md`, `relatorios/2026-10-16-batedor-buscas-e-revisitas.md`, `relatorios/2026-10-17-buildpartner-plugin.md`, `relatorios/2026-10-23-batedor-ronda.md`, `relatorios/2026-10-24-releitura-do-livro.md`, `relatorios/2026-11-06-salvos-instagram.md`, `relatorios/2026-12-02-harness2.md`, `relatorios/2026-12-02-obscura.md`
depende de: 7
mutacao: n/a
  motivo: remoção de dado e de prosa; o comportamento de quem lê o livro é mutado nas tarefas 1, 2 e 5
pronto quando:
- **Seções que ficam:** em `vigias/livro-de-repos.md` continuam, com o texto intacto, as 8 seções de método que o D1 nomeia. Prova: `git diff origin/main -- vigias/livro-de-repos.md` não tem linha `-` dentro delas.
- **Seções que saem:** "Fila da primeira rodada", "Rodada apoio-ao-dev, lote 1" e "Rodada salvos-instagram" não existem mais.
- **Seção "## Avaliados":** passa a ter 0 linhas de tabela (`awk '/^## Avaliados/{f=1;next} /^## /{f=0} f && /^\| /' vigias/livro-de-repos.md | wc -l` imprime `0`) e um parágrafo que diz onde o dado mora (`<raiz>/livro-de-repos.jsonl`), como registrar (`node scripts/livro.cjs registrar`) e como consultar (`listar`, `buscar`).
- **Relatórios:** os 17 relatórios listados em `arquivos:` não existem em `relatorios/`, e `relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md` continua lá. Prova: `ls relatorios | wc -l` imprime `26`, contra 43 na base.
- **Coerência com o D7:** o parágrafo novo diz que o `registrar` recusa veredito fora do vocabulário e repo repetido sem `--revisita`, e não promete conferir o texto. Conferido lendo o parágrafo contra o D7.

### 9. Consumidores, README e versão [tipo: docs]
atende: D8
arquivos: `skills/plano/references/campo-busca.md`, `GLOSSARIO.md`, `scripts/validar-colhidas.py`, `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`
depende de: 2, 6, 8
mutacao: n/a
  motivo: prosa e um predicado de colheita sem bateria; os comportamentos novos são mutados nas tarefas 1 a 6
pronto quando:
- **`campo-busca.md`, linhas 28, 63 e 175:** o canal `livro` aponta para `node scripts/livro.cjs buscar <termo>`, e a linha de `enxertar` continua apontando o método em `vigias/livro-de-repos.md`, que fica no repo.
- **`GLOSSARIO.md:39`:** o cenário do `trailhq/Graft` deixa de dizer "a linha dele em `vigias/livro-de-repos.md`" e passa a citar o registro na raiz.
- **`node scripts/conferir-glossario.cjs --exigir --caminhos`:** sai com exit 0.
- **`scripts/validar-colhidas.py:170`:** `existe("vigias/livro-de-repos.md")` vira `existe("scripts/livro.cjs")`.
- **README:** a tabela de scripts ganha a linha do `scripts/livro.cjs`, com os quatro modos e os exits 0 e 2, coerentes com o `--help` real. Confere-se rodando `node scripts/livro.cjs --help` e comparando.
- **Versão:** `.claude-plugin/plugin.json` vai para `2.25.0`, e o `CHANGELOG.md` ganha a entrada da 2.25.0.
- **`node scripts/conferir-versao.cjs`:** sai com exit 0 na branch.

## Fora do plano (janela principal, no fechar)
- **Memória `repo-que-ele-traz-vai-pro-livro`:** passa a dizer "registrar pelo `livro.cjs`, relatório em `<raiz>/relatorios-repos/`".
- **Branch `fluxo/livro-icm` e worktree `livro-icm`:** removidos por caminho depois que a tarefa 7 conferir as 2 linhas e o relatório do ICM na raiz.
- **Ideia `fila-do-livro-de-repos-e-prosa-que-ninguem-le`:** é colhida, porque a Fila saiu do repo.

## Q sobre o D8
O D8 dizia que o caso de integração passaria a usar "uma fixture com as 93 linhas". Uma cópia das 93 linhas como fixture devolveria o histórico ao repo público, que é justamente o que o D1 tira de lá. A tarefa 1 usa uma fixture pequena, e o livro real é conferido pela tarefa 7, na máquina do Luís.
