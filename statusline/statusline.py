#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Statusline do Claude Code — um unico processo por render.

Segmentos, na ordem:
    pasta (wt) branch N+   perfil   modelo   ctx%   5h% 7d%   relogio · jornada   prazo

Regras de projeto que este arquivo respeita:
  - jornada NUNCA e inferida aqui: o numero vem do scripts/jornada.cjs do
    rainforest-mind, executado em segundo plano e lido de cache (regra 8).
  - nada pode travar a barra: todo subprocesso tem timeout e todo segmento
    que falhar simplesmente nao aparece.
"""

import datetime
import json
import math
import os
import re
import shutil
import subprocess
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HOME = os.path.expanduser("~")


def pasta_do_cache():
    """TEMP so existe no Windows. Fora dele o cache fica na pasta do usuario, e
    nao em /tmp: la o nome fixo seria de quem o criasse primeiro na maquina."""
    if os.environ.get("TEMP"):
        return os.environ["TEMP"]
    if os.name == "nt":
        return os.path.join(HOME, "AppData", "Local", "Temp")
    return os.environ.get("XDG_CACHE_HOME") or os.path.join(HOME, ".cache")


PASTA_CACHE = pasta_do_cache()
CACHE_JORNADA = os.path.join(PASTA_CACHE, "claude-statusline-jornada.txt")
CACHE_VERSAO = os.path.join(PASTA_CACHE, "claude-statusline-versao.txt")
# statusline.py agora esta no plugin com statusline-jornada.sh ao lado.
# Caminho relativo ao arquivo evita dependencia de ~/.claude que sera apagado.
REFRESHER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "statusline-jornada.sh")
REFRESHER_VERSAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "statusline-versao.sh")
# ATENCAO, divergencia conhecida (2026-08-23): este caminho e CHUMBADO no HOME,
# enquanto `resolver_raiz_dados()` — usada pelo segmento de sessao co-locada —
# percorre a cadeia inteira (RFM_ROOT > projeto/.rainforest > ~/.rainforest >
# plugin), a mesma de `hooks/lib/raiz.cjs`. Ou seja: num projeto com
# `.rainforest` proprio, o segmento de prazo le o FOCO.md do HOME e o de janelas
# le o sessoes.json do projeto. Nao foi unificado junto com o segmento novo
# porque `FOCO` e constante de modulo, resolvida na importacao e sem `cwd` a mao,
# e trocar isso muda em silencio qual FOCO.md a barra passa a ler.
FOCO = os.path.join(HOME, ".rainforest", "FOCO.md")
IDADE_MAX_CACHE = 90  # segundos
IDADE_MAX_CACHE_VERSAO = 6 * 3600  # 6 horas para cache de versao
GIT_TIMEOUT = 1.5
SESSOES_JSON_TIMEOUT = 1.0
# 4 horas: janela em que uma sessão é dona do cwd dela (contexto-sessao.cjs:604)
JANELA_COLOCADA_MS = 4 * 3600 * 1000

# ---------------------------------------------------------------- cores ----
RESET = "\033[0m"


def c(texto, cor, negrito=False):
    prefixo = "\033[1m" if negrito else ""
    return "%s\033[38;5;%dm%s%s" % (prefixo, cor, texto, RESET)


CINZA = 245
CINZA_ESCURO = 240
CIANO = 80
AMARELO = 179
VERDE = 114
VERMELHO = 203
MAGENTA = 176
AZUL = 111

SEP = c(" \u2502 ", CINZA_ESCURO)


def por_faixa(valor, atencao, alerta):
    """Verde abaixo de `atencao`, amarelo ate `alerta`, vermelho acima."""
    if valor >= alerta:
        return VERMELHO
    if valor >= atencao:
        return AMARELO
    return VERDE


# ------------------------------------------------------------------ git ----
def git(cwd, *args):
    try:
        r = subprocess.run(
            ["git", "-C", cwd, "--no-optional-locks"] + list(args),
            capture_output=True,
            text=True,
            timeout=GIT_TIMEOUT,
        )
    except Exception:
        return ""
    if r.returncode != 0:
        return ""
    return r.stdout.strip()


def segmento_local(cwd):
    """pasta (wt) branch N+ — onde esta esta janela."""
    pasta = os.path.basename(os.path.abspath(cwd)) or cwd
    partes = [c(pasta, CIANO, negrito=True)]

    info = git(cwd, "rev-parse", "--abbrev-ref", "HEAD", "--git-dir", "--git-common-dir")
    if not info:
        return " ".join(partes)

    linhas = info.splitlines()
    branch = linhas[0] if linhas else ""
    gitdir = linhas[1] if len(linhas) > 1 else ""

    if "worktrees" in gitdir.replace("\\", "/"):
        partes.append(c("wt", MAGENTA))

    if branch == "HEAD":
        branch = git(cwd, "rev-parse", "--short", "HEAD") or "?"
    if branch:
        partes.append(c(branch, AMARELO))

    sujos = git(cwd, "status", "--porcelain", "-uno")
    n = len([l for l in sujos.splitlines() if l.strip()])
    if n:
        partes.append(c("%d\u25b4" % n, VERMELHO))

    return " ".join(partes)


# ----------------------------------------------------------------- perfil --
# Nome que o Luis usa para cada conta interna do scripts/conta.cjs.
NOME_CONTA = {"team": "trabalho", "pessoal": "pessoal"}


def conta_em_uso(config_dir=None, estado=None):
    """Conta logada na pasta, pelo oauthAccount do .claude.json mapeado no
    estado.json da troca de conta. A pasta nao diz a conta: /conta troca a
    credencial e deixa a pasta onde esta. None quando nao da para saber."""
    config_dir = config_dir or os.environ.get("CLAUDE_CONFIG_DIR", "")
    if config_dir:
        claude_json = os.path.join(config_dir, ".claude.json")
    else:
        claude_json = os.path.join(HOME, ".claude.json")
    if estado is None:
        dados = os.environ.get("RFM_CONTA_DADOS") or os.path.join(HOME, ".rainforest")
        estado = os.path.join(dados, "contas", "estado.json")
    try:
        with open(claude_json, encoding="utf-8") as f:
            email = (json.load(f).get("oauthAccount") or {}).get("emailAddress")
        with open(estado, encoding="utf-8") as f:
            contas = json.load(f).get("contas") or {}
    except Exception:
        return None
    if not email:
        return None
    for interna, info in contas.items():
        if isinstance(info, dict) and info.get("email") == email:
            return NOME_CONTA.get(interna, interna)
    return None


def segmento_perfil(dados):
    conta = conta_em_uso()
    if conta == "pessoal":
        return c("pessoal", MAGENTA)
    if conta == "trabalho":
        return c("trabalho", AZUL)
    # Sem registro da troca de conta: a pasta ainda e o melhor palpite.
    origem = dados.get("transcript_path") or os.environ.get("CLAUDE_CONFIG_DIR", "")
    origem = origem.replace("\\", "/")
    if ".claude-personal" in origem:
        return c("pessoal", MAGENTA)
    if "/.claude/" in origem or origem.endswith("/.claude"):
        return c("trabalho", AZUL)
    return ""


# --------------------------------------------------------------- jornada ---
def acha_bash():
    """No Windows, so o do Git: o `bash` do PATH pode ser o do WSL, que nao
    enxerga os caminhos do plugin."""
    if os.name == "nt":
        bash = "C:/Program Files/Git/bin/bash.exe"
        return bash if os.path.exists(bash) else None
    return shutil.which("bash")


def dispara(refresher):
    """Roda o refresher destacado da barra, gravando na pasta que ela le."""
    bash = acha_bash()
    if not (bash and os.path.exists(refresher)):
        return
    try:
        os.makedirs(PASTA_CACHE, exist_ok=True)
        subprocess.Popen(
            [bash, refresher.replace("\\", "/")],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            env=dict(os.environ, TEMP=PASTA_CACHE),
            creationflags=getattr(subprocess, "DETACHED_PROCESS", 0),
            start_new_session=os.name != "nt",
        )
    except Exception:
        pass


def dispara_refresh():
    dispara(REFRESHER)


def raiz_do_principal(cwd):
    """Espelho do `raizDoPrincipal` do hooks/lib/config.cjs: dentro de worktree ou
    subdiretorio, o `.rainforest/config.json` do projeto mora no checkout principal."""
    comum = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")
    comum = comum.rstrip("/\\")
    if comum and os.path.basename(comum) == ".git":
        return os.path.dirname(comum)
    return cwd


def valor_foco(caminho):
    """`True`/`False` gravado no config.json, ou `None` (sem arquivo, sem chave,
    ilegivel, tipo errado): `None` deixa o arquivo seguinte da cadeia decidir."""
    try:
        with open(caminho, "r", encoding="utf-8") as f:
            valor = json.load(f).get("foco")
    except Exception:
        return None
    return valor if isinstance(valor, bool) else None


_FOCO_LIGADO = {}


def foco_ligado(cwd):
    """Chave `foco` (2.0.0, D6): so `true` gravado liga. A mesma cadeia do
    `resolverConfig` do hooks/lib/config.cjs: o config do projeto (no checkout
    principal) vence o da pasta de dados; qualquer erro conta como desligado."""
    if cwd in _FOCO_LIGADO:
        return _FOCO_LIGADO[cwd]
    ligado = False
    try:
        no_projeto = valor_foco(os.path.join(raiz_do_principal(cwd), ".rainforest", "config.json")) if cwd else None
        if no_projeto is not None:
            ligado = no_projeto
        else:
            raiz_dados = resolver_raiz_dados(cwd)
            ligado = bool(raiz_dados) and valor_foco(os.path.join(raiz_dados, "config.json")) is True
    except Exception:
        ligado = False
    _FOCO_LIGADO[cwd] = ligado
    return ligado


def segmento_tempo(cwd=None):
    agora = datetime.datetime.now()
    cor_relogio = VERMELHO if agora.hour >= 19 else CINZA
    partes = [c(agora.strftime("%Hh%M"), cor_relogio)]
    # Sem o foco, a barra mostra so o relogio: a jornada nao sai nem le o cache.
    if not foco_ligado(cwd):
        return partes[0]

    valor = ""
    try:
        idade = agora.timestamp() - os.path.getmtime(CACHE_JORNADA)
        with open(CACHE_JORNADA, "r", encoding="utf-8") as fh:
            valor = fh.read().strip()
        if idade > IDADE_MAX_CACHE:
            dispara_refresh()
    except Exception:
        dispara_refresh()

    m = re.match(r"^(\d+)h(\d+)$", valor)
    if m:
        horas = int(m.group(1)) + int(m.group(2)) / 60.0
        partes.append(c(valor, por_faixa(horas, 6, 8)))

    return c(" \u00b7 ", CINZA_ESCURO).join(partes)


# ----------------------------------------------------------------- prazo ---
def secoes_de_prazo(texto):
    """So 'Ativo' e 'Compromissos com prazo' — o resto do FOCO.md e historico."""
    blocos, atual, coletando = [], [], False
    for linha in texto.splitlines():
        if linha.startswith("## "):
            if coletando:
                blocos.append("\n".join(atual))
            titulo = linha[3:].strip().lower()
            coletando = titulo.startswith("ativo") or titulo.startswith("compromissos")
            atual = []
            continue
        if coletando:
            atual.append(linha)
    if coletando:
        blocos.append("\n".join(atual))
    return "\n".join(blocos)


# Carimbo de registro de avanco: "- 2026-08-18: a Task 1 rodou". A data ali e a
# do diario, nao um compromisso \u2014 e a regra 5 manda datar o avanco no fim de toda
# sessao, entao sem esta linha o proprio metodo acende "prazo hoje" todo santo
# dia. Alarme sempre aceso e alarme que se aprende a ignorar, e o custo cai
# justamente na semana do prazo de verdade.
RE_CARIMBO = re.compile(r"^\s*[-*+]?\s*\d{4}-\d{2}-\d{2}\s*[:\u2013\u2014-]\s*")
# Allowlist, nao blocklist: data solta no meio da prosa e quase sempre contexto
# ("declarado em 12/08", "combinado no grupo em 29/07"), nunca o prazo em si.
RE_MARCADOR = re.compile(
    r"prazo|at[e\u00e9]\s|entrega|reuni[a\u00e3]o|vence|marco|limite|deadline",
    re.IGNORECASE,
)


def datas_de_compromisso(linha, hoje):
    """So as datas que a linha declara como COMPROMISSO \u2014 nao carimbo, nao contexto."""
    if "\u2705" in linha or "conclu" in linha.lower():
        return []
    # Tira so o carimbo, nao a linha: "- 2026-08-20: prazo do X e 22/08" ainda conta o 22.
    linha = RE_CARIMBO.sub("", linha, count=1)
    if not RE_MARCADOR.search(linha):
        return []
    # Remover clausulas de contexto com conectivos expandidos.
    # Allowlist necessariamente incompleto \u2014 portugues nao cabe em lista.
    # Oracoes subordinadas de contexto sao mencionadas para referencia, nao como
    # compromisso \u2014 e podem ser intercaladas (no meio da frase) ou caudas (ao fim).
    # Diferenca: intercalada fecha com virgula ("Prazo, segundo fulano, e 26/08");
    # cauda corre ate o fim ("Entrega ate 30/08, conforme reuniao de 22/08").
    # Remover tudo entre virgula + conectivo e a proxima virgula OU fim de linha
    # trata os dois casos com uma regra so, mantendo a data de compromisso.
    conectivos_contexto = (
        r",\s*"
        r"(conforme|de acordo com|segundo|declarado|citado|mencionado|"
        r"definido|alinhado|acordado|combinado|tratado|discutido|previsto)"
        r"(?:[^,])*"
    )
    linha_limpa = re.sub(conectivos_contexto, "", linha, flags=re.IGNORECASE)

    # Encontrar datas na string limpa. Sem ancoragem por posicao: a ordem inversa
    # ("31/08 e o prazo final de entrega") e portugues comum, e falso negativo
    # (alarme que nao acende no prazo) e mais caro que falso positivo (alarme cedo
    # que o Luis ve e descarta). Entre os dois erros, a barra prefere o cedo.
    achadas = []

    # Datas YYYY-MM-DD
    for m in re.finditer(r"\b(\d{4})-(\d{2})-(\d{2})\b", linha_limpa):
        a, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        achadas.append((a, mo, d))

    # Datas DD/MM
    for m in re.finditer(r"\b(\d{2})/(\d{2})\b", linha_limpa):
        d, mo = int(m.group(1)), int(m.group(2))
        # Sem ano escrito: mes mais de 6 meses atras e do ano que vem ("01/01" lido em
        # dezembro). Sem isto o prazo de janeiro virava data passada e nao acendia.
        ano = hoje.year + 1 if hoje.month - mo > 6 else hoje.year
        achadas.append((ano, mo, d))

    return achadas


def segmento_prazo(cwd=None):
    # 2.0.0 (D6): sem o foco, o prazo nao sai nem le o FOCO.md.
    if not foco_ligado(cwd):
        return ""
    try:
        with open(FOCO, "r", encoding="utf-8") as fh:
            texto = secoes_de_prazo(fh.read())
    except Exception:
        return ""

    hoje = datetime.date.today()
    datas = []
    for linha in texto.splitlines():
        datas.extend(datas_de_compromisso(linha, hoje))

    futuras = []
    for a, m, d in datas:
        try:
            data = datetime.date(a, m, d)
        except ValueError:
            continue
        if data >= hoje:
            futuras.append(data)
    if not futuras:
        return ""

    faltam = (min(futuras) - hoje).days
    if faltam == 0:
        rotulo, cor = "prazo hoje", VERMELHO
    elif faltam == 1:
        rotulo, cor = "prazo 1d", VERMELHO
    elif faltam <= 3:
        rotulo, cor = "prazo %dd" % faltam, AMARELO
    else:
        rotulo, cor = "prazo %dd" % faltam, CINZA_ESCURO
    return c(rotulo, cor)


# --------------------------------------------------------- co-locada ---
def normalizar_cwd(caminho):
    """Normaliza caminho para comparação: barras, minusculas."""
    if not caminho:
        return ""
    normalizado = caminho.replace("\\", "/").lower()
    # Remove trailing slashes
    while normalizado.endswith("/"):
        normalizado = normalizado[:-1]
    return normalizado


def eh_worktree_de_agente(cwd):
    """Verifica se é worktree de subagente (deve ser filtrado)."""
    if not cwd:
        return False
    caminho = cwd.replace("\\", "/")
    return "/.claude/worktrees/agent-" in caminho


def resolver_raiz_dados(cwd):
    """Resolve a raiz de dados (FOCO.md, ideias.jsonl).

    Segue a cadeia canônica de raiz.cjs:
    Ordem: RFM_ROOT > projeto/.rainforest > ~/.rainforest > plugin

    RFM_ROOT é declaração explícita e vence sem exigir marcadores.
    Os demais níveis só são aceitos se tiverem FOCO.md ou ideias.jsonl.
    """
    # 1. RFM_ROOT - Declaração explícita, vence mesmo sem marcador
    rfm_root = os.environ.get("RFM_ROOT", "").strip()
    if rfm_root:
        return rfm_root

    # 2. Projeto: cwd/.rainforest (com marcador)
    projeto_raiz = os.path.join(cwd, ".rainforest") if cwd else None
    if projeto_raiz:
        foco_path = os.path.join(projeto_raiz, "FOCO.md")
        ideias_path = os.path.join(projeto_raiz, "ideias.jsonl")
        if os.path.exists(foco_path) or os.path.exists(ideias_path):
            return projeto_raiz

    # 3. Global: ~/.rainforest (com marcador)
    home = os.path.expanduser("~")
    usuario_raiz = os.path.join(home, ".rainforest")
    foco_path = os.path.join(usuario_raiz, "FOCO.md")
    ideias_path = os.path.join(usuario_raiz, "ideias.jsonl")
    if os.path.exists(foco_path) or os.path.exists(ideias_path):
        return usuario_raiz

    # 4. Plugin (self/FOCO.md) (com marcador)
    plugin_raiz = os.path.dirname(os.path.abspath(__file__))
    foco_path = os.path.join(plugin_raiz, "FOCO.md")
    ideias_path = os.path.join(plugin_raiz, "ideias.jsonl")
    if os.path.exists(foco_path) or os.path.exists(ideias_path):
        return plugin_raiz

    return None


def segmento_co_locada(cwd):
    """Avisa quando há outra sessão no mesmo cwd.

    Lê sessoes.json da raiz de dados, filtra sessões vivas no mesmo cwd
    (excluindo a própria, que não conseguimos identificar com certeza).
    Se houver 2+, mostra aviso.
    Falhas silenciosas: arquivo ausente, JSON quebrado, etc.
    """
    if not cwd:
        return ""

    try:
        raiz = resolver_raiz_dados(cwd)
        if not raiz:
            return ""

        sessoes_path = os.path.join(raiz, "sessoes.json")
        if not os.path.exists(sessoes_path):
            return ""

        # Ler e parsear
        with open(sessoes_path, "r", encoding="utf-8") as fh:
            state = json.load(fh)
        if not isinstance(state, dict):
            return ""

        # Normalizar cwd para comparação
        cwd_normalizado = normalizar_cwd(cwd)

        # Contar sessões vivas no mesmo cwd
        agora = datetime.datetime.now().timestamp() * 1000  # millisegundos
        sessoes_vivas = []

        for session_id, dados in state.items():
            if not isinstance(dados, dict):
                continue
            if not dados.get("cwd"):
                continue

            # Filtrar worktree de agente
            if eh_worktree_de_agente(dados["cwd"]):
                continue

            # Comparar cwd (normalizado)
            if normalizar_cwd(dados["cwd"]) != cwd_normalizado:
                continue

            # Verificar se viva (dentro da janela)
            ultimo_ts = max(dados.get("prompt_ts") or 0, dados.get("stop_ts") or 0)
            if agora - ultimo_ts < JANELA_COLOCADA_MS:
                sessoes_vivas.append(session_id)

        # Se houver 2+ sessões no mesmo cwd, mostrar aviso
        # (não conseguimos identificar a própria com certeza, então contamos tudo)
        if len(sessoes_vivas) >= 2:
            return c("⚠ %d janelas aqui" % len(sessoes_vivas), AMARELO)

        return ""

    except Exception:
        # Falha silenciosa
        return ""


# ---------------------------------------------------------------- versao ---
def le_cache_versao():
    """Le cache de versao estavel da CLI. Retorna string ou vazio se falhar."""
    try:
        with open(CACHE_VERSAO, "r", encoding="utf-8") as fh:
            return fh.read().strip()
    except Exception:
        return ""


def le_versao_transcript(transcript_path):
    """Le a versao da sessao do transcript, lendo apenas os ultimos 8 KB.

    Procura de tras para frente pela primeira linha JSONL valida com
    um campo "version". Ignora linhas JSON invalidas.
    """
    if not transcript_path:
        return ""

    try:
        # Abre arquivo para ler cauda.
        with open(transcript_path, "rb") as fh:
            fh.seek(0, 2)  # vai ao fim
            tamanho = fh.tell()

            # Le no maximo 8 KB do final.
            tamanho_leitura = min(8192, tamanho)
            fh.seek(tamanho - tamanho_leitura)
            cauda = fh.read().decode("utf-8", errors="ignore")

        # Processa linhas de tras para frente.
        linhas = cauda.splitlines()
        for linha in reversed(linhas):
            if not linha.strip():
                continue
            try:
                obj = json.loads(linha)
                versao = obj.get("version")
                if versao and isinstance(versao, str):
                    return versao.strip()
            except Exception:
                # Linha com JSON invalido, continua para a anterior.
                continue

        return ""
    except Exception:
        return ""


def compara_versoes(v1, v2):
    """Compara duas versoes numericamente, componente a componente.

    Retorna -1 se v1 < v2, 0 se v1 == v2, 1 se v1 > v2.
    Retorna None se versoes sao incomparaveis (componentes nao numericos).
    """
    try:
        p1 = [int(x) for x in v1.split(".")]
        p2 = [int(x) for x in v2.split(".")]
    except Exception:
        return None

    # Compara componente a componente.
    for i in range(max(len(p1), len(p2))):
        c1 = p1[i] if i < len(p1) else 0
        c2 = p2[i] if i < len(p2) else 0
        if c1 < c2:
            return -1
        if c1 > c2:
            return 1

    return 0


def dispara_refresh_versao():
    dispara(REFRESHER_VERSAO)


def segmento_versao(transcript_path):
    """Avisa quando a versao da sessao esta atras do estavel publicado.

    Le cache de versao estavel; se estiver velho (> 6 horas), dispara
    refresher em segundo plano. Compara com versao da sessao lida do
    transcript. Se estiver atrasada, retorna segmento com versao e sinal
    de atraso. Qualquer falha retorna string vazia.
    """
    versao_sessao = le_versao_transcript(transcript_path)
    if not versao_sessao:
        return ""

    # Confere idade do cache; se velho, dispara refresh.
    agora = datetime.datetime.now()
    try:
        idade = agora.timestamp() - os.path.getmtime(CACHE_VERSAO)
        if idade > IDADE_MAX_CACHE_VERSAO:
            dispara_refresh_versao()
    except Exception:
        dispara_refresh_versao()

    # Le cache de versao estavel.
    versao_estavel = le_cache_versao()
    if not versao_estavel:
        return ""

    # Compara numericamente.
    cmp = compara_versoes(versao_sessao, versao_estavel)
    if cmp is None:
        # Versoes incomparaveis, nao mostra nada.
        return ""

    if cmp < 0:
        # Sessao esta atrasada. Mostra versao da sessao e sinal de atraso.
        return c(versao_sessao + " \u21e9", AMARELO)

    # Versoes iguais ou sessao adiantada: sem segmento.
    return ""




def segmento_escada_intensidade(cwd):
    """Mostra o nível ativo de intensidade da escada YAGNI.

    Le config.json da pasta de dados e mostra o nível configurado.
    Se nao estiver configurado, retorna string vazia (nao mostra nada).

    Recebe o `cwd` porque `resolver_raiz_dados` precisa dele. Entre 27fcb1f e
    2026-09-08 a chamada vinha sem argumento, e o TypeError derrubava `main()`
    inteiro: a barra do harness ficou VAZIA em toda sessao, sem nenhuma bateria
    reprovar — nenhuma delas passava pelo `main()`. O caso ponta a ponta de
    `testa-statusline-limites.py` existe para isso.
    """
    raiz_dados = resolver_raiz_dados(cwd)
    if not raiz_dados:
        return ""

    config_path = os.path.join(raiz_dados, "config.json")
    try:
        with open(config_path, "r", encoding="utf-8") as f:
            config = json.load(f)
    except Exception:
        return ""

    nivel = config.get("escada-intensidade")
    if not isinstance(nivel, str):
        return ""

    # Valida o nível
    niveis_validos = {"enxuto": "∑", "padrão": "7"}
    if nivel not in niveis_validos:
        return ""

    # Mostra o nível com um simbolo representativo
    simbolo = niveis_validos[nivel]
    return c(f"escada:{simbolo}", CIANO)


# --------------------------------------------------------------- limites ---
def tempo_ate(resets_at, agora):
    """'2h10' abaixo de um dia, '3d4h' de um dia em diante; '' se ja passou ou
    se `resets_at` nao e numero (o harness manda epoch em segundos, e a barra
    nao pode estourar com o que quer que venha no lugar)."""
    if isinstance(resets_at, bool) or not isinstance(resets_at, (int, float)):
        return ""
    # `json` do Python aceita NaN e Infinity, e os dois SAO float: passam o
    # isinstance e estouram no int(). Revisao de 2026-09-08 reproduziu a barra
    # vazia com resets_at = NaN.
    if not math.isfinite(resets_at) or not math.isfinite(agora):
        return ""
    restante = int(resets_at - agora)
    if restante <= 0:
        return ""
    if restante >= 86400:
        return "%dd%dh" % (restante // 86400, (restante % 86400) // 3600)
    return "%dh%02d" % (restante // 3600, (restante % 3600) // 60)


def segmento_limites(limites, agora=None):
    """'5h 23% ↻2h10 7d 41% ↻3d4h' — percentual usado e quanto falta
    para a janela reiniciar. Janela sem `used_percentage` nao aparece; janela
    sem `resets_at` valido aparece so com o percentual."""
    if not isinstance(limites, dict):
        return ""
    if agora is None:
        agora = datetime.datetime.now().timestamp()
    partes = []
    for chave, rotulo in (("five_hour", "5h"), ("seven_day", "7d")):
        janela = limites.get(chave)
        if not isinstance(janela, dict):
            continue
        pct = janela.get("used_percentage")
        if isinstance(pct, bool) or not isinstance(pct, (int, float)) or not math.isfinite(pct):
            continue
        texto = "%s %d%%" % (rotulo, round(pct))
        falta = tempo_ate(janela.get("resets_at"), agora)
        if falta:
            texto += " ↻" + falta
        partes.append(c(texto, por_faixa(pct, 60, 85)))
    return " ".join(partes)


# ------------------------------------------------------------------ main ---
def dicionario(dados, chave):
    """`dados[chave]` se for dict, senao {} — `dados.get(chave, {})` so protege
    contra chave AUSENTE; chave presente com null, lista ou string passava e
    estourava no `.get` seguinte (revisao de 2026-09-08, 10 payloads distintos
    derrubando a barra inteira)."""
    valor = dados.get(chave) if isinstance(dados, dict) else None
    return valor if isinstance(valor, dict) else {}


def texto_ou(valor, padrao):
    return valor if isinstance(valor, str) and valor else padrao


def numero_finito(valor):
    return (
        not isinstance(valor, bool)
        and isinstance(valor, (int, float))
        and math.isfinite(valor)
    )


def montar_segmentos(dados):
    """Cada segmento nasce dentro do proprio try: um que estoura simplesmente
    nao aparece, e os outros continuam — e o contrato da barra (docstring do
    modulo), e ate aqui ele valia so para os segmentos que tinham try dentro."""
    if not isinstance(dados, dict):
        dados = {}

    cwd = texto_ou(dados.get("cwd"), "") or texto_ou(dicionario(dados, "workspace").get("current_dir"), ".")
    transcript_path = texto_ou(dados.get("transcript_path"), None)

    def modelo():
        m = dicionario(dados, "model")
        nome = texto_ou(m.get("display_name"), "") or texto_ou(m.get("id"), "")
        return c(nome, CINZA) if nome else ""

    def contexto():
        ctx = dicionario(dados, "context_window").get("used_percentage")
        if not numero_finito(ctx):
            return ""
        return c("ctx %d%%" % round(ctx), por_faixa(ctx, 50, 75))

    fabricas = (
        lambda: segmento_local(cwd),
        lambda: segmento_perfil(dados),
        modelo,
        contexto,
        lambda: segmento_limites(dados.get("rate_limits")),
        lambda: segmento_tempo(cwd),
        lambda: segmento_escada_intensidade(cwd),
        lambda: segmento_co_locada(cwd),
        lambda: segmento_versao(transcript_path),
        lambda: segmento_prazo(cwd),
    )
    segmentos = []
    for fabrica in fabricas:
        try:
            s = fabrica()
        except Exception:
            s = ""
        if s:
            segmentos.append(s)
    return segmentos


def main():
    try:
        dados = json.load(sys.stdin)
    except Exception:
        dados = {}
    try:
        segmentos = montar_segmentos(dados)
    except Exception:
        segmentos = []
    print(SEP.join(segmentos))


if __name__ == "__main__":
    main()
