#!/bin/bash
# Bateria do `conferir-mutacao.cjs` — a catraca de mutacao.
# Uso: bash scripts/testa-conferir-mutacao.sh
#
# Tarefa 3 do plano `docs/rainforest/planos/2026-08-21-gate-de-sessao-co-locada-e-catraca-de-mutacao.md` (D11).
#
# O QUE ESTA BATERIA EXISTE PARA IMPEDIR. O script que ela cobre so tem valor
# enquanto souber dizer NAO em dois casos distintos, e o pior deles e' silencioso:
#
#   1. bateria VERDE com o comportamento invertido — o defeito medido em 10 de 18
#      entregas (obs 2026-08-17) e em 4 entregas seguidas do relatorio de
#      2026-08-19. Se este script parar de recusar aqui, ele vira carimbo.
#   2. padrao que NAO casa no fonte — a bateria pode estar vermelha por qualquer
#      outro motivo, e o resultado seria lido como prova (D11). Caso 3 abaixo e' o
#      unico lugar do repositorio onde essa confusao e' medida de proposito: a
#      bateria do fixture ja nasce vermelha, entao um script sem a guarda sairia
#      ZERO — veredito certo pelo motivo errado, que ninguem volta a olhar.
#
# Fixture PROPRIO, de proposito: os commits reais (53fa44d / 0272cdf) sao a prova
# de aceite da tarefa, e essa prova mora no registro da entrega. Aqui a bateria
# precisa rodar em qualquer maquina, em segundos, sem depender de commit nenhum
# continuar alcancavel.

set -u
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$RAIZ/scripts/conferir-mutacao.cjs"
[ -f "$SCRIPT" ] || { echo "FALHA: nao achei $SCRIPT"; exit 1; }

ok=0; falhou=0
S="$(mktemp -d)"; W="$(cygpath -m "$S" 2>/dev/null || printf '%s' "$S")"
trap 'rm -rf "$S"' EXIT
CAIXA="$S/caixa"; WCAIXA="$W/caixa"
mkdir -p "$CAIXA"
SAIDA="$S/saida.txt"
NODE_DIR="$(dirname "$(command -v node)")"

# ------------------------------------------------------------------ o fixture
# Um fonte com UM comportamento observavel (recusar quando falta o campo) e um
# comentario. O comentario e' o alvo do caso 4: mutacao que casa e nao muda
# comportamento nenhum, que e' exatamente a forma da bateria fraca.
cat > "$CAIXA/fonte.cjs" <<'FONTE'
#!/usr/bin/env node
// Fixture: recusa quando o campo obrigatorio nao vem.
const campo = process.argv[2] || '';
if (campo === '') {
  console.error('RECUSADO: falta o campo');
  process.exit(2);
}
console.log('ok');
FONTE

# Bateria HONESTA: exige o caminho feliz E a recusa. Fica vermelha se a recusa
# virar aprovacao.
cat > "$CAIXA/bateria.sh" <<'BAT'
#!/bin/bash
f=0
node fonte.cjs valor >/dev/null 2>&1 || f=1
node fonte.cjs >/dev/null 2>&1; [ $? -eq 2 ] || f=1
echo "bateria do fixture: falhou=$f"
exit $f
BAT

# Bateria que ja nasce vermelha, sem relacao com o fonte. Serve so ao caso 3.
cat > "$CAIXA/bateria-quebrada.sh" <<'BAT'
#!/bin/bash
echo "esta bateria esta quebrada por conta propria"
exit 1
BAT

# Bateria que le stdin. Se o script herdasse o stdin do terminal, penduraria —
# incidente da secao 6 do relatorio de 2026-08-19, dez minutos perdidos.
cat > "$CAIXA/bateria-stdin.sh" <<'BAT'
#!/bin/bash
cat > /dev/null
echo "li o stdin ate o fim"
exit 1
BAT

# Bateria que espia o fonte enquanto roda: prova que o processo FILHO ve o
# arquivo ja mutado, e nao a versao original.
cat > "$CAIXA/bateria-espia.sh" <<'BAT'
#!/bin/bash
if grep -q 'MARCA-MUTADA' fonte.cjs; then echo "vi a marca"; exit 1; fi
echo "nao vi a marca"
exit 0
BAT

cat > "$CAIXA/bateria-lenta.sh" <<'BAT'
#!/bin/bash
sleep 20
exit 1
BAT

# Bateria inteligente para teste de timeout: baseline rapido, pos-mutacao lenta.
# Se arquivo tem a marca TIMEOUT-TEST-MARK, dorme e sai 1; senao sai 0 rapidamente.
cat > "$CAIXA/bateria-timeout.sh" <<'BAT'
#!/bin/bash
if grep -q 'TIMEOUT-TEST-MARK' fonte.cjs; then
  sleep 20
  exit 1
fi
exit 0
BAT

# Bateria que le stdin mas tem baseline verde: lê stdin e verifica arquivo.
# Se arquivo foi mutado (process.exit(2) desapareceu), sai 1.
# Senão sai 0. Prova que stdin é lido mesmo quando mutado.
cat > "$CAIXA/bateria-stdin-verde.sh" <<'BAT'
#!/bin/bash
cat > /dev/null  # le stdin ate EOF sem pendurar
if grep -q 'process.exit(2)' fonte.cjs; then
  echo "baseline: encontrou process.exit(2)"
  exit 0
else
  echo "mutacao detectada: process.exit(2) desapareceu"
  exit 1
fi
BAT

# Bateria que roda ~2s no baseline e morre em milissegundos quando há erro de shell.
# Usada no caso 10.
cat > "$CAIXA/bateria-lenta-ou-falha.sh" <<'BAT'
#!/bin/bash
# Se o arquivo contiver ERRO-MUTACAO (adicionada pela mutacao),
# sai quase instantaneamente com erro (simula corte de shell).
# Senao, dorme 5 segundos (simula trabalho) e sai com sucesso.
#
# Eram 2 segundos ate 2026-08-26. Subiu para 5 (#121) porque o caminho curto
# precisa ficar abaixo de 10% do baseline: com 2 s a folga era 200 ms, e spawn de
# bash + grep + exit sob carga passa disso. Com 5 s a folga e 500 ms.
if grep -q 'ERRO-MUTACAO' shell-lento.cjs; then
  exit 1
fi
sleep 5
exit 0
BAT

PRISTINO="$S/fonte.pristino"
cp "$CAIXA/fonte.cjs" "$PRISTINO"

# ----------------------------------------------------------------- utilidades
CHK(){ node "$SCRIPT" --raiz "$WCAIXA" "$@"; }

# exige <exit-esperado> <rotulo> <comando...>
# Toda chamada confere DUAS coisas: o exit code e a restauracao do fonte. A
# restauracao entra aqui, e nao em um caso proprio, porque um fonte deixado
# mutado envenena todos os casos seguintes — e no uso real envenena o commit.
# --- casos que ainda dependem de relogio -------------------------------------
# Os dois casos de ponta a ponta abaixo afirmam algo SOBRE TEMPO: um que o
# baseline ficou acima do piso, outro que ficou abaixo. Quando a maquina esta
# ocupada, o spawn de processo no Git Bash move a medida para o outro lado da
# fronteira e a afirmacao do caso deixa de ter pre-condicao — ele nao falhou,
# ele nao rodou. Reprovar ai e vermelho que nao aponta defeito nenhum, e vermelho
# assim e como se aprende a ignorar vermelho (#121).
#
# Entao: ANUNCIA, com a duracao medida e o limite, e nao conta como falha. O que
# a regra tem de fronteira ja esta provado no caso 9b, sem cronometro.
#
# O escape do anuncio esta fechado no fim do arquivo: pular OS DOIS na mesma
# execucao reprova o placar.
pulados_e2e=0
# O veredito do pulo duplo mora numa funcao para poder ser PROVADO com um numero,
# em vez de depender de a maquina estar ocupada na hora do teste. A primeira
# versao deixava isto solto no fim do arquivo e a catraca recusou, com razao:
# desligando a trava a bateria continuava verde, porque numa execucao normal
# pulados_e2e e 0 e o ramo nunca era exercitado (#121).
veredito_pulos() { [ "${1:-0}" -lt 2 ]; }
# Le "Baseline: NNNN ms" da saida do conferir-mutacao.cjs. Vazio se nao achou.
baseline_medido() { grep -oE 'Baseline: [0-9]+ ms' "$SAIDA" | grep -oE '[0-9]+' | head -1; }
# A pos-mutacao aparece em duas formas, conforme o ramo: "Mutação: NNNN ms" no
# caminho aprovado e "Pós-mutação: NNNN ms" no caminho da suspeita.
pos_medida() { grep -oE '(Mutação|Pós-mutação): [0-9]+ ms' "$SAIDA" | grep -oE '[0-9]+' | head -1; }
ultimo_pulou=0
# As assercoes que acompanham um caso e2e so fazem sentido se o caso RODOU. Se
# ele foi pulado, elas olham a saida de outro ramo e acusariam falha que nao
# existe — foi assim que a primeira versao desta entrega saiu `falhou: 3` sob
# carga, com a mesma cara do defeito que ela conserta.
tem_se_rodou()     { if [ "$ultimo_pulou" -eq 1 ]; then printf '         (assercao pulada junto: %s)
' "$1"; else tem "$@"; fi; }
nao_tem_se_rodou() { if [ "$ultimo_pulou" -eq 1 ]; then printf '         (assercao pulada junto: %s)
' "$1"; else nao_tem "$@"; fi; }
anuncia_pulo() {
  pulados_e2e=$((pulados_e2e+1))
  printf '  PULADO %s
' "$1"
  printf '         %s
' "$2"
  printf '         Isto NAO e falha: a pre-condicao de tempo do caso nao valeu.
'
  printf '         A fronteira da regra esta provada no caso 9b, sem cronometro.
'
}

# Como o `exige`, mas para os dois casos e2e de tempo: se o exit veio diferente
# do esperado E a duracao medida mostra que a pre-condicao do caso nao valeu,
# ANUNCIA em vez de contar falha. Se a pre-condicao valeu, e falha de verdade.
#   $3 = 'acima-do-piso' | 'abaixo-do-piso' — o que o caso PRECISA que tenha sido
#        verdade para a afirmacao dele fazer sentido.
exige_e2e(){
  local esperado="$1" rotulo="$2" precisa="$3"; shift 3
  ultimo_pulou=0
  "$@" > "$SAIDA" 2>&1
  local got=$? base; base="$(baseline_medido)"
  if [ "$got" -eq "$esperado" ]; then
    ok=$((ok+1)); printf '  ok    %s (exit=%s, baseline=%sms)
' "$rotulo" "$got" "${base:-?}"
  elif [ -n "$base" ] && [ "$precisa" = 'acima-do-piso' ] && [ "$base" -lt 1000 ]; then
    ultimo_pulou=1
    anuncia_pulo "$rotulo" "baseline medido ${base}ms, abaixo do piso de 1000ms — o caso precisa de baseline ACIMA"
  elif [ -n "$base" ] && [ -n "$(pos_medida)" ] && [ "$precisa" = 'acima-do-piso' ] && [ "$(( $(pos_medida) * 10 ))" -ge "$base" ]; then
    ultimo_pulou=1
    anuncia_pulo "$rotulo" "pos-mutacao $(pos_medida)ms contra baseline ${base}ms — passou dos 10%, o caso precisa de razao ABAIXO de 10%"
  elif [ -n "$base" ] && [ "$precisa" = 'abaixo-do-piso' ] && [ "$base" -ge 1000 ]; then
    ultimo_pulou=1
    anuncia_pulo "$rotulo" "baseline medido ${base}ms, no piso de 1000ms ou acima — o caso precisa de baseline ABAIXO"
  else
    falhou=$((falhou+1)); printf '  FALHA %s: esperado exit=%s, veio exit=%s (baseline=%sms)
' "$rotulo" "$esperado" "$got" "${base:-?}"
    sed 's/^/        | /' "$SAIDA" | tail -6
  fi
}

exige(){
  local esperado="$1" rotulo="$2"; shift 2
  "$@" > "$SAIDA" 2>&1
  local got=$?
  if [ "$got" -eq "$esperado" ]; then
    ok=$((ok+1)); printf '  ok    %s (exit=%s)\n' "$rotulo" "$got"
  else
    falhou=$((falhou+1)); printf '  FALHA %s: esperado exit=%s, veio exit=%s\n' "$rotulo" "$esperado" "$got"
    sed 's/^/        | /' "$SAIDA" | tail -6
  fi
  if ! cmp -s "$CAIXA/fonte.cjs" "$PRISTINO"; then
    falhou=$((falhou+1)); printf '  FALHA %s: o fonte NAO foi restaurado\n' "$rotulo"
    cp "$PRISTINO" "$CAIXA/fonte.cjs"
  else
    ok=$((ok+1)); printf '  ok    %s: fonte restaurado\n' "$rotulo"
  fi
}

tem(){ if grep -q -- "$2" "$SAIDA"; then ok=$((ok+1)); printf '  ok    %s\n' "$1";
       else falhou=$((falhou+1)); printf '  FALHA %s: nao achei %s na saida\n' "$1" "$2"; fi; }
nao_tem(){ if grep -q -- "$2" "$SAIDA"; then falhou=$((falhou+1)); printf '  FALHA %s: achei %s na saida\n' "$1" "$2";
           else ok=$((ok+1)); printf '  ok    %s\n' "$1"; fi; }

echo "(caixa de areia: $W)"

echo
echo "== 1. mutacao casou e bateria VERMELHA: o unico caminho que aprova =="
exige 0 "inverter a recusa deixa a bateria vermelha" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria.sh'
tem "diz VERMELHA" "VERMELHA"
tem "conta as ocorrencias que casaram" "casou"

echo
echo "== 2. --para vazio apaga o trecho, e continua sendo mutacao =="
exige 0 "apagar a saida de recusa deixa a bateria vermelha" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para '' --bateria 'bash bateria.sh'

echo
echo "== 3. MUTACAO NAO APLICADA: a guarda do D11 =="
# 3a: padrao errado com bateria que passaria. Sem a guarda sairia 2 ("verde").
exige 3 "padrao inexistente recusa, com bateria verde" \
  CHK --arquivo fonte.cjs --de 'process.exit(7);' --para 'process.exit(0);' --bateria 'bash bateria.sh'
tem "usa a mensagem literal do precedente" "MUTACAO NAO APLICADA"
nao_tem "e nunca chama isso de bateria vermelha" "VERMELHA"

# 3b: O CASO QUE JUSTIFICA A GUARDA. A bateria esta vermelha por conta propria:
# com a verificacao de baseline, sai 4 (baseline nao-verde) antes de chegar ao
# padrão não-aplicado.
exige 4 "bateria ja vermelha recusa com baseline nao-verde" \
  CHK --arquivo fonte.cjs --de 'process.exit(7);' --para 'process.exit(0);' --bateria 'bash bateria-quebrada.sh'
tem "e diz que baseline nao-verde" "baseline NAO-VERDE"

echo
echo "== 4. bateria VERDE com o comportamento invertido: recusa =="
exige 2 "mutar comentario nao deixa a bateria vermelha, e isso reprova" \
  CHK --arquivo fonte.cjs --de '// Fixture: recusa quando o campo obrigatorio nao vem.' \
      --para '// Fixture: comentario trocado, comportamento identico.' --bateria 'bash bateria.sh'
tem "diz VERDE" "bateria VERDE"

echo
echo "== 5. o processo filho ve o fonte JA mutado =="
exige 0 "a bateria enxerga a marca escrita pela mutacao" \
  CHK --arquivo fonte.cjs --de '// Fixture: recusa' --para '// MARCA-MUTADA' --bateria 'bash bateria-espia.sh'
tem "a espia confirma que viu" "vi a marca"

echo
echo "== 6. stdin fechado e teto de tempo =="
exige 0 "bateria que le stdin recebe EOF em vez de pendurar" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-stdin-verde.sh'
tem "a bateria detectou a mutacao" "mutacao detectada"

exige 1 "bateria que estoura o teto nao vira veredito" \
  CHK --arquivo fonte.cjs --de 'const campo' --para 'const /* TIMEOUT-TEST-MARK */ campo' \
      --bateria 'bash bateria-timeout.sh' --timeout 2000
tem "diz que ficou sem veredito" "SEM VEREDITO"
nao_tem "e nao aprova por estouro" "ok: bateria VERMELHA"

echo
echo "== 7. baseline não-verde: bateria que já falha no fonte íntegro =="
exige 4 "bateria que ja falha recusa com exit=4" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-quebrada.sh'
tem "diz que baseline nao-verde" "baseline NAO-VERDE"
nao_tem "e nao rodou a mutacao" "casou"

exige 3 "padrao que nao casa com bateria VERDE recusa com exit=3" \
  CHK --arquivo fonte.cjs --de 'process.exit(9);' --para 'process.exit(0);' --bateria 'bash bateria.sh'
tem "diz MUTACAO NAO APLICADA" "MUTACAO NAO APLICADA"

echo
echo "== 8. múltiplas ocorrências: padrão que casa mais de uma vez =="
# Criaremos um fixture com uma sequência que aparece exatamente duas vezes
cat > "$CAIXA/multi.cjs" <<'FONTE'
const a = 'MARK';
const b = 'MARK';
FONTE
cp "$CAIXA/multi.cjs" "$S/multi.pristino"

exige 4 "padrão que casa 2 vezes recusa com exit=4" \
  CHK --arquivo multi.cjs --de 'MARK' --para 'NOVO' --bateria 'bash bateria.sh'
tem "diz que casa multiplas vezes" "casa 2"
tem "recusa" "RECUSADO"
nao_tem "nao diz VERMELHA" "VERMELHA"
nao_tem "padrao ambiguo nao vira nao-verificavel (D5: e' conteudo, nao ambiente)" "nao-verificavel"

if ! cmp -s "$CAIXA/multi.cjs" "$S/multi.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: multi.cjs nao foi restaurado apos recusa\n'
  cp "$S/multi.pristino" "$CAIXA/multi.cjs"
else
  ok=$((ok+1)); printf '  ok    multi.cjs restaurado apos recusa\n'
fi

echo
echo "== 8b. D5 (2026-09-12): ambiente, nao conteudo =="
# Caso 14 — a bateria nao pode nem SER EXECUTADA. Uma string de comando que so
# nao existe (ex.: "xyz-nao-existe") sai por STATUS (127 ou 1, conforme o
# shell), nunca por `spawnSync(...).error` — quem roda o comando errado e' o
# shell, e o shell sobe normalmente. O UNICO jeito real de forcar `.error` e'
# quebrar o proprio shell que o spawnSync tenta lancar (aqui, ComSpec no
# Windows) — medido com `node -e` antes de escrever este caso: uma string
# inexistente vira "baseline NAO-VERDE" (4, conteudo), nao 69.
#
# D24: Com a deteccao de bash no PATH, quebrar ComSpec nao e' suficiente —
# comandoDaBateria encontra bash e usa bash -c. Restrinja o PATH ao dir do
# node (so o executavel, sem bash) para forcar spawnSync a falhar.
CHK_SEM_SHELL() { env PATH="$NODE_DIR" COMSPEC="$S/cmd-falso-que-nao-existe.exe" node "$SCRIPT" --raiz "$WCAIXA" "$@"; }
# Em Linux o shell de produção é /bin/sh, fixo pelo Node (shell:true), e nenhuma
# variável de ambiente o troca: não há como quebrá-lo sem root. Por isso o caso
# só vale no Windows, onde o COMSPEC é o shell que o Node usa.
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    exige 69 "ComSpec quebrado + sem bash no PATH -> spawnSync nem lanca shell (ambiente, nao 4)" \
      CHK_SEM_SHELL --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
        --bateria 'echo hi'
    tem "a PRIMEIRA linha do stderr e' nao-verificavel" "nao-verificavel: bateria nao executa"
    ;;
  *) echo "  so-windows 8b: ComSpec e' o shell do Node so no Windows; em Linux o shell e' /bin/sh fixo" ;;
esac

# Caso 15 — o contraste: a bateria RODA (o shell foi lancado) e so nao termina
# a tempo. Isto continua 4, nao 69 — "rodou e nao mediu" e' diferente de "nao
# rodou". Usa o fixture `bateria-lenta.sh` (sleep 20), com teto baixo.
exige 4 "baseline pendura (estoura o teto) -> continua exit=4, nao 69" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
      --bateria 'bash bateria-lenta.sh' --timeout 300
tem "diz que o baseline estourou o teto" "estourou o teto"
nao_tem "e nao fala em nao-verificavel" "nao-verificavel"

# Caso 16 (D17, 2026-10-06): bateria com comando inexistente sai exit 127/126
# do bash e deve virar 69 (nao-verificavel), nao 4 (baseline NAO-VERDE).
exige 69 "bateria com comando inexistente sai 69 nao-verificavel" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
      --bateria 'comando-que-nao-existe-xyz && true'
tem "stderr comeca por nao-verificavel" "nao-verificavel: bateria nao executa"

# Caso 17 (D17): o bash que vence o PATH e o lancador do WSL (System32). Um
# `bash.exe` de mentira numa pasta `System32` dentro da caixa $S (o trap a
# apaga), na frente do PATH, faz
# `caminhoExecutavel('bash')` resolver para ele; a catraca recusa com 69 antes
# de rodar a bateria. So no Windows (o lancador so existe la).
if [ "$(node -p process.platform)" = "win32" ]; then
  WSLFALSO="$S/wsl/System32"; mkdir -p "$WSLFALSO"; : > "$WSLFALSO/bash.exe"
  exige 69 "bash resolvido em System32 (WSL) sai 69" \
    env PATH="$WSLFALSO:$PATH" node "$SCRIPT" --raiz "$WCAIXA" --arquivo fonte.cjs \
      --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria.sh'
  tem "nomeia o bash do WSL" "nao-verificavel: bash do WSL"
else
  echo "  so-windows caso 17 (bash do WSL em System32): o lancador do WSL so existe no Windows"
fi

echo
echo "== 9. erro de uso: nunca silencioso, nunca 0 =="
exige 1 "sem argumento nenhum imprime o uso" node "$SCRIPT"
tem "o uso nomeia --arquivo" "--arquivo"
tem "o uso nomeia --de"      "--de "
tem "o uso nomeia --para"    "--para "
tem "o uso nomeia --bateria" "--bateria"

exige 1 "--de igual a --para recusa (nao inverte nada)" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(2);' --bateria 'bash bateria.sh'
exige 1 "--de vazio recusa" \
  CHK --arquivo fonte.cjs --de '' --para 'x' --bateria 'bash bateria.sh'
exige 1 "arquivo inexistente recusa" \
  CHK --arquivo nao-existe.cjs --de 'a' --para 'b' --bateria 'bash bateria.sh'
exige 1 "falta --bateria recusa" \
  CHK --arquivo fonte.cjs --de 'a' --para 'b'

echo
echo "== 9b. a fronteira do piso e da razao, sem cronometro nenhum =="
# Estes casos chamam a decisao DIRETO, com numeros fixos. Existem porque os casos
# 10 e 12 abaixo dependem de relogio de parede, e relogio sob carga move o
# veredito: em 2026-08-26 duas varreduras da MESMA arvore deram placares
# diferentes, uma com esta bateria vermelha e outra com zero vermelhas (#121).
# Fronteira se prova com entrada. O que sobra de cronometro nos casos 10 e 12 e
# so a prova de que o fio inteiro liga.
# `cygpath -m` porque o node no Windows nao resolve caminho POSIX do Git Bash:
# require('/c/...') sai `Cannot find module`. O -m devolve C:/... com barra
# normal, que o node aceita e o bash nao estraga com escape.
SCRIPT_WIN="$(cygpath -m "$SCRIPT" 2>/dev/null || printf '%s' "$SCRIPT")"
puro() { node -e "process.stdout.write(String(require('$SCRIPT_WIN').suspeitaDeCorte($1, $2)))"; }
igual_puro() {
  local rotulo="$1" got="$2" want="$3"
  if [ "$got" = "$want" ]; then ok=$((ok+1)); printf '  ok    %s
' "$rotulo"
  else falhou=$((falhou+1)); printf '  FALHA %s (esperava %s, veio %s)
' "$rotulo" "$want" "$got"; fi
}
igual_puro "a fronteira do piso: 1000 dispara, 999 nao (999)" "$(puro 999 50)"    "false"
igual_puro "a fronteira do piso: 1000 dispara, 999 nao (1000)" "$(puro 1000 99)"  "true"
igual_puro "a fronteira da razao: 10% exato NAO dispara"       "$(puro 1000 100)" "false"
igual_puro "a fronteira da razao: um abaixo de 10% dispara"    "$(puro 1000 99)"  "true"
igual_puro "baseline longo, pos folgada: nao dispara"          "$(puro 5000 600)" "false"
igual_puro "baseline longo, pos curtissima: dispara"           "$(puro 5000 499)" "true"
igual_puro "pos igual ao baseline: nunca dispara"              "$(puro 5000 5000)" "false"
igual_puro "baseline zero: nao dispara"                        "$(puro 0 0)"      "false"

echo
echo "== 9c. a trava do pulo duplo, provada com numero =="
for n in 0 1; do
  if veredito_pulos "$n"; then ok=$((ok+1)); printf '  ok    %s pulo(s) nao reprova
' "$n"
  else falhou=$((falhou+1)); printf '  FALHA %s pulo(s) reprovou e nao devia
' "$n"; fi
done
for n in 2 3; do
  if veredito_pulos "$n"; then falhou=$((falhou+1)); printf '  FALHA %s pulos passou e nao devia
' "$n"
  else ok=$((ok+1)); printf '  ok    %s pulos reprova
' "$n"; fi
done

echo "== 9d. o anuncio esta LIGADO nos casos e2e, e anuncia em vez de reprovar =="
# Duas provas, e as duas precisam existir.
#
# (a) COMPORTAMENTO: chamo exige_e2e com uma saida fabricada em que a
#     pre-condicao de tempo NAO vale, e exijo que ela ANUNCIE em vez de contar
#     falha. Deterministico — nao depende de a maquina estar ocupada.
#
# (b) FIACAO: confiro que os casos 10 e 12 chamam exige_e2e, e nao o exige puro.
#     Isto e grep de fonte, que normalmente nao prova nada — aqui prova a UNICA
#     coisa que (a) nao alcanca. Na primeira versao desta entrega o exige_e2e
#     ficou definido e nunca chamado: mecanismo inteiro morto, bateria verde, e
#     sob carga ela saiu `falhou: 3` com a mesma cara do defeito que conserta.
falso_conferidor() {
  # Finge o conferir-mutacao.cjs: imprime um baseline ABAIXO do piso e sai 0.
  printf 'ok: bateria VERMELHA com o comportamento invertido (exit 1).
'
  printf '    Baseline: 500 ms (exit 0) → Mutação: 40 ms (exit 1)
'
  return 0
}
antes_ok=$ok; antes_falhou=$falhou; antes_pulos=$pulados_e2e
exige_e2e 5 "fixture: baseline abaixo do piso quando o caso precisa de ACIMA" acima-do-piso falso_conferidor
if [ "$falhou" -eq "$antes_falhou" ] && [ "$pulados_e2e" -eq "$((antes_pulos+1))" ]; then
  ok=$((ok+1)); printf '  ok    anunciou em vez de reprovar, e contou o pulo
'
else
  falhou=$((falhou+1)); printf '  FALHA devia anunciar: falhou %s->%s, pulos %s->%s
' "$antes_falhou" "$falhou" "$antes_pulos" "$pulados_e2e"
fi
pulados_e2e=$antes_pulos; ultimo_pulou=0   # o fixture nao suja o contador real

for alvo in 'pós-mutação curta demais' 'baseline < 1s não dispara'; do
  if grep -F "$alvo" "$0" | grep -q '^exige_e2e '; then
    ok=$((ok+1)); printf '  ok    o caso "%s" chama exige_e2e
' "$alvo"
  else
    falhou=$((falhou+1)); printf '  FALHA o caso "%s" NAO chama exige_e2e — o anuncio esta desligado
' "$alvo"
  fi
done

echo "== 10. suspeita de corte de shell: pós-mutação desproporcionalmente curta =="
# Fixture que simula o defeito de 2026-08-24: baseline ~2s, pós-mutação morre em ~10ms
cat > "$CAIXA/shell-lento.cjs" <<'FONTE'
#!/usr/bin/env node
const valor = process.argv[2] || '';
console.log('ok');
FONTE
cp "$CAIXA/shell-lento.cjs" "$S/shell-lento.pristino"

exige_e2e 5 "pós-mutação curta demais (< 10% baseline) dispara exit=5" acima-do-piso \
  CHK --arquivo shell-lento.cjs --de "console.log('ok');" \
      --para "console.log('ERRO-MUTACAO'); console.log('ok');" \
      --bateria 'bash bateria-lenta-ou-falha.sh' --timeout 15000
tem_se_rodou "relata SUSPEITA DE CORTE DE SHELL" "SUSPEITA DE CORTE"
tem_se_rodou "mostra as duas duracoes" "Baseline:"
tem_se_rodou "diz como confirmar" "Confirme rodando"

if ! cmp -s "$CAIXA/shell-lento.cjs" "$S/shell-lento.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: shell-lento.cjs nao foi restaurado apos recusa\n'
  cp "$S/shell-lento.pristino" "$CAIXA/shell-lento.cjs"
else
  ok=$((ok+1)); printf '  ok    shell-lento.cjs restaurado apos recusa\n'
fi

echo
echo "== 12. baseline abaixo do piso absoluto (1000ms) — heurística não dispara =="
# Bateria que roda rápido (~100ms) no baseline. Mesmo que pós-mutação saia em ~10ms
# (razão 0.1 = 10%), o baseline abaixo de 1s faz a heurística NÃO disparar.
cat > "$CAIXA/bateria-rapida.sh" <<'BAT'
#!/bin/bash
# Se tem marca, sai quase instantaneamente com erro; senao, sai rápido em 100ms
if grep -q 'MARCA-RÁPIDO' fonte-rapida.cjs; then
  exit 1
fi
sleep 0.1
exit 0
BAT

cat > "$CAIXA/fonte-rapida.cjs" <<'FONTE'
#!/usr/bin/env node
const x = 1;
FONTE
cp "$CAIXA/fonte-rapida.cjs" "$S/fonte-rapida.pristino"

exige_e2e 0 "baseline < 1s não dispara heurística mesmo com razão 0.1" abaixo-do-piso \
  CHK --arquivo fonte-rapida.cjs --de "const x = 1;" --para "const x = 1; // MARCA-RÁPIDO" \
      --bateria 'bash bateria-rapida.sh' --timeout 5000
tem_se_rodou "aprova normalmente" "ok: bateria VERMELHA"
nao_tem_se_rodou "não reclama de corte" "SUSPEITA"
tem_se_rodou "baseline e pós no log" "Baseline:"

if ! cmp -s "$CAIXA/fonte-rapida.cjs" "$S/fonte-rapida.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-rapida.cjs nao foi restaurado apos mutacao\n'
  cp "$S/fonte-rapida.pristino" "$CAIXA/fonte-rapida.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-rapida.cjs restaurado apos mutacao\n'
fi

echo
echo "== 13. bateria VERDE e rápida: o 2 vence o 5, e a ordem é o que decide =="
# A heurística de corte de shell (caso 10) e a recusa por bateria verde (caso 4)
# podem disparar na MESMA execução: pós-mutação verde E desproporcionalmente
# rápida. O veredito correto é 2 — "esta bateria não mede o conserto" — porque
# bateria que aprovou o fonte invertido já está condenada, e a duração não muda
# isso. O 5 diria "a bateria saiu != 0, mas rápido demais", afirmando sobre a
# execução algo que não aconteceu.
#
# Este caso existe porque a primeira versão da heurística ficava ANTES do ramo
# do exit 2 e devolvia 5 aqui. Inverter a ordem é o conserto; sem este caso,
# alguém inverte de novo e a suíte não acusa.
cat > "$CAIXA/bateria-verde-rapida.sh" <<'BAT'
#!/bin/bash
# Com a marca (fonte mutado): sai VERDE quase instantaneamente.
# Sem a marca (baseline): sai VERDE, porém devagar — acima do piso de 1 s.
if grep -q 'MARCA-VERDE-RAPIDO' fonte-verde.cjs; then
  exit 0
fi
sleep 2
exit 0
BAT

cat > "$CAIXA/fonte-verde.cjs" <<'FONTE'
#!/usr/bin/env node
const y = 2;
FONTE
cp "$CAIXA/fonte-verde.cjs" "$S/fonte-verde.pristino"

exige 2 "verde e rápida recusa por bateria VERDE (2), não por corte de shell (5)" \
  CHK --arquivo fonte-verde.cjs --de "const y = 2;" --para "const y = 2; // MARCA-VERDE-RAPIDO" \
      --bateria 'bash bateria-verde-rapida.sh' --timeout 10000
tem "acusa a bateria verde" "RECUSADO: bateria VERDE"
nao_tem "não confunde com corte de shell" "SUSPEITA DE CORTE"

if ! cmp -s "$CAIXA/fonte-verde.cjs" "$S/fonte-verde.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-verde.cjs nao foi restaurado apos recusa\n'
  cp "$S/fonte-verde.pristino" "$CAIXA/fonte-verde.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-verde.cjs restaurado apos recusa\n'
fi

echo
# O escape do anuncio se fecha aqui. Um caso e2e pulado e a maquina ocupada; os
# DOIS pulados na mesma execucao e a maquina ocupada demais para essa medicao
# significar alguma coisa, e isso tem de parar o placar — senao "anuncia em vez
# de reprovar" vira "nunca reprova".
if ! veredito_pulos "$pulados_e2e"; then
  falhou=$((falhou+1))
  printf '  FALHA os DOIS casos e2e de tempo foram pulados na mesma execucao
'
  printf '        a maquina estava ocupada demais para esta medicao valer — rode de novo com a maquina livre
'
else
  ok=$((ok+1)); printf '  ok    pular os dois e2e na mesma execucao reprova (pulados=%s)
' "$pulados_e2e"
fi

echo
echo "== 14. bateria colapsou: baseline 34 ok, mutada 0 ok E 0 falhou (nada tentado) =="
# Bateria que imprime placar e falha quando o comportamento inverte.
# Baseline: ok=34 falhou=0 (exit=0)
# Mutacao: ok=0 falhou=0 (exit=1) — nenhuma asserção foi sequer TENTADA, e e'
# isso (nao a proporcao) que a guarda nova mede: ok=0 E falhou=0 e' a marca de
# "o mecanismo morreu", diferente de ok=0 falhou=N (rodou tudo e falhou tudo).
cat > "$CAIXA/bateria-com-placar.sh" <<'BAT'
#!/bin/bash
# Simula uma bateria que conta asserções e imprime o placar
if grep -q 'COMPORTAMENTO-MUTADO' fonte-com-placar.cjs; then
  # Mutacao fez a bateria quebrar: nenhuma asserção sequer rodou
  echo "ok: 0   falhou: 0"
  exit 1
fi
# Baseline: bateria rodou normalmente
echo "ok: 34   falhou: 0"
exit 0
BAT

cat > "$CAIXA/fonte-com-placar.cjs" <<'FONTE'
#!/usr/bin/env node
const comportamento = true;
FONTE
cp "$CAIXA/fonte-com-placar.cjs" "$S/fonte-com-placar.pristino"

exige 6 "colapso (ok=0 e falhou=0) derruba a bateria toda" \
  CHK --arquivo fonte-com-placar.cjs --de "const comportamento = true;" \
      --para "const comportamento = true; // COMPORTAMENTO-MUTADO" \
      --bateria 'bash bateria-com-placar.sh'
tem "informa o colapso" "a bateria colapsou"
tem "mostra placar do baseline" "ok=34"
tem "mostra placar da pos-mutacao" "ok=0"

if ! cmp -s "$CAIXA/fonte-com-placar.cjs" "$S/fonte-com-placar.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-com-placar.cjs nao foi restaurado\n'
  cp "$S/fonte-com-placar.pristino" "$CAIXA/fonte-com-placar.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-com-placar.cjs restaurado\n'
fi

echo
echo "== 14b. T12 (2026-09-11): bateria pequena e focada aprova, nao colapsa =="
# O caso que motivou a reescrita: 13 assercoes (fiel a
# hooks/testa-principal-atrasado.sh), a mutacao derruba EXATAMENTE as 3 que
# medem o comportamento mutado, e as outras 10 sobrevivem verdes. 3/13 = 23%,
# a proporcao fixa (>20%) recusava isto com exit 6; a guarda nova aprova,
# porque sobrou asserção viva (falhou=3, nao ok=0-e-falhou=0).
cat > "$CAIXA/bateria-t12.sh" <<'BAT'
#!/bin/bash
if grep -q 'MUTACAO-T12' fonte-t12.cjs; then
  # 3 das 13 assercoes mediam o comportamento mutado e falham; 10 sobrevivem.
  echo "ok: 10   falhou: 3"
  exit 1
fi
echo "ok: 13   falhou: 0"
exit 0
BAT

cat > "$CAIXA/fonte-t12.cjs" <<'FONTE'
#!/usr/bin/env node
const atras = 1;
FONTE
cp "$CAIXA/fonte-t12.cjs" "$S/fonte-t12.pristino"

exige 0 "3 de 13 derrubadas (23%) aprova como VERMELHA, nao colapsa" \
  CHK --arquivo fonte-t12.cjs --de "const atras = 1;" --para "const atras = 1; // MUTACAO-T12" \
      --bateria 'bash bateria-t12.sh'
tem "diz VERMELHA" "VERMELHA"
nao_tem "nao acusa colapso" "a bateria colapsou"

if ! cmp -s "$CAIXA/fonte-t12.cjs" "$S/fonte-t12.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-t12.cjs nao foi restaurado\n'
  cp "$S/fonte-t12.pristino" "$CAIXA/fonte-t12.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-t12.cjs restaurado\n'
fi

echo
echo "== 14c. colapso via placar AUSENTE: a bateria para de se reportar =="
# A outra forma do mesmo colapso: a bateria sabe imprimir placar (imprimiu no
# baseline) e para de imprimir na pos-mutacao — sinal de ReferenceError /
# excecao nao tratada no MEIO da bateria, antes da linha final de placar.
# extrairPlacar devolve null para o lado pos, e isso tem que valer como
# colapso tanto quanto ok=0-e-falhou=0.
cat > "$CAIXA/bateria-crash-sem-placar.sh" <<'BAT'
#!/bin/bash
if grep -q 'CRASH-SEM-PLACAR' fonte-crash.cjs; then
  echo "node:internal/modules/cjs/loader: ReferenceError: x is not defined"
  exit 1
fi
echo "ok: 5   falhou: 0"
exit 0
BAT

cat > "$CAIXA/fonte-crash.cjs" <<'FONTE'
#!/usr/bin/env node
const w = 4;
FONTE
cp "$CAIXA/fonte-crash.cjs" "$S/fonte-crash.pristino"

exige 6 "crash sem placar nenhum tambem e colapso" \
  CHK --arquivo fonte-crash.cjs --de "const w = 4;" --para "const w = 4; // CRASH-SEM-PLACAR" \
      --bateria 'bash bateria-crash-sem-placar.sh'
tem "informa o colapso" "a bateria colapsou"
tem "diz que o placar sumiu" "placar ausente"

if ! cmp -s "$CAIXA/fonte-crash.cjs" "$S/fonte-crash.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-crash.cjs nao foi restaurado\n'
  cp "$S/fonte-crash.pristino" "$CAIXA/fonte-crash.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-crash.cjs restaurado\n'
fi

echo
echo "== 14d. mutacao que quebra a sintaxe do fonte e colapso, sem rodar a bateria =="
# 2026-11-08 (fluxo busca-doc): um --de com // perdeu uma barra no Git Bash, o
# fonte mutado ficou com SyntaxError, todos os casos sairam 1 e a catraca aprovou
# como VERMELHA. A conferencia de sintaxe (node --check / bash -n) roda antes da
# bateria pos-mutacao. A sentinela fica em $S, fora da caixa e da copia que a
# catraca faz: se a bateria rodasse depois da mutacao, ela apareceria aqui.
rm -f "$S/sentinela-sintaxe"
cat > "$CAIXA/bateria-sintaxe.sh" <<BAT
#!/bin/bash
if grep -q 'w2 = ;' fonte-sintaxe.cjs; then
  touch '$S/sentinela-sintaxe'
  exit 1
fi
exit 0
BAT
printf 'const w2 = 4;\n' > "$CAIXA/fonte-sintaxe.cjs"
cp "$CAIXA/fonte-sintaxe.cjs" "$S/fonte-sintaxe.pristino"

exige 6 "mutacao que quebra a sintaxe do .cjs sai 6" \
  CHK --arquivo fonte-sintaxe.cjs --de "const w2 = 4;" --para "const w2 = ;" \
      --bateria 'bash bateria-sintaxe.sh'
tem "diz que a mutacao quebrou a sintaxe do .cjs" "quebrou a sintaxe de fonte-sintaxe.cjs"
tem "cita o SyntaxError do node" "SyntaxError"
if [ -e "$S/sentinela-sintaxe" ]; then
  falhou=$((falhou+1)); printf '  FALHA: a bateria rodou depois da mutacao que quebrou a sintaxe\n'
else
  ok=$((ok+1)); printf '  ok    a bateria nao rodou depois da mutacao (sentinela ausente)\n'
fi
if ! cmp -s "$CAIXA/fonte-sintaxe.cjs" "$S/fonte-sintaxe.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-sintaxe.cjs nao foi restaurado\n'
  cp "$S/fonte-sintaxe.pristino" "$CAIXA/fonte-sintaxe.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-sintaxe.cjs restaurado\n'
fi

cat > "$CAIXA/bateria-sintaxe-sh.sh" <<'BAT'
#!/bin/bash
if grep -q 'if then' fonte-sintaxe.sh; then exit 1; fi
exit 0
BAT
printf 'echo ok\n' > "$CAIXA/fonte-sintaxe.sh"
exige 6 "mutacao que quebra a sintaxe do .sh sai 6" \
  CHK --arquivo fonte-sintaxe.sh --de "echo ok" --para "if then" \
      --bateria 'bash bateria-sintaxe-sh.sh'
tem "diz que a mutacao quebrou a sintaxe do .sh" "quebrou a sintaxe de fonte-sintaxe.sh"

cat > "$CAIXA/bateria-ja-invalido.sh" <<'BAT'
#!/bin/bash
if grep -q 'MARCA-JA-INVALIDO' fonte-ja-invalido.cjs; then exit 1; fi
exit 0
BAT
printf 'const z = ;\nconst y3 = 1;\n' > "$CAIXA/fonte-ja-invalido.cjs"
exige 0 "fonte que ja nao carregava antes segue sem conferencia e aprova a VERMELHA" \
  CHK --arquivo fonte-ja-invalido.cjs --de "const y3 = 1;" --para "const y3 = 1; // MARCA-JA-INVALIDO" \
      --bateria 'bash bateria-ja-invalido.sh'
nao_tem "nao acusa sintaxe quebrada pela mutacao" "quebrou a sintaxe"

# A primeira linha do node --check e o caminho do fonte; com "error" no caminho,
# a recusa tem de citar a linha do SyntaxError, nao o caminho.
mkdir -p "$CAIXA/errors-repo"
printf 'const w5 = 4;\n' > "$CAIXA/errors-repo/f.cjs"
cat > "$CAIXA/bateria-errors.sh" <<'BAT'
#!/bin/bash
if grep -q 'w5 = ;' errors-repo/f.cjs; then exit 1; fi
exit 0
BAT
exige 6 "sintaxe quebrada com 'error' no caminho do fonte sai 6" \
  CHK --arquivo errors-repo/f.cjs --de "const w5 = 4;" --para "const w5 = ;" \
      --bateria 'bash bateria-errors.sh'
tem "com 'error' no caminho, cita a linha do SyntaxError" "^  SyntaxError: "

echo
echo "== 15. queda pequena de asserções (1 de 34): aprova como VERMELHA =="
# Mesma bateria, mas mutacao que derruba 1 asserção de 34 (2.9%, abaixo de 20%)
cat > "$CAIXA/bateria-queda-pequena.sh" <<'BAT'
#!/bin/bash
if grep -q 'PEQUENA-MUTACAO' fonte-pequena.cjs; then
  # Mutacao derrubou 1 de 34 asserções (queda pequena: 2.9%)
  echo "ok: 33   falhou: 1"
  exit 1
fi
echo "ok: 34   falhou: 0"
exit 0
BAT

cat > "$CAIXA/fonte-pequena.cjs" <<'FONTE'
#!/usr/bin/env node
const x = 1;
FONTE
cp "$CAIXA/fonte-pequena.cjs" "$S/fonte-pequena.pristino"

exige 0 "queda pequena aprova normalmente (VERMELHA)" \
  CHK --arquivo fonte-pequena.cjs --de "const x = 1;" --para "const x = 1; // PEQUENA-MUTACAO" \
      --bateria 'bash bateria-queda-pequena.sh'
tem "diz VERMELHA" "VERMELHA"
nao_tem "nao acusa colapso" "a bateria colapsou"

if ! cmp -s "$CAIXA/fonte-pequena.cjs" "$S/fonte-pequena.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-pequena.cjs nao foi restaurado\n'
  cp "$S/fonte-pequena.pristino" "$CAIXA/fonte-pequena.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-pequena.cjs restaurado\n'
fi

echo
echo "== 16. bateria sem placar reconhecivel: comportamento de hoje =="
# Bateria que nao imprime placar. Deve manter o comportamento atual.
cat > "$CAIXA/bateria-sem-placar.sh" <<'BAT'
#!/bin/bash
# Nao imprime placar nenhum
if grep -q 'SEM-PLACAR-MARCA' fonte-sem-placar.cjs; then
  exit 1
fi
exit 0
BAT

cat > "$CAIXA/fonte-sem-placar.cjs" <<'FONTE'
#!/usr/bin/env node
const y = 2;
FONTE
cp "$CAIXA/fonte-sem-placar.cjs" "$S/fonte-sem-placar.pristino"

exige 0 "sem placar reconhecivel aprova normalmente" \
  CHK --arquivo fonte-sem-placar.cjs --de "const y = 2;" --para "const y = 2; // SEM-PLACAR-MARCA" \
      --bateria 'bash bateria-sem-placar.sh'
tem "diz VERMELHA" "VERMELHA"
nao_tem "nao acusa colapso (sem placar para medir)" "a bateria colapsou"

if ! cmp -s "$CAIXA/fonte-sem-placar.cjs" "$S/fonte-sem-placar.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-sem-placar.cjs nao foi restaurado\n'
  cp "$S/fonte-sem-placar.pristino" "$CAIXA/fonte-sem-placar.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-sem-placar.cjs restaurado\n'
fi

echo
echo "== 17. placar aninhado: vale a ULTIMA linha de placar, nao a primeira =="
# Bateria que ecoa a saida de uma sub-bateria (placar da fixture no meio do
# stdout) antes do placar proprio, na ultima linha. Lendo a primeira
# ocorrencia, baseline=100 e mutacao=0 dariam exit 6 por engano; lendo a
# ultima, 34 -> 33 e queda pequena, aprovada como VERMELHA.
cat > "$CAIXA/bateria-aninhada.sh" <<'BAT'
#!/bin/bash
if grep -q 'ANINHADA-MUTACAO' fonte-aninhada.cjs; then
  echo "  (sub-bateria) ok: 0   falhou: 0"
  echo "ok: 33   falhou: 1"
  exit 1
fi
echo "  (sub-bateria) ok: 100   falhou: 0"
echo "ok: 34   falhou: 0"
exit 0
BAT

cat > "$CAIXA/fonte-aninhada.cjs" <<'FONTE'
#!/usr/bin/env node
const z = 3;
FONTE
cp "$CAIXA/fonte-aninhada.cjs" "$S/fonte-aninhada.pristino"

exige 0 "placar aninhado nao dispara colapso" \
  CHK --arquivo fonte-aninhada.cjs --de "const z = 3;" --para "const z = 3; // ANINHADA-MUTACAO" \
      --bateria 'bash bateria-aninhada.sh'
tem "diz VERMELHA" "VERMELHA"
nao_tem "nao acusa colapso (leu a ultima linha)" "a bateria colapsou"

if ! cmp -s "$CAIXA/fonte-aninhada.cjs" "$S/fonte-aninhada.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA: fonte-aninhada.cjs nao foi restaurado\n'
  cp "$S/fonte-aninhada.pristino" "$CAIXA/fonte-aninhada.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte-aninhada.cjs restaurado\n'
fi

echo
echo "== 20. D25: Python .pyc nao fica mutado com PYTHONDONTWRITEBYTECODE=1 =="
# Caso (c) — se Python 3 existir, testa que .pyc nao fica mutado quando valor muda.
# O interprete e resolvido UMA vez em $PY, executando o candidato (no Windows,
# python3 pode ser o stub da Store): e a forma que testa-dependencias-de-bateria.sh
# admite, e o fixture abaixo recebe o mesmo $PY exportado pelo ambiente.
PY=""
for cand in python3 python; do
  if command -v "$cand" >/dev/null 2>&1 && "$cand" -c 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)' >/dev/null 2>&1; then
    PY="$cand"; break
  fi
done
if [ -n "$PY" ]; then
  export PY
  # Criar modulo Python com valor inicial
  cat > "$CAIXA/mod.py" <<'PY'
VALOR = 1.5e9
PY

  # Criar bateria que importa o modulo e verifica seu valor
  cat > "$CAIXA/bateria-pyc.sh" <<'BAT'
#!/bin/bash
# A bateria importa mod.py e testa seu valor
# Baseline: VALOR deve ser 1.5e9
# Pos-mutacao (com mutacao em mod.py): VALOR sera 0.5e9 — bateria falha.
# $PY vem exportado pela bateria de fora (resolvedor unico de interprete).
#
# D5 (Issue #266): esta bateria roda numa COPIA temporaria da raiz (nao em
# $CAIXA) — o __pycache__ que ela criar ou deixar de criar so e' observavel
# pelo que ela mesma imprime no stdout, capturado em $SAIDA por `exige`.
"$PY" -c "import mod; exit(0 if mod.VALOR == 1.5e9 else 1)" 2>/dev/null
RC=$?
if [ -d __pycache__ ]; then
  printf 'PYCACHE_VISTO=sim\n'
else
  printf 'PYCACHE_VISTO=nao\n'
fi
exit $RC
BAT

  # Fixture: arquivo que sera' mutado no modulo
  cat > "$CAIXA/fonte-pyc.cjs" <<'FONTE'
#!/usr/bin/env node
// Dummy file para raiz da catraca
const x = 1;
FONTE
  cp "$CAIXA/fonte-pyc.cjs" "$S/fonte-pyc.pristino"
  cp "$CAIXA/mod.py" "$S/mod.py.pristino"

  # Mutacao: mudar o valor do modulo Python de 1.5e9 para 0.5e9 (mesmo tamanho)
  # Isso força Python a reimportar mod.py durante a pos-mutacao, que detectara' o valor diferente
  exige 0 "Python bytecode nao fica mutado: mod.py 1.5e9->0.5e9, depois sem __pycache__ (D25)" \
    CHK --arquivo mod.py --de "VALOR = 1.5e9" --para "VALOR = 0.5e9" \
        --bateria 'bash bateria-pyc.sh'
  tem "bateria VERMELHA (mutacao detectada)" "VERMELHA"
  nao_tem "sem aviso de colapso" "a bateria colapsou"

  # Verificar restauracao
  if ! cmp -s "$CAIXA/mod.py" "$S/mod.py.pristino"; then
    falhou=$((falhou+1)); printf '  FALHA: mod.py nao foi restaurado\n'
    cp "$S/mod.py.pristino" "$CAIXA/mod.py"
  else
    ok=$((ok+1)); printf '  ok    mod.py restaurado ao valor original\n'
  fi

  if ! cmp -s "$CAIXA/fonte-pyc.cjs" "$S/fonte-pyc.pristino"; then
    falhou=$((falhou+1)); printf '  FALHA: fonte-pyc.cjs nao foi restaurado\n'
    cp "$S/fonte-pyc.pristino" "$CAIXA/fonte-pyc.cjs"
  else
    ok=$((ok+1)); printf '  ok    fonte-pyc.cjs restaurado\n'
  fi

  # Verificar que nao ha' __pycache__: a bateria roda numa COPIA temporaria
  # (raizExecucao, D5/Issue #266), nunca em $CAIXA — o unico jeito honesto de
  # ver o efeito e' o que a propria bateria reportou no stdout, capturado em
  # $SAIDA por `exige` (uma linha por rodada: baseline e pos-mutacao).
  if [ "$(tr -d '\r' < "$SAIDA" | grep -c '^PYCACHE_VISTO=nao$')" -eq 2 ]; then
    ok=$((ok+1)); printf '  ok    nao ha __pycache__ nas duas rodadas (PYTHONDONTWRITEBYTECODE bloqueou .pyc)\n'
  else
    falhou=$((falhou+1)); printf '  FALHA: __pycache__ visto em pelo menos uma rodada (PYTHONDONTWRITEBYTECODE nao funcionou):\n'
    grep 'PYCACHE_VISTO' "$SAIDA" | sed 's/^/        | /'
  fi

  # Re-rodar bateria sobre fonte restaurado para confirmar que funciona
  (cd "$CAIXA" && bash bateria-pyc.sh >/dev/null 2>&1)
  if [ $? -eq 0 ]; then
    ok=$((ok+1)); printf '  ok    bateria re-rodada sobre fonte restaurado sai 0\n'
  else
    falhou=$((falhou+1)); printf '  FALHA: bateria nao aprova fonte restaurado\n'
  fi
else
  printf '  (pulado: sem Python 3)\n'
fi

echo
echo "== 21. D24: a bateria roda em bash no Windows, nao no cmd.exe =="
# Caso (a) — so onde ha' MSYS (Git Bash): a bateria 'touch marca-a; touch marca-b'
# entregue ao cmd.exe criaria um arquivo chamado 'touch' e outro 'marca-a;'
# (cmd nao separa comandos por ';'). Em bash, deixa marca-a e marca-b. A
# bateria sai 0 nas duas rodadas, entao a catraca diz "sobreviveu" (exit 2) —
# o que se mede aqui e' o SHELL, nao o veredito.
#
# D5 (Issue #266): a bateria roda numa COPIA temporaria da raiz, nao em
# $CAIXA — os arquivos que ela cria desaparecem com a copia antes deste
# script retomar o controle. A prova passa a ser o que a propria bateria
# reporta no stdout, capturado em $SAIDA por `exige`.
if uname -o 2>/dev/null | grep -q Msys; then
  exige 2 "D24 (a): bateria com ';' roda em bash (sobrevive, mas separa os comandos)" \
    CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
        --bateria 'touch marca-a; touch marca-b; if [ -f marca-a ] && [ -f marca-b ]; then echo MARCA_A_E_B_OK; fi; if [ -e touch ] || [ -e "marca-a;" ]; then echo VIROU_CMDEXE; fi; true'
  # A linha "bateria : <comando>" ecoa o --bateria LITERAL, que contem os
  # proprios marcadores como texto de comando (`echo MARCA_A_E_B_OK`) — uma
  # busca em $SAIDA inteiro casaria sempre, mesmo sem a bateria ter rodado.
  # Filtra essa linha antes de conferir o que a bateria de fato IMPRIMIU.
  SAIDA_SEM_ECO="$(grep -v '^bateria :' "$SAIDA")"
  if printf '%s\n' "$SAIDA_SEM_ECO" | grep -q 'MARCA_A_E_B_OK'; then
    ok=$((ok+1)); printf '  ok    D24 (a): marca-a e marca-b existem (bash separou os dois comandos)\n'
  else
    falhou=$((falhou+1)); printf '  FALHA D24 (a): marca-a/marca-b nao existem: a bateria nao rodou em bash\n'
  fi
  if printf '%s\n' "$SAIDA_SEM_ECO" | grep -q 'VIROU_CMDEXE'; then
    falhou=$((falhou+1)); printf '  FALHA D24 (a): arquivo "touch" ou "marca-a;" existe: a bateria foi ao cmd.exe\n'
  else
    ok=$((ok+1)); printf '  ok    D24 (a): nao existe arquivo "touch" nem "marca-a;" (nao foi o cmd.exe)\n'
  fi
else
  printf '  so-windows D24 (a): o shell que a bateria usa e o bash do MSYS (Git Bash); so existe no Windows\n'
fi

# Caso (b) — PYTHONDONTWRITEBYTECODE chega como '1' na bateria, no baseline E na
# pos-mutacao (a bateria imprime o valor no stdout e roda a bateria honesta).
#
# D5 (Issue #266): como a bateria roda numa copia temporaria (nao em $CAIXA),
# o efeito so e observavel pelo que ela imprime — capturado em $SAIDA por
# `exige` —, nao mais por um arquivo lido depois do fato.
cat > "$CAIXA/bateria-env.sh" <<'BAT'
#!/bin/bash
printf 'PYTHONDONTWRITEBYTECODE_VISTO=%s\n' "${PYTHONDONTWRITEBYTECODE-vazio}"
bash bateria.sh
BAT
exige 0 "D24/D25 (b): bateria honesta com PYTHONDONTWRITEBYTECODE gravado" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
      --bateria 'bash bateria-env.sh'
if [ "$(tr -d '\r' < "$SAIDA" | grep -c '^PYTHONDONTWRITEBYTECODE_VISTO=1$')" -eq 2 ]; then
  ok=$((ok+1)); printf '  ok    PYTHONDONTWRITEBYTECODE=1 aparece nas duas rodadas (baseline e mutacao)\n'
else
  falhou=$((falhou+1)); printf '  FALHA PYTHONDONTWRITEBYTECODE=1 nao aparece 2x na saida:\n'
  grep 'PYTHONDONTWRITEBYTECODE_VISTO' "$SAIDA" | sed 's/^/        | /'
fi
rm -f "$CAIXA/bateria-env.sh"

echo
echo "== 22. mutacao roda em copia: o arquivo real fica intocado durante a bateria mutada (Issue #266) =="
# D5 (Issue #266): a mutacao e as duas rodadas da bateria (baseline e
# pos-mutacao) rodam numa COPIA temporaria da raiz, nunca em $CAIXA — quem
# ler $CAIXA/fonte.cjs enquanto a catraca roda ve sempre o ORIGINAL. Prova
# por ENTRADA REAL, nao por leitura de codigo: dispara a catraca em
# BACKGROUND com uma bateria que dorme 2s (o baseline dorme os primeiros 2s,
# a mutacao entra so DEPOIS dele passar, e a pos-mutacao dorme outros 2s) e,
# NO MEIO da janela pos-mutacao (t=3s, dentro de [2,4)), le o fonte.cjs pelo
# MESMO caminho que --raiz aponta. Antes do D5 (`alvo` resolvia contra
# `raiz`), essa leitura veria o texto MUTADO — hoje ve sempre o original.
cat > "$CAIXA/bateria-lenta-2s.sh" <<'BAT'
#!/bin/bash
sleep 2
exit 0
BAT

CHK --arquivo fonte.cjs --de '// Fixture: recusa' --para '// MARCA-MUTADA' \
    --bateria 'bash bateria-lenta-2s.sh' > "$SAIDA" 2>&1 &
PID=$!

sleep 3
DURANTE="$(cat "$CAIXA/fonte.cjs")"
wait "$PID"
GOT=$?

if printf '%s' "$DURANTE" | grep -q '// Fixture: recusa'; then
  ok=$((ok+1)); printf '  ok    fonte real (%s) intocado durante a bateria mutada (marcador original presente)\n' "$CAIXA/fonte.cjs"
else
  falhou=$((falhou+1)); printf '  FALHA fonte real nao tem mais o marcador original (Issue #266 voltou):\n'
  printf '%s\n' "$DURANTE" | head -3 | sed 's/^/        | /'
fi
if printf '%s' "$DURANTE" | grep -q 'MARCA-MUTADA'; then
  falhou=$((falhou+1)); printf '  FALHA fonte real contem a marca MUTADA durante a execucao (Issue #266 voltou)\n'
else
  ok=$((ok+1)); printf '  ok    fonte real nao contem a marca mutada durante a execucao\n'
fi
if ! cmp -s "$CAIXA/fonte.cjs" "$PRISTINO"; then
  falhou=$((falhou+1)); printf '  FALHA fonte real diverge do pristino apos a catraca terminar\n'
  cp "$PRISTINO" "$CAIXA/fonte.cjs"
else
  ok=$((ok+1)); printf '  ok    fonte real bate com o pristino apos a catraca terminar\n'
fi
if [ "$GOT" -eq 2 ]; then
  ok=$((ok+1)); printf '  ok    a bateria em background terminou com o veredito esperado (exit=2: mutacao de comentario nao muda comportamento)\n'
else
  falhou=$((falhou+1)); printf '  FALHA a bateria em background terminou com exit inesperado: %s (esperava 2)\n' "$GOT"
  sed 's/^/        | /' "$SAIDA" | tail -6
fi
rm -f "$CAIXA/bateria-lenta-2s.sh"

echo
echo "== 23. a copia da mutacao continua sendo repositorio git (tarefa 20, Issue #266) =="
# Achado da integracao da tarefa 6 (2026-09-16): a tarefa 7 excluia '.git' da
# copia por completo, e qualquer bateria que consulta git dentro da arvore
# deixava de medir verde ali (medido: `bash hooks/testa-contexto-sessao.sh`
# saia `ok: 293 falhou: 0` na arvore real e `ok: 292 falhou: 1` dentro da
# copia). Fixture proprio: um repositorio git minimo, com um commit — a
# bateria exige `git rev-parse --show-toplevel` e `git show HEAD:<arquivo>`
# funcionando DENTRO da arvore copiada.
CAIXA_GIT="$S/caixa-git"; WCAIXA_GIT="$W/caixa-git"
mkdir -p "$CAIXA_GIT"
cat > "$CAIXA_GIT/bateria-git.sh" <<'BAT'
#!/bin/bash
set -e
git rev-parse --show-toplevel >/dev/null
git show HEAD:alvo.cjs | grep -q 'Fixture: recusa'
# Criterio 2 da tarefa 22: raiz checkout PRINCIPAL (nao worktree vinculado) --
# a copia tem de continuar principal, isto e, git-dir e git-common-dir
# resolvem para o MESMO caminho dentro dela.
GD="$(git rev-parse --git-dir)"
GCD="$(git rev-parse --git-common-dir)"
echo "checkout-principal: git-dir=$GD git-common-dir=$GCD"
if [ "$GD" != "$GCD" ]; then
  echo "FALHA: copia de checkout principal deveria ter git-dir == git-common-dir"
  exit 1
fi
BAT
(
  cd "$CAIXA_GIT" || exit 1
  git init -q
  git config user.email "test@test"
  git config user.name "Test"
  git config core.autocrlf false
  cat > alvo.cjs <<'FIX'
// Fixture: recusa
module.exports = function ok() { return true; };
FIX
  git add alvo.cjs bateria-git.sh
  git commit -q -m "commit inicial do fixture git"
)

OUT_GIT="$(node "$SCRIPT" --raiz "$WCAIXA_GIT" --arquivo alvo.cjs --de '// Fixture: recusa' --para '// MARCA-MUTADA' --bateria 'bash bateria-git.sh' 2>&1)"
GOT_GIT=$?

if printf '%s' "$OUT_GIT" | grep -q 'baseline NAO-VERDE'; then
  falhou=$((falhou+1)); printf '  FALHA baseline NAO-VERDE dentro da copia (regressao da tarefa 20 -- a copia deixou de ser repositorio git):\n'
  printf '%s\n' "$OUT_GIT" | tail -12 | sed 's/^/        | /'
elif printf '%s' "$OUT_GIT" | grep -q 'ok: baseline VERDE'; then
  ok=$((ok+1)); printf '  ok    baseline VERDE dentro da copia: git rev-parse e git show funcionam (copia continua sendo repositorio git)\n'
else
  falhou=$((falhou+1)); printf '  FALHA saida inesperada (nem baseline VERDE nem NAO-VERDE, exit=%s):\n' "$GOT_GIT"
  printf '%s\n' "$OUT_GIT" | tail -12 | sed 's/^/        | /'
fi

# A garantia da tarefa 7 nao pode regredir: a copia nao compartilha HEAD,
# index nem refs com a arvore real -- o fixture git original tem que continuar
# limpo (git status --porcelain vazio) depois da catraca terminar.
STATUS_GIT="$(cd "$CAIXA_GIT" && git status --porcelain)"
if [ -z "$STATUS_GIT" ]; then
  ok=$((ok+1)); printf '  ok    fixture git original sem alteracoes apos a catraca (git status --porcelain vazio -- copia nao compartilha HEAD/index/refs)\n'
else
  falhou=$((falhou+1)); printf '  FALHA fixture git original ficou sujo apos a catraca (copia pode estar compartilhando HEAD/index/refs):\n%s\n' "$STATUS_GIT"
fi

echo
echo "== 24. raiz worktree vinculado em branch nao-padrao: copia tambem e vinculada (tarefa 22, Issue #266) =="
# Achado do verificar (2026-09-16): a tarefa 20 materializava um `.git` UNICO
# na copia, misturando HEAD/index do worktree com config/refs do commondir --
# e o resultado tinha git-dir == git-common-dir na copia, ou seja, a copia de
# um worktree VINCULADO virava CHECKOUT PRINCIPAL (`estado.cjs iniciar` recusa
# com "checkout principal fora da branch padrao", e baterias que dependem
# disso saem `baseline NAO-VERDE`). Fixture: um repositorio principal com um
# commit, mais um worktree VINCULADO numa branch nao-padrao (`fluxo/x`) -- a
# bateria roda DENTRO do worktree vinculado (`--raiz` aponta pra ele) e
# confere que git-dir e git-common-dir DIFEREM dentro da copia, e que um
# `git branch` + `git commit` na copia nunca alcanca o repositorio real.
CAIXA_WT="$S/caixa-wt-principal"
mkdir -p "$CAIXA_WT"
(
  cd "$CAIXA_WT" || exit 1
  git init -q
  git config user.email "test@test"
  git config user.name "Test"
  git config core.autocrlf false
  cat > alvo.cjs <<'FIX'
// Fixture: recusa
module.exports = function ok() { return true; };
FIX
  git add alvo.cjs
  git commit -q -m "commit inicial do fixture git (checkout principal)"
)

LINKED="$S/caixa-wt-linked"; WLINKED="$W/caixa-wt-linked"
(
  cd "$CAIXA_WT" || exit 1
  git worktree add -q -b fluxo/x "$LINKED" >/dev/null
)
FLUXO_X_ANTES="$(cd "$CAIXA_WT" && git rev-parse fluxo/x)"

cat > "$LINKED/bateria-worktree.sh" <<'BAT'
#!/bin/bash
set -e
GD="$(git rev-parse --git-dir)"
GCD="$(git rev-parse --git-common-dir)"
# Forma Windows (drive-letter), a mesma que `git rev-parse` usa -- `pwd` puro
# no Git Bash devolve forma /c/... e um prefixo comparado nas formas erradas
# aprova "fora da copia" mesmo quando esta DENTRO (falso-negativo).
COPIA="$(pwd -W 2>/dev/null || pwd)"
echo "worktree-vinculado: git-dir=$GD git-common-dir=$GCD"
echo "COPIA=$COPIA"
if [ "$GD" = "$GCD" ]; then
  echo "FALHA: git-dir igual a git-common-dir (copia de worktree vinculado virou checkout principal)"
  exit 1
fi
case "$GD" in
  *conferir-mutacao-git-*) ;;
  *) echo "FALHA: git-dir nao esta no diretorio-irmao de metadados esperado: $GD"; exit 1 ;;
esac
case "$GCD" in
  *conferir-mutacao-git-*) ;;
  *) echo "FALHA: git-common-dir nao esta no diretorio-irmao de metadados esperado: $GCD"; exit 1 ;;
esac
case "$GD" in
  "$COPIA"/*) echo "FALHA: git-dir esta DENTRO da copia: $GD"; exit 1 ;;
esac
case "$GCD" in
  "$COPIA"/*) echo "FALHA: git-common-dir esta DENTRO da copia: $GCD"; exit 1 ;;
esac
META="$(dirname "$GD")"
echo "META=$META"
echo "== topo da copia (ls -A) =="
ls -A .
TOPOGIT="$(ls -A . | grep '^\.git' | tr '\n' ',')"
if [ "$TOPOGIT" != ".git," ]; then
  echo "FALHA: topo da copia tem entrada(s) .git* alem do arquivo .git: $TOPOGIT"
  exit 1
fi
if [ ! -f .git ]; then
  echo "FALHA: .git no topo da copia nao e um arquivo"
  exit 1
fi
git branch -f x-copia
git commit -q --allow-empty -m c
echo "vinculado-ok"
BAT

OUT_WT="$(node "$SCRIPT" --raiz "$WLINKED" --arquivo alvo.cjs --de '// Fixture: recusa' --para '// MARCA-MUTADA' --bateria 'bash bateria-worktree.sh' 2>&1)"
printf '%s\n' "$OUT_WT" | tail -30 | sed 's/^/        | /'

if printf '%s' "$OUT_WT" | grep -q 'FALHA'; then
  falhou=$((falhou+1)); printf '  FALHA a bateria dentro da copia reportou FALHA (ver saida acima)\n'
elif printf '%s' "$OUT_WT" | grep -q 'vinculado-ok'; then
  ok=$((ok+1)); printf '  ok    copia de worktree vinculado tambem e vinculada (git-dir != git-common-dir, ambos FORA da copia, topo da copia so tem o arquivo .git)\n'
else
  falhou=$((falhou+1)); printf '  FALHA saida inesperada — nem FALHA nem vinculado-ok (ver saida acima)\n'
fi

# Criterio 2 da emenda (2026-09-17): apos a catraca terminar, nem a copia nem o
# diretorio-irmao de metadados (META, capturado da saida da bateria acima)
# podem continuar existindo. So a PRIMEIRA ocorrencia (baseline) importa aqui
# -- a bateria roda duas vezes (baseline + pos-mutacao) mas ambas rodam DENTRO
# da mesma copia/mesmo META, entao os caminhos sao os mesmos nas duas.
COPIA_WT="$(printf '%s\n' "$OUT_WT" | grep '^COPIA=' | head -1 | cut -d= -f2-)"
META_WT="$(printf '%s\n' "$OUT_WT" | grep '^META=' | head -1 | cut -d= -f2-)"
if [ -z "$COPIA_WT" ] || [ -z "$META_WT" ]; then
  falhou=$((falhou+1)); printf '  FALHA nao consegui capturar COPIA/META da saida da bateria (COPIA=%s META=%s)\n' "$COPIA_WT" "$META_WT"
else
  case "$META_WT" in
    *conferir-mutacao-git-*) ;;
    *) falhou=$((falhou+1)); printf '  FALHA META capturado nao bate com o prefixo esperado: %s\n' "$META_WT" ;;
  esac
  if [ -e "$COPIA_WT" ]; then
    falhou=$((falhou+1)); printf '  FALHA a copia continua existindo apos a catraca: %s\n' "$COPIA_WT"
  else
    ok=$((ok+1)); printf '  ok    a copia nao existe mais apos a catraca: %s\n' "$COPIA_WT"
  fi
  if [ -e "$META_WT" ]; then
    falhou=$((falhou+1)); printf '  FALHA o diretorio-irmao de metadados continua existindo apos a catraca: %s\n' "$META_WT"
  else
    ok=$((ok+1)); printf '  ok    o diretorio-irmao de metadados nao existe mais apos a catraca: %s\n' "$META_WT"
  fi
fi

# O side effect nao pode alcancar o repositorio sandbox real: x-copia so' pode
# existir DENTRO da copia temporaria, e fluxo/x nao pode ter andado.
BRANCHES_REAIS="$(cd "$CAIXA_WT" && git branch --list x-copia)"
if [ -z "$BRANCHES_REAIS" ]; then
  ok=$((ok+1)); printf '  ok    x-copia nao existe no repositorio sandbox real\n'
else
  falhou=$((falhou+1)); printf '  FALHA x-copia vazou para o repositorio sandbox real: %s\n' "$BRANCHES_REAIS"
fi

FLUXO_X_DEPOIS="$(cd "$CAIXA_WT" && git rev-parse fluxo/x)"
if [ "$FLUXO_X_ANTES" = "$FLUXO_X_DEPOIS" ]; then
  ok=$((ok+1)); printf '  ok    fluxo/x nao andou (mesmo commit antes e depois da catraca): %s\n' "$FLUXO_X_DEPOIS"
else
  falhou=$((falhou+1)); printf '  FALHA fluxo/x andou -- antes=%s depois=%s\n' "$FLUXO_X_ANTES" "$FLUXO_X_DEPOIS"
fi

echo
echo "== 25. varredura de orfaos na abertura (tarefa 6, Issue #294.2) =="
# Seguranca (inegociavel): TMP/TEMP so' apontam para um sandbox PROPRIO deste
# teste (dentro de $S, apagado pelo trap de saida) -- a varredura NUNCA toca
# o $TEMP real da maquina. So' o processo FILHO (o node da catraca) recebe o
# override, via prefixo de variavel na chamada de CHK.
TMPORFAOS="$S/tmp-orfaos"; WTMPORFAOS="$(cygpath -m "$TMPORFAOS" 2>/dev/null || printf '%s' "$TMPORFAOS")"
mkdir -p "$TMPORFAOS"

mkdir -p "$TMPORFAOS/conferir-mutacao-VELHO"
mkdir -p "$TMPORFAOS/conferir-mutacao-git-VELHO"
mkdir -p "$TMPORFAOS/conferir-mutacao-NOVO"
mkdir -p "$TMPORFAOS/outra-coisa-velha"
: > "$TMPORFAOS/conferir-mutacao-ARQUIVO.txt"
# Forca mtime de 2 dias atras nos que tem de ser varridos (e no de prefixo
# errado e no arquivo, que tem de SOBREVIVER apesar da idade). conferir-mutacao-NOVO
# fica com mtime de agora (acabou de ser criado) -- e' o "diretorio da execucao
# corrente" que a funcao nunca pode apagar.
touch -d "2 days ago" "$TMPORFAOS/conferir-mutacao-VELHO" "$TMPORFAOS/conferir-mutacao-git-VELHO" \
  "$TMPORFAOS/outra-coisa-velha" "$TMPORFAOS/conferir-mutacao-ARQUIVO.txt"

cat > "$CAIXA/fonte-orfaos.cjs" <<'FONTE'
#!/usr/bin/env node
const x = 1;
FONTE
cat > "$CAIXA/bateria-orfaos.sh" <<'BAT'
#!/bin/bash
exit 0
BAT

TMP="$WTMPORFAOS" TEMP="$WTMPORFAOS" CHK --arquivo fonte-orfaos.cjs --de "const x = 1;" --para "const x = 2;" \
    --bateria 'bash bateria-orfaos.sh' > "$SAIDA" 2>&1
GOT_ORFAOS=$?
if [ "$GOT_ORFAOS" -eq 2 ]; then
  ok=$((ok+1)); printf '  ok    execucao com TMP/TEMP em sandbox roda normalmente (exit=2, bateria sempre verde)\n'
else
  falhou=$((falhou+1)); printf '  FALHA execucao com TMP/TEMP em sandbox: esperado exit=2, veio exit=%s\n' "$GOT_ORFAOS"
  sed 's/^/        | /' "$SAIDA" | tail -10
fi

if [ -e "$TMPORFAOS/conferir-mutacao-VELHO" ]; then
  falhou=$((falhou+1)); printf '  FALHA conferir-mutacao-VELHO (diretorio, 2 dias) deveria ter sido removido e continua existindo\n'
else
  ok=$((ok+1)); printf '  ok    conferir-mutacao-VELHO (diretorio, 2 dias) foi removido\n'
fi

if [ -e "$TMPORFAOS/conferir-mutacao-git-VELHO" ]; then
  falhou=$((falhou+1)); printf '  FALHA conferir-mutacao-git-VELHO (diretorio, 2 dias) deveria ter sido removido e continua existindo\n'
else
  ok=$((ok+1)); printf '  ok    conferir-mutacao-git-VELHO (diretorio, 2 dias) foi removido\n'
fi

if [ -d "$TMPORFAOS/conferir-mutacao-NOVO" ]; then
  ok=$((ok+1)); printf '  ok    conferir-mutacao-NOVO (mtime de agora) NAO foi removido\n'
else
  falhou=$((falhou+1)); printf '  FALHA conferir-mutacao-NOVO (mtime de agora) foi removido -- nunca pode apagar o diretorio da execucao corrente\n'
fi

if [ -d "$TMPORFAOS/outra-coisa-velha" ]; then
  ok=$((ok+1)); printf '  ok    outra-coisa-velha (prefixo errado, 2 dias) NAO foi removido\n'
else
  falhou=$((falhou+1)); printf '  FALHA outra-coisa-velha (prefixo errado) foi removido -- apenas o prefixo conferir-mutacao- pode ser varrido\n'
fi

if [ -f "$TMPORFAOS/conferir-mutacao-ARQUIVO.txt" ]; then
  ok=$((ok+1)); printf '  ok    conferir-mutacao-ARQUIVO.txt (arquivo, nao diretorio, 2 dias) NAO foi removido\n'
else
  falhou=$((falhou+1)); printf '  FALHA conferir-mutacao-ARQUIVO.txt (arquivo) foi removido -- apenas DIRETORIO pode ser varrido\n'
fi

# A propria execucao acima criou seu conferir-mutacao-<rand> dentro do
# sandbox (mkdtempSync usa os.tmpdir()) -- a limpeza de fim de execucao
# (armarLimpeza) ja apaga essa copia. Alem de conferir-mutacao-NOVO (plantado
# de proposito), nao pode sobrar mais nenhum diretorio conferir-mutacao-*.
SOBRAS_INESPERADAS="$(find "$TMPORFAOS" -maxdepth 1 -type d -name 'conferir-mutacao-*' ! -name 'conferir-mutacao-NOVO' 2>/dev/null)"
if [ -z "$SOBRAS_INESPERADAS" ]; then
  ok=$((ok+1)); printf '  ok    nenhum diretorio conferir-mutacao-* inesperado ficou para tras no sandbox\n'
else
  falhou=$((falhou+1)); printf '  FALHA sobrou diretorio inesperado no sandbox:\n%s\n' "$SOBRAS_INESPERADAS"
fi

echo
echo "== 26. raiz com node_modules como junction (Issue #378) =="
# `cpSync` recriava o link com `symlinkSync` sem tipo e morria com EPERM no
# Windows (criar symlink exige privilegio), saindo 1 sem veredito. Agora o
# script pula o link no filter e recria como junction, que nao exige privilegio.
# A junction aqui e' real: a bateria IMPORTA um modulo atraves dela, entao uma
# copia que perdesse o link (ou o deixasse quebrado) deixaria o baseline
# vermelho (exit 4) em vez de medir.
RJ="$S/raizj"; WRJ="$W/raizj"
ALVOJ="$S/modulos-alvo"; WALVOJ="$W/modulos-alvo"
mkdir -p "$RJ" "$ALVOJ/modulo-x"
cp "$CAIXA/fonte.cjs" "$RJ/fonte.cjs"
echo "module.exports = { marca: 'junction-ok' };" > "$ALVOJ/modulo-x/index.js"
cat > "$RJ/bateria.sh" <<'BAT'
#!/bin/bash
f=0
node -e "if (require('modulo-x').marca !== 'junction-ok') process.exit(1)" || f=1
node fonte.cjs valor >/dev/null 2>&1 || f=1
node fonte.cjs >/dev/null 2>&1; [ $? -eq 2 ] || f=1
echo "bateria da junction: falhou=$f"
exit $f
BAT
node -e "require('fs').symlinkSync(process.argv[1], process.argv[2], 'junction')" "$WALVOJ" "$WRJ/node_modules"
node "$SCRIPT" --raiz "$WRJ" --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
  --bateria 'bash bateria.sh' > "$SAIDA" 2>&1
GOTJ=$?
if [ "$GOTJ" -eq 0 ]; then
  ok=$((ok+1)); printf '  ok    raiz com node_modules como junction mede e sai 0\n'
else
  falhou=$((falhou+1)); printf '  FALHA raiz com node_modules como junction mede e sai 0: veio exit=%s\n' "$GOTJ"
  sed 's/^/        | /' "$SAIDA" | tail -8
fi
tem "a junction importou de verdade (baseline verde, mutacao vermelha)" "VERMELHA"
if [ -f "$ALVOJ/modulo-x/index.js" ]; then
  ok=$((ok+1)); printf '  ok    o alvo da junction original continua intacto apos a limpeza da copia\n'
else
  falhou=$((falhou+1)); printf '  FALHA a limpeza da copia apagou o conteudo apontado pela junction\n'
fi

echo
echo "== 26b. executavel de node_modules/.bin por link simbolico (Issue #901) =="
# O link virava arquivo comum na copia, e o require('./lib.js') dele apontava para .bin/.
# Criar link para arquivo no Windows exige privilegio: sem ele o caso nao se mede.
RB="$S/raizb"; WRB="$W/raizb"
mkdir -p "$RB/node_modules/.bin" "$RB/node_modules/ferramenta" "$RB/src"
echo 'module.exports = 1' > "$RB/node_modules/ferramenta/lib.js"
echo 'const n = require("./lib.js"); const v = require(process.cwd() + "/src/alvo.js"); process.exit(v === n ? 0 : 1)' > "$RB/node_modules/ferramenta/cli.js"
echo 'module.exports = 1' > "$RB/src/alvo.js"
if node -e "require('fs').symlinkSync('../ferramenta/cli.js', process.argv[1], 'file')" "$WRB/node_modules/.bin/ferramenta" 2>/dev/null; then
  node "$SCRIPT" --raiz "$WRB" --arquivo src/alvo.js --de 'exports = 1' --para 'exports = 2' \
    --bateria 'node node_modules/.bin/ferramenta' > "$SAIDA" 2>&1
  GOTB=$?
  if [ "$GOTB" -eq 0 ]; then
    ok=$((ok+1)); printf '  ok    executavel por link em .bin mede e sai 0\n'
  else
    falhou=$((falhou+1)); printf '  FALHA executavel por link em .bin mede e sai 0: veio exit=%s\n' "$GOTB"
    sed 's/^/        | /' "$SAIDA" | tail -8
  fi
  # A mutacao de um fonte citado por link atinge a copia, nunca o original.
  node -e "require('fs').symlinkSync('alvo.js', process.argv[1], 'file')" "$WRB/src/atalho.js"
  node "$SCRIPT" --raiz "$WRB" --arquivo src/atalho.js --de 'exports = 1' --para 'exports = 2' \
    --bateria 'node node_modules/.bin/ferramenta' > "$SAIDA" 2>&1
  GOTB=$?
  if [ "$GOTB" -eq 0 ] && [ "$(cat "$RB/src/alvo.js")" = 'module.exports = 1' ]; then
    ok=$((ok+1)); printf '  ok    mutar por link mede na copia e nao toca o arquivo original\n'
  else
    falhou=$((falhou+1)); printf '  FALHA mutar por link mede na copia e nao toca o arquivo original: veio exit=%s\n' "$GOTB"
  fi
else
  printf '  --    sem privilegio para criar link para arquivo: caso nao medido aqui\n'
fi

# Pasta de dentro da raiz por junction (nao pede privilegio): a mutacao fica na copia e e a que a bateria le.
RC="$S/raizc"; WRC="$W/raizc"
mkdir -p "$RC/lib" "$S/forac"
echo 'module.exports = 1' > "$RC/lib/alvo.js"; echo 'module.exports = 1' > "$S/forac/alvo.js"
node -e "require('fs').symlinkSync(process.argv[1], process.argv[2], 'junction')" "$WRC/lib" "$WRC/atalho"
node -e "require('fs').symlinkSync(process.argv[1], process.argv[2], 'junction')" "$W/forac" "$WRC/fora"
node "$SCRIPT" --raiz "$WRC" --arquivo atalho/alvo.js --de 'exports = 1' --para 'exports = 2' \
  --bateria 'node -e "process.exit(require(process.cwd()+String.fromCharCode(47)+\"lib/alvo.js\")-1)"' > "$SAIDA" 2>&1
GOTC=$?
if [ "$GOTC" -eq 0 ] && [ "$(cat "$RC/lib/alvo.js")" = 'module.exports = 1' ]; then
  ok=$((ok+1)); printf '  ok    mutar por link de pasta interna fica na copia\n'
else
  falhou=$((falhou+1)); printf '  FALHA mutar por link de pasta interna fica na copia: exit=%s, original=%s\n' "$GOTC" "$(cat "$RC/lib/alvo.js")"
  sed 's/^/        | /' "$SAIDA" | tail -8
fi
# Estado DURANTE a bateria: o original de fora nao pode ser tocado nem por instantes, entao recusa antes.
for A in fora/alvo.js "$WRC/lib/alvo.js"; do
  node "$SCRIPT" --raiz "$WRC" --arquivo "$A" --de 'exports = 1' --para 'exports = 2' --bateria 'node -e 0' > "$SAIDA" 2>&1
  GOTC=$?
  if [ "$GOTC" -eq 1 ] && grep -q 'para fora da c' "$SAIDA" && [ "$(cat "$S/forac/alvo.js" "$RC/lib/alvo.js" | sort -u)" = 'module.exports = 1' ]; then
    ok=$((ok+1)); printf '  ok    --arquivo que sai da copia e recusado\n'
  else
    falhou=$((falhou+1)); printf '  FALHA --arquivo que sai da copia e recusado (%s): exit=%s\n' "$A" "$GOTC"
  fi
done

echo
echo "== 27. junction quebrada na raiz: bloqueio de ambiente, nao stack trace (Issue #378) =="
RQ="$S/raizq"; WRQ="$W/raizq"
ALVOQ="$S/alvo-apagado"; WALVOQ="$W/alvo-apagado"
mkdir -p "$RQ" "$ALVOQ"
cp "$CAIXA/fonte.cjs" "$RQ/fonte.cjs"
node -e "require('fs').symlinkSync(process.argv[1], process.argv[2], 'junction')" "$WALVOQ" "$WRQ/node_modules"
rm -rf "$ALVOQ"
node "$SCRIPT" --raiz "$WRQ" --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' \
  --bateria 'bash bateria.sh' > "$SAIDA" 2> "$S/saida-q.err"
GOTQ=$?
if [ "$GOTQ" -eq 69 ]; then
  ok=$((ok+1)); printf '  ok    junction quebrada na raiz sai 69 nao-verificavel\n'
else
  falhou=$((falhou+1)); printf '  FALHA junction quebrada na raiz sai 69 nao-verificavel: veio exit=%s\n' "$GOTQ"
  sed 's/^/        | /' "$S/saida-q.err" | tail -6
fi
if head -1 "$S/saida-q.err" | grep -q '^nao-verificavel: copia da raiz falhou — '; then
  ok=$((ok+1)); printf '  ok    o stderr comeca por "nao-verificavel: copia da raiz falhou —"\n'
else
  falhou=$((falhou+1)); printf '  FALHA o stderr nao comeca pelo texto de nao-verificavel\n'
  sed 's/^/        | /' "$S/saida-q.err" | head -3
fi
if grep -q '    at ' "$S/saida-q.err"; then
  falhou=$((falhou+1)); printf '  FALHA o stderr tem stack trace (linha com "    at ")\n'
else
  ok=$((ok+1)); printf '  ok    o stderr nao tem stack trace\n'
fi

echo
echo "== 28. caso vermelho no meio de saida longa sai inteiro (Issue #378) =="
# O trecho geral da saida pos-mutacao mostra so as ultimas 20 linhas; quem
# confere a `fixture:` precisa do NOME do caso vermelho, que ficava escondido
# no meio. A bateria so fica vermelha com a mutacao aplicada.
cat > "$CAIXA/bateria-longa.sh" <<'BAT'
#!/bin/bash
seq 1 300 | sed 's/^/ok caso-/'
if grep -q 'process.exit(0);' fonte.cjs; then
  echo "FALHA caso-escondido-no-meio"
  printf '00:05 +3 -1: \033[31msoma dois numeros [E]\033[0m  \n'
  echo "ok caso com [E] no meio da linha"
  f=1
else
  f=0
fi
seq 301 600 | sed 's/^/ok caso-/'
exit $f
BAT
CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-longa.sh' > "$SAIDA" 2>&1
GOTL=$?
rm -f "$CAIXA/bateria-longa.sh"
cp "$PRISTINO" "$CAIXA/fonte.cjs"
CV="$(sed -n '/^--- casos vermelhos ---$/,$p' "$SAIDA")"
if [ "$GOTL" -eq 0 ] && printf '%s\n' "$CV" | grep -qx 'FALHA caso-escondido-no-meio'; then
  ok=$((ok+1)); printf '  ok    falha no meio de saida longa aparece em casos vermelhos\n'
else
  falhou=$((falhou+1)); printf '  FALHA falha no meio de saida longa aparece em casos vermelhos: exit=%s\n' "$GOTL"
  sed 's/^/        | /' "$SAIDA" | tail -12
fi
if [ "$(printf '%s\n' "$CV" | grep -c 'soma dois numeros \[E\]')" -eq 1 ] && ! printf '%s\n' "$CV" | grep -q 'no meio da linha'; then
  ok=$((ok+1)); printf '  ok    a linha do flutter test, com [E] no fim, aparece em casos vermelhos (#898)\n'
else
  falhou=$((falhou+1)); printf '  FALHA a linha do flutter test, com [E] no fim, nao apareceu sozinha em casos vermelhos\n'
fi
tem "o trecho geral continua truncado (a falha so aparece pela secao nova)" "linha(s) acima omitida(s)"
if [ "$(grep -c 'caso-escondido-no-meio' "$SAIDA")" -eq 1 ]; then
  ok=$((ok+1)); printf '  ok    a linha vermelha aparece uma vez so (fora do trecho truncado)\n'
else
  falhou=$((falhou+1)); printf '  FALHA a linha vermelha nao apareceu exatamente uma vez\n'
fi

echo
echo "== 29. D6 (#606): --baseline-para grava o verde, --baseline-de repassa sem rodar =="
# A bateria conta cada execucao num arquivo FORA da copia (CONTAGEM): assim se ve quantas
# vezes ela rodou, e nao so o exit. Por tras, a bateria honesta decide o veredito.
cat > "$CAIXA/bateria-conta.sh" <<'BAT'
#!/bin/bash
echo x >> "$CONTAGEM"
exec bash bateria.sh
BAT
export CONTAGEM="$S/contagem"
conta_exec(){ if [ -f "$CONTAGEM" ]; then wc -l < "$CONTAGEM" | tr -d ' '; else echo 0; fi; }

printf '%s' '{"status":1,"duracao":5,"stdout":"","stderr":""}' > "$S/base-vermelho.json"
printf '%s' 'isto nao e json' > "$S/base-ilegivel.json"
printf '%s' '{"status":0,"duracao":100,"stdout":"","stderr":""}' > "$S/base-verde.json"

# 29a: status 1 no arquivo — recusa com exit 4 antes de qualquer execucao da bateria.
rm -f "$CONTAGEM"
exige 4 "--baseline-de com status 1 recusa com exit=4" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-de "$W/base-vermelho.json"
tem "status 1 sai RECUSADO: baseline repassado ilegivel" "RECUSADO: baseline repassado ilegivel"
exige 0 "status 1 nao roda a bateria nenhuma vez" test "$(conta_exec)" -eq 0

# 29b: arquivo ilegivel e arquivo ausente recusam do mesmo jeito.
rm -f "$CONTAGEM"
exige 4 "--baseline-de com arquivo ilegivel recusa com exit=4" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-de "$W/base-ilegivel.json"
tem "ilegivel sai RECUSADO: baseline repassado ilegivel" "RECUSADO: baseline repassado ilegivel"
exige 4 "--baseline-de com arquivo ausente recusa com exit=4" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-de "$W/nao-existe.json"

# 29c: --baseline-para grava o verde; --baseline-de do arquivo gravado NAO roda a baseline de novo.
# Base + pos-mutacao + confirmacao = 3 execucoes; repassado = pos + confirmacao = 2.
rm -f "$CONTAGEM"
exige 0 "--baseline-para: mutacao vermelha e baseline gravado (3 execucoes)" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-para "$W/base-gravado.json"
exige 0 "--baseline-para grava JSON com \"status\":0" grep -q '"status":0' "$S/base-gravado.json"
exige 0 "--baseline-para: exatamente 3 execucoes da bateria" test "$(conta_exec)" -eq 3

rm -f "$CONTAGEM"
exige 0 "--baseline-de do arquivo gravado: mutacao vermelha, so 2 execucoes (sem baseline)" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-de "$W/base-gravado.json"
tem "a saida diz que o baseline foi repassado" "--- bateria baseline (repassado de"
exige 0 "--baseline-de: exatamente 2 execucoes da bateria" test "$(conta_exec)" -eq 2

# 29d: uso errado sai 1 antes de qualquer efeito (nada copiado, nada mutado).
exige 1 "--baseline-para e --baseline-de juntos: erro de uso, exit=1" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --baseline-para "$W/x.json" --baseline-de "$W/base-verde.json"
tem "diz que sao mutuamente exclusivas" "mutuamente exclusivas"
exige 1 "--baseline-de com --no-lugar: erro de uso, exit=1" \
  CHK --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria 'bash bateria-conta.sh' --no-lugar --baseline-de "$W/base-verde.json"

echo
echo "== 29e. baseline repassado carrega o placar: pos-mutacao sem placar e colapso (exit 6) =="
# O stdout do baseline gravado por --baseline-para e' o unico lugar onde o placar verde
# (ok: 5) sobrevive ate a pos-mutacao repassada por --baseline-de. Se esse stdout chegasse
# vazio ao baseline repassado, o colapso (ok: 0 falhou: 0) nao teria placar para comparar e
# o caso sairia diferente de 6. Achado 2 da revisao 1 do lote B, tarefa 8.
cat > "$CAIXA/bateria-colapsa.sh" <<'BAT'
#!/bin/bash
# Com a marca COLAPSO-MUTADO no fonte, a bateria colapsou: nenhuma asserção foi tentada.
if grep -q 'COLAPSO-MUTADO' fonte-colapso.cjs; then
  echo "ok: 0   falhou: 0"
  exit 1
fi
echo "ok: 5   falhou: 0"
exit 0
BAT
printf 'const comportamento = true;\n' > "$CAIXA/fonte-colapso.cjs"
cp "$CAIXA/fonte-colapso.cjs" "$S/fonte-colapso.pristino"

# Primeira chamada: grava o baseline verde antes de mutar. A pos-mutacao desta mesma
# chamada tambem colapsa, entao o exit e' 6; o que importa aqui e' o arquivo gravado.
rm -f "$S/base-placar.json"
exige 6 "--baseline-para grava o baseline verde antes do colapso da pos-mutacao (exit 6)" \
  CHK --arquivo fonte-colapso.cjs --de "const comportamento = true;" --para "const comportamento = true; // COLAPSO-MUTADO" --bateria 'bash bateria-colapsa.sh' --baseline-para "$W/base-placar.json"
exige 0 "o baseline gravado guarda o placar: stdout com 'ok: 5'" grep -q 'ok: 5' "$S/base-placar.json"

# Segunda chamada: repassa o baseline gravado. So a pos-mutacao roda a bateria, e colapsa.
exige 6 "baseline repassado com placar: pos-mutacao sem placar e colapso (exit 6)" \
  CHK --arquivo fonte-colapso.cjs --de "const comportamento = true;" --para "const comportamento = true; // COLAPSO-MUTADO" --bateria 'bash bateria-colapsa.sh' --baseline-de "$W/base-placar.json"
tem "informa o colapso" "a bateria colapsou"
tem "o placar do baseline repassado chega ao colapso (ok=5)" "ok=5"
nao_tem "nao diz placar ausente: o baseline trouxe o placar" "placar ausente"
if ! cmp -s "$CAIXA/fonte-colapso.cjs" "$S/fonte-colapso.pristino"; then
  falhou=$((falhou+1)); printf '  FALHA fonte-colapso.cjs nao foi restaurado\n'
else
  ok=$((ok+1)); printf '  ok    fonte-colapso.cjs restaurado\n'
fi

echo
echo "== 30. raiz em subpasta de repositorio git: a copia e o topo inteiro (plano lote-b, tarefa 6, D7, Issue #609) =="
# Monorepo: o app em app/ importa um irmao (../lib/x.js). Com a copia so da
# subpasta, o irmao nao existe na copia; com a copia do topo, existe. Fixture
# proprio: repositorio git com lib/x.js e app/teste.js. A bateria falha quando
# x.js esta mutado (module.exports = 2).
CAIXA_609="$S/caixa-609"; WCAIXA_609="$W/caixa-609"
mkdir -p "$CAIXA_609/app" "$CAIXA_609/lib"
printf 'module.exports = 1;\n' > "$CAIXA_609/lib/x.js"
cat > "$CAIXA_609/app/teste.js" <<'BAT'
if (require('../lib/x.js') !== 1) { console.log('ok: 0   falhou: 1'); process.exit(1); }
console.log('ok: 1   falhou: 0');
BAT
(
  cd "$CAIXA_609" || exit 1
  git init -q
  git config user.email "test@test"
  git config user.name "Test"
  git config core.autocrlf false
  git add lib/x.js app/teste.js
  git commit -q -m "commit inicial do fixture #609"
)

OUT_609="$(node "$SCRIPT" --raiz "$WCAIXA_609/app" --arquivo ../lib/x.js --de 'module.exports = 1;' --para 'module.exports = 2;' --bateria 'node teste.js' 2>&1)"
GOT_609=$?
if [ "$GOT_609" -eq 0 ] && printf '%s' "$OUT_609" | grep -q 'VERMELHA'; then
  ok=$((ok+1)); printf '  ok    #609: raiz app importando ../lib/x.js sai 0 sem --no-lugar (exit=%s, bateria VERMELHA)\n' "$GOT_609"
else
  falhou=$((falhou+1)); printf '  FALHA #609: raiz app importando ../lib/x.js sai 0 sem --no-lugar: veio exit=%s\n' "$GOT_609"
  printf '%s\n' "$OUT_609" | tail -12 | sed 's/^/        | /'
fi
STATUS_609="$(cd "$CAIXA_609" && git status --porcelain)"
if [ -z "$STATUS_609" ]; then
  ok=$((ok+1)); printf '  ok    #609: repositorio original sem alteracoes apos a catraca (copia do topo, nao o original)\n'
else
  falhou=$((falhou+1)); printf '  FALHA #609: repositorio original ficou sujo apos a catraca:\n%s\n' "$STATUS_609"
fi

# Vizinho 1: raiz fora de git. A copia continua so a raiz, como hoje: o irmao
# ../lib/x.js nao vai junto, e --arquivo nao existe na copia -> exit 1, antes da bateria.
CAIXA_FORA="$S/caixa-fora"; WCAIXA_FORA="$W/caixa-fora"
mkdir -p "$CAIXA_FORA/app" "$CAIXA_FORA/lib"
printf 'module.exports = 1;\n' > "$CAIXA_FORA/lib/x.js"
cp "$CAIXA_609/app/teste.js" "$CAIXA_FORA/app/teste.js"
OUT_FORA="$(node "$SCRIPT" --raiz "$WCAIXA_FORA/app" --arquivo ../lib/x.js --de 'module.exports = 1;' --para 'module.exports = 2;' --bateria 'node teste.js' 2>&1)"
GOT_FORA=$?
if [ "$GOT_FORA" -eq 1 ] && printf '%s' "$OUT_FORA" | grep -q 'erro: --arquivo n.*existe'; then
  ok=$((ok+1)); printf '  ok    vizinho: raiz fora de git copia so a raiz, como hoje (--arquivo nao existe na copia, exit=%s)\n' "$GOT_FORA"
else
  falhou=$((falhou+1)); printf '  FALHA vizinho: raiz fora de git deveria sair 1 com --arquivo nao existe: veio exit=%s\n' "$GOT_FORA"
  printf '%s\n' "$OUT_FORA" | tail -12 | sed 's/^/        | /'
fi

# Vizinho 2: raiz igual ao topo. Saida igual a de hoje: a copia do topo e a
# propria raiz; a bateria roda na raiz e vê o irmao sem subpasta no caminho.
OUT_TOPO="$(node "$SCRIPT" --raiz "$WCAIXA_609" --arquivo lib/x.js --de 'module.exports = 1;' --para 'module.exports = 2;' --bateria 'node app/teste.js' 2>&1)"
GOT_TOPO=$?
if [ "$GOT_TOPO" -eq 0 ] && printf '%s' "$OUT_TOPO" | grep -q 'VERMELHA'; then
  ok=$((ok+1)); printf '  ok    vizinho: raiz igual ao topo sai 0 com bateria VERMELHA (exit=%s)\n' "$GOT_TOPO"
else
  falhou=$((falhou+1)); printf '  FALHA vizinho: raiz igual ao topo deveria sair 0 VERMELHA: veio exit=%s\n' "$GOT_TOPO"
  printf '%s\n' "$OUT_TOPO" | tail -12 | sed 's/^/        | /'
fi

# Caso D5 (plano colheita-pos-2-1-0, tarefa 4): TMPDIR nao gravavel sai 69
# nao-verificavel ANTES do baseline. TMPDIR, TMP e TEMP apontam para pasta
# inexistente, so no ambiente deste processo node. A bateria cria uma sentinela:
# se ela rodasse, a sentinela existiria.
CHK_TMP_NAO_GRAVAVEL() { env TMPDIR="$W/nao-existe" TMP="$W/nao-existe" TEMP="$W/nao-existe" node "$SCRIPT" --raiz "$WCAIXA" --arquivo fonte.cjs --de 'process.exit(2);' --para 'process.exit(0);' --bateria "touch '$WCAIXA/sentinela-tmpdir'"; }
exige 69 "TMPDIR não gravável sai 69 nao-verificavel (preflight antes do baseline)" CHK_TMP_NAO_GRAVAVEL
tem "a saida traz nao-verificavel: TMPDIR não gravável" "nao-verificavel: TMPDIR não gravável"
if [ -e "$CAIXA/sentinela-tmpdir" ]; then
  falhou=$((falhou+1)); printf '  FALHA TMPDIR não gravável: a bateria rodou (sentinela criada)\n'
else
  ok=$((ok+1)); printf '  ok    TMPDIR não gravável: sentinela da bateria nao criada\n'
fi

echo "-----------------------------------------"
echo "ok: $ok   falhou: $falhou"
[ "$falhou" -eq 0 ]
