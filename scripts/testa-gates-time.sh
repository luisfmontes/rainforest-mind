#!/bin/bash
# Bateria de scripts/gates-time.cjs (D12 a D15 do design 2026-12-26-rainforest-conduz-protheus):
# escritor unico do <slug>.gates.json. O candidato so troca o arquivo quando o validador aprova.
# Repositorios e plugins de mentira em mktemp -d, apagados por trap; CLAUDE_CONFIG_DIR, USERPROFILE,
# HOME, APPDATA e LOCALAPPDATA apontam para dentro dela, e nenhum caso le a config real da maquina.
# O validador e o check-gates-falso.py. Nenhuma credencial, e-mail ou telefone fica literal aqui:
# tudo e montado em execucao, por pedacos.
# Uso: bash scripts/testa-gates-time.sh
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$(cygpath -m "$SRC" 2>/dev/null || printf '%s' "$SRC")"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
export CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
export APPDATA="$RAIZ_SB/appdata" LOCALAPPDATA="$RAIZ_SB/localappdata"
export GIT_CEILING_DIRECTORIES="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR CHECK_GATES_FALSO
ok=0; falhou=0

passou() { ok=$((ok+1)); echo "  ok   $1"; }
quebrou() { # rotulo, detalhe
  falhou=$((falhou+1)); echo "  FALHA $1"; echo "        ${2:-}"
}
caso() { # rotulo, 0 = ok
  if [ "$2" = 0 ]; then passou "$1"; else quebrou "$1" "exit $rc: $saida"; fi
}
espera() { # rotulo, exit esperado, trecho do motivo
  if [ "$rc" = "$2" ] && printf '%s' "$saida" | grep -qF -- "$3"; then passou "$1"
  else quebrou "$1" "esperava exit $2 com '$3'; veio $rc: $saida"; fi
}
rodar() { # argumentos do gates-time sobre o repo $R; saida em $saida, exit em $rc
  saida=$(node "$SRC/scripts/gates-time.cjs" "$@" --raiz "$R" 2>&1); rc=$?
}
G() { rodar gravar --slug "$S" "$@"; }
T() { node "$SRC/scripts/territorio.cjs" "$@"; }
# eval (aqui e em demanda): as expressoes sao literais escritas neste arquivo, nunca entrada externa.
prova() { # arquivo json, expressao sobre `g`: exit 0 quando verdadeira
  node -e 'const g=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.exit(eval(process.argv[2])?0:1)' "$1" "$2"
}
gate_ok() { # gate, status, owner: campos que o script escreve sozinho
  node -e '
    const [arq, gate, status, owner, slug] = process.argv.slice(1);
    const g = JSON.parse(require("fs").readFileSync(arq, "utf8"));
    const x = g[gate] || {};
    const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.at) && Math.abs(Date.now() - Date.parse(x.at)) < 600000;
    const certo = x.status === status && x.owner === owner && x.by === "teste" && iso
      && g.schema_version === 2 && g.slug === slug && g.branch === "fluxo/do-estado";
    process.exit(certo ? 0 : 1);
  ' "$GJ" "$1" "$2" "$3" "$S"
}
feliz() { # rotulo, gate, status, owner (depois de um G): exit 0 e campos automaticos
  local v=1
  [ "$rc" = 0 ] && gate_ok "$2" "$3" "$4" && v=0
  caso "$1" $v
}
sem_tmp() { [ -z "$(find "$1" -name '*.tmp' 2>/dev/null)" ]; }
ligar() { # alvo, link: junction no Windows (sem privilegio), link simbolico nos outros
  node -e 'require("fs").symlinkSync(process.argv[1], process.argv[2], "junction")' "$1" "$2"
}

S=2027-01-05-saldo-lote
# branch do estado e de proposito diferente da branch do git: o gates.json leva a do estado.
CONDUZIDO='{"conducao":{"territorio":"conduzido","pasta":"cliente-a","branch":"fluxo/do-estado","docs":"gates-v2","extensoes_exclusivas":[".prw",".prx",".tlpp",".ch"],"escritor":"caixa:escritor"}}'
DESIGN_TIME='"design": {"status": "pendente"}'
DECISAO='{"decisao":{"escolha":"a","alternativa_descartada":"b","quem":"dev"}}'

# Plugins: `conduzido` da o territorio (respostas locais); `caixa` e o do escritor e traz o validador.
PLUG="$RAIZ_SB/plugins/conduzido"; CAIXA="$RAIZ_SB/plugins/caixa"
mkdir -p "$PLUG" "$CAIXA/skills/trabalhar/assets" "$CLAUDE_CONFIG_DIR/plugins" "$APPDATA" "$LOCALAPPDATA"
cp "$SRC/test/fixtures/territorio/conduzido/territorio.json" "$PLUG/territorio.json"
cp "$SRC/test/fixtures/territorio/check-gates-falso.py" "$CAIXA/skills/trabalhar/assets/check-gates.py"
registro() { # pasta de config, installPath do plugin caixa
  mkdir -p "$1/plugins"
  printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUG" "$2" > "$1/plugins/installed_plugins.json"
}
registro "$CLAUDE_CONFIG_DIR" "$CAIXA"

estado() { # raiz, slug, json
  mkdir -p "$1/docs/rainforest/estado"; printf '%s' "$3" > "$1/docs/rainforest/estado/$2.json"
}
base_git() { # pasta, nome da branch principal
  mkdir -p "$1" && (cd "$1" && git init -q && git symbolic-ref HEAD "refs/heads/$2" \
    && git config user.name teste && git config user.email teste && git config core.autocrlf false)
}
# Repo conduzido: um .prw commitado na main (o territorio se detecta e nao entra no diff da demanda).
novo_repo() { # nome: define R, GJ, EV e REG
  R="$RAIZ_SB/$1"; base_git "$R" main
  mkdir -p "$R/cliente-a/Fontes"; echo base > "$R/cliente-a/Fontes/BASE.prw"; echo base > "$R/LEIAME.md"
  (cd "$R" && git add -A && git commit -q -m base && git checkout -q -b fluxo/saldo-lote)
  estado "$R" "$S" "$CONDUZIDO"
  GJ="$R/cliente-a/docs/plans/$S.gates.json"
  EV="$R/cliente-a/docs/plans/$S-evidencias"
  REG="$R/docs/rainforest/conducao/$S.json"
}
com_fonte() { echo novo > "$R/cliente-a/Fontes/NOVO.prw"; }
semear() { # conteudo extra da raiz do gates.json (ja com o design do time)
  mkdir -p "$(dirname "$GJ")"
  printf '{"schema_version": 2, "slug": "%s", %s%s}\n' "$S" "$DESIGN_TIME" "${1:-}" > "$GJ"
}
guardar() { cp "$GJ" "$SBP/antes.json"; rm -f "$SBP/reg-antes.json"; [ ! -e "$REG" ] || cp "$REG" "$SBP/reg-antes.json"; }
intacto() { cmp -s "$GJ" "$SBP/antes.json"; }
reg_intacto() { # desde o ultimo guardar: mesmo conteudo, ou continua sem existir
  if [ -e "$SBP/reg-antes.json" ]; then cmp -s "$REG" "$SBP/reg-antes.json"; else [ ! -e "$REG" ]; fi
}

echo "== 0. resposta do dev nunca dada =="
novo_repo r0; com_fonte; semear; guardar
G --gate tests_unit --status dispensado
espera "sem_probat nunca respondida: exit 3 com o comando que grava a resposta" 3 'node scripts/territorio.cjs local gravar --chave sem_probat'
G --gate compile --status ok --ambiente amb_proprio --json '{"comando":"c","exit":0}'
espera "ambientes_proprios nunca respondida: compile sai 3" 3 'local gravar --chave ambientes_proprios'
rodar ambiente --slug "$S" --nome amb_proprio
espera "ambientes_proprios nunca respondida: ambiente sai 3" 3 'ambientes_proprios'
intacto; caso "resposta que falta deixa o gates.json intacto" $?
T local gravar --chave ambientes_proprios --valor 'AMB_PROPRIO,AMB_TESTE' --raiz "$R" >/dev/null 2>&1
G --gate tests_unit --status dispensado
espera "so ambientes_proprios respondida: tests_unit dispensado segue saindo 3" 3 'sem_probat'

echo "== 1. gravar feliz de cada gate =="
novo_repo r1; com_fonte
G --gate design --status pendente --json '{"doc":"cliente-a/docs/plans/d.md"}'
feliz "design pendente cria o gates.json" design pendente humano
prova "$GJ" 'g.design.doc==="cliente-a/docs/plans/d.md" && !("decisao" in g.design) && Object.keys(g).sort().join()==="branch,design,schema_version,slug"'
caso "design pendente: doc guardado e raiz sem chave a mais" $?
[ ! -e "$REG" ]; caso "design pendente nao registra aprovacao" $?
G --gate design --status aprovado --ok '  pode seguir  ' --json "$DECISAO"
feliz "design aprovado" design aprovado humano
prova "$GJ" 'g.design.decisao.motivo==="pode seguir" && g.design.decisao.escolha==="a" && g.design.decisao.alternativa_descartada==="b" && g.design.decisao.quem==="dev"'
caso "sem motivo no --json, a frase do --ok vira decisao.motivo" $?
prova "$REG" 'g.aprovacoes.length===1 && g.aprovacoes[0].gate==="design" && g.aprovacoes[0].frase==="pode seguir" && !isNaN(Date.parse(g.aprovacoes[0].data))'
caso "--ok gravado em docs/rainforest/conducao com gate e data" $?
G --gate design --status aprovado --ok 'aprovo' --json '{"decisao":{"escolha":"a","alternativa_descartada":"b","quem":"dev","motivo":"menor diff","prompt_id":"p-1"}}'
feliz "design aprovado com motivo proprio" design aprovado humano
prova "$GJ" 'g.design.decisao.motivo==="menor diff" && g.design.decisao.prompt_id==="p-1"'
caso "motivo do --json vence a frase do --ok e prompt_id e guardado" $?
G --gate verify --status pendente
feliz "verify pendente" verify pendente humano
G --gate verify --status aprovado --ok 'conferido'
feliz "verify aprovado" verify aprovado humano
prova "$REG" 'g.aprovacoes.length===3 && g.aprovacoes[2].gate==="verify" && g.aprovacoes[2].frase==="conferido"'
caso "aprovacao do verify se soma as do design" $?
G --gate plan --status ok --json '{"file":"cliente-a/docs/plans/p.md"}'
feliz "plan ok" plan ok maquina
prova "$GJ" 'g.plan.file==="cliente-a/docs/plans/p.md"'; caso "plan guarda file" $?
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","empresa":"99","hydrated_from":{"ambiente":"base-x","fatia":["pedidos"],"schema":"hidr_saldo","expira_em":"2027-02-01","at":"2026-12-27"}}'
feliz "ambiente sandbox" ambiente ok maquina
prova "$GJ" 'g.ambiente.tipo==="sandbox" && g.ambiente.stack==="local" && g.ambiente.empresa==="99" && g.ambiente.hydrated_from.ambiente==="base-x" && g.ambiente.hydrated_from.fatia[0]==="pedidos" && g.ambiente.hydrated_from.schema==="hidr_saldo" && g.ambiente.hydrated_from.expira_em==="2027-02-01" && g.ambiente.hydrated_from.at==="2026-12-27"'
caso "ambiente sandbox guarda stack, empresa e hydrated_from (objeto)" $?
guardar
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":"base-x"}'
espera "hydrated_from como texto recusa, nomeando o campo" 2 'ambiente: hydrated_from tem de ser objeto'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"fatia":["a"],"schema":"hidr_x","expira_em":"2027-02-01"}}'
espera "hydrated_from sem ambiente recusa" 2 'campo ambiente obrigatorio'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","schema":"hidr_x","expira_em":"2027-02-01"}}'
espera "hydrated_from sem fatia recusa" 2 'campo fatia obrigatorio'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","fatia":[],"schema":"hidr_x","expira_em":"2027-02-01"}}'
espera "hydrated_from com fatia vazia recusa" 2 'campo fatia obrigatorio'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","fatia":["a"],"schema":"Hidr-X","expira_em":"2027-02-01"}}'
espera "hydrated_from com schema fora do padrao recusa" 2 'campo schema tem de casar com hidr_'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","fatia":["a"],"schema":"hidr_x","expira_em":"2027-02-30"}}'
espera "hydrated_from com data que nao existe recusa" 2 'campo expira_em tem de ser AAAA-MM-DD'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","fatia":["a"],"schema":"hidr_x","expira_em":"01/02/2027"}}'
espera "hydrated_from com data em outro formato recusa" 2 'campo expira_em tem de ser AAAA-MM-DD'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local","hydrated_from":{"ambiente":"x","fatia":["a"],"schema":"hidr_x","expira_em":"2027-02-01","extra":1}}'
espera "hydrated_from com chave fora do contrato recusa" 2 'chave desconhecida no --json de ambiente.hydrated_from: extra'
intacto; caso "hydrated_from recusado nao mexe no gates.json" $?
G --gate ambiente --status ok --json '{"tipo":"cliente","url":"http://host.invalid/app","justificativa":"so la tem o dado"}'
feliz "ambiente cliente" ambiente ok maquina
prova "$GJ" 'g.ambiente.url==="http://host.invalid/app" && g.ambiente.justificativa==="so la tem o dado" && !("stack" in g.ambiente)'
caso "ambiente cliente guarda url e justificativa e substitui o sandbox" $?
G --gate lint --status ok --json '{"comando":"advpls appre","exit":0}'
feliz "lint ok" lint ok maquina
prova "$GJ" 'g.lint.comando==="advpls appre" && g.lint.exit===0'; caso "lint guarda comando e exit" $?
G --gate lint --status reprovado --json '{"comando":"advpls appre","exit":1}'
feliz "lint reprovado aceita exit diferente de zero" lint reprovado maquina
G --gate compile --status ok --ambiente AMB_PROPRIO --json '{"comando":"advpls cli","exit":0}'
feliz "compile ok" compile ok maquina
G --gate code_review --status ok --json '{"agente":"revisor-a"}'
feliz "code_review ok" code_review ok maquina
G --gate spec_review --status ok --json '{"agente":"revisor-b"}'
feliz "spec_review ok" spec_review ok maquina
prova "$GJ" 'g.code_review.agente==="revisor-a" && g.spec_review.agente==="revisor-b"'; caso "cada revisao guarda o proprio agente" $?
G --gate deploy --status ok --ambiente amb_teste --json '{"validated":true}'
feliz "deploy ok" deploy ok maquina
prova "$GJ" 'g.deploy.validated===true'; caso "deploy guarda validated" $?
G --gate deploy --status pendente --ambiente amb_teste
feliz "deploy pendente sem validated" deploy pendente maquina
G --gate tests_unit --status ok --json '{"evidencia":"harness verde"}'
feliz "tests_unit ok" tests_unit ok maquina
prova "$GJ" 'g.tests_unit.evidencia==="harness verde"'; caso "tests_unit guarda evidencia" $?
G --gate qa_e2e --status ok --json '{"url":"http://host.invalid/app"}'
feliz "qa_e2e ok" qa_e2e ok maquina
mkdir -p "$EV"; : > "$EV/tela.png"
G --gate evidence --status ok --json '{"url":"http://host.invalid/app","steps_without_print":0}'
feliz "evidence ok" evidence ok maquina
espera "evidence ok lembra que print se confere a olho" 0 'print se confere a olho'
sem_tmp "$R"; caso "gravacoes aprovadas nao deixam temporario" $?

echo "== 2. validador reprova =="
novo_repo r2; com_fonte; semear ', "chave_do_time": 1'; guardar
G --gate plan --status ok --json '{"file":"p.md"}'
v=1; [ "$rc" = 2 ] && intacto && v=0
caso "validador reprova: exit 2 e o gates.json fica byte a byte igual" $v
espera "reprovado: a mensagem traz o motivo do validador, nao so o FALHOU" 2 'chave desconhecida na raiz: chave_do_time'
espera "reprovado: a mensagem nomeia o alvo" 2 "cliente-a/docs/plans/$S.gates.json"
v=1; ! printf '%s' "$saida" | grep -qF '.tmp' && v=0; caso "reprovado: a mensagem nao traz o nome do temporario" $v
sem_tmp "$R"; caso "reprovado: nenhum temporario sobra" $?
G --gate design --status aprovado --ok 'pode seguir' --json "$DECISAO"
v=1; [ "$rc" = 2 ] && [ ! -e "$REG" ] && intacto && v=0
caso "validador reprova o design aprovado: nenhuma aprovacao registrada" $v
semear; G --gate plan --status ok --json '{"file":"p.md"}'
espera "controle: o mesmo gravar sem a chave do time sai 0" 0 'gravado: plan=ok'
novo_repo r2b
G --gate plan --status ok --json '{"file":"p.md"}'
v=1; [ "$rc" = 2 ] && [ ! -e "$GJ" ] && sem_tmp "$R" && v=0
caso "sem design no arquivo o validador reprova e nada e criado" $v

echo "== 3. uso errado: exit 1 =="
novo_repo r3; com_fonte; semear; guardar
G --gate xis --status ok; espera "gate desconhecido" 1 'gate desconhecido: xis'
G --gate ../x --status ok; espera "gate com ../" 1 'gate desconhecido'
G --gate constructor --status ok; espera "gate com nome de prototipo" 1 'gate desconhecido'
G --gate plan --status ok --json '{"file": NAOJSON'
espera "--json invalido" 1 'nao e JSON valido'
v=1; ! printf '%s' "$saida" | grep -qF NAOJSON && v=0; caso "--json invalido nao e ecoado" $v
for j in '[1]' 'null' '"x"' '7'; do
  G --gate plan --status ok --json "$j"; espera "--json que nao e objeto ($j)" 1 'tem de ser um objeto'
done
G --gate plan; espera "sem --status" 1 '--status obrigatorio'
G --status ok; espera "sem --gate" 1 '--gate obrigatorio'
rodar gravar --gate plan --status ok; espera "sem --slug" 1 '--slug obrigatorio'
G --gate compile --status ok --json '{"comando":"c","exit":0}'; espera "compile sem --ambiente" 1 'compile exige --ambiente'
G --gate deploy --status pendente; espera "deploy sem --ambiente" 1 'deploy exige --ambiente'
G --gate plan --status ok --forca sim; espera "flag desconhecida" 1 'flag desconhecida: --forca'
G --gate plan --status; espera "flag sem valor" 1 '--status sem valor'
G --gate plan --status ok solto; espera "argumento solto" 1 'argumento solto'
G --gate plan --status ok --ok 'sim' --json '{"file":"p.md"}'; espera "--ok fora de design e verify" 1 '--ok so vale'
G --gate plan --status ok --ambiente amb_proprio --json '{"file":"p.md"}'; espera "--ambiente fora de compile e deploy" 1 '--ambiente so vale'
G --gate blocked --status limpo --ok 'sim'; espera "blocked com --ok" 1 'blocked nao recebe'
rodar apagar --slug "$S"; espera "subcomando desconhecido" 1 'uso: gates-time.cjs'
intacto; caso "uso errado nao mexe no gates.json" $?

echo "== 4. recusa por regra: exit 2 =="
BARRA="$(node -e 'process.stdout.write(String.fromCharCode(92))')"
for s in '../x' 'a/b' "a${BARRA}b" 'a..b' '..' '.oculto'; do
  rodar gravar --slug "$s" --gate plan --status ok --json '{"file":"p.md"}'
  espera "slug recusado ($s)" 2 'slug invalido'
done
rodar conferir --slug '../x'; espera "conferir tambem recusa slug com barra" 2 'slug invalido'
rodar autorizar --slug '../x' --ambiente amb_cliente --ok 'sim'; espera "autorizar tambem recusa slug com barra" 2 'slug invalido'
rodar gravar --slug sem-estado --gate plan --status ok --json '{"file":"p.md"}'; espera "slug sem estado" 2 'nao e conduzido'
estado "$R" sem-conducao '{"slug":"sem-conducao"}'
rodar gravar --slug sem-conducao --gate plan --status ok --json '{"file":"p.md"}'; espera "gravar em estado sem conducao" 2 'nao e conduzido'
rodar conferir --slug sem-conducao; espera "conferir em estado sem conducao" 2 'nao e conduzido'
G --gate plan --status ok --json '{"file":"p.md","extra":1}'; espera "chave extra no --json" 2 'chave desconhecida no --json de plan: extra'
G --gate plan --status ok --json '{"file":"p.md","at":"2000-01-01"}'; espera "--json nao sobrescreve at" 2 'chave desconhecida no --json de plan: at'
G --gate plan --status ok --json '{"file":"p.md","by":"outro"}'; espera "--json nao sobrescreve by" 2 'chave desconhecida no --json de plan: by'
G --gate plan --status ok --json '{"file":"p.md","__proto__":{"a":1}}'; espera "chave __proto__ no --json" 2 '__proto__'
G --gate design --status aprovado --ok 'sim' --json '{"decisao":{"escolha":"a","alternativa_descartada":"b","quem":"dev","extra":1}}'
espera "chave extra dentro de decisao" 2 'design.decisao: extra'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"s","porta":1}'; espera "chave extra no ambiente" 2 'porta'
G --gate plan --status aprovado --json '{"file":"p.md"}'; espera "status fora da lista (plan aprovado)" 2 'nao aceito em plan'
G --gate lint --status dispensado; espera "status fora da lista (lint dispensado)" 2 'nao aceito em lint'
G --gate design --status ok; espera "status fora da lista (design ok)" 2 'nao aceito em design'
G --gate plan --status ok; espera "campo obrigatorio ausente (plan.file)" 2 'campo file obrigatorio'
G --gate plan --status ok --json '{"file":"   "}'; espera "campo obrigatorio so com espacos" 2 'campo file obrigatorio'
G --gate code_review --status ok; espera "code_review sem agente" 2 'campo agente obrigatorio'
G --gate tests_unit --status ok; espera "tests_unit ok sem evidencia" 2 'campo evidencia obrigatorio'
G --gate lint --status ok --json '{"comando":"c","exit":1}'; espera "lint ok com exit 1" 2 'lint com ok exige exit 0'
G --gate compile --status ok --ambiente amb_proprio --json '{"comando":"c","exit":1}'; espera "compile ok com exit 1" 2 'compile com ok exige exit 0'
G --gate lint --status ok --json '{"comando":"c","exit":"0"}'; espera "exit como texto" 2 'tem de ser inteiro'
G --gate deploy --status ok --ambiente amb_proprio; espera "deploy ok sem validated" 2 'exige validated: true'
G --gate deploy --status ok --ambiente amb_proprio --json '{"validated":false}'; espera "deploy ok com validated false" 2 'exige validated: true'
G --gate deploy --status ok --ambiente amb_proprio --json '{"validated":"true"}'; espera "validated como texto" 2 'true ou false'
G --gate ambiente --status ok --json '{"tipo":"outro"}'; espera "ambiente com tipo invalido" 2 'sandbox ou cliente'
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"s","url":"u"}'; espera "sandbox com url" 2 'sandbox nao recebe'
G --gate ambiente --status ok --json '{"tipo":"cliente","url":"u","justificativa":"j","stack":"s"}'; espera "cliente com stack" 2 'cliente nao recebe stack'
G --gate ambiente --status ok --json '{"tipo":"cliente","url":"u"}'; espera "cliente sem justificativa" 2 'campo justificativa obrigatorio'
G --gate design --status aprovado --json "$DECISAO"; espera "design aprovado sem --ok" 2 'exige --ok'
G --gate design --status aprovado --ok '   ' --json "$DECISAO"; espera "design aprovado com --ok em branco" 2 'exige --ok'
G --gate design --status aprovado --ok 'sim'; espera "design aprovado sem decisao" 2 'exige decisao'
G --gate design --status aprovado --ok 'sim' --json '{"decisao":{"escolha":"a","alternativa_descartada":"b"}}'
espera "design aprovado com decisao sem quem" 2 'decisao.quem obrigatorio'
G --gate design --status aprovado --ok 'sim' --json '{"decisao":"a"}'; espera "decisao que nao e objeto" 2 'decisao tem de ser objeto'
G --gate design --status reprovado --ok 'sim'; espera "--ok com design reprovado" 2 'so vale com status aprovado'
G --gate verify --status aprovado; espera "verify aprovado sem --ok" 2 'verify aprovado exige --ok'
G --gate evidence --status ok --json '{"url":"u","steps_without_print":0}'; espera "evidence ok sem pasta de print" 2 'ao menos um print'
v=1; intacto && [ ! -e "$REG" ] && sem_tmp "$R" && v=0
caso "nenhuma recusa mexeu no gates.json, registrou aprovacao ou deixou temporario" $v
printf '{ nao json' > "$GJ"; guardar
G --gate plan --status ok --json '{"file":"p.md"}'
v=1; [ "$rc" = 2 ] && intacto && v=0; caso "gates.json existente ilegivel: exit 2 e nao e tocado" $v
printf '[1]' > "$GJ"; guardar
G --gate plan --status ok --json '{"file":"p.md"}'
v=1; [ "$rc" = 2 ] && intacto && v=0; caso "gates.json existente que e lista: exit 2 e nao e tocado" $v

echo "== 4b. demanda sem e com arquivo exclusivo =="
novo_repo r4; semear; echo mudou > "$R/LEIAME.md"; guardar
G --gate lint --status ok --json '{"comando":"c","exit":0}'; espera "lint em demanda sem arquivo exclusivo" 2 'nao tem arquivo exclusivo'
G --gate compile --status ok --ambiente amb_proprio --json '{"comando":"c","exit":0}'; espera "compile em demanda sem arquivo exclusivo" 2 'nao tem arquivo exclusivo'
G --gate code_review --status ok --json '{"agente":"r"}'; espera "code_review em demanda sem arquivo exclusivo" 2 'nao tem arquivo exclusivo'
echo 'cliente-a/Fontes/IGNORADO.prw' > "$R/.gitignore"; echo x > "$R/cliente-a/Fontes/IGNORADO.prw"
G --gate lint --status ok --json '{"comando":"c","exit":0}'; espera "arquivo exclusivo ignorado pelo git nao conta" 2 'nao tem arquivo exclusivo'
intacto; caso "as recusas por falta de arquivo exclusivo nao mexem no arquivo" $?
G --gate spec_review --status ok --json '{"agente":"r"}'; espera "vizinho: spec_review nao pede arquivo exclusivo" 0 'gravado'
echo x > "$R/cliente-a/Fontes/MAIUSCULO.PRW"
G --gate lint --status ok --json '{"comando":"c","exit":0}'; espera "arquivo exclusivo nao rastreado (.PRW maiusculo): lint passa" 0 'gravado: lint=ok'
G --gate compile --status ok --ambiente amb_proprio --json '{"comando":"c","exit":0}'; espera "nao rastreado: compile passa" 0 'gravado: compile=ok'
G --gate code_review --status ok --json '{"agente":"r"}'; espera "nao rastreado: code_review passa" 0 'gravado: code_review=ok'

echo "== 5. ambiente proprio e de cliente =="
novo_repo r5; com_fonte; semear
C='{"comando":"c","exit":0}'
G --gate compile --status ok --ambiente amb_proprio --json "$C"; espera "proprio com diferenca de maiuscula e o mesmo nome" 0 'gravado: compile=ok'
rodar ambiente --slug "$S" --nome '  Amb_Proprio  '; espera "ambiente proprio responde 0 (maiuscula e espacos)" 0 'proprio (lista local)'
guardar
G --gate compile --status ok --ambiente AMB_CLIENTE --json "$C"; espera "compile em ambiente de cliente" 2 'e de cliente'
G --gate deploy --status ok --ambiente amb_cliente --json '{"validated":true}'; espera "deploy em ambiente de cliente" 2 'e de cliente'
G --gate compile --status ok --ambiente amb_prop --json "$C"; espera "pedaco de um nome proprio e de cliente" 2 'e de cliente'
G --gate compile --status ok --ambiente 'amb_proprio,amb_teste' --json "$C"; espera "a lista inteira como nome e de cliente" 2 'e de cliente'
G --gate compile --status ok --ambiente '' --json "$C"; espera "ambiente vazio e de cliente" 2 'e de cliente'
rodar ambiente --slug "$S" --nome amb_cliente; espera "ambiente de cliente responde 2 antes de compilar" 2 'e de cliente'
intacto; caso "ambiente de cliente recusado nao mexe no arquivo" $?
rodar autorizar --slug "$S" --ambiente amb_cliente; espera "autorizar sem --ok" 1 '--ok obrigatorio'
rodar autorizar --slug "$S" --ambiente amb_cliente --ok '  '; espera "autorizar com --ok em branco" 1 '--ok obrigatorio'
rodar autorizar --slug "$S" --ok 'sim'; espera "autorizar sem --ambiente" 1 '--ambiente obrigatorio'
rodar autorizar --slug "$S" --ambiente 'a b' --ok 'sim'; espera "autorizar nome com espaco" 2 'nome de ambiente'
reg_intacto; caso "autorizar recusado nao mexe no registro" $?
rodar autorizar --slug "$S" --ambiente Amb_Cliente --ok 'pode compilar la'; espera "autorizar sai 0" 0 'autorizado: ambiente amb_cliente'
prova "$REG" 'g.ambientes.length===1 && g.ambientes[0].nome==="amb_cliente" && g.ambientes[0].frase==="pode compilar la" && /^\d{4}-\d\d-\d\d$/.test(g.ambientes[0].data)'
caso "autorizar guarda nome, frase e data" $?
rodar autorizar --slug "$S" --ambiente AMB_CLIENTE --ok 'de novo'
v=1; [ "$rc" = 0 ] && prova "$REG" 'g.ambientes.length===1' && v=0; caso "autorizar o mesmo nome duas vezes nao duplica" $v
rodar ambiente --slug "$S" --nome AMB_CLIENTE; espera "depois de autorizar, ambiente responde 0" 0 'autorizado neste fluxo'
G --gate compile --status ok --ambiente AMB_CLIENTE --json "$C"; espera "depois de autorizar, compile passa" 0 'gravado: compile=ok'
G --gate deploy --status ok --ambiente amb_cliente --json '{"validated":true}'; espera "depois de autorizar, deploy passa" 0 'gravado: deploy=ok'
G --gate compile --status ok --ambiente amb_cliente2 --json "$C"; espera "ok de um nome nao vale para outro" 2 'e de cliente'
estado "$R" outra-demanda "$CONDUZIDO"
rodar ambiente --slug outra-demanda --nome amb_cliente; espera "ok de uma demanda nao vale para outra" 2 'e de cliente'
rodar ambiente --slug "$S"; espera "ambiente sem --nome" 1 '--nome obrigatorio'
# B2: o registro traz plano_gerado (do plano-time); autorizar grava o registro de novo e não pode apagá-lo.
node -e 'const fs=require("fs"); const f=process.argv[1]; const g=JSON.parse(fs.readFileSync(f,"utf8")); g.plano_gerado="abc123"; fs.writeFileSync(f, JSON.stringify(g));' "$REG"
rodar autorizar --slug "$S" --ambiente amb_novo_x --ok 'segunda frase'
prova "$REG" 'g.plano_gerado==="abc123" && g.ambientes.length===2'
caso "autorizar preserva o plano_gerado do registro" $?
# gravar com --ok (design aprovado) reescreve o registro de aprovacoes: plano_gerado tem de sobreviver.
G --gate design --status aprovado --ok 'frase do dev' --json "$DECISAO"
prova "$REG" 'g.plano_gerado==="abc123" && g.aprovacoes.some((a) => a.gate==="design") && g.ambientes.length===2'
caso "gravar design com --ok preserva plano_gerado e as aprovacoes" $?
printf '{ nao json' > "$REG"; cp "$REG" "$SBP/reg-antes.json"
rodar autorizar --slug "$S" --ambiente amb_novo --ok 'sim'
v=1; [ "$rc" = 2 ] && cmp -s "$REG" "$SBP/reg-antes.json" && v=0
caso "registro de conducao ilegivel: autorizar sai 2 e nao o toca" $v

echo "== 6. tests_unit dispensado =="
novo_repo r6; semear; guardar
T local gravar --chave sem_probat --valor nao --raiz "$R" >/dev/null 2>&1
G --gate tests_unit --status dispensado; espera "sem_probat nao: exit 2" 2 'so vale com sem_probat sim'
intacto; caso "sem_probat nao: arquivo intacto" $?
T local gravar --chave sem_probat --valor sim --raiz "$R" >/dev/null 2>&1
G --gate tests_unit --status dispensado --json '{"dispensa":{"motivo":"outro"}}'
espera "a dispensa nao se escreve pelo --json" 2 'chave desconhecida no --json de tests_unit'
G --gate tests_unit --status dispensado
feliz "sem_probat sim: dispensa gravada" tests_unit dispensado maquina
prova "$GJ" 'Object.keys(g.tests_unit).sort().join()==="at,by,dispensa,owner,status" && Object.keys(g.tests_unit.dispensa).sort().join()==="categoria,dev,motivo,registrado_em,tentativa"'
caso "dispensa com as cinco chaves e so elas" $?
prova "$GJ" 'const d=g.tests_unit.dispensa; d.dev==="teste" && d.categoria==="outro" && d.motivo==="sem PROBAT por decisão do dev" && d.tentativa==="nenhuma: PROBAT não usado por decisão do dev" && d.registrado_em===(()=>{const x=new Date();const p=(n)=>String(n).padStart(2,"0");return x.getFullYear()+"-"+p(x.getMonth()+1)+"-"+p(x.getDate())})()'
caso "dispensa com os valores da D14" $?

# B5: a data do registro sai do relógio local. Dois fusos com 26 h de diferença dão datas locais
# diferentes a qualquer hora; cada registro tem de bater com a que o próprio node calcula no fuso dele.
# O TZ do ambiente não chega ao node nesta máquina (o process.env.TZ vem vazio): o fuso entra por
# preload, que o atribui antes de qualquer data ser calculada.
TZFIXO="$RAIZ_SB/tz-fixo.cjs"
printf '%s\n' 'process.env.TZ = process.env.RFM_TZ_TESTE;' > "$TZFIXO"
data_local() { RFM_TZ_TESTE="$1" node -r "$TZFIXO" -e 'const d=new Date(); const p=(n)=>String(n).padStart(2,"0"); process.stdout.write(d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate()))'; }
novo_repo r6z; semear; guardar
T local gravar --chave sem_probat --valor sim --raiz "$R" >/dev/null 2>&1
for z in Etc/GMT+12 Etc/GMT-14; do
  esperado="$(data_local "$z")"
  RFM_TZ_TESTE="$z" node -r "$TZFIXO" "$SRC/scripts/gates-time.cjs" gravar --slug "$S" --gate tests_unit --status dispensado --raiz "$R" >/dev/null 2>&1; rc_z=$?
  v=1; [ "$rc_z" = 0 ] && prova "$GJ" "g.tests_unit.dispensa.registrado_em==='$esperado'" && v=0
  caso "registrado_em com TZ=$z e a data local do node ($esperado)" $v
done
e_neg="$(data_local Etc/GMT+12)"; e_pos="$(data_local Etc/GMT-14)"
v=1; [ -n "$e_neg" ] && [ "$e_neg" != "$e_pos" ] && v=0
caso "os dois fusos dao datas locais diferentes ($e_neg e $e_pos)" $v

echo "== 8. evidencias =="
novo_repo r8; semear; guardar
E='{"url":"http://host.invalid/app","steps_without_print":0}'
K="sen""ha"; SEG="Zq7""vLm2Xp9""Rt4Kd8"
CHAVE="gh""p_""$(printf 'A1b2%.0s' 1 2 3 4 5 6 7 8 9)"
AUT="Authori""zation"; BEA="Bea""rer"; BAS="Bas""ic"
limpa_ev() { rm -rf "$EV"; mkdir -p "$EV/sub/fundo"; : > "$EV/a.png"; }
G --gate evidence --status ok --json "$E"; espera "evidence ok sem pasta" 2 'ao menos um print'
G --gate evidence --status pendente --json "$E"; espera "evidence pendente sem print recusa: ao menos um print em qualquer status" 2 'ao menos um print'
G --gate evidence --status reprovado --json '{"url":"u","steps_without_print":1}'; espera "evidence reprovado com passo sem print recusa" 2 'steps_without_print tem de ser 0'
G --gate evidence --status reprovado --json '{"url":"u","steps_without_print":0}'; espera "evidence reprovado sem print recusa" 2 'ao menos um print'
mkdir -p "$EV"; echo nota > "$EV/nota.txt"
G --gate evidence --status ok --json "$E"; espera "so texto na pasta nao e print" 2 'ao menos um print'
limpa_ev; : > "$EV/b.JPG"; : > "$EV/sub/c.jpeg"; : > "$EV/sub/fundo/d.webp"; echo nota > "$EV/nota.txt"; : > "$EV/e.gif"
G --gate evidence --status ok --json "$E"
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.evidence.prints===4' && v=0
caso "prints contados com subpasta e extensao maiuscula (gif e txt fora)" $v
G --gate evidence --status ok --json '{"url":"u","steps_without_print":0,"prints":9}'; espera "prints vindo do --json" 2 'chave desconhecida no --json de evidence: prints'
G --gate evidence --status ok --json '{"url":"u","steps_without_print":-1}'; espera "steps_without_print negativo" 2 'nao pode ser negativo'
G --gate evidence --status ok --json '{"url":"u","steps_without_print":"0"}'; espera "steps_without_print como texto" 2 'tem de ser inteiro'
G --gate evidence --status ok --json '{"steps_without_print":0}'; espera "evidence sem url" 2 'campo url obrigatorio'

limpa_ev; printf 'linha um\n%s: %s\n' "$K" "$SEG" > "$EV/sub/fundo/resposta.txt"; guardar
for gate in qa_e2e evidence; do
  j='{}'; [ "$gate" = evidence ] && j="$E"
  G --gate "$gate" --status ok --json "$j"
  v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF "$S-evidencias/sub/fundo/resposta.txt:2 [credencial]" && ! printf '%s' "$saida" | grep -qF "$SEG" && v=0
  caso "credencial em texto recusa $gate com arquivo e linha, sem o valor" $v
done
G --gate qa_e2e --status reprovado; espera "credencial recusa mesmo com status reprovado" 2 '[credencial]'
limpa_ev; printf 'saida %s fim\n' "$CHAVE" > "$EV/log.txt"; guardar
G --gate qa_e2e --status ok
v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'log.txt:1 [chave-conhecida]' && ! printf '%s' "$saida" | grep -qF "$CHAVE" && v=0
caso "chave de prefixo conhecido recusa, sem o valor" $v

auth_recusa() { # rotulo, linha da evidencia: recusa 2, linha 1, sem o valor, arquivo intacto
  limpa_ev; printf '%s\n' "$2" > "$EV/http.log"; guardar
  G --gate qa_e2e --status ok
  v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'http.log:1 [Authorization sem mascara]' && ! printf '%s' "$saida" | grep -qF "$SEG" && v=0
  caso "$1" $v
}
auth_passa() { # rotulo, linha da evidencia
  limpa_ev; printf '%s\n' "$2" > "$EV/http.log"
  G --gate qa_e2e --status ok
  espera "$1" 0 'gravado: qa_e2e=ok'
}
auth_recusa "evidencia com Authorization nao mascarado recusa qa_e2e" "> $AUT: $BEA $SEG"
auth_recusa "cabecalho Basic nao mascarado recusa" "$AUT: $BAS $SEG=="
auth_recusa "cabecalho em JSON nao mascarado recusa" "{\"$AUT\": \"$BEA $SEG\"}"
auth_recusa "cabecalho em minusculas e sem espaco recusa" "authori""zation:$BEA $SEG"
auth_recusa "tres asteriscos com o valor grudado recusa" "$AUT: $BEA ***$SEG"
auth_recusa "dois asteriscos nao mascaram" "$AUT: $BEA **$SEG"
limpa_ev; printf '%s: %s %s\n' "$AUT" "$BEA" "$SEG" > "$EV/http.log"
G --gate evidence --status ok --json "$E"; espera "Authorization nao mascarado recusa evidence tambem" 2 'Authorization sem mascara'
auth_passa "Authorization com *** passa" "> $AUT: $BEA ***"
auth_passa "Authorization com <token> passa" "> $AUT: $BAS <token>"
auth_passa "Authorization mascarado em JSON passa" "{\"$AUT\": \"$BEA ***\", \"a\": 1}"
auth_passa "HAR compacto e mascarado passa" "{\"name\":\"$AUT\",\"value\":\"$BEA ***\",\"a\":1}"
BAR=$(node -p 'String.fromCharCode(92)')
auth_passa "JSON escapado e mascarado passa" "{$BAR\"$AUT$BAR\": $BAR\"$BEA <redigido>$BAR\"}"
auth_recusa "JSON escapado em log nao mascarado recusa" "{$BAR\"$AUT$BAR\": $BAR\"$BEA $SEG$BAR\"}"
auth_recusa "HAR numa linha nao mascarado recusa" "{\"name\": \"$AUT\", \"value\": \"$BEA $SEG\"}"
auth_recusa "HAR com o valor em linha propria recusa" "\"value\": \"$BEA $SEG\","
auth_recusa "valor grudado depois de <x> recusa" "$AUT: $BEA <x>$SEG"
auth_recusa "valor real embrulhado em <> recusa" "$AUT: $BEA <$SEG>"
auth_recusa "segundo Authorization da linha recusa" "$AUT: $BEA *** $AUT: $BEA $SEG"
utf16() { # le|be|sem-bom, linha: grava em UTF-16 no http.log
  limpa_ev
  node -e '
    const [forma, linha, arq] = process.argv.slice(1);
    const b = Buffer.from((forma === "sem-bom" ? "" : "\ufeff") + linha + "\n", "utf16le");
    require("fs").writeFileSync(arq, forma === "be" ? b.swap16() : b);
  ' "$1" "$2" "$EV/http.log"; guardar
  G --gate qa_e2e --status ok
}
for forma in le be; do
  utf16 $forma "$K: $SEG"; espera "UTF-16 $forma com credencial recusa" 2 'http.log:1 [credencial]'
  utf16 $forma "tudo certo"; espera "vizinho: UTF-16 $forma sem credencial passa" 0 'gravado: qa_e2e=ok'
done
utf16 sem-bom "tudo certo"; espera "UTF-16 sem BOM nao se confere: recusa" 2 'nem texto legivel'

sem_valor() { # rotulo (depois de um G): recusa por credencial, sem o valor, arquivo intacto
  v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'traz credencial' && ! printf '%s' "$saida" | grep -qF "$SEG" && v=0
  caso "$1" $v
}
guardar
G --gate qa_e2e --status ok --json "{\"url\":\"http://host.invalid/?$K=$SEG\"}"; sem_valor "credencial na url do --json recusa"
G --gate qa_e2e --status ok --json "{\"url\":\"http://fulano:$SEG@host.invalid/\"}"; sem_valor "url com usuario e valor secreto recusa"
G --gate design --status aprovado --ok "ok, $K: $SEG" --json "$DECISAO"; sem_valor "credencial na frase do --ok recusa"
G --gate blocked --status aberto --json "{\"kind\":\"pergunta\",\"prompt\":\"use $K: $SEG\"}"; sem_valor "credencial no blocked recusa"
reg_intacto; caso "recusa por credencial nao mexe no registro" $?
rodar autorizar --slug "$S" --ambiente amb_cliente --ok "sim, $K: $SEG"; sem_valor "credencial no autorizar recusa"
min=$(printf '%s: %s' "$AUT" "$BEA" | tr 'A-Z' 'a-z'); curto="ab""c12"
for esquema in "$AUT: $BAS" "$AUT: $BEA" "$min"; do
  G --gate blocked --status aberto --json "{\"waiting_input\":\"chamei com $esquema $SEG e deu 401\"}"; sem_valor "cabecalho [$esquema] no --json recusa"
  G --gate design --status aprovado --ok "ok, use $esquema $SEG no teste" --json "$DECISAO"; sem_valor "cabecalho [$esquema] no --ok recusa"
  rodar autorizar --slug "$S" --ambiente amb_cliente --ok "sim, $esquema $SEG agora"; sem_valor "cabecalho [$esquema] no autorizar recusa"
done
G --gate blocked --status aberto --json "{\"waiting_input\":\"chamei com $min $curto e deu 401\"}"
v=1; [ "$rc" = 2 ] && intacto && ! printf '%s' "$saida" | grep -qF "$curto" && v=0; caso "valor curto depois do esquema em minuscula recusa" $v
G --gate blocked --status aberto --json "{\"waiting_input\":\"a primeira linha\\n$AUT: $BEA $SEG\"}"; sem_valor "cabecalho na segunda linha do texto recusa"
reg_intacto; caso "autorizar com credencial nao mexe no registro" $?
G --gate blocked --status aberto --json "{\"waiting_input\":\"chamei com $AUT: $BEA *** e deu 401\"}"; espera "vizinho: cabecalho mascarado no --json passa" 0 'gravado: blocked=aberto'
G --gate blocked --status limpo; guardar
limpa_ev; printf '%s: %s *** %s: %s\n' "$AUT" "$BEA" "$K" "$SEG" > "$EV/http.log"
G --gate qa_e2e --status ok; espera "mascara na linha nao esconde outra credencial da mesma linha" 2 'http.log:1 [credencial]'
EMAIL="fulano""@""exemplo"".com"; FONE="+55 ""11 9""8888""-7777"
limpa_ev; printf 'informe a %s na tela\no campo %s ficou vazio\ncontato %s %s\n' "$K" "$K" "$EMAIL" "$FONE" > "$EV/passos.md"
printf '%s: %s\n' "$K" "$SEG" > "$EV/imagem.png"
G --gate qa_e2e --status ok; espera "vizinho: a palavra sem valor, e-mail, telefone e conteudo de imagem passam" 0 'gravado: qa_e2e=ok'
sem_tmp "$R"; caso "recusas de evidencia nao deixam temporario" $?

echo "== 9. blocked =="
novo_repo r9; semear
G --gate blocked --status aberto --json '{"waiting_input":"a massa de teste"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.blocked.waiting_input==="a massa de teste" && Object.keys(g.blocked).join()==="waiting_input,since" && !isNaN(Date.parse(g.blocked.since))' && v=0
caso "blocked aberto grava waiting_input e since, sem status" $v
G --gate blocked --status limpo
v=1; [ "$rc" = 0 ] && prova "$GJ" '!("blocked" in g) && g.design.status==="pendente"' && v=0
caso "blocked limpo remove a chave e mantem o resto" $v
G --gate blocked --status limpo; espera "limpar o que nao esta bloqueado sai 0" 0 'gravado: blocked=limpo'
guardar
G --gate blocked --status aberto; espera "blocked aberto sem waiting_input" 2 'campo waiting_input obrigatorio'
G --gate blocked --status limpo --json '{"waiting_input":"x"}'; espera "blocked limpo com --json" 2 'chave desconhecida'
G --gate blocked --status ok; espera "blocked nao tem status ok" 2 'aberto ou limpo'
intacto; caso "recusas do blocked nao mexem no arquivo" $?

echo "== 10. gates escritos pelo time =="
novo_repo r10; com_fonte; mkdir -p "$(dirname "$GJ")"
cat > "$GJ" <<TIME
{"schema_version": 2, "slug": "$S", "branch": "branch-velha",
 "design": {"status": "aprovado", "owner": "humano", "by": "colega", "at": "2026-01-01T00:00:00Z", "nota": "do time"},
 "spec_review": {"status": "ok", "by": "colega", "extra": [1, {"b": null}]},
 "qa_e2e": {"status": "reprovado"}}
TIME
cp "$GJ" "$SBP/time.json"
G --gate plan --status ok --json '{"file":"p.md"}'
v=1; [ "$rc" = 0 ] && node -e '
  const fs = require("fs"); const { isDeepStrictEqual: igual } = require("util");
  const [a, b] = process.argv.slice(1).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const ok = ["design", "spec_review", "qa_e2e"].every((k) => igual(a[k], b[k])) && b.plan.status === "ok" && b.branch === "fluxo/do-estado";
  process.exit(ok ? 0 : 1);
' "$SBP/time.json" "$GJ" && v=0
caso "gates do time ficam como estavam; branch passa a ser a do estado" $v

echo "== 11. conferir =="
novo_repo r11
rodar conferir --slug "$S"; espera "conferir sem gates.json" 2 'ausente: nada para conferir'
G --gate design --status aprovado --ok 'sim' --json "$DECISAO"
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"local"}'
limpa_ev
G --gate evidence --status ok --json "$E"
G --gate tests_unit --status ok --json '{"evidencia":"verde"}'
guardar
rodar conferir --slug "$S"; espera "conferir aprovado" 0 'aprovado'
rodar conferir --slug "$S" --pronto; espera "conferir --pronto aprovado" 0 'pronto para subir'
intacto; caso "conferir nao mexe no arquivo" $?
G --gate evidence --status ok --json '{"url":"u","steps_without_print":1}'; espera "passo sem print nao se grava (gravar)" 2 'steps_without_print tem de ser 0'
# Arquivo escrito à mão com passo sem print: o validador do time recusa em qualquer status.
node -e 'const fs=require("fs"); const f=process.argv[1]; const g=JSON.parse(fs.readFileSync(f,"utf8")); g.evidence.steps_without_print=1; fs.writeFileSync(f, JSON.stringify(g));' "$GJ"
rodar conferir --slug "$S"; espera "passo sem print na mao: conferir recusa como o validador real" 2 'steps_without_print tem de ser 0'
rodar conferir --slug "$S" --pronto; espera "passo sem print na mao: --pronto recusa" 2 'steps_without_print tem de ser 0'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox", "stack": "local"}, "evidence": {"status": "ok", "url": "u", "prints": 1, "steps_without_print": 0}'
node -e 'const fs=require("fs"); const f=process.argv[1]; const g=JSON.parse(fs.readFileSync(f,"utf8")); g.design.status="aprovado"; fs.writeFileSync(f, JSON.stringify(g));' "$GJ"
rodar conferir --slug "$S"; espera "sem tests_unit: conferir simples aprova" 0 'aprovado'
rodar conferir --slug "$S" --pronto; espera "sem tests_unit: --pronto reprova (exige tests_unit)" 2 'tests_unit precisa estar ok ou dispensado'
semear ', "chave_do_time": 1'; guardar
rodar conferir --slug "$S"
v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'chave desconhecida na raiz: chave_do_time' && v=0
caso "conferir reprovado sai 2 com o motivo e sem mexer no arquivo" $v

echo "== 12. ambiente ausente: exit 3 e arquivo intacto =="
novo_repo r12; semear; guardar
P='{"file":"p.md"}'
falta() { # rotulo, trecho (depois de um rodar): exit 3, arquivo intacto, sem temporario
  v=1; [ "$rc" = 3 ] && intacto && sem_tmp "$R" && printf '%s' "$saida" | grep -qF -- "$2" && v=0
  caso "$1" $v
}
mkdir -p "$RAIZ_SB/cfg-vazio/plugins"; printf '{"version":2,"plugins":{}}' > "$RAIZ_SB/cfg-vazio/plugins/installed_plugins.json"
CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg-vazio" G --gate plan --status ok --json "$P"
falta "plugin fora do registro" 'plugin caixa ausente ou desabilitado'
registro "$RAIZ_SB/cfg-off" "$CAIXA"; printf '{"enabledPlugins":{"caixa@teste":false}}' > "$RAIZ_SB/cfg-off/settings.json"
CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg-off" G --gate plan --status ok --json "$P"
falta "plugin desabilitado" 'plugin caixa ausente ou desabilitado'
mkdir -p "$RAIZ_SB/plugins/oco"; registro "$RAIZ_SB/cfg-oco" "$RAIZ_SB/plugins/oco"
CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg-oco" G --gate plan --status ok --json "$P"
falta "plugin sem o check-gates.py" 'sem skills/trabalhar/assets/check-gates.py'
CHECK_GATES_FALSO=sem-biblioteca G --gate plan --status ok --json "$P"
falta "validador sem a biblioteca: exit 3 com o stderr" 'jsonschema ausente'
CHECK_GATES_FALSO=sem-biblioteca rodar conferir --slug "$S"
falta "conferir com validador sem a biblioteca" 'jsonschema ausente'
G --gate plan --status ok --json "$P"; espera "controle: o mesmo gravar com o ambiente inteiro sai 0" 0 'gravado: plan=ok'

echo "== 13. pasta do time que e um link =="
novo_repo r13; mkdir -p "$RAIZ_SB/fora"; ligar "$RAIZ_SB/fora" "$R/cliente-a/docs"
G --gate design --status pendente
v=1; [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF 'fora do repositorio' && [ -z "$(find "$RAIZ_SB/fora" -mindepth 1)" ] && v=0
caso "pasta do time que resolve para fora: exit 2 e nada gravado fora" $v
novo_repo r13b; mkdir -p "$RAIZ_SB/fora-reg" "$R/docs/rainforest"; ligar "$RAIZ_SB/fora-reg" "$R/docs/rainforest/conducao"
rodar autorizar --slug "$S" --ambiente amb_cliente --ok 'sim'
v=1; [ "$rc" = 2 ] && printf '%s' "$saida" | grep -qF 'fora do repositorio' && [ -z "$(find "$RAIZ_SB/fora-reg" -mindepth 1)" ] && v=0
caso "registro de conducao que resolve para fora: autorizar nao grava la" $v
semear; guardar
G --gate design --status aprovado --ok sim --json "$DECISAO"
v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'fora do repositorio' && [ -z "$(find "$RAIZ_SB/fora-reg" -mindepth 1)" ] && sem_tmp "$R" && v=0
caso "registro que nao pode ser gravado: o gates.json nao troca" $v
novo_repo r13d; semear; guardar; mkdir -p "$(dirname "$REG")"; echo 'quebrado{' > "$REG"
G --gate design --status aprovado --ok sim --json "$DECISAO"
v=1; [ "$rc" = 2 ] && intacto && printf '%s' "$saida" | grep -qF 'nao e JSON valido' && sem_tmp "$R" && v=0
caso "registro ilegivel: o gates.json nao troca" $v
novo_repo r13c; mkdir -p "$R/docs-do-cliente"; ligar "$R/docs-do-cliente" "$R/cliente-a/docs"
G --gate design --status pendente; espera "vizinho: link para dentro do repositorio grava" 0 'gravado: design=pendente'

echo "== 14. arquivosDaDemanda =="
demanda() { # pasta, expressao sobre `l` (o que a funcao devolveu)
  node -e '
    const l = require(process.argv[1]).arquivosDaDemanda(process.argv[2]);
    const certo = eval(process.argv[3]);
    if (!certo) console.error("veio " + JSON.stringify(l));
    process.exit(certo ? 0 : 1);
  ' "$SRC/scripts/gates-time.cjs" "$1" "$2" 2>&1
}
da() { # rotulo, pasta, expressao
  saida=$(demanda "$2" "$3"); rc=$?; caso "$1" $rc
}
mkdir -p "$RAIZ_SB/sem-git"
da "fora de repositorio git devolve null" "$RAIZ_SB/sem-git" 'l===null'
R="$RAIZ_SB/r14"; base_git "$R" main
printf 'ignorado.prw\n' > "$R/.gitignore"
for f in parado.prw mexido.prw apagado.prw; do echo base > "$R/$f"; done
(cd "$R" && git add -A && git commit -q -m base && git checkout -q -b fluxo && echo novo > commitado.prw && git add -A && git commit -q -m fluxo \
  && git checkout -q main && echo depois > so-na-main.prw && git add -A && git commit -q -m depois && git checkout -q fluxo)
da "branch com um commit: so ele" "$R" 'l.join()==="commitado.prw"'
echo mudou > "$R/mexido.prw"; rm "$R/apagado.prw"; echo x > "$R/solto.prw"; echo x > "$R/ignorado.prw"; echo x > "$R/Ação nova.prw"
da "commitado, mexido, apagado, nao rastreado e nome com acento; sem ignorado nem o que so a main mudou" "$R" \
  '[...l].sort().join("|")===["apagado.prw","Ação nova.prw","commitado.prw","mexido.prw","solto.prw"].sort().join("|")'
(cd "$R" && git update-ref refs/remotes/origin/trunk fluxo && git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk)
da "origin/HEAD vence a main: o que ja esta nele sai do diff" "$R" '!l.includes("commitado.prw") && l.includes("mexido.prw")'
R="$RAIZ_SB/r14m"; base_git "$R" master
(cd "$R" && echo a > a.prw && git add -A && git commit -q -m base && git checkout -q -b fluxo && echo b > b.prw && git add -A && git commit -q -m b)
da "sem main, a branch padrao e master" "$R" 'l.join()==="b.prw"'
R="$RAIZ_SB/r14x"; base_git "$R" trunk
(cd "$R" && echo a > a.prw && git add -A && git commit -q -m base)
da "sem origin/HEAD, main nem master devolve null" "$R" 'l===null'

echo "== 15. arquivo apontado por tests_unit, formas novas de segredo, plan.file e validador por arquivo =="
# B3: tests_unit que aponta para arquivo varre o arquivo; o mesmo arquivo mascarado passa.
novo_repo r9a; com_fonte; semear; guardar
EVR="$R/cliente-a/docs/plans/$S-evidencias"; mkdir -p "$EVR"
printf 'GET /api HTTP/1.1\n%s: %s tokenfalso123\n' "$AUT" "$BEA" > "$EVR/rest.txt"
G --gate tests_unit --status ok --json "{\"evidencia\":\"cliente-a/docs/plans/$S-evidencias/rest.txt\"}"
espera "tests_unit: arquivo apontado com Authorization sem mascara recusa" 2 'rest.txt:2 [Authorization sem mascara]'
intacto; caso "tests_unit: o gates.json fica igual quando o arquivo apontado tem credencial" $?
printf 'GET /api HTTP/1.1\n%s: %s ***\n' "$AUT" "$BEA" > "$EVR/rest.txt"
G --gate tests_unit --status ok --json "{\"evidencia\":\"cliente-a/docs/plans/$S-evidencias/rest.txt\"}"
espera "vizinho: arquivo apontado com Authorization mascarado passa" 0 'gravado: tests_unit=ok'
G --gate tests_unit --status ok --json '{"evidencia":"a nota existe com | e `crase`"}'
espera "vizinho: evidencia que e frase, e nao caminho, passa" 0 'gravado: tests_unit=ok'
: > "$EVR/tela.png"
G --gate tests_unit --status ok --json "{\"evidencia\":\"cliente-a/docs/plans/$S-evidencias/tela.png\"}"
espera "vizinho: imagem apontada nao se le e passa" 0 'gravado: tests_unit=ok'
# Caminho absoluto e pasta: dentro do repositorio varre, fora recusa.
aponta() { G --gate tests_unit --status ok --json "$(node -p 'JSON.stringify({evidencia:process.argv[1]})' "$1")"; }
RN="$(node -p 'process.argv[1].split(require("path").sep).join("/")' "$R")"
printf 'GET /api HTTP/1.1\n%s: %s tokenfalso123\n' "$AUT" "$BEA" > "$EVR/rest.txt"
aponta "$RN/cliente-a/docs/plans/$S-evidencias/rest.txt"; espera "tests_unit: caminho absoluto dentro do repositorio tambem e varrido" 2 'rest.txt:2 [Authorization sem mascara]'
aponta "cliente-a/docs/plans/$S-evidencias"; espera "tests_unit: pasta apontada e varrida" 2 'rest.txt:2 [Authorization sem mascara]'
printf '%s: %s ***\n' "$AUT" "$BEA" > "$EVR/rest.txt"
aponta "$RN/cliente-a/docs/plans/$S-evidencias/rest.txt"; espera "vizinho: absoluto dentro do repositorio, mascarado, passa" 0 'gravado: tests_unit=ok'
aponta "cliente-a/docs/plans/$S-evidencias"; espera "vizinho: pasta apontada e mascarada passa" 0 'gravado: tests_unit=ok'
echo nota > "$RAIZ_SB/fora-do-repo.txt"
aponta "$(node -p 'require("path").resolve(process.argv[1]).split(require("path").sep).join("/")' "$RAIZ_SB")/fora-do-repo.txt"; espera "tests_unit: arquivo absoluto fora do repositorio recusa" 2 'fora do repositorio'
aponta "/nao-existe-aqui/teste-manual"; espera "vizinho: texto que parece caminho e nao existe passa" 0 'gravado: tests_unit=ok'
# #871: caminho com sufixo, ou relativo a pasta do cliente, tambem e varrido.
printf 'GET /api HTTP/1.1\n%s: %s tokenfalso123\n' "$AUT" "$BEA" > "$EVR/rest.txt"
for forma in "cliente-a/docs/plans/$S-evidencias/rest.txt:2" "cliente-a/docs/plans/$S-evidencias/rest.txt (3 casos verdes)" \
  "cliente-a/docs/plans/$S-evidencias/rest.txt#L2" "cliente-a/docs/plans/$S-evidencias/rest.txt, 3 casos" \
  "docs/plans/$S-evidencias/rest.txt" "docs/plans/$S-evidencias/rest.txt:2" "docs/plans/$S-evidencias"; do
  aponta "$forma"; espera "tests_unit: apontamento '${forma/$S/<slug>}' e varrido" 2 'rest.txt:2 [Authorization sem mascara]'
done
aponta "12 / 12 verdes em ./ e /, sem arquivo"; espera "vizinho: barra e ponto soltos numa frase nao varrem o repositorio" 0 'gravado: tests_unit=ok'
aponta "log em cliente-a/docs/plans/$S-evidencias/rest.txt"; espera "vizinho: caminho no meio da frase segue como frase" 0 'gravado: tests_unit=ok'
aponta "$(node -p 'require("path").resolve(process.argv[1]).split(require("path").sep).join("/")' "$RAIZ_SB")/fora-do-repo.txt, 3 casos"; espera "vizinho: frase que comeca por arquivo de fora passa" 0 'gravado: tests_unit=ok'

# B8: formas de segredo que passam: curl -u/--user e Cookie, com os vizinhos mascarados.
novo_repo r9b; com_fonte; semear; guardar
EVR="$R/cliente-a/docs/plans/$S-evidencias"
pasta_com() { rm -rf "$EVR"; mkdir -p "$EVR"; printf '%s\n' "$1" > "$EVR/log.txt"; guardar; }
para_pasta() { # rotulo, linha, rc esperado, trecho
  pasta_com "$2"; G --gate qa_e2e --status ok
  v=1; [ "$rc" = "$3" ] && printf '%s' "$saida" | grep -qF -- "$4" && ! printf '%s' "$saida" | grep -qF -- "$SEG" && v=0
  if [ "$3" = 0 ]; then v=1; [ "$rc" = 0 ] && v=0; fi
  caso "$1" $v
}
para_pasta "curl -u com senha real recusa" "curl -u admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl --user=com senha real recusa" "curl --user=admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl --user com senha real recusa" "curl --user admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "vizinho: curl -u com senha mascarada passa" "curl -u admin:*** https://host.invalid" 0 ''
para_pasta "vizinho: curl -u so com usuario passa" "curl -u admin https://host.invalid" 0 ''
para_pasta "vizinho: -u fora de curl nao conta" "tar -u admin:$SEG arquivo.tgz" 0 ''
para_pasta "Cookie com valor real recusa" "Cookie: JSESSIONID=$SEG" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Set-Cookie com valor real recusa, atributos nao contam" "Set-Cookie: JSESSIONID=$SEG; Path=/; HttpOnly" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie com um par sem mascara entre mascarados recusa" "Cookie: JSESSIONID=***; sessao=$SEG" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "vizinho: Cookie mascarado passa" "Cookie: JSESSIONID=***" 0 ''
para_pasta "vizinho: Set-Cookie mascarado com atributos passa" "Set-Cookie: JSESSIONID=***; Path=/; HttpOnly" 0 ''
para_pasta "vizinho: Cookie sem valor passa" "Cookie:" 0 ''
NL=$'\n'
para_pasta "curl com -u no meio do bloco curto recusa" "curl -sSu admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl com -u colado no valor recusa" "curl -uadmin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -u com aspas recusa" "curl -u \"admin:$SEG\" https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -u com aspas escapadas em JSON recusa" "{\"cmd\":\"curl -u $BAR\"admin:$SEG$BAR\" x\"}" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -u sem usuario recusa" "curl -u :$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl --proxy-user recusa" "curl --proxy-user admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -U recusa" "curl -U admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl --oauth2-bearer recusa" "curl --oauth2-bearer $SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl continuado com barra recusa na linha do curl" "nota${NL}curl -s $BAR${NL}  -u admin:$SEG $BAR${NL}  https://host.invalid" 2 'log.txt:2 [curl com dado de login sem mascara]'
para_pasta "curl continuado com crase recusa" "curl -s \`${NL}  -u admin:$SEG" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl continuado com circunflexo recusa" "curl -s ^${NL}  -u admin:$SEG" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -b com valor real recusa" "curl -b sessao=$SEG https://host.invalid" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "curl -H com Cookie real recusa" "curl -H 'Cookie: sessao=$SEG' https://host.invalid" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie em chave JSON recusa" "{\"Cookie\": \"sessao=$SEG\"}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "set-cookie em lista JSON recusa" "{\"set-cookie\": [\"a=***; Path=/\", \"sessao=$SEG\"]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie em JSON escapado recusa" "{$BAR\"Cookie$BAR\": $BAR\"sessao=$SEG$BAR\"}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie com valor entre aspas recusa" "Cookie: sessao=\"$SEG\"" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie de HAR em linhas separadas recusa" "{${NL}\"name\": \"Cookie\",${NL}\"value\": \"sessao=$SEG\"${NL}}" 2 'log.txt:2 [Cookie sem mascara]'
para_pasta "Cookie de HAR com value antes recusa" "{\"value\":\"sessao=$SEG\",\"name\":\"Set-Cookie\"}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "lista cookies de HAR recusa" "\"cookies\": [${NL}{\"name\":\"s\",\"value\":\"$SEG\"}]" 2 'log.txt:2 [Cookie sem mascara]'
para_pasta "curl -u depois de JSON escapado com apostrofo recusa" "curl -d \"{$BAR\"a$BAR\": $BAR\"it's$BAR\"}\" -u admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "curl -u depois de JSON com crase do PowerShell recusa" "curl -d \"{\`\"a\`\": \`\"it's\`\"}\" -u admin:$SEG https://host.invalid" 2 'log.txt:1 [curl com dado de login sem mascara]'
para_pasta "vizinho: o mesmo curl com senha mascarada passa" "curl -d \"{$BAR\"a$BAR\": $BAR\"it's$BAR\"}\" -u admin:*** https://host.invalid" 0 ''
para_pasta "Cookie real depois de item sem valor recusa" "Cookie: a=***; TOKEN; sessao=$SEG" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie real depois de prosa recusa" "Cookie: a=*** foi enviado; sessao=$SEG" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie com mascara e resto do valor recusa" "Cookie: a=<m>$SEG" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie real depois de aspas escapadas recusa" "curl -H \"Cookie: a=$BAR\"***$BAR\"; sessao=$SEG\" https://host.invalid" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "vizinho: Cookie mascarado seguido de prosa passa" "Cookie: a=***; b=<m> foi enviado; a resposta veio" 0 ''
para_pasta "vizinho: comando mascarado dentro de JSON passa" "{\"c\":\"curl -u $BAR\"admin:***$BAR\" -H $BAR\"Cookie: a=***$BAR\" https://host.invalid\"}" 0 ''
para_pasta "vizinho: curl com bloco curto e senha mascarada passa" "curl -sSu admin:*** https://host.invalid" 0 ''
para_pasta "vizinho: curl continuado e mascarado passa" "curl -s $BAR${NL}  -u admin:<senha> https://host.invalid" 0 ''
para_pasta "vizinho: porta e POST nao sao login passa" "curl -XPOST -o saida.txt http://host.invalid:8080/u" 0 ''
para_pasta "vizinho: -u depois do pipe nao e do curl passa" "curl -s https://host.invalid | tar -u admin:$SEG" 0 ''
para_pasta "vizinho: curl -b com arquivo passa" "curl -b cookies.txt https://host.invalid" 0 ''
para_pasta "vizinho: Cookie mascarado em JSON passa" "{\"Cookie\": \"sessao=<valor>\", \"a\": 1}" 0 ''
para_pasta "vizinho: set-cookie mascarado em lista passa" "{\"set-cookie\": [\"a=***; Path=/\"]}" 0 ''
para_pasta "vizinho: HAR com Cookie mascarado passa" "{\"name\":\"Cookie\",\"value\":\"sessao=***\"}" 0 ''
para_pasta "vizinho: HAR com lista cookies mascarada passa" "\"cookies\":[{\"name\":\"s\",\"value\":\"***\"}]" 0 ''
para_pasta "vizinho: Expires no meio do Set-Cookie mascarado passa" "Set-Cookie: s=***; Expires=Wed, 21 Oct 2026 07:28:00 GMT; HttpOnly" 0 ''

# Referencia de variavel: so o valor inteiro dispensa a mascara.
LOGIN_REAL='log.txt:1 [curl com dado de login sem mascara]'; URL_REAL='log.txt:1 [URL com senha sem mascara]'
para_pasta "variavel com valor padrao literal recusa" "curl -u adm:\${PASS:-$SEG} x" 2 "$LOGIN_REAL"
para_pasta "variavel com texto grudado recusa" "curl -u adm:\${PASS}$SEG x" 2 "$LOGIN_REAL"
para_pasta "usuario em variavel e senha literal recusa" "curl -u \$USER:$SEG x" 2 "$LOGIN_REAL"
para_pasta "usuario do PowerShell em variavel e senha literal recusa" "curl -u \$env:USER:$SEG x" 2 "$LOGIN_REAL"
para_pasta "senha que comeca com cifrao recusa" "curl -u adm:\$z$SEG x" 2 "$LOGIN_REAL"
para_pasta "URL com senha recusa" "GET https://adm:$SEG@host.invalid/x" 2 "$URL_REAL"
para_pasta "URL de banco com senha recusa" "postgres://adm:$SEG@host.invalid/db" 2 "$URL_REAL"
para_pasta "$AUT com <a> e valor grudado recusa" "$AUT: $BEA <a>$SEG" 2 'log.txt:1 [Authorization sem mascara]'
para_pasta "$AUT com variavel e valor grudado recusa" "$AUT: $BEA \$TOKEN$SEG" 2 'log.txt:1 [Authorization sem mascara]'
para_pasta "$AUT com variavel e padrao literal recusa" "$AUT: $BEA \${VALOR:-$SEG}" 2 'log.txt:1 [Authorization sem mascara]'
para_pasta "vizinho: senha em variavel passa" "curl -u \"adm:\$PASS\" x" 0 ''
para_pasta "vizinho: senha em variavel com chaves passa" "curl -u \"adm:\${PASS}\" x" 0 ''
para_pasta "vizinho: senha em variavel do PowerShell passa" "curl -u \"adm:\$env:PASS\" x" 0 ''
para_pasta "vizinho: senha em variavel do cmd passa" "curl -u adm:%PASS% x" 0 ''
para_pasta "vizinho: login inteiro em variavel passa" "curl -u \"\$env:LOGIN\" x" 0 ''
para_pasta "vizinho: usuario e senha em variaveis do PowerShell passa" "curl -u \"\$env:USER:\$env:PASS\" x" 0 ''
para_pasta "vizinho: $AUT com variavel passa" "curl -H \"$AUT: $BEA \$TOKEN\" x" 0 ''
para_pasta "URL com interrogacao na senha recusa" "postgres://adm:x?$SEG@host.invalid/db" 2 "$URL_REAL"
para_pasta "URL com cerquilha na senha recusa" "postgres://adm:x#$SEG@host.invalid/db" 2 "$URL_REAL"
para_pasta "vizinho: porta e query com e-mail passa" "http://host.invalid:8080?email=fulano@empresa.invalid" 0 ''
para_pasta "vizinho: porta e ancora com arroba passa" "http://host.invalid:8080#fulano@empresa" 0 ''
para_pasta "vizinho: porta em variavel e query com e-mail passa" "http://host.invalid:{porta}?a=1&email=fulano@empresa.invalid" 0 ''
para_pasta "vizinho: URL com senha mascarada passa" "https://adm:***@host.invalid" 0 ''
para_pasta "vizinho: URL so com usuario passa" "https://git@host.invalid/x" 0 ''

# Cookie: valor JSON que nao e texto e frase com a palavra nao sao cabecalho.
para_pasta "set-cookie em lista com ] no texto recusa" "{\"set-cookie\": [\"a=[***]\", \"b=$SEG\"]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie pelado seguido de prosa recusa" "Cookie: $SEG foi enviado" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "set-cookie em lista com null antes recusa" "{\"set-cookie\": [null, \"sessao=$SEG\"]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie em lista de objetos recusa" "{\"cookie\": [\"a=***\", {\"name\": \"sid\", \"value\": \"$SEG\"}]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie em lista dentro de lista recusa" "{\"cookie\": [[\"a=***\"], [\"sessao=$SEG\"]]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "Cookie depois de atributo sem texto recusa" "{\"cookie\": [{\"path\": null}, \"sessao=$SEG\"]}" 2 'log.txt:1 [Cookie sem mascara]'
para_pasta "vizinho: Cookie em lista de objetos mascarado passa" "{\"cookie\": [{\"name\": \"sid\", \"value\": \"***\", \"path\": \"/\"}], \"q\": \"a=b\"}" 0 ''
para_pasta "vizinho: lista so com null passa" "{\"cookie\": [null], \"q\": \"a=b\"}" 0 ''
para_pasta "vizinho: cookie true em JSON passa" "{\"cookie\": true, \"q\": \"a=b\"}" 0 ''
EPOCA=17; EPOCA="${EPOCA}00000000"
para_pasta "vizinho: cookie com numero comprido em JSON passa" "{\"cookie\": $EPOCA, \"q\": \"a=b\"}" 0 ''
para_pasta "vizinho: set-cookie com lista vazia passa" "{\"set-cookie\": [], \"q\": \"a=b\"}" 0 ''
para_pasta "vizinho: frase com cookie passa" "ok 3 - cookie: sessao expira" 0 ''

# Forma que ferramenta emite: token como usuario do curl, Authorization em HAR, Set-Cookie juntados e PowerShell.
AUT1='log.txt:1 [Authorization sem mascara]'; COO1='log.txt:1 [Cookie sem mascara]'
para_pasta "curl -u com o token no usuario e senha vazia recusa" "curl -u $SEG: https://host.invalid" 2 "$LOGIN_REAL"
para_pasta "vizinho: curl -u com usuario comum e senha vazia passa" "curl -u admin: https://host.invalid" 0 ''
para_pasta "vizinho: curl -u com token mascarado e senha vazia passa" "curl -u ***: https://host.invalid" 0 ''
para_pasta "HAR de $AUT com outro esquema recusa" "{\"name\":\"$AUT\",\"value\":\"Token $SEG\"}" 2 "$AUT1"
para_pasta "HAR de $AUT sem esquema recusa" "{\"name\":\"$AUT\",\"value\":\"$SEG\"}" 2 "$AUT1"
para_pasta "HAR de $AUT com value antes recusa" "{\"value\":\"$SEG\",\"name\":\"$AUT\"}" 2 "$AUT1"
para_pasta "vizinho: HAR de $AUT mascarado com esquema passa" "{\"name\":\"$AUT\",\"value\":\"Token ***\"}" 0 ''
para_pasta "vizinho: HAR de $AUT mascarado inteiro passa" "{\"name\":\"$AUT\",\"value\":\"***\"}" 0 ''
para_pasta "vizinho: value com a palavra Basic e nome qualquer passa" "{\"name\":\"plano\",\"value\":\"$BAS mensal\"}" 0 ''
para_pasta "Set-Cookie juntados por virgula recusa no segundo" "set-cookie: a=***; Path=/, sessao=$SEG; Path=/" 2 "$COO1"
para_pasta "Set-Cookie com segundo par real depois de ; recusa" "Set-Cookie: a=***; Path=/; b=$SEG" 2 "$COO1"
para_pasta "Set-Cookie do PowerShell entre chaves recusa" "Set-Cookie : {sessao=$SEG; path=/}" 2 "$COO1"
para_pasta "vizinho: Set-Cookie do PowerShell mascarado passa" "Set-Cookie : {sessao=***}" 0 ''
para_pasta "objeto de cookie com value real recusa" "{\"cookie\":{\"name\":\"sid\",\"value\":\"$SEG\",\"path\":\"/\"}}" 2 "$COO1"
para_pasta "Cookie com valor colado na aspa da mascara recusa" "Cookie: a=\"***\"$SEG" 2 "$COO1"
para_pasta "URL com valor entre a mascara e o host recusa" "https://adm:***@$SEG@host.invalid/x" 2 "$URL_REAL"

# Linha comum do dia a dia que nao tem segredo: recusar aqui deixa o dev sem saida.
para_pasta "vizinho: URL e e-mail na mesma linha de JSON passa" "{\"site\":\"http://empresa.invalid\",\"contato\":\"ana@empresa.invalid\"}" 0 ''
para_pasta "vizinho: URL com porta e e-mail na mesma linha de JSON passa" "{\"base\":\"http://localhost:8080\",\"email\":\"a@b.invalid\"}" 0 ''
para_pasta "vizinho: e-mail na consulta da URL passa" "GET http://localhost:3000?email=ana@b.invalid 200" 0 ''
for at in Partitioned Priority=High Version=1; do
  para_pasta "vizinho: Set-Cookie mascarado com $at passa" "Set-Cookie: s=***; Path=/; Secure; $at" 0 ''
  para_pasta "vizinho: Set-Cookie mascarado com $at em lista JSON passa" "{\"set-cookie\": [\"s=***; Path=/; $at\"]}" 0 ''
done
para_pasta "vizinho: configuracao de cookie em JSON indentado passa" "{$NL  \"cookie\": {$NL    \"path\": \"/\",$NL    \"secure\": true$NL  }$NL}" 0 ''
para_pasta "vizinho: configuracao de cookie em JSON compacto passa" "{\"cookie\":{\"path\":\"/\",\"secure\":true},\"ok\":1}" 0 ''
para_pasta "vizinho: configuracao de cookie em codigo passa" "  cookie: {$NL    maxAge: 3600,$NL    sameSite: 'lax',$NL  }," 0 ''
para_pasta "vizinho: objeto de cookie em codigo numa linha passa" "cookie: { path: '/', httpOnly: true }" 0 ''
for frase in "headers: { cookie: undefined }" "ok 1 - cookie: ok" "Cookie: passed" "Cookie: enabled" "{\"cookie\":\"enabled\"}"; do
  para_pasta "vizinho: palavra comum depois de cookie passa: $frase" "$frase" 0 ''
done
para_pasta "vizinho: -u do comando depois de ; colado passa" "curl http://h.invalid; docker run -u 1000:1000 img" 0 ''
para_pasta "curl -u com ; colado depois da URL recusa" "curl -u adm:$SEG http://h.invalid; ls" 2 "$LOGIN_REAL"

# A mascara que o proprio aviso pede (***) tem de passar no conferidor, em toda forma de chave.
CRED1='log.txt:1 [credencial]'
para_pasta "vizinho: senha mascarada passa" "$K: ***" 0 ''
para_pasta "vizinho: variavel de senha mascarada passa" "PASS""WORD=***" 0 ''
para_pasta "vizinho: JSON compacto com senha mascarada passa" "{\"$K\":\"***\",\"b\":1}" 0 ''
para_pasta "vizinho: JSON compacto com <redigido> passa" "{\"$K\":\"<redigido>\",\"b\":1}" 0 ''
para_pasta "vizinho: JSON indentado com senha mascarada passa" "{$NL  \"$K\": \"***\",$NL  \"b\": 1$NL}" 0 ''
para_pasta "vizinho: senha mascarada com data depois passa" "$K: *** 2026-12-27" 0 ''
para_pasta "senha com o valor colado na mascara recusa" "$K: ***$SEG" 2 "$CRED1"
para_pasta "senha com o valor depois da mascara recusa" "$K: *** $SEG" 2 "$CRED1"
para_pasta "segunda senha da linha sem mascara recusa" "{\"$K\":\"***\",\"pass""word\":\"$SEG\"}" 2 "$CRED1"
para_pasta "valor real entre <> na senha recusa" "$K: <$SEG>" 2 "$CRED1"

# Campo de cookie que o navegador exporta, tipo do .NET e a palavra curl numa frase nao sao segredo.
para_pasta "vizinho: cookie do navegador com campo de texto passa" "{\"cookie\":{\"name\":\"sid\",\"value\":\"***\",\"sourceScheme\":\"Secure\",\"storeId\":\"firefox-default\",\"session\":true}}" 0 ''
para_pasta "vizinho: nome de cookie comprido com valor mascarado passa" "{\"cookie\":{\"name\":\"ASPSESSIONIDQQ12\",\"value\":\"***\"}}" 0 ''
para_pasta "vizinho: caminho de cookie com consulta passa" "{\"cookie\":{\"name\":\"sid\",\"value\":\"***\",\"path\":\"/app?origem=menu\"}}" 0 ''
para_pasta "vizinho: partitionKey do navegador passa" "{\"cookie\":{\"name\":\"sid\",\"value\":\"***\",\"partitionKey\":\"https://site2026.invalid\"}}" 0 ''
para_pasta "objeto de cookie com value curto recusa" "{\"cookie\":{\"name\":\"sid\",\"value\":\"kf83x\"}}" 2 "$COO1"
para_pasta "vizinho: tipo do .NET depois de Cookie passa" "Cookie: System.Net.CookieContainer" 0 ''
para_pasta "vizinho: curl com dois-pontos numa frase passa" "Instale o curl: docker run -u 1000:1000 img" 0 ''
para_pasta "cookie de nome session com valor real recusa" "Cookie: session=$SEG" 2 "$COO1"
para_pasta "objeto de cookie com session real recusa" "{\"cookie\":{\"session\":\"$SEG\"}}" 2 "$COO1"

# Texto grande feito de repeticao: a leitura e linear. O teto e folgado para maquina lenta.
pasta_com x
node -e '
  const b = String.fromCharCode(92); const n = (t, v) => t.repeat(v);
  require("fs").writeFileSync(process.argv[1], [n(b, 1 << 20), n("curl ", 100000), n("Cookie: ", 60000), n("\"cookies\":[", 60000), n("\"Cookie\": [\n", 60000), "Cookie: " + n("a=***; ", 60000),
    String.fromCharCode(39) + "Cookie:" + n(b, 200000), n("\"cookie\":{", 60000), "\"cookie\": {" + n(" ", 200000), n("set-cookie: a=1, ", 60000), n("://a:b", 60000), n("\"name\":\"Authorization\",\"value\":\"", 30000), "Cookie: {a: \"" + n(b + "\"", 200000), "\"cookie\": \"" + n(b + "\"", 200000), "\"cookie\": [\"" + n(b + "\"", 200000)].join("\n"));
' "$EVR/log.txt"
ini=$(date +%s); G --gate qa_e2e --status ok; fim=$(date +%s)
[ $((fim - ini)) -lt 60 ]; caso "texto de megabytes feito de repeticao nao trava o gravador" $?
# Sozinha no arquivo a lista recebe o orcamento de leitura inteiro: a aspa que nao fecha nao se procura de novo a cada uma.
pasta_com x
node -e '
  const b = String.fromCharCode(92);
  require("fs").writeFileSync(process.argv[1], "\"cookie\": [\"" + (b + "\"").repeat(300000) + "\n");
' "$EVR/log.txt"
ini=$(date +%s); G --gate qa_e2e --status ok; fim=$(date +%s)
[ $((fim - ini)) -lt 60 ]; caso "lista de cookie com aspa que nao fecha nao trava o gravador" $?

# O que o time ja registrou no design fica quando o status e regravado.
novo_repo r9d; semear; node -e '
  const fs = require("fs"); const g = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  g.design = { status: "pendente", doc: "cliente-a/docs/plans/do-time.md", fontes: ["NOVO.prw"] };
  fs.writeFileSync(process.argv[1], JSON.stringify(g, null, 2) + "\n");
' "$GJ"
G --gate design --status pendente
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.design.doc==="cliente-a/docs/plans/do-time.md" && g.design.fontes.join()==="NOVO.prw" && g.design.status==="pendente"' && v=0
caso "design regravado mantem doc e fontes do time" $v
G --gate design --status pendente --json '{"doc":"cliente-a/docs/plans/outro.md"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.design.doc==="cliente-a/docs/plans/outro.md" && g.design.fontes.join()==="NOVO.prw"' && v=0
caso "doc informado no --json substitui o do time" $v

# Os outros gates tambem guardam o que o time ja registrou; a troca de ambiente nao herda a hidratacao.
novo_repo r9e; com_fonte; semear; node -e '
  const fs = require("fs"); const g = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const at = "2026-01-01T00:00:00Z";
  g.ambiente = { status: "ok", at, by: "x", owner: "maquina", tipo: "sandbox", stack: "pilha", empresa: "99",
    hydrated_from: { ambiente: "homolog", fatia: ["SE5"], schema: "hidr_x", expira_em: "2026-01-02" } };
  g.verify = { status: "pendente", at, by: "x", owner: "humano", doc: "cliente-a/docs/plans/v.md" };
  g.tests_unit = { status: "ok", at, by: "x", owner: "maquina", relatorio: "cliente-a/r.xml" };
  g.design.decisao = { escolha: "a", alternativa_descartada: "b", motivo: "c", quem: "d" };
  fs.writeFileSync(process.argv[1], JSON.stringify(g, null, 2) + "\n");
' "$GJ"
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"pilha"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.ambiente.empresa==="99" && g.ambiente.hydrated_from.expira_em==="2026-01-02"' && v=0
caso "ambiente regravado mantem empresa e a hidratacao vencida" $v
G --gate verify --status reprovado; G --gate tests_unit --status ok --json '{"evidencia":"rodei a mao"}'; G --gate design --status pendente
v=1; prova "$GJ" 'g.verify.status==="reprovado" && g.verify.doc==="cliente-a/docs/plans/v.md" && g.tests_unit.evidencia==="rodei a mao" && g.tests_unit.relatorio==="cliente-a/r.xml" && g.design.decisao.quem==="d"' && v=0
caso "verify, tests_unit e design regravados mantem doc, relatorio e decisao do time" $v
G --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"outra"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.ambiente.stack==="outra" && g.ambiente.hydrated_from===undefined && g.ambiente.empresa===undefined' && v=0
caso "vizinho: outra pilha nao herda a hidratacao da anterior" $v

# Campo do time que este escritor nao produz fica em qualquer gate; o que ele produz se refaz.
novo_repo r9f; com_fonte; semear; node -e '
  const fs = require("fs"); const g = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const base = { status: "ok", at: "2026-01-01T00:00:00Z", by: "x" };
  g.deploy = { ...base, owner: "maquina", patch: "p.ptm", validated: true, ticket: "T1" };
  g.compile = { ...base, owner: "maquina", comando: "velho", exit: 0, rpo: "custom" };
  g.verify = { status: "pendente", at: base.at, by: "x", owner: "humano", fontes: ["A.prw"] };
  g.qa_e2e = { ...base, owner: "maquina", url: "velha", roteiro: "r.md" };
  g.tests_unit = { ...base, owner: "maquina", relatorio: "cliente-a/r.xml", junit: "j.xml", evidencia: "velha" };
  fs.writeFileSync(process.argv[1], JSON.stringify(g, null, 2) + "\n");
' "$GJ"
G --gate deploy --ambiente amb_proprio --status pendente; r1=$rc
G --gate compile --ambiente amb_proprio --status ok --json '{"comando":"novo","exit":0}'; r2=$rc
G --gate verify --status reprovado; r3=$rc
rm -rf "$R/cliente-a/docs/plans/$S-evidencias"; G --gate qa_e2e --status ok; r4=$rc
v=1; [ "$r1$r2$r3$r4" = 0000 ] && prova "$GJ" 'g.deploy.patch===undefined && g.deploy.ticket==="T1" && g.deploy.validated===undefined && g.compile.rpo==="custom" && g.compile.comando==="novo" && g.verify.fontes.join()==="A.prw" && g.qa_e2e.roteiro==="r.md" && g.qa_e2e.url===undefined' && v=0
caso "gate regravado mantem o campo do time e refaz o que e deste escritor" $v
G --gate deploy --ambiente amb_proprio --status ok --json '{"validated":true,"patch":"novo.ptm"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.deploy.patch==="novo.ptm" && g.deploy.validated===true && g.deploy.ticket==="T1"' && v=0
caso "deploy aceita o patch no --json" $v
G --gate deploy --ambiente amb_proprio --status ok --json '{"validated":true,"patch":1}'; espera "patch que nao e texto recusa" 2 'patch'
G --gate tests_unit --status dispensado
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.tests_unit.status==="dispensado" && g.tests_unit.relatorio===undefined && g.tests_unit.junit===undefined && g.tests_unit.evidencia===undefined' && v=0
caso "tests_unit dispensado nao guarda relatorio de teste que nao vale mais" $v
G --gate tests_unit --status ok --json '{"evidencia":"rodei a mao"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.tests_unit.dispensa===undefined && g.tests_unit.evidencia==="rodei a mao"' && v=0
caso "tests_unit que sai da dispensa nao leva a dispensa junto" $v
node -e 'const fs=require("fs"); const g=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); g.tests_unit.failures=3; g.tests_unit.junit="j.xml"; fs.writeFileSync(process.argv[1], JSON.stringify(g,null,2)+"\n");' "$GJ"
G --gate tests_unit --status ok --json '{"evidencia":"rodei de novo"}'
v=1; [ "$rc" = 0 ] && prova "$GJ" 'g.tests_unit.failures===undefined && g.tests_unit.junit==="j.xml"' && v=0
caso "tests_unit que passou nao guarda a contagem de falhas da rodada anterior" $v
# Gate preso ao commit: arquivo da demanda ainda solto avisa na hora; os do proprio slug nao.
printf 'docs/rainforest/\n' >> "$R/.git/info/exclude" # como o iniciar deixa: o rastro local nao entra no git
(cd "$R" && git rm -r -q --cached --ignore-unmatch docs/rainforest && git add -A && git commit -q -m tudo)
G --gate tests_unit --status ok --json '{"evidencia":"x"}'
v=1; [ "$rc" = 0 ] && ! printf '%s' "$saida" | grep -qF 'arquivo fora dele' && v=0; caso "com o codigo commitado, gravar gate nao avisa (o .gates.json do slug nao conta)" $v
printf 'x\n' > "$R/cliente-a/SOLTO.prw"
G --gate tests_unit --status ok --json '{"evidencia":"x"}'
v=1; [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF 'arquivo fora dele: cliente-a/SOLTO.prw' && v=0; caso "gate gravado com fonte solto avisa e diz o arquivo" $v
rm "$R/cliente-a/SOLTO.prw"
# #871: sem pasta de dados o painel do fluxo nasce em .rainforest/fluxos/, e nao e codigo da demanda.
mkdir -p "$R/.rainforest/fluxos/$S"; echo x > "$R/.rainforest/fluxos/$S/painel.html"
G --gate tests_unit --status ok --json '{"evidencia":"x"}'
v=1; [ "$rc" = 0 ] && ! printf '%s' "$saida" | grep -qF 'arquivo fora dele' && v=0; caso "painel local do fluxo nao entra no aviso de arquivo solto" $v
echo '{}' > "$R/.rainforest/config.json"
G --gate tests_unit --status ok --json '{"evidencia":"x"}'
v=1; [ "$rc" = 0 ] && printf '%s' "$saida" | grep -qF 'arquivo fora dele: .rainforest/config.json' && v=0; caso "vizinho: outro arquivo de .rainforest/ solto ainda avisa" $v
rm -r "$R/.rainforest"

# Registro local que nao aceita gravacao: ou grava os dois, ou nenhum.
OKD='{"decisao":{"escolha":"a","alternativa_descartada":"b","motivo":"c","quem":"d"}}'
G --gate design --status aprovado --ok "aprovado por mim" --json "$OKD"; [ "$rc" = 0 ]; caso "design aprovado cria o registro local" $?
REG="$(cd "$R" && git ls-files -o | grep -i 'conducao' | head -n 1)"; [ -n "$REG" ] && chmod 444 "$R/$REG"; guardar
G --gate design --status aprovado --ok "aprovado de novo" --json "$OKD"
v=1; { [ "$rc" = 0 ] || { [ "$rc" = 3 ] && intacto; }; } && [ -n "$REG" ] && v=0; chmod 644 "$R/$REG"
caso "registro local somente leitura nao deixa o gate trocado sozinho" $v

# plan.file: so caminho relativo, sem sair do repositorio (exit 2).
novo_repo r9p; com_fonte; semear; guardar
G --gate plan --status ok --json '{"file":"/abs/p.md"}'; espera "plan.file com barra inicial recusa" 2 'relativo ao repositorio'
G --gate plan --status ok --json '{"file":"C:\\Users\\x\\p.md"}'; espera "plan.file com C: recusa" 2 'relativo ao repositorio'
G --gate plan --status ok --json '{"file":"\\\\servidor\\x\\p.md"}'; espera "plan.file com servidor UNC recusa" 2 'relativo ao repositorio'
G --gate plan --status ok --json '{"file":"cliente-a/../../fora.md"}'; espera "plan.file que sai do repositorio recusa" 2 'sai do repositorio'
G --gate plan --status ok --json '{"file":"..\\fora.md"}'; espera "plan.file com .. no inicio recusa" 2 'sai do repositorio'
intacto; caso "plan.file recusado nao mexe no gates.json" $?
G --gate plan --status ok --json '{"file":"cliente-a/docs/plans/p.md"}'; espera "vizinho: plan.file relativo passa" 0 'gravado: plan=ok'
G --gate plan --status ok --json '{"file":"docs/rainforest/x..y.md"}'; espera "vizinho: .. dentro do nome, nao como segmento, passa" 0 'gravado: plan=ok'

# B8 pelo --json (o caminho que recusarCredencial atende): curl -u e Cookie com valor real recusam, sem o valor.
novo_repo r9j; com_fonte; semear; guardar
G --gate tests_unit --status ok --json "{\"evidencia\":\"curl -u admin:$SEG https://host.invalid\"}"
v=1; [ "$rc" = 2 ] && intacto && ! printf '%s' "$saida" | grep -qF -- "$SEG" && v=0
caso "json: curl -u com senha real em tests_unit recusa, sem o valor, arquivo intacto" $v
G --gate tests_unit --status ok --json "{\"evidencia\":\"Cookie: JSESSIONID=$SEG\"}"
v=1; [ "$rc" = 2 ] && intacto && ! printf '%s' "$saida" | grep -qF -- "$SEG" && v=0
caso "json: Cookie com valor real em tests_unit recusa, sem o valor, arquivo intacto" $v
G --gate tests_unit --status ok --json '{"evidencia":"curl -u admin:*** https://host.invalid"}'
espera "json: curl -u mascarado em tests_unit passa" 0 'gravado: tests_unit=ok'
G --gate plan --status ok --json '{"file":"D:/dados/p.md"}'; espera "plan.file com unidade D: recusa" 2 'relativo ao repositorio'

# Validador por arquivo escrito à mão: a regra nova de cada forma recusa, e o contrato certo passa.
novo_repo r9v; com_fonte
semear ', "ambiente": {"status": "ok"}'; rodar conferir --slug "$S"; espera "validador: ambiente sem tipo recusa" 2 'ambiente: falta tipo'
semear ', "ambiente": {"status": "ok", "tipo": "x"}'; rodar conferir --slug "$S"; espera "validador: tipo fora da lista recusa" 2 'ambiente: tipo tem de ser sandbox ou cliente'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox"}'; rodar conferir --slug "$S"; espera "validador: sandbox sem stack recusa" 2 'ambiente sandbox: falta stack'
semear ', "ambiente": {"status": "ok", "tipo": "cliente", "url": "u"}'; rodar conferir --slug "$S"; espera "validador: cliente sem justificativa recusa" 2 'ambiente cliente: falta justificativa'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox", "stack": "s", "porta": 1}'; rodar conferir --slug "$S"; espera "validador: chave fora do ambiente recusa" 2 'ambiente: chave fora do contrato: porta'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox", "stack": "s", "hydrated_from": "base-x"}'; rodar conferir --slug "$S"; espera "validador: hydrated_from texto recusa" 2 'ambiente.hydrated_from tem de ser objeto'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox", "stack": "s", "hydrated_from": {"ambiente": "x", "fatia": ["a"], "schema": "hidr_x", "expira_em": "2027-02-29"}}'; rodar conferir --slug "$S"; espera "validador: data inexistente recusa" 2 'expira_em tem de ser AAAA-MM-DD'
semear ', "evidence": {"status": "ok", "url": "u", "prints": 0, "steps_without_print": 0}'; rodar conferir --slug "$S"; espera "validador: evidence sem print recusa" 2 'evidence: prints tem de ser inteiro de ao menos 1'
semear ', "evidence": {"status": "ok", "prints": 1, "steps_without_print": 0}'; rodar conferir --slug "$S"; espera "validador: evidence sem url recusa" 2 'evidence: falta url'
semear ', "blocked": {"waiting_input": "x", "since": "2026-12-27T00:00:00.000Z", "extra": 1}'; rodar conferir --slug "$S"; espera "validador: blocked com chave extra recusa" 2 'blocked: chave fora do contrato: extra'
semear ', "blocked": {"waiting_input": "x"}'; rodar conferir --slug "$S"; espera "validador: blocked sem since recusa" 2 'blocked: falta since'
semear ', "blocked": null'; rodar conferir --slug "$S"; espera "vizinho: blocked null passa" 0 'aprovado'
semear ', "ambiente": {"status": "ok", "tipo": "sandbox", "stack": "s", "hydrated_from": {"ambiente": "x", "fatia": ["a"], "schema": "hidr_x", "expira_em": "2026-01-01"}}'; rodar conferir --slug "$S" --pronto; espera "pronto: ambiente ok com expira_em vencido recusa" 2 'ambiente ok com expira_em vencido'

sem_tmp "$RAIZ_SB"; rc=$?; saida="$(find "$RAIZ_SB" -name '*.tmp')"; caso "nenhum temporario sobra na caixa inteira" $rc

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
