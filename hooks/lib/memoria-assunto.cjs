'use strict';
/**
 * Memória por assunto (design 2026-10-08, D3/D4/D6): dado o texto de um pedido,
 * acha no FTS as memórias de QUALQUER projeto que tratam do mesmo assunto e
 * monta o bloco injetável. Sem I/O além da conexão recebida; nunca lança.
 */
const path = require('path');
const { filtroVivas } = require(path.join(__dirname, '..', '..', 'scripts', 'memoria.cjs'));
const { formatarObservacao, MOLDURA_MEMORIA } = require('./memoria-sessao.cjs');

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
// processo, não de assunto), e por isso saem junto com dígitos e tokens curtos.
const PALAVRAS_DE_BRIEFING = new Set([
  'rode', 'rodar', 'cole', 'colada', 'colado', 'destrutivo', 'edite', 'commite', 'toque', 'evite',
  'faça', 'severidade', 'veredito', 'alta', 'media', 'média', 'baixa', 'achados', 'literal', 'briefing',
]);

// Texto do briefing sem o que não é assunto: tokens com dígito (hash, linha, versão), tokens com
// menos de 3 caracteres e as PALAVRAS_DE_BRIEFING. Devolve tokens separados por espaço.
function limparBriefing(texto) {
  const brutos = String(texto || '').match(/[\p{L}\p{N}]+/gu) || [];
  return brutos
    .filter((t) => !/\p{N}/u.test(t) && t.length >= 3 && !PALAVRAS_DE_BRIEFING.has(t.toLowerCase()))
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

function buscarPorAssunto(conexao, texto, { projetoAtual, jaServidos = new Set(), max = 3, limiar = LIMIAR_BM25 } = {}) {
  try {
    const query = construirQueryAssunto(conexao, texto);
    if (!query) return [];
    const linhas = conexao
      .prepare(
        `SELECT o.id, o.projeto, o.conteudo, o.criada_em, bm25(observacoes_fts) AS bm25
         FROM observacoes_fts JOIN observacoes o ON o.id = observacoes_fts.rowid
         WHERE observacoes_fts MATCH ? AND o.consolidada_em IS NULL ${filtroVivas('o.')}
         ORDER BY bm25(observacoes_fts) LIMIT ${LIMITE_SQL}`
      )
      .all(query)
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
  construirQueryAssunto, buscarPorAssunto, montarBlocoAssunto, montarBlocoAssuntoComIds,
};
