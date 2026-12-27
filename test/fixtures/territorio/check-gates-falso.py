# Validador de mentira que reproduz a interface do check-gates.py, com a biblioteca padrao.
# Uso: python check-gates-falso.py <arquivo>... [--pronto-para-subir] [--exige-tests-unit]
# Exit 0 aprova. Reprova com exit 1: "FALHOU  <arquivo>" no stdout e, abaixo, um motivo por linha.
# CHECK_GATES_FALSO=sem-biblioteca simula a falta de biblioteca: erro no stderr e exit 1 sem FALHOU.
import json
import os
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


def status_de(dados, gate):
    g = dados.get(gate)
    return g.get("status") if isinstance(g, dict) else None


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
    if pronto:
        if status_de(dados, "design") != "aprovado":
            erros.append("design nao aprovado")
        if status_de(dados, "ambiente") != "ok":
            erros.append("ambiente nao ok")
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
