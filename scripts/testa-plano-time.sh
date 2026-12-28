#!/bin/bash
# Bateria de scripts/plano-time.cjs (D10 do design 2026-12-26-rainforest-conduz-protheus).
# O -plan.md do time sai do plano de maquina byte a byte igual ao exemplo do plano; quem
# edita o -plan.md a mao faz o conferir sair 2; o gerar nao apaga edicao que nao esta no git.
# Repositorio de mentira em mktemp -d, apagado por trap; CLAUDE_CONFIG_DIR, USERPROFILE e HOME
# apontam para dentro dela, e nenhum caso le a config real da maquina.
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
export CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR
ok=0; falhou=0
igual() { # rotulo, esperado, obtido
  if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava '$2', veio '$3')"; fi
}
rodar() { # argumentos do plano-time; saida em $saida, exit em $rc
  saida=$(node "$SRC/scripts/plano-time.cjs" "$@" 2>&1); rc=$?
}
novo_repo() { # raiz
  mkdir -p "$1" && (cd "$1" && git init -q && git config user.name teste && git config user.email teste && git config core.autocrlf false)
}
estado() { # raiz slug json
  mkdir -p "$1/docs/rainforest/estado"
  printf '%s' "$3" > "$1/docs/rainforest/estado/$2.json"
}
maquina() { # raiz slug (conteudo do plano de maquina na entrada)
  mkdir -p "$1/docs/rainforest/planos"; cat > "$1/docs/rainforest/planos/$2.md"
}
commit_tudo() { # raiz
  (cd "$1" && git add -A && git commit -q -m "base de teste")
}
editar() { # arquivo, expressao sed: troca o texto por um arquivo temporario da bateria
  sed "$2" "$1" > "$RAIZ_SB/editado.tmp" && cp "$RAIZ_SB/editado.tmp" "$1"
}
mtime() { stat -c %Y "$1"; }
cmp_ok() { cmp -s "$1" "$2"; echo $?; }
conta() { printf '%s' "$saida" | grep -c -e "$1"; }

S=2027-01-05-saldo-lote
CONDUZIDO='{"conducao":{"territorio":"territorio-a","pasta":"cliente-a","branch":"fluxo/saldo-lote","docs":"gates-v2","extensoes_exclusivas":[".prw",".prx",".tlpp",".ch"],"escritor":"protheus:protheus-implementer"}}'

# Plano de maquina do exemplo (linhas 347 a 370 do plano) e a saida dele (linhas 376 a 408).
R1="$RAIZ_SB/r1"; novo_repo "$R1"; estado "$R1" "$S" "$CONDUZIDO"
maquina "$R1" "$S" <<'PLANO'
# Plano: Saldo por lote

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Consulta de saldo por lote [tipo: implementar]
atende: D1
arquivos: `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: ADVPL, provado pelo harness
prova: `node harness/saldo.cjs`
pronto quando: com o produto P1 em dois lotes, a consulta devolve uma linha por lote — provado por `node harness/saldo.cjs`

### 2. Nota da rotina [tipo: docs]
atende: D2
arquivos: `cliente-a/docs/saldo.md`
depende de: 1
mutacao: n/a
  motivo: texto
pronto quando: a nota descreve os parâmetros da consulta
PLANO

ESPERADO="$RAIZ_SB/esperado-exemplo.md"
cat > "$ESPERADO" <<'ESPERADO_FIM'
# Plano: Saldo por lote

**Design:** `2027-01-05-saldo-lote-design.md`
**Módulo:** SIGAEST
**Data:** 2027-01-05
**Regressão:** consulta de saldo sem lote continua igual
**Branch:** `fluxo/saldo-lote`

## Tasks de Implementação

### T0 — Consulta de saldo por lote

- **Fontes:** `cliente-a/Fontes/SALDO.prw`
- **Depende de:** nenhuma
- **Pronto quando:** com o produto P1 em dois lotes, a consulta devolve uma linha por lote

### T1 — Nota da rotina

- **Fontes:** `cliente-a/docs/saldo.md`
- **Depende de:** T0
- **Pronto quando:** a nota descreve os parâmetros da consulta

## Tasks de Qualidade e Deploy

| # | Task | Executor | Bloqueada por | Critério |
|---|---|---|---|---|
| T2 | Lint | máquina | T1 | `advpls appre` sai 0 nos fontes |
| T3 | Revisão do código ADVPL | agente de revisão do plugin | T2 | parecer sem pendência |
| T4 | Compilação | máquina | T3 | `advpls cli` sai 0 e o log foi lido |
| T5 | Revisão contra o design | revisor | T4 | veredito ok |
| T6 | Deploy no ambiente de teste | máquina | T5 | artefato conferido no ambiente |
| T7 | Teste de ponta a ponta com prints | máquina | T6 | nenhum passo sem print |
| T8 | Conferência final | dev | T7 | aprovado por quem pediu |
ESPERADO_FIM
ALVO1="$R1/cliente-a/docs/plans/$S-plan.md"

echo "== 1. exemplo do plano, byte a byte =="
rodar gerar --slug "$S" --raiz "$R1"
igual "gerar do exemplo: exit 0" "0" "$rc"
igual "gerar do exemplo: arquivo igual ao exemplo do plano, byte a byte" "0" "$(cmp_ok "$ESPERADO" "$ALVO1")"

echo "== 2. conferir e gerar de novo =="
rodar conferir --slug "$S" --raiz "$R1"
igual "conferir do arquivo gerado: exit 0" "0" "$rc"
touch -d yesterday "$ALVO1"; m1=$(mtime "$ALVO1")
rodar gerar --slug "$S" --raiz "$R1"
igual "gerar com arquivo igual: exit 0" "0" "$rc"
igual "gerar com arquivo igual: nao regrava (mtime igual)" "$m1" "$(mtime "$ALVO1")"
igual "gerar com arquivo igual: diz que nada foi regravado" "1" "$(conta 'nada regravado')"

echo "== 3. colega edita o -plan.md =="
editar "$ALVO1" 's/Nota da rotina/Nota editada pelo colega/'
rodar conferir --slug "$S" --raiz "$R1"
igual "colega editou o -plan.md: conferir sai 2" "2" "$rc"
igual "colega editou o -plan.md: aponta a primeira linha diferente (17)" "1" "$(conta 'a 17;')"
igual "colega editou o -plan.md: mostra a linha encontrada" "1" "$(conta 'Nota editada pelo colega')"
rodar gerar --slug "$S" --raiz "$R1"
igual "gerar sobre -plan.md editado pelo colega: exit 2" "2" "$rc"
igual "gerar recusa: diz que foi editado fora do gerador e pede --sobrescrever" "1" "$(conta 'editado fora do gerador')"
igual "gerar recusado nao apaga a edicao do colega" "1" "$(grep -c 'Nota editada pelo colega' "$ALVO1")"
commit_tudo "$R1"
rodar gerar --slug "$S" --raiz "$R1"
igual "gerar sobre -plan.md editado pelo colega e commitado: exit 2 (o hash manda, nao o git)" "2" "$rc"
igual "editado pelo colega e commitado: arquivo do colega segue intacto" "1" "$(cmp_ok "$ESPERADO" "$ALVO1")"
editar "$ALVO1" 's/Nota editada pelo colega/Nota de novo editada/'
rodar gerar --slug "$S" --raiz "$R1"
igual "gerar com alteracao nao commitada: exit 2" "2" "$rc"
igual "gerar com alteracao nao commitada: diz que foi editado e pede --sobrescrever" "1" "$(conta 'editado fora do gerador')"
rodar gerar --slug "$S" --raiz "$R1" --sobrescrever
igual "gerar --sobrescrever sobre a edicao: exit 0" "0" "$rc"
igual "--sobrescrever: arquivo volta ao gerado" "0" "$(cmp_ok "$ESPERADO" "$ALVO1")"

echo "== 3b. guarda por hash do gerado: plano de maquina mudou, registro sem hash, campos preservados =="
R3b="$RAIZ_SB/r3b"; novo_repo "$R3b"; estado "$R3b" "$S" "$CONDUZIDO"
mkdir -p "$R3b/docs/rainforest/planos"; cp "$R1/docs/rainforest/planos/$S.md" "$R3b/docs/rainforest/planos/$S.md"
A3b="$R3b/cliente-a/docs/plans/$S-plan.md"; REG3b="$R3b/docs/rainforest/conducao/$S.json"
rodar gerar --slug "$S" --raiz "$R3b"
igual "3b gerar inicial: exit 0" "0" "$rc"
igual "3b gerar inicial guarda o hash do gerado no registro" "1" "$(grep -c '"plano_gerado"' "$REG3b")"
editar "$R3b/docs/rainforest/planos/$S.md" 's/Nota da rotina/Nota regerada/'
rodar gerar --slug "$S" --raiz "$R3b"
igual "3b plano de maquina mudou e o disco e o ultimo gerado: regrava, exit 0" "0" "$rc"
igual "3b regerado traz a mudanca do plano de maquina" "1" "$(grep -c 'Nota regerada' "$A3b")"
editar "$A3b" 's/Nota regerada/Nota do colega/'
rm -f "$REG3b"
rodar gerar --slug "$S" --raiz "$R3b"
igual "3b arquivo editado e registro sem hash: exit 2" "2" "$rc"
igual "3b registro sem hash: a recusa traz --sobrescrever" "1" "$(conta '--sobrescrever')"
igual "3b registro sem hash: arquivo do colega intacto" "1" "$(grep -c 'Nota do colega' "$A3b")"
printf '%s' '{"aprovacoes":[{"gate":"design"}]}' > "$REG3b"
rodar gerar --slug "$S" --raiz "$R3b" --sobrescrever
igual "3b --sobrescrever regrava: exit 0" "0" "$rc"
igual "3b --sobrescrever preserva aprovacoes do registro" "1" "$(grep -c '"aprovacoes"' "$REG3b")"
HASH3b="$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1],"utf8"),"utf8").digest("hex"))' "$A3b")"
igual "3b o hash guardado e o sha256 do gerado gravado" "1" "$(grep -c "\"plano_gerado\": \"$HASH3b\"" "$REG3b")"
rm -f "$REG3b"
rodar gerar --slug "$S" --raiz "$R3b"
igual "3b arquivo igual ao gerado sem registro: nada regravado, exit 0" "1" "$(conta 'nada regravado')"
igual "3b arquivo igual sem registro: guarda o hash que faltava" "1" "$(grep -c '"plano_gerado"' "$REG3b")"

echo "== 4. -plan.md em CRLF, sem edicao =="
R2="$RAIZ_SB/r2"; novo_repo "$R2"; estado "$R2" "$S" "$CONDUZIDO"
maquina "$R2" "$S" < "$R1/docs/rainforest/planos/$S.md"
ALVO2="$R2/cliente-a/docs/plans/$S-plan.md"; mkdir -p "$(dirname "$ALVO2")"
sed 's/$/\r/' "$ESPERADO" > "$ALVO2"
rodar conferir --slug "$S" --raiz "$R2"
igual "-plan.md em CRLF sem edicao: conferir exit 0" "0" "$rc"

echo "== 5. ausencias e recusas de estado =="
R3="$RAIZ_SB/r3"; novo_repo "$R3"; estado "$R3" "$S" "$CONDUZIDO"
rodar conferir --slug "$S" --raiz "$R3"
igual "plano de maquina ausente no conferir: exit 3" "3" "$rc"
rodar gerar --slug "$S" --raiz "$R3"
igual "plano de maquina ausente no gerar: exit 3" "3" "$rc"
R4="$RAIZ_SB/r4"; novo_repo "$R4"; estado "$R4" "$S" "$CONDUZIDO"
maquina "$R4" "$S" < "$R1/docs/rainforest/planos/$S.md"
rodar conferir --slug "$S" --raiz "$R4"
igual "-plan.md ausente: conferir exit 2" "2" "$rc"
igual "-plan.md ausente: manda rodar gerar" "1" "$(conta 'gerar --slug')"
R5="$RAIZ_SB/r5"; novo_repo "$R5"; estado "$R5" "$S" '{"slug":"x"}'
maquina "$R5" "$S" < "$R1/docs/rainforest/planos/$S.md"
rodar gerar --slug "$S" --raiz "$R5"
igual "estado sem conducao: gerar exit 2" "2" "$rc"
igual "estado sem conducao: diz que nao e conduzido" "1" "$(conta 'nao e conduzido')"
rodar conferir --slug "$S" --raiz "$R5"
igual "estado sem conducao: conferir exit 2" "2" "$rc"
R5B="$RAIZ_SB/r5b"; novo_repo "$R5B"; maquina "$R5B" "$S" < "$R1/docs/rainforest/planos/$S.md"
rodar gerar --slug "$S" --raiz "$R5B"
igual "estado ausente: gerar exit 2" "2" "$rc"

echo "== 6. dependencias e gates sem ADVPL =="
R7="$RAIZ_SB/r7"; novo_repo "$R7"; estado "$R7" "$S" "$CONDUZIDO"
maquina "$R7" "$S" <<'PLANO'
# Plano: Quatro tarefas

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: nada muda

## Tarefas

### 1. Primeira [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
pronto quando: a nota A existe

### 2. Segunda [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/b.md`
depende de: 1
mutacao: n/a
  motivo: texto
pronto quando: a nota B existe

### 3. Terceira [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/c.md`
depende de: 1, 2
mutacao: n/a
  motivo: texto
pronto quando: a nota C existe

### 4. Quarta [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/d.md`
depende de: 1, 3
mutacao: n/a
  motivo: texto
pronto quando: a nota D existe
PLANO
rodar gerar --slug "$S" --raiz "$R7"
igual "quatro tarefas: gerar exit 0" "0" "$rc"
A7="$R7/cliente-a/docs/plans/$S-plan.md"
igual "depende de: 1, 3 vira T0, T2" "1" "$(grep -c '^- \*\*Depende de:\*\* T0, T2$' "$A7")"
igual "depende de: 1, 2 vira T0, T1" "1" "$(grep -c '^- \*\*Depende de:\*\* T0, T1$' "$A7")"
igual "sem ADVPL: nenhuma linha de lint" "0" "$(grep -c 'Lint' "$A7")"
igual "sem ADVPL: nenhuma linha de advpls" "0" "$(grep -c 'advpls' "$A7")"
igual "sem ADVPL: quatro linhas de qualidade" "4" "$(grep -c '^| T' "$A7")"
igual "sem ADVPL: numeracao segue depois da ultima T de implementacao" "1" "$(grep -cF '| T4 | Revisão contra o design | revisor | T3 | veredito ok |' "$A7")"
igual "sem ADVPL: Conferencia final bloqueada por T6" "1" "$(grep -cF '| T7 | Conferência final | dev | T6 | aprovado por quem pediu |' "$A7")"

R8="$RAIZ_SB/r8"; novo_repo "$R8"; estado "$R8" "$S" '{"conducao":{"territorio":"territorio-a","pasta":"","branch":"fluxo/saldo-lote","docs":"gates-v2","extensoes_exclusivas":[".prw"],"escritor":"protheus:protheus-implementer"}}'
maquina "$R8" "$S" <<'PLANO'
# Plano: Fonte maiusculo

Design: `docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: nada muda

## Tarefas

### 1. Fonte em maiusculo [tipo: implementar]
atende: D1
arquivos: `Fontes/SALDO.PRW`
depende de: nenhuma
mutacao: n/a
  motivo: ADVPL
prova: `node harness/saldo.cjs`
pronto quando: a consulta devolve uma linha por lote
PLANO
rodar gerar --slug "$S" --raiz "$R8"
igual "extensao maiuscula (SALDO.PRW) conta como ADVPL: exit 0" "0" "$rc"
A8="$R8/docs/plans/$S-plan.md"
igual "extensao maiuscula: sete linhas de qualidade, com lint" "7" "$(grep -c '^| T' "$A8")"
igual "extensao maiuscula: Lint bloqueada pela T0" "1" "$(grep -cF '| T1 | Lint | máquina | T0 | `advpls appre` sai 0 nos fontes |' "$A8")"
igual "pasta vazia: plano na raiz docs/plans" "1" "$(grep -c '^\*\*Branch:\*\* `fluxo/saldo-lote`$' "$A8")"

echo "== 7. campos internos e texto de prosa nao vazam =="
R9="$RAIZ_SB/r9"; novo_repo "$R9"; estado "$R9" "$S" "$CONDUZIDO"
maquina "$R9" "$S" <<'PLANO'
# Plano: Campos internos

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: regressao fixa

## Tarefas

### 1. Tarefa com campos internos [tipo: implementar]
atende: D1
arquivos: `docs/rainforest/rastro-interno.md`, `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: TOKEN-MUT-XPTO
busca:
- repo | TOKEN-BUSCA-XPTO
desfecho: TOKEN-DESF-XPTO
prova: `TOKEN-PROVA-XPTO`
pronto quando: primeira parte do criterio
segunda parte do criterio — provado por `TOKEN-PROVA-XPTO`
PLANO
rodar gerar --slug "$S" --raiz "$R9"
igual "campos internos: gerar exit 0" "0" "$rc"
A9="$R9/cliente-a/docs/plans/$S-plan.md"
igual "campos internos: nenhum token interno na saida" "0" "$(grep -c 'XPTO' "$A9")"
igual "campos internos: nenhum caminho de docs/rainforest na saida" "0" "$(grep -c 'docs/rainforest' "$A9")"
igual "campos internos: trecho ' — provado' fora do criterio" "0" "$(grep -c ' — provado' "$A9")"
igual "criterio em varias linhas vira uma" "1" "$(grep -c '^- \*\*Pronto quando:\*\* primeira parte do criterio segunda parte do criterio$' "$A9")"
igual "arquivo de docs/rainforest sai de Fontes" "1" "$(grep -c '^- \*\*Fontes:\*\* `cliente-a/Fontes/SALDO.prw`$' "$A9")"

echo "== 8. cabecalho: so antes do primeiro ##, fora de cerca =="
RA="$RAIZ_SB/ra"; novo_repo "$RA"; estado "$RA" "$S" "$CONDUZIDO"
maquina "$RA" "$S" <<'PLANO'
# Plano: Saldo por lote

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Tarefa [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
pronto quando: a nota existe
PLANO
rodar gerar --slug "$S" --raiz "$RA"
igual "sem Módulo: exit 2" "2" "$rc"
igual "sem Módulo: a mensagem nomeia Módulo" "1" "$(conta 'Módulo')"

RB="$RAIZ_SB/rb"; novo_repo "$RB"; estado "$RB" "$S" "$CONDUZIDO"
maquina "$RB" "$S" <<'PLANO'
# Plano: Saldo por lote

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST

## Tarefas
Regressão: depois do primeiro cabecalho

### 1. Tarefa [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
pronto quando: a nota existe
PLANO
rodar gerar --slug "$S" --raiz "$RB"
igual "Regressão depois do ## nao conta: exit 2" "2" "$rc"
igual "Regressão depois do ## nao conta: a mensagem nomeia Regressão" "1" "$(conta 'Regressão')"

RC="$RAIZ_SB/rc2"; novo_repo "$RC"; estado "$RC" "$S" "$CONDUZIDO"
maquina "$RC" "$S" <<'PLANO'
# Plano: Saldo por lote

```
Módulo: FALSO
```

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Tarefa [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
pronto quando: a nota existe
PLANO
rodar gerar --slug "$S" --raiz "$RC"
igual "Módulo dentro de cerca nao vale: exit 0" "0" "$rc"
igual "Módulo dentro de cerca nao vale: sai o SIGAEST real" "1" "$(grep -c '^\*\*Módulo:\*\* SIGAEST$' "$RC/cliente-a/docs/plans/$S-plan.md")"
igual "Módulo dentro de cerca nao vale: FALSO fora da saida" "0" "$(grep -c 'FALSO' "$RC/cliente-a/docs/plans/$S-plan.md")"

echo "== 9. | e crase no texto nao quebram a tabela =="
RD="$RAIZ_SB/rd"; novo_repo "$RD"; estado "$RD" "$S" "$CONDUZIDO"
maquina "$RD" "$S" <<'PLANO'
# Plano: Saldo | lote `x`

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGA|EST `x`
Regressão: a | b `c`

## Tarefas

### 1. Consulta | saldo `lote` [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
pronto quando: a nota existe com | e `crase`
PLANO
rodar gerar --slug "$S" --raiz "$RD"
igual "| e crase: gerar exit 0" "0" "$rc"
AD="$RD/cliente-a/docs/plans/$S-plan.md"
igual "| e crase: todas as linhas da tabela tem cinco colunas" "0" "$(grep '^| T' "$AD" | awk -F'|' '{ if (NF != 7) bad++ } END { print bad+0 }')"
igual "| e crase: quatro linhas de qualidade" "4" "$(grep -c '^| T' "$AD")"
igual "| e crase: o nome da tarefa sai no titulo" "1" "$(grep -cF '### T0 — Consulta | saldo `lote`' "$AD")"

echo "== 10. pronto quando e data ausentes =="
RE="$RAIZ_SB/re"; novo_repo "$RE"; estado "$RE" "$S" "$CONDUZIDO"
maquina "$RE" "$S" <<'PLANO'
# Plano: Sem criterio

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: nada muda

## Tarefas

### 1. Tarefa sem criterio [tipo: docs]
atende: D1
arquivos: `cliente-a/docs/a.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto
PLANO
rodar gerar --slug "$S" --raiz "$RE"
igual "tarefa sem pronto quando: exit 2" "2" "$rc"
igual "tarefa sem pronto quando: a mensagem nomeia o campo" "1" "$(conta 'pronto quando')"

RF="$RAIZ_SB/rf"; novo_repo "$RF"; estado "$RF" saldo-sem-data "$CONDUZIDO"
maquina "$RF" saldo-sem-data < "$R1/docs/rainforest/planos/$S.md"
rodar gerar --slug saldo-sem-data --raiz "$RF"
igual "slug sem data: exit 2" "2" "$rc"
igual "slug sem data: a mensagem diz AAAA-MM-DD" "1" "$(conta 'AAAA-MM-DD')"

echo "== 11. pasta do time que e um link =="
liga() { # alvo, link: junction no Windows (sem privilegio), link simbolico nos outros
  node -e 'require("fs").symlinkSync(process.argv[1], process.argv[2], "junction")' "$1" "$2"
}
RG="$RAIZ_SB/rg"; novo_repo "$RG"; estado "$RG" "$S" "$CONDUZIDO"
maquina "$RG" "$S" < "$R1/docs/rainforest/planos/$S.md"
mkdir -p "$RAIZ_SB/fora" "$RG/cliente-a"; liga "$RAIZ_SB/fora" "$RG/cliente-a/docs"
rodar gerar --slug "$S" --raiz "$RG"
igual "pasta que resolve para fora do repositorio: exit 2" "2" "$rc"
igual "pasta que resolve para fora: diz o motivo" "1" "$(conta 'fora do repositorio')"
igual "pasta que resolve para fora: nada gravado la" "0" "$(find "$RAIZ_SB/fora" -type f | wc -l | tr -d ' ')"
RH="$RAIZ_SB/rh"; novo_repo "$RH"; estado "$RH" "$S" "$CONDUZIDO"
maquina "$RH" "$S" < "$R1/docs/rainforest/planos/$S.md"
mkdir -p "$RH/docs-do-cliente" "$RH/cliente-a"; liga "$RH/docs-do-cliente" "$RH/cliente-a/docs"
rodar gerar --slug "$S" --raiz "$RH"
igual "pasta que e link para dentro do repositorio: exit 0" "0" "$rc"

echo "== 13. criterio que tem #123, bloco de codigo e lista entra inteiro =="
R13="$RAIZ_SB/r13"; novo_repo "$R13"; estado "$R13" "$S" "$CONDUZIDO"
maquina "$R13" "$S" <<'PLANO'
# Plano: Criterio com varias linhas

Design: `cliente-a/docs/plans/2027-01-05-saldo-lote-design.md`
Módulo: SIGAEST
Regressão: regressao fixa

## Tarefas

### 1. Criterio com #123, bloco e lista [tipo: implementar]
atende: D1
arquivos: `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: fixture
pronto quando: a regra cobre o chamado
#123 corrige o caso do chamado
o bloco abaixo sai inteiro:
```
saldo.consulta(1)
```
depois do bloco

- item um
- item dois
prova: `CAMPO-DE-TESTE`

### 2. Tarefa seguinte [tipo: implementar]
atende: D2
arquivos: `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: fixture
pronto quando: a segunda tarefa existe

### 3. Tarefa terceira [tipo: implementar]
atende: D3
arquivos: `cliente-a/Fontes/SALDO.prw`
depende de: nenhuma
mutacao: n/a
  motivo: fixture
pronto quando: a terceira tarefa existe
PLANO
rodar gerar --slug "$S" --raiz "$R13"
igual "criterio longo: gerar exit 0" "0" "$rc"
A13="$R13/cliente-a/docs/plans/$S-plan.md"
igual "criterio com #123 numa linha de continuacao entra no criterio" "1" "$(grep -cF 'Pronto quando:** a regra cobre o chamado #123 corrige o caso do chamado' "$A13")"
igual "criterio com bloco de codigo: a linha de codigo entra" "1" "$(grep -cF 'Pronto quando:** a regra cobre o chamado #123 corrige o caso do chamado o bloco abaixo sai inteiro: ``` saldo.consulta(1) ```' "$A13")"
igual "criterio depois do bloco: o texto seguinte entra" "1" "$(grep -cF 'depois do bloco' "$A13")"
igual "lista depois de linha em branco: o segundo item entra" "1" "$(grep -cF 'item dois' "$A13")"
igual "lista depois de linha em branco: o primeiro item entra" "1" "$(grep -cF 'item um' "$A13")"
igual "criterio nao engole a tarefa seguinte: a tarefa seguinte tem a propria linha" "1" "$(grep -cF '### T1 — Tarefa seguinte' "$A13")"
igual "criterio nao engole a tarefa seguinte: a linha Pronto quando da T0 nao traz o titulo dela" "0" "$(grep -F 'Pronto quando' "$A13" | grep -c 'Tarefa seguinte')"
igual "criterio nao engole o campo depois da lista: prova: nao entra no criterio" "0" "$(grep -c 'CAMPO-DE-TESTE' "$A13")"
igual "criterio da tarefa 2, colado no cabecalho da 3, nao engole a 3" "0" "$(grep -F 'Pronto quando' "$A13" | grep -c 'Tarefa terceira')"
igual "a tarefa 3 existe com a propria linha de titulo" "1" "$(grep -cF '### T2 — Tarefa terceira' "$A13")"
rodar conferir --slug "$S" --raiz "$R13"
igual "conferir aceita o que gerar grava (criterio longo): exit 0" "0" "$rc"

echo "== 12. uso =="
rodar
igual "sem comando: exit 1" "1" "$rc"
rodar gerar
igual "gerar sem --slug: exit 1" "1" "$rc"
rodar xis --slug "$S"
igual "comando invalido: exit 1" "1" "$rc"

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
