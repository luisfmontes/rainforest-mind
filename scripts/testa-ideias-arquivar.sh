#!/bin/bash
# Bateria do subcomando arquivar de scripts/ideias.cjs: move as linhas finais para
# ideias-arquivo.jsonl, confere a conta antes e depois, e recusa id arquivado em
# plantar e em editar. Hermetica: caixa em mktemp -d, nunca toca ~/.rainforest.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$(mktemp -d)/sandbox"
trap 'rm -rf "$(dirname "$SB")"' EXIT
export RFM_ROOT="$SB"

mkdir -p "$SB/scripts/lib" "$SB/hooks/lib"
cp "$SRC/scripts/ideias.cjs" "$SB/scripts/"
cp "$SRC/scripts/lib/backup-rotativo.cjs" "$SB/scripts/lib/"
cp "$SRC/hooks/lib/trava-jsonl.cjs" "$SB/hooks/lib/"
cp "$SRC/hooks/lib/projetos.cjs" "$SB/hooks/lib/"
cp "$SRC/hooks/lib/raiz.cjs" "$SB/hooks/lib/"
cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SB/hooks/lib/"

cd "$SB" || exit 1

ok=0; falhou=0
esperado() { # nome, exit esperado, comando...
  local nome="$1" esp="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"; echo "$saida" | sed 's/^/         /'; fi
}
recusa() { # nome, trecho que a saida precisa citar, comando...
  local nome="$1" trecho="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" != 0 ] && printf '%s' "$saida" | grep -qF "$trecho"; then
    ok=$((ok+1)); echo "  ok   $nome (exit $got, cita '$trecho')"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got, esperava exit != 0 citando '$trecho'"; echo "$saida" | sed 's/^/         /'; fi
}
contem() { # nome, trecho que a saida precisa ter, comando...
  local nome="$1" trecho="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = 0 ] && printf '%s' "$saida" | grep -qF "$trecho"; then
    ok=$((ok+1)); echo "  ok   $nome (exit 0, traz '$trecho')"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got, esperava '$trecho'"; echo "$saida" | sed 's/^/         /'; fi
}

# checador da conta: conserva (contagem e linhas byte a byte), arquivo-tem, vivo-tem
cat > checa.cjs <<'JS'
const fs = require("fs");
const [modo, ...resto] = process.argv.slice(2);
const lerLinhas = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter((l) => l.trim()) : []);
const vivo = lerLinhas("ideias.jsonl");
const arq = lerLinhas("ideias-arquivo.jsonl");
const idDe = (l) => JSON.parse(l).id;
const ids = (ls) => ls.map(idDe);
let ok = true;
if (modo === "conserva") {
  const orig = lerLinhas(resto[0]);
  const mapaOrig = new Map(orig.map((l) => [idDe(l), l]));
  const todas = vivo.concat(arq);
  if (todas.length !== orig.length) { console.log(`  conta: ${vivo.length} + ${arq.length} = ${todas.length}, era ${orig.length}`); ok = false; }
  for (const l of todas) {
    if (mapaOrig.get(idDe(l)) !== l) { console.log(`  linha ${idDe(l)} diferente do original`); ok = false; }
  }
  if (ok) console.log(`  conta: ${vivo.length} + ${arq.length} = ${todas.length}, era ${orig.length}; linhas iguais byte a byte`);
} else if (modo === "arquivo-tem") {
  for (const id of resto) {
    if (!ids(arq).includes(id) || ids(vivo).includes(id)) { console.log(`  ${id} nao esta so no arquivo`); ok = false; }
  }
  if (ok) console.log(`  no arquivo, fora do vivo: ${resto.join(", ")}`);
} else if (modo === "vivo-tem") {
  for (const id of resto) {
    if (!ids(vivo).includes(id) || ids(arq).includes(id)) { console.log(`  ${id} nao esta so no vivo`); ok = false; }
  }
  if (ok) console.log(`  no vivo, fora do arquivo: ${resto.join(", ")}`);
}
process.exit(ok ? 0 : 1);
JS

echo "== 1. arquivar move as finais, confere a conta e a ordem do arquivo =="
node - <<'JS'
const fs = require("fs");
const base = { descricao: "d", contexto: "c", projeto: "sandbox", gancho: "g", tipo: "ideia" };
const L = [
  { id: "ideia-aberta-a", titulo: "A", ...base, status: "plantada", plantada_em: "2026-12-01" },
  { id: "ideia-andamento-b", titulo: "B", ...base, status: "em-colheita", plantada_em: "2026-12-02", colheita_iniciada_em: "2026-12-03" },
  { id: "ideia-colhida-c", titulo: "C", ...base, status: "colhida", plantada_em: "2026-12-03", colhida_em: "2026-12-04", resultado: "feito" },
  { id: "ideia-unificada-d", titulo: "D", ...base, status: "unificada", plantada_em: "2026-12-04", unificada_em: "2026-12-05", unificada_em_id: "ideia-aberta-a" },
  { id: "ideia-descartada-e", titulo: "E", ...base, status: "descartada", plantada_em: "2026-12-05", descartada_em: "2026-12-06", motivo: "nao" },
];
fs.writeFileSync("ideias.jsonl", L.map((o) => JSON.stringify(o)).join("\n") + "\n", "utf8");
JS
cp ideias.jsonl original.jsonl

contem "arquivar sai 0 e informa as movidas" "movidas: 3" node scripts/ideias.cjs arquivar
esperado "colhida vai para o arquivo" 0 node checa.cjs arquivo-tem ideia-colhida-c
esperado "unificada e descartada tambem vao para o arquivo" 0 node checa.cjs arquivo-tem ideia-unificada-d ideia-descartada-e
esperado "abertas ficam no vivo" 0 node checa.cjs vivo-tem ideia-aberta-a ideia-andamento-b
esperado "conta fecha: vivo + arquivo = antes, linhas iguais byte a byte" 0 node checa.cjs conserva original.jsonl

caso() { # nome, comando...: ok se sai 0
  local nome="$1"; shift
  if "$@"; then ok=$((ok+1)); echo "  ok   $nome"
  else falhou=$((falhou+1)); echo "  FALHA $nome"; fi
}

echo "== 1b. linha final que ja esta no arquivo =="
# igual byte a byte: nao duplica no arquivo, mas sai do vivo
em_ideias_igual() { node - <<'JS'
const fs = require("fs");
const linha = fs.readFileSync("ideias-arquivo.jsonl", "utf8").split("\n").find((l) => l.includes('"id":"ideia-colhida-c"'));
fs.appendFileSync("ideias.jsonl", linha + "\n", "utf8");
JS
}
em_ideias_igual
contem "arquivar com linha final ja arquivada (igual) sai 0 e sai do vivo" "arquivo: 3 -> 3" node scripts/ideias.cjs arquivar
caso "a linha igual nao foi duplicada no arquivo" test "$(grep -c '"id":"ideia-colhida-c"' ideias-arquivo.jsonl)" = 1
esperado "a linha igual saiu do vivo" 0 node checa.cjs arquivo-tem ideia-colhida-c

echo "== 1c. linha final com o mesmo id e conteudo diferente recusa sem gravar =="
cp ideias.jsonl pre-c.jsonl
cp ideias-arquivo.jsonl pre-c-arq.jsonl
node - <<'JS'
const fs = require("fs");
const base = { descricao: "outro texto", contexto: "c", projeto: "sandbox", gancho: "g", tipo: "ideia" };
const diferente = { id: "ideia-colhida-c", titulo: "C adulterada", ...base, status: "colhida", plantada_em: "2026-12-03", colhida_em: "2026-12-04", resultado: "outro" };
fs.appendFileSync("ideias.jsonl", JSON.stringify(diferente) + "\n", "utf8");
JS
cp ideias.jsonl pos-c.jsonl
recusa "arquivar recusa id com conteudo diferente, citando o id" "com conteúdo diferente" node scripts/ideias.cjs arquivar
caso "a recusa nao gravou o vivo" cmp -s ideias.jsonl pos-c.jsonl
caso "a recusa nao gravou o arquivo" cmp -s ideias-arquivo.jsonl pre-c-arq.jsonl
cp pre-c.jsonl ideias.jsonl

echo "== 2. id arquivado nao volta a ser plantado nem editado =="
cat > novo-c.json <<'JSON'
{"id":"ideia-colhida-c","titulo":"C de novo","descricao":"d","contexto":"c","projeto":"sandbox","gancho":"g"}
JSON
cat > editar-c.json <<'JSON'
{"titulo":"C editada"}
JSON
plantar_c() { node scripts/ideias.cjs plantar < novo-c.json; }
editar_c() { node scripts/ideias.cjs editar --id ideia-colhida-c < editar-c.json; }
recusa "plantar com id arquivado recusa e cita o arquivo" "ideias-arquivo.jsonl" plantar_c
recusa "editar id arquivado recusa e diz que o id esta no arquivo" "está no ideias-arquivo.jsonl" editar_c

echo "== 3. listar com status final inclui o arquivo =="
contem "listar colhida --tipo todos lista o id arquivado" "ideia-colhida-c |" node scripts/ideias.cjs listar --status colhida --tipo todos

echo "== 4. segundo arquivar nao move nada e sai 0 =="
cp ideias.jsonl antes2.jsonl
cp ideias-arquivo.jsonl antes2-arq.jsonl
saida=$(node scripts/ideias.cjs arquivar 2>&1); got=$?
if [ "$got" = 0 ] && printf '%s' "$saida" | grep -qF "nada a mover" && cmp -s ideias.jsonl antes2.jsonl && cmp -s ideias-arquivo.jsonl antes2-arq.jsonl; then
  ok=$((ok+1)); echo "  ok   segundo arquivar: nada a mover, arquivos identicos (exit 0)"
else
  falhou=$((falhou+1)); echo "  FALHA segundo arquivar: exit $got"; echo "$saida" | sed 's/^/         /'
fi

echo "== 5. id que segue no vivo continua editavel =="
cat > editar-a.json <<'JSON'
{"titulo":"A editada"}
JSON
esperado "editar id vivo sai 0" 0 node scripts/ideias.cjs editar --id ideia-aberta-a < editar-a.json

echo
echo "== placar: $ok ok, $falhou falha(s) =="
if [ "$falhou" -gt 0 ]; then exit 1; fi
exit 0
