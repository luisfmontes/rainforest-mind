#!/usr/bin/env node
// @categoria: guia
// PreToolUse (Agent): acrescenta ao prompt do subagente os verbetes do GLOSSARIO.md do repo (D1, D9 do
// design 2026-10-08-glossario-compartilhado) e as memorias de QUALQUER projeto que tratam do assunto dele
// (design 2026-10-08-memoria-por-assunto, D5/D6). Ramo updatedInput: o harness aceita updatedInput sem
// permissionDecision (tarefa 1), entao este hook nao decide permissao — a portaria segue sendo a unica que
// decide. Somente leitura no banco; nao escreve arquivo nenhum (o arquivo da sessao e so do hook do prompt:
// cada subagente e contexto novo).
// O glossario sai antes e isolado: nao depende do banco nem da raiz de dados. Sem banco, o verbete entra.
// D6: qualquer falha -> stdout vazio e exit 0. O despacho do agente nunca espera nem quebra por isto.
const fs = require('fs');
const path = require('path');
const { resolverRaiz } = require('./lib/raiz.cjs');
const { buscarPorAssunto, montarBlocoAssunto, limparBriefing, MAX_ASSUNTO } = require('./lib/memoria-assunto.cjs');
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
    const { caminhoDb, canonico } = resolverCaminhos(cwd);
    if (!fs.existsSync(caminhoDb)) return null;
    conexao = abrirBancoSomenteLeitura(caminhoDb);
    if (!conexao) return null;
    // Subagente e contexto isolado: nao recebeu o que o pai recebeu, entao nao ha dedupe da sessao
    // (nao le nem grava o arquivo da sessao; o pedido seguinte nao perde nada por causa dele).
    const achadas = buscarPorAssunto(conexao, limparBriefing(prompt), { projetoAtual: canonico, jaServidos: new Set(), max: MAX_ASSUNTO });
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

// Devolve o JSON a imprimir, ou '' quando nao ha o que injetar. Lanca so em session_id invalido ou stdin ruim.
function executar() {
  const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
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
