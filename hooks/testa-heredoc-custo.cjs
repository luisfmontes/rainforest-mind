#!/usr/bin/env node
// @categoria: bateria
//
// Bateria do teto de corpo de heredoc analisado (design 2026-12-10-heredoc-inverter, D14 a D18).
// Uso: node hooks/testa-heredoc-custo.cjs
//
// Roda os sete gates que consomem hooks/lib/heredoc.cjs como o Claude Code roda: um processo por
// gate, com o payload JSON no stdin (montado aqui dentro; por argumento, payload grande passa do
// limite do Windows e o caso mediria um payload vazio). Um gate por vez, sem paralelo, com
// windowsHide e a pasta pessoal num diretorio temporario. Todo caso confere o exit (0 ou 2, nunca
// outro: gate que morre ou estoura o tempo deixa o comando passar, D16).

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const SRC = path.resolve(__dirname, "..");
const { TETO_ANALISADO_BYTES, TETO_ANALISADO_LINHAS, TETO_HEREDOCS } = require("./lib/heredoc.cjs");

const GATES = [
  "gate-bateria-sem-timeout",
  "gate-fechar-issue",
  "gate-mensagem-commit",
  "gate-publicacao-destino",
  "gate-staging-total",
  "gate-subagente-sem-gh",
  "gate-worktree",
];

const caixas = [];
function caixa(prefixo) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  caixas.push(d);
  return d;
}
const HOME = caixa("custo-home-");
const REPO = caixa("custo-repo-");
execFileSync("git", ["init", "-q", REPO], { stdio: "ignore", windowsHide: true });
const ENV = { ...process.env, HOME, USERPROFILE: HOME, APPDATA: HOME, LOCALAPPDATA: HOME, RAINFOREST_GATE_OFF: "", RAINFOREST_GATE_SEM_REDE: "1" };
delete ENV.CLAUDE_PROJECT_DIR;
delete ENV.RFM_ROOT;

// Um gate, um comando Bash, payload de subagente (os sete estao no escopo com agent_id).
function rodar(gate, comando, timeoutMs = 60000) {
  const payload = JSON.stringify({ tool_name: "Bash", cwd: REPO, agent_id: "custo", agent_type: "executor", tool_input: { command: comando } });
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(SRC, "hooks", gate + ".cjs")], {
    input: payload, cwd: REPO, env: ENV, encoding: "utf8", windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, signal: r.signal, ms: Date.now() - t0, stderr: r.stderr || "", erro: r.error ? String(r.error.message || r.error) : "" };
}

// O relogio de parede so erra para mais: com a maquina ocupada, o mesmo gate foi de 1,1 a 5,9 s
// (#859). Medida acima do limite se repete ate 3 vezes e vale a menor; codigo lento continua lento
// nas tres. Exit fora do esperado para na hora e e ele que volta: repetir esconderia gate instavel.
const TENTATIVAS = 3;
function menorTempo(medir, limiteMs, statusOk) {
  let menor = null;
  for (let i = 0; i < TENTATIVAS; i++) {
    const r = medir();
    if (!statusOk(r.status)) return r;
    if (menor === null || r.ms < menor.ms) menor = r;
    if (menor.ms <= limiteMs) break;
  }
  return menor;
}

let ok = 0;
let falhou = 0;
function caso(nome, cond, detalhe) {
  if (cond) { ok++; console.log("ok    " + nome); }
  else { falhou++; console.log("FALHA " + nome + ": " + detalhe); }
}
const resumo = (r) => JSON.stringify({ status: r.status, signal: r.signal, ms: r.ms, erro: r.erro, stderr: r.stderr.split("\n")[0].slice(0, 160) });

// Corpo analisado (`bash <<'EOF'`) com `bytes` caracteres em linhas `echo x...`.
function corpoEcho(bytes) {
  const linha = "echo xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n"; // 40 caracteres
  let c = linha.repeat(Math.floor(bytes / linha.length));
  c += "#".repeat(Math.max(0, bytes - c.length));
  return c;
}
const analisado = (corpo) => "bash <<'EOF'\n" + corpo + "\nEOF";

// ---- D14/D16: acima do teto barra, no teto passa, nos sete ----
const acima = analisado(corpoEcho(TETO_ANALISADO_BYTES + 232)); // 33.000 bytes
const noTeto = analisado(corpoEcho(32000));
console.log("== D14: teto " + TETO_ANALISADO_BYTES + " bytes / " + TETO_ANALISADO_LINHAS + " linhas ==");
for (const g of GATES) {
  const r = rodar(g, acima);
  caso("acima do teto barra nos sete (" + g + ")", r.status === 2 && /grave o script com a ferramenta Write/.test(r.stderr), resumo(r));
}
for (const g of GATES) {
  const r = rodar(g, noTeto);
  caso("no teto passa nos sete (" + g + ")", r.status === 0, resumo(r));
}

// ---- D15/D16: tempo no teto e exit acima dele, nos sete, um por vez ----
const LIMITE_MS = 5000;
const exit0ou2 = (s) => s === 0 || s === 2;
const exit2 = (s) => s === 2;
{
  const fila = (...rs) => { const usadas = rs.slice(); const f = () => { f.n++; return usadas.shift(); }; f.n = 0; return f; };
  const m = (ms, status = 0) => ({ ms, status });
  const pico = fila(m(6000), m(900));
  caso("#859: pico isolado se repete e vale a menor", menorTempo(pico, LIMITE_MS, exit0ou2).ms === 900 && pico.n === 2, "medidas " + pico.n);
  const lento = fila(m(9000), m(7000), m(8000));
  caso("#859: lento nas tres continua acima do limite", menorTempo(lento, LIMITE_MS, exit0ou2).ms === 7000 && lento.n === 3, "medidas " + lento.n);
  const quebra = fila(m(6000), m(100, 1), m(100));
  caso("#859: exit inesperado na repeticao nao se perde", menorTempo(quebra, LIMITE_MS, exit0ou2).status === 1 && quebra.n === 2, "medidas " + quebra.n);
}
const linhasAte = (bytes, f) => { let c = ""; for (let i = 0; c.length < bytes; i++) { const l = f(i); if (c.length + l.length > bytes) break; c += l; } return c; };
const formasNoTeto = [
  ["linhas repetidas", analisado(corpoEcho(32000))],
  ["cd distintos com o mesmo gh", analisado(linhasAte(32000, (i) => "cd d" + i + " && gh issue close 7\n"))],
  ["cd relativo repetido", analisado(linhasAte(32000, () => "cd x && gh issue close 7\n"))],
  ["16 heredocs repartindo o teto", Array.from({ length: 16 }, (_, k) => "bash <<'E" + k + "'\n" + corpoEcho(1990) + "\nE" + k + "\n").join("") + "ls"],
  ["heredoc unico gravado e executado", "cat > t.sh <<'EOF'\n" + corpoEcho(31900) + "\ngh issue close 7\nEOF\nbash t.sh"],
  // D18: o N^2 da revisao 5 no gate-publicacao-destino (o mesmo gh em cwds distintos).
  ["mesmo gh publicando em cwds distintos", analisado(linhasAte(32000, (i) => "cd d" + i + " && gh issue create --title t --body x\n"))],
  // Verificar (12/12): no teto, as rodadas 8 a 10 baratearam cada segmento e o N^2 cabia nos 5 s
  // (3,7 s); no topo, sem teto de corpo, 64 KB separam: 0,7 s com a repeticao reconhecida, 13,6 s sem
  // (98 KB davam 30 s, mas 3,3 s no gate-worktree, perto demais dos 5 s para um runner lento).
  ["mesmo gh publicando em cwds distintos no topo, 64 KB", linhasAte(64000, (i) => "cd d" + i + " && gh issue create --title t --body x\n")],
  // Revisao 6: no teto de contagem, o pior caso medido e um heredoc por publicacao.
  [TETO_HEREDOCS + " heredocs de uma linha publicando", Array.from({ length: TETO_HEREDOCS }, (_, i) => "bash <<'E'\ncd d" + i + " && gh issue create --title t --body x\nE\n").join("") + "ls"],
  // Revisao 8: token com milhares de `${` sem `}` (regex `[^}]*` era quadratico na cabeca do gh).
  ["token com 6200 ${x:- sem fechar em corpo analisado", analisado("\"g" + "${x:-".repeat(6200) + "\" issue close 7")],
  ["token com 6200 ${x:- sem fechar em cat > t.sh executado", "cat > t.sh <<'EOF'\n\"g" + "${x:-".repeat(6200) + "\" issue close 7\nEOF\nsh t.sh"],
  ["token com 8000 ${x:- sem fechar no topo", "\"g" + "${x:-".repeat(8000) + "\" issue close 7"],
  // Revisao 9: o regex do `case ... esac` no staging era cubico, e o inicio de cada segmento `.`
  // era recalculado do zero (quadratico). Dentro do teto e no topo, ate 100 KB.
  ["case in repetido sem esac, 24 KB", ". a; " + "case in ".repeat(3000)],
  ["case in repetido sem esac no topo, 96 KB", ". a; " + "case in ".repeat(12000)],
  ["4500 linhas (x). a", "(x). a\n".repeat(4500)],
  ["14000 linhas (x). a no topo, 98 KB", "(x). a\n".repeat(14000)],
  // Revisao 10: parenteses de prosa aninhados, cada `). a` casando com um `(` distante.
  ["4500 parenteses de prosa aninhados, 31 KB", "a (".repeat(4500) + "x" + "). a".repeat(4500)],
  ["14000 parenteses de prosa aninhados no topo, 98 KB", "a (".repeat(14000) + "x" + "). a".repeat(14000)],
  [TETO_HEREDOCS + " cat > t.sh publicando e executados", Array.from({ length: TETO_HEREDOCS }, (_, i) => "cat > t" + i + ".sh <<'E'\ncd d" + i + " && gh issue create --title t\nE\nbash t" + i + ".sh\n").join("")],
];
console.log("== D15: no teto, cada gate em ate " + LIMITE_MS + " ms com exit 0 ou 2 ==");
for (const [forma, cmd] of formasNoTeto) {
  for (const g of GATES) {
    const r = menorTempo(() => rodar(g, cmd, 120000), LIMITE_MS, exit0ou2);
    caso(forma + ": " + g + " em " + r.ms + " ms", exit0ou2(r.status) && r.ms <= LIMITE_MS, resumo(r));
  }
}
const cadeiaGrande = Array.from({ length: 16 }, (_, k) => "cat > d" + k + ".sh <<'EOF'\n" + (k > 0 ? "sh d" + (k - 1) + ".sh\n" : "") + corpoEcho(3000) + "\nEOF\n").join("") + "sh d15.sh";
const formasAcima = [
  ["1 MB analisado", analisado(corpoEcho(1000000))],
  ["16 x 60 KB analisados", Array.from({ length: 16 }, (_, k) => "bash <<'E" + k + "'\n" + corpoEcho(60000) + "\nE" + k + "\n").join("") + "ls"],
  ["cadeia de 16 com corpos de 3 KB", cadeiaGrande],
  // Revisao 6: o teto de bytes nao pegava N heredocs pequenos (1.000 vazios = 5,5 s; 20.000
  // estouravam o tempo do hook e o comando passava).
  [(TETO_HEREDOCS + 1) + " heredocs vazios", "bash <<'E'\nE\n".repeat(TETO_HEREDOCS + 1) + "ls"],
  ["20000 heredocs vazios", "bash <<'E'\nE\n".repeat(20000) + "ls"],
  ["700 heredocs de uma linha publicando", Array.from({ length: 700 }, (_, i) => "bash <<'E'\ncd d" + i + " && gh issue create --title t --body x\nE\n").join("") + "ls"],
  ["5000 cat > t.sh vazios e bash t.sh", "cat > t.sh <<'E'\nE\n".repeat(5000) + "bash t.sh"],
  // Revisao 7: heredoc dentro de `${...}` e de `"$(...)"`, que a contagem por operador nao via.
  ["20000 heredocs dentro de ${y:-$(...)}", "x=${y:-$(cat <<'E'\nE\n)}\n".repeat(20000) + "gh issue close 7"],
  ["20000 heredocs dentro de \"$(...)\"", "echo \"$(cat <<'E'\nE\n)\"\n".repeat(20000) + "git add -A"],
];
console.log("== D14/D16: acima do teto, exit 2 em ate " + LIMITE_MS + " ms ==");
for (const [forma, cmd] of formasAcima) {
  for (const g of GATES) {
    const r = menorTempo(() => rodar(g, cmd, 120000), LIMITE_MS, exit2);
    caso(forma + ": " + g + " sai 2 em " + r.ms + " ms", r.status === 2 && r.ms <= LIMITE_MS, resumo(r));
  }
}

// A mensagem do teto de contagem cita quantos heredocs o comando tem.
{
  const r = rodar("gate-fechar-issue", "bash <<'E'\nE\n".repeat(TETO_HEREDOCS + 1) + "ls");
  caso("mensagem do teto cita " + (TETO_HEREDOCS + 1) + " operadores", r.status === 2 && r.stderr.includes((TETO_HEREDOCS + 1) + " operadores"), resumo(r));
}

// ---- D17: corpo analisado nunca mais fraco que o topo ----
// As 26 grafias do gh de rev5-pares.cjs (handoff da revisao 5). Contrabarra por fromCharCode:
// num heredoc de teste ela some (memoria contrabarra-some-em-heredoc-de-teste).
const BS = String.fromCharCode(92);
const GRAFIAS = ["gh", "GH", "g" + BS + "h", BS + "gh", "'gh'", '"gh"', "g''h", 'g""h', "$'" + BS + "x67h'", "$'" + BS + "147h'", "$'" + BS + "u0067h'", "$G", "${G}", "$G" + "H", "${G}h", "$(echo gh)", "`echo gh`", "g${x}h", "$x$y", "/usr/bin/gh", "command gh", "env gh", "'g'h", "gh.exe", "Gh", "gH"];
console.log("== D17: corpo analisado igual ao topo (" + GRAFIAS.length + " grafias x 2 gates) ==");
for (const g of ["gate-subagente-sem-gh", "gate-fechar-issue"]) {
  for (const t of GRAFIAS) {
    const topo = rodar(g, t + " issue close 7");
    const corpo = rodar(g, "bash <<'EOF'\ncd a && " + t + " issue close 7\nEOF");
    caso("corpo igual ao topo: " + t + " (" + g + ")", topo.status === corpo.status && (topo.status === 0 || topo.status === 2), "topo " + resumo(topo) + " corpo " + resumo(corpo));
  }
}
// A perda da revisao 5, com a regua fixa: na base sai 2.
{
  const r = rodar("gate-subagente-sem-gh", "cat > t.sh <<'EOF'\n${G} issue close 7\nEOF\nbash t.sh");
  caso("D17 cat > t.sh com ${G} issue close 7 e bash t.sh barra (gate-subagente-sem-gh)", r.status === 2, resumo(r));
}

for (const d of caixas) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* melhor esforco */ } }
console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exit(falhou > 0 ? 1 : 0);
