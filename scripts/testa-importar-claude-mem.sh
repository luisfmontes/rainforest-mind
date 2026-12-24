#!/bin/bash
# Bateria do scripts/importar-claude-mem.cjs — importador de observações.
# Uso: bash scripts/testa-importar-claude-mem.sh
#
# O que esta bateria prova, nesta ordem:
#   1. importa N observacoes num banco vazio
#   2. reimportar sem novidade insere 0 (idempotencia)
#   3. origem ausente devolve exit 0 com mensagem, nunca erro
#
# Caixa de areia hermetica: banco de origem syntético, RFM_ROOT isolado,
# nunca toca ~/.rainforest ou ~/.claude-mem reais. Usa TESTADOR_ORIGEM_CLAUDE_MEM
# para apontar para origem customizada nos testes.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Idioma da Tarefa 10 (docs/rainforest/planos/zerar-issues.md): cada sandbox
# criada com `mktemp -d` entra em SANDBOXES e o trap de EXIT varre todas —
# ORIGEM_FIEL e CAIXA_FIEL (mais abaixo) nao tinham NENHUM cleanup.
SANDBOXES=()
novo_sandbox() { local tmpdir; tmpdir=$(mktemp -d); SANDBOXES+=("$tmpdir"); echo "$tmpdir"; }
cleanup() { for dir in "${SANDBOXES[@]}"; do rm -rf "$dir" 2>/dev/null || true; done; }
trap cleanup EXIT

CAIXA="$(novo_sandbox)"

# Caminhos dentro da caixa — totalmente isolados
ORIGEM="$CAIXA/origem-sintética.db"
export ORIGEM
export RFM_ROOT="$CAIXA/rainforest-root"
export TESTADOR_ORIGEM_CLAUDE_MEM="$ORIGEM"
mkdir -p "$RFM_ROOT"

# Inicializar origem sintetica com 3 observacoes
node <<'SETUP_ORIGEM'
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(process.env.ORIGEM);

// Schema idêntico ao claude-mem
db.exec(`
  CREATE TABLE observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_session_id TEXT,
    project TEXT,
    text TEXT NOT NULL,
    type TEXT,
    title TEXT,
    subtitle TEXT,
    facts TEXT,
    narrative TEXT,
    concepts TEXT,
    files_read TEXT,
    files_modified TEXT,
    prompt_number INTEGER,
    created_at TEXT NOT NULL,
    created_at_epoch INTEGER,
    content_hash TEXT,
    agent_type TEXT
  );
`);

// 3 observações de teste com conteúdo único
db.prepare(`
  INSERT INTO observations (text, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?)
`).run(
  'observacao teste 1 - conteudo unico xyz',
  '2026-08-01T10:00:00Z',
  'hash-unico-1',
  Math.floor(new Date('2026-08-01').getTime() / 1000)
);

db.prepare(`
  INSERT INTO observations (text, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?)
`).run(
  'observacao teste 2 - conteudo unico abc',
  '2026-08-02T10:00:00Z',
  'hash-unico-2',
  Math.floor(new Date('2026-08-02').getTime() / 1000)
);

db.prepare(`
  INSERT INTO observations (text, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?)
`).run(
  'observacao teste 3 - conteudo unico 123',
  '2026-08-03T10:00:00Z',
  'hash-unico-3',
  Math.floor(new Date('2026-08-03').getTime() / 1000)
);

db.close();
console.log('origem sintética criada com 3 observações');
SETUP_ORIGEM

ok=0; falhou=0

esperado() { # nome, exit esperado, comando...
  local nome="$1" esp="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -6; fi
}

contem() { # nome, agulha, comando...
  local nome="$1" txt="$2"; shift 2
  if "$@" 2>&1 | grep -q -- "$txt"; then ok=$((ok+1)); echo "  ok   $nome"
  else falhou=$((falhou+1)); echo "  FALHA $nome: nao achei '$txt'"; fi
}

echo "== 1. inicializar banco de destino com schema =="
esperado "memoria.cjs iniciar" 0 node "$SRC/scripts/memoria.cjs" iniciar
if [ -f "$RFM_ROOT/rainforest.db" ]; then
  ok=$((ok+1)); echo "  ok   banco em $RFM_ROOT/rainforest.db"
else
  falhou=$((falhou+1)); echo "  FALHA banco não criado"
fi

echo
echo "== 2. importar 3 observações num banco vazio =="
saida_imp=$(node "$SRC/scripts/importar-claude-mem.cjs" 2>&1); got=$?
if [ "$got" = "0" ]; then ok=$((ok+1)); echo "  ok   primeira importação (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA primeira importação: exit $got"; fi

if echo "$saida_imp" | grep -q "importadas: 3"; then ok=$((ok+1)); echo "  ok   relata importadas: 3"
else falhou=$((falhou+1)); echo "  FALHA relata importadas: 3"; fi

echo
echo "== 3. reimportar sem novidade insere 0 =="
saida_imp2=$(node "$SRC/scripts/importar-claude-mem.cjs" 2>&1); got2=$?
if [ "$got2" = "0" ]; then ok=$((ok+1)); echo "  ok   segunda importação (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA segunda importação: exit $got2"; fi

if echo "$saida_imp2" | grep -q "importadas: 0"; then ok=$((ok+1)); echo "  ok   relata importadas: 0"
else falhou=$((falhou+1)); echo "  FALHA relata importadas: 0"; fi

echo
echo "== 4. origem ausente devolve exit 0 com mensagem =="
# Definir origem para um caminho que NÃO existe
export TESTADOR_ORIGEM_CLAUDE_MEM="/tmp/origem-que-nao-existe-12345.db"
saida_sem=$(node "$SRC/scripts/importar-claude-mem.cjs" 2>&1); got3=$?
if [ "$got3" = "0" ]; then ok=$((ok+1)); echo "  ok   sem origem (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA sem origem: exit $got3"; fi

if echo "$saida_sem" | grep -q "nenhuma origem encontrada"; then ok=$((ok+1)); echo "  ok   relata origem ausente"
else falhou=$((falhou+1)); echo "  FALHA relata origem ausente"; echo "$saida_sem" | head -3 | sed 's/^/         /'; fi

echo
echo "== 5. duas observações com texto idêntico, origem diferente =="
# Este é o achado 5 da revisão: origem é o verdadeiro discriminador
# (não conteúdo). Duas observações do mesmo texto de fontes diferentes
# devem AMBAS ser importadas, não descartar uma por "duplicada".

ORIGEM2="$CAIXA/origem-segunda.db"
export ORIGEM2

# Criar segunda origem com uma observação de texto idêntico à primeira origem
node <<SETUP_ORIGEM2
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(process.env.ORIGEM2);

db.exec(\`
  CREATE TABLE observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_session_id TEXT,
    project TEXT,
    text TEXT NOT NULL,
    type TEXT,
    title TEXT,
    subtitle TEXT,
    facts TEXT,
    narrative TEXT,
    concepts TEXT,
    files_read TEXT,
    files_modified TEXT,
    prompt_number INTEGER,
    created_at TEXT NOT NULL,
    created_at_epoch INTEGER,
    content_hash TEXT,
    agent_type TEXT
  );
\`);

// Observação com MESMO TEXTO que a primeira da origem anterior, mas origem diferente
db.prepare(\`
  INSERT INTO observations (text, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?)
\`).run(
  'observacao teste 1 - conteudo unico xyz',
  '2026-08-04T10:00:00Z',
  'hash-diferente-99',
  Math.floor(new Date('2026-08-04').getTime() / 1000)
);

db.close();
SETUP_ORIGEM2

# Importar da segunda origem
export TESTADOR_ORIGEM_CLAUDE_MEM="$ORIGEM2"
saida_imp3=$(node "$SRC/scripts/importar-claude-mem.cjs" 2>&1); got3=$?
if [ "$got3" = "0" ]; then ok=$((ok+1)); echo "  ok   importação de segunda origem (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA importação de segunda origem: exit $got3"; fi

if echo "$saida_imp3" | grep -q "importadas: 1"; then ok=$((ok+1)); echo "  ok   segunda origem importou 1 observação (não descartada por texto idêntico)"
else falhou=$((falhou+1)); echo "  FALHA segunda origem deveria importar 1, não descartá-la"; echo "$saida_imp3" | sed 's/^/         /'; fi

# Verificar que agora temos 4 observações no total (3 da primeira + 1 da segunda)
CONTA=$(node <<'CONTA_FINAL'
const { abrirBanco } = require('./scripts/memoria.cjs');
const db = abrirBanco(process.env.RFM_ROOT + '/rainforest.db');
const stmt = db.prepare('SELECT COUNT(*) as cnt FROM observacoes');
const rows = stmt.all();
console.log(rows[0].cnt);
db.close();
CONTA_FINAL
)

if [ "$CONTA" = "4" ]; then ok=$((ok+1)); echo "  ok   total de 4 observações (3 + 1), não descartada"
else falhou=$((falhou+1)); echo "  FALHA total deveria ser 4, mas é $CONTA"; fi

echo
echo "== 6. Tarefa 2 — projeto é lido e normalizado da origem =="
# Criar terceira origem com 3 observações de projetos distintos (um deles com caminho pai/filho)
ORIGEM3="$CAIXA/origem-terceira.db"
export ORIGEM3

node <<SETUP_ORIGEM3
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(process.env.ORIGEM3);

db.exec(\`
  CREATE TABLE observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_session_id TEXT,
    project TEXT,
    text TEXT NOT NULL,
    type TEXT,
    title TEXT,
    subtitle TEXT,
    facts TEXT,
    narrative TEXT,
    concepts TEXT,
    files_read TEXT,
    files_modified TEXT,
    prompt_number INTEGER,
    created_at TEXT NOT NULL,
    created_at_epoch INTEGER,
    content_hash TEXT,
    agent_type TEXT
  );
\`);

// 3 observações com projetos diferentes
db.prepare(\`
  INSERT INTO observations (text, project, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?, ?)
\`).run(
  'obs do projeto A',
  'projeto-a',
  '2026-08-10T10:00:00Z',
  'hash-proj-a-1',
  Math.floor(new Date('2026-08-10').getTime() / 1000)
);

db.prepare(\`
  INSERT INTO observations (text, project, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?, ?)
\`).run(
  'obs do projeto B',
  'projeto-b',
  '2026-08-11T10:00:00Z',
  'hash-proj-b-1',
  Math.floor(new Date('2026-08-11').getTime() / 1000)
);

// Projeto com caminho (deve ser normalizado para o último segmento)
db.prepare(\`
  INSERT INTO observations (text, project, created_at, content_hash, created_at_epoch)
  VALUES (?, ?, ?, ?, ?)
\`).run(
  'obs do projeto pai/filho',
  'inovacao/gestao-projetos-template',
  '2026-08-12T10:00:00Z',
  'hash-proj-c-1',
  Math.floor(new Date('2026-08-12').getTime() / 1000)
);

db.close();
SETUP_ORIGEM3

# Limpar banco destino e reimportar
rm -f "$RFM_ROOT/rainforest.db"
export RFM_ROOT="$CAIXA/rainforest-root-3"
mkdir -p "$RFM_ROOT"

# Inicializar novo banco
node "$SRC/scripts/memoria.cjs" iniciar >/dev/null 2>&1

# Importar da terceira origem
export TESTADOR_ORIGEM_CLAUDE_MEM="$ORIGEM3"
node "$SRC/scripts/importar-claude-mem.cjs" >/dev/null 2>&1
got=$?

if [ "$got" = "0" ]; then ok=$((ok+1)); echo "  ok   importação de origem com 3 projetos (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA importação de origem com 3 projetos: exit $got"; fi

# Verificar que os 3 projetos foram importados com seus nomes distintos
RESULTADO=$(node <<'QUERY_PROJETOS'
const { abrirBanco } = require('./scripts/memoria.cjs');
const db = abrirBanco(process.env.RFM_ROOT + '/rainforest.db');
const stmt = db.prepare('SELECT DISTINCT projeto FROM observacoes ORDER BY 1');
const rows = stmt.all();
db.close();
process.stdout.write(JSON.stringify(rows));
QUERY_PROJETOS
)

NUM_PROJETOS=$(echo "$RESULTADO" | node -e "const d = JSON.parse(require('fs').readFileSync(0, 'utf-8')); process.stdout.write(String(d.length))")

if [ "$NUM_PROJETOS" = "3" ]; then ok=$((ok+1)); echo "  ok   3 projetos distintos importados"
else falhou=$((falhou+1)); echo "  FALHA esperava 3 projetos, mas encontrou $NUM_PROJETOS"; echo "$RESULTADO" | sed 's/^/         /'; fi

# Verificar que o projeto com caminho foi normalizado para o último segmento
PROJETOS_JSON="$RESULTADO"
if echo "$PROJETOS_JSON" | grep -q 'gestao-projetos-template' && ! echo "$PROJETOS_JSON" | grep -q 'inovacao'; then
  ok=$((ok+1)); echo "  ok   projeto pai/filho normalizado para 'gestao-projetos-template'"
else
  falhou=$((falhou+1)); echo "  FALHA projeto não foi normalizado corretamente"
  echo "         Projetos encontrados:" | sed 's/^/         /'
  echo "$PROJETOS_JSON" | sed 's/^/         /'
fi

echo
echo "== 7. origem FIEL: text vazio, conteudo em title/subtitle =="
# Esta seção existe porque as fixtures acima mentem sobre a origem real. Elas
# preenchem `text`, e na base de verdade — medida em 2026-08-20 sobre 10.092
# observações — `text` está VAZIO em TODAS. O conteúdo mora em `title` (10.092
# preenchidos) e `subtitle` (9.848). Com a fixture infiel, o importador que lia
# só `text` passava em tudo e importava 10.092 linhas em branco. Fixture que não
# reproduz o preenchimento da origem não testa importação, testa a si mesma.
ORIGEM_FIEL="$(novo_sandbox)/fiel.db"
ORIGEM="$ORIGEM_FIEL" node --no-warnings <<'FIXTURE_FIEL'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.ORIGEM);
db.exec(`CREATE TABLE observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, memory_session_id TEXT, project TEXT,
  text TEXT, type TEXT, title TEXT, subtitle TEXT, facts TEXT, narrative TEXT,
  created_at TEXT NOT NULL, created_at_epoch INTEGER, content_hash TEXT
);`);
// text = '' (como na origem real), conteudo em title + subtitle
db.prepare(`INSERT INTO observations (text, title, subtitle, project, created_at, content_hash)
  VALUES ('', ?, ?, 'proj-fiel', '2026-08-20T05:00:00Z', ?)`)
  .run('Titulo que carrega o conteudo', 'Subtitulo com o detalhe', 'hash-fiel-1');
db.close();
FIXTURE_FIEL

CAIXA_FIEL="$(novo_sandbox)"
TESTADOR_ORIGEM_CLAUDE_MEM="$ORIGEM_FIEL" RFM_ROOT="$CAIXA_FIEL" node "$SRC/scripts/importar-claude-mem.cjs" > /dev/null 2>&1
# O `cd` é necessário: caminho POSIX embutido em `node -e` NÃO passa pela
# conversão do MSYS (ela só vale para argumento e variável de ambiente), e o
# require estoura. Com o cd, o require é relativo e não tem caminho no texto.
CONTEUDO_FIEL=$(cd "$SRC" && RFM_ROOT="$CAIXA_FIEL" node --no-warnings -e "
const { abrirBancoSomenteLeitura } = require('./scripts/memoria.cjs');
const db = abrirBancoSomenteLeitura(process.env.RFM_ROOT + '/rainforest.db');
if (!db) { process.stdout.write('SEM-BANCO'); process.exit(0); }
const r = db.prepare('SELECT conteudo FROM observacoes').get();
db.close();
process.stdout.write(r ? JSON.stringify(r.conteudo) : 'SEM-LINHA');
")

if echo "$CONTEUDO_FIEL" | grep -q "Titulo que carrega o conteudo" && echo "$CONTEUDO_FIEL" | grep -q "Subtitulo com o detalhe"; then
  ok=$((ok+1)); echo "  ok   conteudo veio de title + subtitle quando text esta vazio"
else
  falhou=$((falhou+1)); echo "  FALHA conteudo importado nao tem title/subtitle: $CONTEUDO_FIEL"
fi


echo
echo "-- abrirBancoSomenteLeitura abre em somente-leitura DE VERDADE --"
# O defeito que esta secao existe para pegar (2026-08-25): a funcao passava
# `{ readonly: true }` (minusculo) para o node:sqlite, que IGNORA opcao desconhecida
# em silencio e abre o banco em leitura E escrita. O nome certo e `readOnly`.
#
# Por que nenhum teste pegava: o `PRAGMA query_only = ON` logo abaixo barra escrita
# de SQL nos DOIS casos, entao qualquer teste de INSERT passa verde com o bug de pe.
# A diferenca so aparece quando se desliga o query_only — e ela e' real, porque o que
# o query_only NAO barra e' o checkpoint de WAL no close(). Foi assim que uma auditoria
# que so queria CONTAR linhas do claude-mem.db absorveu o WAL de 4 MB do banco que
# estava auditando.
#
# A assercao, portanto, e' a que distingue: com query_only DESLIGADO, escrever tem que
# continuar impossivel. Se alguem devolver o `readonly` minusculo, este teste cai.

BANCO_RO="$CAIXA/somente-leitura.db"
export BANCO_RO
node <<'SETUP_RO'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.BANCO_RO);
db.exec('CREATE TABLE t (x INTEGER)');
db.exec('INSERT INTO t VALUES (1)');
db.close();
SETUP_RO

RESULTADO_RO="$(BANCO_RO="$BANCO_RO" SRC="$SRC" node -e "
const { abrirBancoSomenteLeitura } = require(process.env.SRC + '/scripts/memoria.cjs');
const c = abrirBancoSomenteLeitura(process.env.BANCO_RO);
if (!c) { process.stdout.write('NAO-ABRIU'); process.exit(0); }
let comPragma, semPragma;
try { c.exec('INSERT INTO t VALUES (2)'); comPragma = 'ESCREVEU'; } catch { comPragma = 'bloqueou'; }
try { c.exec('PRAGMA query_only = OFF; INSERT INTO t VALUES (3)'); semPragma = 'ESCREVEU'; } catch { semPragma = 'bloqueou'; }
c.close();
process.stdout.write(comPragma + '/' + semPragma);
" 2>/dev/null)"

case "$RESULTADO_RO" in
  bloqueou/bloqueou)
    ok=$((ok+1)); echo "  ok   escrita bloqueada COM e SEM o query_only (o modo do arquivo e' que segura)" ;;
  bloqueou/ESCREVEU)
    falhou=$((falhou+1))
    echo "  FALHA so o query_only segurava — o banco abriu em leitura E escrita."
    echo "        E o sintoma exato de \`{ readonly: true }\` no lugar de \`{ readOnly: true }\`:"
    echo "        opcao desconhecida e ignorada calada pelo node:sqlite." ;;
  NAO-ABRIU)
    falhou=$((falhou+1)); echo "  FALHA abrirBancoSomenteLeitura devolveu null para banco valido" ;;
  *)
    falhou=$((falhou+1)); echo "  FALHA resultado inesperado: '$RESULTADO_RO'" ;;
esac

# Segunda metade, e e' a que prova que a primeira nao passa por acidente: o arquivo
# nao pode mudar um byte por ter sido aberto e fechado.
BYTES_ANTES="$(wc -c < "$BANCO_RO")"
BANCO_RO="$BANCO_RO" SRC="$SRC" node -e "
const { abrirBancoSomenteLeitura } = require(process.env.SRC + '/scripts/memoria.cjs');
const c = abrirBancoSomenteLeitura(process.env.BANCO_RO);
if (c) { c.prepare('SELECT COUNT(*) c FROM t').get(); c.close(); }
" >/dev/null 2>&1
BYTES_DEPOIS="$(wc -c < "$BANCO_RO")"
if [ "$BYTES_ANTES" = "$BYTES_DEPOIS" ]; then
  ok=$((ok+1)); echo "  ok   abrir, ler e fechar nao alterou o arquivo ($BYTES_ANTES B)"
else
  falhou=$((falhou+1)); echo "  FALHA o arquivo mudou de $BYTES_ANTES para $BYTES_DEPOIS so por ter sido lido"
fi

echo "  -- SABOTAGEM: devolver o \`readonly\` minusculo e exigir que a assercao caia"
# O IRMAO VAI JUNTO: memoria.cjs faz require("../hooks/lib/raiz.cjs"), que resolve ao lado
# do arquivo COPIADO. Sem recriar a arvore, o mutante morre com MODULE_NOT_FOUND antes de
# rodar uma linha — e a bateria creditaria 'ok' por nao ter conseguido executar nada.
# Desde o #282 memoria.cjs tambem faz require("./lib/achar-executavel-claude.cjs").
# Desde a Tarefa 5 do plano memoria-reconciliacao-e-consolidacao (2026-09-16)
# memoria.cjs TAMBEM faz require("./lib/grupo-de-origem.cjs") no topo do
# arquivo (usado por cmdConsolidar) — sem copiar este irmao, o mutante morria
# de MODULE_NOT_FOUND igual aos outros dois, so que calado pelo `2>/dev/null`
# la embaixo: stdout vazio comparava igual a "" != "ESCREVEU" e a bateria
# reportava "mutacao sem efeito" sem nunca ter chegado a rodar a mutacao.
# Terceira vez da mesma classe: o plano memoria-sinal-de-utilidade (2026-09-23)
# acrescentou scripts/lib/utilidade.cjs, que por sua vez faz
# require("../../hooks/lib/memoria-sessao.cjs") — outro irmao que ficaria de
# fora se a lista continuasse copiando arquivo por arquivo. Em vez de caçar
# cada `require` novo do memoria.cjs (e do que ele importa) um a um pra
# sempre, a pasta `lib/` inteira (de scripts/ e de hooks/) e' copiada de uma
# vez: qualquer irmao novo, presente ou futuro, entra sem precisar editar
# esta lista de novo.
mkdir -p "$CAIXA/mut/scripts/lib" "$CAIXA/mut/hooks/lib"
MUT_MEMORIA="$CAIXA/mut/scripts/memoria-mut.cjs"
cp "$SRC/scripts/memoria.cjs" "$MUT_MEMORIA"
# caixa-sem: hooks/gate-matar-por-nome.cjs — require tardio de scripts/lib/skill-de-app.cjs, usado só ao conferir uma skill de app; esta bateria não confere skill
cp -r "$SRC/scripts/lib/." "$CAIXA/mut/scripts/lib/"
cp -r "$SRC/hooks/lib/." "$CAIXA/mut/hooks/lib/"
node -e '
const fs = require("fs");
const alvo = process.argv[1];
let t = fs.readFileSync(alvo, "utf8");
const achar = "new DatabaseSync(caminhoDb, { readOnly: true })";
const trocar = "new DatabaseSync(caminhoDb, { readonly: true })";
if (!t.includes(achar)) { console.error("ANCORA NAO BATE"); process.exit(1); }
fs.writeFileSync(alvo, t.replace(achar, trocar));
' "$MUT_MEMORIA"
EXIT_SABOTA_RO=$?
if [ "$EXIT_SABOTA_RO" != "0" ]; then
  falhou=$((falhou+1)); echo "  FALHA ANCORA NAO BATE — a copia intocada nao prova nada"
else
  MUT_RESULTADO="$(BANCO_RO="$BANCO_RO" MUT="$MUT_MEMORIA" node -e "
const { abrirBancoSomenteLeitura } = require(process.env.MUT);
const c = abrirBancoSomenteLeitura(process.env.BANCO_RO);
if (!c) { process.stdout.write('NAO-ABRIU'); process.exit(0); }
let r;
try { c.exec('PRAGMA query_only = OFF; INSERT INTO t VALUES (99)'); r = 'ESCREVEU'; } catch { r = 'bloqueou'; }
c.close();
process.stdout.write(r);
" 2>/dev/null)"
  echo "  (mutante com \`readonly\` minusculo: $MUT_RESULTADO)"
  if [ "$MUT_RESULTADO" = "ESCREVEU" ]; then
    ok=$((ok+1)); echo "  ok   mutacao expos que a assercao mede o MODO do arquivo, nao o query_only"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — voltar o nome errado da opcao nao mudou nada"
  fi
fi
rm -rf "$CAIXA/mut"

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
