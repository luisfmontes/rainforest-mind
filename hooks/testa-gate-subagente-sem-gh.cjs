#!/usr/bin/env node
"use strict";
/* Bateria do gate-subagente-sem-gh (D1, D2, D3, D6 — tarefa 1 do plano
 * `docs/rainforest/planos/gate-subagente-sem-gh.md`).
 *
 * O payload é o mesmo fixture de `gate-bateria-sem-timeout` (payload real de
 * PreToolUse/Bash de subagente, capturado em 2026-09-24), com só
 * `tool_input.command` trocado por caso.
 *
 * Roda o hook como processo real, payload no stdin. Isolamento: cada caso usa
 * um projeto em mkdtemp (CLAUDE_PROJECT_DIR e RFM_ROOT dentro dele) — nunca
 * escreve em ~/.rainforest nem em ~/.claude* reais.
 *
 * Exit 0 = tudo passou; exit 1 = alguma falha.
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const HOOK = path.join(__dirname, "gate-subagente-sem-gh.cjs");
const BASE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "busca-raiz", "payload-bash-subagente.json"), "utf8"));

let ok = 0;
let falhou = 0;
function caso(nome, obtido, esperado) {
  if (obtido === esperado) {
    ok++;
    console.log(`  ok    ${nome} — esperado ${esperado}, obtido ${obtido}`);
  } else {
    falhou++;
    console.log(`  FALHA ${nome} — esperado ${esperado}, obtido ${obtido}`);
  }
}

function casoContem(nome, status, stderr, esperadoStatus, trechosStderr) {
  let ok_local = status === esperadoStatus;
  if (ok_local && Array.isArray(trechosStderr)) {
    for (const trecho of trechosStderr) {
      if (!stderr.includes(trecho)) {
        ok_local = false;
        break;
      }
    }
  }
  if (ok_local) {
    ok++;
    console.log(`  ok    ${nome} — status ${esperadoStatus}, stderr contém trechos esperados`);
  } else {
    falhou++;
    console.log(`  FALHA ${nome} — status esperado ${esperadoStatus}, obtido ${status}; trechos: ${JSON.stringify(trechosStderr)}; stderr: ${stderr}`);
  }
}

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), "subagente-sem-gh-"));
process.on("exit", () => fs.rmSync(caixa, { recursive: true, force: true }));
const projeto = path.join(caixa, "projeto");
fs.mkdirSync(path.join(projeto, ".rainforest"), { recursive: true });

function rodar(comando, { subagente = true, config } = {}) {
  const payload = JSON.parse(JSON.stringify(BASE));
  payload.tool_input.command = comando;
  payload.cwd = projeto;
  if (!subagente) { delete payload.agent_id; delete payload.agent_type; }
  const cfg = path.join(projeto, ".rainforest", "config.json");
  if (config) fs.writeFileSync(cfg, JSON.stringify(config)); else fs.rmSync(cfg, { force: true });
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload), encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: projeto, RFM_ROOT: path.join(caixa, "dados") },
  });
  return { status: r.status, stderr: r.stderr || "" };
}

console.log("== gate-subagente-sem-gh ==");

// === D2/D3: comandos que ESCREVEM no GitHub → 2 em subagente ===

let r = rodar("gh issue close 12");
caso("(D2) gh issue close 12 em subagente", r.status, 2);

r = rodar("gh issue comment 12 -b x");
caso("gh issue comment 12 -b x em subagente", r.status, 2);

r = rodar("gh pr merge 1");
caso("gh pr merge 1 em subagente", r.status, 2);

r = rodar("gh pr create -t t -b b");
caso("gh pr create -t t -b b em subagente", r.status, 2);

r = rodar("gh release create v1");
caso("gh release create v1 em subagente", r.status, 2);

// Integração (2026-09-28): flag global antes da família, ou entre família e
// verbo, e `-XPOST` colado escapavam (saíam 0).
r = rodar("gh -R o/r issue close 12");
caso("(integração) gh -R o/r issue close 12 em subagente", r.status, 2);
r = rodar("gh --repo o/r pr create -t t -b b");
caso("(integração) gh --repo o/r pr create em subagente", r.status, 2);
r = rodar("gh issue -R o/r close 12");
caso("(integração) gh issue -R o/r close 12 em subagente", r.status, 2);
r = rodar("gh api -XPOST repos/o/r/issues");
caso("(integração) gh api -XPOST em subagente", r.status, 2);
r = rodar("gh -R o/r issue view 12");
caso("(integração) gh -R o/r issue view 12 (leitura) em subagente", r.status, 0);

r = rodar("gh workflow run x.yml");
caso("gh workflow run x.yml em subagente", r.status, 2);

r = rodar("gh run rerun 1");
caso("gh run rerun 1 em subagente", r.status, 2);

r = rodar("gh api -X PATCH repos/o/r/issues/1 -f state=closed");
caso("gh api -X PATCH ... em subagente", r.status, 2);

r = rodar("gh api repos/o/r/issues/1/comments -f body=x");
caso("gh api ... -f body=x sem -X (POST implícito) em subagente", r.status, 2);

r = rodar("gh issue \\close 12");
caso("gh issue \\close 12 (contrabarra) em subagente", r.status, 2);

r = rodar("gh issue $'close' 12");
caso("gh issue $'close' 12 (ANSI-C) em subagente", r.status, 2);

r = rodar("stdbuf -oL gh issue close 12");
caso("stdbuf -oL gh issue close 12 em subagente", r.status, 2);

r = rodar('bash -c "gh issue close 12"');
caso('bash -c "gh issue close 12" em subagente', r.status, 2);

r = rodar('bash -c "$x"');
caso('bash -c "$x" (ilegível) em subagente', r.status, 2);

r = rodar('eval "$x"');
caso('eval "$x" (ilegível) em subagente', r.status, 2);

// zerar-issues-14, tarefa 5 (achado 2): here-string que alimenta um shell é o
// script, e `$'...'` como script de eval ou de here-string é ilegível.
r = rodar(`bash <<<$'gh issue close 12'`);
caso("(achado 2) bash <<<$'gh issue close 12' em subagente", r.status, 2);

r = rodar(`bash <<< $'gh issue close 12'`);
caso("(achado 2) bash <<< $'gh issue close 12' (com espaço) em subagente", r.status, 2);

r = rodar(`eval $'echo hi\\ngh issue close 12'`);
caso("(achado 2) eval $'echo hi\\ngh issue close 12' (\\n literal) em subagente", r.status, 2);

r = rodar(`eval $'gh\\tissue close 12'`);
caso("(achado 2) eval $'gh\\tissue close 12' em subagente", r.status, 2);

r = rodar(`bash <<< 'gh issue close 12'`);
caso("(achado 2) bash <<< 'gh issue close 12' em subagente", r.status, 2);

r = rodar(`cat <<< $'texto'`);
caso("(achado 2) cat <<< $'texto' (não é shell) em subagente", r.status, 0);

r = rodar(`bash <<<"echo hi"`);
caso('(achado 2) bash <<<"echo hi" em subagente', r.status, 0);

// Revisao de seguranca do commit 6b306b39: o bash usa o ULTIMO here-string, e o
// `$'` no meio do texto do eval tambem e ilegivel.
r = rodar(`bash <<< 'echo' <<< $'gh issue close 12'`);
caso("(rev 6b306b39) dois here-strings, o segundo com gh, em subagente", r.status, 2);

r = rodar(`eval "echo hi;" $'gh issue close 12'`);
caso("(rev 6b306b39) eval com $' no meio do texto em subagente", r.status, 2);

// Revisao de seguranca do commit c66b56ee: o here-string do fish passa pela regra
// do fish (contrabarra e chaves sao ilegiveis), nao pela do bash.
r = rodar(`fish <<< 'g{h,} issue close 12'`);
caso("(rev c66b56ee) fish <<< com chaves em subagente", r.status, 2);

r = rodar("cat > /tmp/x.sh <<'EOF'\ngh issue close 12\nEOF");
caso("cat > /tmp/x.sh <<'EOF' com gh issue close 12 no corpo em subagente", r.status, 2);

// === Mensagem de bloqueio (D6): nomeia o comando, diz que é da janela
// principal, e mostra como medir pelo payload no stdin ===
r = rodar("gh issue close 12");
casoContem(
  "(D6) mensagem de bloqueio nomeia o comando, a janela principal e o payload no stdin",
  r.status, r.stderr, 2,
  ["gh issue close 12", "janela principal", "payload JSON no stdin"]
);

// === Leituras (não podem quebrar) → 0 ===

r = rodar("gh issue view 12");
caso("gh issue view 12 (leitura) em subagente", r.status, 0);

r = rodar("gh issue list");
caso("gh issue list (leitura) em subagente", r.status, 0);

r = rodar("gh pr view 1");
caso("gh pr view 1 (leitura) em subagente", r.status, 0);

r = rodar("gh pr checks 1");
caso("gh pr checks 1 (leitura) em subagente", r.status, 0);

r = rodar("gh run view 1");
caso("gh run view 1 (leitura) em subagente", r.status, 0);

r = rodar("gh api repos/o/r/issues/1");
caso("gh api repos/o/r/issues/1 (GET, leitura) em subagente", r.status, 0);

r = rodar("gh api -X GET repos/o/r/issues -f state=open");
caso("gh api -X GET ... -f state=open (GET explícito) em subagente", r.status, 0);

r = rodar('echo "gh issue close 12"');
caso('echo "gh issue close 12" (texto citado) em subagente', r.status, 0);

// === Janela principal (sem agent_id) — nunca barrada ===

r = rodar("gh issue close 12", { subagente: false });
caso("gh issue close 12 sem agent_id (janela principal)", r.status, 0);

r = rodar("gh pr create -t t -b b", { subagente: false });
caso("gh pr create -t t -b b sem agent_id (janela principal)", r.status, 0);

r = rodar("node scripts/fechar-issue.cjs 12 --comando x --saida y", { subagente: false });
caso("node scripts/fechar-issue.cjs ... sem agent_id (janela principal)", r.status, 0);

// === Bateria versionada roda em subagente (sem gh na linha de comando) ===

r = rodar("bash hooks/testa-gate-fechar-issue.sh");
caso("bash hooks/testa-gate-fechar-issue.sh em subagente", r.status, 0);

r = rodar("node hooks/testa-gate-bateria-sem-timeout.cjs");
caso("node hooks/testa-gate-bateria-sem-timeout.cjs em subagente", r.status, 0);

// === Toggle desligado no projeto → 0 mesmo com escrita ===

r = rodar("gh issue close 12", { config: { "subagente-sem-gh": false } });
caso("toggle subagente-sem-gh false no projeto → 0", r.status, 0);

// === O gate nunca derruba a sessão por erro próprio ===

const rVazio = spawnSync(process.execPath, [HOOK], {
  input: "", encoding: "utf8",
  env: { ...process.env, CLAUDE_PROJECT_DIR: projeto },
});
caso("stdin vazio → 0", rVazio.status, 0);

const rMalformado = spawnSync(process.execPath, [HOOK], {
  input: "{ isto nao e json", encoding: "utf8",
  env: { ...process.env, CLAUDE_PROJECT_DIR: projeto },
});
caso("payload malformado → 0", rMalformado.status, 0);

const payloadOutraFerramenta = JSON.parse(JSON.stringify(BASE));
payloadOutraFerramenta.tool_input = { file_path: "/tmp/x" };
payloadOutraFerramenta.tool_name = "Read";
const rOutraFerramenta = spawnSync(process.execPath, [HOOK], {
  input: JSON.stringify(payloadOutraFerramenta), encoding: "utf8",
  env: { ...process.env, CLAUDE_PROJECT_DIR: projeto },
});
caso("tool_name = Read, não Bash → 0", rOutraFerramenta.status, 0);

// =====================================================================
// Tarefa 2 (D4/D5): script executado é lido, com isenção de bateria
// rastreada. Caixa de areia própria (mktemp -d), arquivos REAIS em disco —
// os fixtures só CONTÊM o texto `gh issue close 12`/forma de chamada, NUNCA
// são executados: a bateria só manda o payload PreToolUse ao hook.
// =====================================================================

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function rodarComCwd(comando, cwdReal, { subagente = true } = {}) {
  const payload = JSON.parse(JSON.stringify(BASE));
  payload.tool_input.command = comando;
  payload.cwd = cwdReal;
  if (!subagente) { delete payload.agent_id; delete payload.agent_type; }
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload), encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwdReal, RFM_ROOT: path.join(caixa, "dados-d4-d5") },
  });
  return { status: r.status, stderr: r.stderr || "" };
}

console.log("== gate-subagente-sem-gh (tarefa 2: D4/D5) ==");

// --- D4: segmento executa um arquivo — lido antes de rodar ---

const sandboxD4 = path.join(caixa, "sandbox-d4");
fs.mkdirSync(sandboxD4, { recursive: true });
fs.writeFileSync(path.join(sandboxD4, "x.sh"), "gh issue close 12\n");
fs.writeFileSync(path.join(sandboxD4, "view.sh"), "gh issue view 12\n");
fs.writeFileSync(path.join(sandboxD4, "commentado.sh"), "# gh issue close 12\n");
fs.writeFileSync(path.join(sandboxD4, "y.cjs"), "execFileSync('gh', ['issue', 'close', '12']);\n");

const xshAbs = toPosix(path.join(sandboxD4, "x.sh"));

r = rodarComCwd(`bash ${xshAbs}`, sandboxD4);
casoContem("(D4) bash script avulso com gh issue close", r.status, r.stderr, 2, ["x.sh:1"]);

r = rodarComCwd(`sh ${xshAbs}`, sandboxD4);
caso("(D4) sh <caminho absoluto de x.sh> em subagente", r.status, 2);

// Integração (2026-09-28): quatro formas escapavam da leitura do script.
fs.writeFileSync(path.join(sandboxD4, "y.py"), "import subprocess\nsubprocess.run(['gh', 'issue', 'close', '12'])\n");
fs.writeFileSync(path.join(sandboxD4, "z.sh"), "G=gh\n$G issue close 12\n");
r = rodarComCwd(`python3 ${toPosix(path.join(sandboxD4, "y.py"))}`, sandboxD4);
caso("(integração) python3 script com gh issue close", r.status, 2);
r = rodarComCwd(`bash < ${xshAbs}`, sandboxD4);
caso("(integração) bash < x.sh (stdin redirecionado)", r.status, 2);
r = rodarComCwd(`cat ${xshAbs} | bash`, sandboxD4);
caso("(integração) cat x.sh | bash (pipe)", r.status, 2);
r = rodarComCwd(`bash ${toPosix(path.join(sandboxD4, "z.sh"))}`, sandboxD4);
caso("(integração) script com variavel no lugar do gh", r.status, 2);
r = rodarComCwd(`cat ${xshAbs} | grep issue`, sandboxD4);
caso("(integração) cat x.sh | grep (leitura, nao interpretador)", r.status, 0);

r = rodarComCwd(`source ${xshAbs}`, sandboxD4);
caso("(D4) source <caminho absoluto de x.sh> em subagente", r.status, 2);

r = rodarComCwd(`. ${xshAbs}`, sandboxD4);
caso("(D4) . <caminho absoluto de x.sh> (dot) em subagente", r.status, 2);

r = rodarComCwd("./x.sh", sandboxD4);
caso("(D4) ./x.sh (caminho direto) em subagente", r.status, 2);

r = rodarComCwd("bash x.sh", sandboxD4);
caso("(D4) bash x.sh (caminho relativo resolvido contra o cwd do payload) em subagente", r.status, 2);

r = rodarComCwd("bash view.sh", sandboxD4);
caso("(D4) bash view.sh (só gh issue view, leitura) em subagente", r.status, 0);

r = rodarComCwd("bash commentado.sh", sandboxD4);
caso("(D4) bash commentado.sh (linha # gh issue close 12 comentada) em subagente", r.status, 0);

r = rodarComCwd("bash nao-existe.sh", sandboxD4);
caso("(D4) bash nao-existe.sh (arquivo inexistente) em subagente", r.status, 0);

r = rodarComCwd("node y.cjs", sandboxD4);
caso("(D4) node y.cjs (forma de chamada execFileSync('gh', [...])) em subagente", r.status, 2);

// --- D5: isenção de bateria testa-* rastreada, e exceção de fechar-issue.cjs ---

const sandboxD5 = path.join(caixa, "sandbox-d5");
fs.mkdirSync(sandboxD5, { recursive: true });
spawnSync("git", ["init", "-q"], { cwd: sandboxD5 });
spawnSync("git", ["config", "user.email", "teste" + "@" + "invalido.local"], { cwd: sandboxD5 });
spawnSync("git", ["config", "user.name", "Teste"], { cwd: sandboxD5 });

fs.writeFileSync(path.join(sandboxD5, "testa-a.sh"), "gh issue close 12\n");
spawnSync("git", ["add", "testa-a.sh"], { cwd: sandboxD5 });
spawnSync("git", ["commit", "-q", "-m", "fixture testa-a"], { cwd: sandboxD5 });

r = rodarComCwd("bash testa-a.sh", sandboxD5);
caso("(D5) testa-a.sh rastreado (commitado) com gh issue close 12 em subagente", r.status, 0);

fs.writeFileSync(path.join(sandboxD5, "testa-a.sh"), "gh issue close 12\necho depois do commit\n");
r = rodarComCwd("bash testa-a.sh", sandboxD5);
caso("(D5) testa-a.sh alterado depois do commit continua isento", r.status, 0);

fs.writeFileSync(path.join(sandboxD5, "testa-b.sh"), "gh issue close 12\n");
spawnSync("git", ["add", "testa-b.sh"], { cwd: sandboxD5 });
r = rodarComCwd("bash testa-b.sh", sandboxD5);
caso("(D5) testa-b.sh só no stage (git add, sem commit) em subagente", r.status, 0);

fs.writeFileSync(path.join(sandboxD5, "testa-c.sh"), "gh issue close 12\n");
r = rodarComCwd("bash testa-c.sh", sandboxD5);
casoContem("(D5) testa-c.sh não rastreado em subagente (mensagem diz git add)", r.status, r.stderr, 2, ["git add"]);

fs.writeFileSync(path.join(sandboxD5, "outro.sh"), "gh issue close 12\n");
spawnSync("git", ["add", "outro.sh"], { cwd: sandboxD5 });
spawnSync("git", ["commit", "-q", "-m", "fixture outro"], { cwd: sandboxD5 });
r = rodarComCwd("bash outro.sh", sandboxD5);
caso("(D5) outro.sh rastreado mas não se chama testa-* em subagente", r.status, 2);

fs.mkdirSync(path.join(sandboxD5, "scripts"), { recursive: true });
fs.writeFileSync(path.join(sandboxD5, "scripts", "fechar-issue.cjs"), "// fechador oficial, monta o comando gh dinamicamente\n");
spawnSync("git", ["add", "scripts/fechar-issue.cjs"], { cwd: sandboxD5 });
spawnSync("git", ["commit", "-q", "-m", "fixture fechar-issue"], { cwd: sandboxD5 });

r = rodarComCwd("node scripts/fechar-issue.cjs 12 --comando x --saida y", sandboxD5);
caso("(D5) node scripts/fechar-issue.cjs em subagente → pelo nome, mesmo versionado", r.status, 2);

r = rodarComCwd("node scripts/fechar-issue.cjs 12 --comando x --saida y", sandboxD5, { subagente: false });
caso("(D5) node scripts/fechar-issue.cjs sem agent_id (janela principal) → 0", r.status, 0);

// --- Revisão (2026-09-28): alias, código inline e PowerShell escapavam ---
console.log("== gate-subagente-sem-gh (revisão: alias, inline, PowerShell) ==");

const sandboxRev = path.join(caixa, "sandbox-rev");
fs.mkdirSync(sandboxRev, { recursive: true });
fs.writeFileSync(path.join(sandboxRev, "m.ps1"), "gh issue close 12\n");
fs.writeFileSync(path.join(sandboxRev, "ok.ps1"), "Write-Host oi\n");
fs.writeFileSync(path.join(sandboxRev, "lista.pl"), "system('gh', 'issue', 'close', '12');\n");
fs.writeFileSync(path.join(sandboxRev, "sys.py"), "import os\nos.system(\"gh issue close 12\")\n");
fs.writeFileSync(path.join(sandboxRev, "limpo.py"), "print('gh is a cli')\n");
const ps1Abs = toPosix(path.join(sandboxRev, "m.ps1"));

const casosRevisao = [
  ['gh alias set co "issue close" && gh co 12', 2, "(revisão) gh alias set + uso do alias"],
  ["gh co 12", 2, "(revisão) gh <família desconhecida> (alias salvo) em posição de comando"],
  ["gh extension install o/r", 2, "(revisão) gh extension install"],
  ["gh gist create a.txt", 2, "(revisão) gh gist create"],
  [`node -e "require('child_process').execSync('gh issue close 12')"`, 2, "(revisão) node -e com gh issue close"],
  [`python -c "import os; os.system('gh issue close 12')"`, 2, "(revisão) python -c com gh issue close"],
  [`pwsh ${ps1Abs}`, 2, "(revisão) pwsh <arquivo .ps1 com gh issue close>"],
  [`powershell -NoProfile -File ${ps1Abs}`, 2, "(revisão) powershell -File <.ps1>"],
  ["./m.ps1", 2, "(revisão) ./m.ps1 (caminho direto)"],
  ['pwsh -Command "gh issue close 12"', 2, "(revisão) pwsh -Command com gh issue close"],
  // zerar-issues-14, revisão 2: .ps1 relativo, -ec, here-string de dado, regex com $' e $IFS.
  ['pwsh -wd "C:/R&D" -File m.ps1', 2, "(#900) o valor da opção não esconde o script do -File"],
  ["pwsh -File m.ps1", 2, "(r14 rev 2) pwsh -File <.ps1 relativo>"],
  ["pwsh m.ps1", 2, "(r14 rev 2) pwsh <.ps1 relativo>"],
  ["pwsh -nop -ec Z2ggaXNzdWUgY2xvc2UgMTI=", 2, "(r14 rev 2) pwsh -ec (apelido de -EncodedCommand)"],
  ['bash ./deploy.sh <<< "$answer"', 0, "(r14 rev 2) here-string como dado de script de arquivo"],
  ["bash -s ./x <<< $'gh issue close 12'", 2, "(r14 rev seg 4fb5da84) bash -s le o script do stdin"],
  [`bash -c 'grep -c "^$" f.txt'`, 0, "(r14 rev 2) $ seguido de aspa dentro de aspas e texto"],
  ["gh${IFS}issue${IFS}close${IFS}12", 2, "(r14 rev 2) $IFS no gate de subagente"],
  ["gh issue close$IFS#12", 2, "(r14 rev seg 16571bcd) $IFS colado em # separa a palavra"],
  ["bash --rcfile ./rc <<< $'gh issue close 12'", 2, "(r14 rev seg 16571bcd) --rcfile consome o valor"],
  ["bash /dev/stdin <<< $'gh issue close 12'", 2, "(r14 rev seg 16571bcd) /dev/stdin e o proprio stdin"],
  ["bash //dev/stdin <<< $'gh issue close 12'", 2, "(r14 rev seg d9edb887) //dev/stdin"],
  ["bash /dev/./stdin <<< $'gh issue close 12'", 2, "(r14 rev seg d9edb887) /dev/./stdin"],
  ["bash ../../dev/fd/0 <<< $'gh issue close 12'", 2, "(r14 rev seg d9edb887) ../../dev/fd/0"],
  ["bash /de?/stdin <<< $'gh issue close 12'", 2, "(r14 rev seg df379adb) glob monta o caminho do stdin"],
  [`eval "grep 'x$' f"`, 0, "(r14 rev 3) eval com ancora $' citada nao e aspa ANSI-C"],
  [`eval 'grep "^$" f.txt'`, 0, "(r14 rev 3) eval com ^$\" citado"],
  ["eval echo hi\\; $'gh' issue close 12", 2, "(r14 rev 3) eval com $' fora de aspas segue ilegivel"],
  [`eval '$'"'gh' issue comment 5 --body hi"`, 2, "(r14 rev 4) eval com $' montado por palavra mista de aspas"],
  [`eval '$'"'gh' pr merge 5"`, 2, "(r14 rev 4) eval palavra mista com pr merge"],
  [`eval 'true;'"$'gh' issue comment 5 --body hi"`, 2, "(r14 rev 4) eval palavra mista com prefixo"],
  [`eval "true; "'$'"'gh' pr create --title t --body b"`, 2, "(r14 rev 4) eval palavra mista em tres partes"],
  [`eval \\$\\'gh\\'" issue"" ""commen""t 5 -"-b"ody"' hi'`, 2, "(r14 rev 4) eval com \\$\\' escapado fora de aspas"],
  [`eval "\\$'gh' "iss"ue co"'mment 5 --body hi'`, 2, "(r14 rev 4) eval com \\$ escapado dentro de aspa dupla"],
  [`eval 'gh issue close 12'""`, 2, "(r14 rev seg ab00f990) eval com palavra mista sem $"],
  [`eval 'g'"h issue close 12"`, 2, "(r14 rev seg ab00f990) eval com gh partido entre aspas"],
  [`eval "gh"' issue comment 5 --body hi'`, 2, "(r14 rev seg ab00f990) eval com comment partido entre aspas"],
  [`eval 'echo ok; '"gh issue close 12"`, 2, "(r14 rev seg ab00f990) eval com prefixo e gh em aspa dupla"],
  [`eval -- 'gh issue close 12'`, 2, "(r14 rev seg ab00f990) eval pula o --"],
  [`eval 'echo "gh issue close 12"'`, 0, "(r14 rev seg ab00f990) eval com gh so citado dentro do echo"],
  [`eval 'grep "x$"'" f"`, 0, "(r14 rev 4) eval palavra mista com ancora $\" citada"],
  [`eval "gh"\\ issue\\ comment\\ 5\\ --body\\ hi`, 2, "(r14 rev 5) eval com aspa e contrabarra na mesma palavra"],
  [`eval g"h"\\ pr\\ create\\ --title\\ t\\ --body\\ b`, 2, "(r14 rev 5) eval g\"h\" com espacos escapados"],
  [`eval "gh"\\ issue\\ close\\ 12`, 2, "(r14 rev 5) eval \"gh\" com close escapado"],
  [`bash -c "eval \\"gh issue comment 5 --body hi\\""`, 2, "(r14 rev 5) bash -c com eval e aspas escapadas"],
  [`bash -c "eval 'g'\\"h issue comment 5 --body hi\\""`, 2, "(r14 rev 5) bash -c com eval de palavra mista"],
  [`sh -c "eval 'g'\\"h pr create --title t --body b\\""`, 2, "(r14 rev 5) sh -c com eval de palavra mista"],
  [`bash -c "echo \\"oi\\""`, 0, "(r14 rev 5) bash -c com aspas escapadas sem gh"],
  [`eval "echo"\\ oi`, 0, "(r14 rev 5) eval com aspa e contrabarra sem gh"],
  [`'/tmp/x'"'"/bash -c "gh issue close 12"`, 2, "(r14 rev seg 96d90aa4) executavel com aspa simples no valor"],
  [`'/tmp/x"'/bash -c "gh issue close 12"`, 2, "(r14 rev seg 96d90aa4) executavel com aspa dupla no valor"],
  [`'/tmp/a"'"'"/bash -c "gh issue close 12"`, 2, "(r14 rev seg 80c4c70a) executavel com as duas aspas no valor"],
  [`'C:\\x'"'"'\\bash' -c "gh issue close 12"`, 2, "(r14 rev seg 80c4c70a) executavel com aspa e contrabarra no valor"],
  [`'/tmp/x'"'"/bash -c "echo oi"`, 0, "(r14 rev seg 80c4c70a) executavel com aspa no valor sem gh"],
  [`'/tmp/$'"'"/bash -c "gh issue close 12"`, 2, "(r14 rev seg a0e4336a) executavel com $ no diretorio e aspa no valor"],
  ["'/tmp/`'\"'\"/bash -c \"gh issue close 12\"", 2, "(r14 rev seg a0e4336a) executavel com crase no diretorio e aspa no valor"],
  [`"e"'val' "gh issue close 12"`, 2, "(r14 rev 6) eval em palavra mista sai pelo valor"],
  [`'/usr/bin/'"ba"sh -c "gh issue comment 5 --body hi"`, 2, "(r14 rev 6) executavel em palavra mista com diretorio"],
  ['bash -o pipefail ./x.sh <<< "$a"', 0, "(r14 rev seg 16571bcd) -o consome o valor e o script e arquivo"],
  ["pwsh -EncodedCommand ZwBoAA==", 2, "(revisão) pwsh -EncodedCommand (ilegível)"],
  ['cmd /c "gh issue close 12"', 2, "(revisão) cmd /c com gh issue close"],
  [`node --eval="require('child_process').execSync('gh issue close 12')"`, 2, "(revisão 2) node --eval=\"...\" (flag com = e valor citado)"],
  [`node -e='require("child_process").execSync("gh pr merge 1")'`, 2, "(revisão 2) node -e='...'"],
  [`python -Bc "import os; os.system('gh issue close 12')"`, 2, "(revisão 2) python -Bc (flags agrupadas)"],
  [`python -uc "import os; os.system('gh issue close 12')"`, 2, "(revisão 2) python -uc"],
  [`perl -we "system('gh issue close 12')"`, 2, "(revisão 2) perl -we"],
  [`perl -Mfeature -e "system('gh issue close 12')"`, 2, "(revisão 2) perl -Mfeature -e (letra e dentro do valor de -M)"],
  [`python -m pytest -q`, 0, "(revisão 2) python -m pytest (sem código inline)"],
  [`gh api graphql -f query="query { viewer { login } }"`, 0, "(revisão 2) gh api graphql com query (leitura)"],
  [`gh api graphql -f query="mutation { closeIssue(input:{issueId:\\"x\\"}) { clientMutationId } }"`, 2, "(revisão 2) gh api graphql com mutation"],
  ["perl -Mfeature ./lista.pl", 2, "(revisão 3) perl -Mfeature <arquivo com gh> (valor do -M não esconde o arquivo)"],
  ["python3 ./sys.py", 2, "(revisão 3) python3 <arquivo com os.system(\"gh issue close 12\")>"],
  ["python3 ./limpo.py", 0, "(revisão 3) python3 <arquivo sem gh>"],
  ["gh api graphql -f query=@q.graphql", 2, "(revisão 3) gh api graphql -f query=@arquivo (não se lê)"],
  ["gh api graphql --input q.json", 2, "(revisão 3) gh api graphql --input"],
  ["python3 -c 'print(1)'", 0, "(revisão) python3 -c sem gh"],
  [`node -e "console.log('gh is nice')"`, 0, "(revisão) node -e com 'gh' como palavra"],
  ["pwsh ./ok.ps1", 0, "(revisão) pwsh <.ps1 sem gh>"],
  ['pwsh -Command "Get-ChildItem"', 0, "(revisão) pwsh -Command sem gh"],
  ["gh pr checkout 3", 0, "(revisão) gh pr checkout (família conhecida, leitura)"],
  ["gh --version", 0, "(revisão) gh --version"],
];
for (const [comando, esperado, nome] of casosRevisao) {
  caso(nome, rodarComCwd(comando, sandboxRev).status, esperado);
}
// Revisão 3: medir um gate com payload no stdin — o método que o perfil
// prescreve — não pode ser negado só porque o fonte do gate cita `gh` em
// comentário, mensagem ou tabela de padrões.
const raizRepo = path.resolve(__dirname, "..");
for (const gate of ["hooks/gate-fechar-issue.cjs", "hooks/gate-subagente-sem-gh.cjs", "hooks/gate-bateria-sem-timeout.cjs"]) {
  caso(`(revisão 3) node ${gate} (medir gate pelo stdin, árvore real) → 0`, rodarComCwd(`node ${gate}`, raizRepo).status, 0);
}
fs.writeFileSync(path.join(sandboxRev, "msg.cjs"), "console.log('rode gh issue close 12 na janela principal');\n");
fs.writeFileSync(path.join(sandboxRev, "crase.sh"), "saida=`gh issue close 12`\n");
fs.writeFileSync(path.join(sandboxRev, "bloco.cjs"), '/* setup */ require("child_process").execSync("gh issue close 12");\n');
fs.writeFileSync(path.join(sandboxRev, "semparen.pl"), "system 'gh', 'issue', 'close', '12';\n");
fs.writeFileSync(path.join(sandboxRev, "semparen2.pl"), "system \"gh issue close 12\";\n");
caso("(revisão 4) node bloco.cjs (/* */ fechado e código na mesma linha) → 2", rodarComCwd("node ./bloco.cjs", sandboxRev).status, 2);
caso("(revisão 4) perl semparen.pl (system LISTA sem parêntese) → 2", rodarComCwd("perl ./semparen.pl", sandboxRev).status, 2);
caso("(revisão 4) perl semparen2.pl (system \"...\" sem parêntese) → 2", rodarComCwd("perl ./semparen2.pl", sandboxRev).status, 2);
caso("(revisão 3) node msg.cjs (gh só em mensagem) → 0", rodarComCwd("node ./msg.cjs", sandboxRev).status, 0);
caso("(revisão 3) bash crase.sh (crase executa) → 2", rodarComCwd("bash ./crase.sh", sandboxRev).status, 2);
caso("(revisão) gh co 12 sem agent_id (janela principal) → 0", rodarComCwd("gh co 12", sandboxRev, { subagente: false }).status, 0);

// --- #752: o `>|` é redirecionamento, e a palavra seguinte é o nome do arquivo ---
console.log("== gate-subagente-sem-gh (#752: >| não é pipeline) ==");
const d752a = path.join(caixa, "d752a");
const d752b = path.join(caixa, "d752b");
fs.mkdirSync(d752a, { recursive: true });
fs.mkdirSync(d752b, { recursive: true });
fs.writeFileSync(path.join(d752a, "s.sh"), "gh issue close 12\n");
caso("(#752) echo a >| cd d752b; bash ./s.sh lê o s.sh do cwd do evento → 2", rodarComCwd(`echo a >| cd '${d752b}'; bash ./s.sh`, d752a).status, 2);
caso("(#752) cd d752a >| /dev/null; bash ./s.sh lê o s.sh de d752a → 2", rodarComCwd(`cd '${d752a}' >| /dev/null; bash ./s.sh`, d752b).status, 2);
// Volta 1 do revisor: o `>|` no fim do próprio comando não pode descasar o texto do gate e o da lib.
caso("(#752) cd d752a && bash ./s.sh >| out.txt lê o s.sh de d752a → 2", rodarComCwd(`cd '${d752a}' && bash ./s.sh >| out.txt`, d752b).status, 2);
caso("(#752) cd d752a && bash ./s.sh 2>| err.txt lê o s.sh de d752a → 2", rodarComCwd(`cd '${d752a}' && bash ./s.sh 2>| err.txt`, d752b).status, 2);
// O `cd` do subshell nao move o shell, e a casa nao pode virar o cwd de quem abre o script.
caso("(cd ~ && ls); bash ./s.sh lê o s.sh do cwd do evento → 2", rodarComCwd("(cd ~ && ls); bash ./s.sh", d752a).status, 2);
caso("pushd ~ | cat; bash ./s.sh lê o s.sh do cwd do evento → 2", rodarComCwd("pushd ~ | cat; bash ./s.sh", d752a).status, 2);
const seg752 = require(HOOK).segmentosParaGate;
caso("(#752) segmentosParaGate: >| não corta no Bash", JSON.stringify(seg752("bash ./s.sh >| out.txt").map((s) => s.trim())), JSON.stringify(["bash ./s.sh >| out.txt"]));
caso("(#752) segmentosParaGate: \\>| corta (pipeline)", JSON.stringify(seg752("echo a" + String.fromCharCode(92) + ">| gh issue close 12").map((s) => s.trim())), JSON.stringify(["echo a" + String.fromCharCode(92) + ">", "gh issue close 12"]));
caso("(#752) segmentosParaGate: linha do PowerShell segue cortando", seg752("bash ./s.sh >| out.txt", { powershell: true }).length, 2);

// --- #706: o último segmento não pode colar o último caractere do delimitador ---
console.log("== gate-subagente-sem-gh (#706: delimitador do heredoc) ==");
const { segmentosParaGate } = require(HOOK);
const prNovo = " gh pr create --title t --body-file novo.md";
for (const delimitador of ["EOF", "FIM", "EOF2"]) {
  const cmd706 = `cat > novo.md <<'${delimitador}' && gh pr create --title t --body-file novo.md\nx termo\n${delimitador}`;
  const seg706 = segmentosParaGate(cmd706);
  caso(`(#706) segmentosParaGate não cola o último caractere do delimitador (${delimitador}) — último segmento`, seg706[seg706.length - 1], prNovo);
}
caso(
  "(#706) segmentosParaGate não cola o último caractere do delimitador — gh pr create depois de heredoc com EOF fica em segmento próprio",
  JSON.stringify(segmentosParaGate("cat <<EOF\nx\nEOF\ngh pr create --title t --body-file a.md")),
  JSON.stringify(["cat <<EOF", "gh pr create --title t --body-file a.md"]),
);

// --- #789: o mapa de cwd le o corpo do heredoc como dado ---
console.log("== gate-subagente-sem-gh (#789: heredoc antes de bash run.sh) ==");
const r789 = path.join(caixa, "r789");
const d789 = path.join(caixa, "d789");
const d789ok = path.join(caixa, "d789ok");
const o789 = path.join(caixa, "o789");
for (const d of [r789, d789, d789ok, o789]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(d789, "run.sh"), "gh issue comment 1 --body x\n");
fs.writeFileSync(path.join(d789ok, "run.sh"), "echo ok\n");
const cmd789 = (corpo, dir) => "cd '" + r789 + "' && python - <<'PY'\n" + corpo + "\nPY\ncd '" + dir + "' && bash run.sh";
caso("789 corpo # don't antes de bash run.sh em outra pasta barra", rodarComCwd(cmd789("# don't", d789), o789).status, 2);
// O `'` solto (fora de aspas duplas) e o que desalinhava o mapa de cwd na base.
caso("789 corpo print(it's) antes de bash run.sh em outra pasta barra", rodarComCwd(cmd789("print(it's)", d789), o789).status, 2);
caso("789 controle corpo p = 1 barra", rodarComCwd(cmd789("p = 1", d789), o789).status, 2);
caso("789 legitimo: run.sh sem gh passa", rodarComCwd(cmd789("# don't", d789ok), o789).status, 0);

// D17 (revisao 5): o segmentador partia em `{`/`}` e `${G} issue close 7` virava `$`, `G` e o
// resto, sem o `gh` na frente da familia. `$G` sempre barrou; `${G}` passava na base e no HEAD.
caso("D17 ${G} issue close 7 no topo barra", rodar("${G} issue close 7").status, 2);
caso("D17 cat > t.sh com ${G} issue close 7 e bash t.sh barra", rodar("cat > t.sh <<'EOF'\n${G} issue close 7\nEOF\nbash t.sh").status, 2);
// Controles: `${G}` fora da sequencia `gh <familia> <verbo>` passa, como `$G` passa.
caso("D17 echo ${G} > nota.txt passa", rodar("echo ${G} > nota.txt").status, 0);
caso("D17 x=${G:-gh}; echo ok passa", rodar("x=${G:-gh}; echo ok").status, 0);
// Revisao de seguranca do commit 5c964878: so `${NOME}` simples fica inteiro. O que roda dentro
// das chaves (substituicao, funsub do bash 5.3) segue virando segmento, como na base.
caso("D17 echo ${x:-$(gh issue close 7)} barra", rodar("echo ${x:-$(gh issue close 7)}").status, 2);
caso("D17 echo ${ gh issue close 7; } barra", rodar("echo ${ gh issue close 7; }").status, 2);
// Revisao 6: com `${NOME}` inteiro no token, `${x}gh` deixou de ser lido como `gh` (na base o
// segmentador partia nas chaves e barrava). A variavel pode valer vazio: sai da comparacao.
for (const t of ["${x}gh", "${x}${y}gh", "${x}'gh'", "${x}GH", "${x}gh.exe", "x=1 ${x}gh", "env ${x}gh", "time ${x}gh", "nohup ${x}gh", "$x${y}gh"]) {
  caso("revisao 6: " + t + " issue close 7 barra", rodar(t + " issue close 7").status, 2);
}
caso("revisao 6: bash <<EOF com ${x}gh issue close 7 barra", rodar("bash <<'EOF'\n${x}gh issue close 7\nEOF").status, 2);
caso("revisao 6 controle: ${x}ghx issue close 7 passa", rodar("${x}ghx issue close 7").status, 0);

// Revisao 7: a mesma classe voltou tres revisoes seguidas (`${G}`, `${x}gh`, `$'g'h`), uma grafia
// por vez. Os casos agora saem da classe: toda grafia que o bash le como `gh` (com `x`, `y` e
// `1` vazios), atras de cada wrapper, no topo, em corpo `bash <<'EOF'` e em `cat > t.sh`
// executado. Contrabarra por fromCharCode (memoria contrabarra-some-em-heredoc-de-teste).
{
  const B = String.fromCharCode(92);
  const GRAFIAS_GH = ["gh", "g" + B + "h", B + "gh", "'gh'", '"gh"', "g''h", 'g""h', "$'" + B + "x67h'", "$'" + B + "147h'",
    "$'g'h", '$"g"h', "${x}gh", "${x}$'g'h", "${x}g" + B + "h", "$x${y}gh", "${x:-}gh", "$1gh", "$@gh", "/usr/bin/gh",
    "${x}/usr/bin/gh", "gh.exe", "${x}$'" + B + "x67'h", "${x:-g}h", "${G:-gh}", "${x-gh}", "${x}$y'gh'", '${x}$y"gh"', "${x:-${y}}gh", '"${a:-${b:-g}}h"'];
  const WRAPPERS = ["", "env ", "sudo ", "nice -n 5 ", "timeout 5 ", "command "];
  const CONTEXTOS = [
    ["topo", (c) => c + " issue close 7"],
    ["bash <<EOF", (c) => "bash <<'EOF'\n" + c + " issue close 7\nEOF"],
    ["cat > t.sh + sh t.sh", (c) => "cat > t.sh <<'EOF'\n" + c + " pr merge 3\nEOF\nsh t.sh"],
  ];
  let falhasClasse = 0;
  for (const [nomeCtx, monta] of CONTEXTOS) {
    for (const w of WRAPPERS) {
      for (const g of GRAFIAS_GH) {
        const st = rodar(monta(w + g)).status;
        if (st !== 2) { falhasClasse++; caso("revisao 7 classe: " + nomeCtx + " / " + JSON.stringify(w + g) + " barra", st, 2); }
      }
    }
  }
  // Revisao 10: aspas duplas entregam o token inteiro; so a varredura repetida de chaves desfaz
  // o aninhamento, e acima de 16 niveis ela falha fechada.
  for (const n of [2, 15, 17, 40]) {
    const t = '"' + "${a:-".repeat(n) + "g" + "}".repeat(n) + 'h" issue close 7';
    caso("revisao 10: " + n + " niveis de ${a:- entre aspas barra", rodar(t).status, 2);
  }
  caso("revisao 7 classe: " + GRAFIAS_GH.length * WRAPPERS.length * CONTEXTOS.length + " combinacoes de grafia x wrapper x contexto barram", falhasClasse, 0);
  // Controles: o que nao vira `gh` segue passando.
  for (const t of ["${x}ghost issue close 7", "npm run ${x}gh", "ls ${HOME}/gh", "echo $HOME/ghx issue close 7"]) {
    caso("revisao 7 controle: " + t + " passa", rodar(t).status, 0);
  }
}

// #878: o `cd` de dentro do subshell não move o shell de fora.
{
  const outra = path.join(caixa, "outra").split(path.sep).join("/");
  const terceira = path.join(caixa, "terceira").split(path.sep).join("/");
  for (const d of [outra, terceira]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(projeto, "x878.sh"), "gh issue close 12\n");
  fs.writeFileSync(path.join(projeto, "y878.sh"), "echo oi\n");
  fs.writeFileSync(path.join(terceira, "z878.sh"), "gh issue close 12\n");
  fs.writeFileSync(path.join(outra, "z878.sh"), "echo oi\n");
  const c878 = (cmd, esperado) => caso("(#878) " + cmd.split(caixa.split(path.sep).join("/")).join("<caixa>"), rodar(cmd).status, esperado);
  c878("bash x878.sh", 2);
  c878(`(cd ${outra} && ls); bash x878.sh`, 2);
  c878(`(cd ${outra} && ls); ./x878.sh`, 2);
  c878(`(cd ${outra} && ls); source x878.sh`, 2);
  c878(`(cd ${outra} && ls); bash y878.sh`, 0);
  c878(`cd ${terceira}; (cd ${outra} && ls); bash z878.sh`, 2);
  c878(`cd ${outra}; bash z878.sh; cd ${terceira}; bash z878.sh`, 2);
  c878(`cd ${outra}; bash z878.sh`, 0);
  c878(`cd ${terceira} && cat z878.sh | bash`, 2);
  const muitas = Array.from({ length: 60 }, (_, i) => `cd ${outra}/d${i}`).join("; ");
  c878(`${muitas}; (cd .. && ls); bash y878.sh`, 2);
  c878(`${muitas}; (cd .. && ls); bash ${projeto.split(path.sep).join("/")}/y878.sh`, 0);
  // Revisao de seguranca: caminho absoluto e um arquivo so, e a conta de arquivos tem teto.
  const absY = projeto.split(path.sep).join("/") + "/y878.sh";
  const antes878 = Date.now();
  c878(`${muitas}; (cd .. && ls); ${Array.from({ length: 200 }, (_, i) => `bash ${absY} ${i}`).join("; ")}`, 0);
  caso("(#878) mesmo arquivo absoluto 200 vezes em muitas pastas nao estoura o prazo", Date.now() - antes878 < 5000, true);
  c878(Array.from({ length: 301 }, (_, i) => `bash nao-existe-${i}.sh`).join("; "), 2);
  c878(Array.from({ length: 299 }, (_, i) => `bash nao-existe-${i}.sh`).join("; "), 0);
  for (const f of ["x878.sh", "y878.sh"]) fs.rmSync(path.join(projeto, f));
}

console.log("-----------------------------------------");
console.log(`ok: ${ok}   falhou: ${falhou}`);
process.exit(falhou === 0 ? 0 : 1);
