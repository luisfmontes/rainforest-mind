# Plano: o formato do CLAUDE.md do projeto vence o das regras 1 e 16 (#793, item 2)

Design: `docs/rainforest/design/2026-12-18-formato-claude-md.md`

## O que não pode quebrar

- O total injetado continua abaixo do teto (`bash hooks/testa-contexto-sessao.sh`).
- A skill continua abaixo de 16 KB (`testa-teto-skills`), e a elaboração da regra 1 abaixo de `REFERENCE_MAX_BYTES`.
- O pacote Codex continua com a âncora (`testa-plugin-codex`), e o mod continua montando (`testa-abertura-mod-config`).

## Tarefas

### 1. Frase de precedência no núcleo da regra 1, porquê na elaboração e caso na bateria [tipo: implementar]
atende: D1, D2, D3
arquivos: `skills/rainforest-mind/SKILL.md`, `skills/rainforest-mind/references/regra-01.md`, `hooks/testa-abertura-fora-git.cjs`, `hooks/testa-contexto-sessao.sh`, `hooks/testa-abertura-mod-config.sh`
depende de: nenhuma
busca:
- repo | rg "Responder tudo, na ordem|CLAUDE.md do projeto" skills hooks | o núcleo da regra 1 mora em skills/rainforest-mind/SKILL.md:57; hooks/testa-abertura-fora-git.cjs já roda o hook real dentro do repo e é onde o caso novo cabe
- catalogo | listar --raiz hooks | reaproveito a função abertura() e a variável dentro de hooks/testa-abertura-fora-git.cjs; nada novo de código
desfecho: estender
mutacao:
  arquivo: `skills/rainforest-mind/SKILL.md`
  de: `vence o desta e o da 16`
  para: `segue o desta e o da 16`
  bateria: `node hooks/testa-abertura-fora-git.cjs`
  fixture: `testa-abertura-fora-git.cjs, caso "hook traz a precedência do CLAUDE.md no núcleo da regra 1"`
prova: `grep -c "vence o desta e o da 16" skills/rainforest-mind/SKILL.md`
pronto quando: `node hooks/testa-abertura-fora-git.cjs` imprime `0 falha(s)` e sai 0. O caso novo exige que o `additionalContext` do hook real, rodado no toplevel do worktree, traga `vence o desta e o da 16` entre `**1. Responder tudo` e `**2.`. Na base, a frase não existe: o `grep -c` da prova sai 1, e a bateria passa sem o caso novo.

Forma:
- **Núcleo da regra 1**, reescrito sem crescer (a folga da 22.1 de `hooks/testa-contexto-sessao.sh` é zero): `N pedidos → N respostas numeradas; antes das ferramentas, só uma linha de intenção. Pergunta é pergunta: avalia e para. Formato do CLAUDE.md vence o desta e o da 16; o conteúdo não cede. Item ou \`Q\` resolvido sai e os demais renumeram do 1; **\`Q\` aberta se reescreve inteira todo turno**.` Os contratos `NUCLEO_ESPERADO` (`hooks/testa-contexto-sessao.sh`) e `nucleoBytes`/`regrasBytes` (`hooks/testa-abertura-mod-config.sh`) seguem o número novo.
- **`references/regra-01.md`** ganha, no fim, um parágrafo com o porquê: o núcleo é o que chega à sessão; um CLAUDE.md que pedia no máximo 10 linhas no celular venceu sem o plugin dizer; o que cede é a forma, e o conteúdo das duas regras continua. Origem: #793 item 2.
- **`hooks/testa-abertura-fora-git.cjs`** ganha o caso `hook traz a precedência do CLAUDE.md no núcleo da regra 1`, sobre a variável `dentro`. O trecho entre `**1. Responder tudo` e `**2.` contém `vence o desta e o da 16`. O comentário do topo cita a #793 item 2.

### 2. Versão e CHANGELOG [tipo: docs]
atende: D4
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1
mutacao: n/a
  motivo: número de versão e texto, sem comportamento.
pronto quando: os dois `plugin.json` e o badge do `README.md` trazem a versão PATCH seguinte à da `main`, lida de `origin/main:.claude-plugin/plugin.json` depois de `git fetch`. O `CHANGELOG.md` abre com ela e cita a #793 item 2. Provado por `node scripts/conferir-versao.cjs` saindo 0.
