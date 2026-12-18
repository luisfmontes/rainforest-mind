#!/usr/bin/env node
// @categoria: guia
// SessionStart hook: injeta as regras rainforest-mind + foco declarado em toda sessão.
//
// Este arquivo é o ADAPTADOR: só faz I/O (ler arquivo, sondar porta, imprimir).
// A montagem do texto injetado mora em lib/contexto-sessao.cjs, que é puro e tem
// bateria própria (hooks/testa-contexto-sessao.sh).
const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const { montarContexto, montarLegenda, resumirSessoes, sessoesVivas, computarVeredito, pastasDoFoco, avisoDeRevisao, ehRepoDoPlugin } = require('./lib/contexto-sessao.cjs');
const { resolverRaiz } = require('./lib/raiz.cjs');
const { linhas: linhasPrincipalAtrasado } = require('./lib/principal-atrasado.cjs');

// Dados (FOCO/IDEIAS) vivem no repo de trabalho, não na cópia em cache do plugin.
// A cadeia de 4 níveis (RFM_ROOT > projeto > global > plugin) está em
// lib/raiz.cjs, com o porquê de cada nível. `nivel` diz qual respondeu.
// DUAS raizes, e confundi-las apaga as regras da sessao inteira.
//
// CODIGO (skills, scripts, o proprio hook) mora sempre no plugin — e o plugin sabe
// onde ele mesmo esta. DADOS (FOCO.md, ideias.jsonl, sessoes.json) moram na pasta
// do usuario, resolvida pela cadeia.
//
// Em 2026-08-11, ao separar os dados do codigo, este arquivo passou a procurar o
// SKILL.md dentro da pasta de DADOS. Resultado: a injecao caiu de 7.967 B para
// 3.047 B e o fallback disparou — "esta sessao esta SEM o rainforest-mind", em
// TODA sessao. A degradacao barulhenta pegou em voz alta, que e para isso que ela
// existe; sem ela, as sessoes subiriam mudas e sem regra.
const CODIGO_ROOT = path.resolve(__dirname, '..');
const { raiz: RAIZ_RESOLVIDA, nivel: NIVEL_RAIZ } = resolverRaiz({ plugin: CODIGO_ROOT });
const ROOT = RAIZ_RESOLVIDA || CODIGO_ROOT;

// 2.0.0 (D3 do design 2026-10-25-versao-2-0-0): o foco só entra na abertura com a chave
// `foco: true`. Desligado, nada do FOCO.md nem do sessoes.json chega à lib, e as regras
// 3, 8 e 17 saem do núcleo. `focoLigado` trata config ilegível como desligado.
const FOCO_LIGADO = require('./lib/config.cjs').focoLigado({
  projeto: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
  ...(RAIZ_RESOLVIDA ? { dados: RAIZ_RESOLVIDA } : {}),
});

// `--destino mod`: a abertura vai como secao do system prompt (mod), sem o teto de
// entrega do hook. Os tetos e as regras que vem inteiras estao em
// hooks/abertura-mod.json, validado por lib/abertura-mod.cjs. Config recusada ou
// destino desconhecido sai ANTES de qualquer saida: stderr + exit 1, sem JSON parcial.
// Sem a flag, nada disto roda e a abertura e a de sempre.
let destino = null;
let tetosMod = null;
let elaboracoes = [];
const iDestino = process.argv.indexOf('--destino');
if (iDestino !== -1) {
  try {
    destino = process.argv[iDestino + 1];
    if (destino !== 'mod') throw new Error(`--destino ${JSON.stringify(destino)} desconhecido (so existe "mod")`);
    const cfg = require('./lib/abertura-mod.cjs').carregar();
    tetosMod = { ORCAMENTO_BYTES: cfg.regras + cfg.foco, FOCO_MAX_BYTES: cfg.foco };
    elaboracoes = cfg.elaboracoes
      .filter((n) => FOCO_LIGADO || n !== 17)
      .map((n) => ({ n, texto: fs.readFileSync(cfg.arquivos[n], 'utf8') }));
  } catch (e) {
    process.stderr.write(`foco-session-start: ${e.message}\n`);
    process.exit(1);
  }
}

function readSafe(p) {
  try { return fs.readFileSync(p, 'utf8').trim(); } catch { return ''; }
}

// Checagem de dependências de ambiente
function readPlugins() {
  // A raiz da config sai do CLAUDE_CONFIG_DIR da sessão, nunca escrita à mão:
  // em 2026-08-08 ela virou outra pasta e o caminho fixo aqui passou a ler o
  // settings.json antigo — reportando plugin ausente com ele instalado e
  // habilitado. Regra 14.
  const configDir = process.env.CLAUDE_CONFIG_DIR
    || path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude');
  const userSettingsPath = process.env.RFM_SETTINGS_PATH || path.join(configDir, 'settings.json');
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const projectSettingsPath = path.join(projectDir, '.claude', 'settings.json');
  const projectLocalSettingsPath = path.join(projectDir, '.claude', 'settings.local.json');

  let allPlugins = {};
  let filesRead = 0;

  // Ordem: usuário, projeto, projeto local (último vence)
  for (const filePath of [userSettingsPath, projectSettingsPath, projectLocalSettingsPath]) {
    try {
      const settings = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const plugins = settings.enabledPlugins || {};
      allPlugins = { ...allPlugins, ...plugins };
      filesRead++;
    } catch {
      // Arquivo ausente ou JSON inválido, ignorar
    }
  }

  // Determinar status para cada plugin
  const getStatus = (pluginKey, defaultMessage) => {
    if (allPlugins[pluginKey] === true) {
      return 'ok';
    } else if (filesRead > 0) {
      // Pelo menos um arquivo foi lido
      return `ausente neste projeto (${defaultMessage})`;
    } else {
      // Nenhum arquivo pôde ser lido
      return '?';
    }
  };

  // Só reporta o que ESTÁ instalado. A versão anterior reportava "ausente neste
  // projeto (revisão bimestral sem dados)" para quem nunca ouviu falar do
  // claude-mem — e a abertura de um usuario novo virava propaganda de dependência
  // opcional. Regra 14 manda anunciar regra BLOQUEADA pelo ambiente, não
  // integração que o usuario não pediu.
  return {
    claudeMem: allPlugins['claude-mem@thedotmack'] === true ? 'ok' : '',
  };
}

/**
 * A bridge do WhatsApp só se checa quando ALGUÉM A DECLAROU, e a declaração é a
 * `WHATSAPP_API_BASE_URL` estar no ambiente.
 *
 * Antes disso, toda sessão de toda máquina sondava `localhost:3005` por TCP (400ms
 * de timeout, mais o guarda de 700ms) e imprimia o resultado. Para quem instalou o
 * plugin e não tem bridge nenhuma, isso é uma linha dizendo "bridge WhatsApp FORA"
 * em cada abertura, sobre uma dependência que ele não pediu — e o custo do teto de
 * injeção, que está a 21 B da borda.
 *
 * Não virou toggle de propósito: o critério escrito em `lib/config.cjs` é que
 * entra na lista o que muda comportamento em repositório de terceiro. Isto não
 * muda comportamento — só deixa de perguntar.
 */
function bridgeDeclarada(env = process.env) {
  return Boolean(env.WHATSAPP_API_BASE_URL);
}

function testTcpConnection(host, port, timeout = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout });
    let done = false;

    const onConnect = () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(true);
      }
    };

    const onError = () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(false);
      }
    };

    const onTimeout = () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(false);
      }
    };

    socket.on('connect', onConnect);
    socket.on('error', onError);
    socket.on('timeout', onTimeout);
  });
}

// `localhost` passa pelo DNS, e o timeout de 400 ms conta desde a criação do socket;
// sondando os dois loopbacks direto, nada de resolução (#553).
async function sondar(host, port) {
  if (host !== 'localhost') return testTcpConnection(host, port);
  const r = await Promise.all(['127.0.0.1', '::1'].map((h) => testTcpConnection(h, port)));
  return r.some(Boolean);
}

function urlDeclarada() {
  // Só chamada quando `bridgeDeclarada()` — a variável existe, e o default antigo
  // (`localhost:3005`) era justamente o que fazia toda máquina sondar sem pedir.
  const url = process.env.WHATSAPP_API_BASE_URL;
  let host = 'localhost';
  let port = 3005;

  try {
    const urlObj = new URL(url);
    host = urlObj.hostname;
    port = urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80);
  } catch {
    // Se URL for inválida, usa default
  }
  return { url, host, port: parseInt(port, 10) };
}

/**
 * Com mais de uma conta, a bridge é UMA POR CONTA, cada uma na sua porta
 * (`~/.whatsapp-mcp/accounts.json`: pessoal 3005, trabalho 3006). Sondar só a URL
 * declarada checava uma conta e anunciava o resultado como se fosse "o WhatsApp":
 * em 2026-09-29 a abertura dizia FORA com a de trabalho de pé, e diria ok com ela
 * caída. Mesmo defeito que o D5 do design `2026-09-25-vigiar-whatsapp` já tinha
 * nomeado para a vigia.
 *
 * O arquivo só vale quando a porta declarada É de uma das contas dele — é isso
 * que prova que a declaração e o arquivo falam da mesma instalação. Declarada para
 * outra porta (outra máquina, fixture de teste), segue a checagem de sempre.
 */
function contasDaBridge(declarada) {
  const caminho = process.env.WHATSAPP_MCP_ACCOUNTS
    || path.join(os.homedir(), '.whatsapp-mcp', 'accounts.json');
  try {
    const contas = JSON.parse(fs.readFileSync(caminho, 'utf8')).accounts || {};
    const lista = Object.entries(contas)
      .map(([conta, c]) => ({ conta, port: parseInt(c && c.port, 10) }))
      .filter((c) => Number.isInteger(c.port));
    if (lista.some((c) => c.port === declarada.port)) return lista;
  } catch {
    // sem arquivo ou ilegível: uma bridge só, a declarada
  }
  return null;
}

// Devolve uma entrada por bridge: `conta` só existe no caso multi-conta.
async function checkWhatsAppBridge() {
  const declarada = urlDeclarada();
  const contas = contasDaBridge(declarada);
  if (!contas) {
    const isConnected = await sondar(declarada.host, declarada.port);
    return [{ status: isConnected ? 'ok' : 'FORA', url: declarada.url }];
  }
  return Promise.all(contas.map(async (c) => ({
    conta: c.conta,
    status: (await sondar(declarada.host, c.port)) ? 'ok' : 'FORA',
    url: `:${c.port}`,
  })));
}

// "bridge WhatsApp ok (url)" com uma só; "bridge WhatsApp pessoal ok (:3005), trabalho FORA (:3006)" com contas.
function textoBridge(lista) {
  return 'bridge WhatsApp ' + lista
    .map((b) => `${b.conta ? b.conta + ' ' : ''}${b.status} (${b.url})`)
    .join(', ');
}

const CAMINHO_SKILL = path.join(CODIGO_ROOT, 'skills', 'rainforest-mind', 'SKILL.md');
const foco = readSafe(path.join(ROOT, 'FOCO.md'));
const skill = readSafe(CAMINHO_SKILL);

// Issue #74: ESTRATEGIA.md é opcional — `scripts/foco.cjs separar` que o cria.
// Só a EXISTÊNCIA importa aqui (é o adaptador que faz I/O); o conteúdo dele não
// é lido pelo hook, e não deveria: a promessa da issue é que a prosa estável
// (histórico, frentes, concluídos) para de disputar orçamento com o tático, não
// que ela some — quem quiser lê-la abre o arquivo.
const CAMINHO_ESTRATEGIA = path.join(ROOT, 'ESTRATEGIA.md');
const temEstrategia = fs.existsSync(CAMINHO_ESTRATEGIA);

// Aviso de revisão bimestral a partir da linha "Última revisão: YYYY-MM-DD". #793, D4: só no
// repositório do próprio plugin; quem só o instalou não tem como revisar a skill.
const revisao = avisoDeRevisao(skill, Date.now(), ehRepoDoPlugin(process.env.CLAUDE_PROJECT_DIR || process.cwd()));

// Sessões paralelas (heartbeat: prompt_ts = o usuario agiu, stop_ts = Claude
// terminou o turno e está esperando)
let sessoes = '';
// Fora do try porque a LEGENDA visível também usa (montarLegenda): sessões vivas
// são medida, e a mesma medida serve aos dois canais. Ler o `sessoes.json` duas
// vezes daria duas respostas diferentes na mesma abertura.
let entradasVivas = [];
try {
  const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'sessoes.json'), 'utf8'));
  const agora = Date.now();
  // Vivas = recentes E com processo de pé. Só a idade não bastava: janela fechada
  // não gera evento, e a entrada dela ficava idêntica à de uma sessão ociosa.
  const entradas = sessoesVivas(state, agora, 6 * 3600 * 1000)
    .map(([, s]) => {
      const p = s.prompt_ts || 0, t = s.stop_ts || 0;
      return {
        cwd: s.cwd,
        trabalhando: p > t,
        minutos: Math.round((agora - (p > t ? p : (t || p))) / 60000),
      };
    });
  // Só o estado medido + o parâmetro que o texto da regra não pode ter (a
  // ociosidade é por foco). O que fazer com isso é a regra 17, e reescrevê-la
  // aqui custava ~370 B em toda sessão que tem janela paralela aberta. A dedução
  // por pasta e o teto do bloco moram na lib, onde a bateria os alcança.
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const oci = (foco.match(/Ociosidade máxima:\s*(\d+)\s*min/i) || [])[1] || '45';
  sessoes = resumirSessoes(entradas, oci, undefined, projectDir);
  entradasVivas = entradas;
} catch {}

// Lê config.json e computa o veredito de isenção de desvio (tarefa 3)
// Separado em duas partes: leitura de config (com fallback para {})
// e cálculo de veredito (roda sempre).
let veredito = '';
let config = {}; // Padrão: config vazia se não conseguir ler
try {
  const configPath = path.join(ROOT, 'config.json');
  config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch {
  // config fica como {} se arquivo não existir ou for inválido
}

// Tenta obter sessões para verificar foco ativo em outra janela
let sessoesParaVeredito = [];
try {
  const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'sessoes.json'), 'utf8'));
  const agora = Date.now();
  const entradas = sessoesVivas(state, agora, 6 * 3600 * 1000);
  sessoesParaVeredito = entradas.map(([, s]) => ({
    cwd: s.cwd,
    prompt_ts: s.prompt_ts,
    stop_ts: s.stop_ts,
  }));
} catch {}

// Calcula veredito independentemente de config ter sido lido
const agora = Date.now();
veredito = computarVeredito(foco, sessoesParaVeredito, config, agora);

function dentroDeRepoGit(dir) {
  try {
    const { caminhoExecutavel } = require('./lib/resolver-executavel.cjs');
    require('child_process').execFileSync(caminhoExecutavel('git'), ['-C', dir, 'rev-parse', '--git-dir'], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch (err) {
    // Sem git (ENOENT) ou estouro de tempo nao se sabe: nao anuncia o que nao mediu.
    return Boolean(err && (err.code === 'ENOENT' || err.code === 'ETIMEDOUT' || err.signal));
  }
}

// Checagem de dependências com timeout garantido
let impresso = false;
let guarda = null; // só existe quando há sonda para esperar (bridge declarada)

function doConsoleLog(pluginsStatus, whatsappStatus) {
  if (impresso) return;
  impresso = true;
  // Sem isto o timer de guarda segura o event loop e TODA sessão paga os 700ms,
  // mesmo com o bridge respondendo em 1ms (medido: 82ms → 776ms).
  if (guarda) clearTimeout(guarda);

  // Só o estado medido. A instrução do que fazer com ele é a regra 14, e repeti-la
  // aqui custava ~330 B de duplicação em toda sessão — dentro de um orçamento em
  // que 330 B são uma regra inteira.
  //
  // E só o que este install DECLARA: dependência que ninguem pediu não se checa nem
  // se anuncia. Sem nada declarado, o bloco inteiro sai fora — o `montarContexto`
  // filtra bloco vazio.
  const checados = [];
  if (whatsappStatus) checados.push(textoBridge(whatsappStatus));
  if (pluginsStatus.claudeMem) checados.push(`claude-mem ${pluginsStatus.claudeMem}`);
  // #565, D2: fora de repo git o harness nao cria worktree de agente, e isso bloqueia a regra 10.
  // #793, D3: medido uma vez; serve a esta linha e à regra 11 da abertura (D1).
  const foraDeGit = !dentroDeRepoGit(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  if (foraDeGit) {
    checados.push('cwd fora de repo git: agente com isolation "worktree" não despacha daqui. Abra a sessão na pasta do repo, ou crie o worktree e ponha "Worktree: <caminho absoluto>" no briefing (#565)');
  }
  const dependencias = checados.length
    ? `## Dependências de ambiente (regra 14)\nChecado pelo hook: ${checados.join('; ')}.`
    : '';

  // Detectar se principal está atrasado e worktrees já integradas
  let principalAtrasado = [];
  try {
    principalAtrasado = linhasPrincipalAtrasado({ cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd() });
  } catch {
    // silencioso em erro
  }

  const contexto = montarContexto({
    skillText: skill,
    focoText: FOCO_LIGADO ? foco : '',
    caminhoSkill: CAMINHO_SKILL,
    root: ROOT,
    veredito: FOCO_LIGADO ? veredito : '',
    sessoes: FOCO_LIGADO ? sessoes : '',
    revisao,
    dependencias,
    foraDeGit,
    principalAtrasado,
    temEstrategia: FOCO_LIGADO && temEstrategia,
    estrategiaPath: FOCO_LIGADO && temEstrategia ? CAMINHO_ESTRATEGIA : null,
    ...(FOCO_LIGADO ? {} : { foco: false }),
    ...(destino === 'mod' ? { destino, tetosMod, elaboracoes } : {}),
  });

  // JSON, não texto cru — e a diferença não é de estilo.
  //
  // Texto cru no stdout É a entrega: passando do limite do harness, ele grava tudo
  // num arquivo, injeta um preview de ~2 KB e sai com exit 0. Foi o que aconteceu
  // em 50 de 50 sessões até 2026-08-10 (medido: `medir-injecao.py --entrega`).
  // Com JSON, o harness lê `additionalContext` e o stdout ao redor não conta: no
  // mesmo transcript, 25 KB de stdout JSON entregaram 9,7 KB de contexto sem
  // truncamento nenhum, enquanto 32 KB de texto cru daqui viraram 2,2 KB.
  // Todos os outros hooks de SessionStart desta máquina já emitiam JSON; este era
  // o único de texto cru, e o único truncado.
  // DOIS canais, e a diferença é de PÚBLICO, não de formato.
  //
  // `additionalContext` vai para o contexto do MODELO e não aparece na tela — foi
  // por isso que, até 2026-08-25, a abertura era uma tela vazia para o usuario
  // enquanto o modelo recebia 7 KB de estado. `systemMessage` é o campo que o
  // binário do harness declara como "Warning message shown to the user", e as duas
  // contagens são separadas na telemetria dele (`systemMessageChars` e
  // `additionalContextChars`), então a legenda NÃO tira bytes do orçamento das
  // regras.
  const bloqueios = [];
  // Só a conta caída vira bloqueio: a outra de pé ainda envia.
  const caidas = (whatsappStatus || []).filter((b) => b.status && b.status !== 'ok');
  if (caidas.length) {
    bloqueios.push(`${textoBridge(caidas)} — envio de mensagem indisponível`);
  }
  const legenda = montarLegenda({
    focoText: foco,
    entradas: entradasVivas,
    cwdAtual: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    bloqueios,
    ...(FOCO_LIGADO ? {} : { foco: false }),
  });

  const saida = {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: contexto,
    },
  };
  // Guarda, não caso esperado: hoje a legenda do foco NUNCA sai vazia (sem foco
  // declarado ela vira a linha de "nenhum foco declarado", que é justamente o
  // sinal de que o plugin subiu). O guarda existe para o dia em que alguém baixar
  // o teto a zero — `systemMessage: ''` pinta caixa vazia, que é pior que nada.
  if (legenda) saida.systemMessage = legenda;
  console.log(JSON.stringify(saida));
}

// Sem bridge declarada não há I/O nenhum a esperar: imprime na hora, sem sonda de
// 400ms e sem o guarda de 700ms. É o caminho de quem acabou de instalar o plugin.
if (!bridgeDeclarada()) {
  doConsoleLog(readPlugins(), null);
} else {
  // Força impressão após 700ms se não terminar (cancelado assim que imprime)
  guarda = setTimeout(() => {
    if (!impresso) {
      doConsoleLog(readPlugins(), [{ status: '?', url: process.env.WHATSAPP_API_BASE_URL }]);
    }
  }, 700);

  // Executa checagem de dependências e imprime quando pronto
  (async () => {
    try {
      const pluginsStatus = readPlugins();
      const whatsappStatus = await checkWhatsAppBridge();
      doConsoleLog(pluginsStatus, whatsappStatus);
    } catch {
      if (!impresso) {
        doConsoleLog(readPlugins(), [{ status: '?', url: process.env.WHATSAPP_API_BASE_URL }]);
      }
    }
  })();
}
