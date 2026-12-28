#!/usr/bin/env node
// @categoria: bateria
//
// Bateria da logica pura do painel do mod (hooks/painel-puro.mjs).
// Uso: node hooks/testa-mod-painel.cjs
//
// Dados: o `usage` do 1o turno de um transcript real desta maquina (modelo claude-opus-5-5,
// 2 + 45815 + 30782 = 76599 tokens de contexto, cache de 1 h) e a linha do relogio vinda do
// relogio-puro.mjs REAL (nenhuma copia). Nenhum caso afirma sobre o texto do fonte.
//
// A mutacao (`restanteMs > 0` -> `restanteMs >= 0` em cacheDe) e rodada por
// `scripts/conferir-mutacao.cjs`; o caso "cache frio quando o TTL acabou no instante exato
// e quando nada foi medido" precisa ficar vermelho.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const SRC = path.resolve(__dirname, "..");
const PAINEL = pathToFileURL(path.join(SRC, "hooks", "painel-puro.mjs")).href;
const RELOGIO = pathToFileURL(path.join(SRC, "hooks", "relogio-puro.mjs")).href;
const FAIXA = pathToFileURL(path.join(SRC, "hooks", "faixa-puro.mjs")).href;
const SCRIPT_DADOS = path.join(SRC, "scripts", "faixa-dados.cjs");

const caixas = [];
function caixa(prefixo) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  caixas.push(d);
  return d;
}
function limpar() {
  for (const d of caixas) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* melhor esforco */ }
  }
}

// Dados reais: a saida de `scripts/faixa-dados.cjs` sobre um repo temporario (nunca sobre o
// ~/.rainforest vivo: HOME, USERPROFILE e RFM_ROOT apontam para caixas).
let _dados;
function dadosReais() {
  if (_dados) return _dados;
  const repo = caixa("painel-repo-");
  const home = caixa("painel-home-");
  const raiz = caixa("painel-raiz-");
  execFileSync("git", ["init", "-q", repo], { stdio: "ignore" });
  fs.mkdirSync(path.join(repo, "docs", "rainforest", "estado"), { recursive: true });
  const estado = {
    slug: "2026-10-03-faixa-teste", titulo: "Faixa de teste", criado_em: "2026-10-03",
    design: { status: "aprovado" }, plano: { status: "ok" },
    executar: { status: "parcial", tarefas_ok: 1, tarefas: 3, em_voo: [{ agente: "agente-a" }] },
  };
  fs.writeFileSync(path.join(repo, "docs", "rainforest", "estado", "2026-10-03-faixa-teste.json"), JSON.stringify(estado));
  const env = { ...process.env, HOME: home, USERPROFILE: home, RFM_ROOT: raiz };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync("node", [SCRIPT_DADOS, "--cwd", repo], { env, encoding: "utf8" });
  if (r.status !== 0) throw new Error("faixa-dados.cjs saiu " + r.status + ": " + r.stderr);
  _dados = JSON.parse(r.stdout);
  return _dados;
}

const casos = [];
const caso = (nome, fn) => casos.push([nome, fn]);
const afirma = (cond, msg) => { if (!cond) throw new Error(msg); };
const igual = (a, b, msg) => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}\n  obtido:   ${x}\n  esperado: ${y}`);
};

const importar = (u) => import(u);

const MIN = 60000;
const CTX = 76599; // 2 + 45815 + 30782 do usage real
const HORA = 3600000;
// 7 de outubro de 2026, 20h40 locais; a jornada de 552 min vira "9h12".
const AGORA_RELOGIO = new Date(2026, 9, 7, 20, 40).getTime();

async function linhaDoRelogio() {
  const r = await importar(RELOGIO);
  const av = r.avaliarRelogio({
    jornada: { efetiva_min: 552, ultimo_ms: AGORA_RELOGIO },
    sessoes: null,
    agora: AGORA_RELOGIO,
  });
  return r.linhaRelogio(av);
}

const STATS = {
  trabalhando: true,
  tokens: 2 + 45815 + 30782 + 273,
  custoUsd: 0.42,
  ctxPct: 38,
  ctxTokens: CTX,
  modelo: "claude-opus-5-5",
  ttlMs: HORA,
  ultimaRequisicaoMs: 1000000,
  agora: 1600000,
  deixado: 0,
  carimbos: [1599000, 1560000, 1500000],
  subagentes: 1,
  turnos: 4,
  erros: 0,
};

caso("a linha do relogio real e a esperada", async () => {
  igual(await linhaDoRelogio(), "⏰ jornada 9h12 · 20h40", "linhaRelogio(552 min as 20h40)");
});

caso("cache quente com o usage real: 3000000 ms, reenvio $0.02 e $0.61 se esfriar", async () => {
  const m = await importar(PAINEL);
  const c = m.cacheDe({ modelo: "claude-opus-5-5", ctxTokens: CTX, ultimaRequisicaoMs: 1000000, agora: 1600000, ttlMs: HORA });
  igual([c.quente, c.restanteMs, m.dinheiro(c.custoQuente), m.dinheiro(c.custoFrio)], [true, 3000000, "$0.02", "$0.61"], "cacheDe");
});

caso("cache frio quando o TTL acabou no instante exato e quando nada foi medido", async () => {
  const m = await importar(PAINEL);
  const exato = m.cacheDe({ modelo: "claude-opus-5-5", ctxTokens: CTX, ultimaRequisicaoMs: 1000000, agora: 1000000 + HORA, ttlMs: HORA });
  igual([exato.quente, exato.restanteMs], [false, 0], "no instante exato em que o TTL acaba");
  const nada = m.cacheDe({ modelo: "claude-opus-5-5", ctxTokens: CTX, ultimaRequisicaoMs: 0, agora: 1600000, ttlMs: HORA });
  igual([nada.quente, nada.restanteMs], [false, 0], "nada medido (ultimaRequisicaoMs 0)");
  const um = m.cacheDe({ modelo: "claude-opus-5-5", ctxTokens: CTX, ultimaRequisicaoMs: 1000000, agora: 1000000 + HORA - 1, ttlMs: HORA });
  igual([um.quente, um.restanteMs], [true, 1], "1 ms antes de acabar ainda e quente");
});

caso("cache de 5 min escreve a 1,25x e o de 1 h a 2x", async () => {
  const m = await importar(PAINEL);
  const base = { modelo: "claude-opus-5-5", ctxTokens: 1000000, ultimaRequisicaoMs: 1, agora: 2 };
  igual(m.dinheiro(m.cacheDe({ ...base, ttlMs: 5 * MIN }).custoFrio), "$5.00", "5 min: 1M * US$ 4 * 1,25");
  igual(m.dinheiro(m.cacheDe({ ...base, ttlMs: HORA }).custoFrio), "$8.00", "1 h: 1M * US$ 4 * 2");
  igual(m.dinheiro(m.cacheDe({ ...base, ttlMs: 5 * MIN }).custoQuente), "$0.20", "leitura: 1M * US$ 4 * 5%");
});

caso("preco: a primeira linha que casa vence (fable-5-1 antes de fable, opus-5-5 antes de opus)", async () => {
  const m = await importar(PAINEL);
  const c = (modelo) => { const p = m.precoDe(modelo); return p && [p.entrada, p.leitura]; };
  igual(c("claude-fable-5-1"), [10, 0.025], "fable-5-1");
  igual(c("claude-fable-5"), [10, 0.1], "fable");
  igual(c("claude-opus-5-5"), [4, 0.05], "opus-5-5");
  igual(c("claude-opus-4-1"), [5, 0.1], "opus");
  igual(c("claude-sonnet-5"), [2, 0.1], "sonnet-5");
  igual(c("claude-sonnet-4-5"), [3, 0.1], "sonnet");
  igual(c("claude-haiku-4-5"), [1, 0.1], "haiku");
});

caso("modelo desconhecido ou contexto nao medido: sem preco, sem inventar", async () => {
  const m = await importar(PAINEL);
  const a = m.cacheDe({ modelo: "modelo-de-outra-casa", ctxTokens: CTX, ultimaRequisicaoMs: 1, agora: 2, ttlMs: HORA });
  igual([a.custoQuente, a.custoFrio], [null, null], "modelo desconhecido");
  const b = m.cacheDe({ modelo: "claude-opus-5-5", ctxTokens: null, ultimaRequisicaoMs: 1, agora: 2, ttlMs: HORA });
  igual([b.custoQuente, b.custoFrio], [null, null], "contexto nao medido");
  const c = m.cacheDe({ modelo: null, ctxTokens: CTX, ultimaRequisicaoMs: 1, agora: 2, ttlMs: HORA });
  igual([c.custoQuente, c.custoFrio], [null, null], "modelo nulo");
});

caso("fatias: 7 celulas entre 50/30/20 em [4,2,1] e a soma e sempre a largura pedida", async () => {
  const m = await importar(PAINEL);
  const lista = [{ nome: "a", tokens: 50 }, { nome: "b", tokens: 30 }, { nome: "c", tokens: 20 }];
  igual(m.fatias(lista, 7), [4, 2, 1], "maior resto");
  for (let w = 0; w <= 40; w++) {
    const f = m.fatias(lista, w);
    igual(f.reduce((s, n) => s + n, 0), w, "soma com largura " + w);
  }
  igual(m.fatias([{ nome: "x", tokens: 0 }, { nome: "y", tokens: 0 }], 9), [0, 0], "tudo zero nao divide por zero");
  igual(m.fatias([{ nome: "x", tokens: 1 }, { nome: "y", tokens: 1 }, { nome: "z", tokens: 1 }], 10).reduce((s, n) => s + n, 0), 10, "empate soma a largura");
});

caso("dinheiro: <$0.01, $1.23 e --", async () => {
  const m = await importar(PAINEL);
  igual([m.dinheiro(0.004), m.dinheiro(1.234), m.dinheiro(null), m.dinheiro(0), m.dinheiro(undefined)], ["<$0.01", "$1.23", "--", "$0.00", "--"], "dinheiro");
});

caso("compacto: 999, 76.9K e 1.20M", async () => {
  const m = await importar(PAINEL);
  igual([m.compacto(999), m.compacto(76872), m.compacto(1000), m.compacto(1200000)], ["999", "76.9K", "1.0K", "1.20M"], "compacto");
});

caso("ritmo por minuto conta so carimbos de ate 60 s", async () => {
  const m = await importar(PAINEL);
  const agora = 1000000;
  igual(m.ritmoPorMinuto([agora - 1000, agora - 60000, agora - 60001, agora - 300000], agora), 2, "60000 entra, 60001 nao");
  igual(m.ritmoPorMinuto([], agora), 0, "sem carimbos");
  igual(m.ritmoPorMinuto(undefined, agora), 0, "carimbos ausentes");
});

caso("restante mostra minutos e segundos que faltam", async () => {
  const m = await importar(PAINEL);
  igual([m.restante(3000000), m.restante(61000), m.restante(1), m.restante(0), m.restante(-5)], ["50:00", "1:01", "0:01", "0:00", "0:00"], "restante");
});

caso("o ⏰ conta 2 celulas", async () => {
  const f = await importar(FAIXA);
  igual(f.largura("⏰"), 2, "largura de ⏰");
  const linha = await linhaDoRelogio();
  igual(f.largura(linha), Array.from(linha).length + 1, "linha do relogio: 1 celula por caractere mais 1 do ⏰");
});

caso("200 colunas: todas as figuras cabem, com o relogio real na ultima", async () => {
  const m = await importar(PAINEL);
  const linha = await linhaDoRelogio();
  const figuras = m.figurasDaBarra(STATS, linha, 200);
  igual(figuras.map((f) => f.id), ["estado", "tokens", "custo", "contexto", "cache", "ritmo", "subagentes", "turnos", "erros", "relogio"], "figuras a 200 colunas");
  const rel = figuras.find((f) => f.id === "relogio");
  igual(rel.texto, "⏰ jornada 9h12 · 20h40", "texto do relogio");
  const soma = figuras.reduce((s, f) => s + f.largura, 0) + 2 * (figuras.length - 1);
  afirma(soma <= 200, "soma " + soma + " passa de 200");
});

caso("200 colunas: o que a pessoa le para decidir (estado, tokens, custo, contexto %, cache, relogio) esta na barra", async () => {
  const m = await importar(PAINEL);
  const texto = m.figurasDaBarra(STATS, await linhaDoRelogio(), 200).map((f) => f.texto).join("\n");
  for (const trecho of ["● trabalhando", "Tokens 76.9K", "Custo $0.42", "38%", "Cache ● quente 50:00", "reenvio $0.02 ($0.61 se esfriar)", "⏰ jornada 9h12 · 20h40"]) {
    afirma(texto.includes(trecho), "faltou na barra: " + trecho + "\n" + texto);
  }
});

caso("cache frio na barra mostra o reenvio frio", async () => {
  const m = await importar(PAINEL);
  const f = m.figurasDaBarra({ ...STATS, ultimaRequisicaoMs: 0, trabalhando: false }, null, 200);
  const cache = f.find((x) => x.id === "cache");
  igual(cache.texto, "Cache ○ frio · reenvio $0.61", "cache frio");
  igual(f[0].texto, "○ pronto", "estado pronto");
  afirma(!f.some((x) => x.id === "relogio"), "sem relogio nao ha figura relogio");
});

caso("trabalhando: turno, subagente em andamento ou tarefa em segundo plano; pronto so sem nenhum", async () => {
  const m = await importar(PAINEL);
  igual(m.emTrabalho({ turno: false, subagentes: 0, fundo: 0 }), false, "nada em voo");
  igual(m.emTrabalho({ turno: true, subagentes: 0, fundo: 0 }), true, "turno do modelo");
  igual(m.emTrabalho({ turno: false, subagentes: 1, fundo: 0 }), true, "subagente em andamento");
  igual(m.emTrabalho({ turno: false, subagentes: 0, fundo: 2 }), true, "Bash em background ou Monitor");
  igual(m.emTrabalho({ turno: undefined }), false, "campos ausentes");
  // Forma real do `background_tasks` do Stop (BackgroundTaskSummary): uma lista; ausente = engine antiga.
  const lista = [
    { id: "b1", type: "shell", status: "running", description: "esperar CI", command: "node scripts/publicar-branch.cjs esperar-ci --pr 1" },
    { id: "m1", type: "monitor", status: "running", description: "vigia" },
  ];
  igual(m.tarefasEmFundo(lista), 2, "duas tarefas em voo");
  igual(m.tarefasEmFundo([]), 0, "lista vazia");
  igual(m.tarefasEmFundo(undefined), 0, "campo ausente");
  const f = m.figurasDaBarra({ ...STATS, trabalhando: m.emTrabalho({ turno: false, subagentes: 0, fundo: m.tarefasEmFundo(lista) }) }, null, 200);
  igual(f[0].texto, "● trabalhando", "barra com tarefa em segundo plano");
});

caso("40 colunas: a soma cabe e o relogio e a ultima a cair", async () => {
  const m = await importar(PAINEL);
  const linha = await linhaDoRelogio();
  const figuras = m.figurasDaBarra(STATS, linha, 40);
  const soma = figuras.reduce((s, f) => s + f.largura, 0) + 2 * (figuras.length - 1);
  afirma(soma <= 40, "soma " + soma + " passa de 40");
  afirma(figuras.some((f) => f.id === "estado"), "estado caiu");
  afirma(figuras.some((f) => f.id === "relogio"), "o relogio caiu antes das demais: " + figuras.map((f) => f.id));
  afirma(figuras.length < 10, "a 40 colunas algo tinha de cair");
});

caso("cada coluna a menos derruba figuras; o relogio cabe sempre que cabe sozinho e o estado so cai depois das demais", async () => {
  const m = await importar(PAINEL);
  const f = await importar(FAIXA);
  const linha = await linhaDoRelogio();
  const larguraRelogio = f.largura(linha);
  let tinhaRelogio = true;
  for (let cols = 200; cols >= 12; cols--) {
    const figuras = m.figurasDaBarra(STATS, linha, cols);
    const ids = figuras.map((x) => x.id);
    const soma = figuras.reduce((s, x) => s + x.largura, 0) + 2 * Math.max(0, figuras.length - 1);
    afirma(soma <= cols, "soma " + soma + " passa de " + cols);
    const temRelogio = ids.includes("relogio");
    afirma(temRelogio === (cols >= larguraRelogio), "relogio " + (temRelogio ? "presente" : "ausente") + " com " + cols + " colunas (largura " + larguraRelogio + ")");
    afirma(!(temRelogio && !tinhaRelogio), "relogio voltou ao estreitar");
    tinhaRelogio = temRelogio;
    // so o relogio e o estado podem ficar sem as demais: nada menor entra no lugar do estado
    if (temRelogio && !ids.includes("estado")) afirma(ids.length === 1, "figura menor no lugar do estado em " + cols + ": " + ids);
  }
});

caso("30 e 24 colunas: o relogio sozinho fica antes do estado sozinho e nada o troca", async () => {
  const m = await importar(PAINEL);
  const linha = "⏰ jornada 9h12 · 20h40";
  for (const cols of [30, 24]) {
    const ids = m.figurasDaBarra(STATS, linha, cols).map((x) => x.id);
    igual(ids, ["relogio"], cols + " colunas");
  }
});

caso("22 colunas: o relogio (23) nao cabe, cai, e o Tokens e tentado depois do estado", async () => {
  const m = await importar(PAINEL);
  const ids = m.figurasDaBarra({ ...STATS, trabalhando: false }, "⏰ jornada 9h12 · 20h40", 22).map((x) => x.id);
  igual(ids, ["estado", "tokens"], "estado e Tokens");
});

caso("coluna absurdamente estreita corta o estado em vez de estourar", async () => {
  const m = await importar(PAINEL);
  const figuras = m.figurasDaBarra(STATS, "⏰ jornada 9h12 · 20h40", 5);
  afirma(figuras.length >= 1, "sem nenhuma figura");
  afirma(figuras.reduce((s, f) => s + f.largura, 0) <= 5, "estourou 5 colunas");
});

caso("semControle no nome de subagente: ESC e override bidi nunca chegam crus", async () => {
  const m = await importar(PAINEL);
  const nome = "revisor\u001b[31m vermelho‮ invertido\u0007";
  const r = m.rotuloSubagente(nome);
  afirma(!/[\u0000-\u001f\u007f-\u009f‪-‮]/.test(r), "sobrou controle em " + JSON.stringify(r));
  afirma(r.startsWith("revisor"), "perdeu o nome: " + r);
  const f = await importar(FAIXA);
  afirma(f.largura(m.rotuloSubagente("x".repeat(80))) <= 24, "nome longo nao foi cortado");
  igual(m.rotuloSubagente(undefined), "", "nome ausente");
});

caso("o texto da barra tambem passa por semControle", async () => {
  const m = await importar(PAINEL);
  const figuras = m.figurasDaBarra(STATS, "⏰ \u001b[2Jjornada", 200);
  afirma(figuras.every((f) => !/[\u0000-\u001f]/.test(f.texto)), "controle na barra: " + JSON.stringify(figuras.map((f) => f.texto)));
});

// ------------------------------------------------------------------ fixture do engine
caso("nome de mensagem: logo depois do estado, inteiro, com o prefixo Sessao", async () => {
  const m = await importar(PAINEL);
  const figuras = m.figurasDaBarra({ ...STATS, mensagem: "Handover heredoc inverter custo" }, await linhaDoRelogio(), 250);
  igual(figuras.map((x) => x.id).slice(0, 3), ["estado", "mensagem", "tokens"], "ordem de exibicao");
  igual(figuras[1].texto, "Sessão Handover heredoc inverter custo", "texto da figura");
});

caso("sem nome de mensagem (ausente, vazio ou so espaco) nao ha figura", async () => {
  const m = await importar(PAINEL);
  for (const mensagem of [undefined, null, "", "   ", 42]) {
    const ids = m.figurasDaBarra({ ...STATS, mensagem }, null, 250).map((x) => x.id);
    afirma(!ids.includes("mensagem"), "figura com mensagem " + JSON.stringify(mensagem));
  }
});

caso("apertando, o nome entra logo depois do estado; sem caber inteiro sai e o Tokens entra", async () => {
  const m = await importar(PAINEL);
  const f = await importar(FAIXA);
  const nome = "Handover heredoc inverter custo";
  const st = { ...STATS, trabalhando: false, mensagem: nome };
  const cols = f.largura("○ pronto") + 2 + f.largura("Sessão " + nome);
  igual(m.figurasDaBarra(st, null, cols).map((x) => x.id), ["estado", "mensagem"], cols + " colunas");
  const menos = m.figurasDaBarra(st, null, cols - 1);
  afirma(!menos.some((x) => x.id === "mensagem"), "nome cortado entrou com " + (cols - 1) + " colunas");
  afirma(menos.some((x) => x.id === "tokens"), "o Tokens nao entrou no lugar: " + menos.map((x) => x.id));
});

caso("nome de mensagem com ESC e override bidi chega limpo", async () => {
  const m = await importar(PAINEL);
  const figuras = m.figurasDaBarra({ ...STATS, mensagem: "janela\u001b[2J‮ x" }, null, 250);
  const t = figuras.find((x) => x.id === "mensagem").texto;
  afirma(!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(t), "controle na figura: " + JSON.stringify(t));
});

// Primeira linha real do ListAgents (Claude Code 2.1.341, 11/12/2026), copiada da saida da ferramenta, com o nome do par trocado.
const LISTAGEM_REAL = "This session is Handover heredoc inverter custo [57eb11] — the name other sessions use to message it (it is not listed below; a message to it would be a message to yourself).\n\nPeer sessions (9):\n  outra-sessao [4fe3f3]  ·  interactive  ·  busy  ·  started 3h ago\n";

caso("enderecoDaListagem le nome [ref] da primeira linha real do ListAgents", async () => {
  const m = await importar(PAINEL);
  igual(m.enderecoDaListagem(LISTAGEM_REAL), "Handover heredoc inverter custo [57eb11]", "sessao principal");
  igual(m.enderecoDaListagem("This process's main session is outra-sessao [4fe3f3] — the name other sessions use to message it (it is not listed below; ...)."), "outra-sessao [4fe3f3]", "de dentro de subagente");
});

caso("enderecoDaListagem sem a linha da propria sessao devolve null (nunca o nome de um par)", async () => {
  const m = await importar(PAINEL);
  igual(m.enderecoDaListagem("\nNo reachable agents — no other Claude session is running on this machine right now."), null, "sem sessoes");
  igual(m.enderecoDaListagem("Peer sessions (1):\n  outra-sessao [4fe3f3]  ·  interactive"), null, "so pares");
  igual(m.enderecoDaListagem(undefined), null, "ausente");
  igual(m.enderecoDaListagem(42), null, "fora de forma");
});

caso("FIXTURE_DADOS de mod-painel.test.tsx tem as chaves exatas da saida real do script (e nenhum foco)", () => {
  const fonte = fs.readFileSync(path.join(SRC, "hooks", "mod-painel.test.tsx"), "utf8");
  const m = /^const FIXTURE_DADOS = ({.*})s*$/m.exec(fonte);
  afirma(m, "nao achei `const FIXTURE_DADOS = {...}` (numa linha so) em hooks/mod-painel.test.tsx");
  const fixture = JSON.parse(m[1]);
  const real = dadosReais();
  const chaves = (o) => Object.keys(o).sort();
  igual(chaves(fixture), chaves(real), "chaves do topo");
  igual(chaves(real), ["fluxos"], "a saida real nao tem mais foco");
  afirma(Array.isArray(real.fluxos) && real.fluxos.length > 0, "o script nao devolveu fluxo para comparar");
  afirma(Array.isArray(fixture.fluxos) && fixture.fluxos.length > 0, "o fixture nao tem fluxo");
  igual(chaves(fixture.fluxos[0]), chaves(real.fluxos[0]), "chaves de cada fluxo");
});

// ------------------------------------------------------------------ execucao
(async () => {
  let ok = 0;
  let falhou = 0;
  for (const [nome, fn] of casos) {
    try {
      await fn();
      ok += 1;
      console.log(`  ok    ${nome}`);
    } catch (e) {
      falhou += 1;
      console.log(`  FALHA ${nome}`);
      console.log(`        ${String(e && e.message || e).split("\n").join("\n        ")}`);
    }
  }
  limpar();
  console.log(`== resultado: ${ok} ok, ${falhou} falha(s), 0 skipped ==`);
  process.exit(falhou === 0 ? 0 : 1);
})();
