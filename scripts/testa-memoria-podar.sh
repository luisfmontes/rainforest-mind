#!/bin/bash
# Bateria de testes do comando podar em scripts/memoria.cjs
# Uso: bash scripts/testa-memoria-podar.sh
#
# O que esta bateria prova, nesta ordem:
#   1. --seco conta o que sairia e não muda o banco (hash igual antes e depois)
#   2. trava da manutenção viva recusa, trava ilegível recusa, trava morta segue
#   3. a poda move a substituída livre, o resumo invalidado e o uso ligado a eles
#   4. substituída presa a resumo vivo fica; FTS não acha a movida; integrity ok
#   5. uma segunda poda move zero e sai 0
#
# Hermética: caixa criada com mktemp -d, RFM_ROOT apontando para ela e trap de
# limpeza. Nunca toca ~/.rainforest nem a árvore do repositório.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SANDBOXES=()
PIDS_VIVOS=()
novo_sandbox() { local tmpdir; tmpdir=$(mktemp -d); SANDBOXES+=("$tmpdir"); echo "$tmpdir"; }
cleanup() {
  for pid in "${PIDS_VIVOS[@]}"; do
    node -e "try { process.kill(Number(process.argv[1])); } catch (e) {}" "$pid"
  done
  for dir in "${SANDBOXES[@]}"; do rm -rf "$dir" 2>/dev/null || true; done
}
trap cleanup EXIT

CAIXA="$(novo_sandbox)"
export RFM_ROOT="$CAIXA"
MEMORIA="node $SRC/scripts/memoria.cjs"
DB="$CAIXA/rainforest.db"
ARQ="$CAIXA/rainforest-arquivo.db"
HOJE=$(date +%Y-%m-%d)
TRAVA="$CAIXA/manutencao-$HOJE.lock"
ONTEM=$(node -e "const d = new Date(); d.setDate(d.getDate() - 1); console.log(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))")
TRAVA_ONTEM="$CAIXA/manutencao-$ONTEM.lock"

ok=0; falhou=0

caso() { # nome, codigo de saida (0 = ok)
  if [ "$2" = 0 ]; then ok=$((ok+1)); echo "  ok   $1"
  else falhou=$((falhou+1)); echo "  FALHA $1"; fi
}

esperado() { # nome, exit esperado, comando...
  local nome="$1" esp="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -8; fi
}

recusa() { # nome, trecho da mensagem, comando...
  local nome="$1" txt="$2"; shift 2
  local saida; saida=$("$@" 2>&1); local got=$?
  if [ "$got" != 0 ] && printf '%s\n' "$saida" | grep -q -- "$txt"; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: exit $got, esperava recusa com '$txt'"; echo "$saida" | sed 's/^/         /' | head -5; fi
}

linha() { # nome, linha exata, comando...
  local nome="$1" txt="$2"; shift 2
  local saida; saida=$("$@" 2>&1)
  if printf '%s\n' "$saida" | grep -qxF -- "$txt"; then ok=$((ok+1)); echo "  ok   $nome"
  else falhou=$((falhou+1)); echo "  FALHA $nome: nao achei a linha '$txt'"; echo "$saida" | sed 's/^/         /' | head -8; fi
}

n() { # caminho do banco, SQL que devolve a coluna n -> numero
  node -e "const { DatabaseSync } = require('node:sqlite'); const c = new DatabaseSync(process.argv[1]); console.log(c.prepare(process.argv[2]).get().n); c.close();" "$1" "$2"
}

hash() { # caminho do arquivo -> sha256
  node -e "console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))" "$1"
}

escreve_trava() { # conteudo da trava do dia
  node -e "require('fs').writeFileSync(process.argv[1], process.argv[2])" "$TRAVA" "$1"
}

escreve_trava_ontem() { # conteudo da trava de ontem
  node -e "require('fs').writeFileSync(process.argv[1], process.argv[2])" "$TRAVA_ONTEM" "$1"
}

echo "== 0. semear banco de caixa =="
esperado "iniciar" 0 $MEMORIA iniciar
DB_ALVO="$DB" node - <<'JS'
const { DatabaseSync } = require('node:sqlite');
const c = new DatabaseSync(process.env.DB_ALVO);
c.exec(`
INSERT INTO observacoes (id, projeto, conteudo, criada_em, origem, consolidada_em, substituida_por) VALUES
 (1, 'p1', 'conteudo livre zzmovida', '2026-01-01', 'o1', NULL, 2),
 (2, 'p1', 'conteudo substituta', '2026-01-02', 'o2', NULL, NULL),
 (3, 'p2', 'conteudo presa zzfica', '2026-01-03', 'o3', '2026-02-01T10:00', 2),
 (4, 'p2', 'conteudo substituta p2', '2026-01-04', 'o4', NULL, NULL);
INSERT INTO resumos (id, projeto, titulo, conteudo, criada_em, invalidado_em) VALUES
 (1, 'p2', 'vivo', 'resumo vivo', '2026-02-01T10:00', NULL),
 (2, 'p3', 'morto', 'resumo morto', '2026-01-10', '2026-01-20');
INSERT INTO uso_memoria (origem, ref_id, sessao, servida, nota, pontuada_em, canal, posicao) VALUES
 ('observacao', 1, 's1', 0, NULL, '2026-01-05', 'abertura', NULL),
 ('observacao', 3, 's1', 1, NULL, '2026-01-05', 'abertura', NULL),
 ('resumo', 2, 's1', 0, NULL, '2026-01-05', 'abertura', NULL),
 ('observacao', 2, 's2', 1, NULL, '2026-01-05', 'abertura', NULL),
 ('resumo', 1, 's2', 1, NULL, '2026-01-05', 'abertura', NULL);
`);
c.close();
JS

echo
echo "== 1. --seco conta e não muda o banco =="
H1=$(hash "$DB")
esperado "podar --seco sai 0" 0 $MEMORIA podar --seco
linha "seco conta observacoes: 1" "observacoes: 1" $MEMORIA podar --seco
linha "seco conta resumos: 1" "resumos: 1" $MEMORIA podar --seco
linha "seco conta uso_memoria: 2" "uso_memoria: 2" $MEMORIA podar --seco
H2=$(hash "$DB")
caso "seco não muda hash" "$([ "$H1" = "$H2" ]; echo $?)"

echo
echo "== 2. trava da manutenção (D9) =="
PIDARQ="$CAIXA/pid-vivo.txt"
node -e "require('fs').writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => {}, 120000);" "$PIDARQ" &
PIDS_VIVOS+=("$!")
for i in $(seq 1 50); do [ -s "$PIDARQ" ] && break; sleep 0.1; done
PID_VIVO=$(cat "$PIDARQ")
PIDS_VIVOS+=("$PID_VIVO")
escreve_trava "$PID_VIVO"
recusa "trava viva recusa" "manuten" $MEMORIA podar
H3=$(hash "$DB")
caso "trava viva não toca o banco" "$([ "$H1" = "$H3" ]; echo $?)"
escreve_trava "abc"
recusa "trava ilegível recusa" "trava da manuten" $MEMORIA podar
H4=$(hash "$DB")
caso "trava ilegível não toca o banco" "$([ "$H1" = "$H4" ]; echo $?)"
escreve_trava ""
recusa "trava vazia recusa" "trava da manuten" $MEMORIA podar
H5=$(hash "$DB")
caso "trava vazia não toca o banco" "$([ "$H1" = "$H5" ]; echo $?)"
escreve_trava "999999"
escreve_trava_ontem "$PID_VIVO"
recusa "trava de ontem viva recusa" "de ontem" $MEMORIA podar
H6=$(hash "$DB")
caso "trava de ontem viva não toca o banco" "$([ "$H1" = "$H6" ]; echo $?)"
rm -f "$TRAVA_ONTEM"
esperado "trava morta segue (PID 999999)" 0 $MEMORIA podar

echo
echo "== 3. poda move o que deve =="
caso "substituida livre sai do vivo" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 0 ]; echo $?)"
caso "substituida livre chega ao arquivo" "$([ "$(n "$ARQ" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 1 ]; echo $?)"
caso "substituida presa a resumo vivo fica" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 3')" = 1 ]; echo $?)"
caso "resumo invalidado sai" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM resumos WHERE id = 2')" = 0 ] && [ "$(n "$ARQ" 'SELECT COUNT(*) AS n FROM resumos WHERE id = 2')" = 1 ]; echo $?)"
caso "uso acompanha (vivo 3, arquivo 2)" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM uso_memoria')" = 3 ] && [ "$(n "$ARQ" 'SELECT COUNT(*) AS n FROM uso_memoria')" = 2 ] && [ "$(n "$ARQ" "SELECT COUNT(*) AS n FROM uso_memoria WHERE origem = 'observacao' AND ref_id = 1")" = 1 ]; echo $?)"
caso "FTS não acha a movida" "$([ "$(n "$DB" "SELECT COUNT(*) AS n FROM observacoes_fts WHERE observacoes_fts MATCH 'zzmovida'")" = 0 ] && [ "$(n "$DB" "SELECT COUNT(*) AS n FROM observacoes_fts WHERE observacoes_fts MATCH 'zzfica'")" = 1 ]; echo $?)"
caso "podar cria backup em .rainforest-backups/" "$([ -n "$(ls "$CAIXA"/.rainforest-backups/rainforest-*.db 2>/dev/null)" ]; echo $?)"
caso "integrity ok" "$(node -e "const { DatabaseSync } = require('node:sqlite'); const c = new DatabaseSync(process.argv[1]); const r = c.prepare('PRAGMA integrity_check').get().integrity_check; c.close(); process.exit(r === 'ok' ? 0 : 1);" "$DB"; echo $?)"

echo
echo "== 4. segunda poda move zero =="
esperado "segunda poda sai 0" 0 $MEMORIA podar
linha "segunda poda move zero" "movidas: observacoes 0, resumos 0, uso_memoria 0" $MEMORIA podar

echo
echo "== 5. restaurar pelo SQL do --help e podar de novo =="
# Roda as linhas de restauração do --help para a observação 1 (troca <raiz> e
# <id>), volta a substituí-la e poda: restaurar é mover de volta, então a poda
# não pode travar na cópia velha que ficaria no arquivo.
CAIXA_NODE=$(cygpath -m "$CAIXA" 2>/dev/null || echo "$CAIXA")
SQL_REST=$($MEMORIA podar --help | sed -n "/^ATTACH/,/^DETACH/p" | grep -v "^--" | grep -v "arq.resumos\|origem = .resumo." | grep -v "^INSERT INTO resumos" | sed "s|<raiz>|$CAIXA_NODE|; s|<id>|1|g")
DB_ALVO="$DB" SQL_REST="$SQL_REST" node -e "const { DatabaseSync } = require('node:sqlite'); const c = new DatabaseSync(process.env.DB_ALVO); c.exec(process.env.SQL_REST); c.exec('UPDATE observacoes SET substituida_por = 2 WHERE id = 1'); c.close();"
caso "restaurada voltou ao vivo e saiu do arquivo" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 1 ] && [ "$(n "$ARQ" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 0 ]; echo $?)"
esperado "poda depois de restaurar sai 0" 0 $MEMORIA podar
caso "restaurada re-substituída sai de novo" "$([ "$(n "$DB" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 0 ] && [ "$(n "$ARQ" 'SELECT COUNT(*) AS n FROM observacoes WHERE id = 1')" = 1 ]; echo $?)"

echo
echo "== extras de saída =="
esperado "podar --help sai 0" 0 $MEMORIA podar --help
linha "help traz o ATTACH de restauração" "ATTACH '<raiz>/rainforest-arquivo.db' AS arq;" $MEMORIA podar --help
linha "help: uso_memoria restaurado por origem observacao" "INSERT INTO uso_memoria SELECT * FROM arq.uso_memoria WHERE origem = 'observacao' AND ref_id = <id>;" $MEMORIA podar --help
linha "help: uso_memoria restaurado por origem resumo" "INSERT INTO uso_memoria SELECT * FROM arq.uso_memoria WHERE origem = 'resumo' AND ref_id = <id>;" $MEMORIA podar --help
linha "help: substituida_por volta a NULL" "UPDATE observacoes SET substituida_por = NULL WHERE id = <id>;  -- sem isso, o próximo podar move a linha de novo" $MEMORIA podar --help

echo
echo "placar: $ok ok, $falhou falha(s)"
if [ "$falhou" -eq 0 ]; then exit 0; fi
exit 1
