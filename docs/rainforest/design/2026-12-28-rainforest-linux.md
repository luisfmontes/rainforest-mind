# O rainforest-mind em Linux

## Objetivo
Fazer o plugin funcionar inteiro num Ubuntu com Node 22, que é a VPS de trabalho, com a mesma proteção e as mesmas funções do Windows, e medir isso no CI a cada PR.

## Decisões fechadas
- **D1 — Gate vê caminho Linux onde já via o do Windows** — porquê: medido num Ubuntu 26.04, subagente em worktree alcança o checkout principal com o caminho colado na flag curta (`tar -C/…`, `sort -o/…`, `cp -t/…`, `curl -o/…`, `git log -O/…`) e com `cd ~/… && <escrita>`. No Windows o caminho colado barra, porque a letra de unidade se reconhece em qualquer posição.
- **D2 — Git chamado por caminho conta como git, e instalador do Linux conta como instalador** — porquê: `/usr/bin/git commit --no-verify` passa hoje nas duas plataformas, e `snap install` passa na trava que impede subagente de instalar. Entram `snap`, `dnf`, `yum`, `apk`, `pacman`, `dpkg` e `zypper`.
- **D3 — Backup em Linux por `zip` e `unzip`** — porquê: hoje compacta e confere por PowerShell. Os dois programas existem no Ubuntu da VPS e no runner do CI. O arquivo continua com o mesmo nome e o mesmo conteúdo; faltando o programa, o script recusa e diz qual falta.
- **D4 — Vigia da troca de conta pelo `crontab` do usuário** — porquê: o `schtasks` não existe em Linux, e o `crontab` não pede root. A linha do vigia leva uma marca própria; as linhas que já estão no crontab ficam como estavam. Se a leitura do crontab falhar, nada se grava.
- **D5 — Caminho absoluto do Windows se reconhece em Linux, e a casa vem do sistema** — porquê: `conferir-fluxo.cjs` aceita `C:/fora/x` como arquivo do repositório quando roda em Linux, e `jornada.py` procura a pasta por `%USERPROFILE%`.
- **D6 — Bateria roda nas duas plataformas; exceção é declarada com motivo** — porquê: 38 de 357 falham em Ubuntu, a maioria por pressuposto do teste. As que só existem para PowerShell ou `.exe` vão para `scripts/baterias-so-windows.txt`, uma por linha com motivo, e o varredor imprime cada uma que deixou de rodar. Dentro de uma bateria portável, o caso que só faz sentido no Windows (contrabarra, PowerShell, 8.3) vira o equivalente do Linux ou se anuncia na saída com o motivo; nunca some calado.
- **D7 — CI ganha job em `ubuntu-latest` com Node 22** — porquê: 22 é a versão da VPS, e em Node 22 o `node:sqlite` ainda escreve aviso no stderr, que já quebrou leitura de saída. O job do Windows fica como está.
- **D8 — README, notas e versão 2.49.0** — porquê: o README diz que Linux não é medido, e função nova é MINOR.

## Avaliado e descartado
- `cygpath` falso no PATH do runner Ubuntu: deixaria o CI verde com um programa que a VPS não tem.
- Instalar Node 24 na VPS: 35 das 38 baterias seguem vermelhas também no 24.24, e a máquina é compartilhada.
- Compactar pelo `python3` em vez de `zip`: funciona, mas troca um comando por um script embutido, sem ganho.

## Fora de escopo
- Portar os vigias em PowerShell (`vigias/*.ps1`): estão desligados na config das duas máquinas.
- `scripts/atualizar-cli.sh`: troca o `claude.exe` do Windows; na VPS o Claude é pacote do sistema, de root.
- `conta.cjs unificar` procurar processos fora do Windows: a VPS já nasceu com uma pasta só, e o comando falha fechado.
- macOS: sem máquina para medir.
- Virada de WhatsApp e apontamento para a VPS: depende da palavra do Luís.

## Varredura
docs/rainforest/varredura/2026-12-28-rainforest-linux.txt — nenhuma tentativa anterior de rodar em Linux; o PR #17 fixou o CI em Windows por decisão, e #350 e #552 tratam das partes POSIX dos gates, que esta entrega mantém.

## Em aberto
- nada; as escolhas foram fechadas pela delegação do Luís em 2026-12-28 ("pode seguir sozinho") e vão listadas no PR.
