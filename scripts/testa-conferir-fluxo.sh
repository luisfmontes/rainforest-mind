#!/bin/bash
# Bateria do `conferir-fluxo.cjs` e da trava de fechamento do `estado.cjs`.
# Uso: bash scripts/testa-conferir-fluxo.sh
#
# Tarefa 3 do plano `docs/rainforest/planos/decisao-que-evapora-na-esteira.md`.
#
# O QUE ESTA BATERIA EXISTE PARA IMPEDIR, e por que quase todo caso e' negativo:
# uma checagem so vista PASSANDO nao foi verificada. Em 2026-08-13, tres entregas
# seguidas neste mesmo fluxo mostraram apenas o lado verde e as tres estavam
# erradas — uma delas com uma assercao que passava identica contra o codigo antigo.
# Por isso aqui cada recusa tem caso proprio: se a checagem parar de recusar, a
# bateria cai, e nao ha como isso passar despercebido.
#
# Fixture: o design e o plano REAIS deste trabalho, mutilados de um jeito por vez.
# Usar os reais e' de proposito — fixture sintetico envelhece separado do formato
# e para de medir o que o formato virou.

set -u
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECADOR="$RAIZ/scripts/conferir-fluxo.cjs"
ESTADO="$RAIZ/scripts/estado.cjs"
REAL_D="$RAIZ/docs/rainforest/design/decisao-que-evapora-na-esteira.md"
REAL_P="$RAIZ/docs/rainforest/planos/decisao-que-evapora-na-esteira.md"
NOVO_D="$RAIZ/docs/rainforest/design/2026-08-21-gate-de-sessao-co-locada-e-catraca-de-mutacao.md"
NOVO_P="$RAIZ/docs/rainforest/planos/2026-08-21-gate-de-sessao-co-locada-e-catraca-de-mutacao.md"

for f in "$CHECADOR" "$ESTADO" "$REAL_D" "$REAL_P" "$NOVO_D" "$NOVO_P"; do
  [ -f "$f" ] || { echo "FALHA: nao achei $f"; exit 1; }
done

ok=0; falhou=0
# Idioma da Tarefa 10 (docs/rainforest/planos/zerar-issues.md): cada sandbox
# criada com `mktemp -d` entra em SANDBOXES e o trap de EXIT varre todas —
# bateria que morre no meio (assercao que estoura, Ctrl+C) nao deixa orfao.
SANDBOXES=()
novo_sandbox() { local tmpdir; tmpdir=$(mktemp -d); SANDBOXES+=("$tmpdir"); echo "$tmpdir"; }
cleanup() { for dir in "${SANDBOXES[@]}"; do rm -rf "$dir" 2>/dev/null || true; done; }
trap cleanup EXIT

S="$(novo_sandbox)"; W="$(cygpath -m "$S" 2>/dev/null || printf '%s' "$S")"
# Repo git vazio: a `busca:` (D7) decide o que e' caminho novo pelo HEAD, e fora de
# git o checador sai 69 e o `marcar --estagio plano` recusa. Sem isto o plano da
# fixture e' "nao verificavel", nao "sem busca".
git init -q "$S"
mkdir -p "$S/docs/rainforest/design" "$S/docs/rainforest/planos" "$S/docs/rainforest/varredura"
D="$S/docs/rainforest/design/t.md"
P="$S/docs/rainforest/planos/t.md"
V="$S/docs/rainforest/varredura/t.txt"

# `plano_no_formato <origem> <destino>` — copia o plano acrescentando o bloco
# `mutacao:` a cada tarefa.
#
# O plano fixture desta secao e' de 2026-08-13 e e' ANTERIOR ao campo `mutacao:`,
# que a `cobertura` passou a exigir em 2026-08-21. A injecao acontece so na
# copia: o arquivo versionado e' o registro de um trabalho ja fechado e nao se
# reescreve para agradar checagem nova.
#
# Sem isto, toda mutilacao desta secao passaria a recusar tambem por falta de
# `mutacao:`, e cada caso ficaria verde com o check que ele testa apagado — que
# e' exatamente o Achado 2 da revisao de 2026-08-13, repetido de outro jeito.
#
# Mesma coisa para `busca:` (D7, 2026-10-24): o plano de 2026-08-13 cria
# scripts/conferir-esteira.cjs sem busca, e o `marcar --estagio plano` agora
# recusa por isso antes de chegar aos casos desta secao. A copia recebe um bloco
# `busca:` valido por tarefa; o caso que testa a busca e' testa-conferir-busca.sh.
# Desde 2026-11-13 (design reuso-antes-de-criar) o `busca:` exige tambem o canal
# `catalogo` em tarefa de codigo, e por isso a copia leva a linha `catalogo` com `pulado:`.
plano_no_formato(){
  awk '/^pronto quando:/ {
         print "busca:";
         print "- repo | fixture de bateria | busca injetada na copia";
         print "- catalogo | pulado: fixture de bateria";
         print "desfecho: construir";
         print "mutacao:";
         print "  arquivo: `scripts/conferir-fluxo.cjs`";
         print "  de: a checagem que esta tarefa instala";
         print "  para: um no-op";
         print "  bateria: `bash scripts/testa-conferir-fluxo.sh`";
         print "prova-na-base: verde — fixture de bateria"
       } {print}' "$1" > "$2"
}
# `copia_novo_p <destino>` — o plano de 2026-08-21 marcava paralelas as tarefas
# 3 e 8 (conferir-mutacao.cjs), 4 e 9 (estado.cjs) e 5 e 10 (conferir-esteira), o que a
# cobertura passou a recusar (#397). O versionado e registro de trabalho fechado e
# nao se reescreve: a copia serializa os dois pares, como o executar fez.
copia_novo_p(){
  node -e '
    const fs = require("fs"), [orig, dest] = process.argv.slice(1);
    let s = fs.readFileSync(orig, "utf8");
    for (const [t, dep] of [["8", "3"], ["9", "4"], ["10", "5"]]) {
      const ini = s.search(new RegExp("^### " + t + "\\. ", "m"));
      const alvo = /depende de: nenhuma(\r?\n)paralela: sim/;
      const resto = s.slice(ini);
      if (ini < 0 || !alvo.test(resto)) { console.error("copia_novo_p: tarefa " + t + " nao casou"); process.exit(1); }
      s = s.slice(0, ini) + resto.replace(alvo, (_, nl) => "depende de: " + dep + nl + "paralela: nao");
    }
    fs.writeFileSync(dest, s);
  ' "$1" "$2"
}
restaura(){
  cp "$REAL_D" "$D"
  # Adiciona a seção ## Varredura se não existir
  if ! grep -q '^## Varredura$' "$D"; then
    sed -i '/^## Em aberto$/a ## Varredura\n\nVer `docs/rainforest/varredura/t.txt`.' "$D"
  fi
  # Cria o arquivo de varredura
  echo "Varredura de fixture — bateria de testa-conferir-fluxo.sh" > "$V"
  plano_no_formato "$REAL_P" "$P"
}

# exige <exit-esperado> <rotulo> <comando...>
exige(){
  local esperado="$1" rotulo="$2"; shift 2
  "$@" >/dev/null 2>&1
  local got=$?
  if [ "$got" -eq "$esperado" ]; then
    ok=$((ok+1)); printf '  ok    %s (exit=%s)\n' "$rotulo" "$got"
  else
    falhou=$((falhou+1)); printf '  FALHA %s: esperado exit=%s, veio exit=%s\n' "$rotulo" "$esperado" "$got"
  fi
}

# exige_msg <regex> <rotulo> <comando...>
# Exit code so' diz QUE recusou. Recusa que nao diz QUAL tarefa esta errada faz
# quem le abrir o plano inteiro procurando, e o atalho para isso e' desligar a
# trava. Por isso o texto da recusa tem caso proprio.
exige_msg(){
  local regex="$1" rotulo="$2"; shift 2
  local saida; saida="$("$@" 2>&1)"
  if printf '%s\n' "$saida" | grep -q "$regex"; then
    ok=$((ok+1)); printf '  ok    %s\n' "$rotulo"
  else
    falhou=$((falhou+1)); printf '  FALHA %s: saida nao casa /%s/:\n%s\n' "$rotulo" "$regex" "$saida"
  fi
}
# exige_sem_msg <regex> <rotulo> <comando...>
# O contrario do exige_msg. Saida vazia tambem falha: comando que nao rodou nao
# prova que o texto sumiu.
exige_sem_msg(){
  local regex="$1" rotulo="$2"; shift 2
  local saida; saida="$("$@" 2>&1)"
  if [ -n "$saida" ] && ! printf '%s\n' "$saida" | grep -q "$regex"; then
    ok=$((ok+1)); printf '  ok    %s\n' "$rotulo"
  else
    falhou=$((falhou+1)); printf '  FALHA %s: saida vazia ou casa /%s/:\n%s\n' "$rotulo" "$regex" "$saida"
  fi
}
CHK(){ RFM_ESTADO_ROOT="$W" node "$CHECADOR" "$@"; }

echo "(caixa de areia: $W)"
echo
echo "== 1. design: forma do documento =="
restaura
exige 0 "design real passa" CHK design --slug t

restaura; sed -i 's/^## Avaliado e descartado$/## Outra coisa/' "$D"
exige 2 "secao 'Avaliado e descartado' ausente recusa" CHK design --slug t

restaura; sed -i 's/^## Fora de escopo$/## Outra coisa/' "$D"
exige 2 "secao 'Fora de escopo' ausente recusa" CHK design --slug t

restaura; sed -i 's/\*\*D5 —/**D9 —/' "$D"
exige 2 "buraco na sequencia de D recusa" CHK design --slug t

# D repetido tem de ser ACRESCENTADO, nunca renomeado. Renomear `D6` para `D5`
# cria um repetido E um buraco, e o check de buraco roda primeiro — o caso saía
# verde com o check de repetido apagado, provando nada. Achado 2 da revisão de
# 2026-08-13. Acrescentar uma linha mantém D1..D8 inteiros e deixa a duplicidade
# como a única coisa errada no documento.
restaura; awk '/^## Avaliado e descartado$/{print "- **D3 — duplicata deliberada** — porque: isolar o check de repetido"; print ""} {print}' "$REAL_D" > "$D"
exige 2 "D repetido (sem buraco junto) recusa" CHK design --slug t

restaura; sed -i '/^## Varredura$/d' "$D"
exige 2 "design sem secao Varredura: exit 2" CHK design --slug t

restaura; rm -f "$V"
exige 2 "design cita varredura inexistente ou vazia: exit 2" CHK design --slug t

restaura; echo -n > "$V"
exige 2 "design cita varredura vazia: exit 2" CHK design --slug t

restaura; sed -i 's|Ver `docs/rainforest/varredura/t.txt`.|Busquei a mao, nada achado.|' "$D"
exige 2 "design sem citar o .txt (que existe ao lado): exit 2" CHK design --slug t

restaura; sed -i 's|Ver `docs/rainforest/varredura/t.txt`.|Ver `docs/rainforest/varredura/outro.txt`.|' "$D"
echo "de outro fluxo" > "$S/docs/rainforest/varredura/outro.txt"
exige 2 "design citando o .txt de outro slug: exit 2" CHK design --slug t
rm -f "$S/docs/rainforest/varredura/outro.txt"

restaura
exige 0 "design com varredura real e nao vazia: exit 0" CHK design --slug t

# Design aprovado antes da trava nao e reconferido: a checagem so roda no
# `marcar --estagio design`. Aprova com varredura, apaga o .txt, e o `exigir`
# do estagio seguinte continua passando. Copia da caixa para nao sujar o resto.
restaura
SA="$(mktemp -d)"; cp -r "$S/." "$SA/"
RFM_ESTADO_ROOT="$SA" node "$RAIZ/scripts/estado.cjs" iniciar --slug t >/dev/null 2>&1
RFM_ESTADO_ROOT="$SA" node "$RAIZ/scripts/estado.cjs" marcar --slug t --estagio design --status aprovado --json '{"doc":"docs/rainforest/design/t.md"}' >/dev/null 2>&1
rm -f "$SA/docs/rainforest/varredura/t.txt"
exige 0 "design ja aprovado nao e reconferido (estado.cjs so roda a checagem no marcar)" \
  env RFM_ESTADO_ROOT="$SA" node "$RAIZ/scripts/estado.cjs" exigir --slug t --estagio plano
rm -rf "$SA"

echo
echo "== 2. cobertura: design x plano, nos dois sentidos (D8) =="
restaura
exige 0 "cobertura real passa" CHK cobertura --slug t

# A tarefa 2 e' a unica que atende D5; tirando ela, D5 fica orfa.
restaura; awk '/^### 2\. /{p=1} /^### 3\. /{p=0} !p' "$REAL_P" > "$S/sem-tarefa-2.md"
plano_no_formato "$S/sem-tarefa-2.md" "$P"
exige 2 "decisao sem tarefa recusa" CHK cobertura --slug t

# Os dois casos abaixo mutam a TAREFA 3 (`atende: D1, D7`) e não a primeira que
# aparecer. Motivo: D1 também está na tarefa 1, e D7 nas tarefas 1 e 5 — mexer na
# 3 não deixa decisão órfã, então o único check que pode recusar é o que o rótulo
# promete. Mutando a tarefa 1 (a única que cita D8), esvaziar o `atende:` orfanava
# D8 e o caso saía verde pelo check de "decisão sem tarefa", com o código sob
# teste apagado. Achado 2 da revisão de 2026-08-13.
restaura; sed -i '/^### 3\. /,/^pronto quando:/ s/^atende: .*/atende:/' "$P"
exige 2 "tarefa com 'atende:' vazio recusa (sem orfanar decisao)" CHK cobertura --slug t

restaura; sed -i '/^### 3\. /,/^pronto quando:/ s/^atende: .*/atende: D1, D7, D99/' "$P"
exige 2 "tarefa citando D inexistente recusa (cobertura intacta)" CHK cobertura --slug t

echo
echo "== 3. creep: diff x globs das tarefas =="
# Contra o repo real, porque creep precisa de git de verdade. `ff1fd3c` e' a base
# deste trabalho e `e1a6824` e' a anterior — o intervalo entre as duas mexeu em
# `hooks/`, que nenhuma tarefa deste plano declara.
if git -C "$RAIZ" cat-file -e e1a6824^{commit} 2>/dev/null && git -C "$RAIZ" cat-file -e ff1fd3c^{commit} 2>/dev/null; then
  exige 2 "arquivo fora de todo glob recusa" \
    node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira --base e1a6824 --head ff1fd3c
  # `--head` PRECISA ser fixo. A versao original usava `HEAD`, e a assercao so
  # valia enquanto o HEAD do repo fosse a ponta do proprio trabalho
  # `decisao-que-evapora-na-esteira` — o primeiro trabalho seguinte a entrar na
  # branch coloca no diff arquivos que o plano dele nao declara, e o creep passa
  # a acusar CORRETAMENTE, derrubando um teste que nao tem nada a ver.
  # Aconteceu em 2026-08-14, ao integrar o fluxo do orcamento de tokens (21 ok
  # na main, 20 ok / 1 falha na branch seguinte. Mesma familia do fixture do
  # testa-saude.sh: teste que afirma sobre o estado corrente do repo envelhece
  # sozinho. `f9fe746` e o squash do PR #9, ou seja, exatamente a ponta daquele
  # trabalho — o intervalo ff1fd3c..f9fe746 e o diff dele e mais nada.
  exige 0 "diff do proprio trabalho nao conta como creep" \
    node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira --base ff1fd3c --head f9fe746
else
  echo "  (pulado: commits de referencia ausentes neste clone)"
fi

echo
echo "== 4. trava do estado.cjs: fechar estagio passa pela checagem (D5) =="
E(){ RFM_ESTADO_ROOT="$W" node "$ESTADO" "$@"; }

restaura; rm -f "$S/docs/rainforest/estado/t.json"; E iniciar --slug t >/dev/null 2>&1
exige 0 "design conforme fecha" E marcar --slug t --estagio design --status aprovado
exige 0 "plano com cobertura fecha" E marcar --slug t --estagio plano --status ok
# D6 inverteu esta linha. Ate 2026-08-21 o `executar` era o unico estagio sem
# checagem no fechamento, e este caso se chamava "executar nao tem checagem". Agora
# ele tem: a catraca de mutacao. Sao tres portas em serie, e cada uma fecha um jeito
# diferente de sair verde sem prova.
MUT5='[{"tarefa":1,"resultado":"vermelho","fixture":"t1"},{"tarefa":2,"resultado":"vermelho","fixture":"t2"},{"tarefa":3,"resultado":"vermelho","fixture":"t3"},{"tarefa":4,"resultado":"n/a","motivo":"doc"},{"tarefa":5,"resultado":"n/a","motivo":"doc"}]'

# 1a porta: catraca que nunca foi armada. Quem pula o `exigir` pula a leitura do
# que a catraca cobra, e fechar assim seria fechar por desconhecimento.
exige 2 "executar SEM catraca armada recusa (D6)" E marcar --slug t --estagio executar --status ok
E exigir --slug t --estagio executar >/dev/null 2>&1
# 2a porta: catraca armada, lista ausente. "As baterias passaram" nao distingue
# bateria que testa de bateria que nao sabe falhar.
exige 2 "executar com catraca armada mas SEM lista recusa" E marcar --slug t --estagio executar --status ok
# 3a porta: lista que nao cobre o plano inteiro. Tarefa omitida e a mais barata de
# esconder, entao a lista se cruza com o plano, tarefa a tarefa.
exige 2 "lista que pula tarefa do plano recusa" E marcar --slug t --estagio executar --status ok \
  --json '{"mutacao":[{"tarefa":1,"resultado":"vermelho","fixture":"t1"}]}'
exige 2 "lista com tarefa que nao existe no plano recusa" E marcar --slug t --estagio executar --status ok \
  --json "{\"mutacao\":$(printf '%s' "$MUT5" | sed 's/\]$/,{"tarefa":99,"resultado":"vermelho","fixture":"t99"}]/')}"
# Numero repetido cobriria o plano inteiro pela contagem e deixaria uma tarefa de
# fora — e a forma mais barata de satisfazer a cobertura sem ter mutado nada.
exige 2 "mesma tarefa duas vezes na lista recusa" E marcar --slug t --estagio executar --status ok \
  --json '{"mutacao":[{"tarefa":1,"resultado":"vermelho","fixture":"t1"},{"tarefa":1,"resultado":"vermelho","fixture":"t1"},{"tarefa":2,"resultado":"vermelho","fixture":"t2"},{"tarefa":3,"resultado":"vermelho","fixture":"t3"},{"tarefa":4,"resultado":"n/a","motivo":"doc"}]}'
# 4a porta, acrescentada em 2026-08-28 pelo ciclo-por-maquina: `executar` e
# `verificar` so fecham com `comando` e `saida` no --json
# (ESTAGIOS_EXIGEM_EVIDENCIA em scripts/estado.cjs:110). Esta bateria nao
# acompanhou a mudanca e ficou VERMELHA na main desde entao — o caso abaixo
# pedia exit 0 de um fechamento que o estado.cjs recusa, com razao, por falta de
# evidencia. Corrigido em 2026-09-01: quem prova a catraca de mutacao passa pela
# porta da evidencia tambem.
exige 0 "executar com catraca armada e lista completa fecha" E marcar --slug t --estagio executar --status ok \
  --json "{\"tarefas_ok\":5,\"tarefas\":5,\"comando\":\"bash scripts/testa-x.sh\",\"saida\":\"ok: 5 falhou: 0\",\"mutacao\":$MUT5}"

exige 2 "revisar ok SEM base/head recusa (D4)" E marcar --slug t --estagio revisar --status ok --json '{"achados":0}'

restaura; awk '/^### 2\. /{p=1} /^### 3\. /{p=0} !p' "$REAL_P" > "$S/sem-tarefa-2.md"
plano_no_formato "$S/sem-tarefa-2.md" "$P"
rm -f "$S/docs/rainforest/estado/t.json"; E iniciar --slug t >/dev/null 2>&1
E marcar --slug t --estagio design --status aprovado >/dev/null 2>&1
exige 2 "plano com decisao orfa NAO fecha" E marcar --slug t --estagio plano --status ok

echo
echo "== 5. a trava nao pode capturar quem nao usa o fluxo =="
# Invariante do plano: projeto sem design/plano continua fechando estagio como
# antes. Sem isto, a trava deixaria de apertar quem esta no fluxo e passaria a
# tornar o fluxo obrigatorio — que e' outra coisa, e ninguem decidiu isso.
V="$(novo_sandbox)"; VW="$(cygpath -m "$V" 2>/dev/null || printf '%s' "$V")"
VE(){ RFM_ESTADO_ROOT="$VW" node "$ESTADO" "$@"; }
VE iniciar --slug vazio >/dev/null 2>&1
exige 0 "sem design no disco, 'design aprovado' fecha" VE marcar --slug vazio --estagio design --status aprovado
exige 0 "sem plano no disco, 'plano ok' fecha" VE marcar --slug vazio --estagio plano --status ok
rm -rf "$V"

# O CASO MISTO, que a seção acima não pegava: plano existe, design nunca existiu.
# Aqui a trava prendia o estágio para sempre — `design aprovado` passava (sem
# design não há o que conferir) e o `plano ok` seguinte recusava com "design não
# existe", sem saída. Achado 1 da revisão de 2026-08-13. A regra que este caso
# guarda: a trava só age quando TUDO que a checagem lê existe, não só o arquivo
# do estágio que está fechando.
M="$(novo_sandbox)"; MW="$(cygpath -m "$M" 2>/dev/null || printf '%s' "$M")"
git init -q "$M"   # mesmo motivo da sandbox S: a busca do plano precisa de git
mkdir -p "$M/docs/rainforest/planos"; plano_no_formato "$REAL_P" "$M/docs/rainforest/planos/misto.md"
ME(){ RFM_ESTADO_ROOT="$MW" node "$ESTADO" "$@"; }
ME iniciar --slug misto >/dev/null 2>&1
ME marcar --slug misto --estagio design --status aprovado >/dev/null 2>&1
exige 0 "plano SEM design no disco nao fica preso" ME marcar --slug misto --estagio plano --status ok
rm -rf "$M"

echo
echo "== 6. isencao do creep e escopada por slug =="
# Isentar `docs/rainforest/design/**` inteiro escondia creep de verdade: o design
# de OUTRA feature entrava no diff e passava. Achado 4 da revisão de 2026-08-13.
#
# A primeira versão DESTE caso era vazia — rodava com um slug fictício, e o
# `creep` recusava antes, na leitura do plano inexistente, sem nunca chegar na
# isenção. Dava exit 2 com a isenção escopada E com a isenção ampla: não
# discriminava nada. Achado 5, da segunda rodada da mesma revisão.
#
# Por isso aqui se monta um repositório git DE VERDADE: sem dois commits reais
# não há diff, e sem diff o `creep` não roda. Fixture que não chega no código
# alvo é fixture que mede a própria ausência.
#
# Três commits, e DOIS intervalos sobre o mesmo repositório — nada é desfeito. O
# contraste entre os dois é o que prova que a recusa vem do outro slug, e não de
# o `creep` recusar tudo que aparece.
G="$(novo_sandbox)"; GW="$(cygpath -m "$G" 2>/dev/null || printf '%s' "$G")"
mkdir -p "$G/docs/rainforest/design" "$G/docs/rainforest/planos"
cp "$REAL_D" "$G/docs/rainforest/design/t.md"
cp "$REAL_P" "$G/docs/rainforest/planos/t.md"
git -C "$G" init -q . >/dev/null 2>&1
git -C "$G" config user.email t@t; git -C "$G" config user.name t
git -C "$G" add docs >/dev/null 2>&1; git -C "$G" commit -qm base >/dev/null 2>&1
BASE_G="$(git -C "$G" rev-parse HEAD 2>/dev/null)"
# commit A: mexe SÓ no design deste slug (isento)
echo "- nota" >> "$G/docs/rainforest/design/t.md"
git -C "$G" add docs >/dev/null 2>&1; git -C "$G" commit -qm so-o-proprio >/dev/null 2>&1
SO_PROPRIO="$(git -C "$G" rev-parse HEAD 2>/dev/null)"
# commit B: acrescenta o design de OUTRO slug (não isento, e nenhuma tarefa o declara)
echo "# design de outra feature" > "$G/docs/rainforest/design/outra-feature.md"
git -C "$G" add docs >/dev/null 2>&1; git -C "$G" commit -qm com-outro-slug >/dev/null 2>&1
COM_OUTRO="$(git -C "$G" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_G" ] && [ -n "$COM_OUTRO" ] && [ "$BASE_G" != "$COM_OUTRO" ]; then
  exige 0 "design do PROPRIO slug e isento" \
    env RFM_ESTADO_ROOT="$GW" node "$CHECADOR" creep --slug t --base "$BASE_G" --head "$SO_PROPRIO"
  exige 2 "design de OUTRO slug no diff conta como creep" \
    env RFM_ESTADO_ROOT="$GW" node "$CHECADOR" creep --slug t --base "$BASE_G" --head "$COM_OUTRO"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$G"

echo
echo "== 6.1 (#368) varredura do proprio slug e outro slug =="
# O brainstorm obriga criar varredura; o `marcar --estagio design` a exige.
# Varredura do proprio slug e isenta; de outro slug, continua creep.
# Similar a secao 6: repositorio git, dois commits, dois intervalos.
V="$(novo_sandbox)"; VW="$(cygpath -m "$V" 2>/dev/null || printf '%s' "$V")"
mkdir -p "$V/docs/rainforest/design" "$V/docs/rainforest/planos" "$V/docs/rainforest/varredura"
cp "$REAL_D" "$V/docs/rainforest/design/t.md"
cp "$REAL_P" "$V/docs/rainforest/planos/t.md"
git -C "$V" init -q . >/dev/null 2>&1
git -C "$V" config user.email t@t; git -C "$V" config user.name t
git -C "$V" add docs >/dev/null 2>&1; git -C "$V" commit -qm base >/dev/null 2>&1
BASE_V="$(git -C "$V" rev-parse HEAD 2>/dev/null)"
# commit A: varredura DESTE slug (isenta)
echo "Varredura de fixture — testa-conferir-fluxo.sh" > "$V/docs/rainforest/varredura/t.txt"
git -C "$V" add docs >/dev/null 2>&1; git -C "$V" commit -qm varredura-proprio >/dev/null 2>&1
VAR_PROPRIO="$(git -C "$V" rev-parse HEAD 2>/dev/null)"
# commit B: varredura de OUTRO slug (nao isenta)
echo "Varredura de outro slug" > "$V/docs/rainforest/varredura/outro.txt"
git -C "$V" add docs >/dev/null 2>&1; git -C "$V" commit -qm varredura-outro >/dev/null 2>&1
VAR_OUTRO="$(git -C "$V" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_V" ] && [ -n "$VAR_OUTRO" ] && [ "$BASE_V" != "$VAR_OUTRO" ]; then
  exige 0 "(#368) varredura do proprio slug nao e creep" \
    env RFM_ESTADO_ROOT="$VW" node "$CHECADOR" creep --slug t --base "$BASE_V" --head "$VAR_PROPRIO"
  exige 2 "(#368) varredura de outro slug continua creep" \
    env RFM_ESTADO_ROOT="$VW" node "$CHECADOR" creep --slug t --base "$VAR_PROPRIO" --head "$VAR_OUTRO"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$V"

echo
echo "== 7. catraca de mutacao: toda tarefa declara o alvo (D7, D9) =="
# Fixture proprio, e proposital: o plano de 2026-08-21 nasceu ja no formato, com
# `mutacao:` nas 6 tarefas. Reaproveitar o fixture antigo — que so tem o bloco
# porque a bateria o injeta — mediria a injecao, nao o formato.
#
# O que estes casos impedem: em 2026-08-21 um agente entregou 49/49 verde com a
# trava recusando o caminho feliz sempre. A bateria nao sabia falhar, e o plano
# nao dizia o que ela deveria ter falhado. Sem alvo declarado, a integracao nao
# tem o que re-rodar e o veredito volta a ser o relato de quem implementou.
N="$(novo_sandbox)"; NW="$(cygpath -m "$N" 2>/dev/null || printf '%s' "$N")"
mkdir -p "$N/docs/rainforest/design" "$N/docs/rainforest/planos"
ND="$N/docs/rainforest/design/t.md"; NP="$N/docs/rainforest/planos/t.md"
NCHK(){ RFM_ESTADO_ROOT="$NW" node "$CHECADOR" "$@"; }

cp "$NOVO_D" "$ND"; copia_novo_p "$NOVO_P" "$NP"
exige 0 'plano no formato novo passa (6 tarefas com mutacao:)' NCHK cobertura --slug t

# Tira o bloco da tarefa 3 e SO' dele: a tarefa 3 atende D11, que nenhuma outra
# atende, entao mexer no `atende:` orfanaria a decisao e a recusa viria do check
# errado. Aqui o unico defeito do documento e' o bloco ausente.
copia_novo_p "$NOVO_P" "$N/inteiro.md"
awk '/^### 3\./{t=1} /^### 4\./{t=0}
     {if (t && /^mutacao:/) {drop=1; next} if (t && drop) {if (/^  /) next; drop=0} print}' \
     "$N/inteiro.md" > "$NP"
exige 2 'tarefa sem bloco mutacao: recusa' NCHK cobertura --slug t
exige_msg 'tarefa 3\.' 'a recusa NOMEIA a tarefa sem bloco' NCHK cobertura --slug t

# A tarefa 6 e' de doc: nao ha comportamento a inverter, e `n/a` com motivo e'
# resposta aceita (D9). Exigir o impossivel de tarefa de doc cria o habito do
# `--forcar`, e trava que se contorna por habito nao trava mais nada.
awk '/^### 6\./{t=1}
     {if (t && /^mutacao:/) {print "mutacao: n/a"; print "  motivo: doc nao tem comportamento a inverter"; drop=1; next}
      if (t && drop) {if (/^  /) next; drop=0} print}' "$N/inteiro.md" > "$NP"
exige 0 'mutacao: n/a COM motivo passa' NCHK cobertura --slug t

# ...e o preco do escape e' o motivo escrito. Sem ele, `n/a` viraria a saida
# barata de toda tarefa.
awk '/^### 6\./{t=1}
     {if (t && /^mutacao:/) {print "mutacao: n/a"; drop=1; next}
      if (t && drop) {if (/^  /) next; drop=0} print}' "$N/inteiro.md" > "$NP"
exige 2 'mutacao: n/a SEM motivo recusa' NCHK cobertura --slug t
rm -rf "$N"

echo
echo "== 8. normalizacao de CRLF e ignorar cerca de codigo =="
# Fixture proprio para testar CRLF e cercas
O="$(novo_sandbox)"; OW="$(cygpath -m "$O" 2>/dev/null || printf '%s' "$O")"
git init -q "$O"   # mesmo motivo da sandbox S: a busca do plano precisa de git
mkdir -p "$O/docs/rainforest/design" "$O/docs/rainforest/planos" "$O/docs/rainforest/varredura"
OD="$O/docs/rainforest/design/t.md"; OP="$O/docs/rainforest/planos/t.md"; OV="$O/docs/rainforest/varredura/t.txt"
OCHK(){ RFM_ESTADO_ROOT="$OW" node "$CHECADOR" "$@"; }

# Converte o arquivo para CRLF no lugar. Inline de proposito: um helper em arquivo
# separado seria um fonte a mais fora do `arquivos:` da tarefa, e a primeira versao
# desta bateria chamava um `to-crlf.js` que nunca foi commitado — a bateria morria
# com "Cannot find module" e o placar dizia 28 ok / 1 falha, nao "faltou arquivo".
para_crlf(){
  node -e "const f=require('fs'),p=process.argv[1];f.writeFileSync(p,f.readFileSync(p,'utf8').replace(/\r?\n/g,'\r\n'))" "$1"
}

# Caso 1: plano e design reais em CRLF devem passar
cp "$NOVO_D" "$OD"; copia_novo_p "$NOVO_P" "$OP"
# Adiciona a seção ## Varredura e cria arquivo
if ! grep -q '^## Varredura$' "$OD"; then
  sed -i '/^## Em aberto$/a ## Varredura\n\nVer `docs/rainforest/varredura/t.txt`.' "$OD"
fi
echo "Varredura de fixture — testa-conferir-fluxo.sh" > "$OV"
para_crlf "$OD"
para_crlf "$OP"
exige 0 "plano e design em CRLF passam" OCHK cobertura --slug t

# Caso 2: mutacao: dentro de cerca de codigo deve ser ignorado (recusa)
# Usa o design e plano reais, mas modifica tarefa 5 para por mutacao: so em cerca
cp "$NOVO_D" "$OD"; copia_novo_p "$NOVO_P" "$OP.tmp"
# Adiciona a seção ## Varredura ao design
if ! grep -q '^## Varredura$' "$OD"; then
  sed -i '/^## Em aberto$/a ## Varredura\n\nVer `docs/rainforest/varredura/t.txt`.' "$OD"
fi
echo "Varredura de fixture — testa-conferir-fluxo.sh" > "$OV"
# Modifica a tarefa 5 para deixar mutacao: so em cerca
awk '
/^### 5\. Formato/ { in_task5 = 1; print; next }
in_task5 && /^### [0-9]/ { in_task5 = 0 }
in_task5 && /^mutacao:/ {
  while (getline > 0 && /^  /) { }
  if ($0 !~ /^###/) {
    print ""
    print "Aqui tem uma cerca:"
    print ""
    print "\`\`\`"
    print "mutacao:"
    print "  arquivo: scripts/conferir-fluxo.cjs"
    print "  de: x"
    print "  para: y"
    print "  bateria: bash test.sh"
    print "\`\`\`"
    print ""
  }
  print
  next
}
{ print }
' "$OP.tmp" > "$OP"
para_crlf "$OD"
para_crlf "$OP"
exige 2 "mutacao: so em cerca (em CRLF) recusa" OCHK cobertura --slug t
exige_msg 'tarefa 5\.' 'nomeia tarefa' OCHK cobertura --slug t

# Caso 3: cabecalho de tarefa DENTRO de cerca nao e tarefa. Um plano que documenta o
# proprio formato — e este repositorio faz isso o tempo todo — tem `### 9. <nome>`
# dentro de um bloco de exemplo. Contar isso como tarefa cria uma tarefa fantasma que
# ninguem pode cumprir: `cobertura` cobra um bloco `mutacao:` dela, e o `estado.cjs`
# cobra que a lista de mutacao a cubra. As duas travas recusam entrega correta, e a
# mensagem aponta um numero que nao existe no plano.
cp "$NOVO_D" "$OD"; copia_novo_p "$NOVO_P" "$OP"
# Adiciona a seção ## Varredura ao design
if ! grep -q '^## Varredura$' "$OD"; then
  sed -i '/^## Em aberto$/a ## Varredura\n\nVer `docs/rainforest/varredura/t.txt`.' "$OD"
fi
echo "Varredura de fixture — testa-conferir-fluxo.sh" > "$OV"
plano_no_formato "$OP" "$OP.tmp" && mv "$OP.tmp" "$OP"
cat >> "$OP" <<'CERCA'

## Anexo: o formato de uma tarefa

```markdown
### 99. Tarefa de exemplo [tipo: implementar]
atende: D1
mutacao:
  arquivo: `x`
```
CERCA
exige 0 "cabecalho de tarefa dentro de cerca nao vira tarefa" OCHK cobertura --slug t
exige_msg '10 tarefa' 'o placar conta 10 tarefas, nao 11' OCHK cobertura --slug t
if OCHK cobertura --slug t 2>&1 | grep -q '99'; then
  falhou=$((falhou+1)); echo "  FALHA a tarefa fantasma 99 apareceu no placar"
else
  ok=$((ok+1)); echo "  ok    a tarefa fantasma 99 nao aparece no placar"
fi

# ...e a MESMA leitura vale no `estado.cjs`, que e a outra trava que cruza lista de
# mutacao contra plano. Os dois liam o plano com parsers diferentes, e o do estado
# nao pulava cerca: a entrega correta era recusada com "lista nao cobre tarefa 99",
# um numero que nao existe no plano. Este caso e o que prende os dois no mesmo
# parser — sem ele, o `estado.cjs` pode voltar a ter parser proprio e a suite
# continua verde.
OE(){ RFM_ESTADO_ROOT="$OW" node "$ESTADO" "$@"; }
LISTA_10='['
for i in 1 2 3 4 5 6 7 8 9 10; do
  [ "$i" = 1 ] || LISTA_10="$LISTA_10,"
  LISTA_10="$LISTA_10{\"tarefa\":$i,\"resultado\":\"vermelho\",\"fixture\":\"t$i\"}"
done
LISTA_10="$LISTA_10]"
OE iniciar --slug t >/dev/null 2>&1
OE marcar --slug t --estagio design --status aprovado >/dev/null 2>&1
OE marcar --slug t --estagio plano  --status ok >/dev/null 2>&1
OE exigir --slug t --estagio executar >/dev/null 2>&1
exige 0 "estado.cjs tambem ignora a cerca ao cruzar a lista" OE marcar --slug t \
  --estagio executar --status ok \
  --json "{\"tarefas_ok\":10,\"tarefas\":10,\"comando\":\"bash scripts/testa-x.sh\",\"saida\":\"ok: 10 falhou: 0\",\"mutacao\":$LISTA_10}"

rm -rf "$O"


echo
echo "== 7. creep nao invoca shell: --base/--head nao executam comando (Issue #89) =="
# O defeito (achado do agente `auditor-de-seguranca` contra este proprio repo em
# 2026-08-25): a linha do diff era `execSync` com a string `git diff --name-only
# ${base}...${head}`. execSync com STRING invoca um shell de verdade, e base/head
# chegam do `--json` de quem fecha o estagio `revisar`.
#
# O caminho seguro ja existia e era abandonado no ultimo passo: o valor viaja como
# ARRAY por spawnSync em estado.cjs:552-563, e so aqui era remontado como string.
#
# A assercao NAO e sobre exit code -- o comando falha nos dois casos, porque o ref
# e invalido. E sobre o EFEITO COLATERAL: se um shell rodou, o sentinela existe.
# Testar por exit code aqui daria verde com o defeito de pe.

CAIXA_INJ="$(novo_sandbox)"
# O sentinela nasce no CWD do comando (que e a RAIZ), com nome relativo, e nao num
# mktemp. Motivo medido: o `execSync` do Node no Windows chama o ComSpec (cmd.exe),
# e o caminho POSIX que o `mktemp -d` devolve (/tmp/tmp.XXXX) vira C:	mp... para o
# cmd — o redirecionamento falhava por pasta inexistente, nenhum sentinela aparecia,
# e a SABOTAGEM passava verde sem ter provado nada. Nome relativo nao precisa de
# traducao de caminho e os dois lados (bash e cmd) concordam sobre onde ele esta.
SENTINELA_NOME="sentinela-injecao-89.txt"
SENTINELA="$RAIZ/$SENTINELA_NOME"

rm -f "$SENTINELA"
node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira \
  --base HEAD --head "x&echo INJETADO > $SENTINELA_NOME" >/dev/null 2>&1
if [ -f "$SENTINELA" ]; then
  falhou=$((falhou+1))
  echo "  FALHA um shell foi invocado: o sentinela existe ($SENTINELA)."
  echo "        E o sintoma de execSync com string; o certo e execFileSync com lista."
else
  ok=$((ok+1)); echo "  ok    --head com metacaractere de shell nao executou nada"
fi

# Mesma coisa pelo --base, que vem da mesma cadeia e tinha o mesmo buraco.
rm -f "$SENTINELA"
node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira \
  --base "x&echo INJETADO > $SENTINELA_NOME" --head HEAD >/dev/null 2>&1
if [ -f "$SENTINELA" ]; then
  falhou=$((falhou+1)); echo "  FALHA --base tambem invoca shell"
else
  ok=$((ok+1)); echo "  ok    --base com metacaractere de shell nao executou nada"
fi

echo "  -- SABOTAGEM: devolver o execSync com string e exigir que a assercao caia"
# Trava que nunca foi vista travando nao e evidencia de nada. O mutante volta a
# montar o comando como string; se o sentinela NAO aparecer nele, este teste esta
# medindo outra coisa.
mkdir -p "$CAIXA_INJ/mut/scripts" "$CAIXA_INJ/mut/hooks/lib" && cp "$RAIZ/hooks/lib/resolver-executavel.cjs" "$RAIZ/hooks/lib/contar-ocorrencias.cjs" "$RAIZ/hooks/lib/pastas-docs.cjs" "$RAIZ/hooks/lib/config.cjs" "$RAIZ/hooks/lib/raiz.cjs" "$RAIZ/hooks/lib/teto-despachos.cjs" "$RAIZ/hooks/lib/caminho-real.cjs" "$CAIXA_INJ/mut/hooks/lib/"   # o mutante faz require do resolvedor (Issue #392), da contagem do #397 e do leitor do teto (D14)
mkdir -p "$CAIXA_INJ/mut/scripts/lib" && cp "$RAIZ/scripts/lib/"*.cjs "$CAIXA_INJ/mut/scripts/lib/"   # o mutante faz require de scripts/lib/camadas.cjs (emenda D2, 2026-10-13)
MUT_CHECADOR="$CAIXA_INJ/mut/scripts/conferir-fluxo-mut.cjs"
cp "$CHECADOR" "$MUT_CHECADOR"
cat > "$CAIXA_INJ/sabotar-injecao.cjs" <<'SABOTA_INJ_EOF'
const fs = require('fs');
const alvo = process.argv[2];
let t = fs.readFileSync(alvo, 'utf8');
const achar = "const output = execFileSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', 'diff', '--name-only', `${base}...${head}`], { cwd: RAIZ, encoding: 'utf8' });";
const trocar = "const output = require('child_process').execSync(`git diff --name-only ${base}...${head}`, { cwd: RAIZ, encoding: 'utf8' });";
if (!t.includes(achar)) { console.error('ANCORA NAO BATE em ' + alvo); process.exit(1); }
fs.writeFileSync(alvo, t.replace(achar, trocar));
SABOTA_INJ_EOF
node "$CAIXA_INJ/sabotar-injecao.cjs" "$MUT_CHECADOR"
EXIT_SABOTA_INJ=$?
if [ "$EXIT_SABOTA_INJ" != "0" ]; then
  falhou=$((falhou+1)); echo "  FALHA ANCORA NAO BATE — a copia intocada nao prova nada"
else
  rm -f "$SENTINELA"
  RFM_ESTADO_ROOT="$RAIZ" node "$MUT_CHECADOR" creep --slug decisao-que-evapora-na-esteira \
    --base HEAD --head "x&echo INJETADO > $SENTINELA_NOME" >/dev/null 2>&1
  if [ -f "$SENTINELA" ]; then
    ok=$((ok+1)); echo "  ok    mutacao expos que a assercao mede a INVOCACAO DE SHELL, nao o exit code"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — voltar o execSync com string nao criou o sentinela"
  fi
fi
# O sentinela do mutante nasce na RAIZ (repo real): limpar e obrigatorio, senao a
# bateria deixa arquivo nao rastreado atras de si e o proximo git status mente.
rm -f "$SENTINELA"
rm -rf "$CAIXA_INJ"

echo
echo "== 9. reaberto_por e da maquina, e reaberto nao esta fechado (Issue #148) =="
# No fechamento do fluxo 6 (PR #147) um `marcar` recebeu `"reaberto_por": "texto"`
# pelo --json, gravou a string, e o `exigir` seguinte imprimiu 'undefined'. Pior:
# no MESMO estado o `exigir` recusava e o `marcar` fechava, porque so o `exigir`
# olhava o campo. Dois consertos, dois casos.
E9(){ RFM_ESTADO_ROOT="$W" node "$ESTADO" "$@"; }
rm -f "$S/docs/rainforest/estado/r148.json"; E9 iniciar --slug r148 >/dev/null 2>&1
exige 1 "reaberto_por pelo --json e recusado" E9 marcar --slug r148 --estagio design --status aprovado --json '{"reaberto_por":"texto livre"}'
exige_msg "Issue #148" "e a recusa diz de onde o campo vem" E9 marcar --slug r148 --estagio design --status aprovado --json '{"reaberto_por":"texto livre"}'
# Estado escrito direto no disco: executar "ok" E reaberto por reprovacao — a forma
# que a reabertura produz e que o `marcar` deixava passar como fechado.
node -e '
  const fs=require("fs"), p=process.argv[1];
  const e=JSON.parse(fs.readFileSync(p,"utf8"));
  e.design={status:"aprovado",em:"2026-09-02"}; e.plano={status:"ok",em:"2026-09-02"};
  e.executar={status:"ok",em:"2026-09-02",reaberto_por:{estagio:"verificar",data:"2026-09-02"}};
  e.revisar={status:"ok",em:"2026-09-02"};
  fs.writeFileSync(p,JSON.stringify(e,null,2));
' "$S/docs/rainforest/estado/r148.json"
L9="$(E9 listar 2>&1 | grep 'r148')"
if printf '%s' "$L9" | grep -q -- '-> executar'; then ok=$((ok+1)); echo "  ok    executar reaberto e o proximo, mesmo com status ok"; else falhou=$((falhou+1)); echo "  FALHA executar reaberto deveria ser o proximo; veio: $L9"; fi
exige 2 "verificar nao fecha por cima de executar reaberto" E9 marcar --slug r148 --estagio verificar --status ok --json '{"comando":"x","saida":"y"}'
exige 2 "e o exigir concorda com o marcar" E9 exigir --slug r148 --estagio verificar

echo
echo "== 10. cobertura enxerga PASTA e portao DATADO (D8) =="
# Dois defeitos achados ao fechar o fluxo aclopar-ponytail, com o `marcar revisar`
# recusando por creep os dez arquivos que o plano declarava.
#
#   (a) `globMatches` comparava literalmente qualquer padrao sem `*`. Um plano com
#       `arquivos: scripts/fixtures/escada/` cobria ZERO arquivos — caminho de
#       pasta nunca e igual a caminho de arquivo.
#   (b) A isencao do portao era `docs/rainforest/portoes/<slug>.md`, mas portao
#       nasce datado. O arquivo que REGISTRA a verificacao do fluxo era acusado de
#       creep desse mesmo fluxo.
#
# Mesma forma da secao 6: repositorio git de verdade, senao nao ha diff e o
# `creep` recusa antes de chegar no codigo alvo.
D="$(novo_sandbox)"; DW="$(cygpath -m "$D" 2>/dev/null || printf '%s' "$D")"
mkdir -p "$D/docs/rainforest/design" "$D/docs/rainforest/planos" "$D/docs/rainforest/portoes"
cp "$REAL_D" "$D/docs/rainforest/design/t.md"
# A tarefa 1 do plano passa a declarar uma PASTA em vez de um arquivo.
sed 's|^arquivos: `scripts/conferir-esteira.cjs`$|arquivos: `src/pedacos/`|' \
  "$REAL_P" > "$D/docs/rainforest/planos/t.md"
git -C "$D" init -q . >/dev/null 2>&1
git -C "$D" config user.email t@t; git -C "$D" config user.name t
git -C "$D" add docs >/dev/null 2>&1; git -C "$D" commit -qm base >/dev/null 2>&1
BASE_D="$(git -C "$D" rev-parse HEAD 2>/dev/null)"
# commit A: um arquivo DENTRO da pasta declarada
mkdir -p "$D/src/pedacos"
echo "conteudo" > "$D/src/pedacos/um.cjs"
git -C "$D" add src >/dev/null 2>&1; git -C "$D" commit -qm dentro-da-pasta >/dev/null 2>&1
DENTRO="$(git -C "$D" rev-parse HEAD 2>/dev/null)"
# commit B: o portao DATADO deste slug
echo "# portao" > "$D/docs/rainforest/portoes/2026-09-08-t.md"
git -C "$D" add docs >/dev/null 2>&1; git -C "$D" commit -qm portao-datado >/dev/null 2>&1
PORTAO="$(git -C "$D" rev-parse HEAD 2>/dev/null)"
# commit C: arquivo FORA de qualquer declaracao — o contraste que prova que a
# cobertura por pasta nao virou "aceita tudo".
echo "conteudo" > "$D/src/outra-pasta.cjs"
git -C "$D" add src >/dev/null 2>&1; git -C "$D" commit -qm fora >/dev/null 2>&1
FORA="$(git -C "$D" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_D" ] && [ -n "$FORA" ] && [ "$BASE_D" != "$FORA" ]; then
  exige 0 "pasta declarada no plano cobre arquivo abaixo dela" \
    env RFM_ESTADO_ROOT="$DW" node "$CHECADOR" creep --slug t --base "$BASE_D" --head "$DENTRO"
  exige 0 "portao DATADO do proprio slug e isento" \
    env RFM_ESTADO_ROOT="$DW" node "$CHECADOR" creep --slug t --base "$DENTRO" --head "$PORTAO"
  exige 2 "arquivo fora de toda declaracao continua sendo creep" \
    env RFM_ESTADO_ROOT="$DW" node "$CHECADOR" creep --slug t --base "$PORTAO" --head "$FORA"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$D"

echo
echo "== 10b. caminho acentuado nao vira creep falso (Issue #423) =="
# Com `core.quotepath=true` (padrao do git), `git diff --name-only` devolve
# `"src/Servi\303\247o/um.cjs"` entre aspas e o plano declara `src/Serviço/` em
# UTF-8: a comparacao falhava e o `marcar revisar` recusava por creep. O sandbox
# FORCA quotepath=true no config local para o caso morder mesmo em maquina cujo
# config global ja desliga — o conserto (`-c core.quotepath=false`) vence o local.
D="$(novo_sandbox)"; DW="$(cygpath -m "$D" 2>/dev/null || printf '%s' "$D")"
mkdir -p "$D/docs/rainforest/design" "$D/docs/rainforest/planos"
cp "$REAL_D" "$D/docs/rainforest/design/t.md"
sed 's|^arquivos: `scripts/conferir-esteira.cjs`$|arquivos: `src/Serviço/`|' \
  "$REAL_P" > "$D/docs/rainforest/planos/t.md"
git -C "$D" init -q . >/dev/null 2>&1
git -C "$D" config user.email t@t; git -C "$D" config user.name t
git -C "$D" config core.quotepath true
git -C "$D" add docs >/dev/null 2>&1; git -C "$D" commit -qm base >/dev/null 2>&1
BASE_A="$(git -C "$D" rev-parse HEAD 2>/dev/null)"
mkdir -p "$D/src/Serviço"
echo "conteudo" > "$D/src/Serviço/um.cjs"
git -C "$D" add src >/dev/null 2>&1; git -C "$D" commit -qm acentuado >/dev/null 2>&1
ACENTO="$(git -C "$D" rev-parse HEAD 2>/dev/null)"
if [ -n "$BASE_A" ] && [ -n "$ACENTO" ] && [ "$BASE_A" != "$ACENTO" ]; then
  exige 0 "pasta acentuada declarada cobre o arquivo do diff" \
    env RFM_ESTADO_ROOT="$DW" node "$CHECADOR" creep --slug t --base "$BASE_A" --head "$ACENTO"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$D"

echo
echo "== 11. isencao de relatorios/ (Issue #196) =="
# A pasta `relatorios/` contem registros do fluxo, nao entrega do plano. Por construcao
# nao pode ter tarefa que a cubra: o relatorio se escreve DEPOIS que o fluxo fecha,
# e o plano ja foi validado e entrou no repositorio.
#
# Arquivo solto na raiz (`relatorio-solto.md`) continua creep — a isenção é
# específica à pasta `relatorios/`, e arquivo fora dela não é "registro do fluxo".
R="$(novo_sandbox)"; RW="$(cygpath -m "$R" 2>/dev/null || printf '%s' "$R")"
mkdir -p "$R/docs/rainforest/design" "$R/docs/rainforest/planos" "$R/relatorios"
cp "$REAL_D" "$R/docs/rainforest/design/t.md"
cp "$REAL_P" "$R/docs/rainforest/planos/t.md"
git -C "$R" init -q . >/dev/null 2>&1
git -C "$R" config user.email t@t; git -C "$R" config user.name t
git -C "$R" add docs >/dev/null 2>&1; git -C "$R" commit -qm base >/dev/null 2>&1
BASE_R="$(git -C "$R" rev-parse HEAD 2>/dev/null)"
# commit A: arquivo de relatorio dentro de relatorios/ (isento)
echo "# relatorio" > "$R/relatorios/2026-09-08-zerar-issues.md"
git -C "$R" add relatorios >/dev/null 2>&1; git -C "$R" commit -qm relatorio-em-pasta >/dev/null 2>&1
REL_PASTA="$(git -C "$R" rev-parse HEAD 2>/dev/null)"
# commit B: arquivo de relatorio na raiz (nao isento)
echo "# relatorio solto" > "$R/relatorio-solto.md"
git -C "$R" add relatorio-solto.md >/dev/null 2>&1; git -C "$R" commit -qm relatorio-solto >/dev/null 2>&1
REL_SOLTO="$(git -C "$R" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_R" ] && [ -n "$REL_SOLTO" ] && [ "$BASE_R" != "$REL_SOLTO" ]; then
  exige 0 "relatorios/2026-09-08-x.md e isento do creep" \
    env RFM_ESTADO_ROOT="$RW" node "$CHECADOR" creep --slug t --base "$BASE_R" --head "$REL_PASTA"
  exige 2 "relatorio-solto.md na raiz continua creep" \
    env RFM_ESTADO_ROOT="$RW" node "$CHECADOR" creep --slug t --base "$REL_PASTA" --head "$REL_SOLTO"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$R"

echo
echo "== 12. mutacoes: validacao de mutacoes do plano (D9) =="
# Fonte com mutacao que MORRE: inverte a logica, bateria fica vermelha
mkdir -p "$S/src" "$S/docs/rainforest/planos" "$S/docs/rainforest/design"
cat > "$S/src/teste-mutacao-morre.js" << 'EOF'
function ok(x) {
  if (x === 1) return true;
  return false;
}
module.exports = { ok };
EOF

# Fonte com mutacao que SOBREVIVE: comentario que nao afeta logica
cat > "$S/src/teste-mutacao-sobrevive.js" << 'EOF'
function check() {
  // comentario importante
  return true;
}
module.exports = { check };
EOF

# Bateria para fonte que MORRE
cat > "$S/bateria-morre.sh" << 'EOF'
#!/bin/bash
node -e "const { ok } = require('./src/teste-mutacao-morre.js'); process.exit(ok(1) ? 0 : 1)"
EOF
chmod +x "$S/bateria-morre.sh"

# Bateria para fonte que SOBREVIVE (sempre passa)
cat > "$S/bateria-sobrevive.sh" << 'EOF'
#!/bin/bash
node -e "const { check } = require('./src/teste-mutacao-sobrevive.js'); process.exit(check() ? 0 : 1)"
EOF
chmod +x "$S/bateria-sobrevive.sh"

# Design
cat > "$S/docs/rainforest/design/t-mutacao-morre.md" << 'EOF'
# Design Morre

## Objetivo
Teste

## Decisões fechadas
- **D1 — teste**

## Avaliado e descartado
teste

## Fora de escopo
teste

## Em aberto
teste
EOF

cat > "$S/docs/rainforest/design/t-mutacao-sobrevive.md" << 'EOF'
# Design Sobrevive

## Objetivo
Teste

## Decisões fechadas
- **D1 — teste**

## Avaliado e descartado
teste

## Fora de escopo
teste

## Em aberto
teste
EOF

# Plano: mutacao que MORRE (bateria vermelha com mutacao)
cat > "$S/docs/rainforest/planos/t-mutacao-morre.md" << 'EOF'
# Plano Morre

### 1. Tarefa com mutacao que morre

atende: D1

mutacao:
  arquivo: `src/teste-mutacao-morre.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `bash bateria-morre.sh`
EOF

# Plano: mutacao que SOBREVIVE (bateria fica verde)
cat > "$S/docs/rainforest/planos/t-mutacao-sobrevive.md" << 'EOF'
# Plano Sobrevive

### 1. Tarefa com mutacao que sobrevive

atende: D1

mutacao:
  arquivo: `src/teste-mutacao-sobrevive.js`
  de: `// comentario importante`
  para: `// comentario mutado`
  bateria: `bash bateria-sobrevive.sh`
EOF

# Plano com `mutacao: n/a`
cat > "$S/docs/rainforest/planos/t-mutacao-na.md" << 'EOF'
# Plano N/A

### 1. Tarefa com mutacao n/a

atende: D1

mutacao: n/a
motivo: Nao ha como inverter o comportamento
EOF

exige 1 "mutacao sobrevive sai exit != 0" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-sobrevive

exige 0 "mutacao que morre sai exit 0" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-morre

exige 0 "mutacao n/a sai exit 0" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-na

# Verifica saida com `mutante sobreviveu`
exige_msg "mutante sobreviveu" "saida menciona mutante sobreviveu" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-sobrevive

# enxertos-fork D2: o fechamento diz a causa e cita a tarefa.
exige_msg "mutações: mutante sobrevivente na(s) tarefa(s) 1" "fechamento cita o mutante sobrevivente" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-sobrevive

# Verifica saida com `vermelho`
exige_msg "vermelho" "saida menciona vermelho" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-morre

# Verifica saida com `pulada`
exige_msg "pulada" "saida menciona pulada" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-mutacao-na


echo
echo "== 13. mutacoes: timeout declarado e razao da pulada (D9) =="
# Bateria legitimamente LENTA. Sem `timeout:` no bloco, o conferir-mutacao mata o
# baseline no teto e a tarefa vira `pulada (nao mensuravel)` — a mesma palavra que
# ele usa para baseline vermelho e para `--de` ambiguo. Foi assim que a cobertura
# da tarefa 3 do plano zerar-issues sumiu em silencio por tres rodadas.
cat > "$S/src/teste-lento.js" <<'EOF'
function ok(x) {
  if (x === 1) return true;
  return false;
}
module.exports = { ok };
EOF

cat > "$S/bateria-lenta.sh" <<'EOF'
#!/bin/bash
sleep 2
node -e "process.exit(require(String.fromCharCode(46,47)+'src/teste-lento.js').ok(1) ? 0 : 1)"
EOF

cat > "$S/docs/rainforest/planos/t-lenta-com-timeout.md" <<'EOF'
# Plano Lenta Com Timeout

### 1. Tarefa cuja bateria e lenta, mas declara timeout

atende: D1

mutacao:
  arquivo: `src/teste-lento.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `bash bateria-lenta.sh`
  timeout: 60000
EOF

# Com `timeout:` declarado, o valor chega ao conferir-mutacao e a bateria cabe.
exige 0 "bloco com timeout: deixa a bateria lenta rodar" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-lenta-com-timeout

exige_msg "vermelho" "bateria lenta com timeout sai vermelho" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-lenta-com-timeout

# Teto de 1 ms no bloco: o timeout declarado tem de CHEGAR la, e a prova de que
# chega e ele estourar. Sem repasse, esta tarefa sairia vermelha como a de cima.
cat > "$S/docs/rainforest/planos/t-timeout-curto.md" <<'EOF'
# Plano Timeout Curto

### 1. Tarefa com teto pequeno demais

atende: D1

mutacao:
  arquivo: `src/teste-lento.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `bash bateria-lenta.sh`
  timeout: 1
EOF

exige_msg "estourou o teto de 1 ms" "timeout do bloco chega ao conferir-mutacao" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-timeout-curto

# A razao do conferir-mutacao passa a sair NA LINHA da pulada, em vez de ficar
# engolida pelo `stdio: pipe`.
cat > "$S/docs/rainforest/planos/t-de-nao-casa.md" <<'EOF'
# Plano De Nao Casa

### 1. Tarefa cujo `de:` nao existe no fonte

atende: D1

mutacao:
  arquivo: `src/teste-lento.js`
  de: `linha que nao existe em lugar nenhum`
  para: `outra linha`
  bateria: `bash bateria-lenta.sh`
EOF

exige_msg "o trecho --de não existe no fonte" "a pulada carrega a razao do conferir-mutacao" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-de-nao-casa

# Issue #281: `de nao encontrado` e' falha de medicao, nao sucesso. O plano
# t-de-nao-casa (acima) tem UMA tarefa com mutacao declarada e nao aplicada;
# antes deste conserto o subcomando saia exit 0 mesmo assim.
exige 1 "de nao encontrado reprova (Issue #281)" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-de-nao-casa

# enxertos-fork D2: sem medicao nao e mutante sobrevivente.
exige_msg "mutações: sem medição na(s) tarefa(s) 1" "fechamento diz que nao houve medicao" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-de-nao-casa
exige_sem_msg "mutante sobrevivente" "sem medicao nao fala em mutante sobrevivente" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-de-nao-casa

# enxertos-fork D2: processo que nao chegou a rodar vai para a lista de ambiente. A caixa
# troca so o executavel da catraca por um que morre como o Windows (ou o sinal) mata.
CX_AMB="$S/caixa-ambiente"; mkdir -p "$CX_AMB/scripts/lib" "$CX_AMB/hooks/lib"
cp "$RAIZ/scripts/"*.cjs "$CX_AMB/scripts/"; cp "$RAIZ/scripts/lib/"*.cjs "$CX_AMB/scripts/lib/"; cp "$RAIZ/hooks/lib/"*.cjs "$CX_AMB/hooks/lib/"
mv "$CX_AMB/scripts/conferir-mutacao.cjs" "$CX_AMB/scripts/catraca-real.cjs"
cat > "$CX_AMB/scripts/conferir-mutacao.cjs" <<'EOF'
module.exports = require('./catraca-real.cjs');
if (require.main === module) {
  if (process.platform === 'win32') process.exit(0xC0000142);
  process.kill(process.pid, 'SIGKILL');
}
EOF
exige_msg "tarefa 1: pulada (ambiente: " "processo que nao iniciou sai como ambiente" \
  env RFM_ESTADO_ROOT="$S" node "$CX_AMB/scripts/conferir-fluxo.cjs" mutacoes --slug t-de-nao-casa
exige_msg "mutações: o ambiente não rodou a bateria na(s) tarefa(s) 1" "fechamento manda conferir o ambiente" \
  env RFM_ESTADO_ROOT="$S" node "$CX_AMB/scripts/conferir-fluxo.cjs" mutacoes --slug t-de-nao-casa
exige_sem_msg "sem medição" "ambiente nao sai como sem medicao" \
  env RFM_ESTADO_ROOT="$S" node "$CX_AMB/scripts/conferir-fluxo.cjs" mutacoes --slug t-de-nao-casa
exige 1 "ambiente reprova com exit 1" \
  env RFM_ESTADO_ROOT="$S" node "$CX_AMB/scripts/conferir-fluxo.cjs" mutacoes --slug t-de-nao-casa

echo
echo "== 13b. mutacoes: bateria com nota entre parenteses colada (Issue #254) =="
# Entrada real da Issue #254: `bateria: \`node hooks/testa-portaria-manifesto.cjs\` (tarefa 6)`.
# O `(tarefa 6)` e' nota para humano e nao pode virar parte do comando
# executado. Bateria trivial sempre-verde: o que importa aqui e' que o
# comando extraido seja exatamente o que esta entre as crases, sem a nota.
cat > "$S/bateria-sempre-verde.sh" <<'EOF'
#!/bin/bash
exit 0
EOF

cat > "$S/docs/rainforest/planos/t-bateria-com-nota.md" <<'EOF'
# Plano Bateria Com Nota

### 1. Tarefa cujo `bateria:` tem nota entre parenteses colada

atende: D1

mutacao:
  arquivo: `src/teste-mutacao-morre.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `bash bateria-sempre-verde.sh` (tarefa 6)
EOF

SAIDA_NOTA="$(env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-bateria-com-nota 2>&1)"
if printf '%s\n' "$SAIDA_NOTA" | grep -qE 'RECUSADO|nao encontrado|not found|ENOENT'; then
  falhou=$((falhou+1)); printf '  FALHA bateria com nota entre parenteses: saida contem erro de comando:\n%s\n' "$SAIDA_NOTA"
else
  ok=$((ok+1)); printf '  ok    bateria com nota entre parenteses nao gera RECUSADO nem erro de comando (Issue #254)\n'
fi

exige_msg "mutante sobreviveu" "bateria com nota entre parenteses roda so' o comando puro, sem a nota (Issue #254)" \
  env RFM_ESTADO_ROOT="$S" node "$CHECADOR" mutacoes --slug t-bateria-com-nota

echo
echo "== 13c. mutacoes: raiz: por tarefa e razao sem rotulo (Issue #379) =="
# Monorepo de caixa: a bateria `node --test test/x.test.js` so existe relativa a
# `app/`. Sem `raiz:` a catraca rodava na raiz do repo e a tarefa saia `pulada`.
MONO="$(novo_sandbox)"; MONOW="$(cygpath -m "$MONO" 2>/dev/null || printf '%s' "$MONO")"
mkdir -p "$MONO/app/src" "$MONO/app/test" "$MONO/docs/rainforest/planos" "$MONO/docs/rainforest/design"
cat > "$MONO/app/src/x.js" <<'EOF'
function ok(x) {
  if (x === 1) return true;
  return false;
}
module.exports = { ok };
EOF
cat > "$MONO/app/test/x.test.js" <<'EOF'
const test = require('node:test');
const assert = require('node:assert');
const { ok } = require('../src/x.js');
test('ok(1) e verdadeiro', () => assert.strictEqual(ok(1), true));
EOF
cat > "$MONO/docs/rainforest/planos/t-raiz-app.md" <<'EOF'
# Plano Raiz App

### 1. Tarefa de monorepo cuja bateria so existe dentro do app

atende: D1

mutacao:
  arquivo: `src/x.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `node --test test/x.test.js`
  raiz: `app`
EOF
exige_msg "tarefa 1: vermelho" "mutacoes com raiz: de app roda a bateria dentro do app" \
  env RFM_ESTADO_ROOT="$MONOW" node "$CHECADOR" mutacoes --slug t-raiz-app
exige 0 "mutacoes com raiz: de app sai exit 0" \
  env RFM_ESTADO_ROOT="$MONOW" node "$CHECADOR" mutacoes --slug t-raiz-app

# Controle: o mesmo bloco sem `raiz:` segue como sempre (raiz do repo, e nela a
# bateria nao existe -> pulada).
sed '/^  raiz:/d' "$MONO/docs/rainforest/planos/t-raiz-app.md" > "$MONO/docs/rainforest/planos/t-sem-raiz.md"
exige_msg "tarefa 1: pulada" "mutacoes sem raiz: segue rodando na raiz do repo" \
  env RFM_ESTADO_ROOT="$MONOW" node "$CHECADOR" mutacoes --slug t-sem-raiz

# `cobertura` recusa `raiz:` que nao e pasta existente, citando a pasta.
restaura
sed -i 's|^  bateria: `bash scripts/testa-conferir-fluxo.sh`$|&\n  raiz: `nao-existe`|' "$P"
exige 2 "cobertura com raiz: nao-existe recusa" CHK cobertura --slug t
exige_msg "raiz:.*pasta existente: nao-existe" "cobertura com raiz: nao-existe cita a pasta" CHK cobertura --slug t
restaura

# Razao sem rotulo: `arquivo:` inexistente faz o conferir-mutacao sair 1 com
# `erro: --arquivo nao existe: <caminho>` no stderr, sem RECUSADO/MUTACAO NAO
# APLICADA/BATERIA SEM VEREDITO. Modo natural, sem ponto de injecao novo.
cat > "$MONO/docs/rainforest/planos/t-erro-sem-rotulo.md" <<'EOF'
# Plano Erro Sem Rotulo

### 1. Tarefa cujo arquivo nao existe

atende: D1

mutacao:
  arquivo: `src/nao-existe.js`
  de: `if (x === 1) return true;`
  para: `if (x === 1) return false;`
  bateria: `node --test test/x.test.js`
  raiz: `app`
EOF
exige_msg "pulada (erro de execução) — erro: --arquivo não existe" "pulada por erro sem rotulo traz a linha do erro" \
  env RFM_ESTADO_ROOT="$MONOW" node "$CHECADOR" mutacoes --slug t-erro-sem-rotulo

echo "== 14. ambiente: git fora do PATH (D5, 2026-09-12) =="
# `creep` chama `git diff` via execFileSync. Sem `git` no PATH do processo
# filho, o `spawnSync` interno devolve ENOENT — isso e' ambiente, nao "sem
# creep" (que seria uma aprovacao por falta de dado) nem "creep encontrado"
# (nao ha diff nenhum para ler). `env PATH=<so o dir do node>` restringe o
# PATH so' para este comando; a bateria continua com o PATH original.
NODE_DIR="$(dirname "$(command -v node)")"
if git -C "$RAIZ" cat-file -e e1a6824^{commit} 2>/dev/null && git -C "$RAIZ" cat-file -e ff1fd3c^{commit} 2>/dev/null; then
  exige 69 "git fora do PATH -> creep sai 69, nao 0/1/2" \
    env PATH="$NODE_DIR" node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira --base e1a6824 --head ff1fd3c
  exige_msg '^nao-verificavel: git nao encontrado' "a PRIMEIRA linha do stderr e' nao-verificavel" \
    env PATH="$NODE_DIR" node "$CHECADOR" creep --slug decisao-que-evapora-na-esteira --base e1a6824 --head ff1fd3c
else
  echo "  (pulado: commits de referencia ausentes neste clone)"
fi

echo
echo "== 15. creep: emenda repetindo ### N. e isencao de reguas/ e skills/*/references/ (Issue #279) =="
# extrairArquivos parava no PRIMEIRO `###`/`##` depois de entrar na tarefa, entao
# uma emenda que repete `### 1.` mais adiante no documento (separada por uma
# `### 2.` no meio) nunca era lida: o `break` encerrava a varredura do documento
# inteiro, nao so o modo "dentro da tarefa". Mesma forma da secao 10/11: repositorio
# git de verdade, senao nao ha diff e o `creep` recusa antes de chegar no codigo alvo.
E="$(novo_sandbox)"; EW="$(cygpath -m "$E" 2>/dev/null || printf '%s' "$E")"
mkdir -p "$E/docs/rainforest/planos" "$E/docs/rainforest/reguas" \
  "$E/skills/exemplo/references" "$E/skills/outra/references"
cat > "$E/docs/rainforest/planos/t.md" <<'PLANO_EOF'
# Plano t

## Tarefas

### 1. Tarefa original
arquivos: `a.js`

### 2. Outra tarefa
arquivos: `x.js`

### 1. Tarefa original (emenda)
arquivos: `b.js`

### 3. Skill exemplo
arquivos: `skills/exemplo/SKILL.md`
PLANO_EOF
git -C "$E" init -q . >/dev/null 2>&1
git -C "$E" config user.email t@t; git -C "$E" config user.name t
git -C "$E" add docs >/dev/null 2>&1; git -C "$E" commit -qm base >/dev/null 2>&1
BASE_E="$(git -C "$E" rev-parse HEAD 2>/dev/null)"
# commit A: so' toca o arquivo declarado na SEGUNDA ocorrencia de `### 1.` (emenda)
echo "conteudo" > "$E/b.js"
git -C "$E" add b.js >/dev/null 2>&1; git -C "$E" commit -qm so-emenda >/dev/null 2>&1
EMENDA="$(git -C "$E" rev-parse HEAD 2>/dev/null)"
# commit B: regua nova, sem tarefa nenhuma declarando o caminho
echo "# regua" > "$E/docs/rainforest/reguas/exemplo.md"
git -C "$E" add docs >/dev/null 2>&1; git -C "$E" commit -qm regua >/dev/null 2>&1
REGUA="$(git -C "$E" rev-parse HEAD 2>/dev/null)"
# commit C: references/ da skill CUJO SKILL.md esta em arquivos: (isento)
echo "# algo" > "$E/skills/exemplo/references/algo.md"
git -C "$E" add skills >/dev/null 2>&1; git -C "$E" commit -qm skill-isenta >/dev/null 2>&1
SKILL_ISENTO="$(git -C "$E" rev-parse HEAD 2>/dev/null)"
# commit D: references/ de skill cujo SKILL.md NAO esta em arquivos: de tarefa
# nenhuma — continua creep, prova de que a isencao e' condicional.
echo "# algo" > "$E/skills/outra/references/algo.md"
git -C "$E" add skills >/dev/null 2>&1; git -C "$E" commit -qm skill-nao-isenta >/dev/null 2>&1
SKILL_NAO_ISENTO="$(git -C "$E" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_E" ] && [ -n "$SKILL_NAO_ISENTO" ] && [ "$BASE_E" != "$SKILL_NAO_ISENTO" ]; then
  exige 0 "arquivo coberto so pela ### 1. repetida (emenda, #279)" \
    env RFM_ESTADO_ROOT="$EW" node "$CHECADOR" creep --slug t --base "$BASE_E" --head "$EMENDA"
  exige 0 "docs/rainforest/reguas/ e isento do creep (#279)" \
    env RFM_ESTADO_ROOT="$EW" node "$CHECADOR" creep --slug t --base "$EMENDA" --head "$REGUA"
  exige 0 "skills/exemplo/references/ e isento quando SKILL.md esta em arquivos: (#279)" \
    env RFM_ESTADO_ROOT="$EW" node "$CHECADOR" creep --slug t --base "$REGUA" --head "$SKILL_ISENTO"
  exige 2 "skills/outra/references/ continua creep sem SKILL.md em arquivos: (#279)" \
    env RFM_ESTADO_ROOT="$EW" node "$CHECADOR" creep --slug t --base "$SKILL_ISENTO" --head "$SKILL_NAO_ISENTO"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi
rm -rf "$E"

echo
echo "== 16. cobertura recusa plano que o executar nao consome (#397) =="
# Base: o plano de 2026-08-21 ja serializado (copia_novo_p), que passa. Cada caso
# muda UMA coisa e exige a recusa com a mensagem dela; o ultimo mostra que o
# plano intocado segue passando — sem ele, todo caso passaria por qualquer motivo.
Q="$(novo_sandbox)"; QW="$(cygpath -m "$Q" 2>/dev/null || printf '%s' "$Q")"
mkdir -p "$Q/docs/rainforest/design" "$Q/docs/rainforest/planos" "$Q/docs/rainforest/varredura"
QD="$Q/docs/rainforest/design/t.md"; QP="$Q/docs/rainforest/planos/t.md"
QCHK(){ RFM_ESTADO_ROOT="$QW" node "$CHECADOR" "$@"; }
cp "$NOVO_D" "$QD"; copia_novo_p "$NOVO_P" "$Q/base.md"
qbase(){ cp "$Q/base.md" "$QP"; }
# Troca so dentro da tarefa N: `qtarefa N 'perl-subst'`.
qtarefa(){ node -e '
    const fs = require("fs"), [p, n, de, para] = process.argv.slice(1);
    const s = fs.readFileSync(p, "utf8"), ini = s.search(new RegExp("^### " + n + "\\. ", "m"));
    const fimRel = s.slice(ini + 4).search(/^### /m), fim = fimRel < 0 ? s.length : ini + 4 + fimRel;
    const bloco = s.slice(ini, fim);
    if (!bloco.includes(de)) { console.error("qtarefa: " + de + " nao esta na tarefa " + n); process.exit(1); }
    fs.writeFileSync(p, s.slice(0, ini) + bloco.replace(de, para) + s.slice(fim));
  ' "$QP" "$1" "$2" "$3"; }

qbase
exige 0 "plano serializado passa (controle)" QCHK cobertura --slug t

qbase; qtarefa 1 "depende de: nenhuma" "depende de: 2"
exige_msg "aviso: tarefa 1\. .*marca paralela: sim e depende de: 2" "o aviso diz paralela com dependencia (emenda D2: aviso, nao recusa)" QCHK cobertura --slug t

qbase; qtarefa 1 'arquivos: `hooks/lib/contexto-sessao.cjs`' 'arquivos: `scripts/conferir-mutacao.cjs`, `hooks/lib/contexto-sessao.cjs`'
exige 2 "duas paralelas com o mesmo caminho em arquivos: recusam" QCHK cobertura --slug t
exige_msg "compartilham arquivos: scripts/conferir-mutacao.cjs" "a recusa nomeia o caminho em comum" QCHK cobertura --slug t

qbase; qtarefa 1 'arquivos: `hooks/lib/contexto-sessao.cjs`' 'arquivos: `scripts/conferir-*.cjs`, `hooks/lib/contexto-sessao.cjs`'
exige 2 "glob de uma paralela que casa caminho literal de outra recusa" QCHK cobertura --slug t

qbase; qtarefa 1 "[tipo: implementar]" "[tipo: implementacao]"
exige 2 "tipo fora do vocabulario recusa" QCHK cobertura --slug t
exige_msg "tipo: implementacao" "a recusa cita o tipo" QCHK cobertura --slug t

qbase; qtarefa 1 "depende de: nenhuma" "prioridade: alta
depende de: nenhuma"
exige 2 "chave desconhecida no corpo da tarefa recusa" QCHK cobertura --slug t
exige_msg "campo desconhecido: prioridade" "a recusa nomeia a chave" QCHK cobertura --slug t

qbase; qtarefa 1 'arquivos: `hooks/lib/contexto-sessao.cjs`' 'arquivos: `../fora.cjs`, `hooks/lib/contexto-sessao.cjs`'
exige 2 "arquivos: com ../ recusa" QCHK cobertura --slug t
qbase; qtarefa 1 'arquivos: `hooks/lib/contexto-sessao.cjs`' 'arquivos: `C:/fora/x.cjs`, `hooks/lib/contexto-sessao.cjs`'
exige 2 "arquivos: com caminho absoluto recusa" QCHK cobertura --slug t

# `de:` contado no `arquivo:` (relativo a raiz do projeto): 2x recusa; 0x avisa.
mkdir -p "$Q/src"; printf 'const a = 1;\nconst a = 1;\nconst b = 2;\n' > "$Q/src/alvo.cjs"
qbase; qtarefa 1 'arquivo: `hooks/lib/contexto-sessao.cjs`' 'arquivo: `src/alvo.cjs`'
qtarefa 1 'de: a comparação de `cwd` normalizado que decide co-locação' 'de: const a = 1;'
exige 2 "de: que casa 2 vezes no arquivo recusa" QCHK cobertura --slug t
exige_msg "aparece 2 vezes" "a recusa traz a contagem" QCHK cobertura --slug t
qbase; qtarefa 1 'arquivo: `hooks/lib/contexto-sessao.cjs`' 'arquivo: `src/alvo.cjs`'
qtarefa 1 'de: a comparação de `cwd` normalizado que decide co-locação' 'de: const c = 3;'
exige 0 "de: que casa 0 vezes so avisa (codigo a nascer)" QCHK cobertura --slug t
exige_msg "ainda nao casa" "e o aviso diz que ainda nao casa" QCHK cobertura --slug t
qbase; qtarefa 1 'arquivo: `hooks/lib/contexto-sessao.cjs`' 'arquivo: `src/alvo.cjs`'
qtarefa 1 'de: a comparação de `cwd` normalizado que decide co-locação' 'de: const b = 2;'
exige 0 "de: que casa 1 vez passa" QCHK cobertura --slug t

echo
echo
echo "== 8. globsIsentos: a lista de isentos do creep, exportada =="
GI='const g=require(process.argv[1]).globsIsentos({slug:"s-x",design:null,plano:null,globsDoPlano:["skills/limpar/SKILL.md"]});'
exige 0 "globsIsentos inclui o estado do proprio fluxo" \
  node -e "$GI process.exit(g.includes('docs/rainforest/estado/s-x.json')?0:1)" "$CHECADOR"
exige 0 "globsIsentos inclui relatorios/ e references/ da skill declarada" \
  node -e "$GI process.exit(g.includes('relatorios/')&&g.includes('skills/limpar/references/')?0:1)" "$CHECADOR"
exige 0 "globsIsentos usa design e plano reais quando vieram, nao os derivados do slug" \
  node -e "const g=require(process.argv[1]).globsIsentos({slug:'s-x',design:'d/real.md',plano:'p/real.md',globsDoPlano:[]});process.exit(g[0]==='d/real.md'&&g[1]==='p/real.md'&&!g.includes('docs/rainforest/design/s-x.md')?0:1)" "$CHECADOR"

echo
echo "== 8b. globMatches ancora sempre: * e ? nao cruzam / (#518, D5) =="
GM="$RAIZ/scripts/lib/camadas.cjs"
exige 0 "src/* nao casa src/a/b.txt (dois niveis)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('src/a/b.txt','src/*')===false?0:1)" "$GM"
exige 0 "*.md nao casa docs/x.md (pasta acima)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('docs/x.md','*.md')===false?0:1)" "$GM"
exige 0 "*.md casa x.md (raiz)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('x.md','*.md')===true?0:1)" "$GM"
exige 0 "src/* casa src/b.txt (um nivel)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('src/b.txt','src/*')===true?0:1)" "$GM"

# Metacaracteres de regex sao literais (#518, volta 2): colchetes, parenteses e + nao quebram
exige 0 "app/[id]/** casa app/[id]/page.tsx (colchetes literais)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('app/[id]/page.tsx','app/[id]/**')===true?0:1)" "$GM"
exige 0 "src/novo (1)/*.prw casa src/novo (1)/x.prw (parenteses literais)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('src/novo (1)/x.prw','src/novo (1)/*.prw')===true?0:1)" "$GM"
exige 0 "c++/* casa c++/x.txt (sem SyntaxError)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('c++/x.txt','c++/*')===true?0:1)" "$GM"
# ? e um caractere que nao cruza / (o titulo da 8b promete isso)
exige 0 "a?.txt casa ab.txt (? e um caractere)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('ab.txt','a?.txt')===true?0:1)" "$GM"
exige 0 "a?.txt NAO casa a/b.txt (? nao cruza /)" \
  node -e "const g=require(process.argv[1]).globMatches; process.exit(g('a/b.txt','a?.txt')===false?0:1)" "$GM"

echo
echo "== 17. #498: mutacoes com --gravar-flake grava o flake do baseline =="
# Caixa com estado REAL (estado.cjs iniciar) e um plano de uma tarefa cuja bateria
# tem exit VARIAVEL: contador FORA da caixa, senao a catraca (que faz copia da raiz)
# recomecaria do zero. Sequencia 1 0 1 1: baseline vermelho, nova tentativa verde
# (flake), pos-mutacao vermelho nas duas (o mutante morre).
# Caixa criada com mktemp direto, no pai: `$(novo_sandbox)` roda em subshell e o
# trap de EXIT nao veria o diretorio.
G="$(mktemp -d)"; SANDBOXES+=("$G"); GW="$(cygpath -m "$G" 2>/dev/null || printf '%s' "$G")"
GC="$(mktemp -d)"; SANDBOXES+=("$GC"); GCW="$(cygpath -m "$GC" 2>/dev/null || printf '%s' "$GC")"
mkdir -p "$G/docs/rainforest/planos" "$G/docs/rainforest/design"
printf 'const alvo = 1;\n' > "$G/fonte.cjs"
cat > "$G/bat.sh" <<'FIM'
n=$(cat "$CNT" 2>/dev/null || echo 0); n=$((n+1)); echo "$n" > "$CNT"
arr=($SEQ); i=$((n-1)); [ "$i" -ge "${#arr[@]}" ] && i=$((${#arr[@]}-1))
v="${arr[$i]}"
if [ "$v" = "0" ]; then echo "ok: 5   falhou: 0"; else echo "ok: 4   falhou: 1"; fi
exit "$v"
FIM
cat > "$G/docs/rainforest/planos/g.md" <<'EOF'
# Plano Gravar Flake

### 1. Tarefa com bateria de exit variavel

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `alvo = 1`
  para: `alvo = 0`
  bateria: `bash bat.sh`
EOF
GE(){ RFM_ESTADO_ROOT="$GW" node "$ESTADO" "$@"; }
for s in g-com g-sem; do
  GE iniciar --slug "$s" >/dev/null 2>&1
  GE marcar --slug "$s" --estagio design --status aprovado >/dev/null 2>&1
  GE marcar --slug "$s" --estagio plano --status ok >/dev/null 2>&1
  GE exigir --slug "$s" --estagio executar >/dev/null 2>&1
done

# (a) com --gravar-flake: sai 0, mostra o vermelho e grava o flake da tarefa 1
rm -f "$GC/contador"
SAIDA_A="$(env SEQ="1 0 1 1" CNT="$GCW/contador" RFM_ESTADO_ROOT="$GW" node "$CHECADOR" mutacoes --slug g-com --tarefa 1 --plano "$GW/docs/rainforest/planos/g.md" --gravar-flake 2>"$G/err-a.txt")"
RC_A=$?
exige 0 "(a) mutacoes --gravar-flake sai 0" test "$RC_A" -eq 0
if printf '%s\n' "$SAIDA_A" | grep -q "tarefa 1: vermelho"; then
  ok=$((ok+1)); echo "  ok    (a) stdout traz 'tarefa 1: vermelho'"
else
  falhou=$((falhou+1)); echo "  FALHA (a) stdout sem 'tarefa 1: vermelho': $SAIDA_A"
fi
exige 0 "(a) bateria rodou as 4 voltas da sequencia (1 0 1 1)" test "$(cat "$GC/contador" 2>/dev/null)" = 4
exige 0 "(a) o estado g-com ganha executar.flakes com [{tarefa:1, gate:'catraca: ...'}]" \
  node -e 'const fs=require("fs");const e=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const f=(e.executar||{}).flakes||[];process.exit(f.length===1&&f[0].tarefa===1&&String(f[0].gate).startsWith("catraca: ")?0:1)' \
  "$GW/docs/rainforest/estado/g-com.json"

# (b) SEM --gravar-flake, contador zerado: sai 0 e o estado nao ganha flake
rm -f "$GC/contador"
SAIDA_B="$(env SEQ="1 0 1 1" CNT="$GCW/contador" RFM_ESTADO_ROOT="$GW" node "$CHECADOR" mutacoes --slug g-sem --tarefa 1 --plano "$GW/docs/rainforest/planos/g.md" 2>"$G/err-b.txt")"
RC_B=$?
exige 0 "(b) mutacoes sem --gravar-flake sai 0" test "$RC_B" -eq 0
if printf '%s\n' "$SAIDA_B" | grep -q "tarefa 1: vermelho"; then
  ok=$((ok+1)); echo "  ok    (b) stdout traz 'tarefa 1: vermelho'"
else
  falhou=$((falhou+1)); echo "  FALHA (b) stdout sem 'tarefa 1: vermelho': $SAIDA_B"
fi
exige 0 "(b) o estado g-sem NAO ganha executar.flakes" \
  node -e 'const fs=require("fs");const e=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const f=(e.executar||{}).flakes||[];process.exit(f.length===0?0:1)' \
  "$GW/docs/rainforest/estado/g-sem.json"

# (c) #498 (revisão 1): tarefa com `raiz: app` numa caixa SEM RFM_ESTADO_ROOT e SEM
# CLAUDE_PROJECT_DIR. O estado mora no TOPO (cwd da caixa); bateria e arquivo ficam em
# app/. Antes do --raiz-estado o flake ia para app/docs/... (que não existe) e o topo
# ficava sem nada. A variável some só no comando, e o cd fica dentro desta subshell.
HC="$(mktemp -d)"; SANDBOXES+=("$HC"); HW="$(cygpath -m "$HC" 2>/dev/null || printf '%s' "$HC")"
HCC="$(mktemp -d)"; SANDBOXES+=("$HCC"); HCW="$(cygpath -m "$HCC" 2>/dev/null || printf '%s' "$HCC")"
mkdir -p "$HC/app" "$HC/docs/rainforest/planos"
printf 'const alvo = 1;\n' > "$HC/app/fonte.cjs"
cat > "$HC/app/bat.sh" <<'FIM'
n=$(cat "$CNT" 2>/dev/null || echo 0); n=$((n+1)); echo "$n" > "$CNT"
arr=($SEQ); i=$((n-1)); [ "$i" -ge "${#arr[@]}" ] && i=$((${#arr[@]}-1))
v="${arr[$i]}"
if [ "$v" = "0" ]; then echo "ok: 5   falhou: 0"; else echo "ok: 4   falhou: 1"; fi
exit "$v"
FIM
cat > "$HC/docs/rainforest/planos/h.md" <<'EOF'
# Plano Raiz Flake

### 1. Tarefa de app com bateria de exit variavel

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `alvo = 1`
  para: `alvo = 0`
  bateria: `bash bat.sh`
  raiz: `app`
EOF
HE(){ (cd "$HC" && env -u RFM_ESTADO_ROOT -u CLAUDE_PROJECT_DIR node "$ESTADO" "$@"); }
HE iniciar --slug h-raiz >/dev/null 2>&1
HE marcar --slug h-raiz --estagio design --status aprovado >/dev/null 2>&1
HE marcar --slug h-raiz --estagio plano --status ok >/dev/null 2>&1
HE exigir --slug h-raiz --estagio executar >/dev/null 2>&1

rm -f "$HCC/contador"
SAIDA_C="$(cd "$HC" && env -u RFM_ESTADO_ROOT -u CLAUDE_PROJECT_DIR SEQ="1 0 1 1" CNT="$HCW/contador" node "$CHECADOR" mutacoes --slug h-raiz --tarefa 1 --plano "$HW/docs/rainforest/planos/h.md" --raiz-codigo "$HW" --gravar-flake 2>"$HCC/err.txt")"
RC_C=$?
exige 0 "(c) mutacoes com raiz: app e --gravar-flake, sem variavel de estado, sai 0" test "$RC_C" -eq 0
if printf '%s\n' "$SAIDA_C" | grep -q "tarefa 1: vermelho"; then
  ok=$((ok+1)); echo "  ok    (c) stdout traz 'tarefa 1: vermelho'"
else
  falhou=$((falhou+1)); echo "  FALHA (c) stdout sem 'tarefa 1: vermelho': $SAIDA_C"
fi
exige 0 "(c) o estado do TOPO ganha executar.flakes com tarefa 1" \
  node -e 'const fs=require("fs");const e=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const f=(e.executar||{}).flakes||[];process.exit(f.length===1&&f[0].tarefa===1&&String(f[0].gate).startsWith("catraca: ")?0:1)' \
  "$HW/docs/rainforest/estado/h-raiz.json"
exige 0 "(c) app/ nao ganha pasta de estado" test ! -e "$HC/app/docs/rainforest/estado"

echo
echo "== 18. corpo do PR isento (#575) e plano lido do estado quando avulso (#571) =="
# O corpo do PR (`<plano>.pr.md`) e' texto do `fechar`: editado depois do
# `verificar`, nao pode virar creep. E o plano com sufixo de marco
# (`<slug>-m1.md`) gravado em `plano.doc` tem de ser achado sem `--plano`.
P="$(novo_sandbox)"; PW="$(cygpath -m "$P" 2>/dev/null || printf '%s' "$P")"
mkdir -p "$P/docs/rainforest/design" "$P/docs/rainforest/planos" "$P/docs/rainforest/estado"
cp "$REAL_D" "$P/docs/rainforest/design/t.md"
cp "$REAL_P" "$P/docs/rainforest/planos/t.md"
cp "$REAL_D" "$P/docs/rainforest/design/m.md"
cp "$REAL_P" "$P/docs/rainforest/planos/m-m1.md"
printf '{"plano":{"status":"ok","doc":"docs/rainforest/planos/m-m1.md"}}\n' > "$P/docs/rainforest/estado/m.json"
git -C "$P" init -q . >/dev/null 2>&1
git -C "$P" config user.email t@t; git -C "$P" config user.name t
git -C "$P" add docs >/dev/null 2>&1; git -C "$P" commit -qm base >/dev/null 2>&1
BASE_P="$(git -C "$P" rev-parse HEAD 2>/dev/null)"
echo "# corpo" > "$P/docs/rainforest/planos/t.pr.md"
git -C "$P" add docs >/dev/null 2>&1; git -C "$P" commit -qm corpo-t >/dev/null 2>&1
CORPO_T="$(git -C "$P" rev-parse HEAD 2>/dev/null)"
echo "# corpo" > "$P/docs/rainforest/planos/m-m1.pr.md"
git -C "$P" add docs >/dev/null 2>&1; git -C "$P" commit -qm corpo-m >/dev/null 2>&1
CORPO_M="$(git -C "$P" rev-parse HEAD 2>/dev/null)"
echo "# corpo de outro" > "$P/docs/rainforest/planos/outro.pr.md"
git -C "$P" add docs >/dev/null 2>&1; git -C "$P" commit -qm corpo-outro >/dev/null 2>&1
CORPO_OUTRO="$(git -C "$P" rev-parse HEAD 2>/dev/null)"

if [ -n "$BASE_P" ] && [ -n "$CORPO_OUTRO" ] && [ "$BASE_P" != "$CORPO_OUTRO" ]; then
  exige 0 "(#575) planos/t.pr.md do proprio slug nao e creep" \
    env RFM_ESTADO_ROOT="$PW" node "$CHECADOR" creep --slug t --base "$BASE_P" --head "$CORPO_T"
  exige 2 "(#575) planos/outro.pr.md de outro slug continua creep" \
    env RFM_ESTADO_ROOT="$PW" node "$CHECADOR" creep --slug t --base "$CORPO_M" --head "$CORPO_OUTRO"
  exige 0 "(#571) creep sem --plano le planos/m-m1.md do estado e isenta m-m1.pr.md" \
    env RFM_ESTADO_ROOT="$PW" node "$CHECADOR" creep --slug m --base "$CORPO_T" --head "$CORPO_M"
  exige_msg "passe --plano <caminho>" "(#571) recusa de plano ausente cita --plano" \
    env RFM_ESTADO_ROOT="$PW" node "$CHECADOR" creep --slug sem-plano --base "$BASE_P" --head "$CORPO_T"
  exige_msg "tarefa 1: pulada" "(#571) mutacoes sem --plano acha planos/m-m1.md pelo estado" \
    env RFM_ESTADO_ROOT="$PW" node "$CHECADOR" mutacoes --slug m
  # Raiz alcancada por junction (Windows) ou symlink: a cerca do plano.doc usa
  # realpath, e devolver o realpath fazia o `rel()` contra a RAIZ lexical sair
  # com `..`, acusando o plano do proprio fluxo como creep (revisao 1 do lote).
  JP="$(mktemp -u)"; JPW="$(cygpath -m "$JP" 2>/dev/null || printf '%s' "$JP")"
  if command -v cygpath >/dev/null 2>&1; then
    MSYS2_ARG_CONV_EXCL="*" cmd /c mklink /J "$(cygpath -w "$JP")" "$(cygpath -w "$P")" >/dev/null 2>&1
  else
    ln -s "$P" "$JP"
  fi
  if [ -d "$JP/docs" ]; then
    exige 0 "(#571) com a raiz numa junction, creep sem --plano continua isentando m-m1.pr.md" \
      env RFM_ESTADO_ROOT="$JPW" node "$CHECADOR" creep --slug m --base "$CORPO_T" --head "$CORPO_M"
    if command -v cygpath >/dev/null 2>&1; then MSYS2_ARG_CONV_EXCL="*" cmd /c rmdir "$(cygpath -w "$JP")" >/dev/null 2>&1; else rm -f "$JP"; fi
  else
    echo "  FALHA nao consegui criar a junction/symlink da raiz"; falhou=$((falhou+1))
  fi
  exige_msg "plano não existe: .*planos.x[.]md" "(#571) plano.doc fora da raiz nao e seguido (cai no padrao)" \
    bash -c 'printf "{\"plano\":{\"doc\":\"../fora/m-m1.md\"}}\n" > "$1/docs/rainforest/estado/x.json"; mkdir -p "$1/../fora"; cp "$1/docs/rainforest/planos/m-m1.md" "$1/../fora/m-m1.md"; env RFM_ESTADO_ROOT="$1" node "$2" mutacoes --slug x 2>&1; rm -rf "$1/../fora"' _ "$PW" "$CHECADOR"
else
  echo "  FALHA nao consegui montar o repositorio de fixture"; falhou=$((falhou+1))
fi

echo "== 18b. D6 (#606): baseline medido uma vez por bateria =="
# Duas tarefas na MESMA bateria, cada uma mutando um trecho do mesmo fonte. A bateria
# acrescenta uma linha ao contador a cada execucao e fica vermelha so com o fonte mutado.
# Cada tarefa vermelha roda a bateria 3 vezes: baseline, pos-mutacao e confirmacao.
# Sem repasse sao 2 x 3 = 6 linhas; com repasse, 1 baseline + 2 x 2 = 5. O contador
# fica FORA da caixa (senao a copia de cada rodada o herdaria), como na secao 17.
conta_linhas(){ if [ -f "$1" ]; then wc -l < "$1" | tr -d ' '; else echo 0; fi; }
DC="$(mktemp -d)"; SANDBOXES+=("$DC"); DCW="$(cygpath -m "$DC" 2>/dev/null || printf '%s' "$DC")"

D6="$(mktemp -d)"; SANDBOXES+=("$D6"); D6W="$(cygpath -m "$D6" 2>/dev/null || printf '%s' "$D6")"
mkdir -p "$D6/docs/rainforest/planos"
printf 'const alvo = 1;\nconst outro = 2;\n' > "$D6/fonte.cjs"
cat > "$D6/bat.sh" <<'FIM'
echo x >> "$CNT"
if grep -q MUTADO fonte.cjs; then echo "ok: 4   falhou: 1"; exit 1; fi
echo "ok: 5   falhou: 0"
exit 0
FIM
cp "$D6/bat.sh" "$D6/bat2.sh"
cat > "$D6/docs/rainforest/planos/d6.md" <<'PLANO'
# Plano D6 mesma bateria

### 1. Primeira tarefa na bateria compartilhada

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const alvo = 1;`
  para: `const alvo = 1; // MUTADO`
  bateria: `bash bat.sh`

### 2. Segunda tarefa na mesma bateria

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const outro = 2;`
  para: `const outro = 2; // MUTADO`
  bateria: `bash bat.sh`
PLANO
# Mesmo plano, mas a segunda tarefa aponta para outra bateria (bat2.sh, mesmo conteudo).
awk 'BEGIN{n=0} /bateria: `bash bat.sh`/{n++; if(n==2){sub(/bat.sh/,"bat2.sh")}} {print}' "$D6/docs/rainforest/planos/d6.md" > "$D6/docs/rainforest/planos/d6-bat.md"

rm -f "$DC/contador"
SAIDA_D6="$(env CNT="$DCW/contador" RFM_ESTADO_ROOT="$D6W" node "$CHECADOR" mutacoes --slug d6 --plano "$D6W/docs/rainforest/planos/d6.md" --raiz-codigo "$D6W" 2>"$DC/err.txt")"
RC_D6=$?
exige 0 "duas tarefas na mesma bateria: baseline roda uma vez (5 rodadas, nao 6)" \
  test "$(conta_linhas "$DC/contador")" -eq 5
exige 0 "(d6) mutacoes sai 0 com as duas tarefas vermelhas" test "$RC_D6" -eq 0
exige 0 "(d6) a saida traz 'tarefa 1: vermelho' e 'tarefa 2: vermelho'" \
  bash -c 'printf "%s\n" "$1" | grep -q "tarefa 1: vermelho" && printf "%s\n" "$1" | grep -q "tarefa 2: vermelho"' _ "$SAIDA_D6"

# Vizinho 1 (plano): baterias DIFERENTES nao compartilham baseline — 6 linhas.
rm -f "$DC/contador"
SAIDA_BD="$(env CNT="$DCW/contador" RFM_ESTADO_ROOT="$D6W" node "$CHECADOR" mutacoes --slug d6bd --plano "$D6W/docs/rainforest/planos/d6-bat.md" --raiz-codigo "$D6W" 2>"$DC/err-bd.txt")"
RC_BD=$?
exige 0 "vizinho: baterias diferentes medem cada uma o seu baseline (6 linhas)" \
  test "$(conta_linhas "$DC/contador")" -eq 6
exige 0 "(d6bd) mutacoes sai 0" test "$RC_BD" -eq 0

# Vizinho 2 (plano): `no-lugar: sim` nas duas tarefas mede o baseline a cada uma — 6 linhas.
# Repositorio git real, com o fonte commitado e limpo (o modo no lugar exige isso).
NL="$(mktemp -d)"; SANDBOXES+=("$NL"); NLW="$(cygpath -m "$NL" 2>/dev/null || printf '%s' "$NL")"
printf 'const alvo = 1;\nconst outro = 2;\n' > "$NL/fonte.cjs"
cp "$D6/bat.sh" "$NL/bat.sh"
mkdir -p "$NL/docs/rainforest/planos"
cat > "$NL/docs/rainforest/planos/d6-nl.md" <<'PLANO'
# Plano D6 no lugar

### 1. Primeira tarefa no lugar

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const alvo = 1;`
  para: `const alvo = 1; // MUTADO`
  bateria: `bash bat.sh`
  no-lugar: sim

### 2. Segunda tarefa no lugar

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const outro = 2;`
  para: `const outro = 2; // MUTADO`
  bateria: `bash bat.sh`
  no-lugar: sim
PLANO
git init -q "$NL"
( cd "$NL" && git add -A && git -c user.email=t@t.t -c user.name=t commit -q -m base ) >/dev/null 2>&1

rm -f "$DC/contador"
SAIDA_NL="$(env CNT="$DCW/contador" RFM_ESTADO_ROOT="$NLW" node "$CHECADOR" mutacoes --slug d6nl --plano "$NLW/docs/rainforest/planos/d6-nl.md" --raiz-codigo "$NLW" 2>"$DC/err-nl.txt")"
RC_NL=$?
exige 0 "vizinho: no-lugar nas duas tarefas mede o baseline a cada uma (6 linhas)" \
  test "$(conta_linhas "$DC/contador")" -eq 6
exige 0 "(d6nl) mutacoes sai 0 com as duas tarefas vermelhas" test "$RC_NL" -eq 0

# Raiz diferente na MESMA bateria (achado 2 da revisao 1, lote B tarefa 8): duas tarefas com
# `bateria: bash bat.sh`, uma em appA e outra em appB. A chave do baseline inclui a raiz, entao
# cada raiz mede o seu baseline: 1+2 por raiz = 6 linhas. Sem a raiz na chave, a segunda
# tarefa reaproveitaria o baseline da primeira e sairiam 5, como no caso D6 acima.
RZ="$(mktemp -d)"; SANDBOXES+=("$RZ"); RZW="$(cygpath -m "$RZ" 2>/dev/null || printf '%s' "$RZ")"
mkdir -p "$RZ/appA" "$RZ/appB" "$RZ/docs/rainforest/planos"
printf 'const alvo = 1;\n' > "$RZ/appA/fonte.cjs"
printf 'const alvo = 1;\n' > "$RZ/appB/fonte.cjs"
cp "$D6/bat.sh" "$RZ/appA/bat.sh"
cp "$D6/bat.sh" "$RZ/appB/bat.sh"
cat > "$RZ/docs/rainforest/planos/rz.md" <<'PLANO'
# Plano raiz diferente na mesma bateria

### 1. Tarefa na appA

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const alvo = 1;`
  para: `const alvo = 1; // MUTADO`
  bateria: `bash bat.sh`
  raiz: `appA`

### 2. Tarefa na appB

atende: D1

mutacao:
  arquivo: `fonte.cjs`
  de: `const alvo = 1;`
  para: `const alvo = 1; // MUTADO`
  bateria: `bash bat.sh`
  raiz: `appB`
PLANO

rm -f "$DC/contador"
SAIDA_RZ="$(env CNT="$DCW/contador" RFM_ESTADO_ROOT="$RZW" node "$CHECADOR" mutacoes --slug rz --plano "$RZW/docs/rainforest/planos/rz.md" --raiz-codigo "$RZW" 2>"$DC/err-rz.txt")"
RC_RZ=$?
exige 0 "raiz diferente na mesma bateria: cada raiz mede o seu baseline (6 linhas, nao 5)" \
  test "$(conta_linhas "$DC/contador")" -eq 6
exige 0 "(rz) mutacoes sai 0 com as duas tarefas vermelhas" test "$RC_RZ" -eq 0
exige 0 "(rz) a saida traz 'tarefa 1: vermelho' e 'tarefa 2: vermelho'" \
  bash -c 'printf "%s\n" "$1" | grep -q "tarefa 1: vermelho" && printf "%s\n" "$1" | grep -q "tarefa 2: vermelho"' _ "$SAIDA_RZ"

echo "-----------------------------------------"
echo "ok: $ok   falhou: $falhou"
[ "$falhou" -eq 0 ]
