#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse de Bash — barra `gh issue create` cujo corpo cita código que a
 * branch em curso já muda.
 * Protege contra: Issue de defeito de arquivo que o PR em curso já toca (erro do
 * trabalho em curso se corrige na branch, sem Issue)
 * Não protege contra: Issue que cita só arquivo fora do diff; corpo ilegível
 * (variável, `$(...)`, crase em aspa dupla, `--body-file` ausente); `--repo` de
 * outro repositório
 *
 * Design: docs/rainforest/design/2026-12-04-gates-comportamento.md (D1 e D2).
 *
 * - Só age no segmento cujo comando é `gh issue create` (primeiro token).
 * - Caminho de código citado: extensão .cjs .js .mjs .ts .sh .py .ps1 .prw .tlpp,
 *   relativo, fora de docs/, sem bateria (testa-*, test_*, *.test.*). Um `:linha`
 *   colado é removido antes de comparar.
 * - Diff da branch: merge-base(HEAD, origin/<padrão>)..HEAD, mais o que está
 *   modificado e rastreado e ainda não commitado.
 * - Arquivo cuja versão da branch já entrou em origin/<padrão> não conta (#862): o merge
 *   por squash cria um commit novo, e o diff da branch segue inteiro depois dele. PR revertido
 *   na padrão volta a contar.
 * - Liberação: uma linha `Fora deste PR: <motivo>` no corpo.
 *
 * Saídas 0 silenciosas (D2): branch padrão ou HEAD destacado; `--repo` que não é o
 * origin do cwd; fora de repositório git; corpo ilegível; gate desligado.
 * Saída de emergência: RAINFOREST_GATE_OFF=1.
 */

const fs = require('node:fs');
const path = require('node:path');
const { gitDeHook } = require('./lib/resolver-executavel.cjs');
const { tokensComAspas } = require('./lib/tokens-comando.cjs');
const { normalizarMsys } = require('./lib/cwd-efetivo.cjs');

const SEPARADORES = new Set(['&&', '||', ';', '|', '&']);
// Expansão de shell no texto: o gate não resolve, então o corpo é ilegível.
const RE_EXPANSAO = /\$\(|\$\{|\$[A-Za-z_]|`/;
// Caminho relativo com extensão de código; `:linha` opcional; borda na direita
// para não casar `hooks.json` como `.js` nem `x.cjs.bak`.
const RE_CAMINHO = /(?<![\w./-])(?:\.\/)?((?:[\w.-]+\/)*[\w.-]+\.(?:cjs|js|mjs|ts|sh|py|ps1|prw|tlpp))(?::\d+)?(?![\w-]|\.\w)/g;

function bloqueia(motivo) {
  process.stderr.write(motivo);
  process.exit(2);
}

function git(cwd, args) {
  return gitDeHook(cwd, args, { timeout: 5000 });
}

function linhas(texto) {
  return (texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function segmentos(toks) {
  const out = [];
  let atual = [];
  for (const t of toks) {
    if (SEPARADORES.has(t.v)) {
      out.push(atual);
      atual = [];
    } else {
      atual.push(t);
    }
  }
  out.push(atual);
  return out;
}

// Flags do `gh issue create` que importam aqui. O último corpo vence, como no gh.
function lerFlags(seg) {
  const r = { repo: null, corpo: null };
  for (let i = 0; i < seg.length; i += 1) {
    const t = seg[i].v;
    const eq = t.startsWith('--') ? t.indexOf('=') : -1;
    const chave = eq === -1 ? t : t.slice(0, eq);
    const colado = eq === -1 ? null : t.slice(eq + 1);
    const valor = () => (colado !== null ? { v: colado, aspa: seg[i].aspa, mista: seg[i].mista } : (i + 1 < seg.length ? seg[++i] : null));
    if (chave === '--repo' || chave === '-R') {
      const v = valor();
      r.repo = v ? v.v : null;
    } else if (chave === '--body' || chave === '-b') {
      r.corpo = { tipo: 'direto', tok: valor() };
    } else if (chave === '--body-file' || chave === '-F') {
      r.corpo = { tipo: 'arquivo', tok: valor() };
    }
  }
  return r;
}

function legivel(tok) {
  if (!tok) return false;
  if (tok.aspa === "'" && !tok.mista) return true;
  return !RE_EXPANSAO.test(tok.v);
}

// Texto do corpo, ou null quando não dá para ler com segurança.
function corpoLegivel(corpo, cwd) {
  if (!corpo) return null;
  if (corpo.tipo === 'direto') return legivel(corpo.tok) ? corpo.tok.v : null;
  if (!corpo.tok || corpo.tok.v === '-' || RE_EXPANSAO.test(corpo.tok.v) || !corpo.tok.v) return null;
  const p = normalizarMsys(corpo.tok.v);
  const abs = path.isAbsolute(p) ? p : path.join(cwd, p);
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function caminhosCitados(corpo) {
  const texto = corpo.replace(/\\/g, '/');
  const achados = new Set();
  for (const m of texto.matchAll(RE_CAMINHO)) {
    const c = m[1];
    if (c.startsWith('docs/')) continue;
    const base = path.posix.basename(c);
    if (/^testa-|^test_|\.test\./.test(base)) continue;
    achados.add(c);
  }
  return [...achados];
}

// `owner/repo` do URL do origin, ou null (caminho local, URL sem repo).
function slugDe(url) {
  const m = /[:/]([^/:\s]+\/[^/\s]+?)(?:\.git)?\/?\s*$/.exec((url || '').trim());
  return m ? m[1] : null;
}

// `<modo> <blob>` do arquivo na ref, '' quando ele não existe lá, null quando o git falha.
// O arquivo vem relativo à raiz do repositório, e a sessão pode estar numa subpasta.
function entradaEm(cwd, ref, arquivo) {
  const saida = git(cwd, ['ls-tree', '--full-tree', ref, '--', arquivo]);
  if (saida === null) return null;
  const m = /^(\d+) \w+ ([0-9a-f]+)\t/.exec(saida);
  return m ? `${m[1]} ${m[2]}` : '';
}

// A versão do arquivo no HEAD já entrou em origin/<padrão> depois da base? Olha o histórico, e
// não só a ponta: a padrão pode ter mudado o mesmo arquivo de novo depois do squash. Ponta igual
// à base é PR ainda fora, ou já revertido. Git que falha não prova nada, e o arquivo continua
// contando como mudança da branch.
function jaEntrouNaPadrao(cwd, base, padrao, arquivo) {
  const ponta = `origin/${padrao}`;
  const [naBase, naPonta, noHead] = [base, ponta, 'HEAD'].map((ref) => entradaEm(cwd, ref, arquivo));
  if (naBase === null || naPonta === null || noHead === null || naPonta === naBase) return false;
  const historico = git(cwd, ['log', '--first-parent', '-m', '--raw', '--no-abbrev', '--no-renames', '--format=', `${base}..${ponta}`, '--', `:(top)${arquivo}`]);
  // Linha do --raw: `:<modo antes> <modo depois> <blob antes> <blob depois> <status>\t<arquivo>`.
  return linhas(historico).some((l) => {
    const [, modo, , blob, status] = l.split(/\s+/);
    return (status === 'D' ? '' : `${modo} ${blob}`) === noHead;
  });
}

function mensagemRecusa(citadosNoDiff) {
  return (
    `BLOQUEADO pelo gate de Issue no PR do rainforest-mind.\n\n` +
    `Razão: o corpo da Issue cita código que esta branch já muda:\n` +
    citadosNoDiff.map((c) => `  - ${c}\n`).join('') +
    `Defeito de arquivo que o PR em curso já toca se corrige na branch, sem Issue.\n\n` +
    `O que fazer:\n` +
    `  1. Corrija na branch do PR em curso, e não abra a Issue.\n` +
    `  2. Se a Issue é de outro assunto, ponha no corpo uma linha: Fora deste PR: <motivo>\n` +
    `  3. Se o PR já foi mergeado, rode git fetch origin e tente de novo.\n` +
    `  4. Desliga o gate: node scripts/setup.cjs --desligar gate-issue-no-pr\n`
  );
}

// Devolve o texto do bloqueio, ou null para liberar o segmento.
function avaliar(seg, cwd) {
  const f = lerFlags(seg.slice(3));
  const corpo = corpoLegivel(f.corpo, cwd);
  if (corpo === null) return null;
  const citados = caminhosCitados(corpo);
  if (citados.length === 0) return null;

  if (f.repo !== null) {
    const origem = slugDe(git(cwd, ['remote', 'get-url', 'origin']));
    if (!origem || f.repo.toLowerCase() !== origem.toLowerCase()) return null;
  }

  const ramo = (git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']) || '').trim();
  if (!ramo) return null;
  const ref = (git(cwd, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD']) || '').trim();
  const padrao = ref ? ref.replace('refs/remotes/origin/', '') : 'main';
  if (ramo === padrao) return null;

  const base = (git(cwd, ['merge-base', 'HEAD', `origin/${padrao}`]) || '').trim();
  if (!base) {
    process.stderr.write(`[gate-issue-no-pr] AVISO: sem merge-base com origin/${padrao}; não avaliado\n`);
    return null;
  }
  if (/^Fora deste PR:[ \t]*\S/m.test(corpo)) return null;
  const daBranch = new Set(linhas(git(cwd, ['diff', '--name-only', base, 'HEAD'])));
  const sujos = git(cwd, ['diff', '--name-only', 'HEAD']);
  const semCommit = new Set(linhas(sujos));
  // Sem a lista de sujos não dá para dizer que o arquivo está igual ao que entrou.
  const citadosNoDiff = citados.filter((c) =>
    semCommit.has(c) || (daBranch.has(c) && (sujos === null || !jaEntrouNaPadrao(cwd, base, padrao, c))));
  return citadosNoDiff.length ? mensagemRecusa(citadosNoDiff) : null;
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    process.exit(0);
  }

  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);
  if (ev.tool_name !== 'Bash') process.exit(0);

  const comando = (ev.tool_input && ev.tool_input.command) || '';
  if (!/\bgh\b[\s\S]*\bissue\b[\s\S]*\bcreate\b/.test(comando)) process.exit(0);

  const cwd = ev.cwd || process.cwd();
  if (!require('./lib/config.cjs').ligado('gate-issue-no-pr', { projeto: cwd })) process.exit(0);

  const toks = tokensComAspas(comando, { contrabarra: true });
  for (const seg of segmentos(toks)) {
    if (seg.length < 3 || seg[0].v !== 'gh' || seg[1].v !== 'issue' || seg[2].v !== 'create') continue;
    const motivo = avaliar(seg, cwd);
    if (motivo) bloqueia(motivo);
  }
  process.exit(0);
}

if (require.main === module) main();
