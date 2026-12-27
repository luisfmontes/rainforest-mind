#!/bin/bash
# Bateria de scripts/rastro-local.cjs e do filtro que o limpar-worktrees.cjs faz com
# ele (D8): o docs/rainforest/ ignorado de um fluxo fechado vai para o checkout principal
# antes de o worktree sair, e o worktree só fica "limpo" depois da cópia conferida por hash.
# Repos de mentira em mktemp -d, apagados por trap; CLAUDE_CONFIG_DIR, USERPROFILE e HOME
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
verdade() { # rotulo, sim|nao
  if [ "$2" = "sim" ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1"; fi
}
copiar() { node "$SRC/scripts/rastro-local.cjs" copiar --raiz "$1" --slug "$2"; }
listar() { node "$SRC/scripts/limpar-worktrees.cjs" --raiz "$1" 2>&1; }
# Status da linha cujo caminho termina no nome do worktree (coluna 2 da listagem).
status_de() { listar "$1" | awk -v n="$2" 'length($1)>=length(n) && substr($1,length($1)-length(n)+1)==n {print $2; exit}'; }
existe() { [ -e "$1" ] && echo sim || echo nao; }
antigo() { touch -d "20 minutes ago" "$1"; }

# Principal com .gitignore (docs/rainforest/ e .env) e um worktree destacado em
# $RAIZ_SB/<nome>-worktrees/<nome>. Imprime o caminho do worktree.
novoRepo() {
  local nome="$1" repo="$RAIZ_SB/$1"
  mkdir -p "$repo"
  (cd "$repo" && git init -q && git config user.name "Teste" && git config user.email "teste@exemplo.invalid" \
    && printf 'docs/rainforest/\n.env\n' > .gitignore && echo base > base.txt \
    && git add .gitignore base.txt && git commit -qm "inicial") >/dev/null 2>&1
  (cd "$repo" && git worktree add -q --detach "$repo-worktrees/$nome" HEAD) >/dev/null 2>&1
  echo "$repo-worktrees/$nome"
}
# Estado do slug: design, plano, executar, revisar e verificar fechados; fechar ok (sim) ou pendente (nao).
estado() { # raiz, slug, sim|nao
  local f="$1/docs/rainforest/estado/$2.json" fech='{"status":"ok"}'
  mkdir -p "$(dirname "$f")"
  [ "$3" = nao ] && fech='{"status":"pendente"}'
  printf '{"slug":"%s","design":{"status":"aprovado"},"plano":{"status":"ok"},"executar":{"status":"ok"},"revisar":{"status":"ok"},"verificar":{"status":"ok"},"fechar":%s}' "$2" "$fech" > "$f"
}
# Rastro do slug: plano, varredura, portão, conducao, régua (com as rodadas) e mapa.
rastro() {
  mkdir -p "$1/docs/rainforest/planos" "$1/docs/rainforest/varredura" "$1/docs/rainforest/portoes"
  echo "plano $2" > "$1/docs/rainforest/planos/$2.md"
  echo "varredura $2" > "$1/docs/rainforest/varredura/$2.txt"
  echo "portao $2" > "$1/docs/rainforest/portoes/$2.md"
  mkdir -p "$1/docs/rainforest/conducao"
  echo "{}" > "$1/docs/rainforest/conducao/$2.json"
  mkdir -p "$1/docs/rainforest/reguas" "$1/docs/rainforest/mapas/fatia-a"
  echo "regua $2" > "$1/docs/rainforest/reguas/$2.md"
  echo "1 abc" > "$1/docs/rainforest/reguas/$2-rodadas.tsv"
  echo "mapa" > "$1/docs/rainforest/mapas/fatia-a/mapa.md"
}

echo "== 1. estado aberto: sai 2 e nada e copiado =="
wt=$(novoRepo c1); rastro "$wt" s; estado "$wt" s nao
out=$(copiar "$wt" s 2>&1); rc=$?
igual "1 estado aberto sai 2" "2" "$rc"
verdade "1 estado nao chegou ao principal" "$( [ ! -e "$RAIZ_SB/c1/docs/rainforest/estado/s.json" ] && echo sim || echo nao )"

echo "== 2. destino ja existente e diferente: sai 2, sem sobrescrever, sem copia pela metade =="
wt=$(novoRepo c2); rastro "$wt" s; estado "$wt" s sim
mkdir -p "$RAIZ_SB/c2/docs/rainforest/estado"; echo "outro" > "$RAIZ_SB/c2/docs/rainforest/estado/s.json"
out=$(copiar "$wt" s 2>&1); rc=$?
igual "2 destino diferente sai 2" "2" "$rc"
igual "2 destino preservado" "outro" "$(cat "$RAIZ_SB/c2/docs/rainforest/estado/s.json")"
verdade "2 planos nao copiados antes da recusa" "$( [ ! -e "$RAIZ_SB/c2/docs/rainforest/planos/s.md" ] && echo sim || echo nao )"

echo "== 3. rodar duas vezes: sai 0 as duas =="
wt=$(novoRepo c3); rastro "$wt" s; estado "$wt" s sim
out1=$(copiar "$wt" s 2>&1); rc1=$?
out2=$(copiar "$wt" s 2>&1); rc2=$?
igual "3 primeira copia sai 0" "0" "$rc1"
igual "3 segunda copia sai 0" "0" "$rc2"
verdade "3 planos copiado com o mesmo conteudo" "$(cmp -s "$wt/docs/rainforest/planos/s.md" "$RAIZ_SB/c3/docs/rainforest/planos/s.md" && echo sim || echo nao)"

verdade "3 conducao copiado com o mesmo conteudo" "$(cmp -s "$wt/docs/rainforest/conducao/s.json" "$RAIZ_SB/c3/docs/rainforest/conducao/s.json" && echo sim || echo nao)"
for f in reguas/s.md reguas/s-rodadas.tsv mapas/fatia-a/mapa.md; do
  verdade "3 $f copiado com o mesmo conteudo" "$(cmp -s "$wt/docs/rainforest/$f" "$RAIZ_SB/c3/docs/rainforest/$f" && echo sim || echo nao)"
done

echo "== 4. docs/rainforest versionado no git: sai 0 dizendo que nao ha o que copiar =="
rv="$RAIZ_SB/c4"; mkdir -p "$rv"
(cd "$rv" && git init -q && git config user.name "Teste" && git config user.email "teste@exemplo.invalid" \
  && printf '.env\n' > .gitignore) >/dev/null 2>&1
estado "$rv" s sim
(cd "$rv" && git add -A && git commit -qm "inicial") >/dev/null 2>&1
(cd "$rv" && git worktree add -q --detach "$rv-worktrees/c4" HEAD) >/dev/null 2>&1
out=$(copiar "$rv-worktrees/c4" s 2>&1); rc=$?
igual "4 versionado sai 0" "0" "$rc"
verdade "4 mensagem diz nada a copiar" "$(case "$out" in *"nada a copiar"*) echo sim;; *) echo nao;; esac)"

echo "== 5. pronto quando: antes da copia o worktree nao e limpo; depois, limpo =="
wt=$(novoRepo c5); rastro "$wt" s; estado "$wt" s sim
antes=$(status_de "$RAIZ_SB/c5" c5)
verdade "5 antes da copia nao e limpo (status: $antes)" "$( [ "$antes" != limpo ] && echo sim || echo nao )"
out=$(copiar "$wt" s 2>&1); rc=$?
igual "5 copia sai 0" "0" "$rc"
igual "5 depois da copia o worktree e limpo" "limpo" "$(status_de "$RAIZ_SB/c5" c5)"

echo "== 6. arquivo alterado depois da copia: o worktree continua seguro =="
wt=$(novoRepo c6); rastro "$wt" s; estado "$wt" s sim
copiar "$wt" s >/dev/null 2>&1
echo "mudou depois" >> "$wt/docs/rainforest/planos/s.md"
verdade "6 alterado depois da copia nao e limpo" "$( [ "$(status_de "$RAIZ_SB/c6" c6)" != limpo ] && echo sim || echo nao )"

echo "== 7. outro ignorado que nao e rastro segura o worktree depois da copia =="
wt=$(novoRepo c7); rastro "$wt" s; estado "$wt" s sim
echo "SEGREDO=x" > "$wt/.env"; antigo "$wt/.env"
copiar "$wt" s >/dev/null 2>&1; rc=$?
igual "7 copia sai 0" "0" "$rc"
igual "7 .env ignorado segura: sujo" "sujo" "$(status_de "$RAIZ_SB/c7" c7)"

echo "== 8. rastro de outro slug no mesmo worktree tambem segura =="
wt=$(novoRepo c8); rastro "$wt" a; estado "$wt" a sim; rastro "$wt" b; estado "$wt" b sim
copiar "$wt" a >/dev/null 2>&1
verdade "8 slug b sem copia segura o worktree" "$( [ "$(status_de "$RAIZ_SB/c8" c8)" != limpo ] && echo sim || echo nao )"
copiar "$wt" b >/dev/null 2>&1
igual "8 com os dois copiados, limpo" "limpo" "$(status_de "$RAIZ_SB/c8" c8)"

echo "== 9. symlink no rastro: rastroCopiado responde false =="
wt=$(novoRepo c9); rastro "$wt" s; estado "$wt" s sim
copiar "$wt" s >/dev/null 2>&1
igual "9 antes do symlink, rastro copiado" "true" "$(node -e 'process.stdout.write(String(require(process.argv[1]).rastroCopiado(process.argv[2], "docs/rainforest")))' "$SRC/scripts/rastro-local.cjs" "$wt")"
if err=$(node -e 'require("fs").symlinkSync(process.argv[2], process.argv[1])' "$wt/docs/rainforest/portoes/lnk.md" "$wt/docs/rainforest/planos/s.md" 2>&1); then
  igual "9 com symlink, rastroCopiado responde false" "false" "$(node -e 'process.stdout.write(String(require(process.argv[1]).rastroCopiado(process.argv[2], "docs/rainforest")))' "$SRC/scripts/rastro-local.cjs" "$wt")"
else
  echo "  pulado 9 symlink, motivo do sistema: $err"
fi

echo "== 10. slug invalido sai 1 =="
wt=$(novoRepo c10); rastro "$wt" s; estado "$wt" s sim
out=$(copiar "$wt" "a/b" 2>&1); igual "10 barra no slug sai 1" "1" "$?"
out=$(copiar "$wt" 'a\b' 2>&1); igual "10 contrabarra no slug sai 1" "1" "$?"
out=$(copiar "$wt" "a..b" 2>&1); igual "10 .. no slug sai 1" "1" "$?"

echo "== 11. prefixo s e s-2: copiar s leva o portao de s-2 (documentado), s-2 depois sai 0 =="
wt=$(novoRepo c11); rastro "$wt" s; estado "$wt" s sim; rastro "$wt" s-2; estado "$wt" s-2 sim
copiar "$wt" s >/dev/null 2>&1; rc=$?
igual "11 copia de s sai 0" "0" "$rc"
igual "11 portao de s-2 foi junto (casa 's-')" "sim" "$(existe "$RAIZ_SB/c11/docs/rainforest/portoes/s-2.md")"
copiar "$wt" s-2 >/dev/null 2>&1; rc=$?
igual "11 copia de s-2 depois sai 0" "0" "$rc"

echo "== 12. principal nao copia para si mesmo, e sem git sai 3 =="
pr="$RAIZ_SB/c12"; mkdir -p "$pr"
(cd "$pr" && git init -q && git config user.name "Teste" && git config user.email "teste@exemplo.invalid" \
  && printf 'docs/rainforest/\n' > .gitignore && echo base > base.txt && git add .gitignore base.txt && git commit -qm inicial) >/dev/null 2>&1
rastro "$pr" s; estado "$pr" s sim
out=$(copiar "$pr" s 2>&1); igual "12 principal sai 2" "2" "$?"
sg="$RAIZ_SB/semgit"; rastro "$sg" s; estado "$sg" s sim
out=$(copiar "$sg" s 2>&1); igual "12 sem git sai 3" "3" "$?"

echo "== 13. duas demandas com o mesmo mapa: a segunda copia ao lado, com aviso =="
wt=$(novoRepo c13); R13="$RAIZ_SB/c13"; wt2="$RAIZ_SB/c13-worktrees/c13b"; M=docs/rainforest/mapas
(cd "$R13" && git worktree add -q --detach "$wt2" HEAD) >/dev/null 2>&1
rastro "$wt" s; estado "$wt" s sim; echo "cobertura da s" > "$wt/$M/COBERTURA.md"; echo "corpo" > "$wt/docs/rainforest/planos/s.pr.md"
rastro "$wt2" z; estado "$wt2" z sim; echo "cobertura da z" > "$wt2/$M/COBERTURA.md"
copiar "$wt" s >/dev/null 2>&1; igual "13 primeira demanda sai 0" "0" "$?"
verdade "13 corpo do PR copiado" "$(existe "$R13/docs/rainforest/planos/s.pr.md")"
antigo "$wt2"; igual "13 antes de copiar, o worktree da segunda fica preso" "nao" "$([ "$(status_de "$R13" c13b)" = limpo ] && echo sim || echo nao)"
out=$(copiar "$wt2" z 2>&1); igual "13 segunda demanda sai 0" "0" "$?"
verdade "13 aviso diz onde ficou" "$(printf '%s' "$out" | grep -qF "o deste fluxo ficou em $M/COBERTURA.z.md" && echo sim || echo nao)"
igual "13 o mapa do principal nao muda" "cobertura da s" "$(cat "$R13/$M/COBERTURA.md")"
igual "13 o mapa da segunda ficou ao lado" "cobertura da z" "$(cat "$R13/$M/COBERTURA.z.md")"
verdade "13 estado da segunda copiado" "$(existe "$R13/docs/rainforest/estado/z.json")"
igual "13 depois de copiar, o worktree da segunda sai limpo" "limpo" "$(status_de "$R13" c13b)"
copiar "$wt2" z >/dev/null 2>&1; igual "13 repetir sai 0" "0" "$?"
echo "cobertura da z, revista" > "$wt2/$M/COBERTURA.md"
out=$(copiar "$wt2" z 2>&1); igual "13 mapa mudado depois da copia sai 2" "2" "$?"
igual "13 e a copia anterior fica" "cobertura da z" "$(cat "$R13/$M/COBERTURA.z.md")"
verdade "13 a recusa diz como sair" "$(printf '%s' "$out" | grep -q 'antes de remover o worktree' && echo sim || echo nao)"

echo ""
echo "$ok ok"
echo "$falhou falha(s)"
[ "$falhou" -eq 0 ]
