#!/bin/bash
# Bateria do scripts/conferir-versao.cjs. Monta repositorios git de verdade, com
# historico de bump de verdade, e confere a CONTAGEM e o exit code.
#
# O que esta bateria precisa provar:
#   1. que a contagem de commits desde o bump esta CERTA — nao so que saiu um
#      numero. A primeira versao do script usava a pickaxe `-S` e devolveu 271
#      em vez de 18: numero plausivel, commit errado. Caso `-S` vs `-G` abaixo.
#   2. que o teto decide o exit code nas duas direcoes;
#   3. que o que nao da para medir NAO trava (falha aberta).

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECADOR="$SRC/scripts/conferir-versao.cjs"
# Caminho NATIVO, nao o /tmp/... do Git Bash: o Node no Windows nao resolve
# caminho MSYS, o git falha e o checador cai no ramo "nao da para medir" — a
# bateria passaria verde testando o fallback, nunca o mecanismo.
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT
echo "(caixa de areia: $RAIZ)"

ok=0; falhou=0

# Monta um repo com o layout do plugin e um historico de bumps de verdade.
# $1 = pasta, $2 = quantos commits DEPOIS do ultimo bump
montar() {
  local R="$1" depois="$2" i
  mkdir -p "$R/.claude-plugin" "$R/scripts"
  git init -q "$R"
  git -C "$R" config user.email t@t; git -C "$R" config user.name t
  git -C "$R" config commit.gpgsign false
  cp "$CHECADOR" "$R/scripts/conferir-versao.cjs"
  mkdir -p "$R/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$R/hooks/lib/"
  git -C "$R" add scripts; git -C "$R" commit -qm "andaime"

  # Tres bumps, para o script ter que achar o ULTIMO e nao o primeiro. O commit
  # de trabalho vem ANTES do bump — que e a ordem real (trabalha-se, depois
  # solta a versao) e que deixa o ultimo bump como o ultimo commit do andaime.
  # Na primeira versao deste arquivo o trabalho vinha DEPOIS, sobrava 1 commit
  # apos o bump final, e tres assercoes falhavam por off-by-one MEU — o script
  # estava certo. Andaime errado reprova entrega correta.
  for v in 0.1.0 0.2.0 0.3.0; do
    echo "$v" > "$R/trabalho-$v.txt"
    git -C "$R" add "trabalho-$v.txt"; git -C "$R" commit -qm "trabalho antes de $v"
    printf '{\n  "name": "p",\n  "version": "%s"\n}\n' "$v" > "$R/.claude-plugin/plugin.json"
    git -C "$R" add .claude-plugin/plugin.json
    git -C "$R" commit -qm "Versao $v"
  done

  # o ultimo bump ja passou; agora os commits que o script tem que contar
  for ((i=1; i<=depois; i++)); do
    echo "$i" > "$R/depois-$i.txt"
    git -C "$R" add "depois-$i.txt"; git -C "$R" commit -qm "entrega $i"
  done
}

# Monta um repo em que o bump chega na base POR MERGE, que e como ele chega de
# verdade: trabalha-se numa branch de fluxo, o bump e o ultimo commit dela, e o
# PR e mesclado. O commit do bump fica sendo SEGUNDO pai do merge, fora da linha
# de primeiro pai da base.
#
# Sem ancora, `--first-parent` pula o bump e conta o MERGE no lugar dele — e o
# merge nao e acumulo desde o bump, e a entrega do bump. O erro era de exatamente
# 1, em todo fluxo, sempre, porque todo bump chega assim.
# $1 = pasta, $2 = quantos commits de trabalho DEPOIS do merge
montar_bump_por_merge() {
  local R="$1" depois="$2" i
  mkdir -p "$R/.claude-plugin" "$R/scripts"
  git init -q "$R"
  git -C "$R" config user.email t@t; git -C "$R" config user.name t
  git -C "$R" config commit.gpgsign false
  cp "$CHECADOR" "$R/scripts/conferir-versao.cjs"
  mkdir -p "$R/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$R/hooks/lib/"
  printf '{\n  "name": "p",\n  "version": "0.1.0"\n}\n' > "$R/.claude-plugin/plugin.json"
  git -C "$R" add scripts .claude-plugin; git -C "$R" commit -qm "andaime com Versao 0.1.0"

  # branch de fluxo: trabalho + bump no fim dela
  git -C "$R" checkout -q -b fluxo/teste
  echo trabalho > "$R/trabalho.txt"
  git -C "$R" add trabalho.txt; git -C "$R" commit -qm "trabalho do fluxo"
  printf '{\n  "name": "p",\n  "version": "0.2.0"\n}\n' > "$R/.claude-plugin/plugin.json"
  git -C "$R" add .claude-plugin/plugin.json; git -C "$R" commit -qm "Versao 0.2.0"

  # merge sem fast-forward: o bump vira segundo pai
  git -C "$R" checkout -q -
  git -C "$R" merge -q --no-ff -m "Merge do fluxo/teste" fluxo/teste

  for ((i=1; i<=depois; i++)); do
    echo "$i" > "$R/depois-$i.txt"
    git -C "$R" add "depois-$i.txt"; git -C "$R" commit -qm "entrega $i"
  done
}

# Monta um par de repositorios para testar a comparacao com `origin/main`: um
# "remoto" com o manifesto na versao $2, e um local com `origin` apontando pra
# ele (fetch ja feito, entao `origin/main` resolve) e o manifesto na versao $3.
# $1 = pasta base, $2 = versao do remoto (main), $3 = versao do local
montar_com_origin() {
  local BASE="$1" ver_remota="$2" ver_local="$3"
  local REMOTO="$BASE-remoto" LOCAL="$BASE"

  mkdir -p "$REMOTO/.claude-plugin"
  git init -q "$REMOTO"
  # symbolic-ref ANTES do primeiro commit: forca o nome "main" independente do
  # `init.defaultBranch` desta maquina, sem o qual `origin/main` nao existiria.
  git -C "$REMOTO" symbolic-ref HEAD refs/heads/main
  git -C "$REMOTO" config user.email t@t; git -C "$REMOTO" config user.name t
  git -C "$REMOTO" config commit.gpgsign false
  printf '{\n  "name": "p",\n  "version": "%s"\n}\n' "$ver_remota" > "$REMOTO/.claude-plugin/plugin.json"
  git -C "$REMOTO" add .claude-plugin; git -C "$REMOTO" commit -qm "Versao $ver_remota"

  mkdir -p "$LOCAL/.claude-plugin" "$LOCAL/scripts"
  git init -q "$LOCAL"
  git -C "$LOCAL" config user.email t@t; git -C "$LOCAL" config user.name t
  git -C "$LOCAL" config commit.gpgsign false
  cp "$CHECADOR" "$LOCAL/scripts/conferir-versao.cjs"
  mkdir -p "$LOCAL/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$LOCAL/hooks/lib/"
  git -C "$LOCAL" add scripts; git -C "$LOCAL" commit -qm "andaime"
  printf '{\n  "name": "p",\n  "version": "%s"\n}\n' "$ver_local" > "$LOCAL/.claude-plugin/plugin.json"
  git -C "$LOCAL" add .claude-plugin/plugin.json
  git -C "$LOCAL" commit -qm "Versao $ver_local"

  git -C "$LOCAL" remote add origin "$REMOTO"
  git -C "$LOCAL" fetch -q origin
}

# $1 nome, $2 exit esperado, $3 contagem esperada (ou "-"), $4 script dir (se comecar com /), $5... args
checa() {
  local nome="$1" esp_exit="$2" esp_n="$3"; shift 3
  local script_dir="" saida n rc

  # Se o primeiro argumento é um caminho absoluto que não é um arquivo, é o diretório
  if [ -d "$1" ]; then
    script_dir="$1"; shift
  fi

  local saida n rc
  if [ -z "$script_dir" ]; then
    saida=$(node "$@" --json 2>&1); rc=$?
  else
    saida=$(cd "$script_dir" && node "$@" --json 2>&1); rc=$?
  fi
  n=$(printf '%s' "$saida" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const o=JSON.parse(s);console.log(o.medivel?o.commits:"-")}catch{console.log("?")}})')
  local bom=1
  [ "$rc" = "$esp_exit" ] || bom=0
  [ "$esp_n" = "-" ] || [ "$n" = "$esp_n" ] || bom=0
  if [ "$bom" = 1 ]; then
    ok=$((ok+1)); echo "  ok   $nome (exit $rc, commits=$n)"
  else
    falhou=$((falhou+1))
    echo "  FALHA $nome: esperava exit $esp_exit / commits=$esp_n, veio exit $rc / commits=$n"
    printf '%s\n' "$saida" | sed 's/^/         /' | head -6
  fi
}

R7="$RAIZ/sete";  montar "$R7" 7
R2="$RAIZ/dois";  montar "$R2" 2
R0="$RAIZ/zero";  montar "$R0" 0

echo
echo "== a contagem tem que estar CERTA, nao so plausivel =="
# O andaime deixa 3 bumps + 3 commits de trabalho entre eles. Contar do ULTIMO
# bump da exatamente `depois`; contar de qualquer outro lugar da mais.
# Passa o diretório como primeiro argumento para mudar o cwd antes de rodar
checa "7 commits depois do ultimo bump conta 7"   2 7 "$R7" "scripts/conferir-versao.cjs"
checa "2 commits depois do ultimo bump conta 2"   0 2 "$R2" "scripts/conferir-versao.cjs"
checa "0 commits depois do ultimo bump conta 0"   0 0 "$R0" "scripts/conferir-versao.cjs"

echo
echo "== -S vs -G: o defeito da primeira versao =="
# Com `-S"version"` a pickaxe nao ve o bump (a contagem da string nao muda) e
# cai no commit do andaime, contando TODOS os 6 commits intermediarios + os 2.
# Este caso e o que separa o mecanismo certo do numero plausivel.
esperado=2
real=$(cd "$R2" && node "scripts/conferir-versao.cjs" --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{console.log(JSON.parse(s).commits)})')
if [ "$real" = "$esperado" ]; then
  ok=$((ok+1)); echo "  ok   conta do ULTIMO bump, nao do primeiro commit do manifesto ($real)"
else
  falhou=$((falhou+1)); echo "  FALHA contou $real onde o ultimo bump deixa $esperado — pickaxe achando o commit errado"
fi

echo
echo "== bump que chegou por merge: o merge nao e acumulo, e a entrega =="
# Achado em 14/09/2026, fechando este proprio fluxo: 5 commits de trabalho e o
# checador dizia 6. O sexto era o commit de merge do PR anterior, aquele que
# ENTREGOU o bump. Todo bump chega assim, entao o teto efetivo era o declarado
# menos um, para sempre.
RM0="$RAIZ/merge-zero"; montar_bump_por_merge "$RM0" 0
RM3="$RAIZ/merge-tres"; montar_bump_por_merge "$RM3" 3
checa "logo apos o merge do bump conta 0, nao 1"  0 0 "$RM0" "scripts/conferir-versao.cjs"
checa "3 commits apos o merge do bump conta 3"    0 3 "$RM3" "scripts/conferir-versao.cjs"
# E o caso simetrico continua valendo: bump commitado DIRETO na linha (sem
# merge) tem de contar do proprio bump, nao do commit seguinte — a ancora nao
# pode passar a subtrair um de todo mundo.
checa "bump direto na linha continua contando do bump" 0 2 "$R2" "scripts/conferir-versao.cjs"

echo
echo "== o teto decide, nas duas direcoes =="
checa "teto 8 com 7 commits: passa"               0 7 "$R7" "scripts/conferir-versao.cjs" --teto 8
checa "teto 7 com 7 commits: recusa (>=)"         2 7 "$R7" "scripts/conferir-versao.cjs" --teto 7
checa "teto 1 com 2 commits: recusa"              2 2 "$R2" "scripts/conferir-versao.cjs" --teto 1
checa "teto 1 com 0 commits: passa"               0 0 "$R0" "scripts/conferir-versao.cjs" --teto 1

echo
echo "== --base aponta para outro commit =="
checa "--base no proprio bump conta 0"            0 0 "$R7" "scripts/conferir-versao.cjs" --base HEAD~7

echo
echo "== script copiado para pasta sem git mede o repositorio do cwd =="
# Cria uma pasta temporária SEM .git, fora do repositório
FORA="$RAIZ/script-fora"; mkdir -p "$FORA/scripts"
cp "$CHECADOR" "$FORA/scripts/conferir-versao.cjs"
mkdir -p "$FORA/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$FORA/hooks/lib/"

# Monta um repositório de plugin de fixture DENTRO de uma pasta fora do git
FIXTURE="$RAIZ/fixture-plugin"; montar "$FIXTURE" 3

# Roda o script COPIADO com o cwd no repositório de fixture
saida_fora=$(cd "$FIXTURE" && node "$FORA/scripts/conferir-versao.cjs" --json 2>&1); rc_fora=$?
n_fora=$(printf '%s' "$saida_fora" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const o=JSON.parse(s);console.log(o.medivel?o.commits:"-")}catch{console.log("?")}})')

# Roda o script ORIGINAL de dentro do repositório de fixture
saida_orig=$(cd "$FIXTURE" && node "$FIXTURE/scripts/conferir-versao.cjs" --json 2>&1); rc_orig=$?
n_orig=$(printf '%s' "$saida_orig" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const o=JSON.parse(s);console.log(o.medivel?o.commits:"-")}catch{console.log("?")}})')

# Afirma que exit e contagem são os mesmos
if [ "$rc_fora" = "$rc_orig" ] && [ "$n_fora" = "$n_orig" ]; then
  ok=$((ok+1)); echo "  ok   script copiado mede cwd ($n_fora commits), mesmo que rodado de dentro (exit $rc_orig)"
else
  falhou=$((falhou+1))
  echo "  FALHA script copiado: exit=$rc_fora/commits=$n_fora, esperado exit=$rc_orig/commits=$n_orig"
  printf '%s\n' "$saida_fora" | sed 's/^/         /' | head -3
fi

echo
echo "== repositorio git SEM .claude-plugin/plugin.json NAO e plugin =="
NPP="$RAIZ/nao-e-plugin"
mkdir -p "$NPP/scripts"
git init -q "$NPP"; git -C "$NPP" config user.email t@t; git -C "$NPP" config user.name t
git -C "$NPP" config commit.gpgsign false
cp "$CHECADOR" "$NPP/scripts/conferir-versao.cjs"
mkdir -p "$NPP/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$NPP/hooks/lib/"
echo x > "$NPP/a.txt"; git -C "$NPP" add .; git -C "$NPP" commit -qm "repo sem plugin"
saida=$(cd "$NPP" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nao e um plugin"; then
  ok=$((ok+1)); echo "  ok   repositorio sem plugin sai 0 e diz que nao e plugin"
else
  falhou=$((falhou+1)); echo "  FALHA repositorio sem plugin: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== pasta fora de qualquer repositorio git =="
PURO="$RAIZ/puro"; mkdir -p "$PURO/scripts"
cp "$CHECADOR" "$PURO/scripts/conferir-versao.cjs"
mkdir -p "$PURO/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$PURO/hooks/lib/"
saida=$(cd "$PURO" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nao e repositorio git"; then
  ok=$((ok+1)); echo "  ok   pasta sem git sai 0 e diz que nao e repositorio"
else
  falhou=$((falhou+1)); echo "  FALHA pasta sem git: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

RM="$RAIZ/manifesto-ruim"; montar "$RM" 9
printf 'isto nao e json\n' > "$RM/.claude-plugin/plugin.json"
saida=$(cd "$RM" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if [ "$rc" = 4 ] && printf '%s' "$saida" | grep -qF "nao deu para medir"; then
  ok=$((ok+1)); echo "  ok   manifesto ilegivel sai 4"
else
  falhou=$((falhou+1)); echo "  FALHA manifesto ilegivel sai 4: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

SB="$RAIZ/sem-bump"
mkdir -p "$SB/.claude-plugin" "$SB/scripts"
git init -q "$SB"; git -C "$SB" config user.email t@t; git -C "$SB" config user.name t
git -C "$SB" config commit.gpgsign false
cp "$CHECADOR" "$SB/scripts/conferir-versao.cjs"
mkdir -p "$SB/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SB/hooks/lib/"
echo x > "$SB/a.txt"; git -C "$SB" add .; git -C "$SB" commit -qm "sem manifesto nenhum"
printf '{"name":"p","version":"0.1.0"}\n' > "$SB/.claude-plugin/plugin.json"
saida=$(cd "$SB" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  ok=$((ok+1)); echo "  ok   manifesto nao commitado sai 0 (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA manifesto nao commitado: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== a mensagem de recusa ensina o conserto =="
saida=$(cd "$R7" && node "scripts/conferir-versao.cjs" 2>&1)
for termo in "plugins/cache" "claude plugin marketplace update" "janela NOVA" "--teto"; do
  if printf '%s' "$saida" | grep -qF -- "$termo"; then
    ok=$((ok+1)); echo "  ok   recusa cita '$termo'"
  else
    falhou=$((falhou+1)); echo "  FALHA recusa nao cita '$termo'"
  fi
done

echo
echo "== comparacao da versao declarada com a de origin/main =="
# --teto 999 de proposito nos tres: prova que a recusa/aprovacao veio da
# COMPARACAO DE NUMERO, nunca do teto de commits.

V_IGUAL="$RAIZ/versao-igual";  montar_com_origin "$V_IGUAL" "1.3.0" "1.3.0"
V_MENOR="$RAIZ/versao-menor";  montar_com_origin "$V_MENOR" "1.3.0" "0.9.0"
V_MAIOR="$RAIZ/versao-maior";  montar_com_origin "$V_MAIOR" "1.3.0" "1.4.0"

# Confere que a fixture TEM origin/main antes de asserir qualquer coisa — senao
# o caso mediria o ramo "nao comparou" (D5) e passaria verde sem testar nada.
for d in "$V_IGUAL" "$V_MENOR" "$V_MAIOR"; do
  if ! (cd "$d" && git rev-parse origin/main >/dev/null 2>&1); then
    falhou=$((falhou+1))
    echo "  FALHA fixture $d: origin/main nao resolve — o caso nao testaria a comparacao"
  fi
done

saida=$(cd "$V_IGUAL" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "1.3.0"; then
  ok=$((ok+1)); echo "  ok   versao igual a da main recusa (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA versao igual a da main recusa: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

saida=$(cd "$V_MENOR" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "0.9.0" && printf '%s' "$saida" | grep -qF "1.3.0"; then
  ok=$((ok+1)); echo "  ok   versao menor que a da main recusa (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA versao menor que a da main recusa: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

saida=$(cd "$V_MAIOR" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  ok=$((ok+1)); echo "  ok   versao maior que a da main passa (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA versao maior que a da main passa: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== bump PENDENTE desarma o teto; sem bump pendente ele continua mordendo =="
# Achado fechando o fluxo da portaria, em 14/09/2026. O teto recusou um `fechar`
# com "5 commits desde o bump, e o teto e 5" — e os cinco eram o merge da main, um
# conserto de README, a rodada de revisar, um portao novo e uma emenda de plano,
# TODOS destinados a 1.14.0, que ainda nao estava na main.
#
# A pergunta que o script faz esta na propria mensagem de recusa: "o trabalho que
# esta aqui vai chegar na maquina de alguem?". Se a versao declarada ja SUPERA a
# de origin/main, existe bump nao publicado e todo o trabalho desta branch sai
# sob ele — nada represado, que e a unica coisa que o teto impede. Sem isso o
# teto mordia todo fluxo com rodada de revisao DEPOIS do bump, e o proprio bump
# nao tinha como absorver os commits que ele mesmo provocou.
#
# Os dois casos andam em par de proposito: o primeiro so vale como prova porque
# o segundo mostra que o teto NAO foi afrouxado — ele continua recusando quando
# versao local e remota empatam, que e o caso para o qual ele foi feito.
PEND="$RAIZ/bump-pendente";  montar_com_origin "$PEND" "1.3.0" "1.4.0"
EMPAT="$RAIZ/sem-bump";      montar_com_origin "$EMPAT" "1.3.0" "1.3.0"
for d in "$PEND" "$EMPAT"; do
  for i in 1 2 3 4 5 6; do
    echo "$i" > "$d/depois-$i.txt"
    git -C "$d" add "depois-$i.txt"; git -C "$d" commit -qm "conserto $i do revisar"
  done
done

saida=$(cd "$PEND" && node "scripts/conferir-versao.cjs" --teto 5 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nao se aplica"; then
  ok=$((ok+1)); echo "  ok   6 commits acima do teto passam quando ha bump pendente (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA bump pendente devia desarmar o teto: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

saida=$(cd "$EMPAT" && node "scripts/conferir-versao.cjs" --teto 5 2>&1); rc=$?
if [ "$rc" = 2 ]; then
  ok=$((ok+1)); echo "  ok   sem bump pendente, o teto continua recusando (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA sem bump pendente o teto tinha de recusar: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# E onde NAO da para comparar (fixture sem remoto), o teto volta a morder: erra
# para o lado de recusar, nunca para o de deixar passar.
saida=$(cd "$R7" && node "scripts/conferir-versao.cjs" --teto 7 2>&1); rc=$?
if [ "$rc" = 2 ]; then
  ok=$((ok+1)); echo "  ok   sem origin/main resolvivel, o teto morde igual (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA sem comparacao possivel o teto tinha de morder: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
# Parado NA main, em sincronia: empatar com origin/main e o estado CORRETO de
# quem acabou de publicar, e o script nao pode acusar. Este caso existe porque o
# falso positivo aconteceu de verdade: minutos depois de a comparacao entrar na
# main, o script parado la acusou "RECUSADO: versao declarada 1.6.0 nao e' maior
# que a de origin/main (1.6.0)" e mandou subir a versao que ACABARA de sair.
# Nenhuma fixture pegava, porque todas as outras montam local e remoto como
# repositorios separados — o local sempre tem commit a frente.
EM_DIA="$RAIZ/em-dia"
EM_DIA_REMOTO="$RAIZ/em-dia-remoto"
mkdir -p "$EM_DIA_REMOTO/.claude-plugin" "$EM_DIA_REMOTO/scripts"
git init -q "$EM_DIA_REMOTO"
git -C "$EM_DIA_REMOTO" symbolic-ref HEAD refs/heads/main
git -C "$EM_DIA_REMOTO" config user.email t@t; git -C "$EM_DIA_REMOTO" config user.name t
git -C "$EM_DIA_REMOTO" config commit.gpgsign false
cp "$CHECADOR" "$EM_DIA_REMOTO/scripts/conferir-versao.cjs"
mkdir -p "$EM_DIA_REMOTO/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$EM_DIA_REMOTO/hooks/lib/"
printf '{\n  "name": "p",\n  "version": "1.6.0"\n}\n' > "$EM_DIA_REMOTO/.claude-plugin/plugin.json"
git -C "$EM_DIA_REMOTO" add scripts hooks .claude-plugin
git -C "$EM_DIA_REMOTO" commit -qm "Versao 1.6.0"
git clone -q "$EM_DIA_REMOTO" "$EM_DIA"

if ! (cd "$EM_DIA" && git rev-parse origin/main >/dev/null 2>&1); then
  falhou=$((falhou+1)); echo "  FALHA fixture em-dia: origin/main nao resolve"
elif [ "$(git -C "$EM_DIA" rev-list --count origin/main..HEAD)" != "0" ]; then
  falhou=$((falhou+1)); echo "  FALHA fixture em-dia: HEAD tem commit a frente, nao mede o caso 'em sincronia'"
else
  saida=$(cd "$EM_DIA" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
  if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nada a lancar daqui"; then
    ok=$((ok+1)); echo "  ok   na main em sincronia nao acusa (exit $rc)"
  else
    falhou=$((falhou+1)); echo "  FALHA na main em sincronia nao acusa: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
  fi
fi

# E o contrario, que e' o que impede o conserto acima de virar buraco: COM
# commit a frente e versao que nao subiu, a recusa tem de continuar.
A_FRENTE="$RAIZ/a-frente"
git clone -q "$EM_DIA_REMOTO" "$A_FRENTE"
git -C "$A_FRENTE" config user.email t@t; git -C "$A_FRENTE" config user.name t
git -C "$A_FRENTE" config commit.gpgsign false
echo trabalho > "$A_FRENTE/novo.txt"
git -C "$A_FRENTE" add novo.txt
git -C "$A_FRENTE" commit -qm "trabalho sem bump"

if [ "$(git -C "$A_FRENTE" rev-list --count origin/main..HEAD)" != "1" ]; then
  falhou=$((falhou+1)); echo "  FALHA fixture a-frente: HEAD nao ficou 1 commit a frente"
else
  saida=$(cd "$A_FRENTE" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
  if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "1.6.0"; then
    ok=$((ok+1)); echo "  ok   com commit a frente e versao parada, recusa continua (exit $rc)"
  else
    falhou=$((falhou+1)); echo "  FALHA com commit a frente e versao parada: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
  fi
fi

echo
echo "== so estado de fluxo mudou: nao ha o que lancar =="
# O commit do `marcar fechar ok` so existe depois do merge e chega num PR proprio
# (PR #286, 2026-09-16). Exigir bump para ele e' exigir release de um arquivo que
# nada executa. A contraprova e' o que impede a isencao de virar buraco: estado
# MAIS qualquer outro arquivo continua recusando.
SO_ESTADO="$RAIZ/so-estado"
git clone -q "$EM_DIA_REMOTO" "$SO_ESTADO"
git -C "$SO_ESTADO" config user.email t@t; git -C "$SO_ESTADO" config user.name t
git -C "$SO_ESTADO" config commit.gpgsign false
mkdir -p "$SO_ESTADO/docs/rainforest/estado"
echo '{"fechar":{"status":"ok"}}' > "$SO_ESTADO/docs/rainforest/estado/fluxo-x.json"
git -C "$SO_ESTADO" add docs; git -C "$SO_ESTADO" commit -qm "estado: fecha fluxo-x"
saida=$(cd "$SO_ESTADO" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nada que o cache execute"; then
  ok=$((ok+1)); echo "  ok   so docs/rainforest/estado/ a frente nao exige bump (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA so estado a frente: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo trabalho > "$SO_ESTADO/scripts/outro.cjs"
git -C "$SO_ESTADO" add scripts; git -C "$SO_ESTADO" commit -qm "estado e codigo juntos"
saida=$(cd "$SO_ESTADO" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "nao e' maior"; then
  ok=$((ok+1)); echo "  ok   estado MAIS codigo continua recusando (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA estado mais codigo: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== livro de repos e relatorio mudaram: o livro e' metodo, entao exige bump =="
# PR #490 (2026-10-10): registrar um repo avaliado custava bump de versao.
# Em 2026-12-06 o livro saiu da lista de registro (D1): o que sobrou no repo chega ao cache.
SO_LIVRO="$RAIZ/so-livro"
git clone -q "$EM_DIA_REMOTO" "$SO_LIVRO"
git -C "$SO_LIVRO" config user.email t@t; git -C "$SO_LIVRO" config user.name t
git -C "$SO_LIVRO" config commit.gpgsign false
mkdir -p "$SO_LIVRO/vigias" "$SO_LIVRO/relatorios"
echo '| `x/y` | 2026-10-10 | fora da ancora | 1 | 2026-10-10 |' > "$SO_LIVRO/vigias/livro-de-repos.md"
echo '# y' > "$SO_LIVRO/relatorios/2026-10-10-y.md"
git -C "$SO_LIVRO" add vigias relatorios; git -C "$SO_LIVRO" commit -qm "livro: y"
saida=$(cd "$SO_LIVRO" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "nao e' maior"; then
  ok=$((ok+1)); echo "  ok   livro e relatorio a frente exigem bump (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA livro e relatorio a frente: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# Arquivo exato, nao a pasta: outro arquivo de vigias/ e' lido pelo vigia.
echo vigia > "$SO_LIVRO/vigias/batedor-repos.md"
git -C "$SO_LIVRO" add vigias; git -C "$SO_LIVRO" commit -qm "livro e vigia juntos"
saida=$(cd "$SO_LIVRO" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "nao e' maior"; then
  ok=$((ok+1)); echo "  ok   livro MAIS outro arquivo de vigias/ continua recusando (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA livro mais vigia: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# So relatorio: o unico registro que nada executa, sem bump.
echo "== so relatorio mudou: nao ha o que lancar =="
SO_REL="$RAIZ/so-relatorio"
git clone -q "$EM_DIA_REMOTO" "$SO_REL"
git -C "$SO_REL" config user.email t@t; git -C "$SO_REL" config user.name t
git -C "$SO_REL" config commit.gpgsign false
mkdir -p "$SO_REL/relatorios"
echo '# x' > "$SO_REL/relatorios/x.md"
git -C "$SO_REL" add relatorios; git -C "$SO_REL" commit -qm "relatorio: x"
saida=$(cd "$SO_REL" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nada que o cache execute"; then
  ok=$((ok+1)); echo "  ok   so relatorio a frente nao exige bump (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA so relatorio a frente: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# Prefixo, nao substring: um arquivo cujo caminho so CONTEM o nome da pasta nao isenta.
SO_ESTADO2="$RAIZ/so-estado-falso"
git clone -q "$EM_DIA_REMOTO" "$SO_ESTADO2"
git -C "$SO_ESTADO2" config user.email t@t; git -C "$SO_ESTADO2" config user.name t
git -C "$SO_ESTADO2" config commit.gpgsign false
mkdir -p "$SO_ESTADO2/hooks/docs/rainforest/estado"
echo x > "$SO_ESTADO2/hooks/docs/rainforest/estado/a.cjs"
git -C "$SO_ESTADO2" add hooks; git -C "$SO_ESTADO2" commit -qm "parece estado"
saida=$(cd "$SO_ESTADO2" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 2 ]; then
  ok=$((ok+1)); echo "  ok   caminho que so contem docs/rainforest/estado/ nao isenta (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA caminho parecido isentou: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== buscarOrigem: fetch origin/main antes de comparar =="
# Monta remoto bare, dois clones, e faz um clone ficar a versao local mais recente
REMOTO_BARE="$RAIZ/remoto.bare"
git init --bare -q "$REMOTO_BARE"
git -C "$REMOTO_BARE" symbolic-ref HEAD refs/heads/main

# Clone 1 inicial
CLONE1="$RAIZ/clone1"
mkdir -p "$CLONE1/.claude-plugin"
git init -q "$CLONE1"
git -C "$CLONE1" symbolic-ref HEAD refs/heads/main
git -C "$CLONE1" config user.email t@t; git -C "$CLONE1" config user.name t
git -C "$CLONE1" config commit.gpgsign false
printf '{\n  "name": "p",\n  "version": "1.2.0"\n}\n' > "$CLONE1/.claude-plugin/plugin.json"
git -C "$CLONE1" add .claude-plugin; git -C "$CLONE1" commit -qm "Versao 1.2.0"
git -C "$CLONE1" remote add origin "$REMOTO_BARE"
git -C "$CLONE1" push -q -u origin main

# Clone 2
CLONE2="$RAIZ/clone2"
git clone -q "$REMOTO_BARE" "$CLONE2"
git -C "$CLONE2" config user.email t@t; git -C "$CLONE2" config user.name t
git -C "$CLONE2" config commit.gpgsign false

# Clone 2 sobe versao para 1.3.0 e faz push
printf '{\n  "name": "p",\n  "version": "1.3.0"\n}\n' > "$CLONE2/.claude-plugin/plugin.json"
git -C "$CLONE2" add .claude-plugin; git -C "$CLONE2" commit -qm "Versao 1.3.0"
git -C "$CLONE2" push -q origin main

# Clone 1a (para caso a): clone fresh, depois reseta ref local para simular atraso
CLONE1A="$RAIZ/clone1a"
git clone -q "$REMOTO_BARE" "$CLONE1A"
git -C "$CLONE1A" config user.email t@t; git -C "$CLONE1A" config user.name t
git -C "$CLONE1A" config commit.gpgsign false
COMMIT_120=$(git -C "$CLONE1A" log --oneline | grep "Versao 1.2.0" | head -1 | cut -d' ' -f1)
git -C "$CLONE1A" update-ref refs/remotes/origin/main "$COMMIT_120"
mkdir -p "$CLONE1A/scripts"
cp "$CHECADOR" "$CLONE1A/scripts/conferir-versao.cjs"
mkdir -p "$CLONE1A/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$CLONE1A/hooks/lib/"
printf '{\n  "name": "p",\n  "version": "1.3.0"\n}\n' > "$CLONE1A/.claude-plugin/plugin.json"
git -C "$CLONE1A" add .claude-plugin .claude-plugin/plugin.json scripts; git -C "$CLONE1A" commit -qm "Versao 1.3.0"

# Clone 1b (para caso b): mesmo setup
CLONE1B="$RAIZ/clone1b"
git clone -q "$REMOTO_BARE" "$CLONE1B"
git -C "$CLONE1B" config user.email t@t; git -C "$CLONE1B" config user.name t
git -C "$CLONE1B" config commit.gpgsign false
COMMIT_120=$(git -C "$CLONE1B" log --oneline | grep "Versao 1.2.0" | head -1 | cut -d' ' -f1)
git -C "$CLONE1B" update-ref refs/remotes/origin/main "$COMMIT_120"
mkdir -p "$CLONE1B/scripts"
cp "$CHECADOR" "$CLONE1B/scripts/conferir-versao.cjs"
mkdir -p "$CLONE1B/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$CLONE1B/hooks/lib/"
printf '{\n  "name": "p",\n  "version": "1.3.0"\n}\n' > "$CLONE1B/.claude-plugin/plugin.json"
git -C "$CLONE1B" add .claude-plugin .claude-plugin/plugin.json scripts; git -C "$CLONE1B" commit -qm "Versao 1.3.0"

# Clone 1c (para caso c): mesmo setup
CLONE1C="$RAIZ/clone1c"
git clone -q "$REMOTO_BARE" "$CLONE1C"
git -C "$CLONE1C" config user.email t@t; git -C "$CLONE1C" config user.name t
git -C "$CLONE1C" config commit.gpgsign false
COMMIT_120=$(git -C "$CLONE1C" log --oneline | grep "Versao 1.2.0" | head -1 | cut -d' ' -f1)
git -C "$CLONE1C" update-ref refs/remotes/origin/main "$COMMIT_120"
mkdir -p "$CLONE1C/scripts"
cp "$CHECADOR" "$CLONE1C/scripts/conferir-versao.cjs"
mkdir -p "$CLONE1C/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$CLONE1C/hooks/lib/"
printf '{\n  "name": "p",\n  "version": "1.3.0"\n}\n' > "$CLONE1C/.claude-plugin/plugin.json"
git -C "$CLONE1C" add .claude-plugin .claude-plugin/plugin.json scripts; git -C "$CLONE1C" commit -qm "Versao 1.3.0"

# Caso (a): fetch automatico detecta que a main remota tambem e 1.3.0, recusa
saida=$(cd "$CLONE1A" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF "nao e' maior que a de origin/main"; then
  ok=$((ok+1)); echo "  ok   (a) fetch busca 1.3.0 do remoto, compara com local 1.3.0, recusa (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA (a) fetch com versao igual no remoto: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# Caso (b): --sem-fetch faz a comparacao com a ref local velha (1.2.0), passa
saida=$(cd "$CLONE1B" && node "scripts/conferir-versao.cjs" --sem-fetch 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  ok=$((ok+1)); echo "  ok   (b) --sem-fetch compara com ref local velha, passa (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA (b) --sem-fetch: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

# Caso (c): remoto inacessivel faz fetch falhar, imprime aviso, segue com ref local
git -C "$CLONE1C" remote set-url origin "/caminho/inexistente"
saida=$(cd "$CLONE1C" && node "scripts/conferir-versao.cjs" 2>&1); rc=$?
if printf '%s' "$saida" | grep -qF "aviso: fetch falhou"; then
  ok=$((ok+1)); echo "  ok   (c) remoto inacessivel imprime aviso (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA (c) remoto inacessivel: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== sem origin/main resolvivel: saida diz que pulou a comparacao =="
# Repositorio sem remoto configurado nao tem origin/main para comparar. O script
# nao bloqueia (exit 0), mas imprime que pulou a comparacao. Este caso NAO e
# sobre teto (o outro "sem origin/main" acima o testa com --teto). Esta e a
# afirmacao de que a falta de remoto devolve SUCESSO COM AVISO, nunca RECUSA.
saida=$(cd "$R0" && node "scripts/conferir-versao.cjs" --teto 999 2>&1); rc=$?
if [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF "nao comparei com origin/main"; then
  ok=$((ok+1)); echo "  ok   (d) sem origin/main sai 0 e cita que pulou (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA (d) sem origin/main: exit $rc"; printf '%s\n' "$saida" | sed 's/^/         /'
fi

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
