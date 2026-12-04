#!/bin/bash
# Bateria do soEstadoDoFluxo (S5, revisao-bimestral-dez D10) nos dois casos que a
# testa-estado.sh não cobre: rename e subpasta (2026-12-04-verificar-baratas, D6).
# Uso: timeout 600 bash scripts/testa-estado-so-estado.sh
#
# S5-c, rename: um commit tira outro.txt e o põe no caminho do estado. Com a renomeação
#   detectada, o `git diff --name-only` lista só o destino, que é o caminho do estado;
#   sem `--no-renames`, o caso passa como "só o estado". A fixture prova que o git vê o
#   rename (linha R no `git diff --name-status -M`) antes de a asserção contar.
# S5-d, subpasta: a RAIZ é `<repo>/sub`. Um commit que toca só o estado dentro da
#   subpasta sai 0.
# S5-e, controle: o mesmo arranjo, mas o commit toca também `sub/x.txt` e sai 2.
#
# Caixa git REAL em mktemp -d, apagada por trap. Sem caso pulado.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

SANDBOXES=()
novo_sandbox() { local d; d=$(mktemp -d); SANDBOXES+=("$d"); printf -v "$1" '%s' "$d"; }
cleanup() { for d in "${SANDBOXES[@]}"; do rm -rf "$d" 2>/dev/null || true; done; }
trap cleanup EXIT

# No Git Bash, /tmp/... não atravessa o node pelo ambiente: cygpath -m dá C:/...
misto() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
SRC_M="$(misto "$SRC")"
novo_sandbox SBP0
SBP="$(misto "$SBP0")/caixa"
mkdir -p "$SBP/scripts/lib" "$SBP/hooks/lib"
# Um cp por arquivo, com tudo o que o estado.cjs exige: o conferir-caixas lê cada cp e confere a caixa.
cp "$SRC/scripts/estado.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-fluxo.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-mutacao.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-categoria.cjs" "$SBP/scripts/"
cp "$SRC/scripts/painel-fluxo.cjs" "$SBP/scripts/"
cp "$SRC/scripts/lib/primeiro-prompt-jsonl.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/extrair-veredito.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/camadas.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/uso-contexto.cjs" "$SBP/scripts/lib/"
cp "$SRC/hooks/lib/raiz.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/config.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/trava-jsonl.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/pastas-docs.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/caminho-real.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/contar-ocorrencias.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/teto-despachos.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/caminho-leve.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/slug-branch.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/achados-revisor.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/ledger-fluxos.cjs" "$SBP/hooks/lib/"
touch "$SBP/FOCO.md"

# Isolamento: o transcrito do revisor é conferido sob CLAUDE_CONFIG_DIR, nunca sob o home real.
unset CLAUDE_PROJECT_DIR RFM_ESTADO_ROOT
HOME_SBOX="$SBP/home"; mkdir -p "$HOME_SBOX"
export HOME="$HOME_SBOX" USERPROFILE="$HOME_SBOX" CLAUDE_CONFIG_DIR="$HOME_SBOX/.claude-personal"

FALHAS=0
afirma() { # nome, esperado, obtido
  if [ "$2" = "$3" ]; then echo "  PASSOU: $1"; else echo "  FALHOU: $1 — esperado '$2', veio '$3'"; FALHAS=$((FALHAS + 1)); fi
}

# est <raiz> <args...>: o estado.cjs com a raiz do caso (RFM_ESTADO_ROOT), a partir dela.
est() {
  local r="$1"; shift
  (cd "$r" && RFM_ESTADO_ROOT="$r" node "$SRC_M/scripts/estado.cjs" "$@")
}

# transcrito do revisor (mesmo formato da testa-estado.sh): VEREDITO: ok na última linha.
transcrito_para() { # slug, agente_id
  local dir="$HOME_SBOX/.claude-personal/projects/p/$1-$2-ok/subagents"
  mkdir -p "$dir"
  local arq="$dir/agent-$2.jsonl"
  node -e '
const fs = require("fs");
const [arq, slug] = process.argv.slice(1);
const linhas = [
  JSON.stringify({type:"user",message:{role:"user",content:"Slug: "+slug+"\nRevise o diff."}}),
  JSON.stringify({type:"assistant",message:{role:"assistant",content:[{type:"text",text:"Revisado.\nVEREDITO: ok"}]}}),
];
fs.writeFileSync(arq, linhas.join("\n")+"\n");
' "$arq" "$1"
  printf '{"agentType":"rainforest-mind:revisor"}' > "$dir/agent-$2.meta.json"
  printf '%s' "$arq"
}

# novo_repo <dir>: repositório git com um commit base.txt.
novo_repo() {
  mkdir -p "$1"
  (cd "$1" && git init -q && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
    && echo base > base.txt && git add base.txt && git commit -qm base)
}

# prepara <raiz> <slug>: chega até `executar ok`. O estado fica FORA do git.
prepara() {
  est "$1" iniciar --slug "$2" >/dev/null
  est "$1" marcar --slug "$2" --estagio design --status aprovado >/dev/null
  est "$1" marcar --slug "$2" --estagio plano --status ok >/dev/null
  est "$1" exigir --slug "$2" --estagio executar >/dev/null
  est "$1" marcar --slug "$2" --estagio executar --status ok --json '{"comando":"node x.cjs","saida":"ok","mutacao":[{"tarefa":1,"resultado":"vermelho","fixture":"teste"}]}' >/dev/null
}

# revisa <raiz> <slug>: exigir revisar (grava o snapshot) e o veredito ok.
revisa() {
  est "$1" exigir --slug "$2" --estagio revisar >/dev/null
  est "$1" veredito --slug "$2" --estagio revisar --veredito ok --agente rainforest-mind:revisor --agente-id "$2-v1" --transcrito "$(transcrito_para "$2" "$2-v1")" >/dev/null
}

# fecha <raiz> <slug>: marcar revisar ok; devolve a saída e o exit.
fecha() {
  est "$1" marcar --slug "$2" --estagio revisar --status ok --json '{"achados":0,"base":"HEAD","head":"HEAD"}' 2>&1
}

echo "=== S5-c: rename de outro.txt para o caminho do estado não é 'só o estado' ==="
R="$SBP/repo-c"; novo_repo "$R"
prepara "$R" s5c
cp "$R/docs/rainforest/estado/s5c.json" "$R/outro.txt"
(cd "$R" && git add outro.txt && git commit -qm "outro")
revisa "$R" s5c
ESTADO_C="$R/docs/rainforest/estado/s5c.json"
cp "$ESTADO_C" "$SBP/copia-s5c.json"
rm "$ESTADO_C"
cp "$SBP/copia-s5c.json" "$R/outro.txt"
(cd "$R" && git mv outro.txt docs/rainforest/estado/s5c.json && git commit -qm "rename para o estado")
DE_C="$(cd "$R" && git rev-parse HEAD~1)"
afirma "S5-c fixture: o git vê um rename (linha R)" 1 "$(cd "$R" && git diff --name-status -M "$DE_C" HEAD | grep -c '^R')"
SAIDA_C="$(fecha "$R" s5c)"; RC_C=$?
afirma "S5-c: marcar revisar ok recusa com exit 2" 2 "$RC_C"
case "$SAIDA_C" in
  *"HEAD mudou durante a revisao"*) echo "  PASSOU: S5-c cita HEAD mudou durante a revisao" ;;
  *) echo "  FALHOU: S5-c não cita HEAD mudou — saída: $SAIDA_C"; FALHAS=$((FALHAS + 1)) ;;
esac

echo "=== S5-d: commit que toca só o estado dentro da subpasta do projeto passa ==="
R="$SBP/repo-d"; novo_repo "$R"; mkdir -p "$R/sub"
prepara "$R/sub" s5d
revisa "$R/sub" s5d
(cd "$R" && git add sub/docs/rainforest/estado/s5d.json && git commit -qm "so o estado na subpasta")
SAIDA_D="$(fecha "$R/sub" s5d)"; RC_D=$?
afirma "S5-d: marcar revisar ok com a raiz na subpasta sai 0" 0 "$RC_D"
[ "$RC_D" = 0 ] || echo "         $SAIDA_D"

echo "=== S5-e: o mesmo arranjo com sub/x.txt no commit sai 2 ==="
R="$SBP/repo-e"; novo_repo "$R"; mkdir -p "$R/sub"
prepara "$R/sub" s5e
revisa "$R/sub" s5e
echo "x" > "$R/sub/x.txt"
(cd "$R" && git add sub/x.txt sub/docs/rainforest/estado/s5e.json && git commit -qm "estado e sub/x.txt")
SAIDA_E="$(fecha "$R/sub" s5e)"; RC_E=$?
afirma "S5-e: commit com sub/x.txt segue recusado (exit 2)" 2 "$RC_E"

echo "=== resultado: $((5 - FALHAS)) de 5 asserções passaram ==="
[ "$FALHAS" -eq 0 ]
