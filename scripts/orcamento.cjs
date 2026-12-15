#!/usr/bin/env node
/**
 * Orcamento — mede o custo do rainforest-mind em BYTES e acusa quando estoura
 * os tetos.
 *
 * Fontes medidas:
 * 1. Saída do hook foco-session-start.cjs — campo additionalContext do JSON
 * 2. Descriptions dos skills (skills dir)
 * 3. Descriptions dos commands (commands dir)
 * 4. Descriptions dos agentes (agents dir)
 *
 * Tetos:
 * - Hook sozinho: ORCAMENTO_BYTES de hooks/lib/contexto-sessao.cjs
 * - Agregado (todas as fontes somadas): 15600 B
 * - --teto <n> sobrescreve o teto agregado
 *
 * Saída: uma linha por fonte medida, uma linha de total, e — quando estoura —
 * uma linha por teto excedido.
 *
 * Exit: 0 dentro dos tetos, 1 quando estoura qualquer um.
 *
 * Modo --agregado: mede o teto AGREGADO real do SessionStart inteiro — os
 * nove comandos declarados em hooks/hooks.json (foco, memória, marca de
 * memória, transferência do Codex, observador, manutenção da memória, idioma,
 * aviso de conta, forma aceita pelos gates), executados de fato via
 * scripts/exporta-hooks-sessao-start.cjs (reaproveitado, nunca duplicado).
 * Soma os bytes de additionalContext de cada um (hook que não emite
 * additionalContext contribui 0, isso é esperado) e compara com a soma dos
 * tetos já declarados nas libs: ORCAMENTO_BYTES (hooks/lib/contexto-sessao.cjs)
 * + MEMORIA_MAX_BYTES (hooks/lib/memoria-sessao.cjs), cada um lido por regex,
 * nunca somado como literal. Não grava arquivo nenhum — só responde "estourou
 * agora?". Exit 0 dentro do teto, 1 fora.
 *
 * Modo --agregado --destino mod: mede a abertura do mod. Executa os MESMOS comandos
 * pelo MESMO executarHooksSessionStart, passando `--destino mod` so aos dois
 * geradores da abertura (foco e memoria), soma os additionalContext e compara com
 * orcamentoTotalBytes de hooks/abertura-mod.json (lido por carregar(), que ja recusa
 * config incoerente). Imprime
 * `SessionStart mod (additionalContext agregado): <N> B / teto <total> B`; exit 1 so
 * quando o MEDIDO passa do total (a linha `process.exit(avaliacaoMod...)` decide).
 * Outro valor de --destino: erro, exit 1.
 *
 * RFM_ABERTURA_MOD_JSON: caminho de outra config do mod, so para o orcamento (teste do
 * caminho de estouro). Os hooks seguem lendo a config do plugin; a copia precisa ser
 * coerente (carregar() recusa partes != total), entao o estouro de teste e "partes
 * coerentes com o total, mas o MEDIDO acima dele".
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { avaliarFolga } = require('../hooks/lib/folga.cjs');

const LOCAL = path.resolve(__dirname, '..');

const bytes = (s) => Buffer.byteLength(s, 'utf8');

function morrer(msg) {
  console.error(`erro: ${msg}`);
  process.exit(1);
}

function valorDe(nome) {
  const i = process.argv.indexOf(`--${nome}`);
  return i === -1 ? null : process.argv[i + 1] || null;
}

/**
 * Extrai ORCAMENTO_BYTES de hooks/lib/contexto-sessao.cjs.
 * Nunca digita o literal — sempre lê de lá, para evitar divergência.
 */
function lerOrcamentoDaLib() {
  const caminhoLib = path.join(LOCAL, 'hooks', 'lib', 'contexto-sessao.cjs');
  const conteudo = fs.readFileSync(caminhoLib, 'utf8');
  const match = conteudo.match(/ORCAMENTO_BYTES:\s*(\d+)/);
  if (!match) {
    morrer('não consegui ler ORCAMENTO_BYTES de hooks/lib/contexto-sessao.cjs');
  }
  return Number(match[1]);
}

/**
 * Extrai MEMORIA_MAX_BYTES de hooks/lib/memoria-sessao.cjs.
 * Mesma prática de lerOrcamentoDaLib: nunca digita o literal, sempre lê de lá
 * — senão quem sobe o teto na lib teria de lembrar de subir aqui também, e é
 * exatamente essa divergência silenciosa que o modo --agregado existe para
 * não ter.
 */
function lerMemoriaMaxDaLib() {
  const caminhoLib = path.join(LOCAL, 'hooks', 'lib', 'memoria-sessao.cjs');
  const conteudo = fs.readFileSync(caminhoLib, 'utf8');
  const match = conteudo.match(/MEMORIA_MAX_BYTES:\s*(\d+)/);
  if (!match) {
    morrer('não consegui ler MEMORIA_MAX_BYTES de hooks/lib/memoria-sessao.cjs');
  }
  return Number(match[1]);
}

/**
 * Extrai bytes de additionalContext de uma saída de hook (string bruta de
 * stdout). Hook que não emite JSON, ou emite JSON sem additionalContext,
 * contribui 0 — não é erro, é o esperado (item 2 do briefing da Tarefa 2).
 */
function bytesAdditionalContext(stdout) {
  try {
    const json = JSON.parse(stdout);
    const additionalContext = json.hookSpecificOutput?.additionalContext || '';
    return bytes(additionalContext);
  } catch {
    return 0;
  }
}

/**
 * Modo --agregado: executa os comandos REAIS de SessionStart declarados em
 * hooks/hooks.json (via scripts/exporta-hooks-sessao-start.cjs, reaproveitado
 * — nunca uma lista digitada aqui), soma os additionalContext que eles
 * emitem, e compara com a soma dos tetos das libs. Não grava nada em disco.
 */
function modoAgregadoMod() {
  const { executarHooksSessionStart } = require('./exporta-hooks-sessao-start.cjs');
  const { carregar } = require('../hooks/lib/abertura-mod.cjs');
  let cfg;
  try {
    cfg = process.env.RFM_ABERTURA_MOD_JSON ? carregar(process.env.RFM_ABERTURA_MOD_JSON) : carregar();
  } catch (e) {
    morrer(e.message);
  }

  const { outputs } = executarHooksSessionStart(undefined, { argsAbertura: ['--destino', 'mod'] });
  let somaBytes = 0;
  for (const out of outputs) {
    somaBytes += bytesAdditionalContext(out.stdout);
  }

  const avaliacaoMod = avaliarFolga(somaBytes, cfg.total, {
    nome: 'SessionStart mod',
    banda: 0,
    alternativas: ['tirar elaboracao de abertura-mod.json', 'subir as partes e o total juntos']
  });

  console.log(`SessionStart mod (additionalContext agregado): ${somaBytes} B / teto ${cfg.total} B`);
  if (avaliacaoMod.mensagem) {
    console.error(avaliacaoMod.mensagem);
  }

  process.exit(avaliacaoMod.estado === 'estouro' ? 1 : 0);
}

function modoAgregado() {
  const destino = valorDe('destino');
  if (process.argv.includes('--destino') && destino !== 'mod') {
    morrer(`--destino ${JSON.stringify(destino)} desconhecido (so existe "mod")`);
  }
  if (destino === 'mod') return modoAgregadoMod();

  // Requerido aqui dentro, não no topo do arquivo: as seções 3 e 4 da bateria
  // (testa-orcamento.sh) copiam só orcamento.cjs + folga.cjs + uma
  // contexto-sessao.cjs fake para uma sandbox, sem o exportador nem
  // hooks/hooks.json. Um require no topo do arquivo quebraria essas duas
  // seções com MODULE_NOT_FOUND antes de imprimir qualquer coisa — mesmo elas
  // nunca chamando --agregado.
  const { executarHooksSessionStart } = require('./exporta-hooks-sessao-start.cjs');

  const tetoHook = lerOrcamentoDaLib();
  const tetoMemoria = lerMemoriaMaxDaLib();
  const tetoAgregadoReal = tetoHook + tetoMemoria;

  // Sem raiz explícita: os hooks herdam o ambiente tal como está, e é a
  // própria cadeia de hooks/lib/raiz.cjs que decide para onde olhar — igual
  // medirHook() já faz para o hook sozinho. Ver executarHooksSessionStart.
  const { outputs } = executarHooksSessionStart(undefined);

  let somaBytes = 0;
  for (const out of outputs) {
    somaBytes += bytesAdditionalContext(out.stdout);
  }

  const resultado = avaliarFolga(somaBytes, tetoAgregadoReal, {
    nome: 'SessionStart agregado',
    banda: 0,
    alternativas: ['tirar do additionalContext de algum hook', 'subir o teto na lib correspondente']
  });

  console.log(`SessionStart (additionalContext agregado): ${somaBytes} B / teto agregado real ${tetoAgregadoReal} B`);
  if (resultado.mensagem) {
    console.error(resultado.mensagem);
  }

  process.exit(resultado.estado === 'estouro' ? 1 : 0);
}

/**
 * Executa o hook e extrai additionalContext do JSON de saída.
 */
function medirHook() {
  try {
    const hookPath = path.join(LOCAL, 'hooks', 'foco-session-start.cjs');
    const saida = execFileSync(process.execPath, [hookPath], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const json = JSON.parse(saida);
    const additionalContext = json.hookSpecificOutput?.additionalContext || '';
    return bytes(additionalContext);
  } catch (err) {
    morrer(`erro ao executar hook: ${err.message}`);
  }
}

/**
 * Extrai o campo `description` do frontmatter YAML de um arquivo.
 * O frontmatter fica entre --- e --- na primeira linha.
 * A description é sempre uma string, não array.
 */
function extrairDescription(caminhoArquivo) {
  try {
    const conteudo = fs.readFileSync(caminhoArquivo, 'utf8');
    // Procura pelo bloco frontmatter.
    // O `\r?` nao e zelo: o repo tem .gitattributes exigindo LF, e ainda assim
    // `agents/executor.md` e `commands/foco.md` estao em CRLF no disco. Sem
    // tolerar o \r, o bloco nao casa, esta funcao devolve '' e a fonte inteira
    // e medida como 0 B — o instrumento subestima o orcamento e o gate nunca
    // dispara. Foi o que aconteceu em 2026-08-13: `Agentes: 0 B` no checkout
    // principal, contra 1.618 B no worktree do agente, que veio com LF.
    const match = conteudo.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match) return '';
    const frontmatter = match[1];
    // Procura pela linha description:
    // O regex pega tudo após description: até o fim da linha
    const descMatch = frontmatter.match(/^description:\s*(.*)$/m);
    if (!descMatch) return '';
    return descMatch[1].trim();
  } catch {
    return '';
  }
}

/**
 * Mede descriptions dos skills (cada subdir em skills/ contém SKILL.md).
 */
function medirSkills() {
  const skillsDir = path.join(LOCAL, 'skills');
  let totalBytes = 0;
  if (!fs.existsSync(skillsDir)) return totalBytes;

  const dirs = fs.readdirSync(skillsDir, { withFileTypes: true });
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const skillMd = path.join(skillsDir, dir.name, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      const desc = extrairDescription(skillMd);
      if (desc) {
        totalBytes += bytes(desc);
      }
    }
  }
  return totalBytes;
}

/**
 * Mede descriptions dos commands (markdown files em commands dir).
 */
function medirCommands() {
  const commandsDir = path.join(LOCAL, 'commands');
  let totalBytes = 0;
  if (!fs.existsSync(commandsDir)) return totalBytes;

  const files = fs.readdirSync(commandsDir, { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue;
    const desc = extrairDescription(path.join(commandsDir, file.name));
    if (desc) {
      totalBytes += bytes(desc);
    }
  }
  return totalBytes;
}

/**
 * Mede descriptions dos agentes (markdown files em agents dir).
 */
function medirAgentes() {
  const agentsDir = path.join(LOCAL, 'agents');
  let totalBytes = 0;
  if (!fs.existsSync(agentsDir)) return totalBytes;

  const files = fs.readdirSync(agentsDir, { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue;
    const desc = extrairDescription(path.join(agentsDir, file.name));
    if (desc) {
      totalBytes += bytes(desc);
    }
  }
  return totalBytes;
}

function nucleoPorRegra(caminhoSkill, opcoes = {}) {
  let lib;
  try { lib = require('../hooks/lib/contexto-sessao.cjs'); } catch (e) { return null; }
  if (typeof lib.extrairNucleo !== 'function' || typeof lib.filtrarRegras !== 'function') return null;
  // A abertura sem a chave `foco` tira as regras 3, 8 e 17 (montarContexto, semRegrasDeFoco).
  // O bloco mede o que ela injeta, então segue a mesma chave.
  const regras = lib.filtrarRegras(fs.readFileSync(caminhoSkill, 'utf8'));
  const semFoco = opcoes.foco === false && typeof lib.semRegrasDeFoco === 'function';
  const nucleo = lib.extrairNucleo(semFoco ? lib.semRegrasDeFoco(regras) : regras);
  return nucleo.split(/\n(?=\*\*\d+\.)/).map((b) => b.trim()).filter(Boolean)
    .map((b) => { const m = /^\*\*(\d+)\./.exec(b); return { regra: m ? m[1] : '?', bytes: Buffer.byteLength(b, 'utf8') }; })
    .sort((a, b) => b.bytes - a.bytes);
}

function main() {
  if (process.argv.includes('--agregado')) {
    modoAgregado();
    return;
  }

  const orcamentoDaLib = lerOrcamentoDaLib();
  const tetoHook = orcamentoDaLib;
  /**
   * Teto AGREGADO, em bytes. Subiu de 14.000 para 15.000 em 2026-08-25, e a conta
   * vai escrita porque subir teto neste repo e decisao consciente, nunca default.
   *
   * O 14.000 era o unico teto do projeto SEM justificativa escrita — os outros
   * carregam de onde sairam. Ele foi calibrado num mundo em que o bloco de foco
   * chegava vazio: a Issue #74 mostrou que `priorizarFoco` nunca rodava num
   * FOCO.md com CRLF, entao o hook media ~6,8 KB e o agregado fechava folgado.
   *
   * Com o foco funcionando o numero e OUTRO, e e estrutural: em `montarContexto`,
   * `tetoFoco = ORCAMENTO - fixo`, ou seja, o bloco de foco preenche por
   * construcao o que sobra. O hook passa a encostar em ~8.000 B em TODA sessao, e
   * o agregado vira ~8.000 + as descricoes (skills 3.601 + comandos 1.111 +
   * agentes 2.040 = 6.752) ≈ 14.750 B. Contra 14.000, o estouro seria permanente.
   *
   * Nao e numero novo escondido: a Issue #81 ja registrava +220 B na maquina do
   * dono com o CI verde, porque o CI roda com fixture de ~6,3 KB e nao com o
   * FOCO.md de quem usa. O conserto do CRLF so empurrou +220 para +720 ao fazer
   * o foco ocupar a cota que sempre foi dele.
   *
   * 15.000 da ~250 B de folga sobre o piso estrutural de ~14.750. Apertado de
   * proposito: continua doendo escrever descricao gorda, que e o trabalho que
   * este teto existe para fazer. Quem quiser passar daqui paga por SUBTRACAO.
   *
   * Subiu de 15.000 para 15.600 em 2026-09-12 porque a triagem de achado entrou
   * no núcleo da regra 6 (+306 B), reduzindo a folga de 73 B para zero. Teto
   * revisado para 15.600 B deixando 367 B de folga, acima do limiar de aviso
   * de 300 B.
   */
  const tetoAgregado = Number(valorDe('teto') || 15600);

  const bytesHook = medirHook();
  const bytesSkills = medirSkills();
  const bytesCommands = medirCommands();
  const bytesAgentes = medirAgentes();

  const totalBytes = bytesHook + bytesSkills + bytesCommands + bytesAgentes;

  // Imprime resultados
  console.log(`Hook (additionalContext): ${bytesHook} B`);
  console.log(`Skills (descriptions): ${bytesSkills} B`);
  console.log(`Commands (descriptions): ${bytesCommands} B`);
  console.log(`Agentes (descriptions): ${bytesAgentes} B`);
  console.log(`Total: ${totalBytes} B`);

  // Núcleo por regra: quanto cada regra da injeção pesa. Só o modo padrão imprime
  // (o --agregado volta antes, por isso não muda). Sem a lib ou sem o SKILL.md,
  // o bloco simplesmente não sai.
  const caminhoSkillRegras = path.join(LOCAL, 'skills', 'rainforest-mind', 'SKILL.md');
  let focoLigado = false;
  try { focoLigado = require('../hooks/lib/config.cjs').focoLigado({ projeto: process.env.CLAUDE_PROJECT_DIR || process.cwd() }); } catch (e) { focoLigado = false; }
  const porRegra = fs.existsSync(caminhoSkillRegras) ? nucleoPorRegra(caminhoSkillRegras, { foco: focoLigado }) : null;
  if (porRegra) {
    console.log('Núcleo por regra:');
    for (const r of porRegra) console.log(`  regra ${r.regra}: ${r.bytes} B`);
  }

  // Verifica tetos e acusa estouros/avisos
  let tetoExcedido = false;

  // Avaliar hook
  // O hook e limitado POR CONSTRUCAO: `tetoFoco = ORCAMENTO - fixo`, entao
  // `fixo + foco <= ORCAMENTO` sempre, e o `travarOrcamento` e so a rede. Medir
  // FOLGA aqui contra uma banda de 5% (400 B) so fazia sentido quando o bloco de
  // foco NAO usava a propria cota: hoje ele usa, o hook para a 32 B do teto, e o
  // aviso dispararia em toda sessao dizendo que esta tudo apertado quando na
  // verdade esta tudo funcionando. Aviso que nunca cala e aviso que ninguem le.
  //
  // O ESTOURO continua valendo, e e o invariante de verdade: se o hook passar de
  // ORCAMENTO_BYTES, quem cortou foi o `travarOrcamento`, e isso e defeito.
  // `banda: 0` mantem o estouro e aposenta o aviso de folga.
  const resultadoHook = avaliarFolga(bytesHook, tetoHook, {
    nome: 'teto do hook',
    banda: 0,
    alternativas: ['tirar do additionalContext']
  });
  if (resultadoHook.mensagem) {
    console.error(resultadoHook.mensagem);
  }
  if (resultadoHook.estado === 'estouro') {
    tetoExcedido = true;
  }

  // Avaliar agregado
  // Banda explicita, e nao os 5% do padrao. Com teto de 15.600 os 5% dariam 780 B
  // de limiar, contra um piso ESTRUTURAL de ~14.950 (2026-09-12) — ou seja, o aviso dispararia
  // em toda sessao, pelo mesmo motivo que o do hook acabou de ser aposentado logo
  // acima: aviso que nunca cala e aviso que ninguem le, e ele gasta a atencao que
  // o estouro de verdade vai precisar.
  //
  // 300 B e o quanto vale ser avisado: cabe uma descricao de agente inteira
  // (2.040 B / 9 = ~227 B em media), entao o aviso significa "a proxima descricao
  // que voce escrever nao cabe", que e acionavel. Acima disso, silencio.
  const resultadoAgregado = avaliarFolga(totalBytes, tetoAgregado, {
    nome: 'agregado',
    banda: 300 / tetoAgregado,
    alternativas: ['tirar do FOCO', 'subir o teto']
  });
  if (resultadoAgregado.mensagem) {
    console.error(resultadoAgregado.mensagem);
  }
  if (resultadoAgregado.estado === 'estouro') {
    tetoExcedido = true;
  }

  process.exit(tetoExcedido ? 1 : 0);
}

if (require.main === module) main();

module.exports = { nucleoPorRegra };
