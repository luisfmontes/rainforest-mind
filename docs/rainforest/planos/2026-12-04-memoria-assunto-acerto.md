# Plano: acerto da memória por assunto

Design: docs/rainforest/design/2026-12-04-memoria-assunto-acerto.md

## O que não pode quebrar
- Os dois hooks continuam com a falha calada: qualquer erro sai com exit 0 e sem injeção.
- `Contexto: cego` continua desligando os dois blocos e também a linha da D3.
- O glossário do subagente continua entrando antes da memória.
- A abertura e o padrão `max = 3` de `buscarPorAssunto` não mudam.

## Tarefas

### 1. Busca limpa no subagente, corte em 2 e linha de busca ativa [tipo: implementar]
atende: D1, D2, D3, D4
prova: `node hooks/testa-memoria-assunto-acerto.cjs`
arquivos: `hooks/lib/memoria-assunto.cjs`, `hooks/memoria-assunto-agente.cjs`, `hooks/memoria-assunto-prompt.cjs`, `hooks/testa-memoria-assunto-acerto.cjs`, `hooks/testa-memoria-assunto-agente.cjs`, `hooks/testa-memoria-assunto-prompt.cjs`, `hooks/testa-glossario-agente.cjs`, `hooks/testa-leitores-canonicos.cjs`, `scripts/tempos-baterias.json`
depende de: nenhuma
busca:
- repo | grep -n "function construirQueryAssunto\|function buscarPorAssunto\|module.exports" hooks/lib/memoria-assunto.cjs | onde entram limparBriefing e MAX_ASSUNTO
- repo | grep -n "buscarPorAssunto(" hooks/memoria-assunto-agente.cjs hooks/memoria-assunto-prompt.cjs | as duas chamadas com max: 3
- repo | grep -n "length === 3" hooks/testa-memoria-assunto-agente.cjs hooks/testa-memoria-assunto-prompt.cjs | as afirmações que fixam 3 linhas
- catalogo | pulado: ajuste de consulta e de teto num hook que já existe
desfecho: estender
- Em `hooks/lib/memoria-assunto.cjs`:
  - `const MAX_ASSUNTO = 2;` e `function limparBriefing(texto)`. A função devolve o texto sem os tokens (`[\p{L}\p{N}]+`) que têm dígito, sem os de menos de 3 caracteres e sem os da lista `PALAVRAS_DE_BRIEFING`, comparados em minúsculas: `rode`, `rodar`, `cole`, `colada`, `colado`, `destrutivo`, `edite`, `commite`, `toque`, `evite`, `faça`, `severidade`, `veredito`, `alta`, `media`, `média`, `baixa`, `achados`, `literal`, `briefing`.
  - Exporte `MAX_ASSUNTO`, `limparBriefing` e `PALAVRAS_DE_BRIEFING`.
- Em `hooks/memoria-assunto-agente.cjs`:
  - a chamada passa a ser `buscarPorAssunto(conexao, limparBriefing(prompt), { projetoAtual: canonico, jaServidos: new Set(), max: MAX_ASSUNTO })`;
  - depois dos blocos, acrescente sempre (fora do `Contexto: cego`) a linha `Memória de outro assunto: node "<caminho>" buscar --texto "<termos>"`. O `<caminho>` é `path.join(__dirname, '..', 'scripts', 'memoria.cjs')` com as barras trocadas por `/`. Com isso, `blocos` nunca fica vazio fora do modo cego.
- Em `hooks/memoria-assunto-prompt.cjs`: `max: MAX_ASSUNTO`. A consulta continua com o pedido cru.
- Bateria nova `hooks/testa-memoria-assunto-acerto.cjs` (`// @categoria: sensor`), no molde de `hooks/testa-memoria-assunto-agente.cjs`: caixa com o `criarSchema` real, hook pelo processo real com `RFM_ROOT` e `windowsHide: true`, sem tocar `~/.rainforest`. Casos:
  - A: `limparBriefing('Rode o diff 3478f06 e cole a saída; régua utilidade linha 284')` não contém `3478f06`, `284`, `rode`, `cole`, `o` nem `e`, e contém `régua` e `utilidade`.
  - B: na caixa há duas memórias, uma com o termo raro `zarquon` e outra com `rode cole destrutivo severidade 3478f06`. O briefing `Rode, cole a saída, git destrutivo proibido, severidade alta. Hash 3478f06. Assunto: zarquon` injeta a de `zarquon` e não a outra.
  - C: com 4 memórias que casam, o hook do subagente injeta no máximo 2.
  - D: o hook do pedido, com 4 memórias que casam, injeta no máximo 2.
  - E: briefing sem memória que case ainda devolve `updatedInput` com a linha `Memória de outro assunto: node "` e `memoria.cjs" buscar --texto`.
  - F: briefing com a linha `Contexto: cego` não devolve nada (stdout vazio).
- Em `hooks/testa-memoria-assunto-agente.cjs` e `hooks/testa-memoria-assunto-prompt.cjs`, as afirmações de 3 linhas passam a 2 (via `MAX_ASSUNTO`). Os casos do agente que esperavam stdout vazio sem memória passam a esperar só a linha da D3.
- Em `scripts/tempos-baterias.json`, a entrada `"hooks/testa-memoria-assunto-acerto.cjs": 5`.
- Comentário de bateria `.sh` nunca cita outra bateria pelo nome com extensão.

mutacao:
  arquivo: `hooks/memoria-assunto-agente.cjs`
  de: `buscarPorAssunto(conexao, limparBriefing(prompt),`
  para: `buscarPorAssunto(conexao, prompt,`
  bateria: `node hooks/testa-memoria-assunto-acerto.cjs`
pronto quando: `node hooks/testa-memoria-assunto-acerto.cjs`, `node hooks/testa-memoria-assunto-agente.cjs`, `node hooks/testa-memoria-assunto-prompt.cjs` e `node hooks/testa-memoria-assunto.cjs` saem 0, e com a mutação o caso B falha.

### 2. Versão 2.24.0 e nota [tipo: docs]
atende: D1, D2, D3
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `README.en.md`, `CHANGELOG.md`, `docs/runtime-e-orcamento.md`
depende de: 1
- A versão 2.24.0 é MINOR: muda o comportamento dos dois hooks.
- Onde o README, o README.en ou o `docs/runtime-e-orcamento.md` disserem que o canal do assunto injeta até 3 memórias, passa a ser 2. Acrescente a limpeza do briefing e a linha de busca ativa do subagente.

mutacao: n/a
  motivo: só texto e versão
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.24.0 nos dois, e `node scripts/conferir-versao.cjs` sai 0.
