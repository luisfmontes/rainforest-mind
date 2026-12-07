# Plano: o gate de publicação lê o heredoc como dado no mapa de cwd e diz o que concluiu (#780)

Design: docs/rainforest/design/2026-12-07-zerar-issues-24.md

## O que não pode quebrar
- Comando sem heredoc: o mapa de cwd é o mesmo de hoje, e todo caso atual de `hooks/testa-gate-publicacao-destino.sh` segue com o mesmo exit.
- Falha fechada: `desconhecida` continua barrando; nenhum ramo novo libera sem o `gh` responder `isPrivate: true` (ou sem a declaração de privado aceita hoje).
- Corpo de heredoc que vai para shell (`bash <<`, `. /dev/stdin <<`, `source /dev/stdin <<`, `cat > t.sh` + `. t.sh`) continua lido como código no mapa de cwd.
- O `gh` citado dentro de um corpo de dado não passa a barrar em repositório privado.
- A segmentação continua sobre o texto cru (o `gh` depois do delimitador não some).

## Regra de parada

O gate reimplementa a gramática do shell. Este plano para no modelo de ameaça do D3: forma nova de corpo que muda o diretório do shell atual por consumidor que a máscara não reconhece é da #737, não desta rodada. Revisão que achar uma dessas registra como resíduo da #737, não reprova.

## Tarefas

### 1. Mapa de cwd sobre o texto com heredoc mascarado, com o mapa cru como reserva [tipo: implementar]
atende: D1, D3, D6
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks/lib | reaproveito mascararCorposDeHeredoc de hooks/lib/heredoc.cjs:839
desfecho: compor
prova-na-base: verde — os casos novos entram na bateria existente, que passa na base; a reprodução na base está medida no design (tabela no `main` d3b79717: corpo `print("it's ok")` sai exit 2 sem `gh repo view`, corpo `# don't` sai exit 0 com o `gh` respondendo público)
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: const textoDoMapa = ps ? texto : mascararCorposDeHeredoc(texto);
  para: const textoDoMapa = texto;
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) heredoc antes do gh", caso "780 corpo print(it's) com gh privado passa e consulta o gh"
pronto quando: com o payload `PreToolUse` do Bash que o harness manda para `cd <rascunho> && python - <<'PY'` + `print("it's ok")` + `PY` + `cd <worktree de repo com remoto github.com/dono/priv> && gh pr edit 609 --title x --body-file <corpo com termo da lista>`, cwd do evento no checkout principal, o gate sai 0 com o `gh` respondendo `{"isPrivate":true}` e grava `["repo","view","dono/priv","--json","isPrivate"]` no arquivo de invocações; com `{"isPrivate":false}` sai 2 e a mensagem diz "público". Contornos que têm de sair 2 (cwd do evento num repo privado, `gh` com termo depois, destino público por `GH_RESPONSES`): o corpo `# don't` com o `cd` para o worktree público depois; `. /dev/stdin <<'EOF'` com `cd <repo público>` no corpo; `source /dev/stdin <<EOF` idem; `cat > t.sh <<'EOF'` com `cd <repo público>` e depois `. t.sh && gh ...`. Legítimos vizinhos que têm de sair 0: `cat > n.md <<'EOF'` com `gh pr edit 1 --body termo` no corpo, num repositório privado; o mesmo comando da #780 com corpo `p = 1`. Provado por `bash hooks/testa-gate-publicacao-destino.sh` imprimindo `ok   702 780 ...` em cada caso e o placar com `0 falha(s)`.

### 2. Bloco "Como o gate concluiu" nas três mensagens [tipo: implementar]
atende: D4, D5, D6
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 1
busca:
- catalogo | listar --raiz hooks | estendo visibilidadeDeUmRepo de hooks/gate-publicacao-destino.cjs:204
desfecho: estender
prova-na-base: verde — os casos de mensagem entram na bateria existente; na base a mensagem é a linha fixa "de visibilidade desconhecida (bloqueado por precaução)", medida no design
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: motivosDeRepo.set(ownerRepo, motivoDaFalhaDoGh(e));
  para: void e;
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) mensagem diz o que o gate concluiu", caso "780 gh com exit 1 nomeia o repo e o exit"
pronto quando: quem recebe o bloqueio precisa saber, sem abrir o código, se a trava é real ou falha do gate: qual destino o gate considerou, o que concluiu e por quê. Com o payload do Bash de `gh pr edit 1 --body-file <corpo com termo>`:
  - destino incerto (cwd do evento num repo com remoto GitHub, comando `cd "$D" && gh pr edit 1 --body-file <corpo com termo>`, que o `cwdPorSegmento` marca incerto, medido em 2026-12-07): a mensagem tem a linha "Como o gate concluiu", a pasta considerada e "não foi consultado";
  - `gh` dublê com `GH_EXIT_CODE=1`: a mensagem nomeia `dono/priv` e "exit 1";
  - `RAINFOREST_GATE_SEM_REDE=1`: a mensagem diz que a rede estava desligada;
  - repositório sem remoto do GitHub, num `Write` de arquivo versionado com termo (caminho `bloqueia`): a mensagem nomeia o `gitTop` e "sem remoto do GitHub", e mantém a sugestão de `visibilidade-repo`;
  - `gh` respondendo público: continua dizendo "público (apurado por 'gh repo view')" e nomeia `dono/publico`.
  Cada linha falha quando a informação some (a mutação do `motivoDaFalhaDoGh` deixa o caso do exit 1 vermelho). Provado por `bash hooks/testa-gate-publicacao-destino.sh` imprimindo `ok   780 mensagem ...` em cada um e o placar com `0 falha(s)`.

### 3. Medir os outros sete consumidores do cwd-efetivo [tipo: pesquisar]
atende: D2
arquivos: `docs/rainforest/design/2026-12-07-zerar-issues-24.md`
depende de: nenhuma
mutacao: n/a
  motivo: medição sem código; o efeito é a tabela no design e, se houver consumidor afetado, uma Issue
pronto quando: com o payload real de cada um dos sete gates (`gate-bateria-sem-timeout`, `gate-fechar-issue`, `gate-issue-no-pr`, `gate-mensagem-commit`, `gate-staging-total`, `gate-subagente-sem-gh`, `gate-worktree`), num comando com heredoc de corpo `print("it's ok")` e depois com `# don't`, seguido de um `cd` e do comando que aquele gate confere, a seção "Medida do D2" do design tem uma linha por gate com o comando, o exit medido e o exit sem o heredoc, e a conclusão "afetado" ou "não afetado". Consumidor afetado tem o número da Issue aberta na linha. Provado por `grep -c "^| gate-" docs/rainforest/design/2026-12-07-zerar-issues-24.md` devolvendo 7.

### 4. Versão 2.27.2 [tipo: configurar]
atende: D7
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 1, 2
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
pronto quando: com o checkout da branch, `node scripts/conferir-versao.cjs` sai 0 dizendo 2.27.2 acima da `origin/main` 2.27.1, as duas `plugin.json` dizem `"version": "2.27.2"`, e a entrada 2.27.2 do `CHANGELOG.md` descreve o conserto do mapa (incluindo a falha aberta do `# don't`) e o bloco novo da mensagem, como o design decide.
