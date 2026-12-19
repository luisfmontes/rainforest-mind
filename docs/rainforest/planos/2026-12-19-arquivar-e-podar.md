# Plano: Arquivo de ideias colhidas e poda da memória substituída

Design: docs/rainforest/design/2026-12-19-arquivar-e-podar.md

## O que não pode quebrar
- Nenhuma linha de ideia e nenhuma observação some. A conta tem que fechar: vivo + arquivo antes = vivo + arquivo depois, e cada linha movida chega igual, byte a byte.
- O `ideias.jsonl` continua sendo escrito só pelo `ideias.cjs`, com trava, backup e conferência, e o `ideias-arquivo.jsonl` segue a mesma regra.
- Baterias de caixa de areia copiam `ideias.cjs`, `setup.cjs` e `memoria.cjs` levando só algumas libs (`testa-ideias.sh`, `testa-backup-rotativo.sh`, `testa-setup.sh`, `testa-ponte*.sh`, `testa-importar-claude-mem.sh`). Por isso nenhuma lib nova é criada:
  - o leitor do arquivo mora em `hooks/lib/trava-jsonl.cjs`, que as duas baterias de ideias já copiam;
  - em `setup.cjs`, `memoria.cjs`, `varrer.cjs` e `sugerir-elaboracoes.cjs` o `require` dele é preguiçoso, dentro da função que o usa, nunca no topo.
- A remoção de observação passa pelo `DELETE` em `observacoes`, para o gatilho `observacoes_ad` tirar a linha do FTS.
- Bateria `.sh` nova se chama `testa-*.sh`, que é o que o `varrer-baterias.sh` varre, e não cita o nome de outra bateria com extensão, nem em comentário: o caso (n) de `testa-varrer-baterias` reprova.
- Toda bateria nova é hermética: caixa criada com `mktemp -d`, `RFM_ROOT` apontando para ela e `trap` de limpeza. Nunca toca `~/.rainforest` nem a árvore do repositório.
- Agente que grava arquivo não usa `Set-Content` nem `Out-File` do PowerShell.

## Tarefas

### 1. ideias.cjs arquivar, leitor do arquivo e recusa por id arquivado [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `scripts/ideias.cjs`, `hooks/lib/trava-jsonl.cjs`, `scripts/testa-ideias-arquivar.sh`
depende de: nenhuma
busca:
- repo | rg "arquivo\.jsonl|arquivar" scripts hooks | nada reaproveitável: não há arquivo de ideias finais nem comando de arquivar
- catalogo | listar --raiz scripts | reaproveito gravar de scripts/ideias.cjs:265 e lerVivo de hooks/lib/trava-jsonl.cjs:175
- ideias | grep arquivar ideias.jsonl | nenhuma ideia plantada sobre arquivar
desfecho: estender
mutacao:
  arquivo: `scripts/ideias.cjs`
  de: `const FECHADOS = new Set(["colhida", "unificada", "descartada"]);`
  para: `const FECHADOS = new Set(["unificada", "descartada"]);`
  bateria: `bash scripts/testa-ideias-arquivar.sh`
  fixture: `testa-ideias-arquivar.sh, caso "colhida vai para o arquivo"`
prova: `bash scripts/testa-ideias-arquivar.sh`
pronto quando: com uma cópia do `~/.rainforest/ideias.jsonl` real numa caixa `RFM_ROOT`, `node scripts/ideias.cjs arquivar` deixa no `ideias.jsonl` só linhas `plantada`/`em-colheita` e põe as finais em `ideias-arquivo.jsonl`. A soma das duas contagens é igual à contagem de antes, e as linhas movidas são iguais, byte a byte, às originais, conferidas por id. Na mesma caixa:
- `plantar` com um id que está no arquivo sai com exit ≠ 0 e a mensagem cita `ideias-arquivo.jsonl`;
- `editar --id <id arquivado>` sai com exit ≠ 0 e diz que o id "está no ideias-arquivo.jsonl";
- `listar --status colhida --tipo todos` lista o id arquivado;
- um segundo `arquivar` não move nada e sai 0.

Provado por `bash scripts/testa-ideias-arquivar.sh`, que exercita cada item acima, e por esse mesmo roteiro rodado à mão sobre a cópia real.

O que fazer, nesta ordem:

**1. `hooks/lib/trava-jsonl.cjs`** ganha duas funções exportadas no `module.exports`:
   - `caminhoDoArquivo(alvo)` devolve `alvo.replace(/\.jsonl$/, "-arquivo.jsonl")`.
   - `lerComArquivo(alvo)` devolve `{ vivo, arquivo }`, dois arrays de linhas não vazias. Arquivo que não existe vale `[]`, e isso vale também para o vivo.

**2. `scripts/ideias.cjs`, subcomando `arquivar`.** Registrar `arquivar: { options: {}, fn: cmdArquivar }` em `SUBCOMANDOS` (linha 1111).
   - O `cmdArquivar` roda dentro de `comTrava`.
   - Ele separa as linhas do vivo com o filtro **`FECHADOS.has(obj.status)`**, a constante da linha 63, sem filtro próprio.
   - Se não houver nenhuma linha final, imprime `arquivar: nada a mover` e sai 0.
   - Senão, segue estes passos:
     1. Copia o `ideias-arquivo.jsonl` atual, se existir, para `.ideias-backups/ideias-arquivo-<carimbo>.jsonl`, usando `carimboAgora()`.
     2. Grava o arquivo novo, com as linhas antigas mais as movidas no fim e LF final, por `.tmp` + `renameSync`.
     3. Relê o arquivo e confere duas coisas: que a contagem é a antiga mais as movidas, e que cada linha movida está igual, byte a byte.
     4. Chama `gravar(antes, abertas, alvos, "arquivar")`. Em `alvos` vão todos os índices de `antes` (`new Set(antes.map((_, i) => i))`), porque o vivo encolhe.
     5. Se o passo 4 lançar exceção, restaura o arquivo a partir da cópia do passo 1, ou o apaga se ele não existia, e relança.
   - Saída impressa, uma linha cada: `  movidas: <n>`, `  vivo: <antes> -> <depois>`, `  arquivo: <antes> -> <depois>` e `  arquivar: ok`.

**3. Recusa por id (D4)** no wrapper `indicePorId` de `ideias.cjs` (linha 231):
   - Primeiro tenta o vivo, como hoje.
   - Se o id não estiver lá, lê `caminhoDoArquivo(ALVO)`, uma vez só e só nesse caso.
   - Se o id estiver no arquivo, lança `new Erro(\`id '${alvoId}' está no ideias-arquivo.jsonl (status final, arquivado) — não se edita\`)`.
   - Senão, relança o erro original.

**4. `cmdPlantar`** (linha 375) troca a checagem de unicidade por `lerComArquivo(ALVO)`:
   - id presente no vivo mantém a mensagem atual;
   - id presente só no arquivo lança `ja existe ideia com id '<id>' no ideias-arquivo.jsonl — escolha outro`.

**5. `cmdListar`** (linha 938): quando `args.status` é `todos` ou um status de `FECHADOS`, a lista inclui as linhas de `lerComArquivo(ALVO).arquivo`.

**6. Bateria nova `scripts/testa-ideias-arquivar.sh`**, no molde de `testa-backup-rotativo.sh`: caixa, `RFM_ROOT` e cópia de `ideias.cjs`, `hooks/lib/trava-jsonl.cjs`, `hooks/lib/projetos.cjs`, `hooks/lib/resolver-executavel.cjs` e `scripts/lib/backup-rotativo.cjs`. Ela traz um caso por item do "pronto quando", entre eles "colhida vai para o arquivo", e termina com o placar e exit ≠ 0 se algum caso falhar. Nenhum caso afirma sobre o texto do fonte.

### 2. memoria.cjs podar para rainforest-arquivo.db [tipo: implementar]
atende: D6, D7, D8, D9, D10
arquivos: `scripts/memoria.cjs`, `scripts/testa-memoria-podar.sh`
depende de: nenhuma
busca:
- repo | rg "podar|arquivo\.db|ATTACH" scripts | nada reaproveitável: só o backup por VACUUM INTO
- catalogo | listar --raiz scripts | reaproveito fazerBackupDoBanco de scripts/memoria.cjs:1207 e processoVivo de hooks/lib/trava-jsonl.cjs:52
desfecho: estender
mutacao:
  arquivo: `scripts/memoria.cjs`
  de: `r.invalidado_em IS NULL)`
  para: `r.invalidado_em IS NULL AND 0)`
  bateria: `bash scripts/testa-memoria-podar.sh`
  fixture: `testa-memoria-podar.sh, caso "substituida presa a resumo vivo fica"`
prova: `bash scripts/testa-memoria-podar.sh`
pronto quando: com uma cópia do `~/.rainforest/rainforest.db` real numa caixa `RFM_ROOT`:
- `node scripts/memoria.cjs podar --seco` imprime as três linhas de contagem e não muda o banco: o hash fica igual antes e depois.
- `node scripts/memoria.cjs podar` cria um backup em `.rainforest-backups/` e move para `rainforest-arquivo.db` as substituídas sem resumo vivo no grupo, os resumos invalidados e as linhas de `uso_memoria` dessas referências. Por id, vivo + arquivo = antes nas três tabelas.
- Ficam no vivo as substituídas cujo grupo (`projeto`, `consolidada_em`) tem resumo com `invalidado_em IS NULL`.
- O FTS não devolve o conteúdo de uma observação movida, e `PRAGMA integrity_check` dá `ok`.
- O arquivo do banco vivo fica menor depois do VACUUM.
- A trava da manutenção:
  - com `manutencao-<hoje>.lock` contendo o PID de um processo vivo, `podar` sai com exit ≠ 0 sem tocar o banco;
  - com o PID de um processo morto, segue;
  - com a trava vazia ou ilegível, recusa.
- Um segundo `podar` move zero e sai 0.
- `podar --help` imprime o SQL de restauração.

Provado por `bash scripts/testa-memoria-podar.sh`, que monta um banco pequeno com cada caso, e pelo `--seco` sobre a cópia real, que tem de mostrar perto de 8.780 observações. A manutenção diária muda esse número, então o critério é ±2%.

O que fazer:

**1. Ligar o comando.** No `main()` (linha 2540), acrescentar `case 'podar': return cmdPodar();` e incluir `podar` na lista `Use: ...`. As flags são lidas com `process.argv.includes('--seco')` e `process.argv.includes('--help')`.

**2. `--help`** imprime o uso (`node scripts/memoria.cjs podar [--seco]`), uma frase sobre o que move e o SQL de restauração, literal:
```
ATTACH '<raiz>/rainforest-arquivo.db' AS arq;
INSERT INTO observacoes SELECT * FROM arq.observacoes WHERE id = <id>;
INSERT INTO resumos SELECT * FROM arq.resumos WHERE id = <id>;
INSERT INTO uso_memoria SELECT * FROM arq.uso_memoria WHERE ref_id = <id>;
DETACH arq;
```
Por fim sai 0.

**3. Trava (D9), antes de abrir o banco para escrita:**
   - Caminho: `<raiz>/manutencao-<AAAA-MM-DD>.lock`, com a data **local** de hoje, calculada no mesmo formato da função `dataLocalHoje` do hook `memoria-manutencao-session-start.cjs`. Copie a lógica, sem `require` do hook.
   - Arquivo inexistente: segue.
   - Arquivo existente: `const pid = Number(fs.readFileSync(trava, 'utf8').trim())`.
     - `!Number.isInteger(pid) || pid <= 0`: recusa com `podar: trava da manutenção ilegível em <caminho> — tente depois` e exit 1.
     - `processoVivo(pid)` verdadeiro: recusa com `podar: manutenção do dia em curso (PID <pid>) — tente depois` e exit 1.
     - PID morto: segue.
   - **Não** use `donoPid`: a regex dele exige espaço depois do número, e o hook grava o PID puro. O `require` de `processoVivo` (`hooks/lib/trava-jsonl.cjs`) é preguiçoso, dentro de `cmdPodar`.

**4. Seleção, em constantes SQL no topo da função.** `SQL_PODAVEIS_OBS` é:
```
SELECT o.id FROM observacoes o WHERE o.substituida_por IS NOT NULL AND NOT EXISTS (SELECT 1 FROM resumos r WHERE r.projeto = o.projeto AND r.criada_em = o.consolidada_em AND r.invalidado_em IS NULL)
```
Os resumos são `SELECT id FROM resumos WHERE invalidado_em IS NOT NULL`. O uso é `uso_memoria WHERE (origem = 'observacao' AND ref_id IN (<obs movidas>)) OR (origem = 'resumo' AND ref_id IN (<resumos movidos>))`. Os valores de `origem` são `observacao` e `resumo`, conferidos no banco real em 2026-12-19.

**5. `--seco`** abre o banco só para leitura e imprime exatamente três linhas, `observacoes: <n>`, `resumos: <n>` e `uso_memoria: <n>`, e sai 0.

**6. Sem `--seco`:**
   1. `fazerBackupDoBanco(caminhoDb)`; imprime `backup: <caminho>`.
   2. Abre o banco, `ATTACH '<raiz>/rainforest-arquivo.db' AS arq`, **fora** de transação: o SQLite recusa `ATTACH` dentro dela.
   3. Para cada tabela (`observacoes`, `resumos` e `uso_memoria`) que falte em `arq`, pega o `sql` dela em `main.sqlite_master` e o executa trocando `CREATE TABLE <nome>` por `CREATE TABLE arq.<nome>`. Isso mantém PK e UNIQUE, e não cria FTS nem gatilhos.
   4. `BEGIN`; `INSERT OR IGNORE INTO arq.<tabela> SELECT * FROM main.<tabela> WHERE <filtro>` nas três tabelas; `DELETE FROM main.<tabela> WHERE <filtro>`, na ordem uso, resumos e observações; confere que cada `INSERT` + `IGNORE` cobre todo id deletado, contando `SELECT COUNT(*) FROM arq.<tabela> WHERE id IN (...)`; `COMMIT`. Para `uso_memoria`, que não tem `id`, a conta usa `(origem, ref_id, sessao)`.
   5. Erro em qualquer passo dentro da transação: `ROLLBACK`, `DETACH arq`, mensagem `podar: REVERTIDO — <erro>` e exit 1.
   6. `DETACH arq`; `VACUUM`.
   7. Imprime `movidas: observacoes <n>, resumos <n>, uso_memoria <n>`, `banco: <bytes antes> -> <bytes depois>` e `podar: ok`.
   - Repetir o comando é seguro: um segundo `podar` acha zero e imprime `movidas: observacoes 0, resumos 0, uso_memoria 0`.

**7. Bateria nova `scripts/testa-memoria-podar.sh`**, no molde de `testa-memoria-backup.sh`: caixa, `RFM_ROOT` e `node scripts/memoria.cjs iniciar` para criar o esquema. O banco pequeno é montado com `node -e` e `node:sqlite`, com 1 substituída livre, 1 substituída presa a resumo vivo, 1 resumo invalidado e linhas de uso para cada um. Os casos:
   - "substituida livre sai";
   - "substituida presa a resumo vivo fica";
   - "resumo invalidado sai";
   - "uso acompanha";
   - "FTS não acha a movida";
   - "integrity ok";
   - "seco não muda hash";
   - "trava viva recusa", com o PID de `$$`;
   - "trava morta segue", com PID 999999;
   - "trava ilegível recusa";
   - "segunda poda move zero".

### 3. Leitores do histórico e backup leem o arquivo de ideias [tipo: implementar]
atende: D3, D5
arquivos: `scripts/memoria.cjs`, `scripts/varrer.cjs`, `scripts/sugerir-elaboracoes.cjs`, `scripts/setup.cjs`, `scripts/backup.cjs`, `scripts/testa-arquivo-leitores.sh`
depende de: 1, 2
busca:
- repo | rg "ideias\.jsonl" scripts | os leitores do histórico fora do ideias.cjs são reindexar, varrer, sugerir-elaboracoes, setup remover e backup
- catalogo | listar --raiz scripts | reaproveito lerIdeias de scripts/memoria.cjs:1498; o leitor novo vem da tarefa 1
desfecho: estender
mutacao:
  arquivo: `scripts/backup.cjs`
  de: `'ideias-arquivo.jsonl',`
  para: `'ideias-arquivo.jsonl.desligado',`
  bateria: `bash scripts/testa-arquivo-leitores.sh`
  fixture: `testa-arquivo-leitores.sh, caso "backup leva o ideias-arquivo.jsonl"`
prova: `bash scripts/testa-arquivo-leitores.sh`
pronto quando: numa caixa `RFM_ROOT` com uma ideia `colhida` só no `ideias-arquivo.jsonl`, cujo id e título contêm o termo `zarabatana`:
- `node scripts/varrer.cjs --slug t zarabatana`, rodado de dentro de um repositório git temporário da caixa, grava a ideia na seção de ideias de `docs/rainforest/varredura/t.txt` desse repositório;
- `node scripts/sugerir-elaboracoes.cjs` conta uma observação que só existe no arquivo;
- `node scripts/memoria.cjs reindexar` põe o id arquivado em `indice_ideias`;
- `node scripts/setup.cjs --remover-projeto <slug>` recusa quando o slug só aparece em ideia arquivada;
- o zip de `node scripts/backup.cjs` contém `ideias-arquivo.jsonl`.

Provado por `bash scripts/testa-arquivo-leitores.sh`.

A dependência da tarefa 2 existe só porque as duas editam `memoria.cjs`: não rode a 3 em paralelo com a 2.

O que muda em cada arquivo. O `require` de `lerComArquivo` (`../hooks/lib/trava-jsonl.cjs`) é sempre preguiçoso, dentro da função:
- **`memoria.cjs` `lerIdeias(caminhoIdeias)`** (linha 1347): em vez de ler só o arquivo, junta `vivo` e `arquivo` de `lerComArquivo(caminhoIdeias)` e faz o mesmo parse linha a linha de hoje.
- **`varrer.cjs`** (bloco da linha 213): a leitura de `caminhoIdeias` passa a ser `vivo.concat(arquivo)` de `lerComArquivo(caminhoIdeias)`. Com os dois ausentes, a saída continua `(vazio)`, como hoje.
- **`sugerir-elaboracoes.cjs`** (linha 47): o conteúdo lido de `alvo` passa a ser o vivo mais o arquivo ao lado (`lerComArquivo(alvo)`), também quando o caminho vem por argumento. Com os dois ausentes, mantém o erro atual de leitura.
- **`setup.cjs`** (linha 441, `emUso`): usa vivo + arquivo de `lerComArquivo(path.join(raiz, 'ideias.jsonl'))`.
- **`backup.cjs`**: acrescenta `'ideias-arquivo.jsonl',` em `ITENS_BACKUP`, logo depois de `'ideias.jsonl',` (linha 41), e o nome também no comentário de cabeçalho da linha 9. Antes de mexer, procure com `rg "ITENS_BACKUP|ideias\.jsonl" scripts/testa-*.sh` alguma bateria que fixe a lista e acerte-a no mesmo commit.
- **Bateria nova `scripts/testa-arquivo-leitores.sh`**: caixa, `RFM_ROOT` e chamada dos scripts pelo caminho do worktree (`$SRC/scripts/...`), sem copiá-los. Tem um caso por item do "pronto quando", entre eles "backup leva o ideias-arquivo.jsonl". O destino do backup vai para dentro da caixa, pela flag de destino do `backup.cjs`.

### 4. README e versão 2.39.0 [tipo: docs]
atende: D11
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3
mutacao: n/a
  motivo: texto e número de versão, sem comportamento; a coerência é conferida pelo conferir-versao e pela leitura contra o design
pronto quando: com o diff da branch contra `origin/main`:
- os três lugares da versão (`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` e o badge do README) e a seção `## 2.39.0 — <data>` do `CHANGELOG.md` dizem 2.39.0;
- o `CHANGELOG.md` segue o formato das seções 2.38.0 e 2.37.0;
- `node scripts/conferir-versao.cjs` sai 0;
- é um MINOR, porque entram os comandos `arquivar` e `podar` (tabela do `CONTRIBUTING.md`);
- o README descreve os dois comandos, na seção que já documenta o `ideias.cjs` e o `memoria.cjs`, com as mesmas regras do design: quais status vão para o arquivo (D1), o que o podar move e o que fica (D6, D7), backup e VACUUM (D8), a recusa durante a manutenção (D9) e a restauração por SQL (D10). Nenhum número do README contradiz os números do design.

### 5. Correções da revisão 1 [tipo: implementar]
atende: D1, D3, D5, D6, D9, D10
arquivos: `scripts/ideias.cjs`, `scripts/backup.cjs`, `scripts/memoria.cjs`, `vigias/dados-jardineiro-ideias.js`, `scripts/testa-arquivo-leitores.sh`, `scripts/testa-ideias-arquivar.sh`, `scripts/testa-memoria-podar.sh`, `scripts/testa-ponte.sh`, `scripts/testa-ponte-entrevista.sh`, `scripts/testa-ponte-glossario.sh`, `scripts/testa-ponte-sem-foco.sh`, `scripts/testa-setup.sh` (as cinco últimas só ganham trava-jsonl.cjs na caixa, pedido do conferir-caixas no verificar)
depende de: 4
busca:
- catalogo | pulado: correções dentro de funções que já existem (cmdProjetos, cmdArquivar, cmdPodar, ITENS_BACKUP); nenhuma função nova
desfecho: estender
mutacao:
  arquivo: `scripts/backup.cjs`
  de: `'rainforest-arquivo.db',`
  para: `'rainforest-arquivo.db.desligado',`
  bateria: `bash scripts/testa-arquivo-leitores.sh`
  fixture: `testa-arquivo-leitores.sh, caso "backup leva o rainforest-arquivo.db"`
prova-na-base: verde — o caso novo nasce nesta tarefa; na base a bateria existe e passa sem ele
pronto quando: numa caixa `RFM_ROOT`:
- `node scripts/ideias.cjs projetos --remover <slug>` sai com exit ≠ 0 quando o slug só aparece numa ideia do `ideias-arquivo.jsonl` (achado 1);
- o zip de `node scripts/backup.cjs` contém `rainforest-arquivo.db` quando ele existe (achado 2, D5);
- `arquivar` com uma linha final que já está no arquivo, igual byte a byte, tira a linha do vivo sem duplicar no arquivo. Se o mesmo id estiver no arquivo com conteúdo diferente, recusa com exit ≠ 0 sem gravar nada (achado 5);
- `podar` com `manutencao-<ontem>.lock` contendo o PID de um processo vivo recusa como a de hoje (achado 7);
- `podar` cria o backup em `.rainforest-backups/` e a bateria afirma isso; trava vazia recusa (achado 8);
- o `--help` do `podar` traz o SQL de restauração com `AND origem = 'observacao'`/`'resumo'` no `uso_memoria` e o `UPDATE observacoes SET substituida_por = NULL WHERE id = <id>` que impede o próximo `podar` de mover de novo (achado 9).

Provado por `bash scripts/testa-arquivo-leitores.sh`, `bash scripts/testa-ideias-arquivar.sh` e `bash scripts/testa-memoria-podar.sh`, com um caso por item.

O que fazer:
- **`scripts/ideias.cjs` `cmdProjetos`** (bloco `emUso` perto da linha 814): troque `parseLinhas(lerVivo())` pela junção de vivo e arquivo de `lerComArquivo(ALVO)`.
- **`scripts/backup.cjs`**: acrescente `'rainforest-arquivo.db',` em `ITENS_BACKUP`, logo depois de `'rainforest.db',`, e o nome no comentário de cabeçalho.
- **`cmdArquivar`**, antes de anexar: para cada linha final cujo id já está no arquivo, faça assim:
  - texto igual byte a byte: não anexa, mas a linha sai do vivo;
  - texto diferente: `throw new Erro(\`id '<id>' já está no ideias-arquivo.jsonl com conteúdo diferente — confira à mão\`)`, antes de qualquer escrita.
- **`cmdPodar`**, em duas transações e nesta ordem:
  1. Primeira transação: `BEGIN`, os três `INSERT OR IGNORE` no `arq`, `COMMIT`.
  2. Segunda transação: `BEGIN`, as conferências (`EXCEPT` e contagem) e os `DELETE` em `main`, `COMMIT`.

  Se a segunda falhar, `ROLLBACK` e a mensagem `podar: REVERTIDO no vivo; as cópias ficaram no arquivo (repetir é seguro)`. `DETACH` e `VACUUM` ficam dentro de `try`; se o `VACUUM` falhar, imprime `podar: dados movidos; VACUUM falhou: <erro>` e sai 0.
- **Trava (D9)**: olhe também `manutencao-<ontem>.lock`, com a mesma regra de PID.
- **Ajuda do `podar`**:
  - as linhas de `uso_memoria` passam a ser `INSERT INTO uso_memoria SELECT * FROM arq.uso_memoria WHERE origem = 'observacao' AND ref_id = <id>;` e o mesmo com `'resumo'`;
  - acrescente a linha `UPDATE observacoes SET substituida_por = NULL WHERE id = <id>;` com a frase "sem isso, o próximo podar move a linha de novo".
- **`vigias/dados-jardineiro-ideias.js`**: as linhas lidas passam a ser vivo + arquivo. O `require` preguiçoso de `hooks/lib/trava-jsonl.cjs`, relativo ao script, vem com fallback para só o vivo se o `require` falhar.
- **Baterias**: um caso por item do "pronto quando", entre eles "backup leva o rainforest-arquivo.db".
