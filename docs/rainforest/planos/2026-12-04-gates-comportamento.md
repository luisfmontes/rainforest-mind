# Plano: gates de comportamento (S6 barra Issue que cabia no PR, S8 avisa termo recusado)

Design: docs/rainforest/design/2026-12-04-gates-comportamento.md

## O que não pode quebrar
- `gh issue create` na `main`, com `--repo` de outro repositório, ou com corpo ilegível, passa como hoje.
- Os gates que já leem `gh issue create` (`hooks/gate-fechar-issue.cjs`, `hooks/gate-publicacao-destino.cjs`, `hooks/gate-subagente-sem-gh.cjs`) continuam iguais.
- O Stop de subagente (payload com `agent_id`) e o segundo Stop (`stop_hook_active`) passam sempre.
- As contagens de hooks e peças (`scripts/testa-conferir-categoria.sh`) e a tabela de chaves do setup (`scripts/conferir-setup.cjs` contra `skills/setup/SKILL.md`) continuam fechando.

## Tarefas

### 1. S6: `gh issue create` é barrado quando o corpo cita código que está no diff da branch [tipo: implementar]
atende: D1, D2
prova: `node hooks/testa-gate-issue-no-pr.cjs`
arquivos: `hooks/gate-issue-no-pr.cjs` (novo), `hooks/testa-gate-issue-no-pr.cjs` (novo), `hooks/hooks.json`, `hooks/lib/config.cjs`, `skills/setup/SKILL.md` (linha da chave nova na tabela), `scripts/testa-conferir-categoria.sh` (contagem e comentário), `hooks/testa-titulo-sessao-registro.sh` (emenda do executar: conta PreToolUse e Stop por evento), `scripts/tempos-baterias.json` (se exigir)
depende de: nenhuma
busca:
- repo | grep -n "issue create" hooks/gate-fechar-issue.cjs | como o corpo de `gh issue create` é lido (`--body`, `--body-file`, `-b`, `-F`) e como o corpo ilegível é tratado; reusar a leitura se ela for exportada, senão copiar o mínimo
- repo | grep -n "gate-turno-prometido" hooks/lib/config.cjs skills/setup/SKILL.md scripts/testa-conferir-categoria.sh hooks/hooks.json | os quatro lugares que um gate novo toca
- repo | grep -n "caminhoExecutavel" hooks/lib/resolver-executavel.cjs | git sempre pelo caminho absoluto (`scripts/testa-git-por-nome.sh` barra o nome)
- catalogo | pulado: gate de comando no molde dos que já existem
desfecho: estender
- **Hook novo `hooks/gate-issue-no-pr.cjs`:** PreToolUse de Bash, com `// @categoria: guia` e o bloco `Protege contra:` / `Não protege contra:` no molde dos outros gates.
  - Só age em comando cujo subcomando literal é `gh issue create`.
  - Lê o corpo. Corpo ilegível sai 0.
  - Extrai os caminhos de código citados (D1): extensões `.cjs .js .mjs .ts .sh .py .ps1 .prw .tlpp`, fora de `docs/`, sem bateria (`testa-*`, `test_*`, `*.test.*`), com `:linha` removido.
  - Diff da branch: `merge-base HEAD origin/<padrão>` até `HEAD`, mais `git diff --name-only HEAD`. A padrão vem de `git symbolic-ref refs/remotes/origin/HEAD`, e cai para `main`.
  - Recusa: se algum caminho citado estiver no diff e o corpo não tiver uma linha `^Fora deste PR:\s*\S`, sai 2. A mensagem nomeia o arquivo, diz "corrija na branch do PR em curso" e ensina a linha `Fora deste PR: <motivo>`.
  - Saídas 0 silenciosas (D2):
    - branch padrão ou HEAD destacado;
    - `--repo` diferente do `origin` do cwd;
    - fora de repositório git;
    - `ligado('gate-issue-no-pr')` falso.
  - Todo spawn leva `windowsHide: true`. Git pelo `caminhoExecutavel`.
- **Registro:**
  - entrada em `hooks/hooks.json` (PreToolUse, matcher Bash, no molde dos outros);
  - chave `gate-issue-no-pr` em `hooks/lib/config.cjs` (`boolean`, padrão `true`);
  - linha da chave na tabela de `skills/setup/SKILL.md`;
  - contagem e comentário datado em `scripts/testa-conferir-categoria.sh`.
- **Bateria nova `hooks/testa-gate-issue-no-pr.cjs`:** caixa em `fs.mkdtempSync` fora do repo, com `git init`, um bare como `origin` com `main` e uma branch `fluxo/x` que edita `scripts/a.cjs`. O hook roda por `spawnSync` com payload PreToolUse. Casos:
  - A: corpo cita `scripts/a.cjs:12` → exit 2, e a mensagem cita `scripts/a.cjs` e `Fora deste PR:`.
  - B: o mesmo corpo com a linha `Fora deste PR: outro repo de cliente` → exit 0.
  - C: corpo cita `scripts/b.cjs`, fora do diff → exit 0.
  - D: corpo cita só `docs/design.md` e `scripts/testa-a.sh` → exit 0.
  - E: na `main` → exit 0.
  - F: `--repo outro/repo` → exit 0.
  - G: `--body-file` com arquivo que contém o corpo do A → exit 2.
  - H: arquivo editado e não commitado (`scripts/c.cjs`) citado → exit 2.
  - I: chave desligada no config da caixa → exit 0.

mutacao:
  arquivo: `hooks/gate-issue-no-pr.cjs`
  de: `if (citadosNoDiff.length && !liberado)`
  para: `if (false)`
  bateria: `node hooks/testa-gate-issue-no-pr.cjs`
pronto quando: `node hooks/testa-gate-issue-no-pr.cjs` sai 0, e com a mutação A, G e H falham. `bash scripts/testa-conferir-categoria.sh` e `node scripts/conferir-setup.cjs` saem 0.

### 2. S8: aviso de termo recusado no Stop [tipo: implementar]
atende: D3, D4
prova: `node hooks/testa-aviso-termo-recusado.cjs`
arquivos: `hooks/aviso-termo-recusado.cjs` (novo), `hooks/termos-recusados.json` (novo), `hooks/testa-aviso-termo-recusado.cjs` (novo), `hooks/hooks.json`, `hooks/lib/config.cjs`, `skills/setup/SKILL.md`, `scripts/testa-conferir-categoria.sh`, `scripts/tempos-baterias.json` (se exigir)
depende de: 1
busca:
- repo | grep -n "stop_hook_active\|agent_id\|transcript_path\|function" hooks/gate-turno-prometido.cjs | como um Stop lê o último texto do assistente no turno e sai com o aviso
- catalogo | pulado: Stop no molde do gate-turno-prometido
desfecho: estender
- **`hooks/termos-recusados.json`:** lista de objetos `{ "termo", "uso", "exclusoes", "flags", "motivo", "fonte" }`. Entra só SmartClient, com as regex da variante estreita medida (63 disparos, cerca de 7% de falso positivo):
  - `uso`: `\b(?:no|do|pelo|via|abr[ae]|abra o|use o|usar o|teste no|testar no|rod\w+ (?:no|do|pelo)|execut\w+ (?:no|do|pelo)|alguém no|ao abrir o|instalado)\s+(?:o\s+)?smart\s?client`
  - `exclusoes`: duas regex, e casar qualquer uma na mesma frase cancela.
    - negação: `\b(sem|removid\w*|remov\w*|n[aã]o existe|n[aã]o mais|deixou|tirar|sai o|s[oó] o webapp|em vez d|ao inv[eé]s|n[aã]o,? smartclient|premissa)\b`
    - meta: `semear|obs-|tdn\.totvs|\]\(http|:\d{4,5}\b`
  - `flags`: `i`
  - `motivo`: "SmartClient desktop não existe mais: o Protheus é só web (WebApp). Verificar Protheus é caso de navegador."
  - `fonte`: "memória smartclient-so-web"
- **Hook novo `hooks/aviso-termo-recusado.cjs`:** Stop, com `// @categoria: sensor`.
  - Lê o texto do assistente do turno como o `gate-turno-prometido` faz, e ignora bloco de código e código inline.
  - Divide o texto em frases. Para cada termo, a frase que casa `uso` e nenhuma `exclusoes` dispara: imprime em stdout `{"decision":"block","reason":"<termo>: <motivo> (fonte: <fonte>). Reescreva a frase, ou siga se a menção era legítima."}` e sai 0.
  - Saídas 0 silenciosas:
    - `stop_hook_active === true`;
    - payload com `agent_id`;
    - `ligado('aviso-termo-recusado')` falso;
    - lista ou transcrito ilegível, com aviso no stderr.
- **Registro:** igual à tarefa 1, com a chave `aviso-termo-recusado` (`boolean`, padrão `true`) e evento Stop no `hooks.json`.
- **Bateria nova `hooks/testa-aviso-termo-recusado.cjs`:** transcrito sintético em caixa fora do repo. Casos:
  - A: "Rode a rotina no SmartClient do P12." → `decision: block`, com `SmartClient` e `WebApp` no reason.
  - B: "O SmartClient foi removido da premissa." → nada.
  - C: o termo só em bloco de código → nada.
  - D: `stop_hook_active: true` com o texto do A → nada.
  - E: payload com `agent_id` → nada.
  - F: lista em JSON inválido → sai 0, sem `decision`.
  - G: o turno anterior do transcrito tem o termo, e o turno atual não → nada.

mutacao:
  arquivo: `hooks/aviso-termo-recusado.cjs`
  de: `if (casou)`
  para: `if (false)`
  bateria: `node hooks/testa-aviso-termo-recusado.cjs`
pronto quando: `node hooks/testa-aviso-termo-recusado.cjs` sai 0, e com a mutação o caso A falha. `bash scripts/testa-conferir-categoria.sh` e `node scripts/conferir-setup.cjs` saem 0.

### 3. Versão 2.23.0, documentação dos dois gates e registro dos descartados [tipo: docs]
atende: D1, D2, D3, D4, D5, D6
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md` (selo da versão e um parágrafo por gate no lugar em que o README lista os gates), `CHANGELOG.md`, `docs/travas-mecanicas.md` (um parágrafo por gate, no molde do `gate-turno-prometido`), `docs/rainforest/pesquisas/2026-12-04-gates-comportamento-medicao.md`
depende de: 2
- Versão 2.23.0 (MINOR, porque são dois gates novos).
- O CHANGELOG diz o que muda para quem usa: a Issue de defeito que cabe no PR é barrada, e o termo recusado vira aviso. Diz também que o S1 e o S4 foram medidos e descartados, com ponteiro para a pesquisa.

mutacao: n/a
  motivo: só texto e versão
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.23.0 nos dois, `node scripts/conferir-versao.cjs` sai 0, e `grep -c "gate-issue-no-pr\|aviso-termo-recusado" docs/travas-mecanicas.md` dá 2 ou mais.
