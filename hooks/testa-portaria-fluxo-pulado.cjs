#!/usr/bin/env node
"use strict";
/* Bateria da barreira de fluxo pulado na portaria (Issue #430, D3, D4 e D5 do
 * design docs/rainforest/design/2026-10-08-fluxo-pulado-bloqueio.md; tarefa 3 do
 * plano homonimo).
 *
 * O que ela protege: agente que ESCREVE (`escreve: true` no manifesto) nao roda
 * fora do estagio que declara, salvo com `leve` na branch. Cada caso roda o hook
 * `portaria.cjs` como PROCESSO REAL, com o payload que o harness manda no stdin
 * do PreToolUse para `Agent` — `session_id`, `cwd`, `hook_event_name`,
 * `tool_name` e `tool_input` com `subagent_type`, `prompt` e `isolation`, nada a
 * mais. O estado do fluxo e gravado pelo `scripts/estado.cjs` real (`iniciar`,
 * `marcar`, `leve`), nunca escrito a mao.
 *
 * Isolamento (regra 15): cada caso cria repositorios git REAIS num mkdtemp,
 * com `RFM_ROOT` apontando para dentro dele, e apaga tudo ao final. Nenhum
 * caminho desta maquina entra aqui; o e-mail de `git config` e de teste.
 *
 * Exit 0 = tudo passou; exit 1 = alguma falha. Placar: ok, falhou, skipped (0).
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const HOOK = path.join(__dirname, "portaria.cjs");
const ESTADO = path.join(__dirname, "..", "scripts", "estado.cjs");
const SLUG = "2026-10-08-teste";
const TIMEOUT_MS = 60000;

let ok = 0;
let falhou = 0;

function caso(nome, cond, detalhe) {
  if (cond) {
    ok++;
    console.log(`  ok    ${nome}`);
  } else {
    falhou++;
    console.log(`  FALHA ${nome}${detalhe ? ` — ${String(detalhe).slice(0, 600)}` : ""}`);
  }
}

function git(cwd, args, env = {}) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: TIMEOUT_MS, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} falhou: ${r.stderr}`);
  return r.stdout;
}
const DOIS_DIAS_ISO = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
function commitVelho(cwd, msg) { git(cwd, ["commit", "-q", "-m", msg], { GIT_COMMITTER_DATE: DOIS_DIAS_ISO, GIT_AUTHOR_DATE: DOIS_DIAS_ISO }); }

// Repositorio com `main` como padrao e um commit inicial. Dados do rainforest
// num diretorio proprio do sandbox, para a config e o log nao tocarem a maquina.
function novoRepo() {
  const sbx = fs.mkdtempSync(path.join(os.tmpdir(), "fluxo-pulado-"));
  const main = path.join(sbx, "main");
  const dados = path.join(sbx, "dados");
  fs.mkdirSync(main);
  fs.mkdirSync(dados);
  git(main, ["init", "-q"]);
  git(main, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  git(main, ["config", "user.email", "t@t"]);
  git(main, ["config", "user.name", "Test"]);
  fs.writeFileSync(path.join(main, "README"), "test\n", "utf8");
  git(main, ["add", "."]);
  git(main, ["commit", "-q", "-m", "initial"]);
  return { sbx, main, dados };
}

// Worktree na branch do fluxo. Trabalho do fluxo roda aqui (regra 11), e o
// `iniciar` do estado.cjs so recusa o checkout principal fora da padrao.
function comWorktree(repo) {
  const wt = path.join(repo.sbx, "wt");
  git(repo.main, ["worktree", "add", "-q", "-b", "fluxo/teste", wt]);
  fs.mkdirSync(path.join(wt, "docs", "rainforest", "estado"), { recursive: true });
  return wt;
}

function ambiente(repo, cwd) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: cwd, RFM_ROOT: repo.dados, RFM_ESTADO_ROOT: cwd };
  delete env.RAINFOREST_GATE_OFF;
  return env;
}

function estado(repo, cwd, args) {
  return spawnSync(process.execPath, [ESTADO, ...args], {
    cwd,
    encoding: "utf8",
    env: ambiente(repo, cwd),
    timeout: TIMEOUT_MS,
  });
}

function despachar(repo, cwd, subagente, opcoes = {}, hook = HOOK) {
  const toolInput = { subagent_type: subagente, prompt: "Tarefa de teste do fluxo pulado." };
  if (!opcoes.semIsolation) toolInput.isolation = "worktree";
  if (opcoes.nome) toolInput.name = opcoes.nome;
  const payload = {
    session_id: "sessao-fluxo-pulado",
    cwd,
    hook_event_name: "PreToolUse",
    tool_name: "Agent",
    tool_input: toolInput,
  };
  return spawnSync(process.execPath, [hook], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: ambiente(repo, cwd),
    timeout: TIMEOUT_MS,
  });
}

function ultimaDecisao(repo) {
  const p = path.join(repo.dados, "portaria", "despachos.jsonl");
  if (!fs.existsSync(p)) return null;
  const linhas = fs.readFileSync(p, "utf8").split("\n").filter((l) => l.trim() !== "");
  return linhas.length ? JSON.parse(linhas[linhas.length - 1]) : null;
}

function descartar(repo) {
  fs.rmSync(repo.sbx, { recursive: true, force: true });
}

// Copia o plugin (hooks/, scripts/ e .rainforest/, sem as baterias testa-*) para `destino`.
// O hook e o estado.cjs copiados carregam os `require` relativos do plugin inteiro, e a
// portaria le o manifesto padrao em `.rainforest/agentes.padrao.json` da raiz do plugin.
function copiarPlugin(destino) {
  const raizPlugin = path.join(__dirname, "..");
  for (const sub of ["hooks", "scripts", ".rainforest"]) {
    fs.cpSync(path.join(raizPlugin, sub), path.join(destino, sub), {
      recursive: true,
      filter: (origem) => !path.basename(origem).startsWith("testa-"),
    });
  }
}

// Comandos impressos no formato com aspas: "<node>" "<estado.cjs>" <resto>. As duas
// partes entre aspas são o que o detector e o agente leem; o teste confere as duas.
const RE_LEVE = /'([^']+)' '([^']*estado\.cjs)' (leve --motivo '[^']*' --repo '[^']*')/;
const RE_INICIAR = /'([^']+)' '([^']*estado\.cjs)' iniciar --slug/;
function noExecPath(p) {
  return p === process.execPath.split(path.sep).join("/");
}
// Quebra o comando em argumentos respeitando aspas, para rodar sem shell.
function argumentosDoComando(texto) {
  return [...texto.matchAll(/'([^']*)'|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1] : m[2]));
}

// == A. rainforest com trilho, sem fluxo e sem leve ==
console.log("== A. rainforest sem fluxo aberto e sem leve ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const r = despachar(repo, wt, "rainforest-mind:executor");
  caso("A1 executor (com prefixo) sem fluxo sai 2",
    r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
  caso("A1 stderr nomeia o agente executor",
    /executor/.test(r.stderr || ""), r.stderr);
  caso("A1 stderr nomeia o estagio exigido (executar)",
    /exige executar/.test(r.stderr || ""), r.stderr);
  caso("A1 stderr traz a saida do caminho leve (estado.cjs leve --motivo)",
    /scripts[\\/]estado\.cjs' leve --motivo/.test(r.stderr || ""), r.stderr);
  caso("A1 stderr traz a dica do prefixo & para PowerShell (Issue #442)",
    /em PowerShell, prefixe `& `/.test(r.stderr || ""), r.stderr);
  caso("A1 stderr traz a saida de abrir o fluxo",
    /brainstorm|estado\.cjs iniciar/.test(r.stderr || ""), r.stderr);
  caso("A1 a negacao entra no log como deny",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "deny", JSON.stringify(ultimaDecisao(repo)));

  const contorno = despachar(repo, wt, "executor");
  caso("A2 contorno: subagent_type sem prefixo (executor) tambem sai 2",
    contorno.status === 2, `exit=${contorno.status} stderr=${contorno.stderr}`);

  // Revisor e planejador sao despachados SEM isolation: quem so le nao roda com
  // worktree. Desde a emenda D3 do fluxo colheita-observacoes (2026-10-28), agente
  // declarado com `escreve: false` e despachado com `isolation: "worktree"` vira
  // escritor e barra sem fluxo — por isso o helper, que poe isolation por padrao,
  // nao serve para eles.
  const revisor = despachar(repo, wt, "rainforest-mind:revisor", { semIsolation: true });
  caso("A3 revisor (escreve: false) passa sem fluxo: exit 0",
    revisor.status === 0, `exit=${revisor.status} stderr=${revisor.stderr}`);
  caso("A3 o despacho que passa grava allow no log",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "allow", JSON.stringify(ultimaDecisao(repo)));

  const planejador = despachar(repo, wt, "rainforest-mind:planejador", { semIsolation: true });
  caso("A4 planejador (escreve: false) passa sem fluxo: exit 0",
    planejador.status === 0, `exit=${planejador.status} stderr=${planejador.stderr}`);

  // Desde o D3 do design 2026-10-28-colheita-observacoes, nao declarado COM isolation e
  // escritor e barra sem fluxo (casos N). O que continua passando e o que o D8 deixa
  // fora: sem isolation e sem frontmatter legivel.
  const naoDeclarado = despachar(repo, wt, "outro-plugin:agente-solto", { semIsolation: true });
  caso("A5 agente nao declarado, sem isolation e sem frontmatter, passa sem fluxo: exit 0",
    naoDeclarado.status === 0, `exit=${naoDeclarado.status} stderr=${naoDeclarado.stderr}`);

  const semIsolation = despachar(repo, wt, "rainforest-mind:executor", { semIsolation: true });
  caso("A6 executor sem isolation sai pela regra 11, nao pela barreira de fluxo",
    semIsolation.status === 2 && /regra 11/.test(semIsolation.stderr || "") && !/exige executar/.test(semIsolation.stderr || ""),
    `exit=${semIsolation.status} stderr=${semIsolation.stderr}`);

  descartar(repo);
}

// == B. rainforest com fluxo aberto: o estagio aberto decide ==
console.log("== B. rainforest com fluxo aberto: o estagio aberto decide ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const ini = estado(repo, wt, ["iniciar", "--slug", SLUG, "--titulo", "teste"]);
  caso("B0 estado.cjs iniciar grava o fluxo real",
    ini.status === 0, `exit=${ini.status} stdout=${ini.stdout} stderr=${ini.stderr}`);

  const prox1 = estado(repo, wt, ["proximo", "--slug", SLUG]);
  caso("B0 estagio aberto apos iniciar e design",
    /design/.test(prox1.stdout || ""), `exit=${prox1.status} stdout=${prox1.stdout} stderr=${prox1.stderr}`);

  const exec1 = despachar(repo, wt, "rainforest-mind:executor");
  caso("B1 fluxo em design: executor sai 2",
    exec1.status === 2, `exit=${exec1.status} stderr=${exec1.stderr}`);
  caso("B1 fluxo em design: stderr diz o estagio aberto design",
    /estagio aberto: design/.test(exec1.stderr || ""), exec1.stderr);

  const arq1 = despachar(repo, wt, "rainforest-mind:arqueologo");
  caso("B2 fluxo em design: arqueologo (estagios: design) passa: exit 0",
    arq1.status === 0, `exit=${arq1.status} stderr=${arq1.stderr}`);

  const marcaDesign = estado(repo, wt, ["marcar", "--slug", SLUG, "--estagio", "design", "--status", "aprovado"]);
  caso("B3 marcar design aprovado grava pelo estado.cjs real",
    marcaDesign.status === 0, `exit=${marcaDesign.status} stdout=${marcaDesign.stdout} stderr=${marcaDesign.stderr}`);

  const prox2 = estado(repo, wt, ["proximo", "--slug", SLUG]);
  caso("B3 estagio aberto apos design aprovado e plano",
    /plano/.test(prox2.stdout || ""), `exit=${prox2.status} stdout=${prox2.stdout}`);

  const exec2 = despachar(repo, wt, "rainforest-mind:executor");
  caso("B4 fluxo em plano: executor sai 2",
    exec2.status === 2, `exit=${exec2.status} stderr=${exec2.stderr}`);

  const plan = despachar(repo, wt, "rainforest-mind:planejador");
  caso("B5 fluxo em plano: planejador (escreve: false) passa: exit 0",
    plan.status === 0, `exit=${plan.status} stderr=${plan.stderr}`);

  const marcaPlano = estado(repo, wt, ["marcar", "--slug", SLUG, "--estagio", "plano", "--status", "ok"]);
  caso("B6 marcar plano ok grava pelo estado.cjs real",
    marcaPlano.status === 0, `exit=${marcaPlano.status} stdout=${marcaPlano.stdout} stderr=${marcaPlano.stderr}`);

  const prox3 = estado(repo, wt, ["proximo", "--slug", SLUG]);
  caso("B6 estagio aberto apos plano ok e executar",
    /executar/.test(prox3.stdout || ""), `exit=${prox3.status} stdout=${prox3.stdout}`);

  const exec3 = despachar(repo, wt, "rainforest-mind:executor");
  caso("B7 fluxo em executar: executor passa: exit 0",
    exec3.status === 0, `exit=${exec3.status} stderr=${exec3.stderr}`);
  caso("B7 o despacho que passa grava allow no log",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "allow", JSON.stringify(ultimaDecisao(repo)));

  const arq2 = despachar(repo, wt, "rainforest-mind:arqueologo");
  caso("B8 fluxo em executar: arqueologo (estagios: design) sai 2",
    arq2.status === 2, `exit=${arq2.status} stderr=${arq2.stderr}`);

  descartar(repo);
}

// == C. leve gravado pelo estado.cjs real libera o executor sem fluxo ==
console.log("== C. leve na branch libera o executor sem fluxo ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const antes = despachar(repo, wt, "rainforest-mind:executor");
  caso("C0 sem leve, executor sem fluxo sai 2",
    antes.status === 2, `exit=${antes.status} stderr=${antes.stderr}`);

  const leve = estado(repo, wt, ["leve", "--motivo", "hotfix mecanico de teste"]);
  caso("C1 estado.cjs leve grava o registro",
    leve.status === 0, `exit=${leve.status} stdout=${leve.stdout} stderr=${leve.stderr}`);

  const depois = despachar(repo, wt, "rainforest-mind:executor");
  caso("C2 com leve na branch, executor sem fluxo passa: exit 0",
    depois.status === 0, `exit=${depois.status} stderr=${depois.stderr}`);
  caso("C2 o despacho que passa grava allow no log",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "allow", JSON.stringify(ultimaDecisao(repo)));

  descartar(repo);
}

// == D. chave aviso-fluxo desligada no projeto ==
console.log("== D. chave aviso-fluxo desligada no projeto ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const ligado = despachar(repo, wt, "rainforest-mind:executor");
  caso("D0 com a chave ligada (padrao), executor sem fluxo sai 2",
    ligado.status === 2, `exit=${ligado.status} stderr=${ligado.stderr}`);

  // A config do projeto mora na raiz PRINCIPAL (raizDoPrincipal em hooks/lib/config.cjs),
  // compartilhada pelos worktrees: a chave vai no checkout principal, nao no worktree.
  fs.mkdirSync(path.join(repo.main, ".rainforest"), { recursive: true });
  fs.writeFileSync(path.join(repo.main, ".rainforest", "config.json"), JSON.stringify({ "aviso-fluxo": false }) + "\n", "utf8");

  const desligado = despachar(repo, wt, "rainforest-mind:executor");
  caso("D1 com aviso-fluxo desligado no projeto, executor sem fluxo passa: exit 0",
    desligado.status === 0, `exit=${desligado.status} stderr=${desligado.stderr}`);

  descartar(repo);
}

// == E. repositorio sem trilho de fluxo nenhum ==
console.log("== E. repositorio sem trilho de fluxo ==");
{
  const repo = novoRepo();

  const r = despachar(repo, repo.main, "rainforest-mind:executor");
  caso("E1 sem docs/rainforest/estado nem docs/plans, executor passa: exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
  caso("E1 o despacho que passa grava allow no log",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "allow", JSON.stringify(ultimaDecisao(repo)));

  descartar(repo);
}

// Nas secoes F, G (campo branch) e O o escritor e o resolvedor-de-build, nao o executor:
// desde a 2.28.0 (#795) os quatro agentes do fluxo rainforest sao recusados em repositorio
// protheus antes desta regra. O resolvedor declara escreve: true e cai no mesmo ramo.
// == F. trilho protheus: .gates.json recente libera, antigo nao ==
console.log("== F. trilho protheus: .gates.json recente libera ==");
{
  const repo = novoRepo();
  const plans = path.join(repo.main, "docs", "plans");
  fs.mkdirSync(plans, { recursive: true });
  const gates = path.join(plans, "2026-10-08-teste.gates.json");
  fs.writeFileSync(gates, "{}\n", "utf8");

  const recente = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("F1 protheus com .gates.json recente: resolvedor passa: exit 0",
    recente.status === 0, `exit=${recente.status} stderr=${recente.stderr}`);

  const umaSemanaAtras = (Date.now() - 2 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(gates, umaSemanaAtras, umaSemanaAtras);

  const antigo = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("F2 protheus com .gates.json de ha 2 dias: resolvedor sai 2",
    antigo.status === 2, `exit=${antigo.status} stderr=${antigo.stderr}`);
  caso("F2 stderr traz as saidas do fluxo protheus e do caminho leve",
    /protheus/.test(antigo.stderr || "") && /scripts[\\/]estado\.cjs' leve --motivo/.test(antigo.stderr || ""),
    antigo.stderr);

  const leve = estado(repo, repo.main, ["leve", "--motivo", "hotfix mecanico de teste"]);
  caso("F3 estado.cjs leve grava o registro no trilho protheus",
    leve.status === 0, `exit=${leve.status} stdout=${leve.stdout} stderr=${leve.stderr}`);

  const comLeve = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("F3 com leve na branch, resolvedor no protheus com gates antigo passa: exit 0",
    comLeve.status === 0, `exit=${comLeve.status} stderr=${comLeve.stderr}`);

  descartar(repo);
}

// == G. trilho protheus: o campo `branch` do .gates.json decide (D10) ==
console.log("== G. trilho protheus: campo branch do .gates.json ==");
{
  const repo = novoRepo();
  const plans = path.join(repo.main, "docs", "plans");
  fs.mkdirSync(plans, { recursive: true });
  const gates = path.join(plans, "2026-10-08-teste.gates.json");
  const mtime = (horas) => (Date.now() - horas * 3600 * 1000) / 1000;
  const gravar = (texto, horas) => {
    fs.writeFileSync(gates, texto, "utf8");
    fs.utimesSync(gates, mtime(horas), mtime(horas));
  };

  gravar(JSON.stringify({ branch: "outra-branch", gates: [] }), 0);
  const outra = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("G1 gates de outra branch com mtime de agora: resolvedor sai 2",
    outra.status === 2, `exit=${outra.status} stderr=${outra.stderr}`);

  gravar(JSON.stringify({ branch: "main", gates: [] }), 72);
  const igual = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("G2 gates com a branch atual e mtime de 3 dias: resolvedor passa: exit 0",
    igual.status === 0, `exit=${igual.status} stderr=${igual.stderr}`);

  gravar("{ isto nao e json", 0);
  const ilegivel = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
  caso("G3 gates ilegivel com mtime de agora e ignorado: resolvedor sai 2, sem queda do hook",
    ilegivel.status === 2, `exit=${ilegivel.status} stderr=${ilegivel.stderr}`);

  descartar(repo);
}

// Leva o fluxo ate o estagio `ate` pelo scripts/estado.cjs real. design aprovado e
// plano ok; para chegar a revisar, `exigir executar` (arma a catraca) e executar ok
// com `mutacao`; para verificar, revisar ok; para fechar, verificar ok com comando e
// saida. Devolve null quando chegou, ou a saida do passo que recusou.
const ORDEM_FLUXO = ["design", "plano", "executar", "revisar", "verificar", "fechar"];
function fluxoAberto(repo, wt, ate) {
  const passos = [
    ["iniciar", "--slug", SLUG, "--titulo", "teste"],
    ["marcar", "--slug", SLUG, "--estagio", "design", "--status", "aprovado"],
    ["marcar", "--slug", SLUG, "--estagio", "plano", "--status", "ok"],
  ];
  const idx = ORDEM_FLUXO.indexOf(ate);
  if (idx >= ORDEM_FLUXO.indexOf("revisar")) {
    passos.push(["exigir", "--slug", SLUG, "--estagio", "executar"]);
    passos.push(["marcar", "--slug", SLUG, "--estagio", "executar", "--status", "ok", "--json",
      JSON.stringify({ comando: "node hooks/testa-portaria-fluxo-pulado.cjs", saida: "ok: 1 falhou: 0",
        mutacao: [{ tarefa: 1, resultado: "vermelho", fixture: "caso-de-teste" }] })]);
  }
  if (idx >= ORDEM_FLUXO.indexOf("verificar")) {
    passos.push(["marcar", "--slug", SLUG, "--estagio", "revisar", "--status", "ok"]);
  }
  if (idx >= ORDEM_FLUXO.indexOf("fechar")) {
    // O `verificar` exige comando que cite uma peca de sensor do repositorio (D3, D6 do estado).
    passos.push(["marcar", "--slug", SLUG, "--estagio", "verificar", "--status", "ok", "--json",
      JSON.stringify({ comando: "node scripts/conferir-categoria.cjs", saida: "ok: 1 falhou: 0" })]);
  }
  for (const passo of passos) {
    const r = estado(repo, wt, passo);
    if (r.status !== 0) return `${passo.join(" ")}: exit=${r.status} stderr=${r.stderr}`;
  }
  return null;
}

// == G. estagios do manifesto: tester em revisar, documentador em fechar ==
console.log("== G. estagios do manifesto: tester em revisar, documentador em fechar ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const erro = fluxoAberto(repo, wt, "revisar");
  caso("G0 fluxo levado a revisar pelo estado.cjs real",
    erro === null, erro);
  const prox = estado(repo, wt, ["proximo", "--slug", SLUG]);
  caso("G0 estagio aberto apos executar ok e revisar",
    /revisar/.test(prox.stdout || ""), `exit=${prox.status} stdout=${prox.stdout} stderr=${prox.stderr}`);

  const tester = despachar(repo, wt, "rainforest-mind:tester");
  caso("tester despacha com fluxo em revisar (mutacao do revisar): exit 0",
    tester.status === 0, `exit=${tester.status} stderr=${tester.stderr}`);
  caso("tester despacha com fluxo em revisar (mutacao do revisar): grava allow no log",
    ultimaDecisao(repo) && ultimaDecisao(repo).decisao === "allow", JSON.stringify(ultimaDecisao(repo)));

  const exec = despachar(repo, wt, "rainforest-mind:executor");
  caso("executor em revisar sai 2",
    exec.status === 2, `exit=${exec.status} stderr=${exec.stderr}`);
  caso("executor em revisar: stderr diz o estagio aberto revisar",
    /estagio aberto: revisar/.test(exec.stderr || ""), exec.stderr);

  descartar(repo);
}

// == H. estagios do manifesto: documentador em fechar ==
console.log("== H. documentador em fechar ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const erro = fluxoAberto(repo, wt, "fechar");
  caso("H0 fluxo levado a fechar pelo estado.cjs real",
    erro === null, erro);
  const prox = estado(repo, wt, ["proximo", "--slug", SLUG]);
  caso("H0 estagio aberto apos verificar ok e fechar",
    /fechar/.test(prox.stdout || ""), `exit=${prox.status} stdout=${prox.stdout} stderr=${prox.stderr}`);

  const doc = despachar(repo, wt, "rainforest-mind:documentador");
  caso("documentador despacha com fluxo em fechar: exit 0",
    doc.status === 0, `exit=${doc.status} stderr=${doc.stderr}`);

  const exec = despachar(repo, wt, "rainforest-mind:executor");
  caso("executor em fechar sai 2",
    exec.status === 2, `exit=${exec.status} stderr=${exec.stderr}`);
  caso("executor em fechar: stderr diz o estagio aberto fechar",
    /estagio aberto: fechar/.test(exec.stderr || ""), exec.stderr);

  descartar(repo);
}

// == I. mensagem de bloqueio: HEAD destacado e branch padrao ==
console.log("== I. mensagem de bloqueio no HEAD destacado e na branch padrao ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);
  git(wt, ["checkout", "-q", "--detach"]);

  const r = despachar(repo, wt, "rainforest-mind:executor");
  caso("I1 HEAD destacado: executor sem fluxo sai 2",
    r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
  caso("I1 HEAD destacado: a saida 2 manda trocar para uma branch (git switch -c)",
    /saida 2: HEAD destacado.*git switch -c fluxo\//.test(r.stderr || ""), r.stderr);
  caso("I1 HEAD destacado: nao oferece o leve",
    !/leve --motivo/.test(r.stderr || ""), r.stderr);

  descartar(repo);
}
{
  const repo = novoRepo();
  fs.mkdirSync(path.join(repo.main, "docs", "rainforest", "estado"), { recursive: true });

  const r = despachar(repo, repo.main, "rainforest-mind:executor");
  caso("I2 branch padrao (main) de repo rainforest: executor sem fluxo sai 2",
    r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
  caso("I2 branch padrao: a saida 2 manda despachar de dentro do worktree do fluxo",
    /saida 2: 'main' e a branch padrao.*despache de dentro do worktree do fluxo/.test(r.stderr || ""), r.stderr);
  caso("I2 branch padrao: diz que o leve e recusado nela pela regra 11",
    /leve e recusado nela \(regra 11\)/.test(r.stderr || ""), r.stderr);

  descartar(repo);
}

// == J. leve impresso pela portaria roda de outro cwd e libera o despacho ==
console.log("== J. leve impresso pela portaria roda de outro cwd ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const bloq = despachar(repo, wt, "rainforest-mind:executor");
  caso("J0 sem fluxo e sem leve, executor sai 2",
    bloq.status === 2, `exit=${bloq.status} stderr=${bloq.stderr}`);
  const leveImpresso = RE_LEVE.exec(bloq.stderr || "");
  const iniciarImpresso = RE_INICIAR.exec(bloq.stderr || "");
  caso("J1 o leve impresso traz node e estado.cjs absolutos, entre aspas, e --repo com a raiz",
    leveImpresso !== null && noExecPath(leveImpresso[1]) && path.isAbsolute(leveImpresso[2]) && /--repo '/.test(leveImpresso[3]), bloq.stderr);
  caso("J2 nenhuma contrabarra no comando leve nem no iniciar impressos",
    leveImpresso !== null && iniciarImpresso !== null
      && !leveImpresso[0].includes("\\") && !iniciarImpresso[0].includes("\\"), bloq.stderr);
  caso("J3 o iniciar impresso usa o node e o estado.cjs absolutos, entre aspas",
    iniciarImpresso !== null && noExecPath(iniciarImpresso[1]) && path.isAbsolute(iniciarImpresso[2]), bloq.stderr);

  // Roda o leve IMPRESSO, de verdade: sem shell, a partir de um cwd fora do repositorio.
  // Sem o leve impresso no formato certo nao ha o que rodar: J4/J5 caem vermelhos, sem derrubar a bateria.
  const args = leveImpresso === null ? [] : argumentosDoComando(leveImpresso[3]);
  const leve = leveImpresso === null ? { status: null, stdout: "", stderr: "leve nao impresso" } : spawnSync(leveImpresso[1], [leveImpresso[2], ...args], {
    cwd: repo.dados,
    encoding: "utf8",
    env: ambiente(repo, wt),
    timeout: TIMEOUT_MS,
  });
  caso("J4 o leve impresso, rodado de outro cwd, grava o registro: exit 0",
    leve.status === 0, `exit=${leve.status} stdout=${leve.stdout} stderr=${leve.stderr}`);

  const depois = despachar(repo, wt, "rainforest-mind:executor");
  caso("J5 com o leve impresso rodado, o despacho seguinte do executor passa: exit 0",
    depois.status === 0, `exit=${depois.status} stderr=${depois.stderr}`);
  descartar(repo);
}

// == K. plugin copiado em pasta com espaco: o leve impresso roda e libera o despacho ==
console.log("== K. plugin copiado em pasta com espaco ==");
{
  const repo = novoRepo();
  const wt = comWorktree(repo);
  const copia = path.join(repo.sbx, "plug in");
  fs.mkdirSync(copia);
  copiarPlugin(copia);
  const hookCopia = path.join(copia, "hooks", "portaria.cjs");

  const bloq = despachar(repo, wt, "rainforest-mind:executor", {}, hookCopia);
  const leveImpresso = RE_LEVE.exec(bloq.stderr || "");
  const args = leveImpresso === null ? [] : argumentosDoComando(leveImpresso[3]);
  const leve = leveImpresso === null ? { status: null, stdout: "", stderr: "leve nao impresso" } : spawnSync(leveImpresso[1], [leveImpresso[2], ...args], {
    cwd: repo.dados,
    encoding: "utf8",
    env: ambiente(repo, wt),
    timeout: TIMEOUT_MS,
  });
  const depois = despachar(repo, wt, "rainforest-mind:executor", {}, hookCopia);
  caso("plugin em pasta com espaco: o leve impresso pela portaria roda e libera o despacho",
    copia.includes(" ") && bloq.status === 2 && leveImpresso !== null && leveImpresso[2].includes(" ")
      && leve.status === 0 && depois.status === 0,
    `copia=${copia} bloq=${bloq.status} stderr=${bloq.stderr} leve=${leve.status} ${leve.stderr} depois=${depois.status} ${depois.stderr}`);

  descartar(repo);
}

// == L. Issue #447: branch que nao casa com nenhum slug aberto, e a recusa diz por que ==
// Ate a 2.5.0 o exemplo era a branch com o slug inteiro (com data). Desde a #645 (design
// branch-datada-e-componentes, D1) ela casa; o diagnostico se prova com um nome errado de verdade,
// e a branch datada ganha a prova positiva no L6.
console.log("== L. branch que nao casa com o slug: a recusa nomeia branch, esperado e abertos ==");
{
  const repo = novoRepo();
  const wt = path.join(repo.sbx, "wt-l");
  git(repo.main, ["worktree", "add", "-q", "-b", "fluxo/glossario-compartilhad", wt]);
  fs.mkdirSync(path.join(wt, "docs", "rainforest", "estado"), { recursive: true });

  const ini = estado(repo, wt, ["iniciar", "--slug", "2026-10-08-glossario-compartilhado", "--titulo", "glossario"]);
  const ini2 = estado(repo, wt, ["iniciar", "--slug", "2026-10-01-outro-trabalho", "--titulo", "outro"]);
  caso("L0 dois fluxos abertos gravados pelo estado.cjs real",
    ini.status === 0 && ini2.status === 0, `ini=${ini.status} ${ini.stderr} ini2=${ini2.status} ${ini2.stderr}`);

  const bloq = despachar(repo, wt, "rainforest-mind:executor");
  const err = bloq.stderr || "";
  caso("L1 executor sai 2 (fora-de-fluxo)",
    bloq.status === 2 && /estagio aberto: fora-de-fluxo/.test(err), `exit=${bloq.status} stderr=${err}`);
  caso("L2 stderr nomeia a branch lida",
    err.includes("branch lida: 'fluxo/glossario-compartilhad'"), err);
  caso("L3 stderr nomeia o nome esperado (fluxo/<slug sem data>)",
    err.includes("espera fluxo/glossario-compartilhado"), err);
  caso("L4 stderr lista o slug aberto mais perto primeiro",
    /Abertos mais perto: 2026-10-08-glossario-compartilhado \(espera fluxo\/glossario-compartilhado ou fluxo\/glossario-compartilhado-t<n>\), 2026-10-01-outro-trabalho/.test(err), err);

  // #645: a mesma branch com o slug inteiro casa com o fluxo. O executor continua barrado, mas
  // pelo estagio do fluxo (design), nao por estar fora de fluxo.
  git(wt, ["branch", "-m", "fluxo/2026-10-08-glossario-compartilhado"]);
  const datada = despachar(repo, wt, "rainforest-mind:executor");
  const errD = datada.stderr || "";
  caso("L6 branch com o slug datado casa: a recusa e pelo estagio design, nao fora-de-fluxo (#645)",
    datada.status === 2 && /estagio aberto: design/.test(errD) && !/fora-de-fluxo/.test(errD), `exit=${datada.status} stderr=${errD}`);

  // Contraprova: sem fluxo aberto nenhum, a mensagem nao ganha a linha de diagnostico.
  const repo2 = novoRepo();
  const wt2 = comWorktree(repo2);
  const sem = despachar(repo2, wt2, "rainforest-mind:executor");
  caso("L5 sem fluxo aberto, a recusa nao traz 'branch lida'",
    sem.status === 2 && !(sem.stderr || "").includes("branch lida"), `exit=${sem.status} stderr=${sem.stderr}`);

  descartar(repo);
  descartar(repo2);
}

// == M. Issue #474: pasta com `$(...)` no nome. O leve impresso, colado no bash, nao executa
// o trecho (aspas simples sao literais) e ainda libera o despacho.
console.log("== M. leve impresso colado no bash nao executa $(...) do nome da pasta ==");
{
  const sbx = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fluxo-pulado-aspas-")));
  const estranho = path.join(sbx, "x$(touch PWNED)");
  const isca = path.join(sbx, "PWNED");
  const main = path.join(estranho, "main");
  const dados = path.join(sbx, "dados");
  fs.mkdirSync(main, { recursive: true });
  fs.mkdirSync(dados);
  git(main, ["init", "-q"]);
  git(main, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  git(main, ["config", "user.email", "t@t"]);
  git(main, ["config", "user.name", "Test"]);
  fs.writeFileSync(path.join(main, "README"), "test\n", "utf8");
  git(main, ["add", "."]);
  git(main, ["commit", "-q", "-m", "initial"]);
  const repo = { sbx, main, dados };
  const wt = comWorktree(repo);

  const bloq = despachar(repo, wt, "rainforest-mind:executor");
  const linha = (bloq.stderr || "").split("\n").map((l) => l.replace(/^.*?: /, "").trim()).find((l) => / leve --motivo /.test(l));
  caso("M1 o leve impresso nao usa aspas duplas",
    bloq.status === 2 && !!linha && !/"/.test(linha.replace(/^.*?'/, "'")), `exit=${bloq.status} linha=${linha} stderr=${bloq.stderr}`);
  const comando = linha ? linha.slice(linha.indexOf("'")) : "";
  const r = spawnSync("bash", ["-c", comando], { cwd: sbx, encoding: "utf8", env: ambiente(repo, wt), timeout: TIMEOUT_MS });
  caso("M2 colado no bash, o $(...) do nome da pasta nao roda", !fs.existsSync(isca), `isca criada; exit=${r.status} ${r.stderr}`);
  caso("M3 colado no bash, o leve sai 0 e libera o executor",
    r.status === 0 && despachar(repo, wt, "rainforest-mind:executor").status === 0, `exit=${r.status} ${r.stdout} ${r.stderr}`);
  fs.rmSync(sbx, { recursive: true, force: true });
}

// == N. agente fora do manifesto que ESCREVE (isolation ou tool de escrita no frontmatter) ==
// Tarefa 1 do fluxo colheita-observacoes: a barreira de fluxo pulado vale tambem para o nao declarado.
console.log("== N. agente fora do manifesto que escreve ==");
// Worktree na branch `fluxo/x` (nao e a do slug de teste), com a pasta de estado do trilho rainforest.
function worktreeX(repo) {
  const wt = path.join(repo.sbx, "wt-x");
  git(repo.main, ["worktree", "add", "-q", "-b", "fluxo/x", wt]);
  fs.mkdirSync(path.join(wt, "docs", "rainforest", "estado"), { recursive: true });
  return wt;
}
{
  // N1: agente nao declarado com isolation, trilho rainforest, branch fluxo/x sem estado aberto.
  const repo = novoRepo();
  const wt = worktreeX(repo);

  const r = despachar(repo, wt, "outro-plugin:agente-solto");
  caso("N1 nao declarado com isolation, sem fluxo aberto na fluxo/x: barra exit 2",
    r.status === 2, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N2: agente fora do manifesto, frontmatter com `tools: Read, Edit`, SEM isolation.
  const repo = novoRepo();
  const wt = comWorktree(repo);
  fs.mkdirSync(path.join(wt, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".claude", "agents", "agente-com-edit.md"),
    "---\nname: agente-com-edit\ndescription: agente de teste fora do manifesto\ntools: Read, Edit\n---\n\nCorpo de teste.\n",
    "utf8");

  const r = despachar(repo, wt, "agente-com-edit", { semIsolation: true });
  caso("N2 agente fora do manifesto com tools Read, Edit no frontmatter, sem isolation: barra exit 2",
    r.status === 2 && /agente-com-edit/.test(r.stderr || "") && /tratado como escritor/.test(r.stderr || ""),
    `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N3: o caso N1 em repo de trilho protheus, com `docs/plans/x.gates.json` de ha 2 dias (plano fechado).
  const repo = novoRepo();
  const plans = path.join(repo.main, "docs", "plans");
  fs.mkdirSync(plans, { recursive: true });
  const gates = path.join(plans, "2026-10-08-teste.gates.json");
  fs.writeFileSync(gates, "{}\n", "utf8");
  const doisDias = (Date.now() - 2 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(gates, doisDias, doisDias);

  const r = despachar(repo, repo.main, "outro-plugin:agente-solto");
  caso("N3 nao declarado com isolation, trilho protheus sem plano aberto: barra exit 2",
    r.status === 2, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N4: `Explore` sem isolation, trilho rainforest sem fluxo: passa.
  const repo = novoRepo();
  const wt = comWorktree(repo);

  const r = despachar(repo, wt, "Explore", { semIsolation: true });
  caso("N4 Explore sem isolation, sem fluxo aberto: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N5: o caso N1 com `leve` gravado pelo estado.cjs real na branch fluxo/x.
  const repo = novoRepo();
  const wt = worktreeX(repo);
  const leve = estado(repo, wt, ["leve", "--motivo", "hotfix mecanico de teste"]);
  caso("N5 estado.cjs leve grava o registro na fluxo/x",
    leve.status === 0, `exit=${leve.status} stdout=${leve.stdout} stderr=${leve.stderr}`);

  const r = despachar(repo, wt, "outro-plugin:agente-solto");
  caso("N5 nao declarado com isolation e leve na branch: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N6: o caso N1 com o fluxo da branch (fluxo/teste) com o estagio executar aberto.
  const repo = novoRepo();
  const wt = comWorktree(repo);
  const erro = fluxoAberto(repo, wt, "executar");
  caso("N6 fluxo levado a executar pelo estado.cjs real",
    erro === null, erro);

  const r = despachar(repo, wt, "outro-plugin:agente-solto");
  caso("N6 nao declarado com isolation e fluxo em executar: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N7: o caso N1 em repositorio sem trilho de fluxo nenhum: passa.
  const repo = novoRepo();

  const r = despachar(repo, repo.main, "outro-plugin:agente-solto");
  caso("N7 nao declarado com isolation em repo sem trilho: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N8: o caso N1 com `.rainforest/config.json` do repo com `aviso-fluxo: false`: passa.
  const repo = novoRepo();
  const wt = worktreeX(repo);
  fs.mkdirSync(path.join(repo.main, ".rainforest"), { recursive: true });
  fs.writeFileSync(path.join(repo.main, ".rainforest", "config.json"), JSON.stringify({ "aviso-fluxo": false }) + "\n", "utf8");

  const r = despachar(repo, wt, "outro-plugin:agente-solto");
  caso("N8 nao declarado com isolation com aviso-fluxo desligado no projeto: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N9: agente nao declarado com frontmatter SEM `tools:` (herda tudo), sem isolation, repo git SEM trilho:
  // a inferencia sem `tools:` nao aciona a regra 11, entao passa exit 0.
  const repo = novoRepo();
  fs.mkdirSync(path.join(repo.main, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(repo.main, ".claude", "agents", "agente-sem-tools-solto.md"),
    "---\nname: agente-sem-tools-solto\ndescription: agente de teste sem linha tools\n---\n\nCorpo de teste.\n",
    "utf8");

  const r = despachar(repo, repo.main, "agente-sem-tools-solto", { semIsolation: true });
  caso("N9 nao declarado com frontmatter sem tools:, sem isolation, repo sem trilho: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // N10: agente nao declarado com `tools: Read, Edit` (tool de escrita listada), sem isolation, repo sem trilho:
  // a regra 11 barra com a mensagem de tool de escrita, e nao com a de `escreve: true` declarado.
  const repo = novoRepo();
  fs.mkdirSync(path.join(repo.main, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(repo.main, ".claude", "agents", "agente-com-edit-solto.md"),
    "---\nname: agente-com-edit-solto\ndescription: agente de teste com tool de escrita\ntools: Read, Edit\n---\n\nCorpo de teste.\n",
    "utf8");

  const r = despachar(repo, repo.main, "agente-com-edit-solto", { semIsolation: true });
  caso("N10 nao declarado com tools Read, Edit, sem isolation, repo sem trilho: barra exit 2 com 'tem tool de escrita no frontmatter'",
    r.status === 2 && /tem tool de escrita no frontmatter/.test(r.stderr || "") && !/declara 'escreve: true'/.test(r.stderr || ""),
    `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}

{
  // N11: o N9 em repo COM trilho e estagio executar aberto: a dispensa de isolamento so vale sem trilho,
  // entao a regra 11 barra (exit 2).
  const repo = novoRepo();
  const wt = comWorktree(repo);
  const erro = fluxoAberto(repo, wt, "executar");
  for (const raiz of [repo.main, wt]) {
    fs.mkdirSync(path.join(raiz, ".claude", "agents"), { recursive: true });
    fs.writeFileSync(path.join(raiz, ".claude", "agents", "agente-sem-tools-solto.md"),
      ["---", "name: agente-sem-tools-solto", "description: agente de teste sem linha tools", "---", "", "Corpo de teste.", ""].join("\n"), "utf8");
  }

  const r = despachar(repo, wt, "agente-sem-tools-solto", { semIsolation: true });
  caso("N11 nao declarado sem tools:, sem isolation, repo com trilho e executar aberto: barra exit 2 pela regra 11",
    erro === null && r.status === 2 && /regra 11/.test(r.stderr || "") && /herda todas as tools/.test(r.stderr || ""),
    `erro=${erro} exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}

{
  // N12: o N9 (sem tools:, repo sem trilho) despachado com `name`: a dispensa e so do isolamento,
  // a regra 10 barra (exit 2).
  const repo = novoRepo();
  fs.mkdirSync(path.join(repo.main, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(repo.main, ".claude", "agents", "agente-sem-tools-solto.md"),
    ["---", "name: agente-sem-tools-solto", "description: agente de teste sem linha tools", "---", "", "Corpo de teste.", ""].join(String.fromCharCode(10)), "utf8");

  const r = despachar(repo, repo.main, "agente-sem-tools-solto", { semIsolation: true, nome: "fulano" });
  caso("N12 nao declarado sem tools:, repo sem trilho, com name: barra exit 2 pela regra 10",
    r.status === 2 && /regra 10/.test(r.stderr || ""), `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}

// == G D3. agente declarado com escreve: false e nao declarado com sinal de escrita (emenda D3, 2026-10-28) ==
// Os nomes G1 D3..G6 D3 nao colidem com os G1..G3 do trilho protheus acima.
console.log("== G D3. escreve: false declarado com isolation, e nao declarado com sinal de escrita ==");
{
  // G1 D3: general-purpose (escreve: false no manifesto) com isolation, trilho rainforest, branch fluxo/x sem fluxo aberto.
  const repo = novoRepo();
  const wt = worktreeX(repo);

  const r = despachar(repo, wt, "general-purpose");
  caso("G1 D3 general-purpose com isolation, sem fluxo na fluxo/x: barra exit 2",
    r.status === 2 && /declarado com escreve: false/.test(r.stderr || "") && /isolation: "worktree"/.test(r.stderr || ""),
    `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // G2 D3: Explore (escreve: false no manifesto) com isolation, mesmo cenario.
  const repo = novoRepo();
  const wt = worktreeX(repo);

  const r = despachar(repo, wt, "Explore");
  caso("G2 D3 Explore com isolation, sem fluxo na fluxo/x: barra exit 2",
    r.status === 2 && /declarado com escreve: false/.test(r.stderr || ""),
    `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // G3 D3: agente nao declarado, arquivo em .claude/agents/ com frontmatter SEM linha `tools:`, com isolation, sem fluxo.
  const repo = novoRepo();
  const wt = worktreeX(repo);
  fs.mkdirSync(path.join(wt, ".claude", "agents"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".claude", "agents", "agente-sem-tools.md"),
    "---\nname: agente-sem-tools\ndescription: agente de teste sem linha tools\n---\n\nCorpo de teste.\n",
    "utf8");

  const r = despachar(repo, wt, "agente-sem-tools");
  caso("G3 D3 agente nao declarado com frontmatter sem tools:, com isolation, sem fluxo: barra exit 2",
    r.status === 2 && /frontmatter sem `tools:`/.test(r.stderr || ""),
    `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // G4 D3: general-purpose SEM isolation, sem fluxo: passa (a barreira so pega quem escreve).
  const repo = novoRepo();
  const wt = worktreeX(repo);

  const r = despachar(repo, wt, "general-purpose", { semIsolation: true });
  caso("G4 D3 general-purpose sem isolation, sem fluxo: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // G5 D3: general-purpose com isolation e o fluxo da branch levado a executar pelo estado.cjs real: passa.
  const repo = novoRepo();
  const wt = comWorktree(repo);
  const erro = fluxoAberto(repo, wt, "executar");
  caso("G5 D3 fluxo levado a executar pelo estado.cjs real",
    erro === null, erro);

  const r = despachar(repo, wt, "general-purpose");
  caso("G5 D3 general-purpose com isolation e fluxo em executar: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}
{
  // G6 D3: rainforest-mind:revisor (escreve: false) sem isolation, sem fluxo: passa.
  const repo = novoRepo();
  const wt = worktreeX(repo);

  const r = despachar(repo, wt, "rainforest-mind:revisor", { semIsolation: true });
  caso("G6 D3 rainforest-mind:revisor sem isolation, sem fluxo: passa exit 0",
    r.status === 0, `exit=${r.status} stderr=${r.stderr}`);

  descartar(repo);
}

// == O. repositorio multi-cliente: .gates.json na pasta do cliente (portaria-publicacao D1) ==
console.log("== O. multi-cliente (portaria-publicacao D1) ==");
{
  const doisDias = (Date.now() - 2 * 24 * 3600 * 1000) / 1000;
  const envelhecer = (arq) => fs.utimesSync(arq, doisDias, doisDias);
  const gravarEm = (raiz, rel, texto) => {
    const arq = path.join(raiz, ...rel.split("/"));
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, texto, "utf8");
    return arq;
  };
  // Raiz com .gates.json velho: trilho protheus detectado, e fechado pela raiz.
  const comRaizVelha = (repo) => envelhecer(gravarEm(repo.main, "docs/plans/velho.gates.json", "{}\n"));

  // O1 a O4: D1 parte 1, a pasta de primeiro nivel.
  const pasta = (nome, preparar, esperado, rel = "Cliente/docs/plans/x.gates.json", texto = "{}\n") => {
    const repo = novoRepo();
    comRaizVelha(repo);
    const arq = gravarEm(repo.main, rel, texto);
    if (preparar) preparar(arq);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso(nome, r.status === esperado, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  };
  pasta("O1 Cliente/docs/plans/x.gates.json recente sem branch: exit 0", null, 0);
  pasta("O2 Cliente/docs/plans/x.gates.json de 2 dias: exit 2", envelhecer, 2);
  pasta("O3 Cliente/docs/plans/x.gates.json recente de outra branch: exit 2", null, 2,
    "Cliente/docs/plans/x.gates.json", JSON.stringify({ branch: "outra-branch" }));
  pasta("O4 .oculta/docs/plans/x.gates.json recente (pasta com ponto) nao abre: exit 2", null, 2,
    ".oculta/docs/plans/x.gates.json");

  // O5, O10, O11: D1 parte 3, a raiz com o trilho rainforest (o layout medido).
  const comRainforest = (nome, preparar, esperado, confere) => {
    const repo = novoRepo();
    fs.mkdirSync(path.join(repo.main, "docs", "rainforest", "estado"), { recursive: true });
    if (preparar) preparar(repo);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso(nome, r.status === esperado, `exit=${r.status} stderr=${r.stderr}`);
    if (confere) caso(`${nome.split(" ")[0]} stderr diz onde procurou o .gates.json`,
      /\/\*\/docs\/plans/.test(r.stderr || ""), r.stderr);
    descartar(repo);
  };
  // Emenda da D1.3: com o trilho rainforest na raiz, o mtime de arquivo limpo nao conta; vale a data do commit (worktree novo renova todos).
  comRainforest("O5 trilho rainforest na raiz e .gates.json do cliente commitado ha 2 dias com mtime de agora: exit 2",
    (repo) => {
      const arq = gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n");
      git(repo.main, ["add", "Cliente"]);
      commitVelho(repo.main, "gates velho");
      fs.utimesSync(arq, new Date(), new Date());
    }, 2);
  comRainforest("O18 trilho rainforest na raiz e .gates.json do cliente nao rastreado e recente: exit 0",
    (repo) => gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n"), 0);
  comRainforest("O14 trilho rainforest na raiz e .gates.json do cliente com a branch atual: exit 0",
    (repo) => gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", JSON.stringify({ branch: "main" })), 0);
  {
    // O13: o .gates.json do cliente commitado na branch (o caso medido) libera.
    const repo = novoRepo();
    fs.mkdirSync(path.join(repo.main, "docs", "rainforest", "estado"), { recursive: true });
    git(repo.main, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(repo.main, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    git(repo.main, ["checkout", "-q", "-b", "refactor/cliente-x"]);
    gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n");
    git(repo.main, ["add", "Cliente"]);
    git(repo.main, ["commit", "-q", "-m", "gates"]);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O13 trilho rainforest na raiz e .gates.json do cliente commitado na branch: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O19 (#732): trilho rainforest, branch fix/ sem fluxo, .gates.json do cliente commitado na
    // main ha pouco. Quem decide e a data do commit, nao o mtime (envelhecido de proposito).
    const repo = novoRepo();
    fs.mkdirSync(path.join(repo.main, "docs", "rainforest", "estado"), { recursive: true });
    gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n");
    git(repo.main, ["add", "Cliente"]);
    git(repo.main, ["commit", "-q", "-m", "gates"]);
    git(repo.main, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(repo.main, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    git(repo.main, ["checkout", "-q", "-b", "fix/cliente-x"]);
    gravarEm(repo.main, "Cliente/outro.txt", "outro\n");
    git(repo.main, ["add", "Cliente"]);
    git(repo.main, ["commit", "-q", "-m", "fix"]);
    envelhecer(path.join(repo.main, "Cliente", "docs", "plans", "x.gates.json"));
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O19 (#732) trilho rainforest, branch fix/ sem fluxo, .gates.json do cliente commitado na main ha pouco: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  comRainforest("O10 trilho rainforest na raiz e .gates.json do cliente de 2 dias: exit 2",
    (repo) => envelhecer(gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n")), 2, true);
  comRainforest("O11 trilho rainforest na raiz sem .gates.json nenhum: exit 2", null, 2);

  // O6 a O9: D1 parte 2, o diff da branch contra o merge-base com a padrao do remoto.
  const comDiff = (nome, variante, esperado) => {
    const repo = novoRepo();
    const velho = gravarEm(repo.main, "docs/plans/velho.gates.json", "{}\n");
    git(repo.main, ["add", "docs/plans/velho.gates.json"]);
    commitVelho(repo.main, "velho");
    if (variante === "plano" || variante === "outro" || variante === "nao-commitado" || variante === "renomeado") {
      gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", JSON.stringify({
        plan: { file: "docs/plans/x-plan.md" }, design: { doc: "docs/plans/x-design.md" },
      }));
      gravarEm(repo.main, "Cliente/docs/plans/x-plan.md", "plano\n");
      git(repo.main, ["add", "Cliente"]);
      commitVelho(repo.main, "base-cliente");
    }
    if (variante !== "sem-remoto") {
      git(repo.main, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
      // head-quebrado: origin/HEAD aponta para ref que nao existe; vale o fallback origin/main.
      git(repo.main, ["symbolic-ref", "refs/remotes/origin/HEAD",
        variante === "head-quebrado" ? "refs/remotes/origin/master" : "refs/remotes/origin/main"]);
    }
    git(repo.main, ["checkout", "-q", "-b", "refactor/cliente-x"]);
    if (variante === "renomeado") {
      git(repo.main, ["mv", "Cliente/docs/plans/x-plan.md", "Cliente/docs/plans/y-plan.md"]);
    } else if (variante === "gates" || variante === "sem-remoto" || variante === "head-quebrado") {
      gravarEm(repo.main, "Cliente/docs/plans/x.gates.json", "{}\n");
      git(repo.main, ["add", "Cliente"]);
    } else if (variante === "plano") {
      gravarEm(repo.main, "Cliente/docs/plans/x-plan.md", "plano 2\n");
      git(repo.main, ["add", "Cliente"]);
    } else if (variante === "nao-commitado") {
      // Commit vazio para a branch existir com HEAD != base; o plano muda so na arvore.
      gravarEm(repo.main, "Cliente/outro.txt", "outro\n");
      git(repo.main, ["add", "Cliente/outro.txt"]);
      commitVelho(repo.main, "outro");
      gravarEm(repo.main, "Cliente/docs/plans/x-plan.md", "plano sem commit\n");
      envelhecer(velho);
      envelhecer(path.join(repo.main, "Cliente", "docs", "plans", "x.gates.json"));
      const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
      caso(nome, r.status === esperado, `exit=${r.status} stderr=${r.stderr}`);
      descartar(repo);
      return;
    } else {
      gravarEm(repo.main, "Cliente/outro.txt", "outro\n");
      git(repo.main, ["add", "Cliente"]);
    }
    commitVelho(repo.main, "trabalho");
    envelhecer(velho);
    envelhecer(path.join(repo.main, "Cliente", "docs", "plans", "x.gates.json"));
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso(nome, r.status === esperado, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  };
  comDiff("O6 .gates.json do cliente de 2 dias commitado na branch: exit 0", "gates", 0);
  comDiff("O7 .gates.json na base e a branch altera o plan.file declarado: exit 0", "plano", 0);
  comDiff("O8 .gates.json na base e a branch altera outro arquivo: exit 2", "outro", 2);
  comDiff("O9 .gates.json commitado na branch, sem refs/remotes/origin: exit 2", "sem-remoto", 2);
  comDiff("O12 plan.file alterado sem commit nao prova a branch: exit 2", "nao-commitado", 2);
  comDiff("O15 origin/HEAD para ref inexistente cai em origin/main: exit 0", "head-quebrado", 0);
  comDiff("O16 plan.file renomeado na branch conta pelo nome antigo: exit 0", "renomeado", 0);
  {
    // O17: repositorio so com trilho rainforest: a recusa nao fala do trilho protheus.
    const repo = novoRepo();
    fs.mkdirSync(path.join(repo.main, "docs", "rainforest", "estado"), { recursive: true });
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O17 so trilho rainforest: recusa sai 2 sem a linha do trilho protheus",
      r.status === 2 && !/trilho protheus:/.test(r.stderr || ""), `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O20 (zerar-issues-21 D1): commitado ha 2 dias com mtime de agora (worktree novo) nao abre.
    const repo = novoRepo();
    const arq = gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    git(repo.main, ["add", "docs/plans/x.gates.json"]);
    commitVelho(repo.main, "gates velho");
    fs.utimesSync(arq, new Date(), new Date());
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O20 .gates.json da raiz commitado ha 2 dias com mtime de agora (worktree novo) nao abre: exit 2",
      r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O21 (zerar-issues-21 D1): commitado agora com mtime de 2 dias abre: vale a data do commit.
    const repo = novoRepo();
    const arq = gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    git(repo.main, ["add", "docs/plans/x.gates.json"]);
    git(repo.main, ["commit", "-q", "-m", "gates agora"]);
    envelhecer(arq);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O21 .gates.json da raiz commitado agora com mtime de 2 dias abre: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O22 (zerar-issues-21 D1): commitado ha 2 dias e modificado agora (trabalho em curso) abre.
    const repo = novoRepo();
    gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    git(repo.main, ["add", "docs/plans/x.gates.json"]);
    commitVelho(repo.main, "gates velho");
    gravarEm(repo.main, "docs/plans/x.gates.json", '{"x":1}\n');
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O22 .gates.json da raiz commitado ha 2 dias e modificado agora abre: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O23 (zerar-issues-21 D1): ignorado pelo .gitignore e recente abre (o git nao o rastreia: vale o mtime).
    const repo = novoRepo();
    gravarEm(repo.main, ".gitignore", "docs/plans/x.gates.json\n");
    git(repo.main, ["add", ".gitignore"]);
    git(repo.main, ["commit", "-q", "-m", "ignora gates"]);
    gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O23 .gates.json da raiz ignorado pelo .gitignore e recente abre: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O24 (zerar-issues-21 D1): ignorado pelo .gitignore e de 2 dias nao abre.
    const repo = novoRepo();
    gravarEm(repo.main, ".gitignore", "docs/plans/x.gates.json\n");
    git(repo.main, ["add", ".gitignore"]);
    git(repo.main, ["commit", "-q", "-m", "ignora gates"]);
    const arq = gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    envelhecer(arq);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O24 .gates.json da raiz ignorado e de 2 dias nao abre: exit 2",
      r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O25 (revisor do fluxo, zerar-issues-21): a pasta inteira ignorada. O `git status
    // --ignored=matching` lista `docs/plans/`, nao o arquivo; o arquivo de dentro vale pelo mtime.
    const repo = novoRepo();
    gravarEm(repo.main, ".gitignore", "docs/plans/\n");
    git(repo.main, ["add", ".gitignore"]);
    git(repo.main, ["commit", "-q", "-m", "ignora a pasta de planos"]);
    gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O25 .gates.json recente em pasta inteira ignorada abre: exit 0",
      r.status === 0, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
  {
    // O26: o mesmo layout do O25 com o arquivo de 2 dias nao abre.
    const repo = novoRepo();
    gravarEm(repo.main, ".gitignore", "docs/plans/\n");
    git(repo.main, ["add", ".gitignore"]);
    git(repo.main, ["commit", "-q", "-m", "ignora a pasta de planos"]);
    const arq = gravarEm(repo.main, "docs/plans/x.gates.json", "{}\n");
    envelhecer(arq);
    const r = despachar(repo, repo.main, "rainforest-mind:resolvedor-de-build");
    caso("O26 .gates.json de 2 dias em pasta inteira ignorada nao abre: exit 2",
      r.status === 2, `exit=${r.status} stderr=${r.stderr}`);
    descartar(repo);
  }
}

console.log("");
console.log(`ok: ${ok}   falhou: ${falhou}   skipped: 0`);
process.exit(falhou > 0 ? 1 : 0);
