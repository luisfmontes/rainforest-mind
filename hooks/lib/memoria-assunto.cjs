'use strict';
/**
 * Memória por assunto (design 2026-10-08, D3/D4/D6): dado o texto de um pedido,
 * acha no FTS as memórias de QUALQUER projeto que tratam do mesmo assunto e
 * monta o bloco injetável. Sem I/O além da conexão recebida; nunca lança.
 */
const path = require('path');
const { filtroVivas } = require(path.join(__dirname, '..', '..', 'scripts', 'memoria.cjs'));
const { formatarObservacao, MOLDURA_MEMORIA } = require('./memoria-sessao.cjs');
const { slugDoCaminho, casarCurto } = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'projeto-canonico.cjs'));

// bm25 do FTS5 é negativo (mais negativo = mais relevante). Entra a candidata
// com bm25 <= LIMIAR_BM25. Calibrado em docs/rainforest/referencia/2026-10-08-limiar-memoria-assunto.md.
const LIMIAR_BM25 = -10;
const TETO_BYTES = 1500;
const CABECALHO = '## Memória do assunto';
// Termo com df acima desta fracao das observacoes vivas e comum demais: nao entra na consulta.
// Calibrado junto com o limiar no mesmo documento.
const TETO_DF_FRACAO = 0.02;
const LIMITE_TERMOS = 30;
const LIMITE_SQL = 50;
// Teto dos dois canais do assunto (pedido e subagente): a posição 3 rendia 4% no pedido e 0% no
// subagente (relatório de 2026-12-04, design 2026-12-04-memoria-assunto-acerto, D2).
const MAX_ASSUNTO = 2;
// Palavras de instrução de briefing: entram na consulta do subagente só como ruído (memória de
// processo, não de assunto), e por isso saem junto com números, hashes e tokens de 1 caractere.
const PALAVRAS_DE_BRIEFING = new Set([
  'rode', 'rodar', 'cole', 'colada', 'colado', 'destrutivo', 'edite', 'commite', 'toque', 'evite',
  'faça', 'severidade', 'veredito', 'alta', 'media', 'média', 'baixa', 'achados', 'literal', 'briefing',
]);

// Texto do briefing sem o que não é assunto: número puro (linha, contagem), hash (7+ hexadecimais
// com ao menos um dígito), token de 1 caractere e as PALAVRAS_DE_BRIEFING (sem diferenciar caixa).
// Fica o vocabulário curto com dígito que é assunto (bm25, fts5, utf8) e as siglas de 2 letras (df,
// CI): palavra comum de 2 letras já sai pelo teto de df da consulta. Devolve tokens separados por espaço.
const ehNumero = (t) => /^\p{N}+$/u.test(t);
const ehHash = (t) => /^[0-9a-f]{7,}$/i.test(t) && /[0-9]/.test(t);
function limparBriefing(texto) {
  const brutos = String(texto || '').match(/[\p{L}\p{N}]+/gu) || [];
  return brutos
    .filter((t) => !ehNumero(t) && !ehHash(t) && t.length >= 2 && !PALAVRAS_DE_BRIEFING.has(t.toLowerCase()))
    .join(' ');
}

// Query OR dos LIMITE_TERMOS termos MAIS RAROS do texto: menor document frequency > 0 em
// observacoes_fts (termo com df 0 nao casa nada e nao entra). Briefing longo nao dilui a
// consulta com palavras comuns. Termo com df > tetoFracao x (observacoes vivas) tambem sai: palavra
// comum demais soma bm25 ate o limiar sem ser assunto. Desempate estavel (ordem de aparicao).
// Lanca se o FTS faltar. `tetoFracao` existe so para a calibracao varrer tetos.
function construirQueryAssunto(conexao, texto, tetoFracao = TETO_DF_FRACAO) {
  const brutos = String(texto || '').match(/[\p{L}\p{N}]+/gu) || [];
  const unicos = Array.from(new Set(brutos.map((t) => t.toLowerCase())));
  if (unicos.length === 0) return null;
  const contar = conexao.prepare('SELECT count(*) AS n FROM observacoes_fts WHERE observacoes_fts MATCH ?');
  const comDf = [];
  unicos.forEach((t, i) => {
    const n = Number(contar.get('"' + t.replace(/"/g, '""') + '"').n);
    if (n > 0) comDf.push({ t, df: n, i });
  });
  if (comDf.length === 0) return null;
  const vivas = Number(conexao.prepare(`SELECT count(*) AS n FROM observacoes o WHERE o.consolidada_em IS NULL ${filtroVivas('o.')}`).get().n);
  const tetoDf = tetoFracao * vivas;
  const raros = comDf.filter((t) => t.df <= tetoDf);
  if (raros.length === 0) return null;
  raros.sort((a, b) => (a.df - b.df) || (a.i - b.i));
  return raros.slice(0, LIMITE_TERMOS).map((x) => '"' + x.t.replace(/"/g, '""') + '"').join(' OR ');
}

// Projetos que o canal subagente pode servir (enxertos-fork D7): o da sessao (canonico e nome curto) e
// os que o briefing cita explicitamente. Citar = o texto traz o slug inteiro de outro projeto
// (caminho ou slug) ou um nome composto (com `-` ou `_`, ex.: `outro-projeto`) que casa com UM
// so projeto do banco pelo sufixo (casarCurto). Palavra solta ("projeto") nao destrava nada: ela
// casaria o fim de qualquer nome. Devolve a lista em minusculas. Lanca se o banco falhar.
//
// Slug com `acme-erp` tambem contem `acme`: a borda se confere no texto cru (slugDoCaminho troca
// caractere por caractere, entao o indice vale nos dois), e nome que continua nao cita o prefixo.
const CONTINUA_ANTES = /[\p{L}\p{N}_-]$/u;
const CONTINUA_DEPOIS = /^(?:[\p{L}\p{N}_-]|\.[\p{L}\p{N}])/u;

function citaSlug(texto, textoEmSlug, slug) {
  for (let i = textoEmSlug.indexOf(slug); i >= 0; i = textoEmSlug.indexOf(slug, i + 1)) {
    const fim = i + slug.length;
    if (!CONTINUA_ANTES.test(texto.slice(Math.max(0, i - 2), i)) && !CONTINUA_DEPOIS.test(texto.slice(fim, fim + 3))) return true;
  }
  return false;
}

function projetosPermitidos(conexao, texto, { canonico, curto } = {}) {
  const permitidos = new Set([canonico, curto].filter(Boolean).map((p) => String(p).toLowerCase()));
  const projetos = conexao.prepare('SELECT DISTINCT projeto FROM observacoes').all().map((l) => String(l.projeto));
  const cru = String(texto || '');
  const emSlug = slugDoCaminho(cru).toLowerCase();
  // O lookbehind prende o casamento ao inicio da palavra: sem ele, 100 KB de base64 sem
  // separador custam tempo quadratico e estouram o timeout de 5 s do hook.
  const compostos = new Set(cru.match(/(?<![\p{L}\p{N}])[\p{L}\p{N}]+(?:[_-][\p{L}\p{N}]+)+/gu) || []);
  for (const p of projetos) {
    const min = p.toLowerCase();
    if (permitidos.has(min)) continue;
    if (/[^a-z0-9]/.test(min) && min.length >= 6 && citaSlug(cru, emSlug, min)) permitidos.add(min);
  }
  for (const nome of compostos) {
    const r = casarCurto(nome, projetos);
    if (r.tipo === 'unico') permitidos.add(r.canonico.toLowerCase());
  }
  return Array.from(permitidos);
}

// `projetos` (opcional): so linhas desses projetos (comparacao sem caixa). O filtro vai no WHERE,
// antes do LIMIT, para memoria de outro projeto nao empurrar a do projeto pedido para fora (2.1.1, D3).
function buscarPorAssunto(conexao, texto, { projetoAtual, jaServidos = new Set(), max = 3, limiar = LIMIAR_BM25, projetos = null } = {}) {
  try {
    const query = construirQueryAssunto(conexao, texto);
    if (!query) return [];
    const lista = Array.isArray(projetos) ? projetos.map((p) => String(p).toLowerCase()) : null;
    if (lista && lista.length === 0) return [];
    const filtroProjeto = lista ? `AND lower(o.projeto) IN (${lista.map(() => '?').join(', ')})` : '';
    const linhas = conexao
      .prepare(
        `SELECT o.id, o.projeto, o.conteudo, o.criada_em, bm25(observacoes_fts) AS bm25
         FROM observacoes_fts JOIN observacoes o ON o.id = observacoes_fts.rowid
         WHERE observacoes_fts MATCH ? AND o.consolidada_em IS NULL ${filtroVivas('o.')} ${filtroProjeto}
         ORDER BY bm25(observacoes_fts) LIMIT ${LIMITE_SQL}`
      )
      .all(query, ...(lista || []))
      .filter((l) => l.bm25 <= limiar);
    const candidatas = linhas.filter((l) => !jaServidos.has(l.id));
    const atual = String(projetoAtual).toLowerCase();
    candidatas.sort((a, b) =>
      (a.bm25 - b.bm25) ||
      ((String(b.projeto).toLowerCase() === atual) - (String(a.projeto).toLowerCase() === atual)) ||
      (a.id - b.id));
    return candidatas.slice(0, max).map((l) => ({
      id: l.id, projeto: l.projeto, conteudo: l.conteudo, criada_em: l.criada_em, bm25: l.bm25,
    }));
  } catch (e) {
    return [];
  }
}

// Devolve o bloco e os ids das linhas que de fato entraram nele, na ordem, parando no
// primeiro estouro do teto. Quem grava "ja servido" usa `ids`, nao as candidatas (#436, D5).
function montarBlocoAssuntoComIds(linhas) {
  if (!Array.isArray(linhas) || linhas.length === 0) return { bloco: '', ids: [] };
  let bloco = CABECALHO + MOLDURA_MEMORIA;
  const ids = [];
  const linhaFora = (n) => `\n(+${n} memória(s) do assunto fora do teto — node scripts/memoria.cjs buscar --texto "<termo>")`;
  const reserva = Buffer.byteLength(linhaFora(linhas.length), 'utf8');
  for (const l of linhas) {
    const proxima = bloco + '\n' + formatarObservacao(l, null, 300);
    const resto = linhas.length - ids.length - 1;
    if (Buffer.byteLength(proxima, 'utf8') + (resto > 0 ? reserva : 0) > TETO_BYTES) break;
    bloco = proxima;
    ids.push(l.id);
  }
  const fora = linhas.length - ids.length;
  if (fora > 0) bloco += linhaFora(fora);
  return ids.length > 0 ? { bloco, ids } : { bloco: '', ids: [] };
}

function montarBlocoAssunto(linhas) {
  return montarBlocoAssuntoComIds(linhas).bloco;
}

module.exports = {
  LIMIAR_BM25, TETO_DF_FRACAO, MAX_ASSUNTO, PALAVRAS_DE_BRIEFING, limparBriefing,
  construirQueryAssunto, buscarPorAssunto, projetosPermitidos, montarBlocoAssunto, montarBlocoAssuntoComIds,
};
