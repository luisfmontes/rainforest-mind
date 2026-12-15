#!/usr/bin/env node
/**
 * Mede quantas vezes os gates recusam as quatro formas que o hook
 * hooks/forma-gates.cjs ensina, lendo os transcritos do Claude Code.
 *
 * Existe para comparar antes e depois da 2.32.0 com o mesmo instrumento
 * (docs/rainforest/design/2026-12-15-forma-aceita.md, D7).
 *
 * A taxa sai em dois pedaços: tentativas feitas antes de o transcrito ter visto a
 * recusa, e tentativas feitas depois. O aviso na abertura deve derrubar a primeira.
 *
 * A recusa se reconhece pela linha do motivo, nunca pela mensagem inteira: toda
 * recusa do gate de commit cita "72 colunas" na forma esperada, e um rascunho que
 * olhava a mensagem inteira contou 423 assuntos longos no lugar de 263.
 *
 * Só lê. Uso:
 *   node scripts/medir-recusas.cjs [--dias 30] [--raiz <pasta>] [--json]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const COMMIT = /\bgit\b[^|;&\n]*\bcommit\b/;
const FORMAS = {
  titulo: { tentativa: COMMIT, recusa: /^Motivo: assunto com \d+ colunas/m },
  stdin: { tentativa: COMMIT, recusa: /^Motivo: mensagem via `-F -`/m },
  merge: { tentativa: /\bgh pr merge\b/, recusa: /^Razão: (o 'gh pr merge' não está sozinho|há algo antes de 'gh pr merge')/m },
  'corpo-variavel': { tentativa: /\bgh (pr|issue) (create|edit|comment)\b/, recusa: /^Razão: --body-file contém uma variável/m },
};

function morre(msg) {
  console.error(`medir-recusas: ${msg}`);
  process.exit(1);
}

function lerArgs(argv) {
  const a = { dias: 30, raiz: path.join(os.homedir(), '.claude', 'projects'), json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') a.json = true;
    else if (argv[i] === '--dias') a.dias = Number(argv[++i]);
    else if (argv[i] === '--raiz') a.raiz = argv[++i];
    else morre(`argumento desconhecido: ${argv[i]}`);
  }
  if (!(a.dias > 0)) morre('--dias pede um número maior que zero');
  if (!a.raiz || !fs.existsSync(a.raiz)) morre(`pasta de transcritos não existe: ${a.raiz}`);
  return a;
}

function transcritos(dir, corte) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return transcritos(p, corte);
    return e.name.endsWith('.jsonl') && fs.statSync(p).mtimeMs >= corte ? [p] : [];
  });
}

const textoDe = (c) => (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('\n'));

function medir({ raiz, dias }) {
  const corte = Date.now() - dias * 864e5;
  const total = Object.fromEntries(Object.keys(FORMAS).map((f) => [f, {
    antes: { recusas: 0, tentativas: 0 }, depois: { recusas: 0, tentativas: 0 },
  }]));
  const contados = new Set(); // sessão retomada copia as linhas da anterior
  for (const arquivo of transcritos(raiz, corte)) {
    const comandos = new Map();
    const viu = new Set();
    for (const linha of fs.readFileSync(arquivo, 'utf8').split('\n')) {
      if (!linha.includes('"tool_use"') && !linha.includes('"tool_result"')) continue;
      let o;
      try { o = JSON.parse(linha); } catch { continue; }
      const conteudo = o.message && o.message.content;
      if (!(Date.parse(o.timestamp) >= corte) || !Array.isArray(conteudo)) continue;
      for (const b of conteudo) {
        if (b.type === 'tool_use') comandos.set(b.id, (b.input && b.input.command) || '');
        if (b.type !== 'tool_result' || contados.has(b.tool_use_id)) continue;
        const comando = comandos.get(b.tool_use_id);
        if (!comando) continue;
        contados.add(b.tool_use_id);
        const erro = b.is_error ? textoDe(b.content) : '';
        for (const [forma, { tentativa, recusa }] of Object.entries(FORMAS)) {
          if (!tentativa.test(comando)) continue;
          const t = total[forma][viu.has(forma) ? 'depois' : 'antes'];
          t.tentativas++;
          if (!erro.includes('BLOQUEADO pelo gate') || !recusa.test(erro)) continue;
          t.recusas++;
          viu.add(forma);
        }
      }
    }
  }
  return total;
}

const args = lerArgs(process.argv.slice(2));
const total = medir(args);
if (args.json) {
  console.log(JSON.stringify({ dias: args.dias, formas: total }));
} else {
  const taxa = ({ recusas, tentativas }) =>
    `${recusas}/${tentativas}${tentativas ? ` (${((100 * recusas) / tentativas).toFixed(1)}%)` : ''}`;
  console.log(`Recusas por forma, últimos ${args.dias} dias (antes | depois de o transcrito ter visto a recusa)`);
  for (const [forma, t] of Object.entries(total)) {
    console.log(`  ${forma.padEnd(15)} ${taxa(t.antes).padEnd(20)} | ${taxa(t.depois)}`);
  }
}
