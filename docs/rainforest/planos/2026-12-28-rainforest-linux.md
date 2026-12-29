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
- Medir em Linux: contêiner Ubuntu com Node 22, `git`, `zip`, `unzip`, `gnupg`, `iproute2`, `gawk` e `openssh-client`, com o conteúdo do worktree num checkout de nome `main`. O comando literal vai no briefing de cada despacho, porque o caminho é da máquina de quem executa. O job `ubuntu-latest` da tarefa 9 repete a medida no CI.
- Estas regras vão coladas no briefing de cada tarefa.

## Tarefas

### 1. Gate de worktree e cwd efetivo em Linux [tipo: implementar]
atende: D1, D6
arquivos: `hooks/gate-worktree.cjs`, `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-gate-worktree.sh`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-subagente-sem-gh.cjs`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks/lib | estendo caminhosCitados de hooks/gate-worktree.cjs:1726 e resolverMovedor de hooks/lib/cwd-efetivo.cjs
desfecho: estender
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `estado.atual = naCasa;`
  para: `estado.atual = estado.antesDaCasa;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: `testa-cwd-efetivo.sh, caso "cd ~/pasta move o cwd para a casa e fica incerto"`
prova: `bash -c 'node -e "const c=require(\"./hooks/lib/cwd-efetivo.cjs\");const e={atual:process.cwd(),incerto:false,pilhaPushd:[],lerCasa:true};c.resolverMovedor(\"cd ~/x\",e,false);process.exit(e.atual===process.cwd()?1:0)"'`
pronto quando: com o payload de subagente num worktree e o comando `cd ~/<principal> && touch f`, `tar -xf x.tar -C<principal>`, `sort a -o<principal>/f`, `cp a -t<principal>` ou `curl -o<principal>/f http://x`, o gate sai 2; com o `cd`, o `tar` e o `cp` apontando para o worktree do agente, `cat <principal>/a.txt`, `gcc -I/usr/include a.c -o a` e `cp /etc/hosts .`, sai 0 — provado por `bash hooks/testa-gate-worktree.sh`, `bash hooks/testa-cwd-efetivo.sh` e `bash hooks/testa-gate-staging-total.sh` saindo 0 em Windows e em Ubuntu.

`destinoNaCasa(destino, semAspas)` devolve `os.homedir()` mais o resto para `~`, `~/x`, `$HOME/x` e `"${HOME}/x"`, e null para `~fulano`, til citado e variável no resto; a aspa que cobre só um pedaço (`"$HOME"/x`) sai antes. Vale em `cd` e `pushd`, não em `env -C`, e só para quem pede com `estado.lerCasa`: hoje o gate de worktree. O gate de `gh`, que usa o cwd para abrir o script, fica com o de antes. O estado continua incerto e ganha `pelaCasa`, que cai quando um `cd` seguinte não se resolve (`cd -`); a rede do gate conta o cwd que veio da casa, porque a linha que redefine a casa já barra em `casaRedefinida`. `cd $V && touch f` segue passando, e `cd ~/<worktree> && git commit` segue barrado por incerto. O destino colado do `cp` (`-t<P>`, `-rt<P>`) deixa de contar como leitura.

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
  de: `if (ehTokenGit(t) || porCaminho(t)) indices.push(i);`
  para: `if (ehTokenGit(t)) indices.push(i);`
  bateria: `bash hooks/testa-gate-git-verificacao.sh`
  fixture: `testa-gate-git-verificacao.sh, caso "git por caminho absoluto com --no-verify barra"`
prova: `bash -c 'printf "%s" "{\"tool_name\":\"Bash\",\"cwd\":\".\",\"tool_input\":{\"command\":\"/usr/bin/git commit --no-verify -m x\"}}" | node hooks/gate-git-verificacao.cjs; test $? -eq 2'`
pronto quando: com `/usr/bin/git commit --no-verify -m x`, `"C:/Program Files/Git/cmd/git.exe" commit --no-verify -m x` e `snap install x` de subagente, o gate sai 2; com `ls /srv/git`, `cat docs/git --no-verify`, `env -C /srv/git git status`, `snap list` e `dpkg -l`, sai 0; `env -C /srv/git git commit --no-verify` continua saindo 2 — provado por `bash hooks/testa-gate-git-verificacao.sh` e `node hooks/testa-gate-subagente-sem-instalar.cjs` saindo 0.

Instaladores: por verbo, `snap install`, `dnf install|reinstall|localinstall`, `yum` igual ao `dnf`, `zypper install|in`, `apk add`; por flag, `pacman` com `-S` ou `-U` (`-Syu` também; `-Ss`, `-Si`, `-Sl`, `-Sg` e `-Q` passam, `--sync` e `--upgrade` barram) e `dpkg` com `-i`, `--install` ou `--unpack`. O git por caminho é candidato além do primeiro `git` nu, nunca no lugar dele.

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

Em Linux, `compactarSimples` apaga o `.zip` parcial que houver e roda `zip -q -r <zip> -- <nome>` uma vez por item, com `cwd` na pasta que contém o item (a da substituição, quando houver), para tudo ficar na raiz; o nome do item substituído é o da origem. `conferir` extrai com `unzip -q -o <zip> -d <pasta>`. Programa ausente (ENOENT): `gravar` e `conferir` saem 2 com `falta o programa "zip"` ou `"unzip"` e como instalar. Nas baterias, o stub do compactador e a extração do teste usam `zip`/`unzip` em Linux e `powershell` no Windows; o caso do `unzip` ausente só existe em Linux, com `PATH` numa pasta que tem só o `node` e o `git` por link.

### 4. Vigia de conta pelo crontab [tipo: implementar]
atende: D4
arquivos: `scripts/conta.cjs`, `scripts/lib/conta-unificar.cjs`, `scripts/testa-conta-crontab.cjs`, `commands/conta.md`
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

O ramo do crontab vale em Linux e, em bateria, com `RFM_TEST=1` e `RFM_CONTA_CRONTAB=<script>` em qualquer plataforma; `RFM_TEST=1` com `RFM_CONTA_SCHTASKS` fica no ramo do `schtasks`, e por isso `testa-conta-agendar.sh`, `testa-conta-uma-pasta.sh` e `testa-conta-unificar.sh` não mudam. `MARCA_CRON` é `# rainforest-vigia-de-conta`, no fim da linha, depois de `>/dev/null 2>&1`. `%` no caminho vira `\%`. Com `RFM_ROOT` no ambiente de quem agenda, a linha começa o comando com `RFM_ROOT="<pasta>"`: o cron não herda o ambiente, e o vigia procuraria as reservas em outra pasta. Lê com `crontab -l` e grava por stdin em `crontab -`; as outras linhas voltam na mesma ordem, com quebra no fim. `agendar --imprimir` mostra a linha e não grava. `desagendar` sem linha sai 1, como o `schtasks`. `unificar` usa o mesmo ramo para consultar, apagar e reagendar. As mensagens dizem `crontab` nesse ramo. `commands/conta.md` diz que em Linux o agendamento é uma linha no crontab do usuário.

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

Trocas: `path.isAbsolute(arquivo)` ganha `|| path.win32.isAbsolute(arquivo)`; `os.path.expandvars(r"%USERPROFILE%")` vira `os.environ.get("USERPROFILE") or os.path.expanduser("~")`. O caso novo de `testa-jornada.sh` chama `python3` (ou `python`) com `-c`, importando `scripts/jornada.py`, com `USERPROFILE` fora do ambiente e `HOME` na caixa de areia.

### 6. Baterias dos gates de publicação e consulta [tipo: teste]
atende: D6
arquivos: `hooks/testa-aviso-duplicata.sh`, `hooks/testa-caminho-real.sh`, `hooks/testa-ferramentas-consulta.sh`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-merge-auto.sh`, `hooks/testa-gate-publicacao-destino.sh`, `hooks/testa-gate-receita-corpo.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as sete baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

Causas medidas: `cygpath` sem fallback em aviso-duplicata, caminho-real, gate-fechar-issue e gate-merge-auto; caminho `C:\Program Files\…` em ferramentas-consulta; corpo `.\corpo.md` em gate-publicacao-destino (casos 702 e 707); `/tmp` do Git Bash, contrabarra e UNC em gate-receita-corpo (casos 4, 10b e 11).

### 7. Baterias dos scripts de git e fluxo [tipo: teste]
atende: D6
arquivos: `scripts/testa-integrar-tarefa.sh`, `scripts/testa-conferir-mutacao.sh`, `scripts/testa-recibo-gravar.sh`, `scripts/testa-saude-nao-medido.sh`, `scripts/testa-limpar-worktrees.sh`, `scripts/testa-triagem.sh`, `scripts/testa-limpar-branches.sh`, `scripts/testa-fechar-issue.sh`, `scripts/testa-publicar-branch.sh`, `scripts/testa-release-da-versao.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as dez baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

Causas medidas: `cygpath` sem fallback em integrar-tarefa e conferir-mutacao, que também tem o caso 8b do `ComSpec`; stub só `gh.cmd` em limpar-branches, fechar-issue, publicar-branch e release-da-versao; `USERPROFILE` sem valor em triagem; pasta não gravável no T2i de recibo-gravar; separador `\` na mensagem esperada em saude-nao-medido; busca por prefixo que casa a pasta irmã `-worktrees` no caso (e) de limpar-worktrees.

### 8. Baterias de memória, processo e poda [tipo: teste]
atende: D6
arquivos: `scripts/testa-memoria.sh`, `scripts/testa-memoria-cascata.sh`, `scripts/testa-observar.sh`, `scripts/testa-utilidade.sh`, `scripts/fixtures/utilidade/gerar-banco.cjs`, `scripts/testa-rodar-longo.sh`, `scripts/testa-poda.sh`, `scripts/testa-despachar-codex.sh`
depende de: nenhuma
mutacao: n/a
  motivo: porta o teste para outra plataforma, sem comportamento novo a inverter
prova-na-base: verde — a falha só aparece em Linux, e o checador roda a prova no Windows
pronto quando: com as sete baterias rodadas num Ubuntu com Node 22, cada uma sai 0, e no Windows o número de `ok` não cai — provado por `bash <bateria>` nas duas plataformas.

Causas medidas: aviso do Node 22 lido junto em memoria, memoria-cascata, observar e utilidade; cwd de exemplo do Windows no T9 de utilidade; `bash -c` que vira o próprio `sleep` em rodar-longo; `netstat` ausente em poda (usar `ss -ltn`); caso 16 de despachar-codex.

### 9. Lista de baterias só de Windows e job Ubuntu [tipo: implementar]
atende: D6, D7
arquivos: `scripts/varrer-baterias.sh`, `scripts/baterias-so-windows.txt`, `scripts/testa-varrer-baterias.sh`, `scripts/testa-ci-shards.sh`, `.github/workflows/baterias.yml`, `hooks/testa-abertura-mod-foco.sh`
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

Conteúdo da lista, uma por linha, `caminho | motivo`; linha vazia e `#` passam:

- `scripts/testa-atualizar-cli.sh | testa o atualizador da CLI, que usa o WinGet`
- `scripts/testa-git-por-nome.sh | a busca do git em Program Files so existe no Windows`
- `scripts/testa-backup-estado.sh | testa script PowerShell do backup agendado`
- `scripts/testa-registrar-erro.sh | testa script PowerShell dos vigias`
- `scripts/testa-erros-md-raiz.sh | testa script PowerShell dos vigias`
- `scripts/testa-run-vigia-claude.sh | testa script PowerShell dos vigias`

Varredor: `NAO RODA` sai no stderr; a lista sai depois dos pisos e das obrigatórias e antes da fatia; com `--so` a bateria pedida que está na lista também não roda em Linux; lista ausente vale vazia. `RFM_VARRER_SO_WINDOWS` aponta outra lista e `RFM_VARRER_PLATAFORMA=linux` força o ramo, os dois só com `RFM_TEST=1`, para a bateria exercitar tudo no Windows.

Job `baterias-linux`, nome `baterias linux (node 22, i/4)`, `ubuntu-latest`, matriz `shard: [1, 2, 3, 4]`, Node 22, Python 3.12, `git config` de identidade igual à do job Windows, `zip` e `unzip` conferidos por `command -v`, e o mesmo comando de varredura. `testa-ci-shards.sh` passa a ler cada job no próprio bloco.

`testa-abertura-mod-foco.sh` compara a abertura de hoje com a de um commit antigo, e a abertura corta por bytes e cita a raiz do plugin. As duas passam a rodar de pasta temporária de mesmo tamanho; sem isso, a bateria falha em Linux conforme o caminho do checkout.

### 10. README, notas e versão [tipo: docs]
atende: D8
arquivos: `README.md`, `README.en.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 9
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter
prova-na-base: verde — documentação não tem comando que falhe na base
pronto quando: com o README lido por quem instala em Ubuntu, o texto diz o que roda, os programas que o backup e o vigia pedem (`zip`, `unzip`, `crontab`) e o que fica só no Windows, igual à lista da tarefa 9 — provado por `node scripts/conferir-versao.cjs` saindo 0 e pela comparação da lista do README com `scripts/baterias-so-windows.txt`.

Versão 2.49.0 nos dois manifestos, no selo do README e na entrada nova do CHANGELOG. Os seis caminhos da lista aparecem no README por extenso.

### 11. O `-C` no meio do nome de uma pasta [tipo: implementar]
atende: D1, D6
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-mensagem-commit.sh`, `CHANGELOG.md`
depende de: 1
busca:
- repo | rg "work-tree" hooks/lib | extrairUltimoDirGit de hooks/lib/cwd-efetivo.cjs é o único leitor do `-C` do segmento
desfecho: estender
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `(?=-C|--work-tree)(?:(?<![\w./\-\u00C0-\u024F])|(?<=\$[^\s/\\$-]+)|(?<=["'\u2018-\u201E)}]\.[\w.]+))`
  para: `(?=-C|--work-tree)`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: `testa-cwd-efetivo.sh, caso "pasta com -C no meio do nome nao muda o cwd do git"`
prova: `node -e "const c=require('./hooks/lib/cwd-efetivo.cjs');process.exit(c.cwdPorSegmento('git add x-Cab/f',process.cwd()).pop().cwd===process.cwd()?0:1)"`
pronto quando: com 4 arquivos em stage e `git commit -F <pasta>/x-Cab/m.txt` sem corpo, o gate de mensagem sai 2; `git -C <dir>`, com aspa, escape ou expansão (`$X`, `${X}`, `$(x)`, `$env:X`, `<##>`) antes do `-C`, continua lido como na main — provado por `bash hooks/testa-cwd-efetivo.sh` e `bash hooks/testa-gate-mensagem-commit.sh` saindo 0.

Achado no CI do PR: a pasta sorteada `rfm-forma-CWm797` virava `git -C Wm797/curta.txt`, o gate media outro repositório e saía 0 sem aviso. O mesmo acontece na main, nas duas plataformas. Medido: 50 falhas em 3.000 rodadas, todas com `-C` no nome.

### 12. Sonda de programa com prazo estourado em Linux [tipo: implementar]
atende: D1, D6
arquivos: `hooks/ferramentas-consulta.cjs`, `hooks/testa-ferramentas-consulta.sh`, `CHANGELOG.md`
depende de: 6, 10, 11
busca:
- repo | rg "e.status === .number." hooks scripts | ferramentas-consulta.cjs é o único que decide pelo status de um spawn com prazo
desfecho: estender
mutacao:
  arquivo: `hooks/ferramentas-consulta.cjs`
  de: `&& !e.signal && !e.code;`
  para: `&& !e.signal;`
  bateria: `bash hooks/testa-ferramentas-consulta.sh`
  fixture: `testa-ferramentas-consulta.sh, caso "prazo estourado com status 0 é incerteza"`
prova: `grep -q '!e.signal && !e.code' hooks/ferramentas-consulta.cjs`
pronto quando: com a sonda estourando o prazo e o erro vindo com status 0 e sem sinal, o hook diz "prossigo sem garantia" e nunca "não encontrado" — provado por `bash hooks/testa-ferramentas-consulta.sh` saindo 0.

Achado no CI do PR, em Ubuntu. Medido em contêiner com prazo de 1 ms: 2.092 de 4.000 sondas terminam com `ETIMEDOUT`, status 0 e sem sinal. O caso antigo da bateria também dependia da sorte: 382 das 4.000 respondiam antes do prazo.
