#!/bin/bash
# Confere a matriz de shards da workflow `baterias` (Issue #541).
#
# Dois defeitos que o CI nao acusa sozinho:
# - o `/N` do nome do job e do `--shard i/N` do passo divergir da matriz: com
#   `shard: [1, 2, 3]` e `/2` no passo, o shard 3 sai "FALHA --shard fora da
#   faixa" e o 1 e o 2 rodam metade cada — ou, ao contrario, uma fatia some;
# - a carga estimada do shard mais pesado encostar no `timeout-minutes`: com 2
#   shards eram ~1765 s de bateria cada, a 3-7 min do teto de 35.
#
# A carga sai da mesma reparticao que o CI usa (`varrer-baterias.sh --listar`,
# que chama `repartir-baterias.cjs` com `tempos-baterias.json`). Bateria sem peso
# conta a mediana, como no repartir. Folga exigida: 10 min abaixo do teto,
# descontado o overhead de ~90 s de checkout/setup — o criterio da Issue.
#
# Sao dois jobs, Windows e Ubuntu, e cada um e lido no proprio bloco: lida no
# arquivo inteiro, a matriz do primeiro esconderia a divergencia do segundo. Os
# pesos sao os do Windows, que e mais lento: no Ubuntu a carga e um teto.

set -u
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WF_REAL="$RAIZ/.github/workflows/baterias.yml"
ok=0; falhou=0
SANDBOX="$(mktemp -d)"; trap 'rm -rf "$SANDBOX"' EXIT

# conferir <workflow> : 0 = os dois jobs coerentes e dentro do teto; 2 = defeito (stderr diz qual)
conferir() {
  conferir_job "$1" windows-latest windows && conferir_job "$1" ubuntu-latest linux
}

# conferir_job <workflow> <runs-on> <plataforma da varredura>
conferir_job() {
  local wf="$1" plataforma="$3"
  local n
  n="$(node -e '
    const blocos = require("fs").readFileSync(process.argv[1], "utf8").replace(/\r/g, "").split(/^jobs:\n/m)[1].split(/^(?=  [\w-]+:\n)/m);
    const deste = blocos.filter((b) => b.includes(`\n    runs-on: ${process.argv[2]}\n`));
    if (deste.length !== 1) { console.error(`${deste.length} job(s) em ${process.argv[2]}, esperava 1`); process.exit(2); }
    const s = deste[0];
    const m = /^\s*shard:\s*\[([^\]]*)\]/m.exec(s);
    if (!m) { console.error("matriz shard: [...] nao achada"); process.exit(2); }
    const v = m[1].split(",").map((x) => Number(x.trim()));
    const n = v.length;
    if (v.some((x, i) => x !== i + 1)) { console.error(`matriz fora de 1..N: ${m[1]}`); process.exit(2); }
    const nome = /^\s*name: baterias .*\$\{\{ matrix\.shard \}\}\/(\d+)\)/m.exec(s);
    if (!nome || Number(nome[1]) !== n) { console.error(`nome do job diz /${nome && nome[1]}, matriz tem ${n}`); process.exit(2); }
    const passos = [...s.matchAll(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)/g)];
    if (!passos.length || passos.some((p) => Number(p[1]) !== n)) { console.error(`passo --shard com /${passos.map((p) => p[1]).join(",")}, matriz tem ${n}`); process.exit(2); }
    const t = /^\s*timeout-minutes:\s*(\d+)/m.exec(s);
    if (!t) { console.error("timeout-minutes nao achado"); process.exit(2); }
    console.log(`${n} ${t[1]}`);
  ' "$wf" "$2")" || return 2
  local shards="${n% *}" teto_min="${n#* }"
  local teto=$(( teto_min * 60 - 600 - 90 )) i carga max=0
  for i in $(seq 1 "$shards"); do
    carga="$(cd "$RAIZ" && RFM_TEST=1 RFM_VARRER_PLATAFORMA="$plataforma" bash scripts/varrer-baterias.sh --shard "$i/$shards" --listar 2>/dev/null | node -e '
      const p = require(process.argv[1]);
      const v = Object.values(p).filter(Number.isFinite).sort((a, b) => a - b);
      const med = v.length ? v[Math.floor(v.length / 2)] : 0;
      const l = require("fs").readFileSync(0, "utf8").split(/\r?\n/).filter(Boolean);
      console.log(l.reduce((a, b) => a + (Number.isFinite(p[b]) ? p[b] : med), 0));
    ' "$RAIZ/scripts/tempos-baterias.json")" || return 2
    [ "$carga" -gt "$max" ] && max="$carga"
  done
  if [ "$max" -gt "$teto" ]; then
    echo "shard mais pesado com ${max}s de bateria, acima de ${teto}s (teto ${teto_min} min - 10 min de folga - 90 s de setup)" >&2
    return 2
  fi
  echo "$2: shards=$shards carga_max=${max}s teto=${teto}s"
  return 0
}

afirma() { # afirma <esperado> <rotulo> <workflow>
  local saida rc
  saida="$(conferir "$3" 2>&1)"; rc=$?
  if [ "$rc" -eq "$1" ]; then ok=$((ok+1)); echo "  ok    $2 (exit=$rc) $saida"
  else falhou=$((falhou+1)); echo "  FALHA $2: esperado exit=$1, veio exit=$rc: $saida"; fi
}

echo "== workflow real =="
afirma 0 "matriz, nome e passo casam e a carga cabe no teto" "$WF_REAL"

echo "== contornos (copias alteradas da workflow real) =="
sed 's/shard: \[1, 2, 3, 4\]/shard: [1, 2]/' "$WF_REAL" > "$SANDBOX/matriz2-nome4.yml"
afirma 2 "matriz com 2 e /4 no nome diverge" "$SANDBOX/matriz2-nome4.yml"
sed -e 's/shard: \[1, 2, 3, 4\]/shard: [1, 2, 3]/' -e 's|}}/4|}}/3|g' "$WF_REAL" > "$SANDBOX/tres-shards.yml"
afirma 2 "3 shards coerentes nao cabem com 10 min de folga" "$SANDBOX/tres-shards.yml"
sed 's|varrer-baterias.sh --shard ${{ matrix.shard }}/4|varrer-baterias.sh --shard ${{ matrix.shard }}/2|' "$WF_REAL" > "$SANDBOX/passo2.yml"
afirma 2 "passo com /2 e matriz com 4 diverge" "$SANDBOX/passo2.yml"
sed 's/shard: \[1, 2, 3, 4\]/shard: [1, 2, 3, 5]/' "$WF_REAL" > "$SANDBOX/buraco.yml"
afirma 2 "matriz fora de 1..N recusa" "$SANDBOX/buraco.yml"
# So no job do Ubuntu, que e o segundo: do bloco dele em diante.
sed '/^  baterias-linux:/,$ s|--shard ${{ matrix.shard }}/4|--shard ${{ matrix.shard }}/2|' "$WF_REAL" > "$SANDBOX/linux-passo2.yml"
afirma 2 "so o job do Ubuntu com passo /2 diverge" "$SANDBOX/linux-passo2.yml"
sed '/^  baterias-linux:/,$ s/shard: \[1, 2, 3, 4\]/shard: [1, 2, 3]/' "$WF_REAL" > "$SANDBOX/linux-matriz3.yml"
afirma 2 "so o job do Ubuntu com matriz de 3 diverge" "$SANDBOX/linux-matriz3.yml"
sed '/^  baterias-linux:/,$ d' "$WF_REAL" > "$SANDBOX/sem-linux.yml"
afirma 2 "workflow sem o job do Ubuntu recusa" "$SANDBOX/sem-linux.yml"

echo "-----------------------------------------"
echo "ok: $ok   falhou: $falhou"
[ "$falhou" -eq 0 ]
