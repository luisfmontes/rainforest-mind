# -*- coding: utf-8 -*-
"""Bateria do segmento de prazo da statusline. Falsificavel: cada caso diz o
rotulo esperado, e o teste FALHA se a implementacao devolver outra coisa."""
import atexit
import datetime
import io
import os
import re
import shutil
import sys
import tempfile

FONTE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "statusline.py"
)
ANSI = re.compile(r"\x1b\[[0-9;]*m")

# 2.0.0 (D6): o prazo so sai com a chave `foco` ligada, e foco_ligado le o config.json
# da pasta de dados (RFM_ROOT). Caixa propria com foco ligado, apagada ao fim: nunca o
# ~/.rainforest vivo, que mudaria o resultado sem a bateria mudar.
RAIZ_PRAZO = tempfile.mkdtemp(prefix="statusline-prazo-foco-")
with io.open(os.path.join(RAIZ_PRAZO, "config.json"), "w", encoding="utf-8") as _fh:
    _fh.write(u'{"foco": true}')
os.environ["RFM_ROOT"] = RAIZ_PRAZO
atexit.register(lambda: shutil.rmtree(RAIZ_PRAZO, ignore_errors=True))

# O `__file__` vai junto de proposito: o fonte resolve os vizinhos dele (o
# statusline-jornada.sh) por caminho relativo a si mesmo, e sem esta linha o
# `exec` roda num namespace sem `__file__` e estoura NameError na importacao.
# A bateria carrega o modulo A PARTIR de FONTE — mentir sobre isso faria o
# teste exercitar um modulo que nao e o que o harness carrega.
ns = {"__name__": "bateria", "__file__": FONTE}
exec(compile(open(FONTE, encoding="utf-8").read(), FONTE, "exec"), ns)

HOJE = datetime.date.today()


def d(delta):
    return (HOJE + datetime.timedelta(days=delta)).isoformat()


def rotulo(corpo):
    caminho = os.path.join(tempfile.gettempdir(), "foco-teste-prazo.md")
    with io.open(caminho, "w", encoding="utf-8") as fh:
        fh.write(corpo)
    ns["FOCO"] = caminho
    return ANSI.sub("", ns["segmento_prazo"]())


CASOS = [
    # (nome, corpo do FOCO.md, rotulo esperado)
    (
        "carimbo de avanco de hoje NAO e prazo",
        u"## Ativo\n- %s: **a Task 1 rodou** (o Luis executou o updater)\n" % d(0),
        u"",
    ),
    (
        "prazo real a 7 dias aparece como 7d",
        u"## Ativo\nPrioridade 00; prazo final %s (vespera das ferias).\n" % d(7),
        u"prazo 7d",
    ),
    (
        "carimbo de hoje + prazo real: vence o prazo real",
        u"## Ativo\n- %s: a Task 1 rodou\nprazo final %s (vespera das ferias).\n"
        % (d(0), d(7)),
        u"prazo 7d",
    ),
    (
        "compromisso que vence HOJE ainda acende vermelho",
        u"## Compromissos com prazo\n- **Telas entregues ate %s (terca)**\n" % d(0),
        u"prazo hoje",
    ),
    (
        "data de contexto sem marcador nao conta",
        u"## Ativo\nConversa com o gestor marcada, ele citou %s de passagem.\n" % d(1),
        u"",
    ),
    (
        "reuniao de marco conta como prazo",
        u"## Ativo\n- Projetos 2 - reuniao %s: funcionalidades ponta a ponta.\n"
        % (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        u"prazo 2d",
    ),
    (
        "compromisso ja cumprido (check) nao acende",
        u"## Compromissos com prazo\n- Requisitos ate %s. **CUMPRIDO** \u2705\n" % d(1),
        u"",
    ),
    (
        "carimbo com prazo DENTRO da linha ainda conta",
        u"## Ativo\n- %s: fechado com o gestor, prazo do piloto e %s\n" % (d(0), d(3)),
        u"prazo 3d",
    ),
    (
        "data de contexto depois do compromisso nao antecipa o alarme",
        u"## Ativo\n- Entrega ate %s, conforme combinado na reuniao de %s\n"
        % (
            (HOJE + datetime.timedelta(days=10)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        ),
        u"prazo 10d",
    ),
    (
        "duas datas com marcador: a menor e o prazo",
        u"## Ativo\n- **Projetos 1 — reuniao %s, entregar ate %s (sex)**\n"
        % (
            (HOJE + datetime.timedelta(days=5)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        ),
        u"prazo 2d",
    ),
    (
        "clausula de contexto intercalada nao come o prazo",
        u"## Ativo\n- Prazo final, segundo o cliente, e %s.\n"
        % (HOJE + datetime.timedelta(days=5)).strftime("%d/%m"),
        u"prazo 5d",
    ),
    (
        "clausula intercalada com data de contexto dentro",
        u"## Ativo\n- Prazo final, conforme combinado na reuniao de %s, e %s.\n"
        % (
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=5)).strftime("%d/%m"),
        ),
        u"prazo 5d",
    ),
    (
        "conectivo estreito: conforme + reuniao",
        u"## Ativo\n- Entrega ate %s, conforme reuniao de %s.\n"
        % (
            (HOJE + datetime.timedelta(days=10)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        ),
        u"prazo 10d",
    ),
    (
        "conectivo novo: de acordo com",
        u"## Ativo\n- Entrega ate %s, de acordo com o alinhado em %s.\n"
        % (
            (HOJE + datetime.timedelta(days=10)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        ),
        u"prazo 10d",
    ),
    (
        "conectivo novo: definido",
        u"## Ativo\n- Entrega ate %s, definido na reuniao de %s.\n"
        % (
            (HOJE + datetime.timedelta(days=10)).strftime("%d/%m"),
            (HOJE + datetime.timedelta(days=2)).strftime("%d/%m"),
        ),
        u"prazo 10d",
    ),
    (
        "ordem inversa: data antes do marcador",
        u"## Ativo\n- %s e o prazo final de entrega do modulo.\n"
        % (HOJE + datetime.timedelta(days=10)).strftime("%d/%m"),
        u"prazo 10d",
    ),
]

falhas = 0
for nome, corpo, esperado in CASOS:
    obtido = rotulo(corpo)
    ok = obtido == esperado
    if not ok:
        falhas += 1
    print(u"%s %-52s esperado=%-11r obtido=%r"
          % (u"ok  " if ok else u"FALHA", nome, esperado, obtido))

# Virada de ano, com `hoje` fixo: os casos acima usam a data real e so exercitam a
# virada em dezembro (foi assim que ela apareceu, em 22/12/2026).
VIRADA = [
    ("dezembro: 01/01 e do ano que vem", (2026, 12, 22), u"01/01", (2027, 1, 1)),
    ("dezembro: 15/12 ja passou, fica neste ano", (2026, 12, 22), u"15/12", (2026, 12, 15)),
    ("dezembro: 29/02 cai no ano bissexto seguinte", (2027, 12, 22), u"29/02", (2028, 2, 29)),
    ("junho: 10/01 ja passou, nao vira prazo", (2026, 6, 15), u"10/01", (2026, 1, 10)),
]
for nome, hoje, texto, esperado in VIRADA:
    obtido = ns["datas_de_compromisso"](u"- Entrega ate %s." % texto, datetime.date(*hoje))
    ok = obtido == [esperado]
    if not ok:
        falhas += 1
    print(u"%s %-52s esperado=%r obtido=%r"
          % (u"ok  " if ok else u"FALHA", nome, [esperado], obtido))

TOTAL = len(CASOS) + len(VIRADA)
print("")
print(u"%d/%d casos passaram" % (TOTAL - falhas, TOTAL))
sys.exit(1 if falhas else 0)
