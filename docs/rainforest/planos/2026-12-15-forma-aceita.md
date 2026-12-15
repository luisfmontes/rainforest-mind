# Plano: forma aceita pelos gates chega antes da recusa

Design: docs/rainforest/design/2026-12-15-forma-aceita.md

## O que não pode quebrar
- As constantes congeladas da abertura (`ORCAMENTO_BYTES`, `NUCLEOS_MAX_BYTES`, `FOCO_MAX_BYTES`, `FOCO_MIN_BYTES`) e o payload do `foco-session-start.cjs` ficam byte a byte como estão.
- Nenhum gate muda de comportamento: nenhum `hooks/gate-*.cjs` é editado.
- Abertura e despacho de subagente seguem saindo 0 com payload ilegível.

## Tarefas

### 1. Hook `forma-gates.cjs` nos dois eventos, com bateria que passa as formas pelos gates [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6
prova: `node hooks/testa-forma-gates.cjs`
arquivos: `hooks/forma-gates.cjs`, `hooks/testa-forma-gates.cjs`, `hooks/hooks.json`, `hooks/testa-ferramentas-nao-toca-abertura.sh`, `hooks/testa-titulo-sessao-registro.sh`, `scripts/testa-conferir-categoria.sh`, `scripts/baterias-obrigatorias.txt`, `scripts/orcamento.cjs`
depende de: nenhuma
busca:
- repo | grep -n "hookEventName" hooks/idioma-session-start.cjs hooks/escada-subagente.cjs | moldes de SessionStart e SubagentStart com additionalContext
- repo | grep -n "SessionStart continua com" hooks/testa-ferramentas-nao-toca-abertura.sh | contagem de hooks da abertura, que sobe de 8 para 9
- catalogo | pulado: o hook só monta texto fixo, sem função a reusar
desfecho: construir
- `hooks/forma-gates.cjs` recebe o evento por argumento, escrito no `hooks.json`, e não lê o stdin. Com `SubagentStart`, emite só a forma do commit. Com `SessionStart`, emite commit, merge e corpo de PR. Argumento ausente ou desconhecido: sai 0 sem imprimir. (Emenda da revisão: ninguém no repo tinha visto um payload real de `SubagentStart`, e campo ausente calaria o aviso sem denúncia.)
- Cada comando prescrito aparece inteiro entre crases no texto, com `<...>` nos marcadores.
- Registro em `hooks/hooks.json`: grupo novo ao fim de `SessionStart`, sem matcher, e no grupo existente de `SubagentStart`, depois do `escada-subagente.cjs`.
- A bateria extrai os comandos entre crases da saída real do hook, troca os marcadores por valores de teste e roda cada um nos gates `gate-mensagem-commit`, `gate-staging-total`, `gate-git-verificacao` e `gate-fechar-issue`, com `gh` de mentira no PATH. Todos saem 0. Controles que saem 2: assunto de 73 colunas, `git commit -F -` sem heredoc, merge com `GH_REPO=` na frente e `--body-file` com variável.
- A bateria confere os tetos (600 B e 350 B), que o subagente não recebe forma de `gh`, e os casos de D6.

mutacao:
  arquivo: `hooks/forma-gates.cjs`
  de: `git commit -F <arquivo>`
  para: `git commit -F -`
  bateria: `node hooks/testa-forma-gates.cjs`
  fixture: `testa-forma-gates.cjs, seção "formas prescritas passam nos gates"`
pronto quando: com `node hooks/forma-gates.cjs SessionStart`, o comando que o `hooks.json` roda, o `additionalContext` traz as três formas em até 600 B, e com `SubagentStart` traz só a do commit em até 350 B — provado por `node hooks/testa-forma-gates.cjs` devolvendo `0 falha(s)`. Parada: a bateria cobre as formas prescritas, não todas as que os gates aceitam.

### 2. Medidor de recusas `scripts/medir-recusas.cjs` [tipo: implementar]
atende: D7
prova: `node scripts/testa-medir-recusas.cjs`
arquivos: `scripts/medir-recusas.cjs`, `scripts/testa-medir-recusas.cjs`, `scripts/baterias-obrigatorias.txt`
depende de: 1
busca:
- repo | grep -ln "projects" scripts/medir-injecao.py | mede entrega de hook, não recusa de gate
- catalogo | pulado: leitura de transcrito por tool_use_id não existe como função exportada no repo
desfecho: construir
- `node scripts/medir-recusas.cjs [--dias 30] [--raiz <pasta de transcritos>] [--json]`. Para cada forma (`titulo`, `stdin`, `merge`, `corpo-variavel`) devolve recusas, tentativas e taxa, antes e depois de o transcrito ter visto a recusa.
- Classifica pela linha do motivo, nunca pela mensagem inteira. Conta cada `tool_use_id` uma vez, porque sessão retomada repete linhas. Só lê.
- Raiz inexistente ou `--dias` inválido: exit 1 com a mensagem.

mutacao:
  arquivo: `scripts/medir-recusas.cjs`
  de: `recusa: /^Motivo: assunto com \d+ colunas/m`
  para: `recusa: /colunas/`
  bateria: `node scripts/testa-medir-recusas.cjs`
  fixture: `testa-medir-recusas.cjs, caso "recusa de stdin cita 72 colunas e nao conta como titulo"`
pronto quando: com os transcritos reais de `~/.claude/projects`, `node scripts/medir-recusas.cjs --dias 30` imprime as quatro formas com recusas e tentativas — provado por `node scripts/testa-medir-recusas.cjs` devolvendo `0 falha(s)` e pela saída real colada na integração.

### 3. Versão 2.32.0, README e CHANGELOG [tipo: docs]
atende: D1, D7
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`, `docs/pontes.md`
depende de: 1, 2
- Versão 2.32.0 (MINOR: hook e comando novos).
- README: parágrafo dos hooks que avisam sem barrar ganha o `forma-gates.cjs`, com os dois eventos e os dois tetos. O `medir-recusas.cjs` entra com uma linha de uso.
- CHANGELOG: entrada 2.32.0 com os números da medição do design.

mutacao: n/a
  motivo: só texto e versão
pronto quando: os tetos e as taxas escritos no README e no CHANGELOG são os do design — provado por `node scripts/conferir-versao.cjs` saindo 0 e pela leitura do diff contra a tabela de medição do design.
