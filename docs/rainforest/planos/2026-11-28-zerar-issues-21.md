# Plano: Rodada 21 — recência do `.gates.json` pelo git, não pelo mtime (#732)

Design: docs/rainforest/design/2026-11-28-zerar-issues-21.md

## O que não pode quebrar

- Todo caso existente de `hooks/testa-portaria-fluxo-pulado.cjs`, `hooks/testa-aviso-fluxo.cjs`, `hooks/testa-aviso-fluxo-shell.cjs`, `hooks/testa-bloqueio-fluxo.cjs` e `scripts/testa-estado-leve.sh` mantém o exit esperado. A única exceção é o `O5`, que a tarefa 2 reescreve (D2). Nenhum caso é apagado.
- `.gates.json` com campo `branch` decide pela igualdade, sem olhar data nenhuma (D10 de `fluxo-pulado-bloqueio`).
- O diff commitado da branch (`tocadoPelaBranch`) continua abrindo o trilho como hoje.
- `.gates.json` não rastreado segue a regra de hoje (mtime de menos de 24 h). Por isso os casos F, G, N3, O1 a O4 e O10 não mudam: neles o arquivo nunca é commitado.

## Forma da peça (a tarefa 1 escreve a lib; as outras usam)

Em `hooks/lib/caminho-leve.cjs`:

1. **Função nova `recenciaPeloGit(gitTop, agora)`**, logo depois de `gitEm`, escrita assim (cada linha literal, mesmo recuo):

```js
/** Recência dos `.gates.json` pelo git (zerar-issues-21 D1). `commitados`: caminhos que algum
 *  commit das últimas 24 h tocou. `sujos`: modificados, não rastreados ou ignorados, que o
 *  checkout não grava e por isso valem pelo mtime. Caminhos relativos a gitTop, com `/` e em
 *  minúsculas. null quando o git não responde (sem commit, sem git): aí a recência não abre. */
function recenciaPeloGit(gitTop, agora) {
  const desde = new Date(agora - UM_DIA_MS).toISOString();
  const log = gitEm(gitTop, ['-c', 'core.quotepath=false', 'log', `--since=${desde}`, '--format=', '--name-only', '-z', '--', '*.gates.json']);
  const status = gitEm(gitTop, ['-c', 'core.quotepath=false', 'status', '--porcelain', '-z', '--untracked-files=all', '--ignored=matching', '--', '*.gates.json']);
  if (log === null || status === null) return null;
  const commitados = new Set(log.split(/[\0\n]/).filter(Boolean).map((p) => p.toLowerCase()));
  const sujos = new Set();
  const itens = status.split('\0');
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i];
    if (item.length < 4) continue;
    sujos.add(item.slice(3).toLowerCase());
    if (item[0] === 'R' || item[0] === 'C') i++;
  }
  return { commitados, sujos };
}
```

2. **`gateAbreFluxo(dados, { branch, recente })`**: com `branch` string no JSON, `return dados.branch === branch;`; sem, `return recente();`. O comentário acima dela troca "mtime de menos de 24 h" por "recência pelo git (`recenciaPeloGit`)". No docblock de `protheusAberto`, "pelo `gateAbreFluxo`" ganha "(recência pelo git)"; o resto dele só muda na tarefa 2.
3. **`protheusAberto`**: na tarefa 1 a assinatura fica como está. Ao lado do `lerDiff`, um cache igual para a recência:
   `  let recenciaCache;` e `  const lerRecencia = () => (recenciaCache === undefined ? (recenciaCache = recenciaPeloGit(gitTop, agora)) : recenciaCache);`.
   No laço, o bloco `const abrePeloArquivo = exigeVinculo ? ... : gateAbreFluxo(...)` e o `if (abrePeloArquivo) return true;` viram:

```js
      const rel = path.relative(gitTop, arq).split(path.sep).join('/').toLowerCase();
      const recente = () => {
        const r = lerRecencia();
        if (r === null) return false;
        return r.sujos.has(rel) ? agora - mtimeMs < UM_DIA_MS : r.commitados.has(rel);
      };
      if (exigeVinculo ? typeof dados.branch === 'string' && dados.branch === branch : gateAbreFluxo(dados, { branch, recente })) return true;
```

   Na tarefa 2, o parâmetro `exigeVinculo` sai da assinatura (`protheusAberto({ gitTop, branch, agora = Date.now() })`), o comentário acima perde a frase sobre ele, e a última linha do bloco vira `      if (gateAbreFluxo(dados, { branch, recente })) return true;`.

4. **`hooks/portaria.cjs`** (tarefa 2): a linha `    && protheusAberto({ gitTop: raiz, branch: obterBranch(raiz), exigeVinculo: trilho !== "protheus" });` vira `    && protheusAberto({ gitTop: raiz, branch: obterBranch(raiz) });`. O comentário das três linhas acima dela passa a dizer: trilho protheus aberto para a branch libera o escritor também com o trilho rainforest na raiz; a recência vem do git, que um `git worktree add` não renova (zerar-issues-21 D2).

**Convenção dos testes em `hooks/testa-portaria-fluxo-pulado.cjs`** (tarefas 1 a 3):

- O helper `git(cwd, args)` (linha 45) ganha um terceiro parâmetro opcional `env`. Com ele, `spawnSync` recebe `env: { ...process.env, ...env }`.
- Logo depois dele entram `const DOIS_DIAS_ISO = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();` e `function commitVelho(cwd, msg) { git(cwd, ["commit", "-q", "-m", msg], { GIT_COMMITTER_DATE: DOIS_DIAS_ISO, GIT_AUTHOR_DATE: DOIS_DIAS_ISO }); }`.
- Na seção O, `comDiff` troca os seus quatro `git(repo.main, ["commit", "-q", "-m", <msg>])` por `commitVelho(repo.main, <msg>)`: os casos O6 a O16 medem o diff, e um commit de agora abriria o trilho pela recência.

## Tarefas

### 1. Recência do `.gates.json` pelo git na lib [tipo: implementar]
atende: D1
arquivos: `hooks/lib/caminho-leve.cjs`, `hooks/testa-portaria-fluxo-pulado.cjs`
depende de: nenhuma
busca:
- repo | grep -n "function gitEm\|function gateAbreFluxo\|function protheusAberto\|exigeVinculo" hooks/lib/caminho-leve.cjs | ponto único da decisão por arquivo; `gitEm` já existe e serve à função nova
- repo | grep -n "^function git(\|const comDiff\|const comRainforest\|comRaizVelha" hooks/testa-portaria-fluxo-pulado.cjs | helpers da seção O que os casos novos reusam
- catalogo | pulado: `arquivosDaBranch` mede o diff da branch, não a data do commit; nenhuma peça lê `%ct`, `--since` nem `git status` sobre `.gates.json`
desfecho: construir
O que fazer:
- `hooks/lib/caminho-leve.cjs`: itens 1 a 3 da "Forma da peça", na versão da tarefa 1 (o `exigeVinculo` fica, para o `O5` atual seguir 2 até a tarefa 2).
- `hooks/testa-portaria-fluxo-pulado.cjs`: a convenção dos testes (helper `git` com `env`, `commitVelho`, `comDiff` com `commitVelho`). Depois do bloco do `O17`, ainda dentro da seção O, casos novos, todos com `repo = novoRepo()`, `despachar(repo, repo.main, "rainforest-mind:executor")` e `descartar(repo)`, sem trilho rainforest:
  - "O20 .gates.json da raiz commitado ha 2 dias com mtime de agora (worktree novo) nao abre: exit 2": grava `docs/plans/x.gates.json` com `{}`, `git add`, `commitVelho`, depois `fs.utimesSync(arq, new Date(), new Date())`.
  - "O21 .gates.json da raiz commitado agora com mtime de 2 dias abre: exit 0": grava, `git add`, `git commit` normal, depois `envelhecer(arq)`.
mutacao:
  arquivo: `hooks/lib/caminho-leve.cjs`
  de: `        return sujo ? agora - mtimeMs < UM_DIA_MS : r.commitados.has(rel);`
  para: `        return agora - mtimeMs < UM_DIA_MS;`
  bateria: `node hooks/testa-portaria-fluxo-pulado.cjs`
  fixture: testa-portaria-fluxo-pulado.cjs, caso "O20 .gates.json da raiz commitado ha 2 dias com mtime de agora (worktree novo) nao abre: exit 2"
prova-na-base: verde — caso novo. No `main` `41165e1e`, `gateAbreFluxo` decide pelo `fs.statSync(arq).mtimeMs` (`hooks/lib/caminho-leve.cjs:195` e `:109`). Um `.gates.json` commitado há 2 dias com mtime de agora abre, e o O20 sairia 0.
pronto quando: com um repositório protheus em que o `.gates.json` foi commitado há 2 dias e o checkout acabou de gravá-lo (mtime de agora), a portaria barra o executor, e com o mesmo arquivo commitado agora e mtime velho ela libera. Provado por `node hooks/testa-portaria-fluxo-pulado.cjs` imprimindo `ok` em O20 e O21 e a linha final `falhou: 0`.

### 2. Recência vale também sob o trilho rainforest [tipo: implementar]
atende: D2
arquivos: `hooks/portaria.cjs`, `hooks/lib/caminho-leve.cjs`, `hooks/testa-portaria-fluxo-pulado.cjs`
depende de: 1
busca:
- repo | grep -n "exigeVinculo" hooks/portaria.cjs | única chamada que passa o parâmetro
- catalogo | pulado: tira um parâmetro de uma chamada existente; não há peça nova a procurar
desfecho: estender
O que fazer:
- `hooks/lib/caminho-leve.cjs`: a parte da tarefa 2 do item 3 da "Forma da peça" (sai o `exigeVinculo`).
- `hooks/portaria.cjs`: item 4 da "Forma da peça".
- `hooks/testa-portaria-fluxo-pulado.cjs`:
  - O caso `O5` passa a se chamar "O5 trilho rainforest na raiz e .gates.json do cliente commitado ha 2 dias com mtime de agora: exit 2". O `preparar` grava `Cliente/docs/plans/x.gates.json` com `{}`, faz `git add Cliente`, chama `commitVelho` e faz `fs.utimesSync` para agora. O comentário acima dele troca "o mtime nao conta" por "o mtime de arquivo limpo nao conta; vale a data do commit".
  - Caso novo depois do `O5`: "O18 trilho rainforest na raiz e .gates.json do cliente nao rastreado e recente: exit 0". Usa `comRainforest` e grava sem commitar.
  - Caso novo em bloco próprio, depois do `O13`: "O19 (#732) trilho rainforest, branch fix/ sem fluxo, .gates.json do cliente commitado na main ha pouco: exit 0". Passos:
    1. `novoRepo`, depois `docs/rainforest/estado`.
    2. Grava `Cliente/docs/plans/x.gates.json` com `{}`, faz `git add Cliente` e `git commit` normal.
    3. `update-ref refs/remotes/origin/main HEAD` e `symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main`.
    4. `checkout -q -b fix/cliente-x`, grava `Cliente/outro.txt`, `git add Cliente` e `git commit` normal.
    5. `envelhecer` no `.gates.json`, para provar que quem decide é a data do commit e não o mtime.
mutacao:
  arquivo: `hooks/portaria.cjs`
  de: `    && protheusAberto({ gitTop: raiz, branch: obterBranch(raiz) });`
  para: `    && trilho === "protheus" && protheusAberto({ gitTop: raiz, branch: obterBranch(raiz) });`
  bateria: `node hooks/testa-portaria-fluxo-pulado.cjs`
  fixture: testa-portaria-fluxo-pulado.cjs, caso "O19 (#732) trilho rainforest, branch fix/ sem fluxo, .gates.json do cliente commitado na main ha pouco: exit 0"
prova-na-base: verde — caso novo. No `main` `41165e1e` a portaria passa `exigeVinculo: true` sob o trilho rainforest (`hooks/portaria.cjs:1022`), e o O19 sairia 2. É o caso da #732.
pronto quando: com o layout da #732 (trilho rainforest na raiz, branch `fix/` sem fluxo rainforest e `.gates.json` de cliente commitado na `main` na última hora, sem `branch`), a portaria libera o executor. Com o mesmo arquivo commitado há 2 dias e mtime de agora, ela barra. Provado por `node hooks/testa-portaria-fluxo-pulado.cjs` imprimindo `ok` em O5, O18 e O19 e a linha final `falhou: 0`.

### 3. Arquivo sujo vale pelo mtime [tipo: teste]
atende: D1
arquivos: `hooks/testa-portaria-fluxo-pulado.cjs`, `hooks/lib/caminho-leve.cjs`
depende de: 2
O que fazer:
- Só acrescenta teste e roda a mutação. Se o caso falhar, a correção vai na `recenciaPeloGit`, nesta mesma tarefa, sem mudar a "Forma da peça".
- `hooks/testa-portaria-fluxo-pulado.cjs`, depois do O21, sem trilho rainforest:
  - "O22 .gates.json da raiz commitado ha 2 dias e modificado agora abre: exit 0": grava, `git add`, `commitVelho`, depois regrava com `{"x":1}`.
  - "O23 .gates.json da raiz ignorado pelo .gitignore e recente abre: exit 0": grava `.gitignore` com `docs/plans/x.gates.json`, faz `git add .gitignore` e `git commit` normal. Depois grava o `.gates.json`.
  - "O24 .gates.json da raiz ignorado e de 2 dias nao abre: exit 2": igual ao O23, mais `envelhecer`.
mutacao:
  arquivo: `hooks/lib/caminho-leve.cjs`
  de: `    else sujos.add(caminho);`
  para: `    else void caminho;`
  bateria: `node hooks/testa-portaria-fluxo-pulado.cjs`
  fixture: testa-portaria-fluxo-pulado.cjs, caso "O22 .gates.json da raiz commitado ha 2 dias e modificado agora abre: exit 0"
prova-na-base: verde — caso novo; na base o O22 sai 0 pelo mtime, e o caso prende que a peça nova não perde o arquivo sujo
pronto quando: com um `.gates.json` commitado há 2 dias e editado agora (o trabalho em curso, ainda não commitado), a portaria libera o executor. Com um ignorado recente, também libera, e com um ignorado de 2 dias, barra. Provado por `node hooks/testa-portaria-fluxo-pulado.cjs` imprimindo `ok` em O22, O23 e O24 e a linha final `falhou: 0`.

### 4. Aviso de fluxo segue a portaria no repositório misto [tipo: implementar]
atende: D3
arquivos: `hooks/lib/aviso-fluxo-comum.cjs`, `hooks/testa-aviso-fluxo.cjs`
depende de: 3
busca:
- repo | grep -n "function fluXoAberto\|require('./caminho-leve.cjs')" hooks/lib/aviso-fluxo-comum.cjs | ponto único da decisão do aviso
- catalogo | pulado: reusa `protheusAberto` e `temPastaDePlans`, já exportadas por `hooks/lib/caminho-leve.cjs`
desfecho: estender
O que fazer:
- `hooks/lib/aviso-fluxo-comum.cjs`: o `require` de `./caminho-leve.cjs` passa a trazer também `temPastaDePlans`. No ramo `trilho === 'rainforest'` de `fluXoAberto`, a decisão vira duas linhas: `if (resolver({ cwd: gitTop }) !== null) return true;` e `return temPastaDePlans(gitTop) && protheusAberto({ gitTop, branch: branchAtual(gitTop) });`. Acima delas, um comentário de uma linha: repositório misto, o trilho protheus aberto na branch também conta, como na portaria (zerar-issues-21 D3).
- `hooks/testa-aviso-fluxo.cjs`: helper `commitarGatesCliente(sandbox, velho)`. Ele grava `Cliente/docs/plans/x.gates.json` com `{ gates: [] }`, faz `git add Cliente` e commita com `execSync`. Com `velho`, passa `env: { ...process.env, GIT_COMMITTER_DATE: <iso de 2 dias>, GIT_AUTHOR_DATE: <o mesmo> }`. Dois casos, registrados como `casos['<nome>'] = function () { const sandbox = criarSandbox(); try { ... } finally { limparSandbox(sandbox); } }`, copiando o caso `protheus: bloqueia`. `passou` e `bloqueou` devolvem texto de erro ou `null`: com texto, o caso lança `new Error(...)`. Cada um com `criarSandbox`, `criarDirEstadoVazio`, o helper, `criarBranch(sandbox, 'fix/x')`, um `scripts/x.cjs` e o payload `Edit` do caso `protheus: bloqueia` com um `session_id` próprio:
  - "misto: gates do cliente commitado ha pouco abre, edicao passa": `passou(...)`.
  - "misto: gates do cliente commitado ha 2 dias com mtime de agora, edicao bloqueia": `bloqueou(...)`.
mutacao:
  arquivo: `hooks/lib/aviso-fluxo-comum.cjs`
  de: `    return temPastaDePlans(gitTop) && protheusAberto({ gitTop, branch: branchAtual(gitTop) });`
  para: `    return false;`
  bateria: `node hooks/testa-aviso-fluxo.cjs`
  fixture: testa-aviso-fluxo.cjs, caso "misto: gates do cliente commitado ha pouco abre, edicao passa"
prova-na-base: verde — caso novo. No `main` `41165e1e`, o ramo rainforest de `fluXoAberto` (`hooks/lib/aviso-fluxo-comum.cjs:117`) olha só o `resolver`, e o primeiro caso bloquearia.
pronto quando: com a sessão principal editando código numa branch `fix/` de repositório misto e o `.gates.json` do cliente commitado há pouco, o aviso de fluxo deixa a edição passar. Com o arquivo commitado há 2 dias, ele bloqueia. Provado por `node hooks/testa-aviso-fluxo.cjs` imprimindo `ok` nos dois casos `misto:` e terminando com exit 0.

### 5. Versão 2.18.0 [tipo: docs]
atende: D4
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 2, 3, 4, 6
O que fazer:
- `"version": "2.18.0"` nos dois `plugin.json`. No `README.md`, linha 7, os dois pontos do selo (`vers%C3%A3o-<atual>-` e `alt="versão <atual>"`) passam a 2.18.0.
- Entrada `## 2.18.0 — 2026-11-28` no topo das versões do `CHANGELOG.md`, no formato da `## 2.17.5` (linha de resumo e bullets que abrem com `**título (#732).**`), cobrindo:
  - a recência de um `.gates.json` sem `branch` vem do git: data do último commit se o arquivo está limpo, mtime se está modificado, não rastreado ou ignorado;
  - por isso a recência vale também sob o trilho rainforest (repositório misto, #732), e um worktree novo não abre mais o trilho protheus pelo mtime;
  - o aviso de fluxo segue a portaria no repositório misto.
  - o caso `parada ... junto da jornada` de `hooks/testa-mod-relogio.cjs` não falha mais quando roda nos 5 min depois da meia-noite (tarefa 6).
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
prova: `grep -q '"version": "2.18.0"' .claude-plugin/plugin.json`
pronto quando: com os manifestos que o cache lê para instalar, provado por `grep -c '"version": "2.18.0"' .claude-plugin/plugin.json .codex-plugin/plugin.json` imprimindo 1 em cada, `grep -c '2.18.0' README.md` imprimindo 1 (a linha do selo) e `grep -c '^## 2.18.0 — 2026-11-28' CHANGELOG.md` imprimindo 1.

## Baterias que a integração roda

`node hooks/testa-portaria-fluxo-pulado.cjs` (98 s na base), `node hooks/testa-aviso-fluxo.cjs`, `node hooks/testa-aviso-fluxo-shell.cjs`, `node hooks/testa-bloqueio-fluxo.cjs` e `bash scripts/testa-estado-leve.sh`, todas com 0 falhas.

### 6. Caso da jornada no testa-mod-relogio não depende da hora em que roda [tipo: teste]
atende: D4
arquivos: `hooks/testa-mod-relogio.cjs`
depende de: nenhuma
busca:
- repo | grep -n "mesmoDia" hooks/relogio-puro.mjs | a jornada só acende com a última mensagem no mesmo dia local de `agora`
- catalogo | pulado: uma linha de teste
desfecho: estender
O que fazer:
- `hooks/testa-mod-relogio.cjs`, caso "parada: janela ha 32 min com Ociosidade maxima: 30 min, junto da jornada": `ultimo_ms: agora - 5 * MIN` vira `ultimo_ms: agora`, com um comentário de duas linhas dizendo o porquê.
- Motivo: o CI do PR #747 rodou o caso às 00h02 UTC. Com `agora - 5 min`, a última mensagem caiu no dia anterior, `mesmoDia` deu falso e o caso falhou (`Cannot read properties of null (reading 'hora')`). É flake pré-existente, achado no `fechar` da rodada 20, e entra aqui porque esta rodada ainda está no `executar` (regra 6).
mutacao: n/a
  motivo: conserto de flake no próprio teste; o comportamento de `relogio-puro.mjs` não muda. A prova é o relógio fixado em 00h02 local por preload (`Date.now`), vermelho antes e verde depois.
prova: `node --require <preload que fixa Date.now em 00h02 local do dia seguinte> hooks/testa-mod-relogio.cjs`
pronto quando: com `Date.now()` fixado em 00h02 local por `--require`, `node hooks/testa-mod-relogio.cjs` imprime `ok` no caso `parada: janela ha 32 min com Ociosidade maxima: 30 min, junto da jornada` e termina com `0 falha(s)`; antes do conserto o mesmo comando imprimia `FALHA` nesse caso e `1 falha(s)`.

### 7. Pasta inteira ignorada vale pelo mtime (revisor do fluxo, primeira volta) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/caminho-leve.cjs`, `hooks/lib/aviso-fluxo-comum.cjs`, `hooks/testa-portaria-fluxo-pulado.cjs`
depende de: 4
busca:
- repo | grep -n "ignored=matching" hooks/lib/caminho-leve.cjs | o `git status` lista a pasta ignorada inteira (`!! docs/plans/`), não o arquivo
- catalogo | pulado: prefixo de pasta dentro de `recenciaPeloGit`
desfecho: estender
O que fazer:
- `hooks/lib/caminho-leve.cjs`: em `recenciaPeloGit`, a entrada que termina em `/` vai para `pastasSujas`, e o resto para `sujos`. Em `recente()`, o arquivo é sujo se está em `sujos` ou começa por alguma `pastasSujas`. As mutações das tarefas 1 e 3 passam a ler as linhas novas: o `de:` delas foi emendado.
- `hooks/lib/aviso-fluxo-comum.cjs`: o comentário do ramo protheus troca "senão mtime < 24 h" por "senão a recência pelo git" (achado `[baixa]` do revisor).
- `hooks/testa-portaria-fluxo-pulado.cjs`, depois do O24:
  - O25: `.gitignore` com `docs/plans/` e um `.gates.json` recente dentro; abre, exit 0.
  - O26: o mesmo layout com o arquivo de 2 dias; não abre, exit 2.
mutacao:
  arquivo: `hooks/lib/caminho-leve.cjs`
  de: `        const sujo = r.sujos.has(rel) || r.pastasSujas.some((p) => rel.startsWith(p));`
  para: `        const sujo = r.sujos.has(rel);`
  bateria: `node hooks/testa-portaria-fluxo-pulado.cjs`
  fixture: testa-portaria-fluxo-pulado.cjs, caso "O25 .gates.json recente em pasta inteira ignorada abre: exit 0"
prova-na-base: verde no `2b5972d2` (a base valia pelo mtime). No HEAD `3a8e4b43` sai 2: é a regressão que o revisor mediu.
pronto quando: com `.gitignore` ignorando a pasta `docs/plans/` inteira e um `.gates.json` recente dentro dela, a portaria libera o executor; com o arquivo de 2 dias, barra. Provado por `node hooks/testa-portaria-fluxo-pulado.cjs` imprimindo `ok` em O25 e O26 e a linha final `falhou: 0`.
