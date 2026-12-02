#!/bin/bash
# Bateria do conferir-entrega. Monta um repo git de verdade com worktree de
# verdade e ENCENA cada uma das seis falhas dos dois relatorios, exigindo que
# cada uma reprove. Uso: bash scripts/testa-conferir-entrega.sh
#
# Por que encenar em vez de simular saida: o script existe justamente porque
# relato nao e evidencia. Testa-lo com git falso repetiria o erro que ele
# conserta (regra 12).
#
# Roda contra o .cjs por padrao (o que as regras 11 e 12 chamam) e contra o gemeo
# em Python por escolha:
#   CONFERIR="python scripts/conferir-entrega.py" bash scripts/testa-conferir-entrega.sh
# E isso que prova que o port nao perdeu checagem — mesmo desenho de testa-ideias.sh.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFERIR="${CONFERIR:-node scripts/conferir-entrega.cjs}"
# O comando vem como string com espaco ("node scripts/x.cjs"): parte em palavras
# uma vez aqui, em vez de deixar cada chamada lidar com isso.
read -r -a CONF_CMD <<< "$CONFERIR"
CONF_CMD[1]="$SRC/${CONF_CMD[1]}"
echo "(alvo: ${CONF_CMD[*]})"
RAIZ="$(mktemp -d)"
trap 'rm -rf "$RAIZ"' EXIT

ok=0; falhou=0
esperado() { # nome, exit esperado, comando...
  local nome="$1" esp="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else
    falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"
    echo "$saida" | sed 's/^/         /' | tail -12
  fi
}
contem() { # nome, texto, comando...
  local nome="$1" txt="$2"; shift 2
  if "$@" 2>&1 | grep -qi -- "$txt"; then ok=$((ok+1)); echo "  ok   $nome"
  else falhou=$((falhou+1)); echo "  FALHA $nome: nao achei '$txt' na saida"; fi
}

# ---------------------------------------------------------------- cenario
novo_repo() { # $1 = nome
  local R="$RAIZ/$1"
  git init -q "$R"
  git -C "$R" config user.email t@t; git -C "$R" config user.name t
  git -C "$R" config commit.gpgsign false
  echo v1 > "$R/a.txt"; git -C "$R" add .; git -C "$R" commit -qm base
  echo v1 > "$R/rastreado.txt"; git -C "$R" add .; git -C "$R" commit -qm segundo
  echo "$R"
}

R=$(novo_repo principal)
BASE=$(git -C "$R" rev-parse HEAD)
HEAD_ANTES=$BASE
WT="$RAIZ/wt-bom"
git -C "$R" worktree add -q -b trabalho "$WT" >/dev/null 2>&1
echo novo > "$WT/feito.txt"; git -C "$WT" add .; git -C "$WT" commit -qm "entrega"

echo "== entrega correta =="
esperado "worktree real, base certa, tudo limpo -> aprovado" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"

echo
echo "== as seis falhas dos relatorios =="

# 1 — trabalhou no diretorio principal em vez do worktree
esperado "agente no repo principal (nao e worktree linkado)" 1 \
  "${CONF_CMD[@]}" --worktree "$R" --base "$BASE" --head-antes "$HEAD_ANTES"
contem "  ... e diz que faltou 'worktrees' no git-dir" "worktrees" \
  "${CONF_CMD[@]}" --worktree "$R" --base "$BASE"

# 2 — commit sobre base errada
OUTRA=$(git -C "$R" rev-parse HEAD~1)
WT2="$RAIZ/wt-base-errada"
git -C "$R" worktree add -q -b desviada "$WT2" "$OUTRA" >/dev/null 2>&1
echo x > "$WT2/x.txt"; git -C "$WT2" add .; git -C "$WT2" commit -qm "sobre base velha"
esperado "commit fora da historia da base do briefing" 1 \
  "${CONF_CMD[@]}" --worktree "$WT2" --base "$BASE"
contem "  ... e recusa a auto-absolvicao" "conclusao da janela principal" \
  "${CONF_CMD[@]}" --worktree "$WT2" --base "$BASE"

# 3 — sujeira nao commitada
echo sujo > "$WT/solto.txt"
esperado "entrega com arquivo nao commitado" 1 "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE"
esperado "  ... dispensavel por --permite-sujeira" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --permite-sujeira
rm "$WT/solto.txt"

# 4 — arquivo rastreado apagado (N3)
rm "$WT/rastreado.txt"
esperado "arquivo rastreado apagado como dano colateral" 1 "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE"
contem "  ... nomeando a falha N3" "N3" "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE"
git -C "$WT" checkout -q -- rastreado.txt

# N3 com contagem (plano 9): acima de 5 apagados a falha diz quantos e "e mais N"
apagados_wt() { # $1 = nome, $2 = quantos rastreados apagar; imprime o worktree
  local WT="$RAIZ/wt-$1" R i
  R=$(novo_repo "$1-repo")
  git -C "$R" worktree add -q -b "$1" "$WT" >/dev/null 2>&1
  for i in $(seq 1 "$2"); do echo v > "$WT/rastreado-$i.txt"; done
  git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "rastreados" >/dev/null 2>&1
  for i in $(seq 1 "$2"); do rm "$WT/rastreado-$i.txt"; done
  echo "$WT"
}

WT_AP7=$(apagados_wt apagados-7 7)
BASE_AP7=$(git -C "$WT_AP7" rev-parse HEAD~1)
saida_ap7=$("${CONF_CMD[@]}" --worktree "$WT_AP7" --base "$BASE_AP7" 2>&1); got_ap7=$?
if [ "$got_ap7" = 1 ] && echo "$saida_ap7" | grep -q "7 arquivo(s) RASTREADO" && echo "$saida_ap7" | grep -q "e mais 2"; then
  ok=$((ok+1)); echo "  ok   sete apagados dizem e mais 2"
else
  falhou=$((falhou+1)); echo "  FALHA sete apagados dizem e mais 2: exit $got_ap7"
  echo "$saida_ap7" | sed 's/^/         /' | tail -12
fi

WT_AP3=$(apagados_wt apagados-3 3)
BASE_AP3=$(git -C "$WT_AP3" rev-parse HEAD~1)
saida_ap3=$("${CONF_CMD[@]}" --worktree "$WT_AP3" --base "$BASE_AP3" 2>&1); got_ap3=$?
if [ "$got_ap3" = 1 ] && echo "$saida_ap3" | grep -q "3 arquivo(s) RASTREADO" && ! echo "$saida_ap3" | grep -q "e mais"; then
  ok=$((ok+1)); echo "  ok   tres apagados sem e mais"
else
  falhou=$((falhou+1)); echo "  FALHA tres apagados sem e mais: exit $got_ap3"
  echo "$saida_ap3" | sed 's/^/         /' | tail -12
fi

# 5 — mexeu no diretorio principal (N1)
# Captura porcelain ANTES (deve estar vazio neste ponto)
PORCELAIN_ANTES_5="$RAIZ/porcelain-antes-5.txt"
git -C "$R" status --porcelain > "$PORCELAIN_ANTES_5"
echo intruso > "$R/intruso.txt"
esperado "alteracao no diretorio principal do usuario" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --sujo-antes "$PORCELAIN_ANTES_5"
rm "$R/intruso.txt"

# 6 — HEAD do principal recuou mas NÃO toca arquivos do agente (movimento alheio)
git -C "$R" checkout -q HEAD~1
esperado "HEAD do repo principal recuou, movimento alheio (nao toca entrega)" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
contem "  ... e o aviso menciona movimento alheio" "outra janela trabalhando" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
git -C "$R" checkout -q "$HEAD_ANTES"

# 6b — HEAD do principal recuou E toca um arquivo que o agente tocou (conflito)
# Para isso, agente edita um arquivo que já existe no principal
git -C "$WT" checkout -q "$BASE"
echo editado > "$WT/a.txt"
git -C "$WT" add .; git -C "$WT" commit -qm "edita arquivo existente"
NOVO_COMMIT=$(git -C "$WT" rev-parse HEAD)
# Agora no principal, adiciona um commit DEPOIS de BASE que toca a.txt
echo outro > "$R/a.txt"
git -C "$R" commit -qa -m "outro commit que toca a.txt"
# Recua o HEAD do principal: vai tocar a.txt
git -C "$R" checkout -q "$BASE"
esperado "HEAD do repo principal recuou E toca arquivo da entrega (conflito)" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$(git -C "$R" rev-parse HEAD@{1})" \
  --commit "$NOVO_COMMIT"
contem "  ... e o aviso menciona conflito" "conflito" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$(git -C "$R" rev-parse HEAD@{1})" \
  --commit "$NOVO_COMMIT"
# Volta ao estado inicial
git -C "$R" checkout -q "$(git -C "$R" rev-parse HEAD@{1})"
git -C "$WT" checkout -q trabalho

# 6b — HEAD do principal AVANCOU no caminho DEFAULT, sem --paralelo. Buraco de
# cobertura achado por revisao independente em 2026-08-15: a logica de
# ancestralidade do .cjs (por volta das linhas 345-365) decide "avancou vira
# aviso, recuou ou lateral vira falha" e NAO e condicionada por a.paralelo —
# ela vale sempre, inclusive aqui no caminho default. Antes deste caso, o
# unico exercicio do caminho default com HEAD movido era o caso 6 acima, que e
# recuo; e o unico exercicio do ramo "avancou" era o caso `a` la embaixo, que
# so roda com --paralelo. Alguem podia trocar o merge-base --is-ancestor por
# uma comparacao de identidade pura (== em vez de ancestral) e a bateria
# inteira continuava verde, porque nenhum caso sem --paralelo jamais avancava
# o HEAD do principal para testar esse ramo especifico.
git -C "$R" commit -q --allow-empty -m "avanco no caminho default"
esperado "caminho default (sem --paralelo): HEAD do principal avancou -> aprovado com aviso" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
contem "  ... e o aviso menciona o avanco mesmo sem --paralelo" "avancou" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
git -C "$R" reset -q --hard "$HEAD_ANTES"

echo
echo "== checagem 6: o arquivo esta no COMMIT, nao no disco (Issue #4) =="
# Encena o defeito EXATO: .gitignore com '*' dentro do proprio diretorio ignora
# a si mesmo, o `git add -A` nunca o adiciona, e ele nunca chega ao commit.
# `ls`/`cat` mostram o arquivo; `git status --porcelain` nao mostra nada.
mkdir -p "$WT/gerado"
printf '*\n' > "$WT/gerado/.gitignore"
git -C "$WT" add -A >/dev/null 2>&1; git -C "$WT" commit -qm "vendoriza (gitignore some)" 2>/dev/null || true

esperado "  o worktree parece LIMPO mesmo com o arquivo faltando no commit" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
esperado "arquivo prometido que nunca entrou no commit -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --espera "gerado/.gitignore"
contem "  ... e nomeia a regra de ignore que o comeu" "gitignore o excluiu" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --espera "gerado/.gitignore"
contem "  ... e diz que ls/cat provam o disco, nunca o commit" "provam o disco" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --espera "gerado/.gitignore"

esperado "arquivo que nunca foi criado -> reprova por outro motivo" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --espera "nunca-existiu.txt"
contem "  ... dizendo que nem no disco esta" "nao existe no disco" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --espera "nunca-existiu.txt"

esperado "arquivo realmente commitado -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --espera "feito.txt"
esperado "  --espera repetivel: dois caminhos, um quebrado, reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --espera "feito.txt" --espera "gerado/.gitignore"

# MUTACAO: com o idioma correto (`*` + `!.gitignore`) o arquivo entra no commit
# e a MESMA checagem tem que aprovar — senao ela reprova tudo e nao prova nada.
printf '*\n!.gitignore\n' > "$WT/gerado/.gitignore"
git -C "$WT" add -A >/dev/null 2>&1; git -C "$WT" commit -qm "corrige o idioma do gitignore" >/dev/null 2>&1
esperado "  MUTACAO: corrigido o idioma, a mesma checagem aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --espera "gerado/.gitignore"

echo
echo "== bordas =="
esperado "worktree inexistente -> exit 69, nao 0/2 (ambiente, D5)" 69 \
  "${CONF_CMD[@]}" --worktree "$RAIZ/nao-existe" --base "$BASE"
contem "  ... e o stderr abre com nao-verificavel:" "nao-verificavel: worktree" \
  "${CONF_CMD[@]}" --worktree "$RAIZ/nao-existe" --base "$BASE"

echo
echo "== D5 (2026-09-12): exit 69 = nao-verificavel, ambiente e nao conteudo =="
# Compara so' o INICIO da linha, nao o caminho inteiro: o MSYS traduz o
# argumento de POSIX para a forma Windows ao chamar um .exe nativo (node), e
# o caminho que o script ECOA de volta ja vem traduzido — comparar contra o
# `$RAIZ` bash (que fica na forma POSIX) reprovaria por grafia, nao por
# comportamento.
PRIMEIRA_LINHA_STDERR=$("${CONF_CMD[@]}" --worktree "$RAIZ/nao-existe" --base "$BASE" 2>&1 1>/dev/null | head -1)
case "$PRIMEIRA_LINHA_STDERR" in
  "nao-verificavel: worktree "*"nao-existe' nao existe")
    ok=$((ok+1)); echo "  ok    a PRIMEIRA linha do stderr e' a esperada ($PRIMEIRA_LINHA_STDERR)";;
  *)
    falhou=$((falhou+1)); echo "  FALHA primeira linha do stderr veio '$PRIMEIRA_LINHA_STDERR'";;
esac

# git indisponivel dentro de um worktree que EXISTE: monta um PATH de caixa de
# areia so com o diretorio do proprio node (o comando FILHO herda esse PATH
# raso; a linha de comando desta bateria continua com o PATH original). Sem
# isto o `node` do comando nem seria encontrado pelo shell.
# O interpretador do CONF_CMD entra tambem: o gemeo Python (CONFERIR=python ...)
# nao mora no diretorio do node, e sem isto o `env` morria com 127 antes de o
# .py rodar (#303, 2026-09-22).
NODE_DIR="$(dirname "$(command -v node)")"
INTERP_DIR="$(dirname "$(command -v "${CONF_CMD[0]}")")"
PATH_SEM_GIT="$NODE_DIR:$INTERP_DIR"
esperado "git fora do PATH -> exit 69 (ambiente, nao 'nao e repositorio git')" 69 \
  env PATH="$PATH_SEM_GIT" "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE"
contem "  ... e o stderr nomeia git ausente" "nao-verificavel: git nao encontrado" \
  env PATH="$PATH_SEM_GIT" "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE"

esperado "sem --base -> exit 2 (era aviso e exit 0)" 2 \
  "${CONF_CMD[@]}" --worktree "$WT" --head-antes "$HEAD_ANTES"
contem "  ... e o stderr cita --base obrigatorio" "--base" \
  "${CONF_CMD[@]}" --worktree "$WT" --head-antes "$HEAD_ANTES"

echo
echo "== --paralelo: checagem 5 vira ancestralidade, checagem 4 vira cruzamento =="

# a — HEAD do principal avancou (commit novo na mesma linha) + --paralelo -> aviso, exit 0
git -C "$R" commit -q --allow-empty -m "avanco depois do despacho"
esperado "paralelo: HEAD do principal avancou -> aprovado com aviso" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
contem "  ... e o aviso menciona o avanco" "avancou" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
git -C "$R" reset -q --hard "$HEAD_ANTES"

# b — HEAD do principal recuou + --paralelo, movimento alheio (nao toca entrega)
git -C "$R" checkout -q HEAD~1
esperado "paralelo: HEAD do principal recuou, movimento alheio -> aviso" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
git -C "$R" checkout -q "$HEAD_ANTES"

# c — sujeira no principal fora dos arquivos do agente + --paralelo -> aviso, exit 0
echo sujo > "$R/nao-tocado-pelo-agente.txt"
esperado "paralelo: sujeira no principal fora dos arquivos do agente -> aprovado com aviso" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
contem "  ... e o aviso diz que nenhuma caiu nos arquivos do agente" "nenhuma nos arquivos do agente" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
rm "$R/nao-tocado-pelo-agente.txt"

# d — sujeira no principal EM arquivo que o agente tocou (feito.txt) + --paralelo -> reprova
echo sujo > "$R/feito.txt"
esperado "paralelo: sujeira no principal em arquivo tocado pelo agente -> reprovado" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --paralelo
rm "$R/feito.txt"

echo
echo "== commit vazio: checagem de entrega inexistente (Issue #210) =="

# (a) commit vazio com --paralelo e sujeira no principal -> reprova
# Criar novo worktree para este teste
WT_VAZIO="$RAIZ/wt-vazio"
git -C "$R" worktree add -q -b vazio-branch "$WT_VAZIO" >/dev/null 2>&1
BASE_VAZIO=$(git -C "$WT_VAZIO" rev-parse HEAD)
git -C "$WT_VAZIO" commit -q --allow-empty -m "commit vazio"
COMMIT_VAZIO=$(git -C "$WT_VAZIO" rev-parse HEAD)
HEAD_VAZIO_ANTES=$(git -C "$R" rev-parse HEAD)
echo "sujeira" > "$R/sujeira-vazio-a.txt"
esperado "commit vazio com --paralelo e sujeira no principal -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT_VAZIO" --base "$BASE_VAZIO" --head-antes "$HEAD_VAZIO_ANTES" --paralelo --commit "$COMMIT_VAZIO"
contem "  ... e menciona 'commit do agente vazio'" "commit do agente vazio" \
  "${CONF_CMD[@]}" --worktree "$WT_VAZIO" --base "$BASE_VAZIO" --paralelo --commit "$COMMIT_VAZIO"
rm "$R/sujeira-vazio-a.txt"

# (b) commit vazio sem sujeira -> reprova igualmente
esperado "commit vazio sem sujeira -> reprova igualmente" 1 \
  "${CONF_CMD[@]}" --worktree "$WT_VAZIO" --base "$BASE_VAZIO" --commit "$COMMIT_VAZIO"
contem "  ... com a mesma mensagem de commit vazio" "commit do agente vazio" \
  "${CONF_CMD[@]}" --worktree "$WT_VAZIO" --base "$BASE_VAZIO" --commit "$COMMIT_VAZIO"

# (c) commit com mudança real e sujeira em arquivo alheio, com --paralelo -> aprova com aviso
# Reusar o WT original (que tem commit "entrega" que toca feito.txt)
echo "sujeira-alheio" > "$R/arquivo-alheio.txt"
esperado "commit real com sujeira em arquivo alheio + --paralelo -> aprova com aviso" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_VAZIO_ANTES" --paralelo
contem "  ... com aviso de sujeira alheio" "nenhuma nos arquivos do agente" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_VAZIO_ANTES" --paralelo
rm "$R/arquivo-alheio.txt"

echo
echo "== o mesmo worktree escrito nas duas grafias do Windows (8.3) =="
# Achado pelo CI em 2026-08-17 (Issue #16). O TEMP do runner do GitHub e
# `<home>/RUNNER~1/...` (forma 8.3); o git responde sempre na forma longa
# (`<home>/runneradmin/...`). O `norm()` do .cjs usava `fs.realpathSync`, que
# no Windows NAO expande 8.3 — entao as duas grafias do MESMO diretorio nao
# batiam, e a conferencia cuspia:
#
#   REPROVADO — 1 falha(s):
#     - 1. o toplevel (<home>/runneradmin/.../wt-bom)
#          nao e o worktree do briefing (<home>/RUNNER~1/.../wt-bom)
#
# Ou seja: a peca que decide se a entrega de um subagente pode ser integrada
# mandava NAO INTEGRAR uma entrega correta. O gemeo em Python nunca teve o
# defeito — `Path.resolve()` ja canoniza.
#
# O alias 8.3 nao pode ser fabricado: depende do `fsutil 8dot3name` da maquina e
# de o nome ser longo o bastante. Quando nao houver alias, este bloco ANUNCIA que
# pulou. Pular calado seria pior que nao ter o teste — leria como cobertura.
LONGA="$RAIZ/pasta-com-nome-suficientemente-longo-para-ter-alias-curto"
mkdir -p "$LONGA"
R83="$LONGA/principal"
git init -q "$R83"
git -C "$R83" config user.email t@t; git -C "$R83" config user.name t
git -C "$R83" config commit.gpgsign false
echo v1 > "$R83/a.txt"; git -C "$R83" add .; git -C "$R83" commit -qm base
BASE83=$(git -C "$R83" rev-parse HEAD)
WT83="$LONGA/wt83"
git -C "$R83" worktree add -q -b trabalho-83 "$WT83" >/dev/null 2>&1
echo novo > "$WT83/feito.txt"; git -C "$WT83" add .; git -C "$WT83" commit -qm "entrega 83"

WT83_LONGO="$(cygpath -m "$WT83" 2>/dev/null || printf '%s' "$WT83")"
WT83_CURTO="$(cygpath -m -s "$WT83" 2>/dev/null || printf '%s' "$WT83")"

if [ "$WT83_CURTO" = "$WT83_LONGO" ]; then
  echo "  PULADO sem alias 8.3 nesta maquina ($WT83_CURTO) — nao da para encenar as duas grafias."
  echo "         (nao conta como ok: o caso fica sem cobertura aqui, e o CI cobre)"
else
  echo "  (longo: $WT83_LONGO)"
  echo "  (curto: $WT83_CURTO)"
  esperado "worktree passado na forma 8.3 -> aprovado igual a forma longa" 0 \
    "${CONF_CMD[@]}" --worktree "$WT83_CURTO" --base "$BASE83"
  esperado "  ... e a forma longa segue aprovando (controle)" 0 \
    "${CONF_CMD[@]}" --worktree "$WT83_LONGO" --base "$BASE83"
fi

echo
echo "== --sujo-antes: cenario real de sujeira pre-existente =="

# Caso 1: suja o principal ANTES, captura o porcelain, agente NAO toca -> exit 0
echo intruso-pre > "$R/intruso-pre.txt"
PORCELAIN_ANTES="$RAIZ/porcelain-antes.txt"
git -C "$R" status --porcelain > "$PORCELAIN_ANTES"
# (agente nao toca em intruso-pre.txt, a worktree so toca feito.txt que ja foi commitado)
esperado "sujo-antes: sujeira pre-existente, agente nao toca -> exit 0" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --sujo-antes "$PORCELAIN_ANTES"

# Caso 2: mesma situacao, mas agente TOCA novo arquivo no principal -> exit 1 (novo)
echo novo-do-agente > "$R/novo-do-agente.txt"
esperado "sujo-antes: agente toca novo arquivo no principal -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" \
  --sujo-antes "$PORCELAIN_ANTES"
contem "  ... dizendo que e NEW" "NEW" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --sujo-antes "$PORCELAIN_ANTES"
rm "$R/novo-do-agente.txt"

# Caso 3 (controle): mesmo cenario do caso 1 SEM --sujo-antes -> aviso, exit 0
esperado "SEM sujo-antes: sujeira pre-existente vira AVISO, nao falha" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"
contem "  ... com aviso explicando que nao trava sem --sujo-antes" "nao trava" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"

# Caso 4: arquivo inexistente em --sujo-antes -> erro de uso, exit 2
esperado "--sujo-antes inexistente -> erro de uso, exit 2" 2 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" \
  --sujo-antes "$RAIZ/arquivo-que-nao-existe.txt"
contem "  ... mencionando arquivo inexistente" "inexistente" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" \
  --sujo-antes "$RAIZ/arquivo-que-nao-existe.txt"

rm "$R/intruso-pre.txt"

echo
echo "== --escopo: verifica se os arquivos tocados estao dentro do(s) escopo(s) =="

# Recriar o repo para evitar estado contaminado
R=$(novo_repo escopo-test)
BASE=$(git -C "$R" rev-parse HEAD)
WT="$RAIZ/wt-escopo"
git -C "$R" worktree add -q -b escopo-branch "$WT" >/dev/null 2>&1
echo novo > "$WT/feito.txt"; git -C "$WT" add .; git -C "$WT" commit -qm "entrega com feito.txt"
ESCOPO_BASE=$(git -C "$WT" rev-parse HEAD)

# Caso (a): todos os arquivos tocados dentro do escopo -> aprova
# Adiciona gerado/.gitignore como no outro repo
mkdir -p "$WT/gerado"
printf '*\n!.gitignore\n' > "$WT/gerado/.gitignore"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona gerado"
ESCOPO_A_BASE=$(git -C "$WT" rev-parse HEAD~1)
ESCOPO_A_COMMIT=$(git -C "$WT" rev-parse HEAD)
esperado "escopo: todos dentro (feito.txt + gerado/**) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_A_BASE" --commit "$ESCOPO_A_COMMIT" \
  --escopo "feito.txt" --escopo "gerado/**"

# Caso (b): arquivo MODIFICADO fora do escopo -> reprova nomeando-o
# Cria um novo arquivo fora do escopo
echo "novo arquivo" > "$WT/fora-escopo.txt"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona fora-escopo.txt"
ESCOPO_B_BASE=$(git -C "$WT" rev-parse HEAD~1)
ESCOPO_B_COMMIT=$(git -C "$WT" rev-parse HEAD)
esperado "escopo: arquivo MODIFICADO fora -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_B_BASE" --commit "$ESCOPO_B_COMMIT" \
  --escopo "feito.txt" --escopo "gerado/**"
contem "  ... e nomeia fora-escopo.txt (A status)" "fora-escopo.txt" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_B_BASE" --commit "$ESCOPO_B_COMMIT" \
  --escopo "feito.txt" --escopo "gerado/**"

# Caso (c): arquivo DELETADO fora do escopo -> reprova nomeando-o (espelha #131)
# Cria 25 arquivos fora do escopo
mkdir -p "$WT/lixo"
for i in {1..25}; do
  echo "arquivo $i" > "$WT/lixo/arquivo-$i.txt"
done
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona 25 no lixo"
ESCOPO_C_BASE=$(git -C "$WT" rev-parse HEAD)
# Deleta todos
rm -rf "$WT/lixo"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "deleta 25 do lixo"
ESCOPO_C_COMMIT=$(git -C "$WT" rev-parse HEAD)
esperado "escopo: 25 arquivos DELETADOS fora -> reprova (#131)" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_C_BASE" --commit "$ESCOPO_C_COMMIT" \
  --escopo "feito.txt" --escopo "gerado/**"
contem "  ... e menciona 25 arquivos fora" "25 arquivo" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_C_BASE" --commit "$ESCOPO_C_COMMIT" \
  --escopo "feito.txt" --escopo "gerado/**"

# Caso (d): sem --escopo nenhum -> comportamento idêntico ao de hoje (retrocompatível)
esperado "escopo: SEM --escopo nenhum -> aprovado (retrocompativel)" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$ESCOPO_C_BASE" --commit "$ESCOPO_C_COMMIT"

echo
echo "== --escopo: rename (git mv) nao pode virar falso positivo/negativo =="

# git diff --name-status emite rename como "R100\told\tnew" (e copia como
# "C100\told\tnew"). Confere que o git realmente detecta como rename antes de
# testar o conferir-entrega — senão o caso vira um M+D disfarçado.

# Caso rename-a: rename DENTRO do escopo -> aprova
mkdir -p "$WT/scripts"
printf 'linha1\nlinha2\nlinha3\nlinha4\nlinha5\n' > "$WT/scripts/velho.txt"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona scripts/velho.txt"
RENAME_A_BASE=$(git -C "$WT" rev-parse HEAD)
git -C "$WT" mv scripts/velho.txt scripts/novo.txt
git -C "$WT" commit -qm "rename velho -> novo"
RENAME_A_COMMIT=$(git -C "$WT" rev-parse HEAD)
contem "rename dentro do escopo: git detecta como R" "^R" \
  git -C "$WT" diff --name-status "$RENAME_A_BASE".."$RENAME_A_COMMIT"
esperado "escopo: rename DENTRO (scripts/velho.txt -> scripts/novo.txt) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$RENAME_A_BASE" --commit "$RENAME_A_COMMIT" \
  --escopo "scripts/**"

# Caso rename-b: rename cujo DESTINO sai do escopo -> reprova citando o destino
printf 'linha1\nlinha2\nlinha3\nlinha4\nlinha5\n' > "$WT/scripts/x.txt"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona scripts/x.txt"
RENAME_B_BASE=$(git -C "$WT" rev-parse HEAD)
mkdir -p "$WT/docs"
git -C "$WT" mv scripts/x.txt docs/x.txt
git -C "$WT" commit -qm "rename scripts/x.txt -> docs/x.txt"
RENAME_B_COMMIT=$(git -C "$WT" rev-parse HEAD)
contem "rename destino fora: git detecta como R" "^R" \
  git -C "$WT" diff --name-status "$RENAME_B_BASE".."$RENAME_B_COMMIT"
esperado "escopo: rename DESTINO fora (docs/x.txt) -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$RENAME_B_BASE" --commit "$RENAME_B_COMMIT" \
  --escopo "scripts/**"
contem "  ... e nomeia docs/x.txt" "docs/x.txt" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$RENAME_B_BASE" --commit "$RENAME_B_COMMIT" \
  --escopo "scripts/**"

# Caso rename-c: rename cuja ORIGEM estava fora do escopo -> reprova citando a origem
printf 'linha1\nlinha2\nlinha3\nlinha4\nlinha5\n' > "$WT/docs/y.txt"
git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "adiciona docs/y.txt"
RENAME_C_BASE=$(git -C "$WT" rev-parse HEAD)
git -C "$WT" mv docs/y.txt scripts/y.txt
git -C "$WT" commit -qm "rename docs/y.txt -> scripts/y.txt"
RENAME_C_COMMIT=$(git -C "$WT" rev-parse HEAD)
contem "rename origem fora: git detecta como R" "^R" \
  git -C "$WT" diff --name-status "$RENAME_C_BASE".."$RENAME_C_COMMIT"
esperado "escopo: rename ORIGEM fora (docs/y.txt) -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$RENAME_C_BASE" --commit "$RENAME_C_COMMIT" \
  --escopo "scripts/**"
contem "  ... e nomeia docs/y.txt (delecao fora do escopo)" "docs/y.txt" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$RENAME_C_BASE" --commit "$RENAME_C_COMMIT" \
  --escopo "scripts/**"

echo
echo "== BOM na primeira linha do arquivo --sujo-antes =="

# Cenário: arquivo existente (ex: a.txt) fica sujo ANTES do despacho (no repo principal),
# e aparece na primeira linha do --sujo-antes COM BOM. O worktree NÃO toca a.txt
# neste commit. A checagem 4 tem de reconhecer a.txt como sujeira pré-existente
# e aprovar (exit 0). Com a mutação (bug), o BOM + trim comem o primeiro caractere,
# o caminho vira '.txt' em vez de 'a.txt', não bate, e reprova (exit 1).

# Reseta ambos os repos (principal e worktree) para uma base limpa
git -C "$R" reset --hard "$ESCOPO_C_BASE" >/dev/null 2>&1
git -C "$WT" reset --hard "$ESCOPO_C_BASE" >/dev/null 2>&1
BOM_COMMIT_BASE=$(git -C "$WT" rev-parse HEAD)
BOM_HEAD_ANTES=$(git -C "$R" rev-parse HEAD)

# (a) sem BOM: arquivo-sujo-antes SEM BOM, ' M a.txt' na primeira linha
# Worktree não toca a.txt, apenas outro arquivo
echo "nova-versao-gerado" > "$WT/gerado/.gitignore"
git -C "$WT" add .; git -C "$WT" commit -qm "atualiza gerado/.gitignore"
BOM_COMMIT_A=$(git -C "$WT" rev-parse HEAD)
BOM_ARQUIVO_A="$RAIZ/porcelain-sem-bom-a.txt"
# No repo principal, a.txt fica sujo ANTES (a.txt existe porque vem da base)
echo "v2-sujo" > "$R/a.txt"
git -C "$R" status --porcelain > "$BOM_ARQUIVO_A"
# A primeira linha é ' M a.txt', sem BOM
esperado "BOM (a) sem BOM na primeira linha: reconhece a.txt como pré-existente, aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_A" \
  --sujo-antes "$BOM_ARQUIVO_A"
git -C "$R" checkout -- a.txt

# (b) com BOM: arquivo-sujo-antes COM BOM seguido de ' M a.txt' na primeira linha
# Mesmo worktree (worktree não toca a.txt), mesmo commit anterior
echo "v3-sujo" > "$R/a.txt"
BOM_ARQUIVO_B="$RAIZ/porcelain-com-bom-b.txt"
# Cria arquivo com BOM na primeira linha + conteúdo do porcelain
git -C "$R" status --porcelain | node -e "process.stdout.write('﻿' + require('fs').readFileSync(0, 'utf8'))" > "$BOM_ARQUIVO_B"
esperado "BOM (b) com BOM na primeira linha: reconhece a.txt corretamente, aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_A" \
  --sujo-antes "$BOM_ARQUIVO_B"
contem "  ... nomeando a.txt SEM perder o 'a' (prova que BOM foi removido)" "a.txt" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_A" \
  --sujo-antes "$BOM_ARQUIVO_B" 2>&1
git -C "$R" checkout -- a.txt

# (c) com BOM e múltiplas linhas: BOM apenas na primeira, segunda linha também reconhecida
# Suja tanto a.txt quanto rastreado.txt (ambos da base)
echo "v4-sujo" > "$R/a.txt"
echo "v4-sujo" > "$R/rastreado.txt"
BOM_ARQUIVO_C="$RAIZ/porcelain-com-bom-c.txt"
# Cria arquivo com BOM + múltiplas linhas do porcelain
git -C "$R" status --porcelain | node -e "process.stdout.write('﻿' + require('fs').readFileSync(0, 'utf8'))" > "$BOM_ARQUIVO_C"
esperado "BOM (c) com BOM e múltiplas linhas: ambas as linhas de sujeira reconhecidas, aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_A" \
  --sujo-antes "$BOM_ARQUIVO_C"
git -C "$R" checkout -- a.txt; git -C "$R" checkout -- rastreado.txt

# (d) trimEnd() vs trim(): o PRIMEIRO arquivo sujo é ' M a.txt'
# Com a mutação de volta para trim(), o espaço inicial é comido, e slice(3) come o 'a'
git -C "$WT" reset --hard "$BOM_COMMIT_BASE" >/dev/null 2>&1
echo "v5-novo" > "$WT/novo-agente.txt"
git -C "$WT" add .; git -C "$WT" commit -qm "novo arquivo agente"
BOM_COMMIT_D=$(git -C "$WT" rev-parse HEAD)
BOM_ARQUIVO_D="$RAIZ/porcelain-trim-test.txt"
# a.txt é a PRIMEIRA sujeira no principal (a.txt existe na base)
echo "v5-sujo-a" > "$R/a.txt"
git -C "$R" status --porcelain > "$BOM_ARQUIVO_D"
# Sem BOM neste caso, puro teste de trimEnd vs trim
esperado "trimEnd (d): PRIMEIRO arquivo sujo é ' M a.txt', sem BOM, aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_D" \
  --sujo-antes "$BOM_ARQUIVO_D"
git -C "$R" checkout -- a.txt

# (e) exclusao de docs/rainforest/estado/*.json: não deve ser contado como sujeira do agente
# Cria um cenário onde docs/rainforest/estado/*.json é uma sujeira junto com outras
git -C "$WT" reset --hard "$BOM_COMMIT_BASE" >/dev/null 2>&1
echo "v7-novo" > "$WT/outro-novo.txt"
git -C "$WT" add .; git -C "$WT" commit -qm "outro novo arquivo"
BOM_COMMIT_E=$(git -C "$WT" rev-parse HEAD)
# No principal, cria sujeira: a.txt (será reconhecida) + docs/rainforest/estado/*.json (será excluída)
echo "v7-a" > "$R/a.txt"
mkdir -p "$R/docs/rainforest/estado"
echo "estado-test" > "$R/docs/rainforest/estado/2026-09-03-guardas.json"
BOM_ARQUIVO_E="$RAIZ/porcelain-exclusao.txt"
# Captura o porcelain - vai ter ambos os arquivos
git -C "$R" status --porcelain > "$BOM_ARQUIVO_E"
# Roda a checagem: docs/*.json é excluído (não conta como sujeira nova), a.txt é reconhecida
esperado "exclusao (e): docs/rainforest/estado/*.json é excluído, não reprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BOM_COMMIT_BASE" --head-antes "$BOM_HEAD_ANTES" --commit "$BOM_COMMIT_E" \
  --sujo-antes "$BOM_ARQUIVO_E"
git -C "$R" checkout -- a.txt; rm -rf "$R/docs"

echo
echo "== #400: stderr do git e aviso, snapshot com identidade, vizinhas =="
# D23: GIT_TRACE=1 faz TODO git escrever no stderr ("trace: ..."), inclusive o
# `status --porcelain` de arvore limpa. Lido junto com o stdout (o defeito), cada
# linha de trace vira "entrada nao commitada" e a entrega limpa reprova.
esperado "git com stderr (GIT_TRACE) e arvore limpa -> aprovado" 0 \
  env GIT_TRACE=1 "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES"

# D24: o snapshot gravado pelo proprio script carrega o toplevel do principal.
SNAP="$RAIZ/snap-com-toplevel.txt"
esperado "--gravar-sujo-antes grava o snapshot" 0 \
  "${CONF_CMD[@]}" --gravar-sujo-antes "$SNAP" --principal "$R"
if head -1 "$SNAP" | grep -q '^# toplevel: '; then ok=$((ok+1)); echo "  ok   primeira linha do snapshot e '# toplevel: ...'"
else falhou=$((falhou+1)); echo "  FALHA snapshot sem cabecalho: $(head -1 "$SNAP")"; fi
esperado "snapshot do proprio principal -> aprovado" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --sujo-antes "$SNAP"
OUTRA_ARVORE=$(novo_repo outra-arvore)
SNAP_ALHEIO="$RAIZ/snap-alheio.txt"
"${CONF_CMD[@]}" --gravar-sujo-antes "$SNAP_ALHEIO" --principal "$OUTRA_ARVORE" >/dev/null 2>&1
esperado "snapshot de outra arvore -> recusado (exit 2, D24)" 2 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --sujo-antes "$SNAP_ALHEIO"
contem "  ... e diz que o snapshot e de outra arvore" "snapshot de outra arvore" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --sujo-antes "$SNAP_ALHEIO"
SNAP_CRU="$RAIZ/snap-cru.txt"; : > "$SNAP_CRU"
esperado "snapshot sem cabecalho segue aceito (compativel)" 0 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --sujo-antes "$SNAP_CRU"

# D25: arquivo fora do escopo lista as baterias que o citam e nao estao no diff.
WTV="$RAIZ/wt-vizinhas"
git -C "$R" worktree add -q -b vizinhas "$WTV" "$BASE" >/dev/null 2>&1
mkdir -p "$WTV/scripts"
printf 'bash scripts/b.cjs\n' > "$WTV/scripts/testa-b.sh"
printf 'nada a ver\n' > "$WTV/scripts/testa-c.sh"
git -C "$WTV" add . && git -C "$WTV" commit -qm "baterias da caixa"
BASE_V=$(git -C "$WTV" rev-parse HEAD)
echo a > "$WTV/a.cjs"; echo b > "$WTV/scripts/b.cjs"
git -C "$WTV" add . && git -C "$WTV" commit -qm "entrega que toca b.cjs fora do escopo"
contem "vizinhas de b.cjs: scripts/testa-b.sh" "vizinhas de scripts/b.cjs: scripts/testa-b.sh" \
  "${CONF_CMD[@]}" --worktree "$WTV" --base "$BASE_V" --escopo 'a.cjs'
if "${CONF_CMD[@]}" --worktree "$WTV" --base "$BASE_V" --escopo 'a.cjs' 2>&1 | grep -q "testa-c.sh"; then
  falhou=$((falhou+1)); echo "  FALHA bateria que nao cita b.cjs entrou nas vizinhas"
else ok=$((ok+1)); echo "  ok   bateria que nao cita o arquivo nao e vizinha"; fi

# D23 (#400): git que falha no repo PRINCIPAL e ambiente (69), nunca "intacto".
# Com o stderr fora do stdout, o stdout vazio se lia como principal limpo e
# HEAD inalterado — a checagem falhava aberta (revisao da zerar-issues-16).
NAO_REPO="$RAIZ/nao-e-repo"; mkdir -p "$NAO_REPO"
esperado "repo principal que nao e repositorio -> 69" 69 \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --repo-principal "$NAO_REPO"
contem "  ... e diz nao-verificavel" "nao-verificavel: git status falhou no repo principal" \
  "${CONF_CMD[@]}" --worktree "$WT" --base "$BASE" --head-antes "$HEAD_ANTES" --repo-principal "$NAO_REPO"

echo
echo "== --escopo: ** atravessa pastas e barra final cobre a pasta (#518) =="

# Cada caso tem o seu repo e worktree: o escopo confere todo arquivo do commit.
novo_commit_glob() { # $1 = nome, $2 = arquivo a criar; imprime o caminho do worktree
  local WT="$RAIZ/wt-$1" R
  R=$(novo_repo "$1-repo")
  git -C "$R" worktree add -q -b "$1" "$WT" >/dev/null 2>&1
  mkdir -p "$WT/$(dirname "$2")"
  echo v > "$WT/$2"
  git -C "$WT" add . >/dev/null 2>&1; git -C "$WT" commit -qm "entrega $2"
  echo "$WT"
}

# src/** tem de cobrir arquivo dois niveis abaixo (mesma regra do creep)
WT_GLOB_A=$(novo_commit_glob glob-src src/a/b.txt)
esperado "escopo: src/** cobre src/a/b.txt (dois niveis) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_A" --base "$(git -C "$WT_GLOB_A" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_A" rev-parse HEAD)" --escopo "src/**"

# barra final = pasta: cobre tudo abaixo dela
WT_GLOB_B=$(novo_commit_glob glob-pasta docs/x/y.md)
esperado "escopo: docs/x/ cobre docs/x/y.md (pasta com barra final) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_B" --base "$(git -C "$WT_GLOB_B" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_B" rev-parse HEAD)" --escopo "docs/x/"

# * nao cruza / : src/* recusa dois niveis e nomeia o arquivo
WT_GLOB_C=$(novo_commit_glob glob-estrela src/a/b.txt)
esperado "escopo: src/* NAO cobre src/a/b.txt (dois niveis) -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_C" --base "$(git -C "$WT_GLOB_C" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_C" rev-parse HEAD)" --escopo "src/*"
contem "  ... e nomeia src/a/b.txt como fora do escopo" "fora do(s) escopo(s): src/a/b.txt" \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_C" --base "$(git -C "$WT_GLOB_C" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_C" rev-parse HEAD)" --escopo "src/*"

# a/**/b.txt exige ao menos uma pasta no meio: nao casa a/b.txt (D2)
WT_GLOB_D=$(novo_commit_glob glob-meio a/b.txt)
esperado "escopo: a/**/b.txt NAO casa a/b.txt (zero pastas, D2) -> reprova" 1 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_D" --base "$(git -C "$WT_GLOB_D" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_D" rev-parse HEAD)" --escopo "a/**/b.txt"

# metacaracteres de regex no glob sao literais (#518, volta 2): colchetes e c++
WT_GLOB_E=$(novo_commit_glob glob-colchete 'app/[id]/page.tsx')
esperado "escopo: app/[id]/** cobre app/[id]/page.tsx (colchetes literais) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_E" --base "$(git -C "$WT_GLOB_E" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_E" rev-parse HEAD)" --escopo "app/[id]/**"

WT_GLOB_F=$(novo_commit_glob glob-cmais c++/x.txt)
esperado "escopo: c++/* cobre c++/x.txt (sem SyntaxError) -> aprova" 0 \
  "${CONF_CMD[@]}" --worktree "$WT_GLOB_F" --base "$(git -C "$WT_GLOB_F" rev-parse HEAD~1)" \
  --commit "$(git -C "$WT_GLOB_F" rev-parse HEAD)" --escopo "c++/*"

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
