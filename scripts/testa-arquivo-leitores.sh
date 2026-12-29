#!/bin/bash
# Bateria dos leitores do arquivo de ideias (ideias-arquivo.jsonl): varrer, sugerir-elaboracoes,
# reindexar, setup --remover-projeto e backup leem vivo + arquivo. Hermetica: caixa em mktemp -d,
# RFM_ROOT apontando para ela, nunca toca ~/.rainforest nem a arvore do repositorio.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CAIXA="$(mktemp -d)"
trap 'rm -rf "$CAIXA"' EXIT

# caminho no formato que o node aceita no Windows (e no Linux, sem cygpath, passa direto)
m() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
w() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

SRC_M="$(m "$SRC")"
D="$CAIXA/dados"; mkdir -p "$D"
export RFM_ROOT="$(m "$D")"
REPO="$CAIXA/repo"; BARE="$CAIXA/bare.git"; mkdir -p "$REPO"
GH_MOCK="$CAIXA/gh-mock.cjs"
DEST="$CAIXA/destino"; mkdir -p "$DEST"
OUT="$CAIXA/zip-saida"; mkdir -p "$OUT"

ok=0; falhou=0
em() { local dir="$1"; shift; (cd "$dir" && "$@"); }
caso() { # nome, comando...: ok se sai 0
  local nome="$1"; shift
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = 0 ]; then ok=$((ok+1)); echo "  ok   $nome (exit 0)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got"; echo "$saida" | sed 's/^/         /'; fi
}
contem() { # nome, trecho, comando...: ok se sai 0 e a saida traz o trecho
  local nome="$1" trecho="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = 0 ] && printf '%s' "$saida" | grep -qF "$trecho"; then
    ok=$((ok+1)); echo "  ok   $nome (exit 0, traz '$trecho')"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got, esperava '$trecho'"; echo "$saida" | sed 's/^/         /'; fi
}
recusa() { # nome, trecho, comando...: ok se sai != 0 e a saida cita o trecho
  local nome="$1" trecho="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" != 0 ] && printf '%s' "$saida" | grep -qF "$trecho"; then
    ok=$((ok+1)); echo "  ok   $nome (exit $got, cita '$trecho')"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got, esperava recusa citando '$trecho'"; echo "$saida" | sed 's/^/         /'; fi
}

# ---- fixture: uma ideia viva, uma colhida so no arquivo e uma observacao so no arquivo
em "$D" node - <<'JS'
const fs = require("fs");
const base = { descricao: "d", contexto: "c", gancho: "g" };
const viva = [
  { id: "ideia-viva-1", titulo: "viva", ...base, projeto: "p-viva", status: "plantada", tipo: "ideia", plantada_em: "2026-12-01" },
];
const arq = [
  { id: "ideia-zarabatana-colhida", titulo: "zarabatana colhida", ...base, projeto: "proj-arq", status: "colhida", tipo: "ideia", plantada_em: "2026-12-02", colhida_em: "2026-12-03", resultado: "feito" },
  { id: "obs-regra-5-so-arquivo", titulo: "observacao so no arquivo", descricao: "a regra 5 bate", projeto: "p-viva", tipo: "observacao" },
];
fs.writeFileSync("ideias.jsonl", viva.map((o) => JSON.stringify(o)).join("\n") + "\n", "utf8");
fs.writeFileSync("ideias-arquivo.jsonl", arq.map((o) => JSON.stringify(o)).join("\n") + "\n", "utf8");
fs.writeFileSync("projetos.json", JSON.stringify({ "p-viva": { caminho: null, apelidos: [] }, "proj-arq": { caminho: null, apelidos: [] } }, null, 2) + "\n", "utf8");
JS

# banco do arquivo (rainforest-arquivo.db) com uma linha, para o backup levá-lo
em "$D" node - <<'JS'
const { DatabaseSync } = require("node:sqlite");
const c = new DatabaseSync("rainforest-arquivo.db");
c.exec("CREATE TABLE observacoes (id INTEGER PRIMARY KEY, conteudo TEXT); INSERT INTO observacoes VALUES (1, 'movida para o arquivo');");
c.close();
JS

# repositorio git temporario com origin, para o varrer (que consulta git ls-remote)
git init -q "$REPO" 2>/dev/null
git init -q --bare "$BARE" 2>/dev/null
em "$REPO" git remote add origin "$(m "$BARE")" 2>/dev/null
em "$REPO" git -c user.name=teste -c user.email=teste@teste commit -q --allow-empty -m semente 2>/dev/null

# dublê de gh: lista vazia para issues e PRs (o varrer so precisa que o comando saia 0)
cat > "$GH_MOCK" <<'JS'
#!/usr/bin/env node
console.log("[]");
JS

echo "== 1. varrer le o arquivo de ideias =="
contem "varrer mostra o id arquivado no terminal" "ideia-zarabatana-colhida" em "$REPO" env RFM_ESTADO_ROOT="$(m "$REPO")" RFM_VARRER_GH="$(m "$GH_MOCK")" node "$SRC_M/scripts/varrer.cjs" --slug t zarabatana
caso "varrer conta a ideia arquivada na varredura" grep -qF "1 ideia(s) casaram" "$REPO/docs/rainforest/varredura/t.txt"

echo "== 2. sugerir-elaboracoes conta a observacao so do arquivo =="
contem "sugerir conta uma observacao (so no arquivo)" "observacoes: 1" node "$SRC_M/scripts/sugerir-elaboracoes.cjs" "$RFM_ROOT/ideias.jsonl"
contem "sugerir conta a regra 5 da observacao so no arquivo" "regra 5: 1" node "$SRC_M/scripts/sugerir-elaboracoes.cjs" "$RFM_ROOT/ideias.jsonl"

echo "== 3. reindexar poe o id arquivado no indice =="
caso "reindexar sai 0" node "$SRC_M/scripts/memoria.cjs" reindexar
em "$D" node - <<'JS'
const fs = require("fs");
fs.writeFileSync("conta-indice.cjs", [
  "const { DatabaseSync } = require('node:sqlite');",
  "const d = new DatabaseSync(process.argv[2], { readOnly: true });",
  "const n = d.prepare('select count(*) n from indice_ideias where ideia_id = ?').get(process.argv[3]).n;",
  "process.stdout.write(String(n));",
].join("\n") + "\n", "utf8");
JS
caso "reindexar poe o id arquivado em indice_ideias" test "$(em "$D" node conta-indice.cjs "$RFM_ROOT/rainforest.db" ideia-zarabatana-colhida)" = 1

echo "== 4. setup --remover-projeto recusa slug so em ideia arquivada =="
recusa "setup --remover-projeto recusa slug que so aparece no arquivo" "ainda e o projeto de 1 linha" node "$SRC_M/scripts/setup.cjs" --remover-projeto proj-arq
caso "o projetos.json segue com o slug recusado" grep -qF '"proj-arq"' "$D/projetos.json"
recusa "projetos --remover recusa slug que so aparece no arquivo" "ainda e o projeto de 1 linha" node "$SRC_M/scripts/ideias.cjs" projetos --remover proj-arq
caso "projetos --remover nao tirou o slug do projetos.json" grep -qF '"proj-arq"' "$D/projetos.json"

echo "== 5. backup leva o ideias-arquivo.jsonl =="
caso "backup sai 0 gravando no destino da caixa" node "$SRC_M/scripts/backup.cjs" gravar --origem "$RFM_ROOT" --destino "$(m "$DEST")"
ZIP="$(ls "$DEST"/rainforest-*.zip 2>/dev/null | head -1)"
caso "o zip do backup existe" test -n "$ZIP"
if command -v cygpath >/dev/null 2>&1; then
  powershell -NoProfile -NonInteractive -Command "Expand-Archive -Path '$(w "$ZIP")' -DestinationPath '$(w "$OUT")' -Force" >/dev/null 2>&1
else unzip -q -o "$ZIP" -d "$OUT" >/dev/null 2>&1; fi
caso "backup leva o ideias-arquivo.jsonl" test -f "$OUT/ideias-arquivo.jsonl"
caso "backup leva o rainforest-arquivo.db" test -f "$OUT/rainforest-arquivo.db"

echo
echo "== placar: $ok ok, $falhou falha(s) =="
if [ "$falhou" -gt 0 ]; then exit 1; fi
exit 0
