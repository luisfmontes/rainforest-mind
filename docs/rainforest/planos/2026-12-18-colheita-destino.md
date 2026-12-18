# Plano: colheita de observação exige destino (#796, P1 a P3)

Design: `docs/rainforest/design/2026-12-18-colheita-destino.md`

## O que não pode quebrar

- Ideia comum (sem `"tipo": "observacao"`) colhe só com `resultado`, como hoje (`scripts/testa-ideias.sh`, caso `colher ideia comum sem cue passa`).
- As observações já colhidas sem `destino` continuam válidas no `conferir` (`scripts/testa-ideias.sh`, bloco "Observacao colhida ANTES da regra").
- O `semear` continua sem vazar registro de outro projeto (`bash scripts/testa-semear.sh`).

## Tarefas

### 1. `colher` de observação exige destino, `onde` e memória do mesmo projeto [tipo: implementar]
atende: D1, D2, D5, D6, D8
arquivos: `scripts/ideias.cjs`, `scripts/testa-colheita-destino.cjs`, `scripts/testa-ideias.sh`
depende de: nenhuma
busca:
- repo | rg "observacao colhida exige|function cmdColher" scripts | a validação de cue/evidencia/confianca em scripts/ideias.cjs (cmdColher, ~linha 400) é o molde e o lugar da nova checagem
- catalogo | listar --raiz scripts | reaproveito Erro, comTrava e o laço que copia os campos da entrada; conferirDestino e nomeDoProjeto são novas
desfecho: estender
mutacao:
  arquivo: `scripts/ideias.cjs`
  de: `if (!DESTINOS_OBSERVACAO.includes(destino)) {`
  para: `if (false) {`
  bateria: `node scripts/testa-colheita-destino.cjs`
  fixture: `testa-colheita-destino.cjs, caso "observacao sem destino recusa"`
prova: `node scripts/testa-colheita-destino.cjs`
pronto quando: `node scripts/testa-colheita-destino.cjs` imprime `0 falha(s)` e sai 0, e `bash scripts/testa-ideias.sh` sai 0. Na base a bateria nova não existe, e a prova sai diferente de 0.

Forma do código (as mutações dependem dela), em `scripts/ideias.cjs`:
- Constantes `DESTINOS_OBSERVACAO = ["mecanismo", "texto", "memoria", "avulsa", "pendente"]` e `DESTINOS_COM_ONDE = ["mecanismo", "texto", "memoria"]`, com um comentário que cita a #796.
- `nomeDoProjeto(projeto)`: o texto antes de ` (`, sem espaços nas pontas e em minúsculas. O campo `projeto` às vezes vem como `nome (caminho)`.
- `conferirDestino(entrada, obj)`, chamada em `cmdColher` quando `obj.tipo === "observacao"`, depois da checagem de `confianca` e antes de copiar os campos:
  - `if (!DESTINOS_OBSERVACAO.includes(destino)) {` lança um erro que lista os valores e diz que "ja coberta" não é destino.
  - Destino em `DESTINOS_COM_ONDE` com `onde` vazio lança `destino '<d>' exige onde`.
  - Em `destino === "memoria"`, com `onde` normalizado para `/`:
    - aceita o CLAUDE.md de usuário: `~/.claude/CLAUDE.md`, ou o mesmo caminho sob `os.homedir()`, comparado sem distinguir maiúsculas;
    - senão, exige `/.claude/projects/<pasta>/memory/` com `<pasta>` em minúsculas terminando em `-` + `nomeDoProjeto(obj.projeto)`. A expressão é `m[1].toLowerCase().endsWith("-" + esperado)`;
    - senão, lança um erro que diz o projeto esperado e a pasta que veio.
- O `destino` e o `onde` são gravados pelo laço que já copia os campos da entrada.

`scripts/testa-colheita-destino.cjs` é um node puro. Ele cria uma caixa de areia com `fs.mkdtempSync(os.tmpdir())`, aponta `RFM_ROOT` para ela e roda `node scripts/ideias.cjs` por `spawnSync`, com `windowsHide: true` e a entrada pelo `input`. A caixa é apagada num `finally`. Cada observação é plantada com `titulo`, `descricao`, `contexto`, `projeto: "meu-projeto"`, `gancho` e `tipo: "observacao"`. Toda colheita de observação leva `cue`, `evidencia` e `confianca: "media"`. Os casos:
- `observacao sem destino recusa`: exit 1, a mensagem traz `exige destino`, e o hash do `ideias.jsonl` não muda.
- `destino coberta recusa`: com `destino: "coberta"`, exit 1.
- `mecanismo sem onde recusa`: exit 1, e a mensagem traz `exige onde`.
- `avulsa sem onde colhe`: exit 0, a linha fica `colhida` e grava `destino: "avulsa"`.
- `memoria de outro projeto recusa`: com `onde` `D:/perfil/.claude/projects/C--Projetos-outro/memory/a.md`, exit 1.
- `memoria do mesmo projeto colhe`: com `onde` `D:\perfil\.claude\projects\C--Projetos-meu-projeto\memory\a.md`, exit 0.
- `CLAUDE.md de usuario colhe`: com `onde` `~/.claude/CLAUDE.md`, exit 0.
- `CLAUDE.md de repo nao e o de usuario`: com `onde` `D:/Projetos/outro/.claude/CLAUDE.md`, exit 1.
- `ideia comum sem destino colhe`: exit 0.

Imprime `<n> ok, <m> falha(s)` e sai 1 se algum caso falhar.

Em `scripts/testa-ideias.sh`, os fixtures que colhem observação (`rc.json`) ganham `"destino":"avulsa"`. Nenhum caso existente muda de expectativa.

Mutação adicional, rodada na integração com `node scripts/conferir-mutacao.cjs --arquivo scripts/ideias.cjs --bateria "node scripts/testa-colheita-destino.cjs"`:
- D6: `m[1].toLowerCase().endsWith("-" + esperado)` vira `true`. Fica vermelho o caso `memoria de outro projeto recusa`.

### 2. O `semear` mostra o destino e pede a busca que prova a ausência [tipo: implementar]
atende: D3, D7
arquivos: `scripts/semear.cjs`, `skills/semear/SKILL.md`, `scripts/testa-colheita-destino.cjs`
depende de: 1
busca:
- repo | rg "saida.observacoes|o.status" scripts/semear.cjs | o mapa das observações e a linha impressa moram em scripts/semear.cjs (~359 e ~430)
- catalogo | listar --raiz scripts | só estende o mapa e a linha impressa; nada novo
desfecho: estender
mutacao:
  arquivo: `scripts/semear.cjs`
  de: `${o.destino ? ' → ' + o.destino : ''}`
  para: ``
  bateria: `node scripts/testa-colheita-destino.cjs`
  fixture: `testa-colheita-destino.cjs, caso "semear mostra o destino pendente"`
prova: `node scripts/testa-colheita-destino.cjs`
pronto quando: a bateria sai 0 com os casos novos `semear mostra o destino pendente` (a linha traz `[colhida → pendente]`) e `semear sem destino sai como antes` (uma observação colhida sem destino traz `[colhida]`). O `semear` roda com `RFM_ROOT` na caixa de areia, `CLAUDE_PROJECT_DIR` numa pasta da caixa e `--projeto meu-projeto`. `bash scripts/testa-semear.sh` sai 0, e `bash scripts/testa-teto-skills.sh` sai 0.

Forma:
- **Em `scripts/semear.cjs`:**
  - o mapa das observações ganha `destino: o.destino || null`;
  - a linha impressa passa a `[${o.status}${o.destino ? ' → ' + o.destino : ''}]`.
- **Em `skills/semear/SKILL.md`:**
  - na seção "Abrir", uma frase: observação `colhida → pendente` é família aberta, e `colhida → texto` que reincide depois da data da colheita mostra que o texto não bastou;
  - no "Método", um item novo: proposta do tipo "falta mecanismo X" cola o comando e a saída da busca que provou a ausência no código **e** nos documentos do repo (`DESIGN.md`, `docs/`, README). Lugar vazio não prova ausência; o mecanismo pode existir com outro nome (#796, item 3).

### 3. Documentação, P4 plantada, versão e CHANGELOG [tipo: docs]
atende: D4, D9, D10
arquivos: `commands/ideia.md`, `GLOSSARIO.md`, `skills/rainforest-mind/references/regra-13.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1, 2
mutacao: n/a
  motivo: texto, número de versão e um registro no ideias.jsonl, sem comportamento.
pronto quando:
- `commands/ideia.md` (a linha do `colher`) e `references/regra-13.md` (o parágrafo "Colher não prova que a regra ajudou") citam `destino` e os cinco valores. O verbete `colher` do `GLOSSARIO.md` ganha o `destino` com a aprovação do Luís ("ok", 18/12), e `node scripts/conferir-glossario.cjs` sai 0.
- Os dois `plugin.json` e o badge do README trazem a versão MINOR seguinte à da `main` depois do rebase, e o `CHANGELOG.md` abre com ela. Provado por `node scripts/conferir-versao.cjs` saindo 0, e as baterias de teto (`testa-teto-skills`, `testa-contexto-sessao`, `testa-abertura-mod-config`, `testa-plugin-codex`) saem 0.
- A P4 está plantada como ideia pelo `node scripts/ideias.cjs plantar`, com o id `gate-stop-afirmacao-sem-comando` e um gancho. Isso se confere com `node scripts/ideias.cjs listar | grep gate-stop-afirmacao-sem-comando`.
