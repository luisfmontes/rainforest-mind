# Plano: Arquivo de ideias colhidas e poda da memória substituída

Design: docs/rainforest/design/2026-12-19-arquivar-e-podar.md

## O que não pode quebrar
- Nenhuma linha de ideia e nenhuma observação some. A conta tem que fechar: vivo + arquivo antes = vivo + arquivo depois, e cada linha movida chega igual, byte a byte.
- O `ideias.jsonl` continua sendo escrito só pelo `ideias.cjs`, com trava, backup e conferência, e o `ideias-arquivo.jsonl` segue a mesma regra.
- Baterias de caixa de areia copiam `ideias.cjs`, `setup.cjs` e `memoria.cjs` levando só algumas libs (`testa-ideias.sh`, `testa-backup-rotativo.sh`, `testa-setup.sh`, `testa-ponte*.sh`, `testa-importar-claude-mem.sh`). Por isso nenhuma lib nova é criada:
  - o leitor do arquivo mora em `hooks/lib/trava-jsonl.cjs`, que as duas baterias de ideias já copiam;
  - em `setup.cjs` e `memoria.cjs` o `require` dele é preguiçoso, dentro do ramo que o usa, nunca no topo.
- A remoção de observação passa pelo `DELETE` em `observacoes`, para o gatilho `observacoes_ad` tirar a linha do FTS.
- Bateria `.sh` nova não cita o nome de outra bateria com extensão, nem em comentário: o caso (n) de `testa-varrer-baterias` reprova.
- Agente que grava arquivo não usa `Set-Content` nem `Out-File` do PowerShell.

## Tarefas

### 1. ideias.cjs arquivar, leitor do arquivo e recusa por id arquivado [tipo: implementar]
atende: D1, D2, D3, D4
arquivos: `scripts/ideias.cjs`, `hooks/lib/trava-jsonl.cjs`, `scripts/testa-ideias-arquivar.sh`
depende de: nenhuma
busca:
- repo | rg "arquivo\.jsonl|arquivar" scripts hooks | nada reaproveitável: não há arquivo de ideias finais nem comando de arquivar
- catalogo | listar --raiz scripts | reaproveito gravar de scripts/ideias.cjs:253 e lerVivo de hooks/lib/trava-jsonl.cjs:175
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

Forma pedida:
- `trava-jsonl.cjs` ganha `caminhoDoArquivo(alvo)`, que troca `.jsonl` final por `-arquivo.jsonl`, e `lerComArquivo(alvo)`, que devolve as linhas do vivo seguidas das do arquivo, com arquivo ausente valendo vazio.
- O `arquivar` grava primeiro o arquivo, por anexação com conferência, e só depois reescreve o vivo pelo `gravar()`. Se a segunda escrita falhar, o vivo volta do backup e as linhas anexadas saem do arquivo.
- A recusa por id fica no wrapper `indicePorId` de `ideias.cjs`: quando o id não está no vivo, consulta o arquivo antes de dizer que não existe.
- Nenhum caso de teste afirma sobre o texto do fonte.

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
- `node scripts/memoria.cjs podar --seco` imprime as três contagens (observações, resumos e linhas de uso) e não muda o banco: o hash fica igual antes e depois.
- `node scripts/memoria.cjs podar` cria um backup em `.rainforest-backups/` e move para `rainforest-arquivo.db` as substituídas sem resumo vivo no grupo, os resumos invalidados e as linhas de `uso_memoria` dessas referências. Por id, vivo + arquivo = antes nas três tabelas.
- Ficam no vivo as substituídas cujo grupo (`projeto`, `consolidada_em`) tem resumo com `invalidado_em IS NULL`.
- O FTS não devolve o conteúdo de uma observação movida, e `PRAGMA integrity_check` dá `ok`.
- O arquivo do banco vivo fica menor depois do VACUUM.
- Com `manutencao-<hoje>.lock` contendo o PID de um processo vivo, `podar` sai com exit ≠ 0 sem tocar o banco. Com o PID de um processo morto, segue.
- `podar --help` imprime o SQL de restauração.

Provado por `bash scripts/testa-memoria-podar.sh`, que monta um banco pequeno com cada caso, e pelo `--seco` sobre a cópia real, que tem de mostrar 8.780 observações, ±1% por causa da manutenção diária.

Forma pedida:
- A seleção das substituídas fica numa única constante SQL com o trecho `NOT EXISTS (SELECT 1 FROM resumos r WHERE r.projeto = o.projeto AND r.criada_em = o.consolidada_em AND r.invalidado_em IS NULL)`.
- O movimento é uma transação só (`ATTACH`, `INSERT ... SELECT` e `DELETE`), e o VACUUM roda depois do `COMMIT` e do `DETACH`.
- As tabelas do arquivo são criadas com as mesmas colunas, sem FTS.

### 3. Leitores do histórico e backup leem o arquivo de ideias [tipo: implementar]
atende: D3, D5
arquivos: `scripts/memoria.cjs`, `scripts/varrer.cjs`, `scripts/sugerir-elaboracoes.cjs`, `scripts/setup.cjs`, `scripts/backup.cjs`, `scripts/testa-arquivo-leitores.sh`
depende de: 1, 2
busca:
- repo | rg "ideias\.jsonl" scripts | sete leitores; os que precisam do histórico são reindexar, varrer, sugerir-elaboracoes, setup remover e backup
- catalogo | listar --raiz scripts | reaproveito lerIdeias de scripts/memoria.cjs:1347; o leitor novo vem da tarefa 1
desfecho: estender
mutacao:
  arquivo: `scripts/backup.cjs`
  de: `'ideias-arquivo.jsonl',`
  para: `'ideias-arquivo.jsonl.desligado',`
  bateria: `bash scripts/testa-arquivo-leitores.sh`
  fixture: `testa-arquivo-leitores.sh, caso "backup leva o ideias-arquivo.jsonl"`
prova: `bash scripts/testa-arquivo-leitores.sh`
pronto quando: numa caixa `RFM_ROOT` com uma ideia `colhida` só no `ideias-arquivo.jsonl`, cujo id e título contêm o termo `zarabatana`:
- `node scripts/varrer.cjs --slug t zarabatana` grava a ideia na seção de ideias da varredura;
- `node scripts/sugerir-elaboracoes.cjs` conta uma observação que só existe no arquivo;
- `node scripts/memoria.cjs reindexar` põe o id arquivado em `indice_ideias`;
- `node scripts/setup.cjs` recusa remover um projeto cujo slug só aparece em ideia arquivada;
- o zip do `node scripts/backup.cjs` contém `ideias-arquivo.jsonl`.

Provado por `bash scripts/testa-arquivo-leitores.sh`. A tarefa confere com grep, antes de mexer, se alguma bateria fixa o tamanho de `ITENS_BACKUP` e corrige a contagem no mesmo commit.

### 4. README, versão 2.39.0 e ajuda [tipo: docs]
atende: D11
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3
mutacao: n/a
  motivo: texto e número de versão, sem comportamento; a coerência é conferida pelo conferir-versao e pela leitura contra o design
pronto quando: com o diff da branch contra `origin/main`:
- os três lugares da versão (`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` e o badge do README) e a seção `2.39.0` do `CHANGELOG.md` dizem 2.39.0, e `node scripts/conferir-versao.cjs` sai 0, num release MINOR, um MINOR, porque o diff traz os comandos novos `arquivar` e `podar` (tabela do `CONTRIBUTING.md`);
- o README descreve os dois comandos com as mesmas regras do design: quais status vão para o arquivo (D1), o que o podar move e o que fica (D6, D7), backup e VACUUM (D8), a recusa durante a manutenção (D9) e a restauração por SQL (D10). Nenhum número do README contradiz os números do design.
