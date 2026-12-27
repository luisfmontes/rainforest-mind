#!/bin/bash
# Bateria de hooks/lib/pastas-docs.cjs + scripts/pastas-docs.cjs com o campo `conducao`
# do estado. Repo conduzido: design, plano do time, gates e evidencias saem da pasta do
# cliente (ou da raiz, com pasta vazia); o plano de maquina fica local. Sem o campo,
# design e planos saem como hoje e os tipos do time recusam com exit 2. Caixa de repo
# de mentira em mktemp -d, apagada por trap; CLAUDE_CONFIG_DIR, USERPROFILE e HOME
# apontam para dentro dela, e nenhum caso le a config real da maquina.
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
export CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR
ok=0; falhou=0
igual() { # rotulo, esperado, obtido
  if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava '$2', veio '$3')"; fi
}
cam() { node "$SRC/scripts/pastas-docs.cjs" caminho "$@" 2>&1; }
estado() { # raiz, slug, json
  mkdir -p "$1/docs/rainforest/estado"
  printf '%s' "$3" > "$1/docs/rainforest/estado/$2.json"
}

# Repos de mentira
RC="$RAIZ_SB/rc"; estado "$RC" s '{"conducao":{"pasta":"cliente-a"}}'
R0="$RAIZ_SB/r0"; estado "$R0" s '{"conducao":{"pasta":""}}'; mkdir -p "$R0/docs/plans"; printf '# d\n' > "$R0/docs/plans/x-design.md"
RS="$RAIZ_SB/rs"; estado "$RS" s '{"slug":"s"}'
RA="$RAIZ_SB/ra"; mkdir -p "$RA"
RI="$RAIZ_SB/ri"; estado "$RI" s '{ nao json'
RK="$RAIZ_SB/rk"; estado "$RK" s '{"slug":"s"}'; mkdir -p "$RK/.rainforest"
printf '%s' '{"pastas":{"design":"doc/arq","planos":"doc/pl"}}' > "$RK/.rainforest/config.json"
RK2="$RAIZ_SB/rk2"; estado "$RK2" s '{"conducao":{"pasta":"cliente-a"}}'; mkdir -p "$RK2/.rainforest"
printf '%s' '{"pastas":{"design":"doc/arq","planos":"doc/pl"}}' > "$RK2/.rainforest/config.json"
RV="$RAIZ_SB/rv"; mkdir -p "$RV"

echo "== 1. estado conduzido com pasta =="
igual "estado conduzido com pasta: design no cliente, plano de maquina local" "cliente-a/docs/plans/s-design.md|docs/rainforest/planos/s.md" "$(cam --tipo design --slug s --raiz "$RC")|$(cam --tipo planos --slug s --raiz "$RC")"
igual "estado conduzido com pasta: plano-time no cliente" "cliente-a/docs/plans/s-plan.md" "$(cam --tipo plano-time --slug s --raiz "$RC")"
igual "estado conduzido com pasta: gates no cliente" "cliente-a/docs/plans/s.gates.json" "$(cam --tipo gates --slug s --raiz "$RC")"
igual "estado conduzido com pasta: evidencias com barra no fim" "cliente-a/docs/plans/s-evidencias/" "$(cam --tipo evidencias --slug s --raiz "$RC")"

echo "== 2. estado conduzido com pasta vazia (raiz) =="
igual "pasta vazia: design na raiz docs/plans" "docs/plans/s-design.md" "$(cam --tipo design --slug s --raiz "$R0")"
igual "pasta vazia: plano de maquina segue local, mesmo com docs/plans" "docs/rainforest/planos/s.md" "$(cam --tipo planos --slug s --raiz "$R0")"
igual "pasta vazia: plano-time na raiz docs/plans" "docs/plans/s-plan.md" "$(cam --tipo plano-time --slug s --raiz "$R0")"
igual "pasta vazia: gates na raiz docs/plans" "docs/plans/s.gates.json" "$(cam --tipo gates --slug s --raiz "$R0")"
igual "pasta vazia: evidencias na raiz docs/plans" "docs/plans/s-evidencias/" "$(cam --tipo evidencias --slug s --raiz "$R0")"

echo "== 3. sem conducao: design e planos como hoje =="
igual "sem conducao: design segue o padrao" "docs/rainforest/design/s.md" "$(cam --tipo design --slug s --raiz "$RS")"
igual "sem conducao: planos segue o padrao" "docs/rainforest/planos/s.md" "$(cam --tipo planos --slug s --raiz "$RS")"

echo "== 4. sem conducao: tipos do time recusam =="
for t in plano-time gates evidencias; do
  saida=$(cam --tipo "$t" --slug s --raiz "$RS"); rc=$?
  igual "sem conducao: $t recusa com exit 2" "2" "$rc"
  igual "sem conducao: $t mensagem exata" "o fluxo s nao e conduzido: o tipo $t so existe em repositorio conduzido" "$saida"
  igual "sem conducao: $t sem pilha de erro" "0" "$(printf '%s' "$saida" | grep -c '    at ')"
done

echo "== 5. estado ausente =="
igual "estado ausente: design como hoje" "docs/rainforest/design/x.md" "$(cam --tipo design --slug x --raiz "$RA")"
saida=$(cam --tipo gates --slug x --raiz "$RA"); rc=$?
igual "estado ausente: gates recusa com exit 2" "2" "$rc"
igual "estado ausente: gates mensagem exata" "o fluxo x nao e conduzido: o tipo gates so existe em repositorio conduzido" "$saida"

echo "== 6. estado ilegivel =="
igual "estado ilegivel: design como hoje" "docs/rainforest/design/s.md" "$(cam --tipo design --slug s --raiz "$RI")"
saida=$(cam --tipo evidencias --slug s --raiz "$RI"); rc=$?
igual "estado ilegivel: evidencias recusa com exit 2" "2" "$rc"
igual "estado ilegivel: evidencias mensagem exata" "o fluxo s nao e conduzido: o tipo evidencias so existe em repositorio conduzido" "$saida"

echo "== 7. slug com NUL pela lib =="
nul_ok=$(node -e 'const {caminhoDoc}=require(process.argv[1]); const s="s"+String.fromCharCode(0); console.log(caminhoDoc("planos", s, {raiz: process.argv[2]}) === "docs/rainforest/planos/s"+String.fromCharCode(0)+".md" ? "ok" : "diferente")' "$SRC/hooks/lib/pastas-docs.cjs" "$RC" 2>&1)
igual "slug com NUL pela lib: planos nao lanca e fica local" "ok" "$nul_ok"

echo "== 7b. conducaoDoEstado devolve o campo inteiro =="
RF="$RAIZ_SB/rf"; estado "$RF" s '{"conducao":{"pasta":"cliente-a/","escritor":"caixa:escritor","branch":"fluxo/s","extensoes_exclusivas":[".prw"]}}'
campo=$(node -e 'const {conducaoDoEstado}=require(process.argv[1]); const c=conducaoDoEstado(process.argv[2], "s"); console.log([c.pasta,c.escritor,c.branch,c.extensoes_exclusivas].join("|"))' "$SRC/hooks/lib/pastas-docs.cjs" "$RF" 2>&1)
igual "campo inteiro, com a pasta sem barra no fim" "cliente-a|caixa:escritor|fluxo/s|.prw" "$campo"

echo "== 8. pasta invalida no estado =="
rotulos=("pasta com .. recusa" "pasta absoluta recusa" "pasta com letra de unidade recusa" "pasta com barra invertida recusa")
jss=('{"conducao":{"pasta":"../fora"}}' '{"conducao":{"pasta":"/abs"}}' '{"conducao":{"pasta":"C:/x"}}' '{"conducao":{"pasta":"a\\b"}}')
for i in 0 1 2 3; do
  estado "$RV" s "${jss[$i]}"
  saida=$(cam --tipo design --slug s --raiz "$RV"); rc=$?
  igual "${rotulos[$i]}: exit 2" "2" "$rc"
  case "$saida" in *"pasta de conducao invalida"*) msg=ok;; *) msg=nao;; esac
  igual "${rotulos[$i]}: mensagem no stderr" "ok" "$msg"
  igual "${rotulos[$i]}: sem pilha de erro" "0" "$(printf '%s' "$saida" | grep -c '    at ')"
done

echo "== 9. config pastas do usuario =="
igual "config sem conducao: design segue a config" "doc/arq/s-design.md" "$(cam --tipo design --slug s --raiz "$RK")"
igual "config sem conducao: planos segue a config" "doc/pl/s-plano.md" "$(cam --tipo planos --slug s --raiz "$RK")"
igual "config nao vence o estado conduzido: design no cliente" "cliente-a/docs/plans/s-design.md" "$(cam --tipo design --slug s --raiz "$RK2")"
igual "config nao vence o estado conduzido: planos local" "docs/rainforest/planos/s.md" "$(cam --tipo planos --slug s --raiz "$RK2")"

echo "== 10. uso =="
cam --tipo xis --raiz "$RS" >/dev/null; igual "tipo invalido: exit 2" "2" "$?"
cam --tipo design --raiz "$RS" >/dev/null; igual "design sem slug: exit 2" "2" "$?"
cam --tipo gates --raiz "$RC" >/dev/null; igual "gates sem slug: exit 2" "2" "$?"

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
