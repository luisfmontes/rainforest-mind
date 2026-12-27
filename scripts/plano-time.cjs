#!/usr/bin/env node
// @categoria: sensor
/**
 * Plano do time: gera o `<slug>-plan.md` a partir do plano de máquina e confere se
 * alguém o editou à mão (D10 do design 2026-12-26-rainforest-conduz-protheus).
 *
 * Por que existe: dois planos escritos à mão divergem. O plano de máquina
 * (`docs/rainforest/planos/<slug>.md`) é a fonte; o `-plan.md` que o time versiona
 * sai dele, sempre igual para a mesma entrada.
 *
 * Uso:
 *   node scripts/plano-time.cjs gerar    --slug <slug> [--raiz <dir>] [--sobrescrever]
 *   node scripts/plano-time.cjs conferir --slug <slug> [--raiz <dir>]
 *
 * Exit: 0 feito, 1 uso errado, 2 recusa por regra, 3 falta algo no ambiente.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { caminhoDoc, conducaoDoEstado, destinoDentro } = require(path.join(__dirname, '..', 'hooks', 'lib', 'pastas-docs.cjs'));
const { extrairTarefas, lerMarkdown, mascaraDeCerca } = require(path.join(__dirname, 'conferir-fluxo.cjs'));
const { parseDependencias, ErroCamadas } = require(path.join(__dirname, 'lib', 'camadas.cjs'));

const USO = 'uso: plano-time.cjs gerar|conferir --slug <slug> [--raiz <dir>] [--sobrescrever]';
const SEPARADOR_PROVA = ' \u2014 provado por';
// Campos de topo de uma tarefa: fecham o critério de várias linhas.
const CAMPO_DE_TAREFA = /^(atende|arquivos|depende de|paralela|prova|prova-na-base|mutacao|busca|desfecho|afrouxa|motivo|pronto quando):/;

// Gates de qualidade do time. Os marcados com `advpl` só valem quando há arquivo de
// extensão exclusiva nos `arquivos:` do plano.
const QUALIDADE = [
  { advpl: true, tarefa: 'Lint', executor: 'máquina', criterio: '`advpls appre` sai 0 nos fontes' },
  { advpl: true, tarefa: 'Revisão do código ADVPL', executor: 'agente de revisão do plugin', criterio: 'parecer sem pendência' },
  { advpl: true, tarefa: 'Compilação', executor: 'máquina', criterio: '`advpls cli` sai 0 e o log foi lido' },
  { tarefa: 'Revisão contra o design', executor: 'revisor', criterio: 'veredito ok' },
  { tarefa: 'Deploy no ambiente de teste', executor: 'máquina', criterio: 'artefato conferido no ambiente' },
  { tarefa: 'Teste de ponta a ponta com prints', executor: 'máquina', criterio: 'nenhum passo sem print' },
  { tarefa: 'Conferência final', executor: 'dev', criterio: 'aprovado por quem pediu' },
];

function recusa(msg) {
  const e = new Error(msg);
  e.recusa = true;
  return e;
}

function ambiente(msg) {
  const e = new Error(msg);
  e.ambiente = true;
  return e;
}

function raizPadrao(raiz) {
  return raiz || process.env.RFM_ESTADO_ROOT || process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

function executar(fn) {
  try {
    return fn();
  } catch (e) {
    if (e.recusa) return { status: 2, mensagem: `recusado: ${e.message}` };
    if (e.ambiente) return { status: 3, mensagem: `ambiente: ${e.message}` };
    throw e;
  }
}

// Guarda do `-plan.md`: o registro de condução do slug guarda o sha256 do último texto gerado
// (`plano_gerado`). Edição do time, commitada ou não, tem hash diferente e o gerar recusa. Só
// regrava por cima quando o disco ainda é o último gerado (plano de máquina mudou) ou com
// --sobrescrever.
function sha256(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

function caminhoRegistro(raiz, slug) {
  return destinoDentro(raiz, path.join('docs', 'rainforest', 'conducao', `${slug}.json`));
}

// Registro ausente: objeto vazio. Ilegível ou que não é objeto: recusa, e nada é tocado.
function lerRegistro(arq) {
  if (!fs.existsSync(arq)) return {};
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(arq, 'utf8'));
  } catch {
    throw recusa(`${arq} nao e JSON valido: nada gravado`);
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw recusa(`${arq} nao e objeto: nada gravado`);
  return obj;
}

// Grava por temporário ao lado e troca por renomeação: o arquivo nunca fica pela metade.
function gravarAtomico(arq, conteudo) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, conteudo, 'utf8');
  try {
    fs.renameSync(tmp, arq);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// Guarda o hash do gerado no registro, preservando os outros campos.
function gravarHashGerado(raiz, slug, hash) {
  const arq = caminhoRegistro(raiz, slug);
  const obj = { ...lerRegistro(arq), plano_gerado: hash };
  gravarAtomico(arq, JSON.stringify(obj, null, 2) + '\n');
}

function valorEntreCrases(valor) {
  const m = valor.match(/`([^`]+)`/);
  return m ? m[1] : valor.trim();
}

// Título e campos do cabeçalho: só antes do primeiro `##` e fora de cerca de código.
function lerCabecalho(linhas, cerca) {
  const campos = {};
  let titulo = null;
  for (let i = 0; i < linhas.length; i++) {
    if (cerca[i]) continue;
    const l = linhas[i];
    if (l.startsWith('##')) break;
    if (titulo === null && /^# /.test(l)) {
      titulo = l.slice(2).trim();
      continue;
    }
    const m = l.match(/^(Design|Módulo|Regressão):\s*(.*)$/);
    if (m && !(m[1] in campos)) campos[m[1]] = m[2].trim();
  }
  return { titulo, campos };
}

// Critério de `pronto quando:` por número de tarefa. Vai até cabeçalho de verdade (`#` a `######`
// seguido de espaço, fora de cerca) ou campo de topo; linha em branco, `#123`, lista e bloco de
// código entram no critério. As linhas vazias saem (filter) e várias linhas viram uma, e o trecho
// ` — provado por` sai.
function extrairProntos(linhas, cerca) {
  const prontos = new Map();
  let tarefa = null;
  for (let i = 0; i < linhas.length; i++) {
    if (cerca[i]) continue;
    const l = linhas[i];
    const cabeca = l.match(/^### (\d+)\. /);
    if (cabeca) {
      tarefa = parseInt(cabeca[1], 10);
      continue;
    }
    if (l.startsWith('##')) {
      tarefa = null;
      continue;
    }
    if (tarefa === null || !l.startsWith('pronto quando:')) continue;
    const partes = [l.slice('pronto quando:'.length).trim()];
    for (let j = i + 1; j < linhas.length; j++) {
      if (!cerca[j] && (/^#{1,6}\s/.test(linhas[j]) || CAMPO_DE_TAREFA.test(linhas[j]))) break;
      partes.push(linhas[j].trim());
    }
    prontos.set(tarefa, partes.filter(Boolean).join(' ').split(SEPARADOR_PROVA)[0].trim());
  }
  return prontos;
}

function dependenciasDe(t, indice) {
  let nums;
  try {
    nums = parseDependencias(t.dependeDe);
  } catch (e) {
    if (e instanceof ErroCamadas) throw recusa(`tarefa ${t.numero}: ${e.message}`);
    throw e;
  }
  if (nums.length === 0) return 'nenhuma';
  return nums.map((n) => {
    if (!indice.has(n)) throw recusa(`tarefa ${t.numero} depende da tarefa ${n}, que nao existe no plano`);
    return `T${indice.get(n)}`;
  }).join(', ');
}

function montarTexto(conteudo, slug, conducao) {
  const linhas = conteudo.split('\n');
  const cerca = mascaraDeCerca(linhas);
  const { titulo, campos } = lerCabecalho(linhas, cerca);
  if (!titulo) throw recusa('o plano de maquina nao tem o titulo "# ..." antes do primeiro "##"');
  for (const campo of ['Design', 'Módulo', 'Regressão']) {
    if (!campos[campo]) throw recusa(`o plano de maquina nao tem a linha "${campo}:" antes do primeiro "##"`);
  }
  const data = slug.match(/^(\d{4}-\d{2}-\d{2})-/);
  if (!data) throw recusa(`o slug ${slug} nao comeca pela data AAAA-MM-DD-, e a data do plano sai dele`);

  const tarefas = extrairTarefas(conteudo);
  if (tarefas.length === 0) throw recusa('o plano de maquina nao tem tarefas "### <n>. ..."');
  const prontos = extrairProntos(linhas, cerca);
  const indice = new Map(tarefas.map((t, i) => [t.numero, i]));
  const exclusivas = new Set(conducao.extensoes_exclusivas.map((x) => String(x).toLowerCase()));
  const temAdvpl = tarefas.some((t) => t.arquivos.some((a) => exclusivas.has(path.posix.extname(a).toLowerCase())));

  const blocos = [];
  for (let i = 0; i < tarefas.length; i++) {
    const t = tarefas[i];
    const pronto = prontos.get(t.numero);
    if (!pronto) throw recusa(`tarefa ${t.numero} sem "pronto quando:"`);
    const fontes = t.arquivos.filter((a) => !a.startsWith('docs/rainforest/'));
    blocos.push(
      `### T${i} \u2014 ${t.nome}`,
      '',
      `- **Fontes:** ${fontes.length ? fontes.map((a) => `\`${a}\``).join(', ') : 'nenhum'}`,
      `- **Depende de:** ${dependenciasDe(t, indice)}`,
      `- **Pronto quando:** ${pronto}`,
      '',
    );
  }

  const quais = QUALIDADE.filter((q) => !q.advpl || temAdvpl);
  const linhasQualidade = quais.map((q, k) => {
    const n = tarefas.length + k;
    const anterior = `T${n - 1}`;
    return `| T${n} | ${q.tarefa} | ${q.executor} | ${anterior} | ${q.criterio} |`;
  });

  return [
    `# ${titulo}`,
    '',
    `**Design:** \`${path.posix.basename(valorEntreCrases(campos.Design))}\``,
    `**Módulo:** ${campos['Módulo']}`,
    `**Data:** ${data[1]}`,
    `**Regressão:** ${campos['Regressão']}`,
    `**Branch:** \`${conducao.branch}\``,
    '',
    '## Tasks de Implementação',
    '',
    ...blocos,
    '## Tasks de Qualidade e Deploy',
    '',
    '| # | Task | Executor | Bloqueada por | Critério |',
    '|---|---|---|---|---|',
    ...linhasQualidade,
  ].join('\n') + '\n';
}

// Estado conduzido + plano de máquina lido: o alvo e o texto gerado.
function montarPara(raiz, slug) {
  const conducao = conducaoDoEstado(raiz, slug);
  if (!conducao) throw recusa(`o fluxo ${slug} nao e conduzido: sem estado conduzido nao ha plano do time`);
  if (typeof conducao.branch !== 'string' || !conducao.branch) throw recusa(`conducao do estado ${slug} sem branch`);
  if (!Array.isArray(conducao.extensoes_exclusivas)) throw recusa(`conducao do estado ${slug} sem extensoes_exclusivas (lista)`);
  const alvo = caminhoDoc('plano-time', slug, { raiz });
  const maquina = caminhoDoc('planos', slug, { raiz });
  const arquivoMaquina = path.join(raiz, maquina);
  if (!fs.existsSync(arquivoMaquina)) throw ambiente(`plano de maquina ausente: ${maquina}`);
  return { alvo, texto: montarTexto(lerMarkdown(arquivoMaquina), slug, conducao) };
}

function primeiraDiferenca(alvo, atual, gerado) {
  const a = atual.split('\n');
  const g = gerado.split('\n');
  let i = 0;
  while (i < a.length && i < g.length && a[i] === g[i]) i++;
  const esperada = i < g.length ? g[i] : '(fim do arquivo)';
  const encontrada = i < a.length ? a[i] : '(fim do arquivo)';
  return `${alvo} foi editado fora do gerador: primeira linha diferente e a ${i + 1}; esperada: "${esperada}"; encontrada: "${encontrada}". Leve a mudanca ao plano de maquina e rode gerar.`;
}

function gerar({ slug, raiz, sobrescrever = false } = {}) {
  return executar(() => {
    const r = raizPadrao(raiz);
    const { alvo, texto } = montarPara(r, slug);
    const arquivo = destinoDentro(r, alvo);
    const hash = sha256(texto);
    const reg = lerRegistro(caminhoRegistro(r, slug));
    if (fs.existsSync(arquivo)) {
      const atual = lerMarkdown(arquivo);
      if (atual === texto) {
        if (reg.plano_gerado !== hash) gravarHashGerado(r, slug, hash);
        return { status: 0, mensagem: `ok: ${alvo} ja esta igual ao gerado; nada regravado` };
      }
      // Só o disco que ainda é o último gerado (hash registrado) pode ser regravado sem --sobrescrever.
      if (!sobrescrever && sha256(atual) !== reg.plano_gerado) {
        throw recusa(`${alvo} foi editado fora do gerador (o conteudo nao e o ultimo gerado, ou nao ha registro dele): nada regravado. Leve a mudanca ao plano de maquina e rode gerar; se a edicao do time deve ser descartada, use --sobrescrever.`);
      }
    }
    gravarAtomico(arquivo, texto);
    gravarHashGerado(r, slug, hash);
    return { status: 0, mensagem: `gravado: ${alvo}` };
  });
}

function conferir({ slug, raiz } = {}) {
  return executar(() => {
    const r = raizPadrao(raiz);
    const { alvo, texto: gerado } = montarPara(r, slug);
    const arquivo = path.join(r, alvo);
    if (!fs.existsSync(arquivo)) {
      throw recusa(`${alvo} ausente: rode node scripts/plano-time.cjs gerar --slug ${slug}`);
    }
    const atual = lerMarkdown(arquivo);
    const divergente = (arq) => {
      throw recusa(primeiraDiferenca(arq, atual, gerado));
    };
    if (atual !== gerado) divergente(alvo);
    return { status: 0, mensagem: `ok: ${alvo} igual ao gerado do plano de maquina` };
  });
}

function arg(args, nome) {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}

function main(args) {
  const comando = args[0];
  if (comando !== 'gerar' && comando !== 'conferir') {
    console.error(USO);
    return 1;
  }
  const slug = arg(args, 'slug');
  if (!slug) {
    console.error(`erro: falta --slug\n${USO}`);
    return 1;
  }
  const raiz = arg(args, 'raiz') || undefined;
  const r = comando === 'gerar'
    ? gerar({ slug, raiz, sobrescrever: args.includes('--sobrescrever') })
    : conferir({ slug, raiz });
  (r.status === 0 ? console.log : console.error)(r.mensagem);
  return r.status;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { gerar, conferir };
