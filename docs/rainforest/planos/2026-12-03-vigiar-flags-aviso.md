# Plano: vigiar, repassar --com-aviso e --sem-aviso

Design: docs/rainforest/design/2026-12-03-vigiar-flags-aviso.md

## O que não pode quebrar
- O repasse do `--chamado` e do `--auto` no passo 3 da skill.
- Os tetos de skill (`scripts/testa-teto-skills.sh`), os bytes injetados na abertura (`hooks/testa-abertura-mod-config.sh`) e o pacote Codex (`scripts/testa-plugin-codex.sh`).

## Tarefas

### 1. A skill e o comando citam as duas flags [tipo: docs]
atende: D1
arquivos: `skills/vigiar/SKILL.md`, `commands/vigiar.md`, `.claude-plugin/plugin.json` e `.codex-plugin/plugin.json` (versão 2.21.1), `README.md` (selo da versão), `CHANGELOG.md`
depende de: nenhuma
- **`skills/vigiar/SKILL.md`, passo 3:** a frase dos argumentos do usuário passa a incluir `--com-aviso` ou `--sem-aviso` quando ele o deu, que escolhe o rodapé no passo 6 do `vigiar.md`.
- **`commands/vigiar.md`:** o `argument-hint` mostra `[--auto [--chamado <chave>] [--com-aviso|--sem-aviso]]`.
- **Versão:** 2.21.1, com a nota no `CHANGELOG.md`.

mutacao: n/a
  motivo: só instrução em texto; nenhum código lê a frase do passo 3 nem o argument-hint
pronto quando: `grep -c -F -- "--com-aviso" skills/vigiar/SKILL.md` dá 1 ou mais, `grep -c -F -- "--sem-aviso" commands/vigiar.md` dá 1 ou mais, `grep -c -F -- "--chamado" skills/vigiar/SKILL.md` dá 1 ou mais, `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e `bash scripts/testa-plugin-codex.sh` saem 0.
