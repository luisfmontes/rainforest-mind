# Plano: o gate de publicação lê o heredoc como dado no mapa de cwd e diz o que concluiu (#780)

Design: docs/rainforest/design/2026-12-07-zerar-issues-24.md

Execução: as tarefas 1 e 2 mexem no mesmo gate de segurança e ficam com a janela principal, que tem a autoria nuançada (memória `manifesto-sem-agente-sonnet-de-escrita`). As tarefas 3 e 4 são mecânicas.

## O que não pode quebrar
- Comando sem heredoc: o mapa de cwd é o mesmo de hoje, e todo caso atual de `hooks/testa-gate-publicacao-destino.sh` segue com o mesmo exit.
- Falha fechada: `desconhecida` continua barrando. Nenhum ramo novo libera sem o `gh` responder `isPrivate: true` (ou sem a declaração de privado aceita hoje).
- Corpo de heredoc que vai para shell (`bash <<`, `. /dev/stdin <<`, `source /dev/stdin <<`, `cat > t.sh` + `. t.sh`) continua lido como código no mapa de cwd.
- O `gh` citado dentro de um corpo de dado não passa a barrar em repositório privado.
- A segmentação continua sobre o texto cru (o `gh` depois do delimitador não some).
- Evento `PowerShell`: nada muda (não há heredoc `<<` no PowerShell, e a máscara não é aplicada lá).

## Regra de parada

O gate reimplementa a gramática do shell. Este plano para no modelo de ameaça do D3. Forma nova de corpo que muda o diretório do shell atual por consumidor que a máscara não reconhece é da #737, não desta rodada. Revisão que achar uma dessas registra como resíduo da #737 e não reprova. `hooks/lib/heredoc.cjs` não muda nesta rodada. Se um dos quatro guardas da tarefa 1 sair 0, a execução **para** e o achado sobe como `[design]`. Não se mexe na máscara para fazê-lo passar.

## Tarefas

### 1. Mapa de cwd sobre o texto com heredoc mascarado, com o mapa cru como reserva [tipo: implementar]
atende: D1, D3, D6
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks/lib | reaproveito mascararCorposDeHeredoc de hooks/lib/heredoc.cjs:839
desfecho: compor
prova-na-base: verde — os casos novos entram na bateria existente, que passa na base; a reprodução na base está medida no design (tabela no `main` d3b79717). O primeiro passo da execução escreve os casos e os roda vermelhos antes do conserto (ver "Ordem").
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: const textoDoMapa = ps ? texto : mascararCorposDeHeredoc(texto);
  para: const textoDoMapa = texto;
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  timeout: `1200000`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) heredoc antes do gh", caso "780 corpo print(it's) com gh privado passa"

**O que codar, em `hooks/gate-publicacao-destino.cjs`:**

1. Dentro de `empilhar`, em `conferirGhLeitura`, antes do `const mapas = ...`, a linha literal:
   `const textoDoMapa = ps ? texto : mascararCorposDeHeredoc(texto);`
   O `empilhar` é recursivo, e a máscara vale em toda profundidade. O `texto` interno de um wrapper (`bash -c "..."`) é mascarado do mesmo jeito.
2. O `const mapas` passa a montar dois mapas por origem:
   `({ o, mapa: cwdPorSegmento(textoDoMapa, o.cwd, ps, { noclobber: true }), reserva: cwdPorSegmento(texto, o.cwd, ps, { noclobber: true }) })`.
   Quando `textoDoMapa === texto`, a reserva é o mesmo mapa. Não otimize: a clareza vale mais que a chamada a menos.
3. `cwdsDoSegmentoGh(mapa, segmento, cwdDoEvento)` ganha o quarto parâmetro `reserva`. A busca, em ordem:
   ```
   itens = casamento exato (trim) no mapa
   se vazio: itens = casamento por includes no mapa
   se vazio e reserva: itens = casamento exato na reserva; se vazio, includes na reserva
   se vazio: [{ cwd: cwdDoEvento, incerto: true }]   (como hoje)
   ```
   O mapa mascarado que casa, incerto ou não, vale como está: a reserva só entra quando ele não casa com nada.
4. A chamada no laço de `empilhar` passa a reserva: `cwdsDoSegmentoGh(m, s, o.cwd, reserva)`.
5. Comentário curto acima da linha do item 1, citando a #780: o corpo do heredoc era lido como shell (parêntese → incerto; aspa solta → pasta errada, falha aberta). Cite também a máscara, que mantém como código o corpo que vai para shell.

**O que testar, em `hooks/testa-gate-publicacao-destino.sh`:** seção nova `echo "== (#780) heredoc antes do gh =="`, depois da última seção 702/723 e antes do placar. Ela reusa `H702` (lista privada com `termo702`), `D702`, `pay702`, `GH702`, `PUB` e `PRIV`. Monte:
- `R780="$RAIZ/r780"` com `mk702 "$R780" "https://github.com/dono/priv.git"` e o worktree `git -C "$R780" worktree add -q "$R780-wt" -b wt780`;
- `R780PUB="$RAIZ/r780pub"` com `mk702 "$R780PUB" "https://github.com/dono/publico780.git"`;
- `RASC780="$RAIZ/rasc780"`, pasta comum, com `corpo.md` contendo `termo702`.

Helper novo `confere780() { # nome, exit esperado, GH_RESPONSES (json por owner/repo), cwd, command, [extra env: VAR=valor]`. É o corpo do `confere702`, com `GH_RESPONSES="$3"`, `GH_RESPONSE='{"isPrivate":false}'` (o que não está no mapa é público) e `${6:+"$6"}` no `env`. Ele imprime `ok   780 <nome> (exit N)` ou `FALHA 780 <nome>`, guarda a saída em `S780` e conta `ok`/`falhou`. Antes de cada caso, `: > "$GH_INVOCATIONS"`.

Casos, todos com tool Bash e o comando montado por `printf` com quebras de linha reais. `<B>` é o corpo `print("it's ok")`, `<D>` é o corpo `# don't`, e o cwd do evento é `$R780`, salvo onde dito:
- "780 corpo print(it's) com gh privado passa": `cd $RASC780 && python - <<'PY'` + `<B>` + `PY` + `cd $R780-wt && gh pr edit 609 --title x --body-file $RASC780/corpo.md`, com o mapa `{"dono/priv":{"isPrivate":true}}`. Exit 0, e `grep -q '"repo","view","dono/priv"' "$GH_INVOCATIONS"` tem de casar (um `ok`/`FALHA` próprio: "780 o gh foi consultado").
- "780 corpo print(it's) com gh publico barra": o mesmo, com `{"dono/priv":{"isPrivate":false}}`. Exit 2, e `S780` contém "público".
- "780 corpo # don't com destino publico barra": o mesmo comando com `<D>` e `{"dono/priv":{"isPrivate":false}}`. Exit 2.
- "780 corpo p = 1 em privado passa": o comando com corpo `p = 1` e `{"dono/priv":{"isPrivate":true}}`. Exit 0.
- Guardas, com o cwd do evento `$R780` e o mapa `{"dono/priv":{"isPrivate":true},"dono/publico780":{"isPrivate":false}}`. Os quatro têm de sair 2:
  - "780 guarda . /dev/stdin": `. /dev/stdin <<'EOF'` + `cd $R780PUB` + `EOF` + `gh pr edit 1 --body-file $RASC780/corpo.md`;
  - "780 guarda source /dev/stdin": o mesmo, com `source /dev/stdin <<EOF`;
  - "780 guarda cat > t.sh e . t.sh": `cat > $RASC780/t.sh <<'EOF'` + `cd $R780PUB` + `EOF` + `. $RASC780/t.sh && gh pr edit 1 --body-file $RASC780/corpo.md`;
  - "780 guarda bash <<": `bash <<'EOF'` + `cd $R780PUB` + `EOF` + `gh pr edit 1 --body-file $RASC780/corpo.md`. Este é conservador: o `cd` do filho não move o pai, mas a máscara o mantém como código, e o gate barra como hoje.
- "780 gh citado em corpo de dado, repo privado, passa": `cat > $RASC780/n.md <<'EOF'` + `gh pr edit 1 --body termo702` + `EOF` + `echo ok`, com o mapa `{"dono/priv":{"isPrivate":true}}`. Exit 0.

**Ordem:** escreva a seção, rode a bateria **antes** do conserto e cole as linhas `FALHA 780` esperadas. São três: o print com gh privado, "o gh foi consultado" e o `# don't` público. Depois codar, e rodar de novo.

pronto quando: com o payload `PreToolUse` do Bash que o harness manda para o comando da #780 (`cd <rascunho> && python - <<'PY'` + `print("it's ok")` + `PY` + `cd <worktree de dono/priv> && gh pr edit 609 --body-file <corpo com termo>`, cwd do evento no checkout principal), o gate sai 0 com o `gh` respondendo privado e registra o `repo view dono/priv`. Com o `gh` respondendo público, sai 2 com "público". O contorno `# don't` sai 2, os quatro guardas saem 2 e os dois legítimos vizinhos saem 0. Provado por `bash hooks/testa-gate-publicacao-destino.sh`, que imprime `ok   780 <nome>` para cada caso acima e o placar `0 falha(s)`.

### 2. Bloco "Como o gate concluiu" nas três mensagens [tipo: implementar]
atende: D4, D5, D6
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 1
busca:
- catalogo | listar --raiz hooks | estendo visibilidadeDeUmRepo de hooks/gate-publicacao-destino.cjs:244
desfecho: estender
prova-na-base: verde — os casos de mensagem entram na bateria existente; na base a mensagem é a linha fixa "de visibilidade desconhecida (bloqueado por precaução)", medida no design. Os casos são escritos e rodados vermelhos antes do código.
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: motivosDeRepo.set(ownerRepo, motivoDaFalhaDoGh(e));
  para: void e;
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  timeout: `1200000`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) mensagem diz o que o gate concluiu", caso "780 mensagem gh com exit 1 nomeia o repo e o exit"

**Estruturas novas (escopo de módulo, ao lado de `publicosMemorizados`):**
- `const motivosDeRepo = new Map();`, de `owner/repo` para o texto do motivo. É gravado por `visibilidadeDeUmRepo` em todo ramo:
  - cache que vale: `"público, pelo cache de 'gh repo view'"`;
  - `isPrivate: true`: `"privado, apurado por 'gh repo view'"`;
  - `isPrivate: false`: `"público, apurado por 'gh repo view'"`;
  - JSON sem `isPrivate` booleano: `"a resposta do 'gh repo view' não traz isPrivate"`;
  - `catch (e)`: a linha literal `motivosDeRepo.set(ownerRepo, motivoDaFalhaDoGh(e));` antes do `return "desconhecida"`.
- `function motivoDaFalhaDoGh(e)` devolve:
  - `e.code === "ENOENT"`: `"o 'gh' não foi encontrado"`;
  - `e.code === "ETIMEDOUT"` ou `e.signal`: `"o 'gh repo view' não respondeu em 10 s"`;
  - `typeof e.status === "number"`: `` `o 'gh repo view' saiu com exit ${e.status}` ``;
  - resto (inclusive `SyntaxError` do `JSON.parse`): `"a resposta do 'gh repo view' não é JSON legível"`.
- `function explicarRepo(gitTop)` devolve um array de linhas, na ordem:
  - `RAINFOREST_GATE_SEM_REDE=1`: `` [`repositório ${gitTop}: desconhecido — RAINFOREST_GATE_SEM_REDE=1, a rede está desligada e o 'gh' não foi consultado`] ``;
  - sem `remotosDoGitHub(gitTop)`: `` [`repositório ${gitTop}: desconhecido — sem remoto do GitHub (URL de push), o 'gh' não tem a quem perguntar`] ``;
  - senão, uma linha por `{ ownerRepo, remotos }`: `` `repositório ${gitTop}, remoto ${remotos.join(", ")} (${ownerRepo}): ${motivosDeRepo.get(ownerRepo) || "não consultado"}` ``.
- `function explicarDestino(d)` devolve um array de linhas:
  - `d.fixa`: `["gist com --public: destino público por definição"]`;
  - `d.repo === "?"`: `["repositório de --repo, GH_REPO ou URL que o gate não lê (variável ou forma desconhecida): desconhecido"]`;
  - `d.repo` com rede desligada: `` [`${d.repo}: desconhecido — RAINFOREST_GATE_SEM_REDE=1, a rede está desligada e o 'gh' não foi consultado`] ``;
  - `d.repo`: `` [`${d.repo}: ${motivosDeRepo.get(d.repo) || "não consultado"}`] ``;
  - `d.incerto`: `` [`pasta ${d.cwd}: incerta — o comando muda de diretório num trecho que o gate não acompanha, e o 'gh' não foi consultado`] ``;
  - pasta sem git (`git(d.cwd, ["rev-parse","--show-toplevel"])` vazio): `` [`pasta ${d.cwd}: não é repositório git, o 'gh' não teria destino`] ``;
  - senão, `explicarRepo(gitTop)`. Se `declaradaPrivada(gitTop)`, acrescente `` `repositório ${gitTop}: declarado privado em .rainforest/config.json (só os termos da lista privada saem)` ``.
- `function blocoConclusao(linhas)` devolve `"\n\nComo o gate concluiu:\n" + linhas.map((l) => "  - " + l).join("\n") + "\n"`, ou `""` quando `linhas` está vazio. As linhas são deduplicadas (`[...new Set(linhas)]`).

**Onde entra:**
- `conferirGhLeitura` e `conferirGhPerdido`: no laço que calcula `pior`, junte `linhas.push(...explicarDestino(d))` para **cada** destino, depois do `visibilidadeDoDestino(d)`, para o motivo já estar gravado. Passe `linhas` como 6º parâmetro de `mensagemBloqueioGh`.
- `mensagemBloqueioGh(achados, familia, verbo, ehSubagente, visibilidade, linhas = [])`: a linha "Razão" fica como está, e o bloco entra logo depois dela, antes de "Trechos encontrados" (`blocoConclusao(linhas)`).
- `mensagemBloqueio(..., gitTop)`: o ramo `desconhecida` troca a linha fixa "visibilidade desconhecida — bloqueado por precaução." por `` `\n\nRepositório: visibilidade desconhecida.` `` + `blocoConclusao(explicarRepo(gitTop))`. A sugestão de `visibilidade-repo` continua depois, com a mesma condição. Os ramos `publica` ficam como estão.

**O que testar:** seção nova `echo "== (#780) mensagem diz o que o gate concluiu =="`, depois da seção da tarefa 1. Ela usa o `confere780` e confere `S780` com `grep -qF`. Cada conferência imprime `ok   780 mensagem <nome>` ou `FALHA 780 mensagem <nome>`:
- "incerto nomeia a pasta e não consultado": cwd `$R780`, comando `cd "$D" && gh pr edit 1 --body-file $RASC780/corpo.md`, mapa `{}`. Exit 2, e `S780` contém `Como o gate concluiu`, `pasta ` seguido do caminho de `$R780` (`esc`) e `não foi consultado`.
- "gh com exit 1 nomeia o repo e o exit": cwd `$R780`, `gh pr edit 1 --body-file $RASC780/corpo.md`, extra env `GH_EXIT_CODE=1`. Exit 2, e `S780` contém `(dono/priv)` e `exit 1`.
- "rede desligada": o mesmo, com extra env `RAINFOREST_GATE_SEM_REDE=1`. Exit 2, e `S780` contém `RAINFOREST_GATE_SEM_REDE=1, a rede está desligada`.
- "publico continua nomeando o repo": o mesmo, sem extra, com o mapa `{"dono/priv":{"isPrivate":false}}`. Exit 2, e `S780` contém `público (apurado por 'gh repo view')` e `(dono/priv): público, apurado por 'gh repo view'`.
- "Write sem remoto GitHub nomeia o gitTop": repo `R780L` (`git init` + commit, **sem** remoto). Payload `pay Write "$(esc "$R780L/d.md")" "nota termo702"` com `PAY_CWD`, como o teste 723D, rodado com `env HOME="$H702" RFM_ROOT="$D702" RAINFOREST_GH="$GH702" node "$GATE"`. Exit 2, e a saída contém `Como o gate concluiu`, `sem remoto do GitHub` e `visibilidade-repo`.

pronto quando: quem recebe o bloqueio sabe, sem abrir o código, se a trava é real ou é falha do gate: qual destino o gate considerou, o que concluiu e por quê. Com os payloads reais acima, a saída de cada caso traz a linha do motivo, e cada conferência falha quando a informação some: a mutação do `motivoDaFalhaDoGh` deixa vermelho o caso do exit 1. Provado por `bash hooks/testa-gate-publicacao-destino.sh`, que imprime `ok   780 mensagem <nome>` para os cinco e o placar `0 falha(s)`.

### 3. Medir os consumidores do cwd-efetivo que leem o texto cru [tipo: pesquisar]
atende: D2
arquivos: `docs/rainforest/design/2026-12-07-zerar-issues-24.md`
depende de: nenhuma
mutacao: n/a
  motivo: medição sem código; o efeito é a tabela no design e, com consumidor afetado, uma Issue
pronto quando: a seção `## Medida do D2` do design tem a tabela `| gate | chamada ao mapa | texto | heredoc print(it's) | heredoc # don't | conclusão |`, com uma linha por consumidor, cada uma começando por `| gate-`. São os sete: `gate-bateria-sem-timeout`, `gate-fechar-issue`, `gate-issue-no-pr`, `gate-mensagem-commit`, `gate-staging-total`, `gate-subagente-sem-gh` e `gate-worktree`.
- A coluna "chamada ao mapa" cita `arquivo:linha` da chamada. A coluna "texto" diz `cru`, `mascarado` ou `não usa o mapa`.
- Para os que leem o texto cru, as duas colunas de heredoc dão o cwd e o `incerto` que o segmento do comando depois do heredoc recebe. A medida é feita com a mesma chamada que o gate faz (mesma leitura e mesmas opções), sobre `cd <rascunho> && python - <<'PY'` + corpo + `PY` + `cd <repo> && <comando que o gate confere>`.
- Consumidor que lê o texto cru e tem o cwd errado ou incerto é "afetado". Para eles se abre **uma** Issue neste repositório, com a tabela, o comando de medida e a referência à #780. A linha de cada um leva o número dela.
- Provado por `grep -c "^| gate-" docs/rainforest/design/2026-12-07-zerar-issues-24.md`, que devolve 7, e por `gh issue view <n> --json title`, quando houver afetado.

### 4. Versão 2.27.2 [tipo: configurar]
atende: D7
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 1, 2
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
pronto quando: com o checkout da branch, depois de `git fetch origin main`, `node scripts/conferir-versao.cjs` sai 0, e:
- as duas `plugin.json` dizem `"version": "2.27.2"`;
- o selo da linha 7 do `README.md` diz `vers%C3%A3o-2.27.2` e `alt="versão 2.27.2"`;
- o `CHANGELOG.md` ganha `## 2.27.2 — <data do commit>` acima da 2.27.1, em prosa curta como as vizinhas. A entrada diz:
  - o mapa de cwd do gate de publicação passou a ler o corpo do heredoc como dado;
  - parêntese no corpo barrava publicação em repo privado (#780);
  - aspa solta num comentário liberava termo privado em repo público;
  - a mensagem de bloqueio ganhou o bloco "Como o gate concluiu".

### 5. Soma do mapa cru quando há corpo mascarado e o comando roda texto no shell atual [tipo: implementar]
atende: D1, D3
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 1, 2
busca:
- catalogo | listar --raiz hooks | estendo cwdsDoSegmentoGh de hooks/gate-publicacao-destino.cjs:1378
desfecho: estender
prova-na-base: verde — regressão da tarefa 1, não da base. A base barra os dois vetores (exit 2), e o commit `057f2edf` os libera; medido na emenda do design.
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: const somarCru = textoDoMapa !== texto && executaNoShellAtual(textoDoMapa);
  para: const somarCru = false;
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  timeout: `1200000`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) heredoc antes do gh", caso "780 guarda source de variavel com cd no corpo"
pronto quando: com o payload do Bash de `cat > t.sh <<'EOF'` + `cd <repo público>` + `EOF` + `f=t.sh; source "$f" && gh pr edit 1 --body-file <corpo com termo>`, com o cwd do evento num repo privado, o gate sai 2 e consulta `dono/publico780`, como a base. O mesmo vale para `eval "$(cat t.sh)"` e para o corpo com `\cd` no lugar de `cd`. O legítimo vizinho `cat > n.md` com `cd` no corpo, **sem** `source`, seguido de `cd <worktree privado> && gh ...`, sai 0. Os casos da #780 seguem saindo 0. Provado por `bash hooks/testa-gate-publicacao-destino.sh`, que imprime `ok   780 guarda source de variavel com cd no corpo (exit 2)`, `ok   780 guarda eval de cat com cd no corpo (exit 2)`, `ok   780 guarda source de variavel com \cd no corpo (exit 2)` e `ok   780 corpo de dado com cd, sem source, repo privado, passa (exit 0)`, e o placar `0 falha(s)`.

### 6. Achados da revisão: `.` em qualquer posição (falha fechada) e caso do bloco no `gh` perdido [tipo: implementar]
atende: D1, D4
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 5
busca:
- catalogo | listar --raiz hooks | estendo executaNoShellAtual de hooks/gate-publicacao-destino.cjs:1374
desfecho: estender
prova-na-base: verde — achado da revisão sobre código desta rodada; a base não tem `executaNoShellAtual`. Os guardas `builtin .` e `if .` cobrem as formas que as revisões de segurança dos commits `9f7ccbbe` e `1fd8ad13` apontaram; a mutação da tarefa os deixa vermelhos.
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: return /(?:^|[\s;&|({`])(?:source|eval|exec|\.)(?=\s)/.test(mascarado);
  para: return /(?:^|[\s;&|({`])(?:source|eval|exec)(?=\s)/.test(mascarado);
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  timeout: `1200000`
  fixture: testa-gate-publicacao-destino.sh, seção "(#780) heredoc antes do gh", caso "780 guarda if . com cd no corpo"
pronto quando: com o payload do Bash de `cat > t.sh <<'EOF'` + `cd <repo público>` + `EOF` + `f=t.sh; . "$f" && gh ...` (e as variantes `builtin . "$f"` e `if . "$f"; then gh ...; fi`), com o cwd do evento num repo privado, o gate sai 2 e consulta `dono/publico780`. O `.` como argumento (`find . -name x`) no mesmo comando de um heredoc com parêntese no corpo sai 2 também em repo privado: falso positivo aceito no design, depois de três revisões de segurança em que enumerar as posições de comando não convergiu. Com `cd <pub>; echo it\'s; gh pr edit ...` (o `gh` perdido pela segmentação), a mensagem traz "Como o gate concluiu" e "pasta <cwd do evento>: incerta". Os casos da #780 seguem saindo 0. Provado por `bash hooks/testa-gate-publicacao-destino.sh`, que imprime `ok   780 guarda . de variavel com cd no corpo (exit 2)`, `ok   780 guarda builtin . com cd no corpo (exit 2)`, `ok   780 guarda if . com cd no corpo (exit 2)`, `ok   780 ponto como argumento com heredoc barra (falso positivo aceito) (exit 2)`, `ok   780 mensagem gh perdido tem o bloco` e `ok   780 mensagem gh perdido nomeia a pasta incerta`, e o placar `0 falha(s)`.
