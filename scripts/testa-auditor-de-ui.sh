#!/usr/bin/env bash
# Bateria do agents/auditor-de-ui.md (design 2026-12-18-auditor-de-ui, #825).
# Confere o contrato do agente: só aponta (frontmatter sem escrita), régua de
# cinco categorias com fonte em cada regra, forma do achado, receita de captura
# com fonte carregada, créditos e o registro no manifesto.
set -u
cd "$(dirname "$0")/.." || exit 1

ok=0
falhou=0
tem()     { if echo "$2" | grep -qF -- "$3"; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava achar '$3')"; fi; }
passa()   { ok=$((ok+1)); echo "  ok   $1"; }
falha()   { falhou=$((falhou+1)); echo "  FALHA $1"; }

AG=agents/auditor-de-ui.md
if [ ! -f "$AG" ]; then echo "  FALHA $AG nao existe"; echo "ok: 0   falhou: 1"; exit 1; fi
T="$(cat "$AG")"
FM="$(sed -n '2,/^---$/{/^---$/!p}' "$AG")"

echo "1. frontmatter: sonnet, effort high, e so aponta"
tem "model sonnet" "$FM" "model: sonnet"
tem "effort high" "$FM" "effort: high"
DIS="$(echo "$FM" | sed -n 's/^disallowedTools: *//p')"
faltam=""
for f in Agent Write Edit MultiEdit NotebookEdit; do
  echo ",$(echo "$DIS" | tr -d ' ')," | grep -qF ",$f," || faltam="$faltam $f"
done
if [ -z "$faltam" ]; then passa "frontmatter proibe toda ferramenta de escrita"; else falha "frontmatter proibe toda ferramenta de escrita (faltam:$faltam)"; fi
DESC="$(echo "$FM" | sed -n 's/^description: *//p')"
if [ "${#DESC}" -le 300 ] && [ "${#DESC}" -gt 0 ]; then passa "description cabe em 300 caracteres (${#DESC})"; else falha "description com ${#DESC} caracteres (teto 300)"; fi
tem "description diz que nunca conserta" "$DESC" "nunca conserta"

echo "2. regua: cinco categorias, cada uma com pelo menos duas regras"
for c in "U1 — Acessibilidade" "U2 — Toque e interação" "U3 — Layout no celular" "U4 — Formulários e retorno" "U5 — Navegação"; do
  tem "categoria $c" "$T" "### $c"
  n="${c%% *}"
  qtd="$(grep -cE "^- \*\*${n}\.[0-9]+ " "$AG")"
  if [ "$qtd" -ge 2 ]; then passa "$n tem $qtd regras"; else falha "$n tem $qtd regra(s), minimo 2"; fi
done

echo "3. toda regra aponta a fonte com arquivo:linha"
sem_fonte="$(grep -E '^- \*\*U[0-9]+\.[0-9]+ ' "$AG" | grep -vE 'fonte: `(S1|UX|FL|M3):[0-9]+`' | sed 's/^- \*\*\([^ ]*\).*/\1/' | tr '\n' ' ')"
total="$(grep -cE '^- \*\*U[0-9]+\.[0-9]+ ' "$AG")"
if [ -z "$sem_fonte" ] && [ "$total" -gt 0 ]; then passa "as $total regras citam fonte com linha"; else falha "regras sem fonte com linha: $sem_fonte"; fi
for s in S1 UX FL M3; do tem "sigla $s declarada na tabela de fontes" "$T" "| \`$s\` |"; done

echo "4. forma do achado e severidade"
for campo in "tela " "arquivo:linha " "evidência " "medida " "severidade " "por quê "; do tem "achado tem o campo '$campo'" "$T" "$campo"; done
tem "evidencia CONFIRMADO|INFERIDO|LACUNA" "$T" "CONFIRMADO | INFERIDO | LACUNA"
tem "severidade alta|media|baixa" "$T" "alta | media | baixa"
tem "categoria fora de uso sai n/a, nao 0" "$T" "n/a"
tem "faixas do MD3 (passa 7+, aviso 4-6, falha 0-3)" "$T" "**passa** com 7 ou mais"

echo "5. receita de captura sem Playwright, com fonte carregada"
tem "captura em 390 de largura" "$T" "390x844"
tem "captura com matchesGoldenFile" "$T" "matchesGoldenFile"
tem "avisa da fonte Ahem" "$T" "Ahem"
tem "carrega as fontes por FontLoader" "$T" "FontLoader"
tem "o agente nao gera os prints" "$T" "Você não gera os prints"

echo "6. creditos"
tem "credito open-agent-hub" "$T" "guanyang/open-agent-hub"
tem "credito material-3-skill" "$T" "hamen/material-3-skill"
tem "licenca MIT citada" "$T" "MIT"

echo "7. manifesto declara o agente sem escrita"
if node -e '
const m=JSON.parse(require("fs").readFileSync(".rainforest/agentes.padrao.json","utf8"));
const a=m.agentes["auditor-de-ui"];
process.exit(a && a.escreve===false && Array.isArray(a.estagios) && a.estagios.includes("revisar") ? 0 : 1);'; then
  passa "manifesto: auditor-de-ui com escreve false"
else
  falha "manifesto: auditor-de-ui ausente ou com escrita"
fi

echo
echo "-----------------------------------------"
echo "ok: $ok   falhou: $falhou"
[ "$falhou" -eq 0 ]
