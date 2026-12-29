# -*- coding: utf-8 -*-
"""Bateria da atualizacao em segundo plano da statusline: onde o cache fica e se
o refresher roda de verdade e grava no arquivo que a barra le.

As outras baterias escrevem o cache a mao. Por isso ficaram verdes enquanto, fora
do Windows, nenhum refresher jamais rodava: o bash era procurado so em
C:/Program Files, e sem TEMP o cache caia numa pasta AppData que nao existe.
"""
import atexit
import os
import shutil
import sys
import tempfile
import time

FONTE = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "statusline.py"
)
SB = tempfile.mkdtemp(prefix="statusline-refresh-teste-")
atexit.register(lambda: shutil.rmtree(SB, ignore_errors=True))
CASA = os.path.join(SB, "casa")
os.makedirs(CASA)
WINDOWS = os.name == "nt"

# O refresher do caso escreve no mesmo TEMP que recebe; nenhum caso toca a rede.
FALSO = os.path.join(SB, "refresher.sh")
with open(FALSO, "w", newline="\n") as f:
    f.write('printf 9.9.9 > "${TEMP//\\\\//}/claude-statusline-versao.txt"\n')

# O refresher de verdade, com um curl falso na frente do PATH.
FERRAMENTAS = os.path.join(SB, "ferramentas")
os.makedirs(FERRAMENTAS)
with open(os.path.join(FERRAMENTAS, "curl"), "w", newline="\n") as f:
    f.write("#!/bin/sh\necho 8.8.8\n")
os.chmod(os.path.join(FERRAMENTAS, "curl"), 0o755)

falhas = 0


def confere(nome, obtido, esperado):
    global falhas
    ok = obtido == esperado
    falhas += 0 if ok else 1
    print(u"%s %-62s esperado=%r obtido=%r" % (u"ok  " if ok else u"FALHA", nome, esperado, obtido))


def carrega(**env):
    """O modulo resolve as pastas na carga: cada caso carrega de novo."""
    for k in ("TEMP", "XDG_CACHE_HOME"):
        os.environ.pop(k, None)
    os.environ["HOME"] = os.environ["USERPROFILE"] = CASA
    os.environ.update(env)
    ns = {"__name__": "bateria", "__file__": FONTE}
    exec(compile(open(FONTE, encoding="utf-8").read(), FONTE, "exec"), ns)
    return ns


def espera(caminho, segundos=20):
    fim = time.time() + segundos
    while time.time() < fim:
        try:
            with open(caminho, encoding="utf-8") as f:
                texto = f.read()
            if texto:
                return texto
        except OSError:
            pass
        time.sleep(0.05)
    return None


temp = os.path.join(SB, "temp")
os.makedirs(temp)
ns = carrega(TEMP=temp)
confere(u"com TEMP: cache fica nele", os.path.dirname(ns["CACHE_VERSAO"]), temp)
ns["REFRESHER_VERSAO"] = FALSO
ns["dispara_refresh_versao"]()
confere(u"com TEMP: refresher roda e a barra le o que ele gravou",
        espera(ns["CACHE_VERSAO"]) and ns["le_cache_versao"](), "9.9.9")

if WINDOWS:
    ns = carrega()
    confere(u"Windows sem TEMP: pasta Temp do usuario", os.path.dirname(ns["CACHE_VERSAO"]),
            os.path.join(CASA, "AppData", "Local", "Temp"))
else:
    xdg = os.path.join(SB, "xdg")
    confere(u"sem TEMP, com XDG_CACHE_HOME: cache fica nela",
            os.path.dirname(carrega(XDG_CACHE_HOME=xdg)["CACHE_VERSAO"]), xdg)

    os.environ["PATH"] = FERRAMENTAS + os.pathsep + os.environ["PATH"]
    ns = carrega()
    cache = os.path.join(CASA, ".cache")
    confere(u"sem TEMP: cache fica em ~/.cache", os.path.dirname(ns["CACHE_VERSAO"]), cache)
    confere(u"sem TEMP: jornada na mesma pasta", os.path.dirname(ns["CACHE_JORNADA"]), cache)
    ns["dispara_refresh_versao"]()
    confere(u"~/.cache ausente: refresher de verdade cria e grava",
            espera(ns["CACHE_VERSAO"]), "8.8.8")

print("")
print(u"falhas: %d" % falhas)
sys.exit(1 if falhas else 0)
