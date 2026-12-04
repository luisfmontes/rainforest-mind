# Plano: marcar plano ok recusa doc declarado que não existe (#771)

Design: docs/rainforest/design/2026-12-04-plano-ausente.md

## O que não pode quebrar
- `marcar --estagio plano --status ok` sem `--json`, ou com JSON sem `doc` e sem `arquivo`, segue gravando como hoje (as baterias de `scripts/testa-estado.sh` dependem disso).
- `marcar --estagio plano --status ok --json '{"arquivo":"<ausente>"}'` segue recusando.
- `marcar --estagio design` segue igual.

## Tarefas

### 1. A checagem de arquivo declarado lê `doc` no plano [tipo: implementar]
atende: D1, D2
prova: `bash scripts/testa-plano-doc-ausente.sh`
arquivos: `scripts/estado.cjs`, `scripts/testa-plano-doc-ausente.sh` (novo), `scripts/tempos-baterias.json` (se exigir)
depende de: nenhuma
busca:
- repo | grep -n "const campo = estagio === 'plano'" scripts/estado.cjs | a linha que só lê `arquivo` no plano
- repo | grep -n "^cp " scripts/testa-estado-so-estado.sh | a caixa com todas as libs que o estado.cjs exige (molde para a bateria nova)
- catalogo | pulado: troca de condição numa checagem que já existe
desfecho: estender
- Em `scripts/estado.cjs`, `const campo = estagio === 'plano' ? 'arquivo' : (extra['doc'] ? 'doc' : 'arquivo');` passa a `const campo = extra['doc'] ? 'doc' : 'arquivo';`, o mesmo critério nos dois estágios.
- **Bateria nova `scripts/testa-plano-doc-ausente.sh`.** A caixa sai de `mktemp -d` fora do repo e copia o `estado.cjs` com as libs, um `cp` por arquivo, no molde de `scripts/testa-estado-so-estado.sh`. O fluxo de cada caso é `iniciar` e `marcar design aprovado`, sem doc. Casos:
  - A: `marcar plano ok --json '{"doc":"docs/rainforest/planos/nao-existe.md"}'` → exit 2, e a saída contém `RECUSADO` e `declarado em 'doc'`.
  - B: `marcar plano ok --json '{"arquivo":"docs/rainforest/planos/nao-existe.md"}'` → exit 2.
  - C: `marcar plano ok`, sem `--json` → exit 0.
  - D: com o arquivo criado na caixa, `marcar plano ok --json '{"doc":"docs/rainforest/planos/p.md"}'` → não recusa por `declarado em`. Exit 0, ou uma recusa de outra checagem que não cite `declarado em`.

mutacao:
  arquivo: `scripts/estado.cjs`
  de: `const campo = extra['doc'] ? 'doc' : 'arquivo';`
  para: `const campo = estagio === 'plano' ? 'arquivo' : (extra['doc'] ? 'doc' : 'arquivo');`
  bateria: `bash scripts/testa-plano-doc-ausente.sh`
pronto quando: `bash scripts/testa-plano-doc-ausente.sh` sai 0, e com a mutação o caso A falha. `node scripts/conferir-caixas.cjs --base origin/main` dá 0 achados novos.

### 2. Versão 2.23.1 e nota [tipo: docs]
atende: D1
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md` (selo da versão), `CHANGELOG.md`
depende de: 1
- Versão 2.23.1 (PATCH, porque é conserto).

mutacao: n/a
  motivo: só texto e versão
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.23.1 nos dois, e `node scripts/conferir-versao.cjs` sai 0.
