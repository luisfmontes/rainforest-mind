#!/bin/bash
# Bateria do scripts/limpar-branches.cjs — o unico script deste repo que APAGA
# trabalho. Por isso a bateria e escrita ao contrario das outras: o que ela precisa
# provar em primeiro lugar nao e que a limpeza limpa, e sim que ela RECUSA.
#
#   1. `viva` (nao mergeada, remoto de pe) nunca entra na remocao — nem com
#      --forcar, que e a flag feita para atropelar o resto;
#   2. `sumiu-divergente` (upstream apagado, base nao contem os commits — o caso do
#      squash merge) fica de fora sem --forcar, porque so o -D a alcanca;
#   3. remover fora da base e RECUSADO, e remover com a base atrasada tambem. Tudo
#      aqui e medido contra a base LOCAL: base velha faz branch mergeada parecer
#      viva, e ai a limpeza nao limpa e parece que nao havia o que limpar;
#   4. o toggle `branch-forcar` liga o -D pelo config — e config QUEBRADA nao liga.
#      Esta e a unica chave do repo em que o lado seguro da falha e o DESLIGADO, e
#      um JSON corrompido nao pode virar `git branch -D`;
#   5. o SHA de cada branch removida sai na tela, senao o -D e irreversivel na
#      pratica (o reflog guarda, mas ninguem procura).
#
# E o motivo de o script existir, que vale como teste tambem: o comando que o usuario
# ja usava (`git branch -vv | grep ' gone]'`) nao enxerga branch SEM upstream — e
# eram justamente essas as sete que estavam sobrando no repo dele.
#
# A ultima secao e MUTACAO: mete `viva` na lista de removiveis e exige que o item 1
# pare de passar.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Idioma da Tarefa 10 (docs/rainforest/planos/zerar-issues.md): cada sandbox
# criada com `mktemp -d` entra em SANDBOXES e o trap de EXIT varre todas.
SANDBOXES=()
novo_sandbox() { local tmpdir; tmpdir=$(mktemp -d); SANDBOXES+=("$tmpdir"); echo "$tmpdir"; }
# A secao 16 SABOTA `scripts/limpar-branches.cjs` e restaura no fim. Ate a Issue
# #266 isso mutava o arquivo DENTRO do repositorio — e enquanto durava (ou se a
# bateria fosse interrompida no meio: Ctrl-C, crash, timeout) qualquer leitor
# concorrente (outra bateria, `varrer-baterias.sh`, outra sessao) via o script
# sabotado, que responde `false` para toda deteccao de conteudo, de forma
# silenciosa e sem aparecer em status nenhum (D5). Por isso a mutacao roda numa
# COPIA de trabalho `$LB`, dentro da sandbox — o arquivo real do repositorio
# nunca e tocado. O cleanup restaura `$LB` a partir de `$ORIGINAL_LIMPAR` em
# qualquer saida, ANTES de varrer as sandboxes (redundante com a remocao de
# `$SBP` logo depois, mas barato e a mesma defesa em profundidade que ja havia).
cleanup() {
  [ -f "${ORIGINAL_LIMPAR:-}" ] && [ -f "${LB:-}" ] && cp "$ORIGINAL_LIMPAR" "$LB"
  for dir in "${SANDBOXES[@]}"; do rm -rf "$dir" 2>/dev/null || true; done
}
trap cleanup EXIT

SBP="$(novo_sandbox)"
# Copia de trabalho: as 5 funcoes `roda*` e as 6 secoes de MUTACAO abaixo leem,
# rodam e sabotam ESTE arquivo, nunca o do repositorio (D5, Issue #266). Este
# `cp` e o UNICO lugar em que `$SRC/scripts/limpar-branches.cjs` ainda aparece
# como ORIGEM de leitura — nunca mais como destino de escrita.
#
# Precisa ficar em `$SBP/scripts/`, nao solto em `$SBP/`: o proprio fonte faz
# `require('../hooks/lib/config.cjs')` relativo ao seu `__dirname` (linha 88).
# Uma copia solta quebra esse require (MODULE_NOT_FOUND), cai no catch de
# `forcarConfigurado()` e o toggle branch-forcar para de funcionar em SILENCIO
# — medido ao vivo: a copia solta fez a secao 5 falhar por completo. `config.cjs`
# so precisa do irmao `raiz.cjs` (o unico require relativo que ele proprio faz).
mkdir -p "$SBP/scripts" "$SBP/hooks/lib"
LB="$SBP/scripts/limpar-branches.cjs"
cp "$SRC/scripts/limpar-branches.cjs" "$LB"
cp "$SRC/hooks/lib/config.cjs" "$SBP/hooks/lib/config.cjs"
cp "$SRC/hooks/lib/raiz.cjs" "$SBP/hooks/lib/raiz.cjs"
# git e gh pelo caminho (Issue #392): o fonte faz require do resolvedor.
cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SBP/hooks/lib/resolver-executavel.cjs"
ORIGINAL_LIMPAR="$SBP/limpar-branches.original.cjs"
cp "$LB" "$ORIGINAL_LIMPAR"
echo "(caixa de areia: $SBP)"

ok=0; falhou=0
tem()     { if echo "$2" | grep -qF "$3"; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava achar '$3')"; fi; }
nao_tem() { if echo "$2" | grep -qF "$3"; then falhou=$((falhou+1)); echo "  FALHA $1 (achou '$3')"; else ok=$((ok+1)); echo "  ok   $1"; fi; }

roda() { ( cd "$SBP/local" && CLAUDE_PROJECT_DIR="$SBP/local" node "$LB" "$@" 2>&1 ); }

# ---------------------------------------------------------------- o cenario
# Um repo com as quatro formas que importam, montadas contra um remoto de verdade
# (bare local) — `gone` so existe se houver remoto que apague a branch.
montar() {
  rm -rf "$SBP/local" "$SBP/remoto" "$SBP/outro"
  git init --bare -q "$SBP/remoto"
  git init -q -b main "$SBP/local"
  cd "$SBP/local"
  git config user.email t@t; git config user.name t
  echo base > base.txt; git add .; git commit -qm base
  git remote add origin "$SBP/remoto"; git push -q -u origin main

  # viva: nao mergeada, upstream de pe
  git checkout -qb viva; echo v > v.txt; git add .; git commit -qm v; git push -q -u origin viva

  # resolvida-local: mergeada, nunca empurrada (o residuo de worktree de agente)
  git checkout -q main; git checkout -qb resolvida; echo r > r.txt; git add .; git commit -qm r
  git checkout -q main; git merge -q --no-ff -m m resolvida; git push -q origin main

  # sumiu-divergente: upstream apagado, commits fora da base (squash merge)
  git checkout -qb squashed; echo s > s.txt; git add .; git commit -qm s
  git push -q -u origin squashed; git push -q origin --delete squashed
  git checkout -q main
}

alvos() { roda --sem-fetch --json "$@" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.stringify(JSON.parse(d).alvos)))"; }
classe() { roda --sem-fetch --json | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$1"; }

echo "== 1. classificacao =="
montar
tem "viva e classificada como viva"                  "$(classe viva)"      "viva"
tem "mergeada sem upstream e resolvida-local"        "$(classe resolvida)" "resolvida-local"
tem "upstream apagado + divergente e sumiu-divergente" "$(classe squashed)" "sumiu-divergente"
tem "a base e marcada como base"                     "$(classe main)"      "base"

echo
echo "== 2. o que NUNCA sai =="
A="$(alvos)"
nao_tem "viva fica fora dos alvos"                   "$A" "viva"
nao_tem "a base fica fora dos alvos"                 "$A" "main"
tem     "resolvida-local entra"                      "$A" "resolvida"
nao_tem "sumiu-divergente fica fora sem --forcar"    "$A" "squashed"

AF="$(alvos --forcar)"
nao_tem "viva fica fora MESMO com --forcar"          "$AF" "viva"
tem     "sumiu-divergente entra com --forcar"        "$AF" "squashed"

echo
echo "== 3. exigencia de estar na base, em dia =="
git -C "$SBP/local" checkout -qb outro-lugar
S="$(roda --sem-fetch --remover)"
tem      "fora da base, a remocao e cancelada"       "$S" "REMOCAO CANCELADA"
tem      "e diz onde voce esta"                      "$S" "voce esta em 'outro-lugar'"
nao_tem  "e nao apaga nada"                          "$S" "REMOVENDO"
tem      "resolvida sobreviveu"                      "$(git -C "$SBP/local" branch --list resolvida)" "resolvida"

# base atrasada: outro dev empurra na main
git -C "$SBP/local" checkout -q main
git clone -q "$SBP/remoto" "$SBP/outro" 2>/dev/null
( cd "$SBP/outro" && git config user.email o@o && git config user.name o \
  && git checkout -q -B main origin/main && echo z > z.txt && git add . \
  && git commit -qm outro && git push -q origin main )
S="$(roda --remover)"
tem     "na base mas atrasado, a remocao e cancelada" "$S" "REMOCAO CANCELADA"
tem     "e diz quantos commits atras"                 "$S" "atras de origin/main"
nao_tem "e nao apaga nada"                            "$S" "REMOVENDO"

echo
echo "== 4. remocao de verdade =="
montar
S="$(roda --sem-fetch --remover)"
tem     "apaga a resolvida-local"                     "$S" "ok      resolvida"
nao_tem "nao apaga a viva"                            "$S" "ok      viva"
tem     "imprime o SHA para desfazer"                 "$S" "git branch resolvida"
tem     "viva continua no repo"                       "$(git -C "$SBP/local" branch)" "viva"
nao_tem "resolvida saiu do repo"                      "$(git -C "$SBP/local" branch)" "resolvida"

echo
echo "== 4b. viva sem upstream sai num grupo proprio, com rotulo que nao fala de remoto =="
# Ate 2026-09-21 toda `viva` saia sob "o remoto esta de pe", e 72 das 78 assim
# rotuladas na maquina do Luis nunca tinham tido remoto: o rotulo mandava procurar
# no GitHub um trabalho que so existia no disco. A classe (e a recusa de remover)
# nao muda; muda so o grupo impresso. `bloco` recorta o grupo de um cabecalho ate
# a linha em branco, para o caso provar ONDE a branch saiu, nao so que saiu.
montar
git -C "$SBP/local" checkout -qb so-local
echo l > "$SBP/local/l.txt"; git -C "$SBP/local" add .; git -C "$SBP/local" commit -qm l
git -C "$SBP/local" checkout -q main
bloco() { printf '%s\n' "$1" | awk -v h="$2" 'index($0, h)==1{f=1;next} f&&/^$/{exit} f'; }
S4B="$(roda --sem-fetch)"
tem     "so-local sai no grupo viva-so-local"          "$(bloco "$S4B" "viva-so-local (")" "so-local (sem upstream)"
nao_tem "so-local NAO sai no grupo viva"               "$(bloco "$S4B" "viva (")" "so-local"
tem     "viva com upstream continua no grupo viva"     "$(bloco "$S4B" "viva (")" "viva -> origin/viva"
nao_tem "nenhum rotulo diz mais que o remoto esta de pe" "$S4B" "remoto esta de pe"
tem     "a classe continua viva (a decisao nao mudou)" "$(classe so-local)" "viva"
nao_tem "so-local fica fora dos alvos MESMO com --forcar" "$(alvos --forcar)" "so-local"

echo
echo "== 5. o toggle branch-forcar =="
montar
mkdir -p "$SBP/local/.rainforest"
echo '{"branch-forcar":true}' > "$SBP/local/.rainforest/config.json"
S="$(roda --sem-fetch)"
tem "config liga o -D"                                "$S" "git branch -D (FORCA)"
tem "e o divergente entra nos alvos"                  "$(alvos)" "squashed"

# O ponto que justifica a chave existir separada: config ilegivel NAO pode ligar o
# -D. Toda outra chave do repo falha para o lado de LIGAR, porque ligado e a trava.
# Aqui ligado e a faca.
echo 'isto nao e json {{{' > "$SBP/local/.rainforest/config.json"
S="$(roda --sem-fetch)"
tem     "config quebrada volta para o -d"             "$S" "git branch -d (recusa nao mergeada)"
nao_tem "e nao liga a forca"                          "$S" "FORCA"
nao_tem "divergente sai dos alvos de novo"            "$(alvos)" "squashed"

echo
echo "== 6. MUTACAO: sabotar a lista de removiveis =="
# Se `viva` sobrevive por acidente e nao pela trava, este bloco passa verde e a
# bateria inteira nao vale nada. Ele mete `viva` em REMOVIVEIS e exige que ela morra.
montar
cp "$LB" "$SBP/original.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8'), a=\"'sumiu-divergente']\";
  if(!s.includes(a)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(a, \"'sumiu-divergente','viva']\"));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  # 'viva' entra em REMOVIVEIS pela mutacao, mas nao muda de classe — o
  # --confirmo continua exigido so por 'squashed' (sumiu-divergente).
  S="$(roda --sem-fetch --forcar --remover --confirmo "CONFIRMO apagar branches squashed")"
  tem "com a trava sabotada, viva MORRE (prova que era a trava)" "$S" "ok      viva"
fi
cp "$SBP/original.cjs" "$LB"
S="$(roda --sem-fetch --json --forcar)"
nao_tem "e o script foi restaurado (viva protegida de novo)" "$(montar; alvos --forcar)" "viva"

echo
echo "== 7. mergeada-por-squash: PR mergeado por squash, upstream vivo (Issue #14) =="
# Cenario novo: o conteudo de 'squash-vivo' entra na base por um squash merge (um
# commit novo na base, sem os commits originais como ancestrais) e o upstream dela
# CONTINUA existindo — a intersecao que nem `--merged` (recusa squash) nem `gone`
# (upstream de pe) enxergam. Sozinho, nenhum sinal de git resolve isso: cai em
# 'viva'. So um `gh pr list --head squash-vivo --state merged` decide.
montar_squash_vivo() {
  montar
  (
    cd "$SBP/local"
    git checkout -qb squash-vivo
    echo sq > sq.txt; git add .; git commit -qm sq
    git push -q -u origin squash-vivo
    git checkout -q main
    git merge -q --squash squash-vivo
    git commit -qm "squash merge de squash-vivo"
    git push -q origin main
    git checkout -q main
  )
}
montar_squash_vivo

# `gh` de mentira, so para esta bateria: devolve a lista de PR mergeado do GitHub
# fingido, e nela so 'squash-vivo' aparece. Nunca mexe no PATH da maquina —
# SEM_GH_PATH e o PATH real MENOS o diretorio do `gh` de verdade, usado so dentro das
# funcoes deste bloco (o `gh` real, sem repo do GitHub por tras, so atrapalharia:
# sempre falha, e ai nada vira `mergeada-por-squash` para testar).
#
# O stub responde SEM olhar os argumentos, e isso e proposital: desde 2026-08-17 o
# limpar-branches.cjs pede a lista de PR mergeado UMA vez, com argumentos constantes,
# e cruza os nomes em JS. Nome de branch nao entra mais na linha de comando — ver a
# secao 12 e o comentario de `prsMergeados()`. Ele e `.cmd` porque no Windows o spawn
# sem shell nao acha `.cmd`, e e justamente esse o caso que o fallback cobre.
SEM_GH_PATH="${PATH//:\/c\/Program Files\/GitHub CLI/}"
# No Linux o gh de verdade fica em /usr/bin, junto do node e do git: o PATH sem gh vira
# uma pasta so com links para node e git. No Windows, o de antes.
if [ "$(uname -s)" = Linux ]; then
  SEMGH="$SBP/semgh"; mkdir -p "$SEMGH"
  ln -s "$(command -v node)" "$SEMGH/node"; ln -s "$(command -v git)" "$SEMGH/git"
  SEM_GH_PATH="$SEMGH"
fi
mkdir -p "$SBP/bin"
cat > "$SBP/bin/gh.cmd" <<'STUB'
@echo off
rem GH_LOG vazio tem de ser tratado como ausente: `if defined` da verdadeiro para
rem variavel herdada vazia, e ai o append vai para um caminho "" — o .cmd sai != 0, o
rem script le isso como "gh nao respondeu", e a bateria inteira da secao 7 cai.
if not "%GH_LOG%"=="" echo %* >> "%GH_LOG%"
echo [{"headRefName":"squash-vivo"}]
exit /b 0
STUB
# Irmao `gh` sem extensao, para o resolver do Linux (que nao acha .cmd): mesmo log e saida.
cat > "$SBP/bin/gh" <<'STUB'
#!/bin/sh
[ -n "${GH_LOG:-}" ] && echo "$*" >> "$GH_LOG"
echo '[{"headRefName":"squash-vivo"}]'
exit 0
STUB
chmod +x "$SBP/bin/gh"

# `${GH_LOG:-}` e obrigatorio: a bateria roda com `set -u`, e as secoes 7 a 11 chamam
# `roda_gh` antes de a secao 12 definir o log de argumentos. Sem o default, o subshell
# morre com "unbound variable", a saida vem vazia, e as falhas aparecem como se a
# classificacao tivesse quebrado — foi o que aconteceu na primeira tentativa.
roda_gh()    { ( cd "$SBP/local" && PATH="$SBP/bin:$SEM_GH_PATH" GH_LOG="${GH_LOG:-}" CLAUDE_PROJECT_DIR="$SBP/local" node "$LB" "$@" 2>&1 ); }
roda_sem_gh(){ ( cd "$SBP/local" && PATH="$SEM_GH_PATH"          CLAUDE_PROJECT_DIR="$SBP/local" node "$LB" "$@" 2>&1 ); }
# Issue #161: quem vai fazer JSON.parse le SO o stdout. As duas funcoes acima
# capturam 2>&1 porque as assercoes de texto precisam ver a mensagem de erro; mas
# em Node 24 o fallback 'shell: true' do limpar-branches.cjs emite DEP0190 no
# stderr, e com 2>&1 o aviso entrava no meio do JSON (SyntaxError na posicao
# 1193). O CI pinava Node 22 e nunca via. Dado por stdout, diagnostico por stderr.
roda_gh_json()     { ( cd "$SBP/local" && PATH="$SBP/bin:$SEM_GH_PATH" GH_LOG="${GH_LOG:-}" CLAUDE_PROJECT_DIR="$SBP/local" node "$LB" "$@" 2>/dev/null ); }
roda_sem_gh_json() { ( cd "$SBP/local" && PATH="$SEM_GH_PATH"          CLAUDE_PROJECT_DIR="$SBP/local" node "$LB" "$@" 2>/dev/null ); }
alvos_gh()   { roda_gh_json --sem-fetch --json "$@" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.stringify(JSON.parse(d).alvos)))"; }
classe_gh()  { roda_gh_json --sem-fetch --json | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$1"; }

tem "squash-vivo vira mergeada-por-squash (nao viva)" "$(classe_gh squash-vivo)" "mergeada-por-squash"
# Issue #161 (P3): injeta ruido no stderr do proprio node sob teste. Se alguem
# voltar a capturar 2>&1 antes do JSON.parse, este caso morre — e o DEP0190 do
# Node 24 e so o primeiro aviso que o runtime vai inventar.
RUIDO="$SBP/ruido.cjs"
cat > "$RUIDO" <<'JS'
process.stderr.write("DeprecationWarning: ruido de proposito (Issue #161)\n");
JS
tem "ruido no stderr do node nao contamina o JSON (Issue #161)" "$(NODE_OPTIONS="--require $(cygpath -m "$RUIDO" 2>/dev/null || printf '%s' "$RUIDO")" classe_gh squash-vivo)" "mergeada-por-squash"
S7="$(roda_gh --sem-fetch)"
tem "o nome da classe aparece na saida" "$S7" "mergeada-por-squash"

echo
echo "== 8. mergeada-por-squash exige -D, como sumiu-divergente =="
nao_tem "sem --forcar, squash-vivo fica de fora dos alvos" "$(alvos_gh)" "squash-vivo"
tem     "a mensagem diz que so o -D alcanca"                "$S7" "o -d as recusa"
roda_gh --sem-fetch --remover > /dev/null
tem     "squash-vivo sobrevive sem --forcar"                 "$(git -C "$SBP/local" branch --list squash-vivo)" "squash-vivo"
S9="$(roda_gh --sem-fetch --remover --forcar --confirmo "CONFIRMO apagar branches squash-vivo,squashed")"
tem     "com --forcar, squash-vivo sai e imprime o SHA"      "$S9" "ok      squash-vivo"
nao_tem "squash-vivo saiu do repo"                            "$(git -C "$SBP/local" branch)" "squash-vivo"

echo
echo "== 8b. --remoto apaga o remoto da mergeada-por-squash =="
montar_squash_vivo
ANTES_LS="$(git -C "$SBP/local" ls-remote --heads origin squash-vivo)"
tem "antes: squash-vivo existe no remoto" "$ANTES_LS" "squash-vivo"
S8b="$(roda_gh --sem-fetch --remover --forcar --remoto --confirmo "CONFIRMO apagar branches squash-vivo,squashed")"
tem "apaga a branch remota de mergeada-por-squash"        "$S8b" "ok      origin/squash-vivo"
nao_tem "saida NAO contem mensagem enganosa de antes"     "$S8b" "nenhuma tinha remoto vivo"
DEPOIS_LS="$(git -C "$SBP/local" ls-remote --heads origin squash-vivo)"
nao_tem "depois: squash-vivo foi apagado do remoto"       "$DEPOIS_LS" "squash-vivo"

echo
echo "== 8c. dica de --remoto aparece tambem para mergeada-por-squash =="
montar_squash_vivo
S8c="$(roda_gh --sem-fetch --remover --forcar --confirmo "CONFIRMO apagar branches squash-vivo,squashed")"
tem "sem --remoto, lista a branch"                        "$S8c" "ok      squash-vivo"
tem "a dica aparece tambem para mergeada-por-squash"      "$S8c" "ainda existem no origin"

echo
echo "== 9. gh indisponivel: a candidata volta a ser viva, exit continua 0 =="
# Simula gh ausente SO dentro deste bloco, com um PATH restrito montado nas proprias
# funcoes roda_sem_gh/classe_sem_gh acima — nunca mexe no PATH da maquina.
montar_squash_vivo
classe_sem_gh() { roda_sem_gh_json --sem-fetch --json | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$1"; }
tem "sem gh, squash-vivo volta a classificar como viva" "$(classe_sem_gh squash-vivo)" "viva"
S10="$(roda_sem_gh --sem-fetch)"
tem "e avisa que a checagem de PR nao rodou"          "$S10" "gh pr list"
roda_sem_gh --sem-fetch > /dev/null
EX=$?
tem "e o exit code continua 0" "$EX" "0"

echo
echo "== 10. --base <ref>: mede contra outra ref, nao so a base default =="
montar
(
  cd "$SBP/local"
  git checkout -qb outra-base
  git push -q -u origin outra-base
  git checkout -qb so-na-outra
  echo o > o.txt; git add .; git commit -qm o
  git push -q -u origin so-na-outra
  git checkout -q outra-base
  git merge -q --no-ff -m m2 so-na-outra
  git push -q origin outra-base
  git checkout -q main
)
classe_base() { roda --sem-fetch --json --base "$1" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$2"; }
tem     "com a base default, so-na-outra e viva"                        "$(classe so-na-outra)" "viva"
nao_tem "com --base outra-base, deixa de ser viva"                       "$(classe_base outra-base so-na-outra)" "viva"
tem     "e passa a ser resolvida-remota (mergeada la, upstream de pe)"   "$(classe_base outra-base so-na-outra)" "resolvida-remota"

echo
echo "== 11. MUTACAO: sabotar a exigencia de -D de mergeada-por-squash =="
# Mesma logica da secao 6, agora na trava nova: se a exigencia de -D para
# mergeada-por-squash sumir do codigo, o caso 8 ("sem --forcar, fica de fora dos
# alvos") tem que FALHAR — senao a trava nao esta la, so parece que esta.
montar_squash_vivo
cp "$LB" "$SBP/original2.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8');
  const alvo = \"b.classe !== 'sumiu-divergente' && b.classe !== 'mergeada-por-squash'\";
  if(!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(alvo, \"b.classe !== 'sumiu-divergente'\"));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  AM="$(alvos_gh)"
  tem "com a exigencia sabotada, squash-vivo entra nos alvos sem --forcar (prova que a exigencia de -D era a trava)" "$AM" "squash-vivo"
fi
cp "$SBP/original2.cjs" "$LB"
montar_squash_vivo
nao_tem "e o script foi restaurado (squash-vivo exige --forcar de novo)" "$(alvos_gh)" "squash-vivo"

echo
echo "== 12. nome de branch NAO entra na linha de comando do gh =="
# Nome de branch e dado de quem empurrou: o git proibe espaco, controle e `~^:?*[\`,
# mas ACEITA `&`, `"`, `|`, `(`, `)` e `;`. A primeira versao desta checagem passava
# `--head <nome>` com `shell: true`, e em 2026-08-17 dois payloads executaram comando
# de verdade nesta maquina — a branch `x&echo A>marca&y` fez o `echo` rodar.
#
# A trava nao e uma lista de caracteres proibidos, e sim a invariante: o `gh` e
# chamado com argumentos CONSTANTES, e o cruzamento por nome acontece em JS. Este
# bloco le o log de argumentos do stub e exige que nenhum nome de branch esteja la —
# assim a trava vale para payload que ninguem imaginou. (Payload com `>` no nome nao
# da para testar no Windows: o ref e um arquivo, e o `>` e proibido pelo sistema de
# arquivos, nao pelo git.)
montar_squash_vivo
(
  cd "$SBP/local"
  git checkout -q -b 'zz&yy' main
  echo inj > inj.txt; git add .; git commit -qm inj
  git push -q -u origin 'zz&yy'
  git checkout -q main
)
GH_LOG="$SBP/gh-args.log"
rm -f "$GH_LOG"
S12="$(roda_gh --sem-fetch)"
LOG12="$(cat "$GH_LOG" 2>/dev/null)"
tem     "o gh e chamado com os argumentos constantes"     "$LOG12" "pr list --state merged"
nao_tem "e nenhum nome de branch entra na linha"          "$LOG12" "zz&yy"
nao_tem "nem o nome da candidata a squash"                "$LOG12" "squash-vivo"
nao_tem "nem sobra um --head de qualquer especie"          "$LOG12" " --head"
tem     "e a branch com & no nome roda e aparece na saida" "$S12" "zz&yy"
GH_LOG=""

echo
echo "== 13. a branch PADRAO nunca entra na remocao, seja qual for a --base (Issue #23) =="
# 2026-08-19, estagio `fechar` de um fluxo cujo trabalho ainda nao tinha chegado a
# main: `--base memoria-e-dados-do-rainforest --remover` apagou as 11 branches de
# agente (certo) e a `main` local junto. A classificacao nao tinha defeito de logica —
# a branch de trabalho SAIU da main, entao a main esta contida nela, entao a main
# satisfaz "ja esta na base" e cai em resolvida-remota, que e removivel por desenho.
#
# O passo seguinte do `fechar` morreu com `fatal: ambiguous argument 'main..HEAD'`.
# Ali nao houve perda porque origin/main estava intacta, mas num repo em que a branch
# padrao so exista localmente, ou com commit ainda nao empurrado, e perda de verdade.
#
# A protecao nao pode depender de a pessoa estar na main: no incidente ela estava na
# branch de trabalho, e e por isso que a main nao caiu em 'atual'. Por isso o cenario
# abaixo faz checkout da propria base antes de medir.
montar
(
  cd "$SBP/local"
  git checkout -qb outra-base
  git push -q -u origin outra-base
  git checkout -q outra-base
)
alvos_base()  { roda --sem-fetch --json --base "$1" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.stringify(JSON.parse(d).alvos)))"; }
classe_base2() { roda --sem-fetch --json --base "$1" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$2"; }

nao_tem "com --base noutra ref, a main NAO entra nos alvos"      "$(alvos_base outra-base)" '"main"'
tem     "e e classificada como padrao, nao como resolvida"       "$(classe_base2 outra-base main)" "padrao"
nao_tem "nem com --forcar a main entra"                          "$(roda --sem-fetch --json --forcar --base outra-base | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.stringify(JSON.parse(d).alvos)))")" '"main"'

# E a remocao de verdade, que e o que doeu. A remocao precisa ter ACONTECIDO: se ela
# fosse cancelada, a main sobreviveria por motivo nenhum e este bloco ficaria verde
# sem provar nada — foi essa a forma do falso verde de 2026-08-19.
S13="$(roda --sem-fetch --remover --forcar --base outra-base --confirmo "CONFIRMO apagar branches squashed")"
tem     "a remocao de verdade rodou (nao foi cancelada)"         "$S13" "REMOVENDO"
nao_tem "e a main nao aparece entre as removidas"                "$S13" "ok      main"
tem     "depois de remover de verdade, a main continua no repo"  "$(git -C "$SBP/local" branch --list main)" "main"

echo
echo "== 14. MUTACAO: sabotar a protecao da branch padrao =="
# Se a main sobreviveu por acaso (por estar mergeada de um jeito que nao classifica,
# por exemplo) e nao pela trava, a secao 13 passa verde sem provar nada. Aqui a
# protecao e removida do fonte e a main TEM que voltar a ser removivel.
montar
(
  cd "$SBP/local"
  git checkout -qb outra-base
  git push -q -u origin outra-base
  git checkout -q outra-base
)
cp "$LB" "$SBP/original3.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8');
  const alvo = \"else if (padrao && b.nome === padrao) b.classe = 'padrao';\";
  if(!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(alvo, ''));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  tem "sem a protecao, a main volta a entrar nos alvos (prova que era a trava)" "$(alvos_base outra-base)" '"main"'
fi
cp "$SBP/original3.cjs" "$LB"
nao_tem "e o script foi restaurado (main protegida de novo)" "$(alvos_base outra-base)" '"main"'

echo
echo "== 15. squash SEM upstream: o mesmo furo do caso 7, so que sem PR pra achar (Issue #82) =="
# As branches worktree-agent-* de subagente NUNCA tem upstream (regra 11 as poe em
# worktree isolado; 'fechar'/'limpar' removem o worktree e deixam so a branch local
# para tras). Quando o PR que leva o mesmo conteudo e mesclado por squash, a branch
# local orfa nao esta em `--merged` (squash nao gera ancestralidade) e nunca teve
# upstream — nunca entra no filtro `b.classe === 'viva' && b.upstream` (linha 220 de
# limpar-branches.cjs) que aciona a checagem de PR. Fica 'viva' para sempre. Medido
# de verdade com o PR #80 (2026-08-24): 11 branches de agente, conteudo comprovadamente
# na main, classificadas 'trabalho vivo'.
#
# ESTE BLOCO E VERMELHO DE PROPOSITO ATE O CONSERTO ENTRAR — nao ha ainda comparacao
# de conteudo no fonte. `mergeada-por-conteudo` e uma PROPOSTA de nome de classe, nao
# um contrato ja implementado; quem fechar a Issue #82 ajusta esta bateria junto do
# fonte, e so ENTAO este bloco fica verde.
#
# A tecnica escolhida na depuracao da Issue #82, com evidencia (nao a unica prototipada
# — patch-id perdeu, ver o motivo abaixo): `git cherry-pick --no-commit
# <merge-base>..<branch>` seguido de `git diff --quiet HEAD`, rodado num
# `git worktree add --detach` isolado (nunca no checkout do usuario) e sempre
# desfeito com `git worktree remove --force` depois. Precisa de `--forcar` para
# remover, mesma familia de `sumiu-divergente` e `mergeada-por-squash` (o `-d`
# recusaria: a base local nao contem esses commits por ancestralidade).
#
# Por que patch-id perdeu: ele so prova identidade contra UM commit especifico da
# base, e squash real costuma nao caber nisso — testado num segundo sandbox onde o
# mesmo diff da branch chega na base partido em dois commits (squash + fixup
# posterior). Nenhum dos dois patch-id isolados bateu com o patch-id da branch, e a
# tecnica teria mantido a branch 'viva' por engano (falso negativo, nao falso
# positivo — mas ainda assim a lista fica incompleta). O cherry-pick cumulativo
# contra a ponta atual da base nao tem esse problema: ele testa exatamente a
# pergunta que importa, "sobra alguma coisa desta branch que a base de hoje ainda
# nao tem", nao "existe um commit identico".
montar_squash_sem_upstream() {
  montar
  (
    cd "$SBP/local"
    # a branch de subagente: LOCAL ONLY, nunca teve upstream
    git checkout -qb worktree-agent-conteudo main
    echo conteudo > conteudo.txt; git add .; git commit -qm "obra do subagente"
    git checkout -q main
    git merge -q --squash worktree-agent-conteudo
    git commit -qm "obra do subagente, squash (#998)"
    git push -q origin main

    # o contraste, na MESMA execucao: commit que nao esta na main por caminho nenhum
    git checkout -qb worktree-agent-sem-merge main
    echo "nunca mesclado" > sem-merge.txt; git add .; git commit -qm "trabalho solto"
    git checkout -q main
  )
}
montar_squash_sem_upstream

tem "conteudo squashado sem upstream vira removivel"       "$(classe worktree-agent-conteudo)"  "mergeada-por-conteudo"
tem "e o commit solto, na MESMA execucao, continua viva"    "$(classe worktree-agent-sem-merge)" "viva"

echo
echo "== 16. MUTACAO da secao 15: sabotar a comparacao de conteudo (Issue #82) =="
# Se a branch squash-sem-upstream sobrevive por acaso e nao pela trava de
# deteccao de conteudo, este bloco passa verde e a bateria inteira nao vale nada.
# Ele sabota a funcao mergeadosPorConteudo e exige que o caso 1 da secao 15 FALHE.
montar_squash_sem_upstream
cp "$LB" "$SBP/original4.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8');
  const alvo = \"resultado[b.nome] = diff.status === 0;\";
  if(!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(alvo, \"resultado[b.nome] = false;\"));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  tem "com a deteccao sabotada, worktree-agent-conteudo volta a ser viva (prova que a deteccao era a trava)" "$(classe worktree-agent-conteudo)" "viva"
fi
cp "$SBP/original4.cjs" "$LB"
montar_squash_sem_upstream
nao_tem "e o script foi restaurado (worktree-agent-conteudo volta a ser mergeada-por-conteudo)" "$(classe worktree-agent-conteudo)" "viva"

echo
echo "== 17. ls-remote confirma remota sumiu (Issue #...): branch fica sumiu-* =="
# Cenario: o --prune fez o local perceber que a remota sumiu, e ls-remote confirma
# que nao existe. A branch deve ficar em sumiu-mergeada ou sumiu-divergente, conforme
# esteja ou nao mergeada.
montar
(
  cd "$SBP/local"
  git checkout -qb para-apagar
  echo x > x.txt; git add .; git commit -qm x
  git push -q -u origin para-apagar
  git checkout -q main
)
# Simula que alguem apagou a remota
git -C "$SBP/remoto" update-ref -d refs/heads/para-apagar
# Agora --prune percebe que sumiu
git -C "$SBP/local" fetch -q --prune
classe_remota() { roda --sem-fetch --json | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const b=JSON.parse(d).refs.find(x=>x.nome===process.argv[1]);console.log(b?b.classe:'(ausente)')})" "$1"; }
tem "com remota apagada, branch divergente fica sumiu-divergente" "$(classe_remota para-apagar)" "sumiu-divergente"

echo
echo "== 18. ls-remote ve remota viva: branch reclassificada de sumiu para viva =="
# Cenario: o --prune diz gone, mas na verdade a remota ainda existe (descincronizacao
# de rede, falha anterior de fetch, etc). ls-remote pergunta de verdade e descobre que
# a remota ainda esta la. A branch volta a ser 'viva'.
#
# Simulacao: criar uma branch, fazer fetch com --prune, depois RECRIAR a remota sem
# fazer fetch de novo. Agora o --prune local acha que sumiu, mas ela existe.
montar
(
  cd "$SBP/local"
  git checkout -qb falso-gone
  echo y > y.txt; git add .; git commit -qm y
  git push -q -u origin falso-gone
  git checkout -q main
)
# Prune faz o local perceber que (fingimos que) sumiu
git -C "$SBP/remoto" update-ref -d refs/heads/falso-gone
git -C "$SBP/local" fetch -q --prune
# Agora RECRIAR a remota — simula que ela nao sumiu de verdade
git -C "$SBP/remoto" update-ref refs/heads/falso-gone "$(git -C "$SBP/local" rev-parse falso-gone)"
# Sem fazer fetch de novo, o local acha que gone, mas ls-remote ve que existe
tem "com gone local mas remota viva, branch volta a ser viva" "$(classe_remota falso-gone)" "viva"

echo
echo "== 19. MUTACAO: sabotar a confirmacao por ls-remote =="
# Se a branch com gone local mas remota viva sobrevive por acaso e nao pela checagem
# de ls-remote, este bloco passa verde sem provar nada. Aqui a checagem e removida
# e a branch TEM que voltar a ser classificada como sumiu (o comportamento antigo).
montar
(
  cd "$SBP/local"
  git checkout -qb falso-gone-mutacao
  echo yy > yy.txt; git add .; git commit -qm yy
  git push -q -u origin falso-gone-mutacao
  git checkout -q main
)
git -C "$SBP/remoto" update-ref -d refs/heads/falso-gone-mutacao
git -C "$SBP/local" fetch -q --prune
git -C "$SBP/remoto" update-ref refs/heads/falso-gone-mutacao "$(git -C "$SBP/local" rev-parse falso-gone-mutacao)"
cp "$LB" "$SBP/original5.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8');
  const alvo = \"remotoConfirmado[b.nome] === false) {\";
  if(!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(alvo, \"remotoConfirmado[b.nome] === true) {\"));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  tem "com a checagem sabotada, falso-gone volta a ser sumiu (prova que a checagem era a trava)" "$(classe_remota falso-gone-mutacao)" "sumiu-divergente"
fi
cp "$SBP/original5.cjs" "$LB"
montar
(
  cd "$SBP/local"
  git checkout -qb falso-gone-restaurado
  echo yr > yr.txt; git add .; git commit -qm yr
  git push -q -u origin falso-gone-restaurado
  git checkout -q main
)
git -C "$SBP/remoto" update-ref -d refs/heads/falso-gone-restaurado
git -C "$SBP/local" fetch -q --prune
git -C "$SBP/remoto" update-ref refs/heads/falso-gone-restaurado "$(git -C "$SBP/local" rev-parse falso-gone-restaurado)"
nao_tem "e o script foi restaurado (falso-gone volta a ser viva)" "$(classe_remota falso-gone-restaurado)" "sumiu-divergente"

echo
echo "== 20a. --confirmo: --remover --forcar exige a frase derivada dos alvos =="
# T2 do design D3: --forcar so atropela (-D) com a frase EXATA, derivada dos
# alvos que precisam de forca (precisamForca), nomes em ordem alfabetica,
# separados por virgula sem espaco.
montar
igual20() { if [ "$1" = "$2" ]; then ok=$((ok+1)); echo "  ok   $3"; else falhou=$((falhou+1)); echo "  FALHA $3 ($1 != $2)"; fi; }

S20a_sem="$(roda --sem-fetch --remover --forcar)"
tem     "sem --confirmo, sai com a frase esperada"        "$S20a_sem" "CONFIRMO apagar branches squashed"
nao_tem "e nao remove nada"                                "$S20a_sem" "ok      squashed"
tem     "squashed sobrevive sem a confirmacao"             "$(git -C "$SBP/local" branch --list squashed)" "squashed"
roda --sem-fetch --remover --forcar > /dev/null
igual20 "$?" "2" "exit 2 sem --confirmo"

S20a_outro="$(roda --sem-fetch --remover --forcar --confirmo "CONFIRMO apagar branches outro-nome")"
tem     "com frase citando outro nome, sai com a frase esperada de novo" "$S20a_outro" "CONFIRMO apagar branches squashed"
nao_tem "e continua sem remover"                                         "$S20a_outro" "ok      squashed"
roda --sem-fetch --remover --forcar --confirmo "CONFIRMO apagar branches outro-nome" > /dev/null
igual20 "$?" "2" "exit 2 com frase de outro nome"

S20a_certo="$(roda --sem-fetch --remover --forcar --confirmo "CONFIRMO apagar branches squashed")"
tem     "com a frase exata, remove de verdade"            "$S20a_certo" "ok      squashed"
nao_tem "squashed saiu do repo"                            "$(git -C "$SBP/local" branch)" "squashed"

echo
echo "== 20b. --confirmo nao e exigido sem --forcar, nem com --forcar sem alvo que precise dele =="
montar
S20b="$(roda --sem-fetch --remover)"
tem     "--remover sem --forcar continua igual (resolvida-local sai sem --confirmo)" "$S20b" "ok      resolvida"

echo
echo "== 20c. MUTACAO (T2): sabotar a comparacao da frase de --confirmo =="
# Se `frase !== esperada` virar `false`, o -D atropela SEM confirmacao — o caso
# 20a ("sem --confirmo, sai com a frase esperada" / nao remove) tem que FALHAR.
montar
cp "$LB" "$SBP/original6.cjs"
node -e "
  const fs=require('fs'), p=process.argv[1];
  const s=fs.readFileSync(p,'utf8');
  const alvo = 'if (frase !== esperada) {';
  if(!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA: alvo ausente'); process.exit(1); }
  fs.writeFileSync(p, s.replace(alvo, 'if (false) {'));
" "$LB"
if [ $? -ne 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"; else
  S20c="$(roda --sem-fetch --remover --forcar)"
  tem "com a comparacao sabotada, squashed morre sem --confirmo (prova que a comparacao era a trava)" "$S20c" "ok      squashed"
fi
cp "$SBP/original6.cjs" "$LB"
montar
S20c_restaurado="$(roda --sem-fetch --remover --forcar)"
tem "e o script foi restaurado (exige --confirmo de novo)" "$S20c_restaurado" "CONFIRMO apagar branches squashed"

echo
echo "== varredura de worktree temporario vazado =="
# Em 2026-09-08 havia 169 worktrees registrados em C:/tmp/worktree-*, 157 com o
# nome deste script, ~60 MB. A remocao no fim do laco existia e funcionava; o que
# faltava era ela rodar quando o processo morre no MEIO — e aí nenhum `finally`
# salva, porque o processo nao desempilha. So a rodada seguinte pode limpar.
#
# Quatro casos, e o terceiro e o que impede a varredura de virar "apaga tudo".
SBV="$(novo_sandbox)"
git init -q "$SBV/repo"
(
  cd "$SBV/repo"
  git config user.email t@t; git config user.name t
  echo a > a.txt; git add .; git commit -qm base
)

# (1) um temporario com o nome DESTE script, fora do repo
VAZADO="$SBV/worktree-alguma-branch-1788888888888"
git -C "$SBV/repo" worktree add -q --detach "$VAZADO" HEAD 2>/dev/null
# (2) um worktree de trabalho, fora do repo, SEM timestamp no nome
LEGITIMO="$SBV/agent-abc123"
git -C "$SBV/repo" worktree add -q --detach "$LEGITIMO" HEAD 2>/dev/null
# (3) um temporario de OUTRO dono (a ponte-codex), que nao casa o padrao
ALHEIO="$SBV/piloto-validacao-final-1788888888888"
git -C "$SBV/repo" worktree add -q --detach "$ALHEIO" HEAD 2>/dev/null
# (4) um temporario de DOIS niveis (Issue #287): antes do conserto,
# caminhoTemp('codex/fix-malformed-json') gerava exatamente este formato
VAZADO_DOIS_NIVEIS="$SBV/worktree-codex/fix-malformed-json-1788888888888"
git -C "$SBV/repo" worktree add -q --detach "$VAZADO_DOIS_NIVEIS" HEAD 2>/dev/null

antes=$(git -C "$SBV/repo" worktree list | wc -l)

# `require` do node nao entende caminho MSYS (/c/...). cygpath -m devolve C:/...
SRCW="$(cygpath -m "$SRC" 2>/dev/null || printf '%s' "$SRC")"
SBVW="$(cygpath -m "$SBV" 2>/dev/null || printf '%s' "$SBV")"
CLAUDE_PROJECT_DIR="$SBVW/repo" node -e "
const { varrerTemporariosVazados } = require('$SRCW/scripts/limpar-branches.cjs');
const r = varrerTemporariosVazados();
console.log(JSON.stringify({ removidos: r.removidos.length, falharam: r.falharam.length }));
" > "$SBV/saida.json" 2>"$SBV/erro.txt"

depois=$(git -C "$SBV/repo" worktree list | wc -l)
removidos=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$SBVW/saida.json','utf8')).removidos)}catch(e){console.log('erro')}")

# caminhoTemp precisa gerar um nome de UM nivel so, mesmo para branch com barra
# (Issue #287: 'codex/fix-malformed-json' virava dois niveis e escapava da
# varredura acima). Testa a funcao diretamente -- e o unico jeito de cravar
# a mutante em caminhoTemp, ja que a varredura acima nao passa por ela (usa
# caminhos ja registrados a mao).
temp_gerado=$(CLAUDE_PROJECT_DIR="$SBVW/repo" node -e "
const { caminhoTemp } = require('$SRCW/scripts/limpar-branches.cjs');
console.log(caminhoTemp('codex/fix-malformed-json'));
")
case "$temp_gerado" in
  */worktree-codex-fix-malformed-json-*) ok=$((ok+1)); echo "  ok    caminhoTemp('codex/fix-malformed-json') e de um nivel so ($temp_gerado)" ;;
  *) falhou=$((falhou+1)); echo "  FALHA caminhoTemp gerou dois niveis: $temp_gerado" ;;
esac

if [ "$removidos" = "2" ]; then ok=$((ok+1)); echo "  ok   varre exatamente 2 (um nivel e dois niveis)"; else falhou=$((falhou+1)); echo "  FALHA varreu '$removidos', esperava 2 -- $(cat "$SBV/erro.txt" | head -3)"; fi
if [ "$antes" = "5" ] && [ "$depois" = "3" ]; then ok=$((ok+1)); echo "  ok   o registro sai da lista (5 -> 3)"; else falhou=$((falhou+1)); echo "  FALHA lista foi $antes -> $depois, esperava 5 -> 3"; fi
if [ -d "$LEGITIMO" ]; then ok=$((ok+1)); echo "  ok    worktree de trabalho sem timestamp NAO e tocado"; else falhou=$((falhou+1)); echo "  FALHA varredura comeu o worktree de trabalho"; fi
if [ -d "$ALHEIO" ]; then ok=$((ok+1)); echo "  ok    temporario de OUTRO dono NAO e tocado"; else falhou=$((falhou+1)); echo "  FALHA varredura comeu temporario alheio"; fi
if [ ! -d "$VAZADO" ]; then ok=$((ok+1)); echo "  ok    o vazado de um nivel sumiu do disco"; else falhou=$((falhou+1)); echo "  FALHA o vazado de um nivel continua no disco"; fi
if [ ! -d "$VAZADO_DOIS_NIVEIS" ]; then ok=$((ok+1)); echo "  ok    o vazado de dois niveis sumiu do disco"; else falhou=$((falhou+1)); echo "  FALHA o vazado de dois niveis continua no disco"; fi

git -C "$SBV/repo" worktree remove --force "$LEGITIMO" >/dev/null 2>&1
git -C "$SBV/repo" worktree remove --force "$ALHEIO" >/dev/null 2>&1
rm -rf "$SBV"

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" -eq 0 ]
