#!/usr/bin/env node
// @categoria: guia
// PreToolUse (Agent): acrescenta ao prompt do subagente os verbetes do GLOSSARIO.md do repo (D1, D9 do
// design 2026-10-08-glossario-compartilhado) e as memorias do projeto da sessao e dos citados no briefing
// (enxertos-fork D7) que tratam do assunto dele (design 2026-10-08-memoria-por-assunto, D5/D6).
// Ramo updatedInput: o harness aceita updatedInput sem permissionDecision (tarefa 1), entao este hook nao decide permissao — a portaria segue sendo a unica que
// decide. Somente leitura no banco; o arquivo da sessao e so do hook do prompt (cada subagente e contexto novo).
// Modo automatico (design 2026-12-17-memoria-auto, #810): ele recusa o despacho cujo input foi alterado, entao
// com permission_mode "auto" o PreToolUse nao devolve updatedInput. Grava o bloco numa fila em
// os.tmpdir()/rainforest-fila-subagente/<session_id>/, e o mesmo script, registrado no SubagentStart, tira a
// entrada do despacho (chave prompt_id + tipo do agente) e a entrega por additionalContext. Entrada com mais
// de 10 minutos e descartada; dois despachos paralelos do mesmo tipo no mesmo pedido podem trocar os blocos.
// O glossario sai antes e isolado: nao depende do banco nem da raiz de dados. Sem banco, o verbete entra.
// D6: qualquer falha -> stdout vazio e exit 0. O despacho do agente nunca espera nem quebra por isto.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolverRaiz } = require('./lib/raiz.cjs');
const { buscarPorAssunto, montarBlocoAssunto, limparBriefing, projetosPermitidos, MAX_ASSUNTO } = require('./lib/memoria-assunto.cjs');
const { acharGlossario, lerVerbetes, casarVerbetes, montarBlocoGlossario } = require('./lib/glossario.cjs');
const { abrirBancoSomenteLeitura, resolverCaminhos } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));

// Bloco do GLOSSARIO.md casado com o pedido do subagente, ou '' quando nada entra. Nunca lanca.
function blocoGlossarioDoPedido(cwd, original) {
  try {
    const arq = acharGlossario(cwd);
    if (!arq) return '';
    const verbetes = lerVerbetes(fs.readFileSync(arq, 'utf8'));
    const blocoGlossario = montarBlocoGlossario(casarVerbetes(verbetes, original.prompt));
    return blocoGlossario;
  } catch (e) {
    return '';
  }
}

// Bloco de memorias por assunto: null sem raiz, banco ou conexao (e a linha de busca ativa nao sai,
// porque o comando dela falharia); '' com banco e sem candidata. Nunca lanca.
function blocoMemoriaDoSubagente(cwd, prompt) {
  let conexao = null;
  try {
    const { raiz } = resolverRaiz({ cwd, plugin: path.resolve(__dirname, '..') });
    if (!raiz) return null;
    const { caminhoDb, canonico, projeto } = resolverCaminhos(cwd);
    if (!fs.existsSync(caminhoDb)) return null;
    conexao = abrirBancoSomenteLeitura(caminhoDb);
    if (!conexao) return null;
    // Subagente e contexto isolado: nao recebeu o que o pai recebeu, entao nao ha dedupe da sessao
    // (nao le nem grava o arquivo da sessao; o pedido seguinte nao perde nada por causa dele).
    const projetos = projetosPermitidos(conexao, prompt, { canonico, curto: projeto });
    const achadas = buscarPorAssunto(conexao, limparBriefing(prompt), { projetoAtual: canonico, jaServidos: new Set(), max: MAX_ASSUNTO, projetos });
    return montarBlocoAssunto(achadas) || '';
  } catch (e) {
    return null;
  } finally {
    if (conexao) {
      try { conexao.close(); } catch (e) { /* melhor esforco */ }
    }
  }
}

// D3 (design 2026-12-04-memoria-assunto-acerto): linha com o comando de busca ativa do assunto. Sai
// sempre, mesmo sem memoria a injetar; o modo cego ja retornou antes de chegar aqui. Caminho com barras /.
function linhaBuscaAtiva() {
  const caminho = path.join(__dirname, '..', 'scripts', 'memoria.cjs').replace(/\\/g, '/');
  return `Memória de outro assunto: node "${caminho}" buscar --texto "<termos>"`;
}

// ---- Fila do modo automatico (design 2026-12-17-memoria-auto, D2 a D6) ----
// O modo automatico recusa o despacho cujo input foi alterado (#810). Nele o PreToolUse grava o bloco
// aqui, e o SubagentStart do mesmo despacho o tira e entrega por additionalContext.
const VALIDADE_FILA_MS = 10 * 60 * 1000; // D5
const TIPO_PADRAO = 'general-purpose'; // D4: subagent_type ausente

function dirFila(sessao) {
  return path.join(os.tmpdir(), 'rainforest-fila-subagente', sessao);
}

// No POSIX o tmp pode ser compartilhado entre usuarios: a fila so vale em pasta do proprio uid, que nao e
// link e nao da acesso a grupo nem a outros. Senao lanca, e o hook sai calado (D7): outro usuario nao planta
// entrada no contexto do subagente nem le o bloco. No Windows o tmp ja e por usuario (sem getuid).
function conferirPastaPropria(dir) {
  if (typeof process.getuid !== 'function') return;
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) throw new Error('fila insegura: ' + dir);
}

function prepararFila(sessao, criar) {
  const dir = dirFila(sessao);
  const base = path.dirname(dir);
  if (criar) {
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    conferirPastaPropria(base);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  } else {
    conferirPastaPropria(base);
  }
  conferirPastaPropria(dir);
  return dir;
}

// D4: casa pelo tipo; prompt_id so conta quando os dois lados o tem.
function casaChave(entrada, promptId, tipo) {
  if (entrada.tipo !== tipo) return false;
  if (!entrada.prompt_id || !promptId) return true;
  return entrada.prompt_id === promptId;
}

// Grava por temporario fora do padrao *.json e rename: o consumidor nunca le entrada parcial.
function gravarNaFila(sessao, promptId, tipo, bloco) {
  const dir = prepararFila(sessao, true);
  const nome = `${String(Date.now()).padStart(15, '0')}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmp = path.join(dir, `.${nome}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ prompt_id: promptId || null, tipo, bloco }), { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, `${nome}.json`));
  // D5 tambem aqui: entrada de despacho recusado nao espera um SubagentStart que talvez nunca venha.
  const agora = Date.now();
  for (const n of fs.readdirSync(dir)) {
    if (!n.endsWith('.json')) continue;
    try {
      const arq = path.join(dir, n);
      if (agora - fs.statSync(arq).mtimeMs > VALIDADE_FILA_MS) fs.rmSync(arq, { force: true });
    } catch (e) { /* outro processo levou */ }
  }
}

// Tira da fila a entrada mais antiga da chave (D4) e devolve o bloco, ou '' sem entrada. Descarta a
// vencida (D5). A reivindicacao e o rename: dois SubagentStart juntos nunca levam a mesma entrada.
function tirarDaFila(sessao, promptId, tipo) {
  let dir, nomes;
  try { dir = prepararFila(sessao, false); nomes = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort(); } catch (e) { return ''; }
  const agora = Date.now();
  for (const nome of nomes) {
    const arq = path.join(dir, nome);
    let entrada;
    try {
      if (agora - fs.statSync(arq).mtimeMs > VALIDADE_FILA_MS) { fs.rmSync(arq, { force: true }); continue; }
      entrada = JSON.parse(fs.readFileSync(arq, 'utf8'));
      if (!casaChave(entrada, promptId, tipo)) continue; // dentro do try: entrada null nao derruba a busca
    } catch (e) { continue; }
    const reivindicada = `${arq}.${process.pid}.reivindicada`;
    try { fs.renameSync(arq, reivindicada); } catch (e) { continue; } // outro processo levou
    try { return typeof entrada.bloco === 'string' ? entrada.bloco : ''; } finally { fs.rmSync(reivindicada, { force: true }); }
  }
  return '';
}

// D3: SubagentStart entrega o que o PreToolUse do mesmo despacho deixou na fila.
function entregarNoSubagentStart(payload) {
  const sessao = String(payload.session_id || '');
  if (!/^[A-Za-z0-9_-]+$/.test(sessao)) return '';
  const tipo = typeof payload.agent_type === 'string' && payload.agent_type ? payload.agent_type : TIPO_PADRAO;
  const bloco = tirarDaFila(sessao, payload.prompt_id, tipo);
  if (!bloco) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: bloco } });
}

// Devolve o JSON a imprimir, ou '' quando nao ha o que injetar. Lanca so em session_id invalido ou stdin ruim.
function executar() {
  const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (payload.hook_event_name === 'SubagentStart') return entregarNoSubagentStart(payload);
  if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return '';
  const original = payload.tool_input;
  if (!original || typeof original !== 'object' || typeof original.prompt !== 'string' || !original.prompt.trim()) return '';
  const sessao = String(payload.session_id || '');
  if (!/^[A-Za-z0-9_-]+$/.test(sessao)) throw new Error('session_id invalido');
  // Briefing cego (D11, design 2026-11-07-leitores-cegos): o leitor do plano e o diagnostico do
  // depurar valem por nao saber o que a sessao sabe; memoria de outra sessao anexada aqui carrega
  // justamente a hipotese que eles nao podem ver. A linha inteira, sozinha, desliga os dois blocos.
  if (/^Contexto:[ \t]*cego[ \t]*\r?$/m.test(original.prompt)) return '';

  const cwd = payload.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const blocoGlossario = blocoGlossarioDoPedido(cwd, original);
  const blocoMemoria = blocoMemoriaDoSubagente(cwd, original.prompt);
  // D3: a linha de busca ativa so sai com banco (blocoMemoria !== null).
  const blocos = [blocoGlossario, blocoMemoria, blocoMemoria === null ? '' : linhaBuscaAtiva()].filter(Boolean);
  if (blocos.length === 0) return '';

  // D2: no modo automatico o input fica intocado e o bloco vai para a fila.
  const modoAuto = payload.permission_mode === 'auto';
  if (modoAuto) {
    const tipo = typeof original.subagent_type === 'string' && original.subagent_type ? original.subagent_type : TIPO_PADRAO;
    gravarNaFila(sessao, payload.prompt_id, tipo, blocos.join('\n\n'));
    return '';
  }

  const novoPrompt = [original.prompt, ...blocos].join('\n\n');
  const entrada = { ...original, prompt: novoPrompt };
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: entrada } });
}

try {
  const saida = executar();
  if (saida) process.stdout.write(saida + '\n');
} catch (e) {
  process.exitCode = 0;
}
