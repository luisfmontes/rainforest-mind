# Plano: verificar exige as checagens baratas do CI (S3) e as quatro [baixa]

Design: docs/rainforest/design/2026-12-04-verificar-baratas.md

## O que não pode quebrar
- O `marcar verificar ok` em repositório sem `.github/workflows/baterias.yml` (repo de cliente, caixa de areia de bateria) segue exatamente como hoje: nenhuma checagem nova roda.
- O `marcar verificar ok` com `--raiz` segue sem rodar checagem nesta árvore.
- O `leve` segue gravando no trilho rainforest e no protheus como hoje (`scripts/testa-estado-leve.sh`, se existir, ou o caso do `leve` em `scripts/testa-estado.sh`).
- O `gate-publicacao-destino` segue liberando `gh api orgs/<org>/memberships/<login>` legítimo (`hooks/testa-gate-publicacao-destino.sh`).

## Tarefas

### 1. O `marcar verificar ok` roda conferir-versao, conferir-glossario e conferir-caixas [tipo: implementar]
atende: D1, D2
prova: `node scripts/testa-checagens-baratas.cjs`
arquivos: `scripts/lib/checagens-baratas.cjs` (novo), `scripts/estado.cjs`, `scripts/testa-checagens-baratas.cjs` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova), `scripts/testa-registrar-erro.sh` (emenda do CI: copia `scripts/lib/` inteiro, e a lib nova exige o resolver do git)
depende de: nenhuma
busca:
- repo | grep -n "if (estagio === 'verificar')" scripts/estado.cjs | o bloco que roda a catraca de mutações e o `afrouxa` no `marcar` (perto de :3490); a checagem nova entra depois do `afrouxa`, no mesmo bloco
- repo | grep -n "conferir-versao\|conferir-glossario\|varrer-baterias" .github/workflows/baterias.yml | as três checagens e os argumentos que o CI usa
- catalogo | pulado: só orquestra três scripts que já existem
desfecho: estender
- **Lib nova `scripts/lib/checagens-baratas.cjs`**, exportando `rodarChecagensBaratas({ raiz })`:
  - `raiz` é o toplevel do repositório.
  - Sem `<raiz>/.github/workflows/baterias.yml`, devolve `null` sem rodar nada (D2).
  - Para cada uma das três, roda só se o script existir em `<raiz>/scripts/`. A ordem é:
    - `conferir-versao.cjs`, sem argumentos;
    - `conferir-glossario.cjs --exigir --caminhos`;
    - `conferir-caixas.cjs --raiz <raiz> --base <merge-base HEAD origin/main>`. Sem merge-base, vai sem `--base`.
  - Cada uma roda com `spawnSync(process.execPath, [...], { cwd: raiz, encoding: 'utf8', windowsHide: true, timeout: 120000 })`.
  - A primeira com `status !== 0` faz a função devolver a mensagem de recusa. A mensagem começa com `RECUSADO: checagem barata do CI falhou:` e traz o comando e as últimas 20 linhas de stdout+stderr. Sem falha, devolve `null`.
- **Em `scripts/estado.cjs`**, no bloco `if (estagio === 'verificar')` do `marcar` com status ok, depois do `afrouxa`:
  - Quando não há `raizCodigo`, resolve o toplevel de `RAIZ` (`git rev-parse --show-toplevel`) e chama a lib.
  - Recusa devolvida → `console.error(recusa); process.exit(2)`.
- **Bateria nova `scripts/testa-checagens-baratas.cjs`**, com caixa em `fs.mkdtempSync` fora do repo, `git init` e scripts stub. Cada stub grava o `process.argv` num arquivo e sai com o código lido de uma variável de ambiente. Casos:
  - A: workflow presente e os três stubs com exit 0 → `null`.
  - B: o stub do `conferir-versao` sai 2 e imprime `VERSAO-ATRASADA` → a mensagem contém `RECUSADO`, `conferir-versao` e `VERSAO-ATRASADA`.
  - C: sem `.github/workflows/baterias.yml` e com os stubs saindo 1 → `null`, e nenhum stub rodou (arquivo de argv ausente).
  - D: o stub do `conferir-caixas` recebe `--raiz <raiz>`.
  - E: só o `conferir-glossario` falha → a mensagem cita `conferir-glossario`.
  - F, ponta a ponta pelo CLI: numa caixa com `.github/workflows/baterias.yml` e o stub do `conferir-versao` saindo 2, `node scripts/estado.cjs marcar --estagio verificar --status ok` sai 2 e a saída contém `checagem barata do CI falhou`. Monte o fluxo da caixa como os helpers da `scripts/testa-estado.sh` fazem. Se o custo de montar o fluxo inteiro passar de 40 linhas, troque o F por um caso que confirme, por `require`, que o `estado.cjs` chama a lib, e diga isso no relatório.

mutacao:
  arquivo: `scripts/lib/checagens-baratas.cjs`
  de: `if (r.status !== 0)`
  para: `if (false)`
  bateria: `node scripts/testa-checagens-baratas.cjs`
pronto quando: `node scripts/testa-checagens-baratas.cjs` sai 0. Com a mutação, os casos B e E falham.

### 2. O `leve` não cai quando `docs/plans` é arquivo [tipo: implementar]
atende: D3
prova: `bash scripts/testa-leve-plans-arquivo.sh`
arquivos: `scripts/estado.cjs`, `hooks/lib/caminho-leve.cjs`, `scripts/testa-leve-plans-arquivo.sh` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova)
depende de: 1
busca:
- repo | grep -n "readdirSync(pastaPlanos)" scripts/estado.cjs | a linha sem guarda (:2634)
- repo | grep -n "function detectarTrilho\|function temPastaDePlans" hooks/lib/caminho-leve.cjs | a guarda que já existe e o `existsSync` que aceita arquivo
- catalogo | pulado: troca por função que já existe
desfecho: estender
- Em `scripts/estado.cjs`, no `leve`, `temGates` passa a ser `detectarTrilho(raizLeve) === 'protheus' || <o mesmo critério para quando há estado>`. O jeito mínimo é envolver o `readdirSync` num `try/catch` que dá `false`, mantendo a semântica.
- Em `hooks/lib/caminho-leve.cjs`, `temPastaDePlans` passa a exigir diretório: `try { return fs.statSync(d).isDirectory(); } catch { return false; }`.
- **Bateria nova `scripts/testa-leve-plans-arquivo.sh`**, com caixa em `mktemp -d` fora do repo, `git init` e uma branch `fluxo/x`. Casos:
  - `docs/plans` como ARQUIVO e sem `docs/rainforest/estado` → `node <SRC>/scripts/estado.cjs leve --motivo teste --repo <caixa>` sai 2, a saída contém `RECUSADO: nem docs/rainforest/estado/` e não contém `ENOTDIR`.
  - `node -e` com `require('<SRC>/hooks/lib/caminho-leve.cjs').temPastaDePlans('<caixa>')` imprime `false` com `docs/plans` arquivo, e `true` com `docs/plans` diretório.

mutacao:
  arquivo: `hooks/lib/caminho-leve.cjs`
  de: `return fs.statSync(d).isDirectory();`
  para: `return fs.existsSync(d);`
  bateria: `bash scripts/testa-leve-plans-arquivo.sh`
pronto quando: `bash scripts/testa-leve-plans-arquivo.sh` sai 0. Com a mutação, o caso do `temPastaDePlans` com arquivo falha.

### 3. `RE_API_SO_MEMBRO` sem contrabarra e os dois docstrings no lugar [tipo: implementar]
atende: D4, D5
prova: `bash hooks/testa-gate-membro-contrabarra.sh`
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/lib/caminho-leve.cjs`, `hooks/testa-gate-membro-contrabarra.sh` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova)
depende de: 2
busca:
- repo | grep -n "RE_API_SO_MEMBRO" hooks/gate-publicacao-destino.cjs | a regex (:841) e o uso (:1018)
- repo | grep -n "membro\|memberships" hooks/testa-gate-publicacao-destino.sh | como a bateria existente monta o payload do gate para `gh api`
- catalogo | pulado: troca de classe de caractere
desfecho: estender
- Nos quatro segmentos da regex, `[^/?#%]+` vira `[^/?#%\\]+`.
- O docstring `/** #707 (D1): flags de \`gh api\` que levam valor (\`gh api --help\`). */` desce para logo acima de `const FLAGS_API_VALOR`. O comentário do #761 fica colado à regex.
- Em `hooks/lib/caminho-leve.cjs`, o docstring `/** Há alguma pasta \`docs/plans\` que \`protheusAberto\` leria? ... */` desce para logo acima de `function temPastaDePlans`.
- **Bateria nova `hooks/testa-gate-membro-contrabarra.sh`**, no molde do payload da `hooks/testa-gate-publicacao-destino.sh`. Casos:
  - `gh api -X PUT orgs/o/memberships/u` é liberado, como hoje.
  - `gh api -X PUT 'orgs/o/memberships/..\x'` NÃO é liberado pela isenção de membro: o exit do gate é diferente do da linha anterior, ou a decisão no stdout é diferente.

mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: `const RE_API_SO_MEMBRO = /^orgs\/(?!\.{1,2}(?:[/?#]|$))[^/?#%\\]+`
  para: `const RE_API_SO_MEMBRO = /^orgs\/(?!\.{1,2}(?:[/?#]|$))[^/?#%]+`
  bateria: `bash hooks/testa-gate-membro-contrabarra.sh`
pronto quando: `bash hooks/testa-gate-membro-contrabarra.sh` sai 0. `grep -n "#707 (D1)" -A1 hooks/gate-publicacao-destino.cjs` mostra `FLAGS_API_VALOR` na linha seguinte. `grep -n "Há alguma pasta" -A2 hooks/lib/caminho-leve.cjs` mostra `function temPastaDePlans` logo abaixo do fim do docstring.

### 4. O S5 ganha o caso de rename e o de subpasta [tipo: teste]
atende: D6
prova: `bash scripts/testa-estado-so-estado.sh`
arquivos: `scripts/testa-estado-so-estado.sh` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova)
depende de: 3
busca:
- repo | grep -n "prepara_s5\|transcrito_para\|E_REPO=" scripts/testa-estado.sh | os helpers que montam o fluxo e o veredito na caixa
- repo | grep -n "function soEstadoDoFluxo" -A14 scripts/estado.cjs | o `--no-renames` e o `--show-prefix`
- catalogo | pulado: só teste
desfecho: estender
- **Bateria nova `scripts/testa-estado-so-estado.sh`**, com os helpers copiados da `scripts/testa-estado.sh` (só os necessários). Casos:
  - S5-c, rename: depois do `exigir revisar`, um commit renomeia `outro.txt` para `docs/rainforest/estado/<slug>.json`. O conteúdo do estado é mantido: copie o estado, apague-o e faça `git mv outro.txt` sobre ele com o conteúdo do estado. O `marcar revisar ok` sai 2 com `HEAD mudou durante a revisao`, porque o caminho de origem também mudou.
  - S5-d, subpasta: o repositório da caixa tem o projeto numa subpasta (`RAIZ` = `<caixa>/sub`). Depois do `exigir revisar`, um commit toca só `sub/docs/rainforest/estado/<slug>.json`. O `marcar revisar ok`, rodado com a raiz na subpasta, sai 0.
  - S5-e, controle da subpasta: o mesmo arranjo, mas o commit toca também `sub/x.txt` → sai 2.

mutacao:
  arquivo: `scripts/estado.cjs`
  de: `['diff', '--name-only', '--no-renames', de, ate]`
  para: `['diff', '--name-only', de, ate]`
  bateria: `bash scripts/testa-estado-so-estado.sh`
pronto quando: `bash scripts/testa-estado-so-estado.sh` sai 0. Com a mutação, o caso S5-c falha.

### 5. Versão 2.22.1 e notas [tipo: docs]
atende: D1, D2, D3, D4, D5, D6
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md` (selo da versão e, se houver, a descrição do `verificar`), `README.en.md` (o mesmo), `CHANGELOG.md`, `skills/verificar/SKILL.md` (uma linha dizendo que o `marcar ok` roda as três checagens)
depende de: 4
- Versão 2.22.1 (PATCH: endurece um estágio que já existe e conserta defeitos).
- A nota do CHANGELOG diz o que muda para quem usa: o `verificar` recusa quando uma checagem barata do CI falha.

mutacao: n/a
  motivo: só texto e número de versão; a bateria de versão do CI confere a igualdade entre os manifestos
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.22.1 nos dois, `grep -c "2.22.1" CHANGELOG.md` dá 1 ou mais, e `node scripts/conferir-versao.cjs` sai 0.
