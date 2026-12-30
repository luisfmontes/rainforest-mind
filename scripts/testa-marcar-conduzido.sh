#!/bin/bash
# Bateria do `marcar` em fluxo conduzido (tarefa 10 do plano 2026-12-26-rainforest-conduz-protheus):
# gates design/plan/spec_review, recusa do -plan.md que nao e o gerado, fechar so com verify
# aprovado, item do mapa com `extensoes` cobrado so pela demanda e commit do time sem reabrir ciclo.
# Repositorios e configuracao de mentira em mktemp -d, apagados por trap; CLAUDE_CONFIG_DIR,
# USERPROFILE e HOME apontam para dentro dela, e nenhum caso le a config real.
# Uso: bash scripts/testa-marcar-conduzido.sh
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
CFG="$RAIZ_SB/cfg"; CFG_EXT="$RAIZ_SB/cfg-ext"
export CLAUDE_CONFIG_DIR="$CFG" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR CI GITHUB_ACTIONS CHECK_GATES_FALSO CLAUDE_CODE_SESSION_ID
ok=0; falhou=0
caso() { # rotulo, 0 = ok
  if [ "$2" = 0 ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (exit $rc: $saida)"; fi
}
e() { # dir, argumentos do estado.cjs; saida em $saida, exit em $rc
  local dir="$1"; shift
  saida=$(cd "$dir" && node "$SRC/scripts/estado.cjs" "$@" 2>&1); rc=$?
}
m() { local dir="$1" slug="$2" est="$3" st="$4"; shift 4; e "$dir" marcar --slug "$slug" --estagio "$est" --status "$st" "$@"; }
tem() { printf '%s\n' "$saida" | grep -qF -- "$1"; }
# eval: as expressoes sao literais escritas neste arquivo (nunca entrada externa).
json() { # arquivo, expressao JS sobre `o`: exit 0 quando verdadeira
  node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.exit(eval(process.argv[2])?0:1)' "$1" "$2"
}
muda_json() { # arquivo, comando JS sobre `o`
  node -e 'const fs=require("fs"); const o=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); eval(process.argv[2]); fs.writeFileSync(process.argv[1], JSON.stringify(o,null,2)+"\n")' "$1" "$2"
}
g() { (cd "$1" && shift && git "$@"); }
commit() { g "$1" add -A && g "$1" commit -q -m "$2"; }
do_time() { # o ultimo commit traz os tres arquivos do time: sem isto o caso seguinte nao exerce a isencao
  local nomes; nomes=$(g "$A" show --name-only --format= HEAD)
  saida="$nomes"
  printf '%s\n' "$nomes" | grep -qx "$GATES_REL" && printf '%s\n' "$nomes" | grep -qx "$PLAN_REL" \
    && printf '%s\n' "$nomes" | grep -q "^cliente-a/docs/plans/$S-evidencias/"
}

# Plugins de mentira: `conduzido` tem o mapa; `caixa` e o escritor e carrega o check-gates.py.
# `ext` e um territorio SEM `conducao`, com `extensoes` nos itens, numa config propria.
PLUG="$RAIZ_SB/plugins/conduzido"; CAIXA="$RAIZ_SB/plugins/caixa"; EXT="$RAIZ_SB/plugins/ext"
VALIDADOR="$CAIXA/skills/trabalhar/assets/check-gates.py"
mkdir -p "$PLUG" "$EXT" "$(dirname "$VALIDADOR")" "$CFG/plugins" "$CFG_EXT/plugins"
cp "$SRC/test/fixtures/territorio/conduzido/territorio.json" "$PLUG/territorio.json"
cp "$SRC/test/fixtures/territorio/check-gates-falso.py" "$VALIDADOR"
printf '{"versao_contrato":0,"nome":"ext","deteccao":{"extensoes":[".zzz"],"arquivos":[]},"estagios":{"executar":{"agentes":[{"tipo":"caixa:escritor","obrigatorio":true,"extensoes":[".PRW"]}],"comandos":[{"id":"opcional","comando":"true","obrigatorio":false,"extensoes":[".prw"]}]}}}' > "$EXT/territorio.json"
item() { printf '"%s@teste":[{"scope":"user","installPath":"%s","version":"1"}]' "$1" "$2"; }
printf '{"version":2,"plugins":{%s,%s}}' "$(item conduzido "$PLUG")" "$(item caixa "$CAIXA")" > "$CFG/plugins/installed_plugins.json"
printf '{"version":2,"plugins":{%s,%s}}' "$(item ext "$EXT")" "$(item caixa "$CAIXA")" > "$CFG_EXT/plugins/installed_plugins.json"

novo_repo() { # raiz
  mkdir -p "$1" && g "$1" init -q -b main && g "$1" config user.name teste && g "$1" config user.email teste \
    && g "$1" config core.autocrlf false && g "$1" config commit.gpgsign false
}
conduzido() { # nome: repo na main mais o worktree $RAIZ_SB/<nome>-wt em fluxo/x
  local r="$RAIZ_SB/$1"
  novo_repo "$r"
  printf 'x\n' > "$r/fonte.prw"
  mkdir -p "$r/cliente-a/docs/plans"
  printf '{"schema_version":2,"slug":"antigo","design":{"status":"pendente"}}\n' > "$r/cliente-a/docs/plans/antigo.gates.json"
  commit "$r" "base de teste"
  # O painel do fluxo nasce em .rainforest/, que o repo real ignora: sem isto o `add -A` o commita.
  printf '.rainforest/\n' >> "$r/.git/info/exclude"
  g "$r" worktree add -q -b fluxo/x "../$1-wt"
}
maquina() { # worktree, slug, arquivo de codigo da tarefa
  mkdir -p "$1/docs/rainforest/planos"
  cat > "$1/docs/rainforest/planos/$2.md" <<PLANO
# Plano: Saldo por lote

Design: \`cliente-a/docs/plans/$2-design.md\`
Módulo: SIGAEST
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Consulta de saldo por lote [tipo: implementar]
atende: D1
arquivos: \`$3\`
depende de: nenhuma
busca:
- catalogo | saldo por lote | nada equivalente
- repo | git grep saldo | nada equivalente
desfecho: construir
mutacao: n/a
  motivo: provado pelo harness
prova: \`node harness/saldo.cjs\`
pronto quando: a consulta devolve uma linha por lote — provado por \`node harness/saldo.cjs\`
PLANO
}
gerar() { saida=$(node "$SRC/scripts/plano-time.cjs" gerar --slug "$2" --raiz "$1" --sobrescrever 2>&1); rc=$?; }

DECISAO='"decisao":{"escolha":"consulta por lote","alternativa_descartada":"relatorio novo","motivo":"menor mudanca","quem":"teste"}'
DESIGN='{"ok":"pode seguir",'"$DECISAO"'}'
MUT='"comando":"node harness/saldo.cjs","saida":"ok","mutacao":[{"tarefa":1,"resultado":"n/a","motivo":"provado pelo harness"}]'
AGENTES='"territorio":{"agentes":[{"tipo":"caixa:escritor"},{"tipo":"caixa:conferente"}]}'
LINT='"territorio":{"comandos":[{"id":"lint","comando":"true","saida":"limpo","exit":0}]}'
VERIF='"comando":"bash scripts/testa-saldo.sh","saida":"3 casos","sensor_externo":"bash scripts/testa-saldo.sh"'

veredito() { # worktree, slug, veredito
  local dir="$CFG/projects/p/$2/subagents" arq="$CFG/projects/p/$2/subagents/agent-v1.jsonl"
  mkdir -p "$dir"
  node -e 'const fs=require("fs"); const [arq,slug,v]=process.argv.slice(1); fs.writeFileSync(arq,[
    JSON.stringify({type:"user",message:{role:"user",content:"Slug: "+slug+"\nRevise o diff."}}),
    JSON.stringify({type:"assistant",message:{role:"assistant",content:[{type:"text",text:"Revisado.\nVEREDITO: "+v}]}}),
  ].join("\n")+"\n")' "$arq" "$2" "$3"
  printf '{"agentType":"rainforest-mind:revisor"}' > "$dir/agent-v1.meta.json"
  e "$1" veredito --slug "$2" --estagio revisar --veredito "$3" --agente rainforest-mind:revisor --agente-id v1 --transcrito "$arq"
}

S=2027-01-05-saldo-lote
GATES_REL="cliente-a/docs/plans/$S.gates.json"
PLAN_REL="cliente-a/docs/plans/$S-plan.md"

echo "== 1. design aprovado =="
conduzido a; A="$RAIZ_SB/a-wt"
GATES="$A/$GATES_REL"; PLAN="$A/$PLAN_REL"; EST="$A/docs/rainforest/estado/$S.json"
e "$A" iniciar --slug "$S" --pasta cliente-a
[ $rc = 0 ]; caso "controle: iniciar conduzido" $?
cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
intacto() { cmp -s "$SBP/est" "$EST" && cmp -s "$SBP/gates" "$GATES"; }

m "$A" $S design aprovado
[ $rc = 2 ] && tem 'ok, decisao.escolha, decisao.alternativa_descartada, decisao.motivo, decisao.quem' && intacto
caso "design aprovado sem --json sai 2 listando os campos" $?
m "$A" $S design aprovado --json '{'"$DECISAO"'}'
[ $rc = 2 ] && tem 'no --json: ok (' && intacto
caso "design aprovado sem a frase do dev sai 2" $?
m "$A" $S design aprovado --json '{"ok":"pode","decisao":{"escolha":"a","alternativa_descartada":"b","motivo":"  ","quem":"c"}}'
[ $rc = 2 ] && tem 'no --json: decisao.motivo (' && intacto
caso "design aprovado com motivo em branco sai 2" $?
export CHECK_GATES_FALSO=sem-biblioteca
m "$A" $S design aprovado --json "$DESIGN"
[ $rc = 3 ] && tem 'jsonschema ausente' && intacto
caso "escritor sem Python util: exit 3 dele, estado e gates byte a byte" $?
unset CHECK_GATES_FALSO
muda_json "$GATES" 'o.chave_do_time=1'
cp "$GATES" "$SBP/gates"
m "$A" $S design aprovado --json "$DESIGN"
[ $rc = 2 ] && tem 'chave_do_time' && intacto
caso "validador reprova o candidato: exit 2 dele, estado e gates byte a byte" $?
muda_json "$GATES" 'delete o.chave_do_time'
m "$A" $S design aprovado --json "$DESIGN"
[ $rc = 0 ] && json "$GATES" 'o.design.status==="aprovado" && o.design.decisao.escolha==="consulta por lote" && o.design.decisao.quem==="teste"' \
  && json "$EST" 'o.design.status==="aprovado"'
caso "design aprovado grava design com a decisao" $?

echo "== 2. plano =="
maquina "$A" $S cliente-a/Fontes/SALDO.prw
cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
m "$A" $S plano ok
[ $rc = 2 ] && tem "$PLAN_REL ausente" && intacto
caso "marcar plano ok sem -plan.md sai 2" $?
gerar "$A" $S
cp "$PLAN" "$SBP/plan"
printf 'linha do colega\n' >> "$PLAN"
m "$A" $S plano ok
[ $rc = 2 ] && tem 'editado fora do gerador' && intacto
caso "marcar plano ok com -plan.md editado a mao sai 2" $?
cp "$SBP/plan" "$PLAN"
m "$A" $S plano ok
[ $rc = 0 ] && json "$GATES" "o.plan.status===\"ok\" && o.plan.file===\"$PLAN_REL\""
caso "plano ok aceito deixa plan ok com file" $?

echo "== 3. executar: item com extensoes, demanda com .prw =="
e "$A" exigir --slug $S --estagio executar
mkdir -p "$A/cliente-a/Fontes"; printf 'user function saldo()\n' > "$A/cliente-a/Fontes/SALDO.prw"
g "$A" add cliente-a/Fontes/SALDO.prw && g "$A" commit -q -m "fonte"  # so o fonte: os do time ficam para a secao 5
m "$A" $S executar ok --json "{$MUT}"
[ $rc = 2 ] && tem 'item obrigatorio do territorio sem evidencia: caixa:escritor, caixa:conferente'
caso "demanda com .prw sem evidencia do escritor sai 2" $?
m "$A" $S executar ok --json "{$MUT,$AGENTES}"
[ $rc = 0 ]; caso "demanda com .prw e evidencia passa" $?

echo "== 4. revisar =="
BASE=$(g "$A" rev-parse main)
e "$A" exigir --slug $S --estagio revisar
veredito "$A" $S ok
[ $rc = 0 ]; caso "controle: veredito ok gravado" $?
REV="{\"achados\":0,\"base\":\"$BASE\",\"head\":\"$(g "$A" rev-parse HEAD)\"}"
cp "$GATES" "$SBP/gates"
m "$A" $S revisar parcial
[ $rc = 0 ] && cmp -s "$SBP/gates" "$GATES"
caso "revisar parcial nao grava gate" $?
cp "$EST" "$SBP/est-inteiro"
muda_json "$EST" 'delete o.revisar.vereditos[0].agente'
cp "$EST" "$SBP/est"
m "$A" $S revisar ok --json "$REV"
[ $rc = 2 ] && tem 'veredito ok com agente' && intacto
caso "revisar ok sem agente no veredito sai 2 e nao inventa nome" $?
cp "$SBP/est-inteiro" "$EST"; cp "$EST" "$SBP/est"
printf 'sujeira\n' > "$A/sujeira.txt"
m "$A" $S revisar ok --json "$REV"
[ $rc = 2 ] && tem 'novos arquivos sujaram' && intacto
caso "arvore mutada durante a revisao: recusa antes do spec_review" $?
rm "$A/sujeira.txt"
cp "$GATES" "$SBP/gates"
m "$A" $S revisar ok
[ $rc = 2 ] && tem "exige 'base' e 'head'" && intacto
caso "recusa de checagem posterior acontece antes de gravar o spec_review" $?
m "$A" $S revisar ok --json "$REV"
[ $rc = 0 ] && json "$GATES" 'o.spec_review.status==="ok" && o.spec_review.agente==="rainforest-mind:revisor"'
caso "revisar ok grava spec_review com o agente do veredito" $?

echo "== 5. verificar: commit dos arquivos do time nao reabre o ciclo =="
mkdir -p "$A/cliente-a/docs/plans/$S-evidencias"; printf 'resposta 200\n' > "$A/cliente-a/docs/plans/$S-evidencias/req.txt"
commit "$A" "gates, plano do time e evidencias"
do_time; caso "controle: o commit antes do verificar traz gates, -plan.md e evidencias" $?
m "$A" $S verificar ok --json "{$VERIF}"
[ $rc = 2 ] && tem 'item obrigatorio do territorio sem evidencia: lint'
caso "comando com extensoes cobrado com .prw na demanda" $?
m "$A" $S verificar ok --json "{$VERIF,$LINT}"
[ $rc = 0 ]; caso "commit so com gates, -plan.md e evidencias do slug nao derruba o verificar" $?
printf '{"schema_version":2}\n' > "$A/cliente-a/docs/plans/2027-01-06-outro.gates.json"
commit "$A" "gates de outro slug"
m "$A" $S verificar ok --json "{$VERIF,$LINT}"
[ $rc = 2 ] && tem '2027-01-06-outro.gates.json'
caso "gates de OUTRO slug derruba o verificar" $?
g "$A" revert -n HEAD && commit "$A" "desfaz"
printf 'mudou\n' >> "$A/cliente-a/Fontes/SALDO.prw"
commit "$A" "codigo depois do revisar"
m "$A" $S verificar ok --json "{$VERIF,$LINT}"
[ $rc = 2 ] && tem 'cliente-a/Fontes/SALDO.prw'
caso "codigo depois do revisar derruba o verificar" $?
g "$A" revert -n HEAD && commit "$A" "desfaz codigo"
m "$A" $S verificar ok --json "{$VERIF,$LINT}"
[ $rc = 0 ]; caso "desfeitos os dois, o verificar volta a passar" $?

echo "== 6. fechar =="
# Depois do verificar o -plan.md e regerado e nasce outra evidencia: entram no commit com o verify.
MAQ="$A/docs/rainforest/planos/$S.md"
sed 's/continua igual/segue igual/' "$MAQ" > "$SBP/maquina" && cp "$SBP/maquina" "$MAQ"
gerar "$A" $S
cp "$PLAN" "$SBP/plan"
printf 'resposta 201\n' > "$A/cliente-a/docs/plans/$S-evidencias/req2.txt"
cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'gate verify aprovado' && tem 'ausente' && intacto
caso "fechar sem verify sai 2" $?
saida=$(node "$SRC/scripts/gates-time.cjs" gravar --slug $S --gate verify --status pendente --raiz "$A" 2>&1); rc=$?
cp "$GATES" "$SBP/gates"
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'pendente' && intacto
caso "fechar com verify pendente sai 2" $?
saida=$(node "$SRC/scripts/gates-time.cjs" gravar --slug $S --gate verify --status aprovado --ok "conferi" --raiz "$A" 2>&1); rc=$?
cp "$GATES" "$SBP/gates"
printf 'linha do colega\n' >> "$PLAN"
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'editado fora do gerador' && intacto
caso "fechar com -plan.md editado sai 2" $?
m "$A" $S fechar parcial
[ $rc = 0 ] && cmp -s "$SBP/gates" "$GATES"
caso "fechar parcial nao cobra o plano do time nem grava gate" $?
# Reabrir ou reprovar: o codigo muda, entao saem os gates de maquina e o verify do dev. Ficam os que
# nao falam do codigo. O -plan.md segue editado: reprovar nao cobra o plano do time.
cp "$EST" "$SBP/est-inteiro"; cp "$GATES" "$SBP/gates-inteiro"; cp "$A/docs/rainforest/conducao/$S.json" "$SBP/reg-inteiro"
muda_json "$GATES" 'const g=(status)=>({status,at:"2027-01-05",by:"teste",owner:"maquina"});
  for (const k of ["compile","lint","code_review","deploy","qa_e2e"]) o[k]=g("ok");
  o.evidence={...g("ok"),url:"http://exemplo.invalid",prints:1,steps_without_print:0};
  o.ambiente={...g("ok"),tipo:"sandbox",stack:"local"};
  o.blocked={waiting_input:"base do cliente",since:"2027-01-05"};
  o.tests_unit={...g("dispensado"),dispensa:{dev:"teste",categoria:"outro",motivo:"m",tentativa:"t",registrado_em:"2027-01-05"}}'
cp "$GATES" "$SBP/gates-cheio"
volta() { cp "$SBP/est-inteiro" "$EST"; cp "$SBP/gates-cheio" "$GATES"; }
so_do_time() { # caiu o que e do codigo; o que fica esta igual ao de antes
  node -e 'const [a,b]=process.argv.slice(1,3).map((p)=>JSON.parse(require("fs").readFileSync(p,"utf8")));
    for (const k of ["verify","compile","lint","code_review","spec_review","deploy","qa_e2e","evidence"]) { if (!(k in a) || k in b) process.exit(1); delete a[k]; }
    process.exit(JSON.stringify(a)===JSON.stringify(b)?0:1)' "$SBP/gates-cheio" "$GATES"
}
for est in revisar verificar fechar; do
  volta; [ $est != revisar ] || veredito "$A" $S reprovado
  m "$A" $S $est reprovado
  [ $rc = 0 ] && so_do_time
  caso "$est reprovado tira verify e gates de maquina, sem cobrar o plano do time" $?
done
volta; e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && so_do_time && json "$EST" 'o.executar.status==="parcial"'
caso "reabrir tira verify e gates de maquina" $?
cp "$SBP/est-inteiro" "$EST"; cp "$SBP/plan" "$PLAN"; cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'gate verify aprovado' && tem 'ausente' && intacto
caso "refeito o ciclo, fechar sem verify novo do dev sai 2" $?
volta; muda_json "$GATES" 'o.tests_unit={status:"ok",at:"2027-01-05",by:"teste",owner:"maquina",evidencia:"x"}'
e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && json "$GATES" '!("tests_unit" in o) && o.design.status==="aprovado"'
caso "reabrir tira tests_unit ok (so a dispensa sobrevive ao codigo novo)" $?
volta; cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
export CHECK_GATES_FALSO=sem-biblioteca
e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 3 ] && tem 'jsonschema ausente' && intacto
caso "reabrir com validador sem biblioteca: exit 3, estado e gates byte a byte" $?
m "$A" $S verificar reprovado
[ $rc = 3 ] && tem 'jsonschema ausente' && intacto
caso "reprovar com validador sem biblioteca: exit 3, estado e gates byte a byte" $?
muda_json "$GATES" 'for (const k of ["verify","compile","lint","code_review","spec_review","deploy","qa_e2e","evidence"]) delete o[k]'
cp "$GATES" "$SBP/gates"
e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && cmp -s "$SBP/gates" "$GATES"
caso "sem gate a tirar, reabrir nao chama o validador nem toca o arquivo" $?
unset CHECK_GATES_FALSO
cp "$SBP/est-inteiro" "$EST"; rm "$GATES"
e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && [ ! -e "$GATES" ]
caso "gates.json ausente: reabrir passa e nao cria o arquivo" $?
cp "$SBP/est-inteiro" "$EST"; cp "$SBP/gates-inteiro" "$GATES"  # os casos seguintes partem de antes
cp "$SBP/reg-inteiro" "$A/docs/rainforest/conducao/$S.json"  # o reabrir esqueceu os commits dos gates que tirou
cp "$SBP/plan" "$PLAN"
commit "$A" "gates com verify"
do_time; caso "controle: o commit antes do fechar traz gates, -plan.md e evidencias" $?
printf '{"schema_version":2}\n' > "$A/cliente-a/docs/plans/2027-01-06-outro.gates.json"
commit "$A" "gates de outro slug de novo"
m "$A" $S fechar ok
[ $rc = 2 ] && tem '2027-01-06-outro.gates.json'
caso "gates de OUTRO slug derruba o fechar" $?
g "$A" revert -n HEAD && commit "$A" "desfaz"
# Codigo novo depois do verify com revisar e verificar refeitos sem reabrir: o verify era do codigo antigo.
refaz() { # revisar e verificar de novo sobre o HEAD
  e "$A" exigir --slug $S --estagio revisar; veredito "$A" $S ok
  m "$A" $S revisar ok --json "{\"achados\":0,\"base\":\"$BASE\",\"head\":\"$(g "$A" rev-parse HEAD)\"}"
  [ $rc = 0 ] && commit "$A" "spec_review refeito" && m "$A" $S verificar ok --json "{$VERIF,$LINT}"
}
EST_ANTES="$SBP/est-verify"; cp "$EST" "$EST_ANTES"
printf 'mudou\n' >> "$A/cliente-a/Fontes/SALDO.prw"; commit "$A" "codigo depois do verify"
refaz; [ $rc = 0 ]; caso "controle: revisar e verificar refeitos sobre o codigo novo" $?
cp "$EST" "$SBP/est"; cp "$GATES" "$SBP/gates"
json "$GATES" 'o.verify.status==="aprovado"' && m "$A" $S fechar ok
[ $rc = 2 ] && tem 'verify: código alterado depois dele: cliente-a/Fontes/SALDO.prw' && ! tem 'spec_review:' && intacto
caso "fechar com codigo novo depois do verify sai 2 sem o reabrir" $?
saida=$(node "$SRC/scripts/gates-time.cjs" gravar --slug $S --gate verify --status aprovado --ok "conferi o novo" --raiz "$A" 2>&1); rc=$?
commit "$A" "verify novo"
# Gate de maquina gravado sobre o codigo antigo: o verify novo nao o conserta. Lista todos de uma vez.
cp "$GATES" "$SBP/gates-verify"; cp "$A/docs/rainforest/conducao/$S.json" "$SBP/reg-verify"; cp "$EST" "$SBP/est"
ANTIGO=$(g "$A" log --format=%H --grep='codigo depois do verify' -n 1)^
ANTIGO=$(g "$A" rev-parse "$ANTIGO")
maquina_em() { # commit em que lint, compile e code_review foram gravados
  muda_json "$GATES" 'for (const k of ["lint","compile","code_review"]) o[k]={status:"ok",at:"2027-01-05",by:"teste",owner:"maquina"}'
  C="$1" muda_json "$A/docs/rainforest/conducao/$S.json" 'for (const k of ["lint","compile","code_review"]) o.commits[k]=process.env.C'
  commit "$A" "gates de maquina"; cp "$GATES" "$SBP/gates"
}
maquina_em "$ANTIGO"; m "$A" $S fechar ok
[ $rc = 2 ] && tem 'lint: código alterado' && tem 'compile: código alterado' && tem 'code_review: código alterado' && ! tem 'verify: ' && intacto
caso "gates de maquina sobre codigo antigo: fechar sai 2 com a lista inteira" $?
maquina_em "$(printf '%040d' 0 | tr 0 a)"; m "$A" $S fechar ok
[ $rc = 2 ] && tem 'lint: sem commit gravado nesta máquina' && intacto
caso "commit do gate que sumiu do repositorio: fechar sai 2, nao passa em silencio" $?
muda_json "$GATES" 'for (const k of ["lint","compile","code_review"]) o[k].status="pendente"'; commit "$A" "gates pendentes"
m "$A" $S fechar ok
[ $rc = 0 ]; caso "vizinho: gate pendente nao afirma nada do codigo e nao barra" $?
cp "$SBP/est" "$EST"; maquina_em "$(g "$A" rev-parse HEAD)"; m "$A" $S fechar ok
[ $rc = 0 ]; caso "gates de maquina gravados sobre o codigo atual: fechar passa" $?
cp "$SBP/est" "$EST"; cp "$SBP/gates-verify" "$GATES"; cp "$SBP/reg-verify" "$A/docs/rainforest/conducao/$S.json"; commit "$A" "volta os gates"
cp "$EST" "$SBP/est-novo"; cp "$A/docs/rainforest/conducao/$S.json" "$SBP/reg"
m "$A" $S fechar ok
[ $rc = 0 ] && ! tem 'aviso: a aprovação'; caso "verify novo do dev sobre o codigo novo: fechar passa" $?
cp "$SBP/est-novo" "$EST"; muda_json "$A/docs/rainforest/conducao/$S.json" 'delete o.commits'
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'verify: sem commit gravado nesta máquina' && tem 'nova frase do dev'; caso "registro sem o commit da aprovacao (outra maquina): fechar sai 2" $?
cp "$SBP/est-novo" "$EST"; cp "$SBP/reg" "$A/docs/rainforest/conducao/$S.json"
m "$A" $S fechar ok
[ $rc = 0 ]; caso "fechar ok com verify aprovado e commits so do time" $?
# #871: gate apagado a mao do .gates.json e cobrado; o que o reabrir tirou, nao.
cp "$SBP/est-novo" "$EST"; cp "$GATES" "$SBP/gates-bom"
muda_json "$GATES" 'delete o.spec_review'; commit "$A" "apaga o spec_review"; cp "$GATES" "$SBP/gates"; cp "$EST" "$SBP/est"
m "$A" $S fechar ok
[ $rc = 2 ] && tem 'spec_review: apagado do .gates.json' && intacto
caso "fechar com gate apagado do .gates.json sai 2" $?
cp "$SBP/gates-bom" "$GATES"; commit "$A" "volta o spec_review"
saida=$(node "$SRC/scripts/gates-time.cjs" gravar --slug $S --gate lint --status ok --json '{"comando":"true","exit":0}' --raiz "$A" 2>&1); rc=$?
commit "$A" "lint"
e "$A" reabrir --slug $S --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && json "$A/docs/rainforest/conducao/$S.json" '!("lint" in o.commits) && !("verify" in o.commits)'
caso "reabrir esquece o commit dos gates que tirou" $?
commit "$A" "gates invalidados"
e "$A" exigir --slug $S --estagio executar
m "$A" $S executar ok --json "{$MUT,$AGENTES}"
[ $rc = 0 ] && refaz
saida=$(node "$SRC/scripts/gates-time.cjs" gravar --slug $S --gate verify --status aprovado --ok "conferi de novo" --raiz "$A" 2>&1); rc=$?
commit "$A" "verify do ciclo novo"
m "$A" $S fechar ok
[ $rc = 0 ]; caso "gate tirado pelo reabrir nao e cobrado no fechar do ciclo novo" $?

echo "== 6b. retomada: a aprovacao do design que vale e a do git =="
conduzido r; RT="$RAIZ_SB/r-wt"
mkdir -p "$RT/cliente-a/docs/plans"; printf '{"schema_version":2,"slug":"%s","design":{"status":"aprovado","ok":"do colega"}}\n' "$S" > "$RT/$GATES_REL"
commit "$RT" "design do colega"; cp "$RT/$GATES_REL" "$SBP/gates-colega"
e "$RT" iniciar --slug $S --pasta cliente-a
m "$RT" $S design aprovado
[ $rc = 0 ] && tem 'aprovação que veio no git' && cmp -s "$SBP/gates-colega" "$RT/$GATES_REL"
caso "retomada: design aprovado sem frase nova, gates.json byte a byte" $?
m "$RT" $S design aprovado
[ $rc = 2 ] && tem 'decisao.escolha' && cmp -s "$SBP/gates-colega" "$RT/$GATES_REL"
caso "design aprovado de novo depois da retomada exige a frase do dev" $?
# #871: decisao nova no primeiro aprovado da retomada vale; so o doc segue valendo a do git.
retomado() { # nome
  conduzido "$1"; RT="$RAIZ_SB/$1-wt"
  mkdir -p "$RT/cliente-a/docs/plans"; cp "$SBP/gates-colega" "$RT/$GATES_REL"
  commit "$RT" "design do colega"
  e "$RT" iniciar --slug $S --pasta cliente-a
}
retomado r2
m "$RT" $S design aprovado --json "$DESIGN"
[ $rc = 0 ] && json "$RT/$GATES_REL" 'o.design.decisao.escolha==="consulta por lote"'
caso "retomada com decisao nova no --json grava a decisao" $?
retomado r3
m "$RT" $S design aprovado --json '{"decisao":{"escolha":"outra"}}'
[ $rc = 2 ] && tem 'decisao.motivo' && cmp -s "$SBP/gates-colega" "$RT/$GATES_REL"
caso "retomada com decisao nova incompleta recusa, sem descartar calado" $?
echo design > "$RT/cliente-a/docs/plans/d.md"
m "$RT" $S design aprovado --json '{"doc":"cliente-a/docs/plans/d.md"}'
tem 'aprovação que veio no git' && cmp -s "$SBP/gates-colega" "$RT/$GATES_REL"  # o exit e do checador do doc, que aqui e de mentira
caso "retomada so com doc segue valendo a aprovacao do git" $?

echo "== 7. demanda so com .py =="
conduzido b; B="$RAIZ_SB/b-wt"
e "$B" iniciar --slug $S --pasta cliente-a
m "$B" $S design aprovado --json "$DESIGN"
maquina "$B" $S cliente-a/saldo.py
gerar "$B" $S
m "$B" $S plano ok
[ $rc = 0 ]; caso "controle: fluxo .py chega ao plano ok" $?
e "$B" exigir --slug $S --estagio executar
printf 'print(1)\n' > "$B/cliente-a/saldo.py"
commit "$B" "fonte py"
m "$B" $S executar ok --json "{$MUT}"
[ $rc = 0 ] && ! tem 'caixa:escritor'
caso "demanda so com .py sai 0 sem evidencia do escritor" $?

echo "== 8. territorio sem conducao =="
export CLAUDE_CONFIG_DIR="$CFG_EXT"
comum() { # nome: repo com x.zzz na main, worktree <nome>-wt na branch trabalho, fluxo ate o executar
  local r="$RAIZ_SB/$1-wt"
  novo_repo "$RAIZ_SB/$1"; printf 'x\n' > "$RAIZ_SB/$1/x.zzz"; commit "$RAIZ_SB/$1" base
  g "$RAIZ_SB/$1" worktree add -q -b trabalho "../$1-wt"
  e "$r" iniciar --slug c
  m "$r" c design aprovado
  m "$r" c plano ok
  e "$r" exigir --slug c --estagio executar
}
EXEC='{"comando":"node x.cjs","saida":"ok","mutacao":[{"tarefa":1,"resultado":"vermelho","fixture":"caso"}]}'
comum p; P="$RAIZ_SB/p-wt"
printf 'x\n' > "$P/novo.prw"
m "$P" c executar ok --json "$EXEC"
[ $rc = 2 ] && tem 'item obrigatorio do territorio sem evidencia: caixa:escritor'
caso "sem conducao: .prw na demanda cobra o item (extensao em outra caixa)" $?
m "$P" c executar ok --json "${EXEC%\}},\"territorio\":{\"agentes\":[{\"tipo\":\"caixa:escritor\"}]}}"
[ $rc = 0 ] && tem 'item opcional do territorio sem evidencia: opcional'
caso "sem conducao: opcional dentro da demanda avisa" $?
comum q; Q="$RAIZ_SB/q-wt"
printf 'x\n' > "$Q/novo.py"
m "$Q" c executar ok --json "$EXEC"
[ $rc = 0 ] && ! tem 'caixa:escritor' && ! tem 'item opcional'
caso "sem conducao: demanda so com .py nao cobra nem avisa o opcional" $?
comum n; N="$RAIZ_SB/n-wt"
g "$RAIZ_SB/n" branch -m main outra
m "$N" c executar ok --json "$EXEC"
[ $rc = 2 ] && tem 'caixa:escritor'
caso "sem branch padrao nao ha como listar a demanda: cobra" $?

echo "== 9. fluxo sem conducao nao grava gate =="
[ -z "$(find "$P" "$Q" "$N" -name '*.gates.json')" ] && json "$P/docs/rainforest/estado/c.json" 'o.design.status==="aprovado" && o.plano.status==="ok" && !("conducao" in o)'
caso "design aprovado sem decisao segue passando e nenhum .gates.json nasce" $?
muda_json "$P/docs/rainforest/estado/c.json" 'o.revisar={status:"ok"}'
e "$P" reabrir --slug c --estagio executar --motivo "codigo mudou"
[ $rc = 0 ] && [ "$saida" = "$(printf 'reaberto: executar (de revisar)\nproximo: executar')" ] && [ -z "$(find "$P" -name '*.gates.json')" ]
caso "sem conducao: reabrir igual a hoje, sem gates do time" $?
export CLAUDE_CONFIG_DIR="$CFG"

echo "== 10. conduzido com lib ausente =="
# A caixa so roda o `marcar`: as ausencias abaixo sao require tardio de outros subcomandos.
# caixa-sem: hooks/gate-matar-por-nome.cjs — usado por scripts/lib/skill-de-app.cjs ao conferir uma skill de app
# caixa-sem: scripts/conferir-categoria.cjs — usado so pelo estagio revisar
# caixa-sem: scripts/conferir-fluxo.cjs — sem ele o marcar nao roda checador, e o caso para antes
# caixa-sem: scripts/memoria.cjs — usado por hooks/lib/memoria-assunto.cjs, que o marcar nao chama
# caixa-sem: scripts/painel-fluxo.cjs — usado so ao gravar o painel
CX="$RAIZ_SB/caixa-parcial"; mkdir -p "$CX/scripts/lib" "$CX/hooks/lib"
cp "$SRC/scripts/estado.cjs" "$CX/scripts/"
cp -r "$SRC/scripts/lib/." "$CX/scripts/lib/"
cp -r "$SRC/hooks/lib/." "$CX/hooks/lib/"
conduzido l; L="$RAIZ_SB/l-wt"
e "$L" iniciar --slug $S --pasta cliente-a
cp "$L/docs/rainforest/estado/$S.json" "$SBP/est-l"
saida=$(cd "$L" && node "$CX/scripts/estado.cjs" marcar --slug $S --estagio design --status aprovado --json "$DESIGN" 2>&1); rc=$?
[ $rc = 2 ] && tem 'sem gates-time.cjs' && cmp -s "$SBP/est-l" "$L/docs/rainforest/estado/$S.json"
caso "sem o gates-time.cjs: exit 2 dizendo o arquivo" $?
muda_json "$L/docs/rainforest/estado/$S.json" 'o.design.status="aprovado"'
saida=$(cd "$L" && node "$CX/scripts/estado.cjs" marcar --slug $S --estagio plano --status ok 2>&1); rc=$?
[ $rc = 2 ] && tem 'sem plano-time.cjs'
caso "sem o plano-time.cjs: exit 2 dizendo o arquivo" $?

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
