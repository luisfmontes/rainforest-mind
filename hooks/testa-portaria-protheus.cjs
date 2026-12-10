#!/usr/bin/env node
"use strict";
/* Bateria da recusa dos agentes do fluxo rainforest em repositorio do trilho
 * protheus (Issue #795; design docs/rainforest/design/2026-12-10-portaria-protheus.md,
 * D1-D6; tarefa 1 do plano homonimo).
 *
 * Cada caso roda o hook `portaria.cjs` como PROCESSO REAL, com o payload do
 * PreToolUse de `Agent` no stdin, num repositorio git real criado em mkdtemp.
 * `RFM_ROOT` aponta para dentro da caixa, para o log de despachos e a config nao
 * tocarem a maquina (regra 15). Tudo e apagado ao final.
 *
 * Exit 0 = tudo passou; exit 1 = alguma falha. Placar no fim.
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const HOOK = path.join(__dirname, "portaria.cjs");
const TIMEOUT_MS = 60000;
const MARCA = "agente do fluxo rainforest";

let ok = 0;
let falhou = 0;
const caixas = [];

function caso(nome, cond, detalhe) {
  if (cond) {
    ok++;
    console.log(`  ok    ${nome}`);
  } else {
    falhou++;
    console.log(`  FALHA ${nome}${detalhe ? ` — ${String(detalhe).slice(0, 600)}` : ""}`);
  }
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: TIMEOUT_MS, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} falhou: ${r.stderr}`);
  return r.stdout;
}

// Repositorio com um commit. `gates` grava docs/plans/x.gates.json na raiz;
// `estado` cria docs/rainforest/estado/ (repositorio misto).
function novoRepo({ gates, estado }) {
  const sbx = fs.mkdtempSync(path.join(os.tmpdir(), "portaria-protheus-"));
  caixas.push(sbx);
  const repo = path.join(sbx, "repo");
  const dados = path.join(sbx, "dados");
  fs.mkdirSync(repo);
  fs.mkdirSync(dados);
  git(repo, ["init", "-q"]);
  git(repo, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  git(repo, ["config", "user.email", "t@t"]);
  git(repo, ["config", "user.name", "Test"]);
  fs.writeFileSync(path.join(repo, "README"), "test\n", "utf8");
  if (gates) {
    fs.mkdirSync(path.join(repo, "docs", "plans"), { recursive: true });
    fs.writeFileSync(path.join(repo, "docs", "plans", "x.gates.json"), "{}\n", "utf8");
  }
  if (estado) {
    fs.mkdirSync(path.join(repo, "docs", "rainforest", "estado"), { recursive: true });
    fs.writeFileSync(path.join(repo, "docs", "rainforest", "estado", ".gitkeep"), "", "utf8");
  }
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", "initial"]);
  return { repo, dados };
}

function despachar(r, subagente) {
  const payload = {
    session_id: "sessao-portaria-protheus",
    cwd: r.repo,
    hook_event_name: "PreToolUse",
    tool_name: "Agent",
    tool_input: { subagent_type: subagente, prompt: "Tarefa de teste.", isolation: "worktree" },
  };
  const env = { ...process.env, CLAUDE_PROJECT_DIR: r.repo, RFM_ROOT: r.dados, RFM_ESTADO_ROOT: r.repo };
  delete env.RAINFOREST_GATE_OFF;
  const res = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env,
    timeout: TIMEOUT_MS,
    windowsHide: true,
  });
  return { status: res.status, saida: `${res.stdout || ""}${res.stderr || ""}` };
}

function ultimaDecisao(r) {
  const p = path.join(r.dados, "portaria", "despachos.jsonl");
  if (!fs.existsSync(p)) return null;
  const linhas = fs.readFileSync(p, "utf8").split("\n").filter((l) => l.trim() !== "");
  return linhas.length ? JSON.parse(linhas[linhas.length - 1]) : null;
}

try {
  console.log("Recusa em repositorio protheus (docs/plans/x.gates.json na raiz)");
  const protheus = novoRepo({ gates: true });

  const c1 = despachar(protheus, "rainforest-mind:executor");
  caso("1. rainforest-mind:executor sai 2 e aponta /protheus:implement",
    c1.status === 2 && c1.saida.includes(MARCA) && c1.saida.includes("trilho protheus") && c1.saida.includes("/protheus:implement"),
    `exit ${c1.status}: ${c1.saida}`);
  const d1 = ultimaDecisao(protheus);

  const c2 = despachar(protheus, "tester");
  caso("2. tester nu sai 2 e aponta /protheus:test-web",
    c2.status === 2 && c2.saida.includes(MARCA) && c2.saida.includes("/protheus:test-web"),
    `exit ${c2.status}: ${c2.saida}`);

  const c3 = despachar(protheus, "rainforest-mind:revisor");
  caso("3. rainforest-mind:revisor sai 2 e aponta protheus-reviewer",
    c3.status === 2 && c3.saida.includes(MARCA) && c3.saida.includes("protheus-reviewer"),
    `exit ${c3.status}: ${c3.saida}`);

  const c4 = despachar(protheus, "rainforest-mind:planejador");
  caso("4. rainforest-mind:planejador sai 2 e aponta /protheus:plan",
    c4.status === 2 && c4.saida.includes(MARCA) && c4.saida.includes("/protheus:plan"),
    `exit ${c4.status}: ${c4.saida}`);

  caso("5. despachos.jsonl grava deny do executor",
    d1 !== null && d1.decisao === "deny" && d1.agente === "executor" && String(d1.motivo || "").includes(MARCA),
    JSON.stringify(d1));

  console.log("Contornos que a recusa nao alcanca");
  // So os dois formatos exatos sao do rainforest (design D2): outro prefixo e de outro plugin.
  const c6p = despachar(protheus, "protheus:tester");
  caso("6. protheus:tester (outro plugin, mesmo nome) nao e recusado por este motivo",
    !c6p.saida.includes(MARCA), `exit ${c6p.status}: ${c6p.saida}`);

  const c5 = despachar(protheus, "protheus:protheus-implementer");
  caso("7. protheus:protheus-implementer nao e recusado por este motivo",
    !c5.saida.includes(MARCA), `exit ${c5.status}: ${c5.saida}`);

  const c6 = despachar(protheus, "rainforest-mind:documentador");
  caso("8. rainforest-mind:documentador nao e recusado por este motivo",
    !c6.saida.includes(MARCA), `exit ${c6.status}: ${c6.saida}`);

  const semTrilho = novoRepo({ gates: false });
  const c7 = despachar(semTrilho, "rainforest-mind:executor");
  caso("9. repositorio sem .gates.json nao recusa o executor por este motivo",
    !c7.saida.includes(MARCA), `exit ${c7.status}: ${c7.saida}`);

  const misto = novoRepo({ gates: true, estado: true });
  const c8 = despachar(misto, "rainforest-mind:executor");
  caso("10. repositorio misto (docs/rainforest/estado/) nao recusa por este motivo",
    !c8.saida.includes(MARCA), `exit ${c8.status}: ${c8.saida}`);
} catch (err) {
  falhou++;
  console.log(`  FALHA erro inesperado — ${err && err.stack ? err.stack : err}`);
} finally {
  for (const c of caixas) {
    try { fs.rmSync(c, { recursive: true, force: true }); } catch (_) { /* limpeza best-effort */ }
  }
}

console.log(`\nok ${ok}, falhou ${falhou}`);
process.exit(falhou === 0 ? 0 : 1);
