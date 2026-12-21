#!/bin/bash
# Bateria do scripts/limpar-worktrees.cjs: arquivo ignorado pelo git que o
# --remover apagaria junto segura o worktree como "sujo" (enxertos-fork D6).
#
# Cobre: (1) relatorio.html ignorado de 20 min atrás segura o worktree
#        (2) node_modules/ ignorado (descartável) sai no --remover
#        (3) .env ignorado segura o worktree
#        (4) ignorado mais alteração comum: o detalhe cita os dois
#        (5) ignorado criado agora é em-uso-recente
#        (6) quatro ignorados: três nomes e (+1)
#        (7) --remover-sujo com a frase remove o worktree com ignorado
#        (8) --remover tira o limpo e não tira o do relatorio

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

export PATH="/c/Program Files/nodejs:/usr/bin:/usr/local/bin:/c/Windows/System32:/c/Program Files/PowerShell:$PATH"

ok=0; falhou=0
igual() { if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok    $1"; else falhou=$((falhou+1)); echo "  FALHA $1: '$2' != '$3'"; fi; }
verdade() { if [ "$2" = "sim" ]; then ok=$((ok+1)); echo "  ok    $1"; else falhou=$((falhou+1)); echo "  FALHA $1"; fi; }
teste() { echo ""; echo "($1) $2"; }

# Repo com .gitignore (relatorio.html, node_modules/, .env, *.log) e um worktree
# destacado em $repo-worktrees/<nome>. Imprime o caminho do worktree.
novoWorktree() {
  local nome="$1"
  local repo="$SB/$nome"
  mkdir -p "$repo"
  (cd "$repo" && git init -q && git config user.name "Teste" && git config user.email "teste@exemplo.invalid" \
    && printf 'relatorio.html\nnode_modules/\n.env\n*.log\n' > .gitignore \
    && echo base > base.txt && git add .gitignore base.txt && git commit -qm "inicial") >/dev/null 2>&1
  (cd "$repo" && git worktree add -q --detach "$repo-worktrees/$nome" HEAD) >/dev/null 2>&1
  echo "$repo-worktrees/$nome"
}

# Saída da listagem (sem --remover) de um repo.
listar() { node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$1" 2>&1; }

# Status e detalhe da linha cujo caminho termina no nome do worktree.
status_de() { listar "$1" | awk -v n="$2" 'length($1)>=length(n) && substr($1,length($1)-length(n)+1)==n {print $2; exit}'; }
detalhe_de() { listar "$1" | awk -v n="$2" 'length($1)>=length(n) && substr($1,length($1)-length(n)+1)==n { $1=""; $2=""; sub(/^ +/,""); print; exit}'; }

# Diz "sim" se o worktree (pelo nome, dentro de -worktrees/) está em git worktree
# list. A raiz principal não conta: ela também termina no nome do repo.
registrado() { (cd "$1" && git worktree list --porcelain) | grep -qE -- "-worktrees/$2\$" && echo sim || echo nao; }

# Caminho do worktree exatamente como git worktree list o imprime.
caminho_git() { (cd "$1" && git worktree list --porcelain) | sed -n 's/^worktree //p' | grep -E -- "-worktrees/$2\$" | head -1; }

# Arquivo com mais de 10 min, para o detector não o tomar por uso recente.
antigo() { touch -d "20 minutes ago" "$1"; }

# --- CASO (1): relatorio.html ignorado de 20 min atrás segura o worktree

teste "1" "relatorio ignorado segura o worktree"

wt_1=$(novoWorktree rep1-rel)
echo "relatorio" > "$wt_1/relatorio.html"
antigo "$wt_1/relatorio.html"
repo_1="$SB/rep1-rel"
igual "1a status do worktree com relatorio ignorado" "$(status_de "$repo_1" rep1-rel)" "sujo"
det_1=$(detalhe_de "$repo_1" "rep1-rel")
verdade "1b o detalhe cita relatorio.html" "$(printf '%s' "$det_1" | grep -qF "relatorio.html" && echo sim || echo nao)"
node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$repo_1" --remover >/dev/null 2>&1
igual "1c o --remover não tira o worktree com relatorio" "$(registrado "$repo_1" rep1-rel)" "sim"

# --- CASO (2): node_modules/ ignorado (descartável) sai no --remover

teste "2" "node_modules ignorado sai no --remover"

wt_2=$(novoWorktree rep2-nm)
mkdir -p "$wt_2/node_modules" && echo x > "$wt_2/node_modules/x.js"
repo_2="$SB/rep2-nm"
igual "2a status com node_modules ignorado" "$(status_de "$repo_2" rep2-nm)" "limpo"
node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$repo_2" --remover >/dev/null 2>&1
igual "2b o worktree com node_modules saiu" "$(registrado "$repo_2" rep2-nm)" "nao"

# --- CASO (3): .env ignorado segura o worktree

teste "3" ".env ignorado segura o worktree"

wt_3=$(novoWorktree rep3-env)
echo "SEGREDO=x" > "$wt_3/.env"
antigo "$wt_3/.env"
repo_3="$SB/rep3-env"
igual "3a status com .env ignorado" "$(status_de "$repo_3" rep3-env)" "sujo"
verdade "3b o detalhe cita .env" "$(detalhe_de "$repo_3" rep3-env | grep -qF ".env" && echo sim || echo nao)"
node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$repo_3" --remover >/dev/null 2>&1
igual "3c o --remover não tira o worktree com .env" "$(registrado "$repo_3" rep3-env)" "sim"

# --- CASO (4): ignorado mais alteração comum: o detalhe cita os dois

teste "4" "ignorado mais alteração comum: o detalhe cita os dois"

wt_4=$(novoWorktree rep4-mix)
echo "relatorio" > "$wt_4/relatorio.html"
antigo "$wt_4/relatorio.html"
echo "mudou" >> "$wt_4/base.txt"
repo_4="$SB/rep4-mix"
det_4=$(detalhe_de "$repo_4" rep4-mix)
verdade "4a o detalhe cita a alteração comum" "$(printf '%s' "$det_4" | grep -qE '1 alteração' && echo sim || echo nao)"
verdade "4b o detalhe cita o ignorado com o nome" "$(printf '%s' "$det_4" | grep -qF "1 ignorado(s) pelo git: relatorio.html" && echo sim || echo nao)"

# --- CASO (5): ignorado criado agora é em-uso-recente

teste "5" "ignorado criado agora é em-uso-recente"

wt_5=$(novoWorktree rep5-agora)
echo "relatorio" > "$wt_5/relatorio.html"
repo_5="$SB/rep5-agora"
igual "5a ignorado recente vira em-uso-recente" "$(status_de "$repo_5" rep5-agora)" "em-uso-recente"

# --- CASO (6): quatro ignorados mostram três nomes e (+1)

teste "6" "quatro ignorados: três nomes e (+1)"

wt_6=$(novoWorktree rep6-quatro)
for n in a b c d; do echo "x" > "$wt_6/$n.log"; antigo "$wt_6/$n.log"; done
repo_6="$SB/rep6-quatro"
det_6=$(detalhe_de "$repo_6" rep6-quatro)
verdade "6a quatro ignorados no detalhe, com (+1)" "$(printf '%s' "$det_6" | grep -qE '4 ignorado\(s\) pelo git: [^,]+, [^,]+, [^,(]+ \(\+1\)$' && echo sim || echo nao)"

# --- CASO (7): --remover-sujo com a frase remove o worktree com ignorado

teste "7" "--remover-sujo com a frase remove o worktree com ignorado"

wt_7=$(novoWorktree rep7-sujo)
echo "relatorio" > "$wt_7/relatorio.html"
antigo "$wt_7/relatorio.html"
repo_7="$SB/rep7-sujo"
cam_7=$(caminho_git "$repo_7" rep7-sujo)
saida_7=$(node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$repo_7" --remover-sujo "$cam_7" --confirmo "CONFIRMO apagar worktree sujo $cam_7" 2>&1)
rc_7=$?
igual "7a --remover-sujo com a frase sai 0" "$rc_7" "0"
igual "7b o worktree com ignorado saiu" "$(registrado "$repo_7" rep7-sujo)" "nao"

# --- CASO (8): --remover tira o limpo e não tira o do relatorio

teste "8" "--remover tira o limpo e não tira o do relatorio"

wt_8=$(novoWorktree rep8-dois)
echo "relatorio" > "$wt_8/relatorio.html"
antigo "$wt_8/relatorio.html"
wt_8b="$SB/rep8-dois-worktrees/rep8-dois-limpo"
(cd "$SB/rep8-dois" && git worktree add -q --detach "$wt_8b" HEAD) >/dev/null 2>&1
repo_8="$SB/rep8-dois"
node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$repo_8" --remover >/dev/null 2>&1
igual "8a o limpo saiu" "$(registrado "$repo_8" rep8-dois-limpo)" "nao"
igual "8b o do relatorio ficou" "$(registrado "$repo_8" rep8-dois)" "sim"

echo ""
echo "Placar: $ok ok, $falhou falha(s)"
[ "$falhou" -eq 0 ]
