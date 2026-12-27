# Validador de mentira que reproduz a interface do check-gates.py, com a biblioteca padrao.
# Uso: python check-gates-falso.py <arquivo>... [--pronto-para-subir] [--exige-tests-unit]
# Exit 0 aprova. Reprova com exit 1: "FALHOU  <arquivo>" no stdout e, abaixo, um motivo por linha.
# CHECK_GATES_FALSO=sem-biblioteca simula a falta de biblioteca: erro no stderr e exit 1 sem FALHOU.
import datetime
import json
import os
import re
import sys

RAIZ = {
    "schema_version", "slug", "design", "branch", "blocked", "verify", "plan", "ambiente",
    "compile", "lint", "tests_unit", "spec_review", "code_review", "deploy", "qa_e2e", "evidence",
}
STATUS = {
    "design": {"pendente", "aprovado", "reprovado"},
    "verify": {"pendente", "aprovado", "reprovado"},
    "plan": {"ok", "pendente", "reprovado"},
    "ambiente": {"ok", "pendente", "reprovado"},
    "lint": {"ok", "pendente", "reprovado"},
    "compile": {"ok", "pendente", "reprovado"},
    "code_review": {"ok", "pendente", "reprovado"},
    "spec_review": {"ok", "pendente", "reprovado"},
    "deploy": {"ok", "pendente", "reprovado"},
    "tests_unit": {"ok", "pendente", "reprovado", "dispensado"},
    "qa_e2e": {"ok", "pendente", "reprovado"},
    "evidence": {"ok", "pendente", "reprovado"},
}
DISPENSA = {"dev", "categoria", "motivo", "tentativa", "registrado_em"}
AMBIENTE = {"status", "tipo", "at", "by", "owner", "stack", "url", "empresa", "justificativa", "hydrated_from"}
HIDRATADO = {"ambiente", "fatia", "schema", "expira_em", "at"}
BLOCKED = {"waiting_input", "since"}
RE_SCHEMA = re.compile(r"hidr_[a-z0-9_]+")
RE_DATA = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def status_de(dados, gate):
    g = dados.get(gate)
    return g.get("status") if isinstance(g, dict) else None


def preenchido(valor):
    return isinstance(valor, str) and valor.strip() != ""


def data_existe(valor):
    # AAAA-MM-DD de uma data que existe; 31 de fevereiro não existe.
    if not isinstance(valor, str) or not RE_DATA.fullmatch(valor):
        return False
    try:
        datetime.date.fromisoformat(valor)
    except ValueError:
        return False
    return True


def checa_hidratado(h):
    if not isinstance(h, dict):
        return ["ambiente.hydrated_from tem de ser objeto"]
    erros = ["ambiente.hydrated_from: chave fora do contrato: " + k for k in h if k not in HIDRATADO]
    if not preenchido(h.get("ambiente")):
        erros.append("ambiente.hydrated_from: falta o ambiente de origem (texto)")
    fatia = h.get("fatia")
    if not isinstance(fatia, list) or not fatia or not all(preenchido(f) for f in fatia):
        erros.append("ambiente.hydrated_from: a fatia tem de ser lista de textos, com ao menos um")
    schema = h.get("schema")
    if not isinstance(schema, str) or not RE_SCHEMA.fullmatch(schema):
        erros.append("ambiente.hydrated_from: o schema tem de casar com hidr_[a-z0-9_]+")
    if not data_existe(h.get("expira_em")):
        erros.append("ambiente.hydrated_from: expira_em tem de ser AAAA-MM-DD, de uma data que existe")
    if "at" in h and not isinstance(h["at"], str):
        erros.append("ambiente.hydrated_from: at tem de ser texto")
    return erros


def checa_ambiente(a):
    if not isinstance(a, dict):
        return ["ambiente tem de ser objeto"]
    erros = ["ambiente: chave fora do contrato: " + k for k in a if k not in AMBIENTE]
    for k in ("status", "tipo"):
        if k not in a:
            erros.append("ambiente: falta " + k)
    tipo = a.get("tipo")
    if tipo is not None and tipo not in ("sandbox", "cliente"):
        erros.append("ambiente: tipo tem de ser sandbox ou cliente")
    if tipo == "cliente":
        for k in ("url", "justificativa"):
            if not preenchido(a.get(k)):
                erros.append("ambiente cliente: falta " + k)
    if tipo == "sandbox" and not preenchido(a.get("stack")):
        erros.append("ambiente sandbox: falta stack")
    if "hydrated_from" in a:
        erros.extend(checa_hidratado(a["hydrated_from"]))
    return erros


def checa_evidence(e):
    if not isinstance(e, dict):
        return ["evidence tem de ser objeto"]
    erros = []
    for k in ("status", "url", "prints", "steps_without_print"):
        if k not in e:
            erros.append("evidence: falta " + k)
    prints = e.get("prints")
    if "prints" in e and (not isinstance(prints, int) or isinstance(prints, bool) or prints < 1):
        erros.append("evidence: prints tem de ser inteiro de ao menos 1 (sem print, nada se prova)")
    if "steps_without_print" in e and e["steps_without_print"] != 0:
        erros.append("evidence: steps_without_print tem de ser 0")
    return erros


def checa_blocked(b):
    if not isinstance(b, dict):
        return ["blocked tem de ser objeto ou null"]
    erros = ["blocked: chave fora do contrato: " + k for k in b if k not in BLOCKED]
    for k in sorted(BLOCKED):
        if not preenchido(b.get(k)):
            erros.append("blocked: falta " + k + " (texto)")
    return erros


def checa(arq, pronto, exige_tests):
    try:
        with open(arq, encoding="utf-8") as f:
            dados = json.load(f)
    except (OSError, ValueError):
        return ["json invalido"]
    if not isinstance(dados, dict):
        return ["raiz nao e objeto"]
    erros = []
    for chave in dados:
        if chave not in RAIZ:
            erros.append("chave desconhecida na raiz: " + chave)
    if dados.get("schema_version") != 2:
        erros.append("schema_version deve ser 2")
    for chave in ("slug", "design"):
        if chave == "design" and not isinstance(dados.get("design"), dict):
            erros.append("falta design")
        elif chave == "slug" and not isinstance(dados.get("slug"), str):
            erros.append("falta slug")
    for gate, validos in STATUS.items():
        if gate not in dados:
            continue
        st = status_de(dados, gate)
        if st not in validos:
            erros.append(gate + ": status fora da lista")
    if "tests_unit" in dados and status_de(dados, "tests_unit") == "dispensado":
        disp = dados["tests_unit"].get("dispensa")
        if not isinstance(disp, dict) or set(disp) != DISPENSA:
            erros.append("tests_unit dispensado sem o objeto dispensa completo")
    if exige_tests and status_de(dados, "tests_unit") not in ("ok", "dispensado"):
        erros.append("tests_unit precisa estar ok ou dispensado")
    if "ambiente" in dados:
        erros.extend(checa_ambiente(dados["ambiente"]))
    if "evidence" in dados:
        erros.extend(checa_evidence(dados["evidence"]))
    if dados.get("blocked") is not None:
        erros.extend(checa_blocked(dados["blocked"]))
    if pronto:
        if status_de(dados, "design") != "aprovado":
            erros.append("design nao aprovado")
        if status_de(dados, "ambiente") != "ok":
            erros.append("ambiente nao ok")
        amb = dados.get("ambiente") if isinstance(dados.get("ambiente"), dict) else {}
        hid = amb.get("hydrated_from")
        vencido = isinstance(hid, dict) and data_existe(hid.get("expira_em")) and datetime.date.fromisoformat(hid["expira_em"]) < datetime.date.today()
        if status_de(dados, "ambiente") == "ok" and vencido:
            erros.append("ambiente ok com expira_em vencido: o hidratado de " + hid["expira_em"] + " ja venceu")
        ev = dados.get("evidence") if isinstance(dados.get("evidence"), dict) else {}
        if status_de(dados, "evidence") != "ok" or ev.get("prints", 0) < 1 or ev.get("steps_without_print", 1) != 0:
            erros.append("evidence sem print ou com passo sem print")
    return erros


def main():
    if os.environ.get("CHECK_GATES_FALSO") == "sem-biblioteca":
        sys.stderr.write("erro: jsonschema ausente\n")
        return 1
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    arquivos = [a for a in sys.argv[1:] if not a.startswith("--")]
    pronto = "--pronto-para-subir" in flags
    exige_tests = "--exige-tests-unit" in flags
    if exige_tests and not pronto:
        sys.stderr.write("erro de uso: --exige-tests-unit so vale junto com --pronto-para-subir\n")
        return 64
    falhou = False
    for arq in arquivos:
        motivos = checa(arq, pronto, exige_tests)
        print(("FALHOU  " if motivos else "ok      ") + arq)
        for motivo in motivos:
            print("        - " + motivo)
            falhou = True
    return 1 if falhou else 0


if __name__ == "__main__":
    sys.exit(main())
