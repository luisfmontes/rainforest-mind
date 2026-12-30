#!/bin/bash
# Bateria do cwd-efetivo.cjs. Testa resolução do diretório efetivo
# onde comandos Bash rodam, seguindo `cd` e `git -C`.
# Uso: bash hooks/testa-cwd-efetivo.sh

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT

# Script Node para rodar os testes
TESTE_JS="$RAIZ/teste.js"
cat > "$TESTE_JS" << 'NODESCRIPT'
const path = require("path");
const fs = require("fs");
const { resolverCwdEfetivo, cwdPorSegmento, extrairUltimoDirGit, toplevelConfinado, normalizarMsys } = require(process.argv[2]);
const { execSync } = require("child_process");

let ok = 0, falhou = 0;

function test(nome, fn) {
  try {
    fn();
    ok++;
    console.log(`  ok   ${nome}`);
  } catch (e) {
    falhou++;
    console.log(`  FALHA ${nome}: ${e.message}`);
  }
}

function eq(obtido, esperado, msg) {
  if (obtido !== esperado) {
    throw new Error(`${msg}: esperava '${esperado}', veio '${obtido}'`);
  }
}

// Cria estrutura de teste
const testDir = process.argv[3];
const testA = path.join(testDir, "test-a");
const testB = path.join(testDir, "projeto");
const testD = path.join(testDir, "test-d");
const repoPai = path.join(testDir, "repo-pai");
const subdir = path.join(repoPai, "subdir");
// S1 (rodada 10, lote 3): dir REAL com til no meio (formato 8.3), para o
// teste (b2) continuar existindo em disco depois do fix "destino que nao
// existe vira incerto" — sem isso o fixture sintetico do Issue #16 (que
// nunca existiu de verdade) passaria a marcar incerto por um motivo NOVO
// (nao existe em disco), mascarando o que o teste queria provar (til no
// meio nao e expansao de home).
const dir8Dot3 = path.join(testDir, "PROGRA~1");
const dir8Dot3Project = path.join(dir8Dot3, "project");

fs.mkdirSync(testA, { recursive: true });
fs.mkdirSync(testB, { recursive: true });
fs.mkdirSync(testD, { recursive: true });
fs.mkdirSync(repoPai, { recursive: true });
fs.mkdirSync(dir8Dot3Project, { recursive: true });
fs.mkdirSync(subdir, { recursive: true });

// Setup repo para teste (e)
try {
  execSync(`git init -q "${repoPai}"`, { stdio: "ignore" });
  execSync(`git -C "${repoPai}" config user.email t@t`, { stdio: "ignore" });
  execSync(`git -C "${repoPai}" config user.name t`, { stdio: "ignore" });
  execSync(`git -C "${repoPai}" config commit.gpgsign false`, { stdio: "ignore" });
  fs.writeFileSync(path.join(repoPai, "arquivo.txt"), "x\n");
  execSync(`git -C "${repoPai}" add .`, { stdio: "ignore" });
  execSync(`git -C "${repoPai}" commit -qm base`, { stdio: "ignore" });
} catch (e) {
  // ignore
}

console.log("== Caso (a): cd <dir> && git commit resolve <dir> como cwd efetivo ==");
test("(a) cd resolve para dir", () => {
  const cmd = `cd '${testA}' && git commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testA, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (b): cd C:/PROJETO/x && git commit NÃO vira incerto ==");
test("(b) cd resolve sem marcar incerto", () => {
  const cmd = `cd '${testB}' && git commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testB, "cwd");
  eq(result.incerto, false, "incerto");
});

// Teste adicional (fixture Issue #16): caminho com til no meio (formato 8.3)
// O til no meio NÃO é expansão de home — não marca incerto
test("(b2) caminho 8.3 com til no meio NÃO marca incerto", () => {
  const cmd = `cd '${dir8Dot3Project}' && git commit`;
  const result = resolverCwdEfetivo(cmd, dir8Dot3);
  // Sem incerteza, resolve o caminho completo (dir existe de verdade —
  // S1 exige isso pra nao confundir "til no meio" com "nao existe em disco")
  eq(result.cwd, dir8Dot3Project, "cwd");
  eq(result.incerto, false, "incerto=false com til no meio");
});

console.log();
console.log("== Caso (c): cd ~/algo && git commit vira incerto ==");
test("(c) cd ~ marca incerto", () => {
  const cmd = "cd ~/algo && git commit";
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.incerto, true, "incerto deve ser true");
});

console.log();
console.log("== Caso (d): git -C <dir> commit resolve <dir> direto ==");
test("(d) git -C resolve para dir", () => {
  const cmd = `git -C '${testD}' commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testD, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (e): confinamento — git -C <subdir-sem-.git-proprio> ==");
test("(e) subdir sem .git próprio não é confinado", () => {
  const result = toplevelConfinado(subdir);
  eq(result.ok, false, "ok");
});

test("(e2) repo principal com .git é confinado", () => {
  const result = toplevelConfinado(repoPai);
  eq(result.ok, true, "ok");
});

console.log();
console.log("== Caso (f): git -C <wt> -C <principal> resolve o ÚLTIMO ==");
test("(f) múltiplos -C: o último vence", () => {
  const cmd = `git -C '${testA}' -C '${testB}' commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testB, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (g): echo \"; cd <lixo>\" resolve o cwd INICIAL ==");
test("(g) ; dentro de aspas duplas não é separador", () => {
  const cmd = `echo "; cd '${testD}'" && git commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testDir, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (h): echo '; cd <lixo>' resolve o cwd INICIAL ==");
test("(h) ; dentro de aspas simples não é separador", () => {
  const cmd = `echo '; cd ${testD}' && git commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, testDir, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (i): cd \"<dir com espaco>\" resolve o dir com espaco ==");
test("(i) cd com aspas duplas e espaço resolve corretamente", () => {
  const dirComEspaco = path.join(testDir, "dir com espaço");
  fs.mkdirSync(dirComEspaco, { recursive: true });
  const cmd = `cd "${dirComEspaco}" && git commit`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.cwd, dirComEspaco, "cwd");
  eq(result.incerto, false, "incerto");
});

console.log();
console.log("== Caso (j): (cd X && y) e subshell/grupo — vira INCERTO (rodada 4, lote 3) ==");
test("(j) (cd X && y) marca incerto", () => {
  const cmd = `(cd '${testD}' && y)`;
  const result = resolverCwdEfetivo(cmd, testDir);
  eq(result.incerto, true, "incerto deve ser true");
});

console.log();
console.log("== Caso (k): cwdPorSegmento devolve o cwd de CADA segmento (H1, rodada 5) ==");
test("(k) cd A && x && cd B -> [A, A, B]", () => {
  const cmd = `cd '${testA}' && x && cd '${testB}'`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 3, "numero de segmentos");
  eq(r[0].cwd, testA, "cwd do segmento 0 (cd A)");
  eq(r[1].cwd, testA, "cwd do segmento 1 (x, sem cd)");
  eq(r[2].cwd, testB, "cwd do segmento 2 (cd B)");
  eq(r[0].incerto, false, "incerto do segmento 0");
  eq(r[2].incerto, false, "incerto do segmento 2");
});

console.log();
console.log("== Caso (l): pushd move como cd, popd desfaz (H2, rodada 5) ==");
test("(l) pushd A && x -> cwd A no segmento do x", () => {
  const cmd = `pushd '${testA}' && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[1].cwd, testA, "cwd apos pushd");
  eq(r[1].incerto, false, "incerto apos pushd resolvivel");
});
test("(l2) pushd A && popd && x -> volta ao cwd inicial", () => {
  const cmd = `pushd '${testA}' && popd && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[2].cwd, testDir, "cwd apos popd desfazer o pushd");
  eq(r[2].incerto, false, "incerto apos popd com pushd correspondente");
});
test("(l3) popd sem pushd correspondente vira INCERTO", () => {
  const cmd = `popd && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[0].incerto, true, "popd sem pushd marca incerto");
  eq(r[1].incerto, true, "incerto propaga para o segmento seguinte");
});

console.log();
console.log("== Caso (m): env -C muda o cwd SO daquele comando (H2, rodada 5) ==");
test("(m) env -C A cmd -> cwd A so no proprio segmento", () => {
  const cmd = `env -C '${testA}' x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[0].cwd, testA, "cwd do segmento do env -C");
  eq(r[0].incerto, false, "incerto");
});
test("(m2) env -C A cmd && y -> NAO persiste para o segmento seguinte", () => {
  const cmd = `env -C '${testA}' x && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[1].cwd, testDir, "cwd do segmento seguinte volta ao inicial");
});

console.log();
console.log("== Caso (n): '&' simples separa segmento, sem confundir com '&&' (K1, rodada 6, lote 3) ==");
test("(n) echo hi & cd A; x -> 3 segmentos, o 3o com cwd A", () => {
  const cmd = `echo hi & cd '${testA}'; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 3, "numero de segmentos");
  eq(r[2].cwd, testA, "cwd do 3o segmento");
});
test("(o) x 2>&1 && cd A && y -> 3 segmentos, o 3o cwd A (2>&1 nao separa)", () => {
  const cmd = `x 2>&1 && cd '${testA}' && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 3, "numero de segmentos");
  eq(r[2].cwd, testA, "cwd do 3o segmento");
});

console.log();
console.log("== Caso (p): git \"por posicao de comando\", nao substring (K2, rodada 6, lote 3) ==");
test('(p) grep -C 3 "gitignore" . && git add -A -> 2o segmento cwd inicial, incerto false', () => {
  const cmdGit = "g" + "it";
  const cmd = `grep -rn -C 3 "gitignore" . && ${cmdGit} add -A`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testDir, "cwd do 2o segmento (git de verdade, sem -C)");
  eq(r[1].incerto, false, "incerto do 2o segmento");
});
test("(q) git -C X status && y -> 1o segmento cwd X, 2o cwd inicial (nao persiste)", () => {
  const cmdGit = "g" + "it";
  const cmd = `${cmdGit} -C '${testA}' status && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].cwd, testA, "cwd do 1o segmento (git -C X)");
  eq(r[1].cwd, testDir, "cwd do 2o segmento NAO herda o -C do 1o");
});

// (p) e (q) so afirmavam o cwd do segmento SEGUINTE ao grep — a mutacao
// `comandoEhGit` -> `seg.includes("git")` (K2) so muda o cwd do PROPRIO
// segmento do grep (o -C do grep, ali, nao persiste para o segmento
// seguinte de qualquer jeito), e nada acima cobria isso: a catraca
// `conferir-mutacao` ficou verde (rodada 6, lote 3, 2026-09-03).
test('(p2) grep -C 3 "gitignore" . sozinho -> 1 segmento, cwd inicial (isola comandoEhGit)', () => {
  const cmd = `grep -rn -C 3 "gitignore" .`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 1, "numero de segmentos");
  eq(r[0].cwd, testDir, "cwd do unico segmento (grep nao e git; com a mutacao viraria <cwd>/3)");
  eq(r[0].incerto, false, "incerto do segmento");
});
test('(p3) grep -C 3 "gitignore" . && git add -A -> o 1o segmento (grep) TAMBEM cwd inicial', () => {
  const cmdGit = "g" + "it";
  const cmd = `grep -rn -C 3 "gitignore" . && ${cmdGit} add -A`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].cwd, testDir, "cwd do 1o segmento (grep; com a mutacao viraria <cwd>/3)");
  eq(r[0].incerto, false, "incerto do 1o segmento");
});

console.log();
console.log("== Caso (r): P5 (rodada 8, lote 3) — \\cd, command cd, builtin cd tambem movem o cwd ==");
test("(r) \\cd A && x -> 2o segmento com cwd A (barra escapa alias/funcao)", () => {
  const cmd = `\\cd '${testA}' && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos o \\cd)");
});
test("(r2) command cd A && x -> 2o segmento com cwd A", () => {
  const cmd = `command cd '${testA}' && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos o command cd)");
});
test("(r3) builtin cd A && x -> 2o segmento com cwd A", () => {
  const cmd = `builtin cd '${testA}' && x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos o builtin cd)");
});

console.log();
console.log("== Caso (s): P1 (rodada 8, lote 3) — env -u nao pode parar comandoEhGit na propria flag ==");
test("(s) env -u FOO git -C A status && y -> 1o segmento cwd A, 2o cwd inicial (nao persiste)", () => {
  const cmdGit = "g" + "it";
  const cmd = `env -u FOO ${cmdGit} -C '${testA}' status && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].cwd, testA, "cwd do 1o segmento (git de verdade, atras de env -u FOO)");
  eq(r[1].cwd, testDir, "cwd do 2o segmento NAO herda o -C do 1o");
});

console.log();
console.log("== Caso (t): R1 (rodada 9, lote 3) — env -C/--chdir por tokens, qualquer ordem de flags ==");
test("(t) env -u FOO --chdir=A git status && y -> 1o segmento cwd A, 2o cwd inicial", () => {
  const cmdGit = "g" + "it";
  const cmd = `env -u FOO --chdir=${testA} ${cmdGit} status && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].cwd, testA, "cwd do 1o segmento (env --chdir apos -u FOO)");
  eq(r[1].cwd, testDir, "cwd do 2o segmento nao herda o --chdir do 1o");
});
test("(t2) env -i -C A x -> cwd A so no proprio segmento", () => {
  const cmd = `env -i -C '${testA}' x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[0].cwd, testA, "cwd do segmento do env -i -C (flag sem valor antes)");
  eq(r[0].incerto, false, "incerto");
});

console.log();
console.log("== Caso (u): R3 (rodada 9, lote 3) — movedores do PowerShell (Set-Location/sl/Push-Location/Pop-Location) ==");
test("(u) Set-Location A; x -> 2o segmento com cwd A", () => {
  const cmd = `Set-Location '${testA}'; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos Set-Location)");
});
test("(u2) sl -Path A; x -> 2o segmento com cwd A", () => {
  const cmd = `sl -Path '${testA}'; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos sl -Path)");
});
test("(u3) Push-Location A; x -> 2o segmento com cwd A", () => {
  const cmd = `Push-Location '${testA}'; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos Push-Location)");
});
test("(u4) Pop-Location; x -> sem Push-Location correspondente nesta linha, incerto", () => {
  const cmd = `Pop-Location; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].incerto, true, "Pop-Location sem Push-Location marca incerto");
  eq(r[1].incerto, true, "incerto propaga para o segmento seguinte");
});

console.log();
console.log("== Caso (v): S1 (8a revisao, rodada 10, lote 3) — sintaxe de dois-pontos e destino inexistente ==");
test("(v1) Set-Location -Path:A; x -> 2o segmento com cwd A (A existente na caixa)", () => {
  const cmd = `Set-Location -Path:${testA}; x`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[1].cwd, testA, "cwd do 2o segmento (apos Set-Location -Path: com dois-pontos)");
  eq(r[1].incerto, false, "incerto=false: A existe em disco");
});
test("(v2) Set-Location -Path:-x; y -> incerto (valor comeca com '-', nunca destino de verdade)", () => {
  const cmd = `Set-Location -Path:-x; y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 2, "numero de segmentos");
  eq(r[0].incerto, true, "Set-Location -Path:-x marca incerto");
  eq(r[1].incerto, true, "incerto propaga para o segmento seguinte");
});
test("(v3) cd /caminho/que/nao/existe && y -> incerto (destino nao existe em disco)", () => {
  const alvo = path.join(testDir, "caminho-que-nao-existe");
  const cmd = `cd '${alvo}' && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r[0].incerto, true, "cd para destino inexistente marca incerto");
  eq(r[1].incerto, true, "incerto propaga para o segmento seguinte");
});
test("(v4) mkdir novo && cd novo && y -> incerto (destino criado no mesmo comando, nao existe AINDA)", () => {
  const cmd = `mkdir novo && cd novo && y`;
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 3, "numero de segmentos");
  eq(r[1].incerto, true, "cd novo marca incerto: 'novo' nao existe no momento da analise");
  eq(r[2].incerto, true, "incerto propaga para o segmento seguinte (y)");
});

console.log();
console.log("== T1 (rodada 11, lote 3, 2026-09-04): timeout -s/-k na tabela de flags ==");
{
  const { tokensComAspas, posicaoDeComando } = require(path.join(path.dirname(process.argv[2]), "tokens-comando.cjs"));
  test("(t1) timeout -s TERM 30 git commit -m x -> posicao de comando e 'git'", () => {
    const toks = tokensComAspas("timeout -s TERM 30 git commit -m x");
    const i = posicaoDeComando(toks);
    eq(toks[i].v, "git", "token na posicao de comando");
  });
  test("(t2) timeout --signal=TERM 30 git ... -> 'git' (forma colada com =)", () => {
    const toks = tokensComAspas("timeout --signal=TERM 30 git status");
    const i = posicaoDeComando(toks);
    eq(toks[i].v, "git", "token na posicao de comando");
  });
  test("(t3) timeout -k 5 30 git ... -> 'git' (--kill-after curto)", () => {
    const toks = tokensComAspas("timeout -k 5 30 git status");
    const i = posicaoDeComando(toks);
    eq(toks[i].v, "git", "token na posicao de comando");
  });
}

console.log();
console.log("== rodada 19 (lote 3): extrairPrimeiroToken trata {}/() como fronteira ==");
{
  // Teste DIRETO em `desempacotarWrapperDeString` — sem passar por nenhum
  // segmentador (`segmentosComAspas`/`segmentosParaGate`) antes, que já
  // separam '&' de '{' sozinhos. Isso prova o mecanismo de
  // `extrairPrimeiroToken` por si só: os três gates (staging-total,
  // worktree, fechar-issue) hoje blindam esse caso ANTES de chegar aqui
  // (cada um separa '&{...}' em segmentos próprios antes de desempacotar),
  // então uma bateria que só passasse pelo gate inteiro não provaria que
  // ESTA função está corrigida — só que o resultado final está certo.
  const { desempacotarWrapperDeString } = require(path.join(path.dirname(process.argv[2]), "tokens-comando.cjs"));
  test("(w1) &{git checkout main} (colado, sem espaco) -> ilegivel (PowerShell)", () => {
    const r = desempacotarWrapperDeString("&{git checkout main}", { ferramenta: "PowerShell" });
    eq(r.ilegivel, true, "ilegivel deve ser true (call operator reconhecido apesar do '{' colado)");
  });
  test("(w2) &{ git checkout main } (espaco so por dentro) -> ilegivel (PowerShell)", () => {
    const r = desempacotarWrapperDeString("&{ git checkout main }", { ferramenta: "PowerShell" });
    eq(r.ilegivel, true, "ilegivel deve ser true");
  });
  test("(w3) & {git checkout main} (espaco antes do '{', regressao) -> ilegivel (PowerShell)", () => {
    const r = desempacotarWrapperDeString("& {git checkout main}", { ferramenta: "PowerShell" });
    eq(r.ilegivel, true, "ja funcionava antes do conserto — nao pode regredir");
  });
  test("(w4) contraprova: & sozinho em Bash NUNCA vira ilegivel por este motivo", () => {
    const r = desempacotarWrapperDeString("&{git checkout main}", { ferramenta: "Bash" });
    eq(r.ilegivel, false, "em Bash, '&' e separador de comando, nao call operator — super-bloquear aqui quebraria 'echo hi & git status'");
  });
}

console.log();
console.log("== Caso (r): nome de comando CITADO na posicao de comando conta (R20, rodada 20, lote 3) ==");
test('(r) "git" -C A add -A -> o -C do git citado move o cwd do segmento', () => {
  const cmd = '"git" -C ' + JSON.stringify(testA) + ' add -A';
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 1, "numero de segmentos");
  eq(r[0].cwd, testA, "cwd do segmento (git citado ainda e git)");
});
test('(r2) nome citado como ARGUMENTO nao move nada', () => {
  const cmd = 'grep -rn "git -C ' + testA + '" docs/';
  const r = cwdPorSegmento(cmd, testDir);
  eq(r.length, 1, "numero de segmentos");
  eq(r[0].cwd, testDir, "cwd do segmento (nada moveu)");
});

console.log();
console.log("== Caso (msys): normalizarMsys so converte /<letra>/... em win32 (D11) ==");
test("(msys-1) plataforma injetada 'linux': /c/proj/x volta INTACTO", () => {
  eq(normalizarMsys("/c/proj/x", "linux"), "/c/proj/x", "caminho fora do win32 nao muda");
});
test("(msys-2) plataforma injetada 'win32': /c/proj/x vira c:/proj/x", () => {
  eq(normalizarMsys("/c/proj/x", "win32"), "c:/proj/x", "caminho em win32 converte pra forma Windows");
});

console.log();
console.log("== #514 (P2): expansao de chaves em argumento nao e fronteira ==");
{
  const { segmentosComAspas } = require(process.argv[2]);
  const n = (c) => segmentosComAspas(c).length;
  test("(514a) echo a/{b,c}/d -> 1 segmento", () => eq(n("echo a/{b,c}/d"), 1, "argumento com chaves fica inteiro"));
  test("(514b) wc -l s/{a,b}/S.md; echo {1..3} -> 2 segmentos", () => eq(n("wc -l s/{a,b}/S.md; echo {1..3}"), 2, "so o ; separa"));
  test("(514c) {cd,x} em posicao de comando, no Bash, vira um segmento so (D1, #530)", () => eq(n("{cd,x}"), 1, "a chave expande, nao corta"));
  test("(514c) {cd,lib} && echo x, no Bash, move o cwd (a chave expandida e cd de verdade)", () => {
    const hooksDir = path.resolve(path.dirname(process.argv[2]), "..");
    const r = cwdPorSegmento("{cd,lib} && echo x", hooksDir);
    eq(path.resolve(r[r.length - 1].cwd), path.resolve(hooksDir, "lib"), "cwd final e hooks/lib");
  });
  test("(514c) {cd,x} em PowerShell continua cortando (bloco de script, nao expansao)", () => {
    eq(segmentosComAspas("{cd,x}", true).length > 1, true, "PowerShell nao expande chaves");
    const hooksDir = path.resolve(path.dirname(process.argv[2]), "..");
    const r = cwdPorSegmento("{cd,lib}; echo x", hooksDir, true);
    eq(path.resolve(r[r.length - 1].cwd), hooksDir, "PowerShell: {cd,lib} nao muda o cwd");
  });
  test("(514d) A=1 {cd,x} / then {cd,x} / then A=1 {cd,x} / ! {cd,x} viram um segmento so (D1, rodada 3)", () => {
    for (const c of ["A=1 {cd,x}", "then {cd,x}", "then A=1 {cd,x}", "! {cd,x}"]) eq(n(c), 1, c);
  });
  test("(514d) {cd,\"x\"} e {cd,'x'} com aspas dentro das chaves viram um segmento so (D1, rodada 3)", () => {
    eq(n('{cd,"x"} && echo y'), 2, 'aspa dupla: so o && separa');
    eq(n("{cd,'x'} && echo y"), 2, "aspa simples: so o && separa");
    eq(n('A=1 {cd,"x"}'), 1, "atribuicao antes, aspa dentro");
  });
  // #530 (D4) mudou esta asserção: `{cd,x}` em posição de comando é expansão
  // de chaves (`cd x`), não fronteira. Antes afirmava `n > 1` (cortava).
  test("(514c) {cd,x} em posicao de comando nao corta (#530, D4): e uma palavra so", () => eq(n("{cd,x}"), 1, "expansao de chaves inteira no segmento"));
  // #530 (D4) mudou esta asserção: as cinco formas viraram um segmento só. Antes
  // afirmavam `n > 1` (cortavam). O cwd delas fica na seção (#530) abaixo.
  test("(514d) A=1 {cd,x} / then {cd,x} / builtin {cd,x} nao cortam (#530, D4)", () => {
    for (const c of ["A=1 {cd,x}", "then {cd,x}", "then A=1 {cd,x}", "builtin {cd,x}", "env -i {cd,x}"]) eq(n(c), 1, c);
  });
  test("(514e) { cd x; } e &{git checkout main} continuam cortando", () => {
    eq(n("{ cd x; }") > 1, true, "grupo com espaco");
    eq(n("&{git checkout main}") > 1, true, "scriptblock do PowerShell");
  });
  test("(514f) chave sem , nem x..y, ou com $ dentro, continua cortando", () => {
    eq(n("echo {abc}") > 1, true, "sem virgula");
    eq(n("echo {a,$x}") > 1, true, "com $");
  });
}

console.log();
console.log("== (#530) rodada 3: git de caminho Windows sem aspas mantem o -C ==");
{
  // Achado 3 da revisao 2: `C:\Git\cmd\git.exe -C P status`, sem aspas. A normalizacao
  // apagava as barras, o git deixava de ser reconhecido e o `-C` se perdia (cwd = W).
  // A contrabarra vem de String.fromCharCode(92): sem ela o caso falha, e e isso que prova.
  const B = String.fromCharCode(92);
  const W = path.join(testDir, "wt-r3");
  const P = path.join(testDir, "p-r3");
  fs.mkdirSync(W, { recursive: true });
  fs.mkdirSync(P, { recursive: true });
  const Pf = P.split(B).join("/");
  const GIT_WIN = "C:" + B + "Git" + B + "cmd" + B + "git.exe";
  const primeiroCwd = (cmd) => cwdPorSegmento(cmd, W)[0].cwd;
  test("(r3a) caminho Windows sem aspas: git.exe -C P status -> cwd = P", () => {
    eq(primeiroCwd(GIT_WIN + " -C " + Pf + " status"), path.resolve(P), "cwd do segmento");
  });
  test("(r3b) caminho Windows sem aspas antes de '; codex exec x' -> cwd = P", () => {
    eq(primeiroCwd(GIT_WIN + " -C " + Pf + " status; codex exec x"), path.resolve(P), "cwd do primeiro segmento");
  });
  test("(r3c) contraprova: {git,-C,P,status} continua -> cwd = P", () => {
    eq(primeiroCwd("{git,-C," + Pf + ",status}"), path.resolve(P), "cwd do segmento");
  });
  test("(r3d) contraprova: 'git' -C P status continua -> cwd = P", () => {
    eq(primeiroCwd("'git' -C " + Pf + " status"), path.resolve(P), "cwd do segmento");
  });
}

console.log("== (#530) palavra de comando reconstruida: aspas, escape, ANSI-C e chaves ==");
{
  // W: worktree temporario (cwd inicial). P: outro diretorio existente.
  // P vai com barra normal: `{...}` nao aceita barra invertida dentro.
  const B = String.fromCharCode(92);
  const W = path.join(testDir, "wt-530");
  const P = path.join(testDir, "p-530");
  fs.mkdirSync(W, { recursive: true });
  fs.mkdirSync(P, { recursive: true });
  const Pf = P.split(B).join("/");
  // Segmento seguinte: o `echo x > f` que o gate pergunta. O cwd dele vem do
  // movedor que rodou antes na mesma linha.
  const seguinte = (cmd) => { const r = cwdPorSegmento(cmd + "; echo x > f", W); return r[r.length - 1]; };
  const cwdEhP = (cmd) => eq(seguinte(cmd).cwd, path.resolve(P), cmd + ": cwd do segmento seguinte");
  const cwdEhW = (cmd) => eq(seguinte(cmd).cwd, path.resolve(W), cmd + ": cwd do segmento seguinte");
  test("(530a) 'cd' P -> cwd do segmento seguinte = P", () => cwdEhP(`'cd' ${Pf}`));
  test("(530b) c\\d P -> cwd = P", () => cwdEhP(`c${B}d ${Pf}`));
  test("(530c) $'\\x63d' P -> cwd = P", () => cwdEhP(`$'${B}x63d' ${Pf}`));
  test("(530d) {cd,P} -> cwd = P", () => cwdEhP(`{cd,${Pf}}`));
  test("(530e) A=1 {cd,P} -> cwd = P", () => cwdEhP(`A=1 {cd,${Pf}}`));
  test('(530f) A="a b" {cd,P} -> cwd = P', () => cwdEhP(`A="a b" {cd,${Pf}}`));
  test("(530g) builtin {cd,P} -> cwd = P", () => cwdEhP(`builtin {cd,${Pf}}`));
  test("(530h) then {cd,P} -> incerto (then ja faz incerto na base)", () => {
    eq(seguinte(`then {cd,${Pf}}`).incerto, true, "then {cd,P} incerto");
  });
  test("(530i) {c,}d P -> continua W (o bash roda 'cd d P', que falha)", () => cwdEhW(`{c,}d ${Pf}`));
  // #530 (emenda, 2026-10-15): aspa BALANCEADA dentro da chave nao e mais fronteira.
  // O bash expande `{cd,"P"}` para `cd P`, entao o movedor e exato, nao incerto.
  // (Antes era incerto; a expectativa mudou junto com a regra, de proposito.)
  test('(530j) {cd,"P"} -> cwd = P, exato (aspa balanceada na chave nao e fronteira)', () => {
    cwdEhP(`{cd,"${Pf}"}`);
    eq(seguinte(`{cd,"${Pf}"}`).incerto, false, '{cd,"P"} exato');
  });
  test('(530j2) {"cd",P} -> cwd = P, exato (aspa na palavra de comando)', () => {
    cwdEhP(`{"cd",${Pf}}`);
    eq(seguinte(`{"cd",${Pf}}`).incerto, false, '{"cd",P} exato');
  });
  test('(530j3) {cd,"P x"} com espaco dentro da aspa continua fronteira (incerto)', () => {
    eq(seguinte(`{cd,"${Pf} x"}`).incerto, true, '{cd,"P x"} incerto');
  });
  test("(530k) 13 grupos {a,b} em posicao de comando -> estouro: true", () => {
    const r = cwdPorSegmento("{a,b}".repeat(13) + " /x", W);
    eq(r[0].estouro, true, "estouro do teto de 4096 palavras");
  });
  test("(530l) echo {a,b} (argumento, 2 palavras) nao estoura", () => {
    const r = cwdPorSegmento("echo {a,b}", W);
    eq(r[0].estouro, false, "estouro em argumento pequeno");
  });
  // #530 (emenda, 2026-10-15): redirecionamento antes ou depois do destino nao
  // muda o movedor. O cd roda no MESMO shell; so o destino do redirecionamento e
  // outro assunto (quem le e alvosBashEscrita, no segmento cru).
  test("(530m) cd P > /dev/null -> cwd = P", () => cwdEhP(`cd ${Pf} > /dev/null`));
  test("(530n) cd P 2>/dev/null -> cwd = P", () => cwdEhP(`cd ${Pf} 2>/dev/null`));
  test("(530o) >/dev/null cd P -> cwd = P", () => cwdEhP(`>/dev/null cd ${Pf}`));
  test("(530p) 2>&1 cd P -> cwd = P", () => cwdEhP(`2>&1 cd ${Pf}`));
  test("(530q) A=a\\ b cd P -> cwd = P", () => cwdEhP(`A=a${B} b cd ${Pf}`));
  // `cd hooks` muda para W/hooks (o cd roda, mesmo com o redirecionamento). Nao e W.
  test("(530r) cd hooks > /dev/null -> cwd = W/hooks", () => {
    eq(seguinte(`cd hooks > /dev/null`).cwd, path.resolve(W, "hooks"), "cd hooks > /dev/null -> W/hooks");
  });
  test("(530s) dir2>x nao e descritor: cd dir2>x muda para dir2", () => {
    const r = seguinte(`cd dir2>x`);
    eq(r.cwd, path.resolve(W, "dir2"), "cd dir2>x -> dir2");
  });
}

console.log();
console.log("== #736: escape, $'...' e comentario no segmentador ==");
{
  const { segmentosComAspas, dialetoDoWrapper } = require(process.argv[2]);
  const B = String.fromCharCode(92);
  const Q = "'";
  test("(736a) echo \\' ; git add -A -> o segundo segmento e o git (escape fora de aspas)", () => {
    const s = segmentosComAspas(`echo ${B}${Q} ; git add -A`);
    eq(s.length, 2, "dois segmentos");
    eq(s[1], " git add -A", "o git fica no segundo, com o texto intacto");
  });
  test("(736b) echo $'a\\'; git add -A' -> 1 segmento (a contrabarra escapa a aspa ANSI-C)", () => {
    eq(segmentosComAspas(`echo $${Q}a${B}${Q}; git add -A${Q}`).length, 1, "ANSI-C inteira");
  });
  test("(736c) leitura sem-escape mantem a de antes: echo \\' ; x -> 1 segmento", () => {
    eq(segmentosComAspas(`echo ${B}${Q} ; x`, false, { dialeto: "sem-escape" }).length, 1, "sem escape, a aspa abre");
  });
  test("(736d) comentario com aspa fecha na quebra: 2 segmentos", () => {
    const s = segmentosComAspas(`echo hi # don${Q}t\ngit add -A`);
    eq(s.length, 2, "dois segmentos");
    eq(s[1], "git add -A", "o git na linha de baixo");
  });
  test("(736e) comentario com contrabarra no fim nao junta as linhas", () => {
    eq(segmentosComAspas(`echo hi #x${B}\ngit add -A`)[1], "git add -A", "a quebra fecha o comentario");
  });
  test("(736f) continuacao fora de comentario continua juntando", () => {
    eq(segmentosComAspas(`echo a${B}\nb; c`).length, 2, "echo ab ; c");
  });
  test("(736g) a#b, $# e ${#x} nao abrem comentario", () => {
    eq(segmentosComAspas(`echo a#b${Q}; x${Q}`).length, 1, "a#b");
    eq(segmentosComAspas(`echo $#${Q}; x${Q}`).length, 1, "$#");
  });
  test("(736h) PowerShell: crase escapa, contrabarra e $' sao literais", () => {
    eq(segmentosComAspas("echo `" + Q + "; x", true).length, 2, "crase");
    eq(segmentosComAspas(`echo $${Q}a${B}${Q}; x`, true).length, 2, "$' nao e aspa");
  });
  test("(736i) dialetoDoWrapper: so o bash por fora le escape no interno", () => {
    eq(dialetoDoWrapper("bash", "bash"), "bash", "bash -c pelo bash");
    eq(dialetoDoWrapper("/usr/bin/pwsh.exe", "bash"), "powershell", "pwsh pelo bash");
    eq(dialetoDoWrapper("cmd", "bash"), "sem-escape", "cmd");
    eq(dialetoDoWrapper("bash", "powershell"), "sem-escape", "bash -c pelo PowerShell");
  });
  test("(736j) # dentro de crase, de ${} e colado a ) nao engole o ; (revisao de seguranca)", () => {
    eq(segmentosComAspas("echo `echo #`; x").length, 2, "crase");
    // `${` vira fronteira desde a rodada 19 (lote 3); o que importa e o `x` sair sozinho.
    eq(segmentosComAspas("echo ${x:-a #}; x").filter((s) => s.trim() === "x").length, 1, "${}");
    eq(segmentosComAspas("echo $(true)#; x").filter((s) => s.trim() === "x").length, 1, "$(true)#");
  });
  test("(736l) $$ e o PID: $${ nao abre chave e $$' nao abre ANSI-C", () => {
    eq(segmentosComAspas(`echo $\${ # don${Q}t\nx`).filter((s) => s.trim() === "x").length, 1, "$${");
    eq(segmentosComAspas(`echo $$${Q}a${B}${Q}; x #${Q}`).filter((s) => s.trim() === "x #'").length, 1, "$$'");
  });
  test("(736m) crase solta deixa o # neutro: a aspa do comentario nao engole a linha de baixo", () => {
    eq(segmentosComAspas("echo `\necho hi # don" + Q + "t\nx").filter((s) => s.trim() === "x").length, 1, "crase solta");
  });
  test("(736n) # em ${} e em crase nao fabrica segmento do texto entre aspas depois", () => {
    eq(segmentosComAspas("echo ${x:-#}" + Q + "; cd x; " + Q).some((s) => /cd x/.test(s.trim()) && s.trim().startsWith("cd")), false, "${}");
    eq(segmentosComAspas("echo `echo #`" + Q + "; cd x; " + Q).some((s) => s.trim().startsWith("cd")), false, "crase");
  });
  test("(736o) crase aberta na quebra deixa a linha incerta, e o cwd tambem", () => {
    const s = segmentosComAspas("echo `echo\n# x `; cd hooks");
    eq(s.incerto, true, "segmentos.incerto");
    const hooksDir = path.resolve(path.dirname(process.argv[2]), "..");
    const r = cwdPorSegmento("echo `echo\n# x `; cd lib", hooksDir);
    eq(r[r.length - 1].incerto, true, "cwd incerto");
    eq(segmentosComAspas("echo a; cd x").incerto, undefined, "linha comum nao e incerta");
  });
  test("(736p) chave de leitura (D4): a antiga e a de antes do #736, e a nova volta depois", () => {
    const { definirLeituraAntiga } = require(process.argv[2]);
    const cmd = "echo $" + Q + "a" + B + Q + "; x";
    eq(segmentosComAspas(cmd).length, 1, "nova: $'...' junta");
    definirLeituraAntiga(true);
    try { eq(segmentosComAspas(cmd).length, 2, "antiga: separa no ;"); } finally { definirLeituraAntiga(false); }
    eq(segmentosComAspas(cmd).length, 1, "nova de novo");
  });
  test("(736q) crase dentro de ${} manda no #, e crase escapada nao fecha o comentario", () => {
    eq(segmentosComAspas("echo ${x:-`echo # " + Q + "`}; x").some((t) => t.trim() === "x"), true, "crase em ${}");
    eq(segmentosComAspas("echo `echo # " + B + "`" + Q + "`; x").some((t) => t.trim() === "x"), true, "crase escapada");
  });
  test("(736r) a crase fecha o $( e o ${ abertos dentro dela", () => {
    eq(segmentosComAspas("echo `echo $(echo # `; x").some((t) => t.trim() === "x"), true, "$( dentro da crase");
    eq(segmentosComAspas("echo `echo ${x:-# `; x").some((t) => t.trim() === "x"), true, "${ dentro da crase");
  });
  test("(736s) sem remendo na leitura nova: nao fabrica segmento nem marca incerto (D4)", () => {
    eq(segmentosComAspas("<<" + B + "; cd x").length, 1, "redirecionamento: um segmento so");
    eq(segmentosComAspas(("echo >a " + B + "; x ").repeat(40)).length, 1, "sem recursao por escape");
    eq(segmentosComAspas("find . -exec echo {} " + B + "; -print").incerto, undefined, "find -exec nao e incerto");
    eq(segmentosComAspas(`echo "a${B}${B}${B}"; x`).incerto, undefined, "aspa aberta no fim nao marca incerto");
  });
  test("(736t) # em aritmetica e literal; CR e NBSP nao abrem comentario", () => {
    eq(segmentosComAspas("echo $((1 # x)) | x").some((t) => t.trim() === "x"), true, "$(( ))");
    eq(segmentosComAspas("echo a\r# y; x").some((t) => t.trim() === "x"), true, "CR");
    eq(segmentosComAspas("echo a\u00a0# y; x").some((t) => t.trim() === "x"), true, "NBSP");
    eq(segmentosComAspas("echo a # y; x").length, 1, "espaco comum abre");
  });
  test("(736u) PowerShell: <# no meio da palavra nao abre comentario", () => {
    eq(segmentosComAspas("echo a<#; x", true).some((t) => t.trim() === "x"), true, "meio da palavra");
    eq(segmentosComAspas("echo a\u00a0# " + Q + "\nx", true).some((t) => t.trim() === "x"), true, "NBSP abre comentario no PowerShell");
    eq(segmentosComAspas("echo a\ufeff# y; x", true).some((t) => t.trim() === "x"), true, "BOM nao abre no PowerShell");
  });
  // (736v) e (736w): na D4 a leitura antiga cobre o gate, entao mutar a leitura
  // nova nao muda o exit do gate; a mordida das tarefas 3, 7 e 8 mora aqui, na lib.
  test("(736v) dialeto do wrapper: com o PowerShell por fora, o texto de dentro e sem escape", () => {
    eq(dialetoDoWrapper("bash", "powershell"), "sem-escape", "bash -c dentro do PowerShell");
    eq(dialetoDoWrapper("bash", "bash"), "bash", "bash -c dentro do bash");
    eq(dialetoDoWrapper("pwsh", "bash"), "powershell", "pwsh dentro do bash");
  });
  test("(736w) pilha: o # logo depois do $( dentro de ${} abre comentario (o topo e o $()", () => {
    eq(segmentosComAspas("echo ${x:-$(echo #)}; x").some((t) => t.trim() === "x"), false, "$( dentro de ${}");
    eq(segmentosComAspas("echo ${x:-a #}; x").some((t) => t.trim() === "x"), true, "# solto em ${} e literal");
  });
  test("(736k) PowerShell: <# #> fecha no #>, tambem atravessando a quebra", () => {
    eq(segmentosComAspas("echo <# a #>; x", true).length, 2, "uma linha");
    eq(segmentosComAspas("echo <# a\nb #>; x", true).length, 2, "duas linhas: a quebra de dentro nao separa");
  });
}

console.log();
console.log("== #736 (zerar-issues-19, D1): comentario no fim do movedor ==");
{
  const { comLeituraAntiga } = require(process.argv[2]);
  const mapa = (cmd, ps = false) => cwdPorSegmento(cmd, testDir, ps).map((e) => [e.cwd, e.incerto]);
  const igual = (a, b, msg) => eq(JSON.stringify(a), JSON.stringify(b), msg);
  test("(736x) cd/pushd/popd com # no fim movem como sem ele, nas duas leituras", () => {
    igual(mapa(`cd '${testA}' #c\nx`), mapa(`cd '${testA}'\nx`), "cd com aspas");
    igual(mapa(`cd ${testA.split(path.sep).join("/")} #c\nx`), mapa(`cd ${testA.split(path.sep).join("/")}\nx`), "cd sem aspas");
    eq(mapa(`cd '${testA}' #c\nx`)[1][0], testA, "o x roda em A");
    igual(mapa(`pushd '${testA}' #c\npopd #c\nx`), mapa(`pushd '${testA}'\npopd\nx`), "pushd e popd");
    // A leitura antiga nao sabe de comentario (corta no `;` de dentro dele): incerto.
    eq(comLeituraAntiga(() => mapa(`cd '${testA}' #c\nx`))[1][1], true, "leitura antiga: incerto");
  });
  test("(736x3) parentese, chave e ; no comentario do movedor (segunda volta do revisor do fluxo)", () => {
    const A = testA.split(path.sep).join("/");
    for (const c of ["# (x)", "# x)", "# $(x)", "# ((x))", "# () { :; }", "# ${x}", "# {"]) {
      igual(mapa(`cd ${A} ${c}\nx`), mapa(`cd ${A}\nx`), `cd A ${c}`);
    }
    igual(mapa(`Set-Location ${A} # (x)\nx`, true), mapa(`Set-Location ${A}\nx`, true), "Set-Location A # (x)");
    // Terceira volta: prefixo e redirecionamento antes do comentario, e comentario em
    // linha propria. O mapa do x (ultimo segmento) e o da forma sem comentario.
    const ult = (r) => JSON.stringify(r[r.length - 1]);
    for (const [com, sem] of [
      [`command cd ${A} # (x)\nx`, `command cd ${A}\nx`],
      [`builtin cd ${A} # $(x)\nx`, `builtin cd ${A}\nx`],
      [`\\cd ${A} # (x)\nx`, `\\cd ${A}\nx`],
      [`cd ${A} 2>&1 # (x)\nx`, `cd ${A} 2>&1\nx`],
      [`cd ${A} >/dev/null # (x)\nx`, `cd ${A} >/dev/null\nx`],
      [`cd ${A}\n# nota (importante)\nx`, `cd ${A}\nx`],
      // Revisao de seguranca automatica do commit 28ae02cd: a normalizacao mexe no texto
      // do comentario (redirecionamento dentro dele); o corte e achado no cru.
      [`cd ${A} # a 2>x (b)\nx`, `cd ${A}\nx`],
      [`command cd ${A} # a >f $(b)\nx`, `command cd ${A}\nx`],
    ]) eq(ult(mapa(com)), ult(mapa(sem)), JSON.stringify(com));
    eq(ult(mapa(`Set-Location ${A} 2>&1 # (x)\nx`, true)), ult(mapa(`Set-Location ${A} 2>&1\nx`, true)), "PowerShell Set-Location A 2>&1 # (x)");
    eq(ult(mapa(`Set-Location ${A}\n# nota (x)\nx`, true)), ult(mapa(`Set-Location ${A}\nx`, true)), "PowerShell comentario em linha propria");
    // Leitura antiga: linha so de comentario com ( segue incerta (o ; pode ter cortado ali).
    eq(comLeituraAntiga(() => mapa(`# (a); cd ${A}\nx`))[2][1], true, "leitura antiga: # (a); cd A fica incerto");
    // Na leitura antiga o `;` do comentario corta a linha: `pushd b #! ; popd` nao pode
    // sair com o cwd de antes como certeza (o bash fica em b).
    const r = comLeituraAntiga(() => mapa(`pushd ${A} #! ; popd\nx`));
    eq(r[r.length - 1][1], true, "leitura antiga: pushd b #! ; popd fica incerto");
  });
  test("(736y) PowerShell: Set-Location, Push-Location e Pop-Location com # no fim", () => {
    igual(mapa(`Set-Location '${testA}' #c\nx`, true), mapa(`Set-Location '${testA}'\nx`, true), "Set-Location");
    igual(mapa(`Push-Location '${testA}' #c\nPop-Location #c\nx`, true), mapa(`Push-Location '${testA}'\nPop-Location\nx`, true), "Push/Pop-Location");
  });
  test("(736z) controles: # no meio da palavra e entre aspas segue no destino", () => {
    eq(mapa("cd a#b\nx")[1][0], path.join(testDir, "a#b"), "cd a#b");
    eq(mapa("cd 'a #b'\nx")[1][0], path.join(testDir, "a #b"), "cd 'a #b'");
    eq(mapa("cd #c\nx")[1][1], true, "cd #c segue incerto");
  });
  test("(736w2) # depois de espaco escapado ou de branco que o bash nao conta nao e comentario", () => {
    // Revisor do fluxo, primeira volta: o `cd` falha no shell e o cwd fica.
    const BS = String.fromCharCode(92);
    const A = testA.split(path.sep).join("/");
    for (const [rot, sep] of [["contrabarra", BS + " "], ["NBSP", " "], ["FF", "\f"], ["VT", "\v"], ["U+2003", " "], ["crase", "` "]]) {
      eq(mapa(`cd ${A}${sep}#c\nx`)[1][0], testDir, `cd A${rot}#c nao move`);
      eq(mapa(`pushd ${A}${sep}#c\nx`)[1][0], testDir, `pushd A${rot}#c nao move`);
    }
    eq(mapa(`cd ${A}\t#c\nx`)[1][0], testA, "tab abre comentario e move");
  });
  test("(736y2) PowerShell: a contrabarra e literal e o # depois dela abre comentario; a crase escapa", () => {
    // Revisao de seguranca automatica do commit de313a38. `C:\\p\\ #c` e caminho comum no Windows.
    const BS = String.fromCharCode(92);
    const A = testA.split(path.sep).join("/");
    for (const mov of ["cd", "Set-Location", "Push-Location", "pushd"]) {
      eq(mapa(`${mov} ${A}${BS} #c\nx`, true)[1][0], path.resolve(testA + BS), `PowerShell ${mov} A\\ #c move`);
      eq(mapa(`${mov} ${A}${BS} #c\nx`)[1][0], testDir, `bash ${mov} A\\ #c nao move`);
      eq(mapa(`${mov} ${A}\` #c\nx`, true)[1][0], testDir, `PowerShell ${mov} A crase #c nao move`);
    }
    // Sem o dialeto (o gate-fechar-issue chama assim tambem pelo PowerShell), so a leitura
    // do PowerShell casa: incerto, nunca o cwd de antes com certeza.
    eq(mapa(`Set-Location ${A}${BS} #c\nx`)[1][1], true, "sem dialeto, Set-Location A\\\\ #c fica incerto");
    eq(mapa(`cd ${A}${BS} #c\nx`)[1][1], true, "sem dialeto, cd A\\\\ #c fica incerto");
  });
}

console.log();
console.log("== #743 (zerar-issues-20, D1/D2): cd e pushd com opcao ==");
{
  const { comLeituraAntiga } = require(process.argv[2]);
  const mapa = (cmd, ps = false) => cwdPorSegmento(cmd, testDir, ps).map((e) => [e.cwd, e.incerto]);
  const igual = (a, b, msg) => eq(JSON.stringify(a), JSON.stringify(b), msg);
  test("(743a) cd e pushd com opcao aceita pelo bash dao o mapa de sem opcao, nas duas leituras", () => {
    for (const f of ["cd -P", "cd -L", "cd -e", "cd -LP", "cd -Pe", "cd -P -L", "cd -P --"]) {
      igual(mapa(`${f} '${testA}'\nx`), mapa(`cd '${testA}'\nx`), f);
      igual(comLeituraAntiga(() => mapa(`${f} '${testA}'\nx`)), comLeituraAntiga(() => mapa(`cd '${testA}'\nx`)), `${f} (leitura antiga)`);
    }
    igual(mapa(`pushd -- '${testA}'\nx`), mapa(`pushd '${testA}'\nx`), "pushd --");
    igual(comLeituraAntiga(() => mapa(`pushd -- '${testA}'\nx`)), comLeituraAntiga(() => mapa(`pushd '${testA}'\nx`)), "pushd -- (leitura antiga)");
    eq(mapa(`cd -P '${testA}'\nx`)[1][0], testA, "o x roda em A");
  });
  test("(743b) opcao que o shell nao segue igual da o destino com incerto", () => {
    // O cwd vai para o destino resolvido e fica incerto (D2), nas duas leituras.
    for (const f of ["cd -@", "cd -x", "pushd -n", "pushd -P"]) {
      igual(mapa(`${f} '${testA}'\nx`)[1], [testA, true], f);
      igual(comLeituraAntiga(() => mapa(`${f} '${testA}'\nx`))[1], [testA, true], `${f} (leitura antiga)`);
    }
    for (const f of ["cd -P", "cd -Pa", "cd -e", "Set-Location -PassThru"]) {
      igual(mapa(`${f} '${testA}'\nx`, true)[1], [testA, true], f);
      igual(comLeituraAntiga(() => mapa(`${f} '${testA}'\nx`, true))[1], [testA, true], `${f} (leitura antiga)`);
    }
  });
  test("(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino", () => {
    // `cd -P # c` vai para o home: segue incerto, como na base.
    for (const f of ["cd -P # c", "cd -L # c", "cd -- # c", "pushd -- # c"]) {
      eq(mapa(`${f}\nx`)[1][1], true, f);
      eq(comLeituraAntiga(() => mapa(`${f}\nx`))[1][1], true, `${f} (leitura antiga)`);
    }
    // No bash, NBSP e FF colam na palavra: `cd -P<NBSP>M` falha (rc 2) e o shell fica.
    // Verificar da rodada 20: o par inteiro. Depois da tarefa 14, o codigo da tarefa 8 so decide
    // a marca incerto, e a opcao invalida deixa o shell onde estava com certeza.
    for (const b of [" ", "\f"]) {
      igual(mapa(`cd -P${b}'${testA}'\nx`)[1], [testDir, false], `cd -P + ${JSON.stringify(b)}`);
      igual(mapa(`pushd --${b}'${testA}'\nx`)[1], [testDir, false], `pushd -- + ${JSON.stringify(b)}`);
      // Branco colado a opcao por aspa ANSI-C ou por barra (`cd -P$'<NBSP>'M`, `cd -P` + barra +
      // NBSP + M) e opcao invalida (bash real: rc 2, pwd igual): o shell fica com certeza.
      igual(mapa(`cd -P$'${b}''${testA}'\nx`)[1], [testDir, false], `cd -P$'${JSON.stringify(b)}'`);
      igual(mapa(`cd -P${String.fromCharCode(92)}${b}'${testA}'\nx`)[1], [testDir, false], `cd -P barra + ${JSON.stringify(b)}`);
    }
    // No PowerShell o NBSP e branco e o travessao abre parametro: os dois movem.
    igual(mapa(`cd -L '${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), "PowerShell cd -L + NBSP");
    igual(mapa(`cd –L '${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), "PowerShell cd com travessao");
  });
  test("(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza", () => {
    // `cd -- -- M`: argumento a mais, o shell recusa e fica (bash e PowerShell).
    for (const f of ["cd -- --", "cd -P -- --", "pushd -- --", "cd -P -- -x"]) {
      eq(mapa(`${f} '${testA}'\nx`)[1][0], testDir, f);
      eq(comLeituraAntiga(() => mapa(`${f} '${testA}'\nx`))[1][0], testDir, `${f} (leitura antiga)`);
    }
    eq(mapa(`cd -- -- '${testA}'\nx`, true)[1][0], testDir, "PowerShell cd -- --");
    // Uma palavra so depois do `--` e o destino, mesmo comecando com `-` (o bash move para
    // o diretorio `-x`): incerto, nunca o cwd de antes com certeza.
    for (const f of ["cd -P -- -x", "cd -P -- -x #c", "pushd -- -x"]) {
      eq(mapa(`${f}\nx`)[1][1], true, f);
      eq(comLeituraAntiga(() => mapa(`${f}\nx`))[1][1], true, `${f} (leitura antiga)`);
    }
    // PowerShell: parametro de caminho repetido ou combinado e recusado; nunca A com certeza.
    for (const f of ["cd -L -L", "cd -L -Pat", "cd -Pat -L", "cd -L -Li", "cd -L --", "Set-Location -L -L", "Push-Location -L -L"]) {
      const s = mapa(`${f} '${testA}'\nx`, true)[1];
      eq(s[0] === testA && s[1] === false, false, f);
    }
    // bash: NBSP, FF ou VT entre o nome e a opcao fazem o comando nao existir (rc 127).
    // Verificar da rodada 20: o par inteiro, e com `-n`, que o shell nao seguiria igual: o
    // comando nem existe e o shell fica com certeza (o codigo da tarefa 12 decide a marca).
    for (const b of [" ", "\f", "\v"]) {
      igual(mapa(`cd${b}-P '${testA}'\nx`)[1], [testDir, false], `cd + ${JSON.stringify(b)} + -P`);
      igual(mapa(`pushd${b}-- '${testA}'\nx`)[1], [testDir, false], `pushd + ${JSON.stringify(b)} + --`);
      igual(mapa(`pushd${b}-n '${testA}'\nx`)[1], [testDir, false], `pushd + ${JSON.stringify(b)} + -n`);
    }
    // Terceira volta do revisor: o mesmo branco em qualquer outro ponto do segmento.
    for (const b of [" ", "\f", " ", "\r"]) {
      for (const f of [`${b}cd -P '${testA}'`, `command${b}cd -P '${testA}'`, `A=1${b}cd -P '${testA}'`,
        `cd -P '${testA}'${b}`, `cd -P -L ${b}'${testA}'`, `cd -P -- ${b}'${testA}'`, `cd -P '${testA}'${b} 2>&1`]) {
        eq(mapa(`${f}\nx`)[1][0], testDir, JSON.stringify(f));
        eq(comLeituraAntiga(() => mapa(`${f}\nx`))[1][0], testDir, `${JSON.stringify(f)} (leitura antiga)`);
      }
    }
  });
  test("(743c) PowerShell: prefixo de -LiteralPath ou -Path e -- movem como sem opcao", () => {
    for (const f of ["cd -L", "cd -Li", "cd -LiteralPath", "cd -Pat", "cd -Path", "cd --", "Set-Location -L"]) {
      igual(mapa(`${f} '${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), f);
      igual(comLeituraAntiga(() => mapa(`${f} '${testA}'\nx`, true)), comLeituraAntiga(() => mapa(`cd '${testA}'\nx`, true)), `${f} (leitura antiga)`);
    }
    igual(mapa(`cd -L:'${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), "-L:valor");
    igual(mapa(`pushd -- '${testA}'\nx`, true), mapa(`pushd '${testA}'\nx`, true), "pushd --");
    igual(mapa(`Push-Location -Li '${testA}'\nx`, true), mapa(`pushd '${testA}'\nx`, true), "Push-Location -Li");
  });
}

console.log();
console.log("== #746 (zerar-issues-22): cd isolado, barra no fim e NBSP no comentario ==");
{
  const { comLeituraAntiga, resolverMovedor } = require(process.argv[2]);
  const mapa = (cmd, ps = false) => cwdPorSegmento(cmd, testDir, ps).map((e) => [e.cwd, e.incerto]);
  const semDialeto = (cmd) => cwdPorSegmento(cmd, testDir).map((e) => [e.cwd, e.incerto]);
  const igual = (a, b, msg) => eq(JSON.stringify(a), JSON.stringify(b), msg);
  const ultimo = (m) => m[m.length - 1];
  const BS = String.fromCharCode(92);
  const NBSP = String.fromCharCode(160);
  // Medido no bash real em 2026-12-01: em todas estas o shell fica onde estava.
  const naoMovem = [
    `cd '${testA}' | cat`, `cd '${testA}' |& cat`, `true | cd '${testA}'`, `pushd '${testA}' | cat`,
    `cd -P '${testA}' | cat`, `cd '${testA}' &`, `cd -P '${testA}' &`, `pushd -- '${testA}' &`,
    `cd '${testA}' && true &`, `true && cd '${testA}' &`, `cd '${testA}' || true &`,
  ];
  test("(746a) cd em pipeline ou em segundo plano: o segmento seguinte fica no cwd de antes, nas duas leituras", () => {
    for (const f of naoMovem) {
      // Quebra de linha, nao `; x`: `cd X &; x` e erro de sintaxe no bash (revisor, volta 1).
      igual(ultimo(mapa(`${f}\nx`)), [testDir, false], f);
      igual(ultimo(comLeituraAntiga(() => mapa(`${f}\nx`))), [testDir, false], `${f} (leitura antiga)`);
    }
    // O elemento seguinte do pipeline tambem roda no cwd de antes.
    igual(mapa(`cd '${testA}' | git add -A`)[1], [testDir, false], "cd | git add -A");
  });
  test("(746b) o que move continua movendo: pipeline depois de &&, lista antes do &, PowerShell", () => {
    igual(ultimo(mapa(`cd '${testA}' && true | cat; x`)), [testA, false], "cd && true | cat");
    igual(ultimo(mapa(`cd '${testA}'; true & x`)), [testA, false], "cd; true & x");
    igual(ultimo(mapa(`cd '${testA}' | Out-Null; x`, true)), [testA, false], "PowerShell: pipeline move");
    igual(ultimo(mapa(`cd '${testA}' & x`, true)), [testDir, false], "PowerShell: & nao move");
  });
  test("(746c) sem o dialeto, cd em pipeline fica incerto; pipeline sem movedor nao", () => {
    igual(ultimo(semDialeto(`cd '${testA}' | cat; x`)), [testDir, true], "cd | cat sem dialeto");
    igual(ultimo(semDialeto(`cd '${testA}' & x`)), [testDir, false], "cd & sem dialeto");
    igual(ultimo(semDialeto(`git log | head; x`)), [testDir, false], "git log | head sem dialeto");
  });
  test("(746d) pushd em pipeline nao empilha: o popd seguinte nao tem para onde voltar", () => {
    igual(ultimo(mapa(`pushd '${testA}' | cat; popd; x`)), [testDir, true], "pushd | cat; popd");
  });
  test("(746e) destino com barra no fim, no bash, fica incerto; no PowerShell move", () => {
    for (const f of [`cd ${testA}${BS} `, `pushd ${testA}${BS} `, `cd -P ${testA}${BS} `]) {
      eq(ultimo(mapa(`${f}\nx`))[1], true, JSON.stringify(f));
      eq(ultimo(comLeituraAntiga(() => mapa(`${f}\nx`)))[1], true, `${JSON.stringify(f)} (leitura antiga)`);
    }
    if (process.platform !== "win32") console.log("  so-windows (746e) barra no fim: em Linux a contrabarra faz parte do nome da pasta");
    if (process.platform === "win32") igual(ultimo(mapa(`cd ${testA}${BS}\nx`, true)), [testA, false], "PowerShell: barra no fim e caminho");
    // Barra dupla no fim: a primeira escapa a segunda, e o bash vai para `A\`, que e `A` (4a volta do revisor).
    // So no Windows: em Linux a contrabarra faz parte do nome, e `A\` e outra pasta.
    for (const f of process.platform !== "win32" ? [] : [`cd ${testA}${BS}${BS} `, `cd ${testA}${BS}${BS}`, `pushd ${testA}${BS}${BS} `, `cd -P ${testA}${BS}${BS} `]) {
      igual(ultimo(mapa(`${f}\nx`)), [testA, false], `${JSON.stringify(f)} move`);
    }
    eq(ultimo(mapa(`cd ${testA}${BS}${BS}${BS} \nx`))[1], true, "tres barras: a ultima escapa, incerto");
  });
  test("(746f) NBSP dentro do comentario nao desliga a retirada de opcao", () => {
    for (const [f, sem] of [[`cd -P '${testA}' # c${NBSP}`, `cd -P '${testA}' # c`], [`cd -P '${testA}' 2>&1 # a${NBSP}b`, `cd -P '${testA}' 2>&1 # ab`]]) {
      igual(ultimo(mapa(`${f}\nx`)), [testA, false], JSON.stringify(f));
      // A leitura antiga marca incerto todo movedor com comentario (#736): igual ao sem NBSP.
      igual(comLeituraAntiga(() => mapa(`${f}\nx`)), comLeituraAntiga(() => mapa(`${sem}\nx`)), `${JSON.stringify(f)} (leitura antiga)`);
    }
    // NBSP colado antes do `#`: o `#` nao abre comentario e o branco continua contando.
    eq(ultimo(mapa(`cd -P '${testA}'${NBSP}# c\nx`))[0], testDir, "NBSP antes do #");
  });
  test("(746g) revisor, volta 1: >| nao e pipeline, & depois de grupo separa, cwd com barra normal, ferramentaPowerShell", () => {
    // Medido no bash real: `cd M >| /dev/null` vai para M (com e sem noclobber).
    igual(ultimo(mapa(`cd '${testA}' >| /dev/null; x`)), [testA, false], ">| move");
    igual(ultimo(mapa(`cd '${testA}' 2>| /dev/null; x`)), [testA, false], "2>| move");
    // O `&` fecha o grupo e o comando seguinte vira segmento proprio.
    for (const f of ["{ true; } & git add -A", "(true) & git add -A"]) {
      const segs = cwdPorSegmento(f, testDir, false).map((e) => e.seg.trim());
      eq(segs[segs.length - 1], "git add -A", f);
    }
    eq(cwdPorSegmento("& x.ps1", testDir, true).length, 1, "& no inicio continua call operator");
    // `cd .` no pipeline, com o cwd do chamador em barra normal, nao move: nada de incerto.
    const comBarra = testDir.split(String.fromCharCode(92)).join("/");
    eq(ultimo(cwdPorSegmento("cd . | cat; x", comBarra).map((e) => e.incerto)), false, "cd . | cat sem dialeto");
    // Leitura antiga do staging vinda do PowerShell: segmenta como bash, mas o pipeline move.
    igual(ultimo(cwdPorSegmento(`Push-Location '${testA}' | Out-Null; x`, testDir, false, { ferramentaPowerShell: true }).map((e) => [e.cwd, e.incerto])), [testA, false], "ferramentaPowerShell");
  });
  test("(746h) revisor, volta 2: call operator depois de grupo, barra no fim no PowerShell, \\>| e >& arquivo", () => {
    const segs = (c, ps) => cwdPorSegmento(c, testDir, ps).map((e) => e.seg.trim());
    // Com `;` ou quebra de linha entre o `}` e o `&`, o `&` e o call operator e fica no segmento.
    for (const c of ["if ($true) { 1 }; & $g add -A", "if ($true) { 1 }\n& $g add -A", "(Get-Date); & $g add -A"]) {
      eq(ultimo(segs(c, true)), "& $g add -A", JSON.stringify(c));
      // Sem dialeto (gate que nao informa a ferramenta) o fechaGrupo vale: o `;` no meio
      // mantem o `&` no segmento.
      eq(ultimo(segs(c)), "& $g add -A", "sem dialeto " + JSON.stringify(c));
    }
    // Leitura antiga vinda do PowerShell: a barra no fim do destino nao escapa nada.
    // E a leitura antiga do staging: ela nao le escape, entao o `;` separa.
    if (process.platform !== "win32") console.log("  so-windows (746h) barra no fim, ferramenta PowerShell: em Linux a contrabarra faz parte do nome da pasta");
    if (process.platform === "win32") igual(ultimo(comLeituraAntiga(() => cwdPorSegmento(`cd ${testA}${BS}; x`, testDir, false, { ferramentaPowerShell: true })).map((e) => [e.cwd, e.incerto])), [testA, false], "barra no fim, ferramenta PowerShell");
    // Medido no bash real: `echo a\>| cd M; x` fica onde estava; `cd M >& f; x` vai para M.
    igual(ultimo(mapa(`echo a${BS}>| cd '${testA}'; x`)), [testDir, false], "\\>| e pipeline");
    igual(ultimo(mapa(`cd '${testA}' >& f; x`)), [testA, false], ">& arquivo move");
  });
  test("(746i) revisao de seguranca: o | de >| nao separa, e a palavra seguinte e o arquivo", () => {
    // Medido no bash real: `echo a >| cd M; x` grava no arquivo `cd` e fica; `echo a\\>| cd M; x` idem
    // (a contrabarra dupla escapa a si mesma, o `>|` segue redirecionamento); `cd M >|f; x` vai para M.
    igual(ultimo(mapa(`echo a >| cd '${testA}'; x`)), [testDir, false], ">| cd e nome de arquivo");
    igual(ultimo(mapa(`echo a${BS}${BS}>| cd '${testA}'; x`)), [testDir, false], "\\\\>| cd e nome de arquivo");
    igual(ultimo(mapa(`cd '${testA}' >|f; x`)), [testA, false], ">|f move");
    igual(ultimo(mapa(`echo a${BS}${BS}>| f; cd '${testA}'; x`)), [testA, false], "\\\\>| f; cd move");
    // O `git` depois de `\>|` roda (pipeline); depois de `\\>|` e de `>|` e nome de arquivo.
    const segs = (c) => cwdPorSegmento(c, testDir, false).map((e) => e.seg.trim());
    eq(ultimo(segs(`echo a${BS}>| git add -A`)), "git add -A", "\\>| separa");
    eq(segs(`echo a${BS}${BS}>| git add -A`).length, 1, "\\\\>| nao separa");
    eq(segs(`echo a >| git add -A`).length, 1, ">| nao separa");
  });
  test("(746j) revisor, volta 3: & depois de } no PowerShell e a pilha de pushd no isolador", () => {
    // No PowerShell o `&` depois de `}` e o call operator mesmo com so espaco no meio:
    // fica no segmento, no dialeto e na leitura antiga vinda da ferramenta.
    const c = "if ($true) { 1 } & $g add -A";
    eq(ultimo(cwdPorSegmento(c, testDir, true).map((e) => e.seg.trim())), "& $g add -A", "dialeto PowerShell");
    eq(ultimo(comLeituraAntiga(() => cwdPorSegmento(c, testDir, false, { ferramentaPowerShell: true })).map((e) => e.seg.trim())), "& $g add -A", "leitura antiga, ferramenta PowerShell");
    // No bash o `&` continua pondo o grupo em segundo plano (746g).
    eq(ultimo(cwdPorSegmento("{ true; } & git add -A", testDir, false).map((e) => e.seg.trim())), "git add -A", "bash");
    // A pilha volta inteira depois do trecho isolado: o push e o pop do pipeline se desfazem.
    igual(ultimo(mapa(`pushd '${testA}'; pushd '${testDir}' | cat; popd; x`)), [testDir, false], "push no pipeline se desfaz");
    igual(ultimo(mapa(`pushd '${testA}'; popd | cat; x`)), [testA, false], "pop no pipeline se desfaz (cwd)");
    igual(ultimo(mapa(`pushd '${testA}'; popd | cat; popd; x`)), [testDir, false], "pop no pipeline se desfaz (pilha)");
    // Sem o dialeto, o pushd no pipeline continua marcando incerto.
    eq(ultimo(cwdPorSegmento(`pushd . | cat; x`, testDir).map((e) => e.incerto)), true, "pushd . | cat sem dialeto");
  });
  test("cd ~/pasta move o cwd para a casa e fica incerto", () => {
    const casa = require("os").homedir();
    const move = (...cmds) => {
      const e = { atual: testDir, incerto: false, pilhaPushd: [], lerCasa: true };
      for (const c of cmds) resolverMovedor(c, e, false);
      return [e.atual, e.incerto];
    };
    for (const f of ["cd ~/pasta", "cd $HOME/pasta", 'cd "$HOME/pasta"', 'cd "${HOME}/pasta"', "pushd ~/pasta", "cd $USERPROFILE/pasta",
      'cd "$HOME"/pasta', 'cd ~/"pasta"', "cd $HOME/'pasta'", 'pushd "$HOME"/pasta']) {
      igual(move(f), [path.join(casa, "pasta"), true], f);
      // Quem nao pede a leitura da casa fica com o cwd de antes: o gate de gh abre o script dali.
      igual(ultimo(mapa(`${f}; x`)), [testDir, true], f + " sem lerCasa");
    }
    igual(move("cd ~"), [path.join(casa, "."), true], "cd ~");
    // Til de outro usuario, til ou variavel em trecho literal e variavel no resto: a pasta nao se sabe, o cwd fica.
    for (const f of ["cd ~fulano/pasta", "cd '~/pasta'", "cd ~/$D", "cd $HOMEX/pasta", "cd $D/pasta", "cd '$HOME'/pasta", 'cd ~"/pasta"']) {
      igual(move(f), [testDir, true], f);
    }
    // O destino que nao se resolve tira o shell da casa: o cwd volta a ser o de antes dela.
    for (const f of ["cd -", "cd $WT", 'cd "$OLDPWD"', "pushd $WT"]) igual(move("cd ~/pasta", "cd sub", f), [testDir, true], "cd ~/pasta; cd sub; " + f);
  });
  // #752: os gates de `gh` usam a leitura antiga e pedem o `>|` lido como redirecionamento.
  const antigaNc = (c, opcoes = { noclobber: true }) => comLeituraAntiga(() => cwdPorSegmento(c, testDir, undefined, opcoes));
  test("(752a) leitura antiga com noclobber: >| é redirecionamento", () => {
    const c = `echo a >| cd '${testA}'; x`;
    eq(JSON.stringify(antigaNc(c).map((e) => e.seg.trim())), JSON.stringify([`echo a >| cd '${testA}'`, "x"]), "com a opcao, o >| nao corta");
    igual(ultimo(antigaNc(c).map((e) => [e.cwd, e.incerto])), [testDir, false], "com a opcao, x fica no cwd do evento");
    igual(ultimo(antigaNc(`cd '${testA}' >| /dev/null; x`).map((e) => [e.cwd, e.incerto])), [testA, false], "cd >| arquivo move");
    // Sem a opcao, a leitura antiga corta como antes (referencia da D4 do staging).
    eq(antigaNc(c, {}).length, 3, "sem a opcao, tres segmentos");
    // Na ferramenta PowerShell a opcao nao muda nada.
    eq(antigaNc(c, { noclobber: true, ferramentaPowerShell: true }).length, 3, "ferramenta PowerShell");
  });
  test("(752b) leitura antiga com noclobber: \\>| é pipeline, \\\\>| é redirecionamento", () => {
    const B = String.fromCharCode(92);
    eq(JSON.stringify(antigaNc(`echo a${B}>| cd '${testA}'; x`).map((e) => e.seg.trim())), JSON.stringify([`echo a${B}>`, `cd '${testA}'`, "x"]), "\\>| corta");
    eq(ultimo(antigaNc(`echo a${B}>| cd '${testA}'; x`).map((e) => e.cwd)), testDir, "\\>| e pipeline: o cd nao move");
    eq(JSON.stringify(antigaNc(`echo a${B}${B}>| cd '${testA}'; x`).map((e) => e.seg.trim())), JSON.stringify([`echo a${B}${B}>| cd '${testA}'`, "x"]), "\\\\>| nao corta");
  });
}

console.log("== -C no meio de um nome nao e a opcao do git ==");
{
  const dir = (c) => cwdPorSegmento(c, testA).pop().cwd;
  test("pasta com -C no meio do nome nao muda o cwd do git", () => {
    eq(dir("git commit -F /tmp/rfm-forma-CWm797/curta.txt"), testA, "caminho absoluto");
    eq(dir("git add x-Cab/f.txt"), testA, "caminho relativo");
    eq(dir("git add x--work-tree=/tmp/f"), testA, "--work-tree no meio do nome");
  });
  test("o -C de verdade segue valendo, com aspa, escape ou variavel vazia antes", () => {
    const B = String.fromCharCode(92);
    for (const p of ["", "'", '"', B, "$X", "$@"]) {
      eq(dir(`git ${p}-C '${testD}' status`), testD, `antes do -C: ${p}`);
    }
    // No PowerShell, variavel com escopo, comentario, $$ e aspa tipografica tambem somem.
    const aspa = (a, b) => String.fromCharCode(a, b);
    for (const p of ["$env:X", "$script:x", "<#c#>", "$$", "''.x", '"".x.y', aspa(0x2018, 0x2019), aspa(0x201c, 0x201d), aspa(0x201a, 0x201b), aspa(0x201e, 0x201d)]) {
      eq(cwdPorSegmento(`git ${p}-C '${testD}' status`, testA, false, { ferramentaPowerShell: true }).pop().cwd, testD, `PowerShell, antes do -C: ${p}`);
    }
    // Chave e subshell deixam o cwd do segmento incerto; aqui vale a leitura crua, que o gate de worktree usa.
    for (const p of ["${X}", "${X:-}", "$()", "$(true)", "$1", "$a[0]", "${env:X}", "(1).x", "@{}.x"]) eq(extrairUltimoDirGit(`git ${p}-C /d status`), "/d", `leitura crua, antes do -C: ${p}`);
    eq(dir(`git --work-tree='${testD}' status`), testD, "--work-tree");
  });
  test("#860: só os argumentos globais do git dizem a pasta, e os -C se compõem", () => {
    eq(dir("git commit -C HEAD~1"), testA, "commit -C reusa mensagem");
    eq(dir(`git commit -m "x -C ${testD} y"`), testA, "-C dentro da mensagem");
    eq(dir('git commit -F ".x-Cab/m.txt"'), testA, "-C no nome do arquivo, com aspa");
    eq(dir(`git '-C' '${testD}' status`), testD, "-C entre aspas");
    eq(dir(`git -c a.b=c --no-pager -C '${testD}' status`), testD, "outras opções globais antes");
    eq(dir(`git -C '${path.dirname(testD)}' -C '${path.basename(testD)}' status`), testD, "-C relativo parte do anterior");
    eq(dir(`git -C "$X" -C '${testD}' status`), testD, "absoluto depois da variável");
    eq(dir(`git -c x=${String.fromCharCode(92)}"a -C ${testD} add -A`), testD, "aspa escapada antes do -C");
    eq(dir(`git commit -m "x -C ${testD} ${String.fromCharCode(92)}"y"`), testA, "-C e aspa escapada dentro da mensagem");
  });
  test("#860: -C com variável só deixa incerto o próprio segmento", () => {
    const r = cwdPorSegmento('git -C "$X" status; git status; cd "$Y"; git status', testA);
    eq(JSON.stringify(r.map((e) => e.incerto)), "[true,false,true,true]");
    eq(r[1].cwd, testA);
  });
  test("#860: --work-tree seguido de 100 mil espaços não trava", () => {
    const t = Date.now();
    extrairUltimoDirGit("git --work-tree" + " ".repeat(100000));
    if (Date.now() - t > 1000) throw new Error((Date.now() - t) + " ms");
  });
}

console.log();
console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exit(falhou);
NODESCRIPT

# Roda o teste
node "$TESTE_JS" "$SRC/hooks/lib/cwd-efetivo.cjs" "$RAIZ"
