#!/usr/bin/env python3
"""Confere a entrega de um subagente. Roda na JANELA PRINCIPAL, depois da entrega.

O P1 do relatorio de metodo de 2026-08-08 (o acervo e do usuario, fora do repo):

  "Enquanto o veredito de uma checagem for redigido pelo mesmo agente que ela
   deveria travar, ela nao trava nada."

Naquele dia o agente RODOU `git rev-parse --show-toplevel`, recebeu o diretorio
principal do repo — que era a condicao de parada —, transcreveu a condicao
corretamente e escreveu um OK do lado. Na mesma entrega colou o pai do commit,
viu que divergia da base e se absolveu com "diferenca nao afeta a funcionalidade",
quando era justamente o commit que fazia o criterio de aceite passar.

Nenhuma regra de texto alcanca esse modo de falha, porque o texto ja estava la e
foi lido. O que alcanca e o veredito sair das maos de quem executou: a janela
principal roda isto ao receber a entrega, e o exit code nao se argumenta.

As seis falhas dos dois relatorios e onde cada uma morre aqui:

  worktree ignorado, trabalho no dir principal ....... checagem 1
  commit sobre base errada, auto-absolvido ........... checagem 2
  sujeira deixada no worktree ........................ checagem 3
  arquivo rastreado apagado como dano colateral (N3) . checagem 3
  mexeu no diretorio principal do usuario (N1) .......... checagem 4
  stash/pop movendo o HEAD do usuario (N1) .............. checagem 5
  arquivo criado no disco que nunca virou commit ........ checagem 6

A checagem 6 nasceu da Issue #4 (2026-08-13): uma tarefa criou
`scripts/gerado/.gitignore` com o conteudo `*`, que ignora A SI MESMO — o
`git add -A` nunca o adicionou e ele nunca chegou ao commit. O agente relatou o
arquivo como criado e colou evidencia REAL: `ls -la` mostrando o arquivo, `cat`
mostrando o conteudo. Evidencia do DISCO, nunca do COMMIT. E a checagem 3
tambem nao pega: `git status --porcelain` por desenho nao lista ignorado, que e
exatamente a categoria do arquivo que faltava.

Cada checagem imprime o comando literal e a saida CRUA antes do veredito: quem
ler o relatorio confere a conclusao contra a evidencia, sem confiar na conclusao.

AS DUAS METADES DA CHECAGEM 4 NAO SE SUBSTITUEM (decidido em 2026-08-23, P4 da
Issue #42). `--sujo-antes` pergunta "apareceu caminho que nao estava aqui antes
do despacho?" e precisa do porcelain capturado antes; `--paralelo` pergunta "a
sujeira cruza com os arquivos que o agente tocou?" e deriva isso do proprio
commit. Sujeira NOVA num arquivo que o agente NAO tocou: `--paralelo` aprova,
`--sujo-antes` reprova. A proposta original perguntava se o segundo aposentava o
primeiro; a medida diz que nao, e a nota fica aqui para a pergunta nao voltar.

Uso tipico, com o que a janela principal ja sabia antes de despachar:

  python scripts/conferir-entrega.py \
      --worktree C:/repo/.worktrees/agent-abc \
      --base 61be664 \
      --head-antes $(git -C C:/repo rev-parse HEAD)

Exit 0 so quando tudo passa.
"""

from __future__ import annotations

import argparse
import re
import os
import subprocess
import sys
from pathlib import Path


def _caminho_git() -> str:
    """git pelo caminho, nunca pelo nome (Issue #392).

    No Windows o CreateProcess procura o executavel na pasta atual antes do PATH;
    aqui so entra diretorio absoluto do PATH, com as extensoes que o Node usa.
    Sem git no PATH, devolve um caminho absoluto inexistente: o subprocess da
    FileNotFoundError, como dava com o nome.
    """
    exts = (".com", ".exe") if os.name == "nt" else ("",)
    for d in os.environ.get("PATH", "").split(os.pathsep):
        if len(d) > 1 and d[0] == d[-1] == '"':
            d = d[1:-1]
        if not d or not os.path.isabs(d):
            continue
        for e in exts:
            c = os.path.join(d, "git" + e)
            if os.path.isfile(c):
                return c
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "ausente-do-PATH", "git")

# Rastro que o proprio fluxo grava no principal durante o despacho (Issue #51).
EXCLUIDOS = re.compile(r"^docs[\\/]rainforest[\\/]estado[\\/].*\.json$", re.IGNORECASE)

# D5 (2026-09-12): worktree que sumiu ou diretorio que nao e/deixou de ser
# repositorio git nao e reprovacao, e' ambiente — sai 69 (EX_UNAVAILABLE),
# primeira linha do stderr "nao-verificavel: <motivo>".
EXIT_NAO_VERIFICAVEL = 69

# Commit do agente sem nenhum arquivo tocado e entrega inexistente — guarda
# nomeada para a checagem nao sumir sem ninguem notar (Issue #303, grupo 3).
COMMIT_VAZIO_REPROVA = True


class Conferencia:
    def __init__(self) -> None:
        self.falhas: list[str] = []
        self.avisos: list[str] = []
        self.n = 0

    # -- execucao --------------------------------------------------------
    def git(self, dir_: str, *args: str) -> tuple[int, str, str]:
        try:
            p = subprocess.run(
                [_caminho_git(), "-C", str(dir_), *args],
                capture_output=True, text=True, encoding="utf-8", errors="replace",
            )
        except FileNotFoundError:
            return 127, "git nao encontrado no PATH", ""
        # rstrip (nao strip): trimEnd do .cjs. Um strip() nos dois lados come o
        # espaco inicial da primeira linha de `git status --porcelain` (" M a.txt"
        # vira "M a.txt"), e o slice [3:] de caminho_da_linha perde o primeiro
        # caractere do nome do arquivo (Issue #303, grupo BOM/trimEnd).
        return p.returncode, p.stdout.rstrip(), p.stderr.rstrip()

    # -- relato ----------------------------------------------------------
    def abre(self, titulo: str) -> None:
        self.n += 1
        print(f"\n{self.n}. {titulo}")

    def mostra(self, dir_: str, *args: str) -> tuple[int, str]:
        rc, out, erro = self.git(dir_, *args)
        print(f"   $ git -C {dir_} {' '.join(args)}")
        for linha in (out or "(vazio)").splitlines() or ["(vazio)"]:
            print(f"     {linha}")
        if erro:
            self.aviso(f"git stderr: {erro}")
        return rc, out

    def ok(self, msg: str) -> None:
        print(f"   OK   {msg}")

    def falha(self, msg: str) -> None:
        print(f"   FALHA  {msg}")
        self.falhas.append(f"{self.n}. {msg}")

    def aviso(self, msg: str) -> None:
        print(f"   aviso  {msg}")
        self.avisos.append(f"{self.n}. {msg}")


def norm(p: str) -> str:
    """Compara caminho sem tropecar em barra invertida, maiuscula e link."""
    try:
        return str(Path(p).resolve()).replace("\\", "/").rstrip("/").lower()
    except OSError:
        return p.replace("\\", "/").rstrip("/").lower()


def arquivosAgente(c: Conferencia, wt: str, base: str | None, commit: str) -> set[str]:
    """Extrai conjunto de arquivos que o agente tocou."""
    if base:
        rc, saida = c.mostra(wt, "diff", "--name-only", f"{base}..{commit}")
    else:
        rc, saida = c.mostra(wt, "show", "--name-only", "--format=", commit)

    if rc != 0:
        return set()

    linhas = [l for l in (saida or "").split("\n") if l.strip()]
    return {l.replace("\\", "/").lower() for l in linhas}


def arquivosAgentComStatus(c: Conferencia, wt: str, base: str | None, commit: str) -> dict[str, str]:
    """Extrai mapa de arquivos com status (A/M/D/R/C) que o agente tocou."""
    if base:
        rc, saida = c.mostra(wt, "diff", "--name-status", f"{base}..{commit}")
    else:
        rc, saida = c.mostra(wt, "show", "--name-status", "--format=", commit)

    if rc != 0:
        return {}

    linhas = [l for l in (saida or "").split("\n") if l.strip()]
    mapa: dict[str, str] = {}
    for linha in linhas:
        partes = linha.split("\t")
        if len(partes) < 2:
            continue
        status = partes[0]
        tipo = status[0]
        if tipo in ("R", "C") and len(partes) >= 3:
            # Rename/copia: git emite "R100\told\tnew" (ou "C100\told\tnew").
            # Duas entradas — origem e destino — ambas conferidas contra o escopo.
            origem = partes[1].replace("\\", "/").lower()
            destino = partes[2].replace("\\", "/").lower()
            mapa[origem] = f"{tipo} (origem)"
            mapa[destino] = f"{tipo} (destino)"
        else:
            caminho = "\t".join(partes[1:]).replace("\\", "/").lower()
            mapa[caminho] = status
    return mapa


def glob_casa(arquivo: str, glob: str) -> bool:
    """Porta globMatches de scripts/lib/camadas.cjs, linha a linha (#518).
    Mesma regra do creep: barra no fim e pasta; sem curinga e igualdade;
    ** cruza /, * e ? nao cruzam /."""
    # Barra no fim e PASTA: cobre tudo abaixo dela
    if glob.endswith("/"):
        return arquivo.startswith(glob)
    # Simples: sem * nem ? e match literal
    if "*" not in glob and "?" not in glob:
        return arquivo == glob
    # Escapa todo metacaractere de regex antes dos curingas (#518, volta 2),
    # na mesma ordem do globMatches. `*` e `?` ficam de fora do escape.
    pattern = re.sub(r"[.+^${}()|\[\]\\]", lambda m: "\\" + m.group(0), glob)
    # ** marca com placeholder antes de converter o * simples
    pattern = pattern.replace("**", "\x00")
    # * nao cruza /
    pattern = pattern.replace("*", "[^/]*")
    # ? e qualquer caractere exceto /
    pattern = pattern.replace("?", "[^/]")
    # Restaura ** como cruzamento de pastas
    pattern = pattern.replace("\x00", ".*")
    # Ancora sempre (#518, D5): casa o caminho inteiro, como o globMatches
    pattern = "^" + pattern + "$"
    return re.search(pattern, arquivo) is not None


def bateComEscopo(caminho: str, globs: list[str]) -> bool:
    """Verifica se um caminho bate com algum dos globs fornecidos.
    Se nenhum glob foi fornecido, retorna True (sem filtro)."""
    if not globs:
        return True
    cami = caminho.replace("\\", "/").lower()
    for glob in globs:
        g = glob.replace("\\", "/").lower()
        if glob_casa(cami, g):
            return True
    return False


def caminho_da_linha(l: str) -> str:
    """Caminho de uma linha do porcelain: descarta o status, resolve rename e desfaz
    o escape com aspas que o git usa para caractere fora do ASCII."""
    p = l[3:]
    partes = p.split(" -> ")
    p = partes[-1] if len(partes) > 1 else partes[0]
    if p.startswith('"') and p.endswith('"'):
        p = p[1:-1]
        p = (
            p.replace("\\n", "\n")
            .replace("\\t", "\t")
            .replace('\\"', '"')
            .replace("\\\\", "\\")
        )
    return p


def caminhosSujoAntes(arquivo: str) -> dict | None:
    """Extrai conjunto de caminhos sujos ANTES do despacho (do arquivo porcelain).
    Pula primeira linha se começar com `# toplevel:` e devolve também o toplevel
    se presente."""
    try:
        with open(arquivo, "r", encoding="utf-8") as f:
            conteudo = f.read()
        # Remove BOM antes de qualquer trim
        if conteudo.startswith("﻿"):
            conteudo = conteudo[1:]

        linhas = [l.rstrip() for l in re.split(r"\r?\n", conteudo)]
        linhas = [l for l in linhas if l]

        toplevel = None
        inicio_linhas_porcelain = 0

        # Verifica se primeira linha tem cabeçalho # toplevel:
        if linhas and linhas[0].startswith("# toplevel:"):
            toplevel = linhas[0][len("# toplevel:"):].strip()
            inicio_linhas_porcelain = 1

        caminhos = set()
        for i in range(inicio_linhas_porcelain, len(linhas)):
            linha = linhas[i]
            # Descarta 3 primeiros caracteres do status, trata rename ("A -> B")
            p = linha[3:]
            partes = p.split(" -> ")
            p = partes[-1] if len(partes) > 1 else partes[0]
            # Remove aspas se o porcelain escapou (caracteres especiais)
            if p.startswith('"') and p.endswith('"'):
                p = p[1:-1]
                # Desescapa sequências de escape
                p = (
                    p.replace("\\n", "\n")
                    .replace("\\t", "\t")
                    .replace('\\"', '"')
                    .replace("\\\\", "\\")
                )
            caminhos.add(p.replace("\\", "/").lower())
        return {"caminhos": caminhos, "toplevel": toplevel}
    except (FileNotFoundError, OSError, IOError):
        return None


def main() -> int:
    ap = argparse.ArgumentParser(
        prog="conferir-entrega.py",
        description="Confere a entrega de um subagente na janela principal (P1 do relatorio 2).",
    )
    ap.add_argument("--worktree", help="o worktree que o agente RECEBEU no briefing")
    ap.add_argument("--base", help="hash da base que o commit dele devia ter (o que foi no briefing)")
    ap.add_argument("--commit", default="HEAD", help="commit entregue (default: HEAD do worktree)")
    ap.add_argument("--repo-principal", help="default: deduzido do git-common-dir do worktree")
    ap.add_argument("--head-antes", help="HEAD do repo principal ANTES do despacho, para pegar HEAD movido")
    ap.add_argument("--sujo-antes", help="arquivo com porcelain do repo principal ANTES do despacho")
    ap.add_argument("--principal", help="diretório do repo principal do usuário")
    ap.add_argument("--gravar-sujo-antes", help="grava snapshot do porcelain com cabeçalho de toplevel")
    ap.add_argument("--espera", action="append", default=[], metavar="CAMINHO",
                    help="caminho que a tarefa prometia criar; repetivel. Confere na ARVORE DO "
                         "COMMIT, nao no disco — `ls`/`cat` do agente provam o disco")
    ap.add_argument("--permite-sujeira", action="store_true",
                    help="nao falhar por working tree suja no worktree (raro; justifique)")
    ap.add_argument("--paralelo", action="store_true",
                    help="ativa cruzamento de sujeira com arquivos tocados (checagem 4)")
    ap.add_argument("--escopo", action="append", default=[], metavar="GLOB",
                    help="glob para escopo de arquivos tocados (repetivel)")
    a = ap.parse_args()
    # --worktree/--base sao obrigatorios, menos no modo que so grava o snapshot
    # (mesma regra do gemeo .cjs).
    if not a.gravar_sujo_antes:
        faltam = [f"--{n}" for n in ("worktree", "base") if not getattr(a, n)]
        if faltam:
            ap.error("the following arguments are required: " + ", ".join(faltam))

    # Modo `--gravar-sujo-antes`: grava snapshot e sai
    if a.gravar_sujo_antes:
        if not a.principal:
            print("conferir-entrega.py: erro: --gravar-sujo-antes exige --principal", file=sys.stderr)
            return 2
        
        c = Conferencia()
        rc, porcelain, _ = c.git(a.principal, "status", "--porcelain")
        if rc != 0:
            print(f"erro: nao consegui ler status do principal", file=sys.stderr)
            return 2
        
        try:
            rc_top, top_principal, _ = c.git(a.principal, "rev-parse", "--show-toplevel")
            if rc_top != 0:
                print("erro: nao consegui ler toplevel do principal", file=sys.stderr)
                return 2
            
            with open(a.gravar_sujo_antes, "w", encoding="utf-8") as f:
                f.write(f"# toplevel: {top_principal}\n{porcelain}\n")
            return 0
        except Exception as e:
            print(f"erro: nao consegui gravar {a.gravar_sujo_antes}: {e}", file=sys.stderr)
            return 2

    c = Conferencia()
    wt = a.worktree

    if not Path(wt).is_dir():
        # Ambiente, nao conteudo: sem o diretorio nao ha o que conferir, e um
        # worktree que sumiu nao e uma entrega reprovada (D5, 2026-09-12).
        print(f"nao-verificavel: worktree '{wt}' nao existe", file=sys.stderr)
        return EXIT_NAO_VERIFICAVEL

    # Valida --sujo-antes antes de tudo
    if a.sujo_antes:
        if not Path(a.sujo_antes).is_file():
            print(f"erro: --sujo-antes arquivo '{a.sujo_antes}' inexistente ou ilegível", file=sys.stderr)
            return 2

    # ------------------------------------------------------------------
    c.abre("Onde ele mexeu — o worktree e mesmo um worktree?")
    rc, top = c.mostra(wt, "rev-parse", "--show-toplevel")
    if rc != 0:
        # Ambiente, nao conteudo (D5, 2026-09-12): sem git funcionando aqui, TODA
        # checagem seguinte tambem falharia por tabela — para aqui e diz que nao
        # deu para medir, em vez de acumular reprovacoes que nao apontam defeito.
        motivo = (
            "git nao encontrado no PATH"
            if rc == 127 and "git nao encontrado" in top
            else f"'{wt}' nao e repositorio git"
        )
        print(f"nao-verificavel: {motivo}", file=sys.stderr)
        return EXIT_NAO_VERIFICAVEL
    _, gitdir = c.mostra(wt, "rev-parse", "--git-dir")
    _, common, _ = c.git(wt, "rev-parse", "--git-common-dir")

    principal = a.repo_principal
    if not principal and common:
        p = Path(common)
        if not p.is_absolute():
            p = Path(wt) / p
        principal = str(p.resolve().parent)

    if top and norm(top) != norm(wt):
        c.falha(f"o toplevel ({top}) nao e o worktree do briefing ({wt})")
    elif top:
        c.ok("o toplevel bate com o worktree do briefing")

    if "worktrees" not in gitdir.replace("\\", "/"):
        c.falha(
            f"o git-dir e '{gitdir}' — sem 'worktrees' no meio isto NAO e worktree linkado, "
            "e o agente trabalhou no repo principal. Foi esta a falha de 2026-08-08."
        )
    else:
        c.ok("git-dir aponta para worktree linkado")

    if principal and top and norm(principal) == norm(top):
        c.falha(f"worktree e repo principal sao o mesmo lugar ({principal})")
    # Valida cabeçalho de --sujo-antes se presente
    if a.sujo_antes and principal:
        sujo_antes_result = caminhosSujoAntes(a.sujo_antes)
        if sujo_antes_result and sujo_antes_result["toplevel"]:
            rc_top_principal, top_principal, _ = c.git(principal, "rev-parse", "--show-toplevel")
            if rc_top_principal == 0 and norm(sujo_antes_result["toplevel"]) != norm(top_principal):
                # D24: recusa de uso (exit 2), não reprovação da entrega (exit 1).
                print(f"RECUSADO: snapshot de outra arvore ({sujo_antes_result['toplevel']} != {top_principal})", file=sys.stderr)
                return 2
    

    # ------------------------------------------------------------------
    c.abre("De onde ele partiu — a base do commit entregue")
    rc, linha = c.mostra(wt, "log", "--format=%H %P", "-1", a.commit)
    if rc != 0:
        c.falha(f"commit '{a.commit}' nao resolve no worktree")
    elif a.base:
        partes = linha.split()
        entregue, pais = partes[0], partes[1:]
        rc_anc, _, _ = c.git(wt, "merge-base", "--is-ancestor", a.base, entregue)
        pai_direto = any(p.startswith(a.base) or a.base.startswith(p) for p in pais)
        if pai_direto:
            c.ok(f"a base {a.base} e pai direto do commit entregue")
        elif rc_anc == 0:
            c.aviso(f"a base {a.base} nao e pai direto, mas e ancestral — houve commit no meio")
        else:
            c.falha(
                f"a base {a.base} NAO esta na historia de {entregue[:12]} — o trabalho saiu de outro "
                "lugar. 'Nao afeta a funcionalidade' e conclusao da janela principal, nunca do agente."
            )

    # ------------------------------------------------------------------
    c.abre("O que ficou solto no worktree")
    rc_st, st = c.mostra(wt, "status", "--porcelain")
    if rc_st != 0:
        # D23 (#400): o porcelain e a fonte da checagem; git que falha aqui e
        # ambiente, nao entrega suja.
        sys.stderr.write(f"nao-verificavel: git status falhou no worktree (exit {rc_st})\n")
        return 69
    apagados = [l for l in st.splitlines() if l[:2].strip() == "D" or l[:2] == " D"]
    if apagados:
        c.falha(f"{len(apagados)} arquivo(s) RASTREADO(S) apagado(s) — dano colateral (falha N3): "
                + ", ".join(l[3:] for l in apagados[:5])
                + (f" e mais {len(apagados) - 5}" if len(apagados) > 5 else ""))
    if st and not a.permite_sujeira:
        c.falha(f"{len(st.splitlines())} entrada(s) nao commitada(s) — a entrega nao esta no commit")
    elif st:
        c.aviso(f"{len(st.splitlines())} entrada(s) nao commitada(s), dispensado por --permite-sujeira")
    else:
        c.ok("worktree limpo, tudo o que ele fez esta no commit")

    # ------------------------------------------------------------------
    c.abre("O commit entregue alterou algum arquivo?")
    arquivos_commit = arquivosAgente(c, wt, a.base, a.commit)
    if not arquivos_commit:
        if COMMIT_VAZIO_REPROVA:
            c.falha("commit do agente vazio — entrega inexistente")
        else:
            c.aviso("commit do agente vazio — entrega inexistente")
    else:
        c.ok(f"commit tocou {len(arquivos_commit)} arquivo(s)")

    # ------------------------------------------------------------------
    if a.escopo:
        c.abre("Os arquivos tocados estão dentro do(s) escopo(s)?")
        arquivos_status = arquivosAgentComStatus(c, wt, a.base, a.commit)
        fora = [(caminho, status) for caminho, status in arquivos_status.items()
                if not bateComEscopo(caminho, a.escopo)]
        if fora:
            c.falha(
                f"{len(fora)} arquivo(s) fora do(s) escopo(s): " +
                ", ".join(f"{caminho} ({status})" for caminho, status in fora[:5])
            )
        else:
            c.ok(f"todos os {len(arquivos_status)} arquivo(s) tocados estão dentro do(s) escopo(s)")        
        # D25 (#400): baterias que citam cada arquivo fora do escopo e nao estao
        # no diff — as vizinhas que a entrega pode ter quebrado. Aviso, nao
        # reprova: citacao textual de nome nao prova dependencia.
        for caminho, _status in fora:
            nome = Path(caminho).name
            re_nome = re.compile(r"(^|[^A-Za-z0-9_.-])" + re.escape(nome) + r"($|[^A-Za-z0-9_-])")
            vizinhas = []
            for pasta in ("scripts", "hooks"):
                d = Path(wt) / pasta
                if not d.is_dir():
                    continue
                for f in sorted(d.iterdir(), key=lambda x: x.name):
                    if not re.match(r"^testa-.*\.(sh|cjs)$", f.name):
                        continue
                    rel = f"{pasta}/{f.name}"
                    if rel in arquivos_status:
                        continue
                    try:
                        if re_nome.search(f.read_text(encoding="utf-8")):
                            vizinhas.append(rel)
                    except (OSError, UnicodeDecodeError):
                        pass
            if vizinhas:
                c.aviso(f"vizinhas de {caminho}: {', '.join(vizinhas)}")

    # ------------------------------------------------------------------
    if principal and Path(principal).is_dir() and norm(principal) != norm(wt):
        c.abre(f"O repo principal foi tocado? ({principal})")
        rc_stp, stp = c.mostra(principal, "status", "--porcelain")
        if rc_stp != 0:
            # D23 (#400): com o stderr fora do stdout, git que falha devolve stdout
            # vazio, que se leria como "principal intacto". Falha aberta nao: 69.
            sys.stderr.write(f"nao-verificavel: git status falhou no repo principal (exit {rc_stp})\n")
            return 69
        linhas_stp = [l for l in (stp or "").split("\n") if l.strip()]

        # O rastro do PROPRIO metodo nao e sujeira do agente: `estado.cjs marcar`
        # grava docs/rainforest/estado/*.json no principal DURANTE o despacho, e ate
        # 2026-08-23 isso reprovava a entrega (Issue #51). A exclusao e estreita e
        # NOMEADA, e o que sai vira aviso com os caminhos: exclusao silenciosa e como
        # uma checagem morre sem ninguem notar.
        linhas_excluidas = [l for l in linhas_stp if EXCLUIDOS.match(caminho_da_linha(l))]
        linhas_nao_excluidas = [l for l in linhas_stp if not EXCLUIDOS.match(caminho_da_linha(l))]
        if linhas_excluidas:
            c.aviso(
                f"{len(linhas_excluidas)} arquivo(s) em docs/rainforest/estado/*.json — rastro "
                "do proprio fluxo, excluido(s) desta checagem: "
                + ", ".join(caminho_da_linha(l) for l in linhas_excluidas[:5])
            )

        if a.sujo_antes:
            sujo_antes_result = caminhosSujoAntes(a.sujo_antes)
            sujo_antes = sujo_antes_result["caminhos"] if sujo_antes_result else set()
            # Compara CONJUNTO DE CAMINHOS, nao a linha inteira: o mesmo arquivo vai de
            # `??` para ` M` sem ninguem ter tocado nele.
            caminhos_sujos = [
                caminho_da_linha(l).replace("\\", "/").lower() for l in linhas_nao_excluidas
            ]
            novo = [p for p in caminhos_sujos if p not in sujo_antes]
            if novo:
                c.falha(
                    f"{len(novo)} arquivo(s) sujo(s) NEW no principal (nao estava antes): " +
                    ", ".join(novo[:5])
                )
            elif linhas_nao_excluidas:
                c.aviso(
                    f"{len(linhas_nao_excluidas)} alteracao(oes) no principal, mas todas ja estavam sujas antes do despacho"
                )
            else:
                c.ok("diretorio principal intacto")
        elif a.paralelo and linhas_nao_excluidas:
            # Modo cruzamento: extrai arquivos que o agente tocou
            arquivos = arquivosAgente(c, wt, a.base, a.commit)
            caminhos_sujos = []
            for l in linhas_nao_excluidas:
                # Descarta 3 primeiros caracteres do status, trata rename
                p = l[3:]
                partes = p.split(" -> ")
                p = partes[-1] if len(partes) > 1 else partes[0]
                caminhos_sujos.append(p.replace("\\", "/").lower())

            cruzamento = [p for p in caminhos_sujos if p in arquivos]

            if cruzamento:
                c.falha(
                    f"{len(cruzamento)} arquivo(s) sujo(s) no principal e tocado(s) pelo agente: " +
                    ", ".join(cruzamento[:5])
                )
            else:
                c.aviso(
                    f"{len(linhas_nao_excluidas)} alteracao(oes) no principal, nenhuma nos arquivos do agente"
                )
        elif linhas_nao_excluidas:
            c.aviso(
                "sem `--sujo-antes` esta metade nao trava; a sujeira abaixo pode ser do agente "
                "ou ja estar aqui — nao da para distinguir. Captura o porcelain ANTES do "
                "despacho e passa com --sujo-antes para ativar esta trava."
            )
        else:
            c.ok("diretorio principal intacto")

        c.abre("O HEAD do repo principal se mexeu?")
        rc_head, head_agora = c.mostra(principal, "rev-parse", "HEAD")
        if rc_head != 0 or not head_agora:
            sys.stderr.write(f"nao-verificavel: git rev-parse HEAD falhou no repo principal (exit {rc_head})\n")
            return 69
        if not a.head_antes:
            c.aviso("sem --head-antes; registre o HEAD antes de despachar para esta checagem valer")
        elif head_agora.startswith(a.head_antes) or a.head_antes.startswith(head_agora):
            c.ok("HEAD do repo principal inalterado")
        else:
            # HEAD mexeu. Verifica se foi avanco (HEAD anterior é ancestral)
            rc_anc, _, _ = c.git(principal, "merge-base", "--is-ancestor", a.head_antes, "HEAD")
            if rc_anc == 0:
                # Avançou: contar commits
                _, contagem = c.mostra(principal, "rev-list", "--count", f"{a.head_antes}..HEAD")
                c.aviso(f"o HEAD do principal avancou {contagem} commit(s) desde o despacho")
            else:
                # Recuo ou movimento lateral: conferir se toca arquivos do agente
                arquivos_novo_head = arquivosAgente(c, principal, a.head_antes, "HEAD")
                arquivos_entrega = arquivosAgente(c, wt, a.base, a.commit)

                # Conferir interseção
                tem_intersecao = bool(arquivos_novo_head & arquivos_entrega)

                if tem_intersecao:
                    # Conflito: o novo HEAD toca arquivos que o agente tocou
                    c.falha(
                        f"o HEAD do repo principal era {a.head_antes} e virou {head_agora[:12]} — "
                        "movimento toca arquivos que o agente editou (conflito). Falha N1 de 2026-08-08."
                    )
                else:
                    # Movimento alheio: o novo HEAD não toca arquivos do agente
                    c.aviso(
                        f"o HEAD do repo principal foi para {head_agora[:12]} (não é avanço), "
                        "mas não toca os arquivos da entrega — outra janela trabalhando"
                    )
    else:
        c.abre("Repo principal")
        c.aviso("nao identifiquei um repo principal distinto do worktree — checagens 4 e 5 puladas")

    # ------------------------------------------------------------------
    # O que o briefing prometeu esta NO COMMIT? `git status --porcelain` da
    # checagem 3 nao lista arquivo ignorado, e `ls`/`cat` do agente provam o
    # disco. So a arvore do commit responde a pergunta que interessa.
    c.abre("O que a tarefa prometia criar esta MESMO no commit?")
    if not a.espera:
        c.aviso("sem --espera; esta checagem so vale se o briefing disser que arquivo a tarefa devia criar")
    else:
        for alvo in a.espera:
            rc_t, dentro = c.mostra(wt, "ls-tree", "-r", "--name-only", a.commit, "--", alvo)
            if rc_t == 0 and dentro:
                c.ok(f"'{alvo}' esta no commit entregue")
                continue
            if not (Path(wt) / alvo).exists():
                c.falha(f"'{alvo}' nao esta no commit e nao existe no disco — a tarefa nao criou o arquivo")
                continue
            rc_ig, regra, _ = c.git(wt, "check-ignore", "-v", "--", alvo)
            porque = (
                f"um .gitignore o excluiu: {regra.splitlines()[0]}"
                if rc_ig == 0 and regra
                else "existe no disco mas nunca foi adicionado ao indice"
            )
            c.falha(
                f"'{alvo}' EXISTE NO DISCO e NAO esta no commit — {porque}. "
                "ls/cat do agente provam o disco, nunca o commit (Issue #4, 2026-08-13)."
            )

    # ------------------------------------------------------------------
    print("\n" + "=" * 66)
    if c.falhas:
        print(f"REPROVADO — {len(c.falhas)} falha(s):")
        for f in c.falhas:
            print(f"  - {f}")
        print("\nNao integre. Se alguma falha for aceitavel, a dispensa e sua, por escrito,")
        print("nesta janela — nunca do agente que produziu a entrega.")
        return 1
    if c.avisos:
        print(f"APROVADO com {len(c.avisos)} aviso(s):")
        for w in c.avisos:
            print(f"  - {w}")
        return 0
    print(f"APROVADO — as {c.n} checagens passaram.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
