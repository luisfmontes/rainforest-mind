#!/usr/bin/env node
// dados-batedor-repos.js — apura a ANCORA da ronda do batedor: os problemas vivos.
//
// O batedor nao sai olhando repositorio bonito. Ele sai procurando solucao para
// problema que o usuario tem AGORA — e a lista de problemas sai daqui, apurada por
// script, nao pela lembranca do agente (regra do _comum.md: conte pelo campo).
//
// Fontes, em ordem de prioridade:
//   1. ideias.jsonl — plantadas (ideia) e observacoes da regra 13 ainda abertas
//   2. relatorios/*.md do plugin e relatorios-repos/*.md da raiz de dados (D4) — propostas com destino executavel ainda NAO cumprido
//   3. vigias/ERROS.md — falhas de vigia nas ultimas 24h
//
// Uso: node vigias/dados-batedor-repos.js [--json]
'use strict';
const fs = require('fs');
const path = require('path');
const { resolverRaiz } = require('../hooks/lib/raiz.cjs');
const { falhasRecorrentes, formatar } = require('../scripts/lib/impressao-falha.cjs');

// PLUGIN e ROOT nao sao a mesma coisa, e a `fila-de-repos.jsonl` foi o caso que
// obrigou a separar aqui — o `run-vigia.ps1` ja separa desde 2026-08-11
// ("O PLUGIN e sempre a pasta acima deste script, mesmo quando $root aponta para
// a pasta de DADOS").
//
// `ideias.jsonl` e DADO do usuario e mora em RFM_ROOT (`~/.rainforest`). A fila,
// os relatorios e o `vigias/ERROS.md` sao CONTEUDO DO REPOSITORIO e moram ao lado
// deste script. Ler os dois grupos da mesma raiz quebra sempre um dos dois:
//
//   medido em 2026-08-25, com a fila recem-criada e uma entrada dentro dela:
//     RFM_ROOT=~/.rainforest  -> procura em ~/.rainforest/vigias/  -> nao existe
//     sem RFM_ROOT            -> ROOT cravado no repo PRINCIPAL    -> worktree invisivel
//   nas duas, "0 utilizavel(is), 0 recusada(s)" com o arquivo em disco ao lado.
//
// O caminho cravado tambem e o que faz teste de worktree mentir: a bateria passa
// com RFM_ROOT apontando para a caixa de areia, e producao le outro lugar.
const PLUGIN = path.resolve(__dirname, '..');

// A raiz de DADOS (onde mora ideias.jsonl) sai de resolverRaiz(), nao de um
// literal. A cadeia de 4 niveis cobre RFM_ROOT > projeto > usuario > plugin.
//
// Historico do defeito (issue #110):
//
//   Anterior a 2026-08-11: literal `'C:\Projetos\rainforest-mind'` e nao havia
//   separacao entre raiz de dados e raiz do plugin.
//
//   2026-08-25: reescrita do arquivo perdeu as barras escapadas. Em JS, `\P`
//   nao e escape (some), e `\r` e escape (vira CR). O resultado foi
//   `C:Projetos<CR>ainforest-mind`, fs.readFileSync lancou, o `catch {}`
//   devolvia [], e a ancora inteira da ronda morria com exit 0 — silencio
//   total, nenhum sinal de erro. Problema: nem literal aqui nem resolvedor
//   que cala quando falha. Se raiz nao resolver (null), o script tinha o
//   mesmo modo de falha (zero calado, exit 0).
//
//   Conserto: usar resolvedor canonico (hooks/lib/raiz.cjs) e guardar quando
//   raiz nao resolve — aviso em stderr, IDEIAS/OBSERVACOES marcadas como
//   indisponivel na saida, nunca como zero de verdade. Zero real so quando
//   conseguiu ler e realmente nao ha ideias abertas.
const resolved = resolverRaiz({ plugin: PLUGIN });
const RAIZ_DADOS = resolved.raiz;

if (!RAIZ_DADOS) {
  // Sem dados, a ancora da ronda esta invalida. Avisar antes da saida de dados.
  console.error(`[${new Date().toISOString()}] raiz de dados nao resolveu (RFM_ROOT, <projeto>/.rainforest, ~/.rainforest, plugin) — IDEIAS e OBSERVACOES indisponíveis nesta execucao`);
}


/** Lê arquivo da raiz de DADOS (ideias.jsonl, FOCO.md). */
function lerLinhasDados(rel) {
  if (!RAIZ_DADOS) return [];
  try { return fs.readFileSync(path.join(RAIZ_DADOS, rel), 'utf8').split(/\r?\n/); }
  catch { return []; }
}

/** Lê arquivo do PLUGIN — para conteudo versionado do repo. */
function lerLinhasDoPlugin(rel) {
  try { return fs.readFileSync(path.join(PLUGIN, rel), 'utf8').split(/\r?\n/); }
  catch { return []; }
}
const TETO_REPOS = 3;   // teto de repos por ronda; o excedente vai declarado

function ideiasAbertas() {
  const out = { ideias: [], observacoes: [] };
  for (const linha of lerLinhasDados('ideias.jsonl')) {
    if (!linha.trim()) continue;
    let d;
    try { d = JSON.parse(linha); } catch { continue; }
    if (d.status !== 'plantada' && d.status !== 'em-colheita') continue;
    const item = {
      id: d.id,
      titulo: d.titulo,
      projeto: String(d.projeto || 'solta').replace(/[\r\n\t]+/g, ' '),
      dias: d.plantada_em
        ? Math.floor((Date.now() - Date.parse(d.plantada_em)) / 86400000)
        : null,
    };
    (d.tipo === 'observacao' ? out.observacoes : out.ideias).push(item);
  }
  return out;
}

// Proposta de relatorio que ainda nao tem destino cumprido. Heuristica honesta:
// pega o titulo da proposta e o destino que ela nomeia; quem julga se foi
// cumprido e o batedor, lendo o destino. O script NAO decide isso — decidir aqui
// seria inventar veredito a partir de regex.
//
// relatorios/ do plugin e conteudo versionado do repositorio, ancorado no PLUGIN.
// relatorios-repos/ mora na raiz de dados (D4): e onde o batedor grava a avaliacao de repo.
function propostasDeRelatorio() {
  const dirs = [path.join(PLUGIN, 'relatorios'), path.join(RAIZ_DADOS || PLUGIN, 'relatorios-repos')];
  const arquivos = [];
  for (const dir of dirs) {
    let nomes = [];
    try { nomes = fs.readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { nomes = []; }
    for (const f of nomes) arquivos.push({ dir, f });
  }
  const props = [];
  for (const { dir, f } of arquivos.sort((a, b) => (a.f < b.f ? 1 : a.f > b.f ? -1 : 0)).slice(0, 4)) {   // so os 4 mais recentes
    const texto = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of texto.matchAll(/^\*\*(P\d+)\s*[—-]\s*(.+?)\*\*/gm)) {
      props.push({ relatorio: f.replace(/\.md$/, ''), tag: m[1], titulo: m[2].trim() });
    }
  }
  return props;
}

function errosRecentes() {
  const limite = Date.now() - 24 * 3600 * 1000;
  return lerLinhasDoPlugin('vigias/ERROS.md')
    .filter((l) => l.startsWith('- '))
    .filter((l) => {
      const m = l.match(/^- (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
      return m && Date.parse(`${m[1]}T${m[2]}:00`) >= limite;
    });
}

const TRILHAS_VALIDAS = ['instalar', 'enxertar', 'ler'];

// Fila de repos do batedor (D4 do design 2026-08-25): candidato + ancora +
// trilha DECLARADOS antes da busca (D1) — a trilha escolhida depois de ver o
// candidato e a trilha em que ele passa.
//
// Entrada SEM trilha, ou com trilha fora do vocabulario fechado (instalar |
// enxertar | ler), RECUSA aquele candidato, nomeando o que falta (D5). Nunca
// assume 'instalar' por omissao: o default natural seria esse, que e a regua
// de hoje, e assumi-lo devolveria o desenho ao ponto de partida EM SILENCIO —
// justamente para as entradas que ninguem revisou. Recusa e por ENTRADA: os
// outros candidatos da fila seguem normalmente.
function filaDeRepos() {
  const utilizaveis = [];
  const recusados = [];
  lerLinhasDoPlugin('vigias/fila-de-repos.jsonl').forEach((linhaBruta, i) => {
    if (!linhaBruta.trim()) return;
    const numero = i + 1;
    let d;
    try {
      d = JSON.parse(linhaBruta);
    } catch (e) {
      recusados.push({ candidato: `(linha ${numero})`, motivo: `JSON invalido na linha ${numero}: ${e.message}` });
      return;
    }
    const candidato = (d && d.candidato) ? String(d.candidato) : `(linha ${numero} sem campo "candidato")`;
    let trilha = d ? d.trilha : undefined;
    if (trilha === undefined || trilha === null || trilha === '') {
      recusados.push({ candidato, motivo: 'falta o campo "trilha" nesta entrada' });
      return;
    }
    if (!TRILHAS_VALIDAS.includes(trilha)) {
      recusados.push({ candidato, motivo: `trilha "${trilha}" fora do vocabulario fechado da fila` });
      return;
    }
    utilizaveis.push({
      candidato,
      ancora: (d && d.ancora) || null,
      trilha,
      plantada_em: (d && d.plantada_em) || null,
    });
  });
  return { utilizaveis, recusados };
}

const dados = {
  gerado_para: 'batedor',
  teto_repos: TETO_REPOS,
  ...ideiasAbertas(),
  propostas: propostasDeRelatorio(),
  erros_24h: errosRecentes(),
  falhas_recorrentes: falhasRecorrentes(),
  fila_de_repos: filaDeRepos(),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(dados, null, 2));
} else {
  const { ideias, observacoes, propostas, erros_24h, falhas_recorrentes, fila_de_repos } = dados;
  console.log(`teto de repos nesta ronda: ${TETO_REPOS}`);
  if (RAIZ_DADOS) {
    console.log(`\nIDEIAS ABERTAS (${ideias.length}) — ancora principal`);
    ideias.forEach((i) => console.log(`  [${i.dias ?? '?'}d] ${i.titulo}\n        ${i.id} · ${i.projeto}`));
    console.log(`\nOBSERVACOES DA REGRA 13 ABERTAS (${observacoes.length})`);
    observacoes.forEach((o) => console.log(`  [${o.dias ?? '?'}d] ${o.titulo}\n        ${o.id}`));
  } else {
    console.log(`\nIDEIAS ABERTAS (indisponível — raiz de dados nao resolveu)`);
    console.log(`\nOBSERVACOES DA REGRA 13 ABERTAS (indisponível — raiz de dados nao resolveu)`);
  }
  console.log(`\nPROPOSTAS NOS 4 RELATORIOS MAIS RECENTES (${propostas.length})`);
  propostas.forEach((p) => console.log(`  ${p.tag} ${p.titulo}\n        ${p.relatorio}`));
  console.log(`\nERROS DE VIGIA NAS ULTIMAS 24H (${erros_24h.length})`);
  erros_24h.forEach((e) => console.log(`  ${e}`));
  console.log(`\nFALHAS RECORRENTES (30 DIAS) (${falhas_recorrentes.length})`);
  falhas_recorrentes.forEach((r) => console.log(`  ${formatar(r)}`));
  console.log(`\nFILA DE REPOS — ${fila_de_repos.utilizaveis.length} utilizavel(is), ${fila_de_repos.recusados.length} recusada(s)`);
  fila_de_repos.utilizaveis.forEach((c) => console.log(`  [${c.trilha}] ${c.candidato}\n        ancora: ${c.ancora ?? '(sem ancora)'}`));
  fila_de_repos.recusados.forEach((r) => console.log(`  RECUSADO ${r.candidato}: ${r.motivo}`));
}
