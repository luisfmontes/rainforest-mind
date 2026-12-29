# Plano: o rainforest-mind em Linux

Design: `docs/rainforest/design/2026-12-28-rainforest-linux.md`

teto-despachos: 40

## O que não pode quebrar

- No Windows, toda bateria tocada continua verde com o mesmo número de casos ou mais, e nenhum gate muda de veredito em caso que já existe.
- Nenhum caminho de máquina, nome de host ou endereço da VPS entra no repositório, que é público.
- As linhas que o usuário já tem no `crontab` saem de `agendar` e `desagendar` byte a byte iguais.
- O `.zip` do backup continua com o nome `rainforest-AAAA-MM-DD.zip` e com os itens na raiz do arquivo.
- O job `windows-latest` do CI fica como está.

## Regras comuns a todas as tarefas

- "Em Linux" quer dizer `process.platform !== 'win32'`; em bash, `command -v cygpath` ausente.
- Portar bateria não muda produção. Caso vermelho em Linux por defeito de produção para a tarefa e volta no relato.
- `cygpath` ausente: a chamada ganha o fallback que as outras baterias já usam, `$(cygpath -m "$x" 2>/dev/null || printf '%s' "$x")`.
- Stub de programa (`gh.cmd`) ganha o irmão POSIX sem extensão, com `#!/bin/sh` e `chmod +x`, na mesma pasta.
- Caso que só existe no Windows usa o equivalente do Linux (`/` no lugar de `\`). Sem equivalente, imprime `  so-windows <caso>: <motivo>` e não conta como `ok`.
- Aviso do Node 22 (`ExperimentalWarning: SQLite`) sai no stderr: bateria que lê a saída junta com `2>&1` lê só o stdout, ou roda o node com `--no-warnings`.

## Tarefas

### 1. Gate de worktree e cwd efetivo em Linux [tipo: implementar]
atende: D1, D6
arquivos: `hooks/gate-worktree.cjs`, `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-gate-worktree.sh`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks/lib | estendo caminhosCitados de hooks/gate-worktree.cjs:1726 e resolverMovedor de hooks/lib/cwd-efetivo.cjs
desfecho: estender
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `estado.atual = destinoNaCasa(destino);`
  para: `estado.atual = estado.atual;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: `testa-cwd-efetivo.sh, caso "cd ~/pasta move o cwd para a casa e fica incerto"`
prova: `bash -c 'node -e "const c=require(\"./hooks/lib/cwd-efetivo.cjs\");const e={atual:process.cwd(),incerto:false,pilhaPushd:[]};c.resolverMovedor(\"cd ~/x\",e,false);process.exit(e.atual===process.cwd()?1:0)"'`
pronto quando: com o payload de subagente num worktree e o comando `cd ~/<principal> && touch f` ou `tar -xf x.tar -C<principal>`, o gate sai 2; com os mesmos comandos apontando para o worktree do agente, `cat <principal>/a.txt`, `gcc -I/usr/include a.c -o a` e `cp /etc/hosts .`, sai 0 — provado por `bash hooks/testa-gate-worktree.sh`, `bash hooks/testa-cwd-efetivo.sh` e `bash hooks/testa-gate-staging-total.sh` saindo 0 em Windows e em Ubuntu.

Parada: o gate protege contra engano da sessão. Flag curta colada a caminho absoluto e `cd` para a casa entram; variável do usuário, `cd` montado em tempo de execução e `CDPATH` ficam como estão (incerto).

### 2. Git por caminho e instaladores do Linux [tipo: implementar]
atende: D2
arquivos: `hooks/gate-git-verificacao.cjs`, `hooks/gate-subagente-sem-instalar.cjs`, `hooks/testa-gate-git-verificacao.sh`, `hooks/testa-gate-subagente-sem-instalar.cjs`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks | reaproveito basenomeShell de hooks/gate-git-verificacao.cjs:903
desfecho: estender
mutacao:
  arquivo: `hooks/gate-git-verificacao.cjs`
  de: `return basenomeShell(tok).toLowerCase() === "git";`
  para: `return tok.toLowerCase() === "git";`
  bateria: `bash hooks/testa-gate-git-verificacao.sh`
  fixture: `testa-gate-git-verificacao.sh, caso "git por caminho absoluto com --no-verify barra"`
prova: `bash -c 'printf "%s" "{\"tool_name\":\"Bash\",\"cwd\":\".\",\"tool_input\":{\"command\":\"/usr/bin/git commit --no-verify -m x\"}}" | node hooks/gate-git-verificacao.cjs; test $? -eq 2'`
pronto quando: com `/usr/bin/git commit --no-verify -m x`, `"C:/Program Files/Git/cmd/git.exe" commit --no-verify -m x` e `snap install x` de subagente, o gate sai 2; com `ls /srv/git`, `cat docs/git --no-verify`, `snap list` e `dpkg -l`, sai 0 — provado por `bash hooks/testa-gate-git-verificacao.sh` e `node hooks/testa-gate-subagente-sem-instalar.cjs` saindo 0.

Parada: conta como git o token cujo nome de arquivo é `git` ou `git.exe`; symlink com outro nome e alias ficam fora.

### 3. Backup em Linux [tipo: implementar]
atende: D3, D6
arquivos: `scripts/backup.cjs`, `scripts/testa-backup-gravar.sh`, `scripts/testa-backup-conferir.sh`, `scripts/testa-arquivo-leitores.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz scripts | estendo compactarSimples de scripts/backup.cjs:166; nenhum outro script compacta
desfecho: estender
mutacao: n/a
  motivo: o ramo novo só roda fora do Windows e a catraca roda na máquina Windows; a mutação dele é medida no contêiner, com a saída colada na revisão
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com uma raiz de dados que tem `rainforest.db`, `ideias.jsonl` e uma pasta com espaço e apóstrofo no nome, `backup.cjs gravar` cria o `.zip` e `backup.cjs conferir` diz que está íntegro; com o `unzip` fora do PATH, `conferir` sai 2 dizendo que falta `unzip`; com um byte trocado na origem, `conferir` sai com divergência — provado por `bash scripts/testa-backup-gravar.sh`, `bash scripts/testa-backup-conferir.sh` e `bash scripts/testa-arquivo-leitores.sh` saindo 0 em Windows e em Ubuntu.

### 4. Vigia de conta pelo crontab [tipo: implementar]
atende: D4
arquivos: `scripts/conta.cjs`, `scripts/testa-conta-crontab.cjs`, `commands/conta.md`
depende de: nenhuma
busca:
- repo | rg "crontab" scripts hooks | nada no repo mexe em crontab
- catalogo | listar --raiz scripts | estendo chamarSchtasks e montarAgendamento de scripts/conta.cjs:1313
desfecho: estender
mutacao:
  arquivo: `scripts/conta.cjs`
  de: `const outras = linhas.filter((l) => !l.endsWith(MARCA_CRON));`
  para: `const outras = [];`
  bateria: `node scripts/testa-conta-crontab.cjs`
  fixture: `testa-conta-crontab.cjs, caso "agendar preserva as linhas que ja estavam"`
prova: `node scripts/testa-conta-crontab.cjs`
pronto quando: com um crontab que já tem uma linha de outro programa, `conta.cjs agendar` acrescenta uma linha só, `* * * * * "<node>" "<conta.cjs>" vigiar`, com a marca do rainforest; rodar de novo não duplica; `desagendar` tira só ela; com `crontab -l` falhando por outro motivo que não "no crontab for", nada se grava e o comando sai 1 dizendo o motivo — provado por `node scripts/testa-conta-crontab.cjs` saindo 0 em Windows e em Ubuntu.

### 5. Caminho do Windows no plano e casa da jornada [tipo: implementar]
atende: D5
arquivos: `scripts/conferir-fluxo.cjs`, `scripts/jornada.py`, `scripts/testa-conferir-fluxo.sh`, `scripts/testa-jornada.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz scripts | troca de uma expressão na checagem D14 de `arquivos:` do conferir-fluxo e em transcripts_disponiveis do jornada; nada a reaproveitar
desfecho: estender
mutacao: n/a
  motivo: no Windows `path.isAbsolute` já é o `path.win32.isAbsolute`, então a mutação só muda o comportamento em Linux; ela é medida no contêiner
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com um plano que declara `arquivos: C:/fora/x.cjs`, `conferir-fluxo.cjs cobertura` sai 2 em Linux; com `USERPROFILE` ausente e `HOME` apontando para uma pasta com `.claude/projects/p/s.jsonl`, `transcripts_disponiveis()` devolve o arquivo — provado por `bash scripts/testa-conferir-fluxo.sh` e `bash scripts/testa-jornada.sh` saindo 0 em Ubuntu.

### 6. Baterias dos gates de publicação e consulta [tipo: teste]
atende: D6
arquivos: `hooks/testa-aviso-duplicata.sh`, `hooks/testa-caminho-real.sh`, `hooks/testa-ferramentas-consulta.sh`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-merge-auto.sh`, `hooks/testa-gate-publicacao-destino.sh`, `hooks/testa-gate-receita-corpo.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as sete baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

### 7. Baterias dos scripts de git e fluxo [tipo: teste]
atende: D6
arquivos: `scripts/testa-integrar-tarefa.sh`, `scripts/testa-conferir-mutacao.sh`, `scripts/testa-recibo-gravar.sh`, `scripts/testa-saude-nao-medido.sh`, `scripts/testa-limpar-worktrees.sh`, `scripts/testa-triagem.sh`, `scripts/testa-limpar-branches.sh`, `scripts/testa-fechar-issue.sh`, `scripts/testa-publicar-branch.sh`, `scripts/testa-release-da-versao.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as dez baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

### 8. Baterias de memória, processo e poda [tipo: teste]
atende: D6
arquivos: `scripts/testa-memoria.sh`, `scripts/testa-memoria-cascata.sh`, `scripts/testa-observar.sh`, `scripts/testa-utilidade.sh`, `scripts/testa-rodar-longo.sh`, `scripts/testa-poda.sh`, `scripts/testa-despachar-codex.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as sete baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

### 9. Lista de baterias só de Windows e job Ubuntu [tipo: implementar]
atende: D6, D7
arquivos: `scripts/varrer-baterias.sh`, `scripts/baterias-so-windows.txt`, `scripts/testa-varrer-baterias.sh`, `scripts/testa-ci-shards.sh`, `.github/workflows/baterias.yml`
depende de: 1, 2, 3, 4, 5, 6, 7, 8
busca:
- repo | rg "so-windows" scripts hooks | nada; a lista de obrigatórias é o molde
- catalogo | listar --raiz scripts | reaproveito a leitura de baterias-obrigatorias.txt em scripts/varrer-baterias.sh
desfecho: estender
mutacao:
  arquivo: `scripts/varrer-baterias.sh`
  de: `if [ -z "$motivo" ]; then`
  para: `if false; then`
  bateria: `bash scripts/testa-varrer-baterias.sh`
  fixture: `testa-varrer-baterias.sh, caso "linha sem motivo na lista so-windows recusa"`
prova: `test -f scripts/baterias-so-windows.txt`
pronto quando: com `bash scripts/varrer-baterias.sh` em Linux, cada bateria da lista sai como `NAO RODA <caminho>: <motivo>` e fica fora da fatia; linha sem motivo ou com caminho inexistente sai 1; no Windows a lista não tira nada — provado por `bash scripts/testa-varrer-baterias.sh` e `bash scripts/testa-ci-shards.sh` saindo 0, e pelo job `ubuntu-latest` verde no PR.

Entram na lista, com motivo: `scripts/testa-atualizar-cli.sh`, `scripts/testa-git-por-nome.sh`, `scripts/testa-backup-estado.sh`, `scripts/testa-registrar-erro.sh`, `scripts/testa-erros-md-raiz.sh`, `scripts/testa-run-vigia-claude.sh`.

### 10. README, notas e versão [tipo: docs]
atende: D8
arquivos: `README.md`, `README.en.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`
depende de: 9
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter
prova-na-base: verde — documentação não tem comando que falhe na base
pronto quando: com o README lido por quem instala em Ubuntu, o texto diz o que roda, os programas que o backup e o vigia pedem (`zip`, `unzip`, `crontab`) e o que fica só no Windows, igual à lista da tarefa 9 — provado por `node scripts/conferir-versao.cjs` saindo 0 e pela comparação da lista do README com `scripts/baterias-so-windows.txt`.
