#!/bin/bash
# Bateria da condução no scripts/territorio.cjs (tarefa 4 do plano 2026-12-26-rainforest-conduz-protheus):
# as linhas `conducao:` do estagio, a chave `conducao` e `extensoes` no --json, a validação de
# `extensoes` em hooks/lib/territorio.cjs (validarForma) e o subcomando `local` (respostas do dev,
# D14 e D15). Repositório e configuração de mentira em mktemp -d, apagados por trap;
# CLAUDE_CONFIG_DIR, USERPROFILE e HOME apontam para dentro dela, e nenhum caso lê a config real.
# Uso: bash scripts/testa-territorio-conducao.sh
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
export CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR
FIX="$SRC/test/fixtures/territorio/conduzido/territorio.json"
ok=0; falhou=0
caso() { # rotulo, 0 = ok
  if [ "$2" = 0 ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1"; fi
}
T() { node "$SRC/scripts/territorio.cjs" "$@"; }
# eval: as expressões são literais escritas neste mesmo arquivo (nunca entrada externa); é o jeito
# de a bateria alterar um mapa de exemplo sem copiar um JSON inteiro para cada caso.
mapa() { # arquivo, expressao JS que altera `m` (o mapa) e regrava o mesmo arquivo
  node -e 'const fs=require("fs"); const f=process.argv[1]; const m=JSON.parse(fs.readFileSync(f,"utf8")); eval(process.argv[2]); fs.writeFileSync(f, JSON.stringify(m,null,2));' "$1" "$2"
}
prova() { # expressao JS sobre `o` (o JSON da saida, em stdin): exit 0 quando verdadeira
  node -e 'let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s); process.exit(eval(process.argv[1])?0:1)})' "$1"
}
campo() { # chave do arquivo local do dev (territorio conduzido)
  node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]))' "$LOC" "$1"
}

# Plugin conduzido: o mapa de exemplo, com o comando de verificar lendo a resposta sem_probat
# (assim o estagio mostra o valor gravado pelo `local`). O plugin caixa só existe para o
# agente obrigatorio resolver como disponivel; não tem territorio.json, então não é candidato.
PLUG="$RAIZ_SB/plugins/conduzido"; CAIXA="$RAIZ_SB/plugins/caixa"
mkdir -p "$PLUG" "$CAIXA" "$RAIZ_SB/cfg/plugins"
cp "$FIX" "$PLUG/territorio.json"
mapa "$PLUG/territorio.json" 'm.estagios.verificar.comandos[0].comando="echo {sem_probat} {arquivo}";'
printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUG" "$CAIXA" > "$RAIZ_SB/cfg/plugins/installed_plugins.json"

# Repositórios de mentira. RC é conduzido (trilho *.gates.json + ADVPL); RN tem ADVPL e não tem trilho;
# RV não tem território nenhum.
RC="$RAIZ_SB/rc"; mkdir -p "$RC/docs/plans"; : > "$RC/docs/plans/s.gates.json"; echo 'x' > "$RC/fonte.prw"; (cd "$RC" && git init -q)
RN="$RAIZ_SB/rn"; mkdir -p "$RN"; echo 'x' > "$RN/fonte.prw"
RV="$RAIZ_SB/rv"; mkdir -p "$RV"; echo 'x' > "$RV/LEIAME.txt"
LOC="$RAIZ_SB/.rainforest/territorios/conduzido.json"

echo "== 1. estagio executar em repositorio conduzido =="
out=$(T estagio executar --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(echo "$out" | head -1)" = 'territorio: conduzido' ] && [ "$(echo "$out" | sed -n 2p)" = 'conducao: rainforest' ]
caso "linha conducao rainforest sai logo depois de territorio" $?
echo "$out" | grep -qx 'conducao: escritor caixa:escritor exclusivo de .prw,.prx,.tlpp,.ch'
caso "linha conducao escritor com o escritor e as extensoes exclusivas" $?
echo "$out" | grep -qx 'conducao: todo despacho com model explicito, sonnet ou haiku'
caso "linha conducao exige model explicito sonnet ou haiku" $?
echo "$out" | grep -q '^conducao: referencia .*repo-conduzido\.md$'
caso "linha conducao referencia aponta para repo-conduzido.md" $?
echo "$out" | grep -qx 'agente: caixa:escritor obrigatorio=true mcp=orquestrador'
caso "o bloco do estagio continua completo (agentes)" $?

echo "== 2. estagio que o mapa nao declara =="
out=$(T estagio plano --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && echo "$out" | grep -qx 'estagio sem declaracao' && echo "$out" | grep -qx 'conducao: rainforest' && echo "$out" | grep -qx 'conducao: escritor caixa:escritor exclusivo de .prw,.prx,.tlpp,.ch'
caso "estagio sem declaracao no mapa ainda imprime as linhas conducao" $?

echo "== 3. repositorio nao conduzido =="
out=$(T estagio executar --raiz "$RN" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(echo "$out" | head -1)" = 'territorio: conduzido' ] && [ "$(echo "$out" | grep -c '^conducao:')" = 0 ]
caso "repo sem trilho: estagio sem nenhuma linha conducao" $?
out=$(T estagio executar --raiz "$RV" 2>&1); rc=$?
[ $rc = 0 ] && [ "$out" = 'sem territorio' ]
caso "repo sem territorio segue como hoje, sem conducao" $?

echo "== 4. --json em repositorio conduzido =="
json=$(T estagio executar --raiz "$RC" --json 2>/dev/null)
echo "$json" | prova 'o.conducao.escritor==="caixa:escritor" && o.conducao.extensoes_exclusivas.join()===".prw,.prx,.tlpp,.ch" && /repo-conduzido\.md$/.test(o.conducao.referencia)'
caso "--json conduzido: chave conducao com escritor, extensoes e referencia" $?
echo "$json" | prova 'Object.keys(o.conducao).join()==="escritor,extensoes_exclusivas,referencia" && o.territorio==="conduzido"'
caso "--json conduzido: so as tres chaves em conducao" $?

echo "== 5. --json em repositorio nao conduzido =="
json=$(T estagio executar --raiz "$RN" --json 2>/dev/null)
echo "$json" | prova '!("conducao" in o) && o.territorio==="conduzido"'
caso "--json nao conduzido: a chave conducao nao existe" $?

echo "== 6. extensoes repassado no --json; ausente nao aparece =="
json=$(T estagio executar --raiz "$RC" --json 2>/dev/null)
echo "$json" | prova 'o.itens.length===2 && o.itens[0].extensoes.join()===".prw,.prx,.tlpp,.ch" && o.itens[1].extensoes.length===4'
caso "--json repassa extensoes dos agentes" $?
PLUG2="$RAIZ_SB/plugins/semext"; mkdir -p "$PLUG2"; cp "$PLUG/territorio.json" "$PLUG2/territorio.json"
mapa "$PLUG2/territorio.json" 'for (const e of Object.values(m.estagios)) for (const k of ["agentes","comandos"]) for (const it of e[k]||[]) delete it.extensoes;'
CFG2="$RAIZ_SB/cfg2"; mkdir -p "$CFG2/plugins"
printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUG2" "$CAIXA" > "$CFG2/plugins/installed_plugins.json"
json=$(CLAUDE_CONFIG_DIR="$CFG2" node "$SRC/scripts/territorio.cjs" estagio executar --raiz "$RC" --json 2>/dev/null)
echo "$json" | prova 'o.itens.length===2 && o.itens.every(i=>!("extensoes" in i))'
caso "--json sem extensoes declaradas: o objeto dos itens nao muda" $?

echo "== 6b. conducao malformada: aviso uma vez, papel de sempre =="
PLUGM="$RAIZ_SB/plugins/malformado"; mkdir -p "$PLUGM"; cp "$PLUG/territorio.json" "$PLUGM/territorio.json"
mapa "$PLUGM/territorio.json" 'm.conducao.estado="nuvem";'
CFGM="$RAIZ_SB/cfgm"; mkdir -p "$CFGM/plugins"
printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUGM" "$CAIXA" > "$CFGM/plugins/installed_plugins.json"
out=$(CLAUDE_CONFIG_DIR="$CFGM" node "$SRC/scripts/territorio.cjs" estagio executar --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(echo "$out" | grep -c '^aviso: conducao ignorada')" = 1 ] && [ "$(echo "$out" | grep -c '^conducao:')" = 0 ]
caso "conducao malformada: um aviso so, exit 0 e nenhuma linha conducao" $?

echo "== 7. validarForma recusa extensoes malformado =="
ruim() { # nome da pasta, valor JS de extensoes do primeiro agente; devolve a CLAUDE_CONFIG_DIR do caso
  local d="$RAIZ_SB/plugins/$1" c="$RAIZ_SB/cfg-$1"
  mkdir -p "$d" "$c/plugins"; cp "$PLUG/territorio.json" "$d/territorio.json"
  mapa "$d/territorio.json" "m.estagios.executar.agentes[0].extensoes=$2;"
  printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$d" "$CAIXA" > "$c/plugins/installed_plugins.json"
  printf '%s' "$c"
}
for caso_ruim in 'ext-vazia|[]' 'ext-sem-ponto|["prw"]' 'ext-texto|"x"'; do
  nome="${caso_ruim%%|*}"; valor="${caso_ruim#*|}"
  C="$(ruim "$nome" "$valor")"
  out=$(CLAUDE_CONFIG_DIR="$C" node "$SRC/scripts/territorio.cjs" estagio executar --raiz "$RC" 2>&1); rc=$?
  [ $rc = 2 ] && echo "$out" | grep -q 'extensoes'
  caso "extensoes $valor recusado com exit 2 nomeando o campo" $?
done

echo "== 8. local: respostas do dev =="
out=$(T local ler --chave ambientes_proprios --raiz "$RC" 2>&1); rc=$?
[ $rc = 3 ] && echo "$out" | grep -q 'nunca foi respondida' && [ ! -e "$LOC" ]
caso "local ler de chave nunca respondida sai 3 e nao cria arquivo" $?
out=$(T estagio verificar --raiz "$RC" --arquivo fonte.prw 2>&1); rc=$?
[ $rc = 3 ] && echo "$out" | grep -q 'sem_probat'
caso "estagio com variavel nunca respondida sai 3 antes de gravar" $?
out=$(T local gravar --chave sem_probat --valor sim --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(campo sem_probat)" = sim ] && ! ls "$(dirname "$LOC")" | grep -q '\.tmp$'
caso "local gravar sem_probat sim: exit 0, cria a pasta e grava sem .tmp sobrando" $?
out=$(T estagio verificar --raiz "$RC" --arquivo fonte.prw 2>&1); rc=$?
[ $rc = 0 ] && echo "$out" | grep -qx 'comando: lint echo sim fonte.prw obrigatorio=true'
caso "estagio enxerga o valor gravado pelo local gravar" $?
out=$(T local gravar --chave ambientes_proprios --valor 'P12_LUIS,P12_TECH_2610' --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(campo sem_probat)" = sim ] && [ "$(campo ambientes_proprios)" = 'P12_LUIS,P12_TECH_2610' ]
caso "gravar ambientes_proprios preserva sem_probat" $?
out=$(T local gravar --chave sem_probat --valor nao --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(campo sem_probat)" = nao ] && [ "$(campo ambientes_proprios)" = 'P12_LUIS,P12_TECH_2610' ]
caso "gravar sem_probat nao preserva ambientes_proprios" $?
out=$(T local ler --chave sem_probat --raiz "$RC" 2>&1); rc=$?
[ $rc = 0 ] && [ "$out" = nao ]
caso "local ler devolve o valor gravado, exit 0" $?

cp "$LOC" "$SBP/antes.json"
for par in 'sem_probat|talvez' 'ambientes_proprios|P12 LUIS' 'ambientes_proprios|a,,b' 'ambientes_proprios|'; do
  chave="${par%%|*}"; valor="${par#*|}"
  out=$(T local gravar --chave "$chave" --valor "$valor" --raiz "$RC" 2>&1); rc=$?
  [ $rc = 2 ] && cmp -s "$LOC" "$SBP/antes.json"
  caso "valor fora do formato ($chave='$valor') sai 2 e nao toca no arquivo" $?
done
out=$(T local gravar --chave lint --valor x --raiz "$RC" 2>&1); rc=$?
[ $rc = 1 ]
caso "chave desconhecida sai 1" $?
out=$(T local gravar --chave sem_probat --raiz "$RC" 2>&1); rc=$?
[ $rc = 1 ]
caso "gravar sem --valor sai 1" $?
out=$(T local apagar --chave sem_probat --raiz "$RC" 2>&1); rc=$?
[ $rc = 1 ]
caso "acao desconhecida sai 1" $?
out=$(T local gravar --chave sem_probat --valor sim --raiz "$RV" 2>&1); rc=$?
[ $rc = 2 ] && cmp -s "$LOC" "$SBP/antes.json"
caso "repositorio sem territorio sai 2 e nao toca no arquivo" $?

printf '%s' '{ nao json' > "$LOC"; cp "$LOC" "$SBP/ilegivel.json"
out=$(T local gravar --chave sem_probat --valor sim --raiz "$RC" 2>&1); rc=$?
[ $rc = 2 ] && cmp -s "$LOC" "$SBP/ilegivel.json"
caso "arquivo local ilegivel: gravar sai 2 e o arquivo fica byte a byte igual" $?
out=$(T local ler --chave sem_probat --raiz "$RC" 2>&1); rc=$?
[ $rc = 2 ] && cmp -s "$LOC" "$SBP/ilegivel.json"
caso "arquivo local ilegivel: ler sai 2 e o arquivo fica byte a byte igual" $?
out=$(T estagio verificar --raiz "$RC" --arquivo fonte.prw 2>&1); rc=$?
[ $rc = 2 ] && cmp -s "$LOC" "$SBP/ilegivel.json"
caso "arquivo local ilegivel: estagio sai 2 e nao altera o arquivo" $?

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
