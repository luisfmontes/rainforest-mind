#!/bin/bash
# Bateria do scripts/setup.cjs — o que o SETUP passou a fazer em 2026-08-12, a
# pedido do usuario: configurar CAMINHO de projeto, e ligar/desligar os vigias para
# nao dar erro em quem nao os tem. Uso: bash scripts/testa-setup.sh
#
# Caixa de areia com RFM_ROOT proprio: nada aqui toca a pasta de dados real.
# O bloco 4 e o que importa mais: prova que o `run-vigia.ps1` PARA no toggle, e
# para limpo (exit 0, sem escrever em ERROS.md) — desligado nao e erro.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CAIXA="$(mktemp -d)"
trap 'rm -rf "$CAIXA"' EXIT
DADOS="$CAIXA/dados"; mkdir -p "$DADOS"
DADOS_WIN="$(cygpath -m "$DADOS" 2>/dev/null || printf '%s' "$DADOS")"
PROJ="$CAIXA/projeto-de-teste"; mkdir -p "$PROJ"
PROJ_WIN="$(cygpath -m "$PROJ" 2>/dev/null || printf '%s' "$PROJ")"
export RFM_ROOT="$DADOS_WIN"
export CLAUDE_PROJECT_DIR="$PROJ_WIN"
SETUP="node $SRC/scripts/setup.cjs"

ok=0; falhou=0
esperado() { # nome, exit esperado, comando...
  local nome="$1" esp="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"; echo "$saida" | sed 's/^/         /' | tail -6; fi
}
contem() { # nome, agulha, comando...
  local nome="$1" txt="$2"; shift 2
  if "$@" 2>&1 | grep -q -- "$txt"; then ok=$((ok+1)); echo "  ok   $nome"
  else falhou=$((falhou+1)); echo "  FALHA $nome: nao achei '$txt'"; "$@" 2>&1 | sed 's/^/         /' | tail -6; fi
}
nao_contem() { # nome, agulha, comando...
  local nome="$1" txt="$2"; shift 2
  if "$@" 2>&1 | grep -q -- "$txt"; then falhou=$((falhou+1)); echo "  FALHA $nome: achei '$txt' e nao devia"
  else ok=$((ok+1)); echo "  ok   $nome"; fi
}

echo "== 1. --criar semeia o vocabulario, e nao sobrescreve na segunda vez =="
# A primeira criacao e a que anuncia; a segunda TEM de dizer que nao sobrescreveu.
saida_criar=$($SETUP --criar 2>&1); got=$?
esperado "criar" 0 bash -c "exit $got"
if echo "$saida_criar" | grep -q "projetos.json (solta"; then
  ok=$((ok+1)); echo "  ok   ... e diz que semeou o projetos.json"
else
  falhou=$((falhou+1)); echo "  FALHA nao anunciou a semente"; echo "$saida_criar" | sed 's/^/         /' | head -4
fi
contem "segunda passada nao sobrescreve" "nada foi sobrescrito" $SETUP --criar
if [ -s "$DADOS/projetos.json" ]; then ok=$((ok+1)); echo "  ok   projetos.json existe"
else falhou=$((falhou+1)); echo "  FALHA projetos.json nao foi criado"; fi
# Caminho em forma WINDOWS: o node daqui e o do Windows e nao enxerga o
# `/c/<home>/...` do Git Bash. Terceira vez que este detalhe morde neste repo.
if node -e "
const m = require('$DADOS_WIN/projetos.json');
if (!m.solta) throw new Error('sem a entrada solta');
if (!m['projeto-de-teste']) throw new Error('sem o slug da pasta atual');
if (!m['projeto-de-teste'].caminho) throw new Error('slug da pasta sem caminho');
" 2>/dev/null; then ok=$((ok+1)); echo "  ok   nasce com solta + o slug da pasta atual"
else falhou=$((falhou+1)); echo "  FALHA a semente do projetos.json nao tem solta + a pasta"; fi

echo
echo "== 2. caminho de projeto e assunto do setup =="
esperado "registrar projeto novo" 0 $SETUP --projeto outro-repo --caminho "$PROJ_WIN"
contem "  ... aparece no estado, com o caminho" "outro-repo" $SETUP
esperado "registrar com apelidos" 0 $SETUP --projeto com-apelido --apelido "um,dois"
contem "  ... e os apelidos aparecem" "apelidos: dois, um" $SETUP
esperado "recusa slug com barra (o bug que o slug mata)" 1 $SETUP --projeto 'C:\x\y' --caminho "$PROJ_WIN"

# O aviso que nasceu de um erro real em 2026-08-12: caminho deduzido do nome, pasta
# inexistente, e o semear devolvendo vazio sem dizer por que.
contem "avisa quando o caminho NAO existe no disco" "nao existe nesta maquina" \
  $SETUP --projeto fantasma --caminho "$CAIXA/pasta-que-nunca-existiu"
contem "  ... e o estado marca a pendencia" "NAO EXISTE" $SETUP
nao_contem "  ... e nao marca quem existe" "$PROJ_WIN  <- NAO EXISTE" $SETUP

echo
echo "== 3. remover projeto, com a trava do que esta em uso =="
esperado "remover slug sem uso" 0 $SETUP --remover-projeto fantasma
esperado "recusa remover o que nao existe" 1 $SETUP --remover-projeto nunca-existiu
printf '%s\n' '{"id":"ideia-de-teste","titulo":"t","descricao":"d","contexto":"c","projeto":"outro-repo","gancho":"g","status":"plantada","plantada_em":"2026-08-01"}' > "$DADOS/ideias.jsonl"
esperado "recusa remover slug em uso por uma ideia" 1 $SETUP --remover-projeto outro-repo
contem "  ... e nomeia a ideia que o impede" "ideia-de-teste" $SETUP --remover-projeto outro-repo

echo
echo "== 4. vigias: toggle novo, e a ronda PARA nele =="
contem "vigias nasce DESLIGADO" "DESLIGADO vigias" $SETUP
esperado "--ligado vigias devolve 1 quando desligado" 1 $SETUP --ligado vigias
esperado "--ligado gate-worktree devolve 0 (ligado por padrao)" 0 $SETUP --ligado gate-worktree
esperado "--ligado de chave desconhecida devolve 2" 2 $SETUP --ligado nao-existe
esperado "ligar vigias" 0 $SETUP --ligar vigias --escopo usuario
esperado "--ligado vigias devolve 0 depois de ligado" 0 $SETUP --ligado vigias

# Config ILEGIVEL: para chave cujo ligado DISPARA acao, o lado seguro e desligado.
cp "$DADOS/config.json" "$CAIXA/config.bak"
printf '{ isto nao e json\n' > "$DADOS/config.json"
esperado "config quebrada conta como DESLIGADO (falha fecha)" 1 $SETUP --ligado vigias
cp "$CAIXA/config.bak" "$DADOS/config.json"

if command -v powershell.exe >/dev/null 2>&1; then
  # O gate de verdade, no runner real. Sem destino de envio configurado a ronda
  # falharia mais adiante — o que se prova aqui e que com o toggle DESLIGADO ela
  # nem chega la, e sai LIMPA.
  ERROS="$SRC/vigias/ERROS.md"
  antes_erros=$(wc -c < "$ERROS" 2>/dev/null || echo 0)
  $SETUP --desligar vigias --escopo usuario >/dev/null 2>&1
  saida_ps=$(powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SRC/vigias/run-vigia.ps1" -Vigia sentinela-foco 2>&1)
  got=$?
  esperado "run-vigia.ps1 sai 0 com vigias desligado" 0 bash -c "exit $got"
  if echo "$saida_ps" | grep -q "vigias desligado"; then
    ok=$((ok+1)); echo "  ok   ... e diz como ligar, em vez de falhar"
  else
    falhou=$((falhou+1)); echo "  FALHA a ronda nao anunciou o toggle desligado"; echo "$saida_ps" | sed 's/^/         /' | tail -5
  fi
  depois_erros=$(wc -c < "$ERROS" 2>/dev/null || echo 0)
  if [ "$antes_erros" = "$depois_erros" ]; then
    ok=$((ok+1)); echo "  ok   ... e NAO escreveu em ERROS.md (desligado nao e erro)"
  else
    falhou=$((falhou+1)); echo "  FALHA desligado virou linha em ERROS.md"
  fi
else
  echo "  (pulado: powershell.exe nao esta no PATH — o gate do runner nao pode ser exercitado aqui)"
fi

# Rondas: cada vigia tem o seu toggle `vigia-<nome>`, ligado por padrao, e so vale
# com `vigias` ligado. Os casos abaixo passam pelo runner real. O caso que passa do
# toggle chega ate "sem destino de envio" e por isso ESCREVE em vigias/ERROS.md:
# ele e copiado antes e restaurado depois, e a comparacao final prova byte a byte.
esperado "--ligado vigia-tickets devolve 0 por padrao" 0 $SETUP --ligado vigia-tickets

if command -v powershell.exe >/dev/null 2>&1; then
  ERROS="$SRC/vigias/ERROS.md"
  cp "$ERROS" "$CAIXA/erros-antes.md"
  # Sem destino de envio e sem arquivo de config: nenhuma variavel do ambiente
  # real pode vazar para a ronda que deve chegar ate o erro de destino.
  RONDA_ENV="env -u RFM_WHATSAPP_DESTINO RFM_VIGIA_CONFIG=$CAIXA/nao-existe.json"

  # 1) ronda desligada com vigias ligado: sai limpo e nao escreve em ERROS.md
  $SETUP --ligar vigias --escopo usuario >/dev/null 2>&1
  $SETUP --desligar vigia-tickets --escopo usuario >/dev/null 2>&1
  antes_erros=$(wc -c < "$ERROS" 2>/dev/null || echo 0)
  saida_ronda=$($RONDA_ENV powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SRC/vigias/run-vigia.ps1" -Vigia vigia-tickets 2>&1)
  got=$?
  esperado "ronda desligada com vigias ligado para limpo (exit 0)" 0 bash -c "exit $got"
  if echo "$saida_ronda" | grep -q "ronda vigia-tickets desligada"; then
    ok=$((ok+1)); echo "  ok   ... e diz que a ronda vigia-tickets esta desligada"
  else
    falhou=$((falhou+1)); echo "  FALHA a ronda nao anunciou vigia-tickets desligada"; echo "$saida_ronda" | sed 's/^/         /' | tail -5
  fi
  depois_erros=$(wc -c < "$ERROS" 2>/dev/null || echo 0)
  if [ "$antes_erros" = "$depois_erros" ]; then
    ok=$((ok+1)); echo "  ok   ... e NAO escreveu em ERROS.md"
  else
    falhou=$((falhou+1)); echo "  FALHA ronda desligada virou linha em ERROS.md"
  fi

  # 2) ronda ligada (batedor-repos, default ligado) passa do toggle e chega ao erro de destino
  saida_ligada=$($RONDA_ENV powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SRC/vigias/run-vigia.ps1" -Vigia batedor-repos 2>&1)
  if echo "$saida_ligada" | grep -q "desligad"; then
    falhou=$((falhou+1)); echo "  FALHA ronda ligada foi tratada como desligada"; echo "$saida_ligada" | sed 's/^/         /' | tail -5
  else
    ok=$((ok+1)); echo "  ok   ronda ligada nao imprime 'desligad'"
  fi
  # A mensagem de destino vai para o ERROS.md (Stop-ComErro), nao para a saida:
  # a prova de que a ronda passou do toggle e o ERROS.md ter ganhado essa linha.
  sd_antes=$(grep -c "sem destino de envio" "$CAIXA/erros-antes.md")
  sd_depois=$(grep -c "sem destino de envio" "$ERROS")
  if [ "$((sd_depois - sd_antes))" = 1 ]; then
    ok=$((ok+1)); echo "  ok   ronda ligada passa do toggle: ERROS.md ganhou 1 linha 'sem destino de envio'"
  else
    falhou=$((falhou+1)); echo "  FALHA ronda ligada nao gravou 'sem destino de envio' no ERROS.md (ganhou $((sd_depois - sd_antes)))"; echo "$saida_ligada" | sed 's/^/         /' | tail -5
  fi
  cp "$CAIXA/erros-antes.md" "$ERROS"
  if cmp -s "$ERROS" "$CAIXA/erros-antes.md"; then
    ok=$((ok+1)); echo "  ok   ... ERROS.md restaurado, byte-identico ao de antes"
  else
    falhou=$((falhou+1)); echo "  FALHA ERROS.md nao ficou byte-identico ao de antes"
  fi

  # 3) sem nenhuma chave de ronda gravada: as cinco rondas passam do toggle.
  # Desde a 2.0.0 a sentinela-foco tambem pede `foco` (caso proprio em testa-run-vigia-claude.sh).
  rm -f "$DADOS/config.json"
  $SETUP --ligar vigias --escopo usuario >/dev/null 2>&1
  $SETUP --ligar foco --escopo usuario >/dev/null 2>&1
  saida_cinco=""
  for r in batedor-repos jardineiro-ideias revisao-bimestral sentinela-foco vigia-tickets; do
    s=$($RONDA_ENV powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SRC/vigias/run-vigia.ps1" -Vigia "$r" 2>&1)
    saida_cinco="$saida_cinco
--- $r
$s"
  done
  if echo "$saida_cinco" | grep -q "desligad"; then
    falhou=$((falhou+1)); echo "  FALHA alguma das cinco rondas foi tratada como desligada"; echo "$saida_cinco" | sed 's/^/         /' | tail -8
  else
    ok=$((ok+1)); echo "  ok   so vigias ligado: nenhuma das cinco rondas imprime 'desligad'"
  fi
  # Passagem pelo toggle se prova no ERROS.md: uma linha 'sem destino de envio' por ronda.
  sd_antes=$(grep -c "sem destino de envio" "$CAIXA/erros-antes.md")
  sd_depois=$(grep -c "sem destino de envio" "$ERROS")
  if [ "$((sd_depois - sd_antes))" = 5 ]; then
    ok=$((ok+1)); echo "  ok   so vigias ligado: as cinco rondas passam do toggle (ERROS.md ganhou 5 linhas 'sem destino de envio')"
  else
    falhou=$((falhou+1)); echo "  FALHA so vigias ligado: ERROS.md ganhou $((sd_depois - sd_antes)) linha(s) 'sem destino de envio', esperava 5"
  fi
  cp "$CAIXA/erros-antes.md" "$ERROS"
  if cmp -s "$ERROS" "$CAIXA/erros-antes.md"; then
    ok=$((ok+1)); echo "  ok   ... ERROS.md restaurado, byte-identico ao de antes"
  else
    falhou=$((falhou+1)); echo "  FALHA ERROS.md nao ficou byte-identico ao de antes (rondas)"
  fi

  # 4) ronda sem chave propria segue so com vigias: --ligado devolve 2 para a chave
  # que nao esta no catalogo, e o runner NAO trata isso como desligada nem como erro
  # de leitura. Passa do toggle e chega ao "sem destino de envio" (1 linha nova no
  # ERROS.md, nenhuma "nao consegui ler o toggle"). O prompt do vigia novo mora na
  # caixa (RFM_ROOT), nao no repositorio.
  esperado "ronda sem chave propria segue so com vigias: --ligado de chave sem toggle devolve 2" 2 $SETUP --ligado vigia-meu-vigia
  mkdir -p "$DADOS/vigias"
  printf 'vigia de teste\n' > "$DADOS/vigias/meu-vigia.md"
  $SETUP --ligar vigias --escopo usuario >/dev/null 2>&1
  cp "$ERROS" "$CAIXA/erros-antes-sem-chave.md"
  sd_antes=$(grep -c "sem destino de envio" "$ERROS")
  nc_antes=$(grep -c "nao consegui ler o toggle" "$ERROS")
  saida_sem_chave=$($RONDA_ENV powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SRC/vigias/run-vigia.ps1" -Vigia meu-vigia 2>&1)
  if echo "$saida_sem_chave" | grep -q "desligad"; then
    falhou=$((falhou+1)); echo "  FALHA ronda sem chave propria foi tratada como desligada"; echo "$saida_sem_chave" | sed 's/^/         /' | tail -5
  else
    ok=$((ok+1)); echo "  ok   ronda sem chave propria segue so com vigias: a saida nao diz 'desligad'"
  fi
  if echo "$saida_sem_chave" | grep -q "nao consegui ler o toggle"; then
    falhou=$((falhou+1)); echo "  FALHA ronda sem chave propria saiu como erro de leitura do toggle"; echo "$saida_sem_chave" | sed 's/^/         /' | tail -5
  else
    ok=$((ok+1)); echo "  ok   ronda sem chave propria segue so com vigias: a saida nao diz 'nao consegui ler o toggle'"
  fi
  sd_depois=$(grep -c "sem destino de envio" "$ERROS")
  nc_depois=$(grep -c "nao consegui ler o toggle" "$ERROS")
  if [ "$((sd_depois - sd_antes))" = 1 ] && [ "$nc_depois" = "$nc_antes" ]; then
    ok=$((ok+1)); echo "  ok   ronda sem chave propria segue so com vigias: passou do toggle (ERROS.md ganhou 1 'sem destino de envio', nenhum 'nao consegui ler')"
  else
    falhou=$((falhou+1)); echo "  FALHA ronda sem chave propria: ERROS.md ganhou $((sd_depois - sd_antes)) 'sem destino de envio' e $((nc_depois - nc_antes)) 'nao consegui ler', esperava 1 e 0"; echo "$saida_sem_chave" | sed 's/^/         /' | tail -5
  fi
  cp "$CAIXA/erros-antes-sem-chave.md" "$ERROS"
  if cmp -s "$ERROS" "$CAIXA/erros-antes-sem-chave.md"; then
    ok=$((ok+1)); echo "  ok   ronda sem chave propria segue so com vigias: ERROS.md restaurado, byte-identico ao de antes"
  else
    falhou=$((falhou+1)); echo "  FALHA ronda sem chave propria: ERROS.md nao ficou byte-identico ao de antes"
  fi
else
  echo "  (pulado: powershell.exe nao esta no PATH — as rondas nao podem ser exercitadas aqui)"
fi

echo
echo "== 5. PONTES: quais agentes recebem as regras (config, nao repo) =="
# "Quais agentes eu uso nesta maquina" e configuracao — e configuracao mora aqui.
# O repositorio de DESTINO nao mora aqui de proposito: ele e alvo explicito do
# `ponte.cjs`, com ensaio, porque o arquivo gerado vai ser commitado por terceiro.
contem "a secao existe" "PONTES" $SETUP
contem "  ... e diz que nao ha nenhuma ligada" "nenhuma ligada" $SETUP
esperado "ligar ponte-codex" 0 $SETUP --ligar ponte-codex --escopo usuario
contem "  ... a ligada aparece nomeando o arquivo" "AGENTS.md" $SETUP
contem "  ... e aparece o comando que gera" "ponte.cjs --alvo" $SETUP
nao_contem "  ... e a desligada nao se anuncia como ligada" "ligado    gemini" $SETUP
esperado "desligar ponte-codex" 0 $SETUP --desligar ponte-codex --escopo usuario
contem "  ... e volta a dizer que nao ha nenhuma" "nenhuma ligada" $SETUP

echo
echo "== 6. INTEGRACOES: declaravel, desligada por padrao =="
contem "a secao existe" "INTEGRACOES" $SETUP
contem "  ... e diz que nenhuma esta ligada" "nenhuma ligada" bash -c "RFM_ROOT='$DADOS_WIN' node '$SRC/scripts/setup.cjs'"
contem "  ... mostra integracao-whatsapp-mcp DESLIGADA" "DESLIGADO.*whatsapp-mcp" bash -c "RFM_ROOT='$DADOS_WIN' node '$SRC/scripts/setup.cjs'"
contem "  ... mostra integracao-sabia DESLIGADA" "DESLIGADO.*sabia" bash -c "RFM_ROOT='$DADOS_WIN' node '$SRC/scripts/setup.cjs'"
esperado "ligar integracao-sabia" 0 $SETUP --ligar integracao-sabia --escopo usuario
contem "  ... sabia aparece LIGADA" "ligado.*sabia" $SETUP
contem "  ... whatsapp-mcp continua DESLIGADO" "DESLIGADO.*whatsapp-mcp" $SETUP
nao_contem "  ... descricao nao contem caminho absoluto" "C:" bash -c "RFM_ROOT='$DADOS_WIN' node '$SRC/scripts/setup.cjs' | grep -i integracao"
esperado "desligar integracao-sabia" 0 $SETUP --desligar integracao-sabia --escopo usuario
contem "  ... volta a dizer nenhuma ligada" "nenhuma ligada" $SETUP

echo
echo "== 7. TODO arquivo que o setup semeia, o setup MOSTRA (a trava das duas portas) =="
# Este bloco existe porque o mesmo defeito aconteceu duas vezes em 2026-08-12:
# nasceu o `projetos.json`, o `--criar` aprendeu a semea-lo, e o estado nunca soube
# que ele existia — o usuario nao tinha onde ver a configuracao nova. Horas depois,
# o mesmo com a ponte. A regra ("arquivo novo nasce com tres portas: quem escreve,
# quem MOSTRA, quem checa") era uma observacao plantada, e observacao nao trava
# nada. Aqui ela vira comparacao entre o que existe no disco e o que a saida nomeia.
CAIXA6="$CAIXA/portas"; mkdir -p "$CAIXA6"
CAIXA6_WIN="$(cygpath -m "$CAIXA6" 2>/dev/null || printf '%s' "$CAIXA6")"
RFM_ROOT="$CAIXA6_WIN" node "$SRC/scripts/setup.cjs" --criar >/dev/null 2>&1
saida6=$(RFM_ROOT="$CAIXA6_WIN" node "$SRC/scripts/setup.cjs" 2>&1)
faltou6=""
for arq in $(ls "$CAIXA6"); do
  case "$arq" in .ideias-backups|.ideias.lock|*.tmp) continue ;; esac
  echo "$saida6" | grep -q -- "$arq" || faltou6="$faltou6 $arq"
done
if [ -z "$faltou6" ]; then
  ok=$((ok+1)); echo "  ok   todo arquivo semeado aparece NOMEADO no estado"
else
  falhou=$((falhou+1)); echo "  FALHA o estado nao nomeia:$faltou6 (semeou e nao mostra)"
fi
# E mostra o ESTADO de cada um, nao so o nome: ausente e vazio nao sao a mesma coisa
# que existe com conteudo.
contem "  ... com o estado de cada um (ausente/vazio/tamanho)" "(ausente)"   bash -c "RFM_ROOT='$CAIXA6_WIN' node '$SRC/scripts/setup.cjs'"

# MUTACAO: um arquivo que existe no disco e sai da lista para de ser mostrado, e o
# teste acima TEM que reprovar. Sem isto, a comparacao poderia estar passando por
# coincidencia de substring em outra parte da saida.
# O mutante mora numa ARVORE espelhada: o setup.cjs resolve as libs por
# `../hooks/lib/...`, entao copia solta nao roda (foi o segundo motivo errado pelo
# qual este teste quase passou).
MUT="$CAIXA/plugin-mutante"
mkdir -p "$MUT/scripts" "$MUT/hooks/lib"
cp "$SRC/scripts/setup.cjs" "$MUT/scripts/setup.cjs"
cp "$SRC/hooks/lib/raiz.cjs" "$SRC/hooks/lib/config.cjs" "$SRC/hooks/lib/projetos.cjs" "$SRC/hooks/lib/resolver-executavel.cjs" "$SRC/hooks/lib/trava-jsonl.cjs" "$MUT/hooks/lib/"
# Caminho por ENV, nao por interpolacao: o heredoc e quoted (nao expande $), e a
# primeira versao deste teste passou pelo motivo errado — o mutante nunca foi criado,
# o node falhou, a saida nao continha "projetos.json" e o assert deu verde. Falso
# verde e o defeito que este repo persegue; ele apareceu aqui dentro.
MUTANTE="$MUT/scripts/setup.cjs" node - <<'JS'
const fs = require("fs");
const alvo = process.env.MUTANTE;
const t = fs.readFileSync(alvo, "utf8");
const de = "  {\n    nome: 'projetos.json',";
if (!t.includes(de)) throw new Error("entrada do projetos.json nao encontrada para mutar");
fs.writeFileSync(alvo, t.replace(de, "  {\n    nome: 'projetos-MUTADO.json',"), "utf8");
console.log("mutante escrito");
JS
if [ $? != 0 ]; then falhou=$((falhou+1)); echo "  FALHA nao consegui escrever o mutante"; fi
saida_mut=$(RFM_ROOT="$CAIXA6_WIN" node "$MUT/scripts/setup.cjs" 2>&1)
# O mutante tem que ter RODADO: mutante que quebra tambem "nao imprime o arquivo",
# e ai a mutacao provaria nada. Duas condicoes, nao uma.
if ! echo "$saida_mut" | grep -q "PASTA DE DADOS"; then
  falhou=$((falhou+1)); echo "  FALHA o mutante nao rodou (a mutacao nao provaria nada)"; echo "$saida_mut" | sed 's/^/         /' | tail -4
elif echo "$saida_mut" | grep -q "projetos.json"; then
  falhou=$((falhou+1)); echo "  FALHA a mutacao nao mudou a saida (a lista nao governa o que e mostrado)"
else
  ok=$((ok+1)); echo "  ok   tirando o arquivo da lista, ele DESAPARECE do estado (a lista e load-bearing)"
fi

echo
echo "== 9. versionar: transforma raiz em repositorio git =="
CAIXA7="$CAIXA/versionamento"; mkdir -p "$CAIXA7"
CAIXA7_WIN="$(cygpath -m "$CAIXA7" 2>/dev/null || printf '%s' "$CAIXA7")"
export RFM_ROOT="$CAIXA7_WIN"
# A pasta de dados tem que existir para versionar
$SETUP --criar >/dev/null 2>&1

# Faz backup ANTES de versionar para provar que o .gitignore cobre backups
# Este é exatamente o padrão que causava o vazamento (Achado 1): backup + versionar.
node "$SRC/scripts/memoria.cjs" backup >/dev/null 2>&1

esperado "versionar em pasta que ja tem setup" 0 $SETUP versionar
if [ -d "$CAIXA7/.git" ]; then ok=$((ok+1)); echo "  ok   criou .git"
else falhou=$((falhou+1)); echo "  FALHA nao criou .git"; fi

if [ -f "$CAIXA7/.gitignore" ]; then ok=$((ok+1)); echo "  ok   criou .gitignore"
else falhou=$((falhou+1)); echo "  FALHA nao criou .gitignore"; fi

if grep -q "rainforest.db" "$CAIXA7/.gitignore"; then
  ok=$((ok+1)); echo "  ok   .gitignore menciona rainforest.db"
else
  falhou=$((falhou+1)); echo "  FALHA .gitignore nao menciona rainforest.db"; cat "$CAIXA7/.gitignore" | sed 's/^/         /'
fi

# Verifica que NENHUM arquivo .db e rastreado (esta e a prova real, nao apenas texto)
db_files=$(git -C "$CAIXA7" ls-files | grep -E '\.db' | tr '\n' ' ')
if [ -z "$db_files" ]; then
  ok=$((ok+1)); echo "  ok   nenhum arquivo .db e rastreado (banco + backups ignorados)"
else
  falhou=$((falhou+1)); echo "  FALHA arquivos .db foram rastreados: $db_files"
fi

# git status --short deve estar vazio logo apos versionar
saida_status=$(git -C "$CAIXA7" status --short 2>&1); got=$?
if [ "$got" = 0 ] && [ -z "$saida_status" ]; then
  ok=$((ok+1)); echo "  ok   git status --short fica vazio apos versionar"
else
  falhou=$((falhou+1)); echo "  FALHA git status --short nao ficou vazio"; echo "       $saida_status" | sed 's/^/       /'
fi

# Idempotencia: rodar de novo nao quebra
esperado "versionar (segunda vez) e idempotente" 0 $SETUP versionar
saida_status2=$(git -C "$CAIXA7" status --short 2>&1); got2=$?
if [ "$got2" = 0 ] && [ -z "$saida_status2" ]; then
  ok=$((ok+1)); echo "  ok   git status --short continua vazio apos segunda passada"
else
  falhou=$((falhou+1)); echo "  FALHA segunda passada quebrou o estado"; echo "       $saida_status2" | sed 's/^/       /'
fi

# Nome de arquivo que SEPARA `execFileSync` de `execSync` interpolado — e, medido
# em 2026-08-25, o UNICO que separa. Issue #100.
#
# O conserto trocou `execSync(\`git rm --cached "${arquivo}"\`)` por
# `execFileSync('git', ['rm', '--cached', arquivo])`. Para o teste provar a troca, o
# nome precisa ser um que o SHELL estrague e o argv nao. No Windows `execSync` roda
# pelo `cmd.exe`, e la dentro:
#   - espaco, `&` e `$( )` sao TODOS protegidos pelas aspas duplas -> NAO separam;
#   - `%VAR%` e expandido MESMO dentro das aspas -> separa.
# Com o mutante, `git rm --cached "rainforest.db%PATH%"` vira o PATH inteiro
# expandido, o git erra, o erro morre no `catch` do bloco, e o arquivo CONTINUA
# rastreado. Com `execFileSync` o nome chega literal e o arquivo sai.
#
# O `add -f` nao e detalhe: `versionar` ja escreveu `rainforest.db*` no .gitignore,
# entao `git add` sem `-f` recusa o arquivo em SILENCIO — e o teste ficaria verde
# nos dois lados sem nunca ter rastreado nada. Foi assim que a primeira tentativa
# deste caso nasceu vazia. Dai a checagem de cenario montado abaixo ser um FALHA e
# nao um skip: teste que nao montou o cenario nao esta testando.
CAIXA7c="$CAIXA/versionamento-nome-shell"; mkdir -p "$CAIXA7c"
CAIXA7c_WIN="$(cygpath -m "$CAIXA7c" 2>/dev/null || printf '%s' "$CAIXA7c")"
export RFM_ROOT="$CAIXA7c_WIN"
$SETUP versionar >/dev/null 2>&1
NOME_SHELL='rainforest.db%PATH%'
: > "$CAIXA7c/$NOME_SHELL"
git -C "$CAIXA7c" add -f "$NOME_SHELL" >/dev/null 2>&1
git -C "$CAIXA7c" -c user.email=t@t -c user.name=t commit -m "rastreia nome com %VAR%" >/dev/null 2>&1
if [ -z "$(git -C "$CAIXA7c" ls-files | grep -F "$NOME_SHELL")" ]; then
  falhou=$((falhou+1)); echo "  FALHA cenario nao montou: '$NOME_SHELL' nunca foi rastreado (faltou add -f?)"
else
  $SETUP versionar >/dev/null 2>&1
  if [ -z "$(git -C "$CAIXA7c" ls-files | grep -F "$NOME_SHELL")" ]; then
    ok=$((ok+1)); echo "  ok   nome com %VAR% e desrastreado (execFileSync nao passa pelo shell)"
  else
    falhou=$((falhou+1)); echo "  FALHA '$NOME_SHELL' continua rastreado — o nome foi pelo shell"
  fi
fi
export RFM_ROOT="$CAIXA7_WIN"

# MUTACAO: verifica que o padrão antigo causaria o vazamento (prova inversa)
CAIXA7m="$CAIXA/versionamento-mutante"; mkdir -p "$CAIXA7m/.rainforest-backups"
CAIXA7m_WIN="$(cygpath -m "$CAIXA7m" 2>/dev/null || printf '%s' "$CAIXA7m")"
cd "$CAIXA7m"
git init >/dev/null 2>&1
# Cria arquivos de dados
touch rainforest.db ".rainforest-backups/rainforest-2026-08-19T14-14-14.db"
# Padrão ANTIGO (só rainforest.db*)
echo "rainforest.db*" > .gitignore
git add -A >/dev/null 2>&1
db_files_mut=$(git ls-files | grep -E '\.db' | tr '\n' ' ')
cd "$SRC"
if [ -n "$db_files_mut" ]; then
  ok=$((ok+1)); echo "  ok   MUTACAO: padrão antigo deixaria backups rastreados ($db_files_mut)"
else
  falhou=$((falhou+1)); echo "  FALHA MUTACAO: padrão antigo nao causou vazamento conforme esperado"
fi

# .gitignore nao sobrescreve se ja existe
CAIXA7b="$CAIXA/versionamento-b"; mkdir -p "$CAIXA7b"
CAIXA7b_WIN="$(cygpath -m "$CAIXA7b" 2>/dev/null || printf '%s' "$CAIXA7b")"
export RFM_ROOT="$CAIXA7b_WIN"
$SETUP --criar >/dev/null 2>&1
# Escreve conteudo customizado no .gitignore
echo "# Custom comment" > "$CAIXA7b/.gitignore"
echo "rainforest.db*" >> "$CAIXA7b/.gitignore"
$SETUP versionar >/dev/null 2>&1
# Checa que o custom comment continua (nao foi sobrescrito)
if grep -q "Custom comment" "$CAIXA7b/.gitignore"; then
  ok=$((ok+1)); echo "  ok   .gitignore pre-existente nao e sobrescrito"
else
  falhou=$((falhou+1)); echo "  FALHA .gitignore foi sobrescrito"; cat "$CAIXA7b/.gitignore" | sed 's/^/         /'
fi

echo
echo "== 411. --escopo projeto dentro de worktree linkado grava no PRINCIPAL =="
R411="$CAIXA/r411"; mkdir -p "$R411"
git init -q "$R411" && git -C "$R411" -c user.email=t@t -c user.name=t commit -q --allow-empty -m i
git -C "$R411" worktree add -q .claude/worktrees/x -b x >/dev/null 2>&1
WT411="$R411/.claude/worktrees/x"
saida411=$( cd "$WT411" && env -u CLAUDE_PROJECT_DIR RFM_ROOT="$DADOS_WIN" node "$SRC/scripts/setup.cjs" --desligar gate-publicacao --escopo projeto 2>&1 ); got411=$?
if [ "$got411" = 0 ] && [ -f "$R411/.rainforest/config.json" ] && [ ! -e "$WT411/.rainforest" ] \
   && grep -q '"gate-publicacao": false' "$R411/.rainforest/config.json"; then
  ok=$((ok+1)); echo "  ok   411 setup --escopo projeto em worktree grava no principal"
else
  falhou=$((falhou+1)); echo "  FALHA 411 setup em worktree (exit $got411)"; echo "$saida411" | sed 's/^/         /'
fi
echo
echo "== #559: config.json que nao e objeto, e o ensaio diz onde o criar semeia =="
# (a) e (b): RFM_ROOT proprio e projeto sem .rainforest. Nada aqui toca ~/.rainforest.
C559="$CAIXA/t559"; mkdir -p "$C559"
D559="$C559/dados"; mkdir -p "$D559"
D559_WIN="$(cygpath -m "$D559" 2>/dev/null || printf '%s' "$D559")"
P559="$C559/projeto"; mkdir -p "$P559"
P559_WIN="$(cygpath -m "$P559" 2>/dev/null || printf '%s' "$P559")"
printf '%s\n' '{"chaves": {"ponte-codex": true}}' > "$C559/payload.json"
PAY559_WIN="$(cygpath -m "$C559/payload.json" 2>/dev/null || printf '%s' "$C559/payload.json")"
rodar559() { env RFM_ROOT="$D559_WIN" CLAUDE_PROJECT_DIR="$P559_WIN" node "$SRC/scripts/setup.cjs" "$@"; }

# (a) config.json que e JSON valido mas nao e objeto: recusa nos dois comandos, sem gravar.
for v in '[]' 'null' '42' '"x"'; do
  printf '%s' "$v" > "$D559/config.json"
  cp "$D559/config.json" "$C559/antes.json"
  saida_l=$(rodar559 --ligar ponte-codex --escopo usuario 2>&1); got_l=$?
  saida_a=$(rodar559 --aplicar "$PAY559_WIN" --escopo usuario 2>&1); got_a=$?
  if [ "$got_l" = 2 ] && [ "$got_a" = 2 ] && cmp -s "$D559/config.json" "$C559/antes.json" \
     && echo "$saida_l" | grep -q "config.json nao e um objeto JSON" \
     && echo "$saida_a" | grep -q "config.json nao e um objeto JSON"; then
    ok=$((ok+1)); echo "  ok   #559 (a) config.json = $v: --ligar e --aplicar saem 2, nomeiam o arquivo, nao gravam (cmp)"
  else
    falhou=$((falhou+1)); echo "  FALHA #559 (a) config.json = $v: ligar exit $got_l, aplicar exit $got_a, ou o arquivo mudou"
    echo "$saida_l" | sed 's/^/         /' | tail -4; echo "$saida_a" | sed 's/^/         /' | tail -4
  fi
done

# (b) objeto (vazio ou com chaves): os dois comandos gravam como hoje.
printf '%s' '{}' > "$D559/config.json"
saida_b1=$(rodar559 --ligar ponte-codex --escopo usuario 2>&1); got_b1=$?
if [ "$got_b1" = 0 ] && grep -q '"ponte-codex": true' "$D559/config.json"; then
  ok=$((ok+1)); echo "  ok   #559 (b) config.json = {}: --ligar grava (exit $got_b1)"
else
  falhou=$((falhou+1)); echo "  FALHA #559 (b) --ligar em {}: exit $got_b1"; echo "$saida_b1" | sed 's/^/         /' | tail -4
fi
printf '%s' '{"gate-publicacao": false}' > "$D559/config.json"
saida_b2=$(rodar559 --aplicar "$PAY559_WIN" --escopo usuario 2>&1); got_b2=$?
if [ "$got_b2" = 0 ] && grep -q '"ponte-codex": true' "$D559/config.json" && grep -q '"gate-publicacao": false' "$D559/config.json"; then
  ok=$((ok+1)); echo "  ok   #559 (b) config.json com chave: --aplicar grava e preserva a chave antiga (exit $got_b2)"
else
  falhou=$((falhou+1)); echo "  FALHA #559 (b) --aplicar em objeto com chave: exit $got_b2"; echo "$saida_b2" | sed 's/^/         /' | tail -4
fi

# (c) projeto com .rainforest so de ideias.jsonl e pasta de dados ainda nao montada.
# Sem RFM_ROOT, a pasta de dados e ~/.rainforest: aponto HOME para caixa temporaria.
H559="$C559/home"; mkdir -p "$H559"
H559_WIN="$(cygpath -m "$H559" 2>/dev/null || printf '%s' "$H559")"
PC559="$C559/projeto-c"; mkdir -p "$PC559/.rainforest"; : > "$PC559/.rainforest/ideias.jsonl"
PC559_WIN="$(cygpath -m "$PC559" 2>/dev/null || printf '%s' "$PC559")"
rodar_c() { env -u RFM_ROOT USERPROFILE="$H559_WIN" HOME="$H559_WIN" CLAUDE_PROJECT_DIR="$PC559_WIN" node "$SRC/scripts/setup.cjs" "$@"; }
saida_c=$(rodar_c --aplicar "$PAY559_WIN" --escopo projeto --ensaio 2>&1); got_c=$?
dest_c=$(echo "$saida_c" | sed -n 's/^criar: semearia em \(.*\) (.*)$/\1/p')
if [ "$got_c" = 0 ] && [ -n "$dest_c" ] && echo "$saida_c" | grep -q "FOCO.md, ideias.jsonl, projetos.json" && [ ! -e "$H559/.rainforest" ]; then
  ok=$((ok+1)); echo "  ok   #559 (c) ensaio nomeia a pasta de semeadura e os arquivos, e nao cria nada (exit $got_c)"
else
  falhou=$((falhou+1)); echo "  FALHA #559 (c) ensaio (exit $got_c) nao nomeou a pasta/arquivos, ou criou algo"; echo "$saida_c" | sed 's/^/         /' | tail -6
fi
saida_ap=$(rodar_c --aplicar "$PAY559_WIN" --escopo projeto 2>&1); got_ap=$?
if [ "$got_ap" = 0 ] && [ -f "$H559/.rainforest/FOCO.md" ] && [ -f "$H559/.rainforest/ideias.jsonl" ] && [ -f "$H559/.rainforest/projetos.json" ] \
   && echo "$saida_ap" | grep -qF "pasta de dados: $dest_c"; then
  ok=$((ok+1)); echo "  ok   #559 (c) --aplicar sem ensaio semeia exatamente na pasta que o ensaio nomeou (exit $got_ap)"
else
  falhou=$((falhou+1)); echo "  FALHA #559 (c) --aplicar nao semeou na pasta nomeada (exit $got_ap, destino '$dest_c')"; echo "$saida_ap" | sed 's/^/         /' | tail -6
fi

# (d) revisao da rodada 1: o ensaio lista so o que o criar() vai criar. Com
# projetos.json ja na pasta de dados, ele nao entra na lista (o criar() o pula).
H559d="$C559/home-d"; mkdir -p "$H559d"
H559d_WIN="$(cygpath -m "$H559d" 2>/dev/null || printf '%s' "$H559d")"
mkdir -p "$H559d/.rainforest"; printf '%s' '{}' > "$H559d/.rainforest/projetos.json"
PD559="$C559/projeto-d"; mkdir -p "$PD559/.rainforest"; : > "$PD559/.rainforest/ideias.jsonl"
PD559_WIN="$(cygpath -m "$PD559" 2>/dev/null || printf '%s' "$PD559")"
saida_d=$(env -u RFM_ROOT USERPROFILE="$H559d_WIN" HOME="$H559d_WIN" CLAUDE_PROJECT_DIR="$PD559_WIN" node "$SRC/scripts/setup.cjs" --aplicar "$PAY559_WIN" --escopo projeto --ensaio 2>&1); got_d=$?
linha_d=$(echo "$saida_d" | grep '^criar: semearia em ')
if [ "$got_d" = 0 ] && [ -n "$linha_d" ] && echo "$linha_d" | grep -q "FOCO.md" && ! echo "$linha_d" | grep -q "projetos.json"; then
  ok=$((ok+1)); echo "  ok   #559 (d) com projetos.json ja na pasta, o ensaio lista so o que falta"
else
  falhou=$((falhou+1)); echo "  FALHA #559 (d) ensaio (exit $got_d) listou arquivo que ja existe, ou nao armou a linha"; echo "$saida_d" | sed 's/^/         /' | tail -6
fi

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
