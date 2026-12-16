# Plano: teto de despachos conta por sessão dentro do fluxo (#812)

Design: docs/rainforest/design/2026-12-16-teto-sessao.md

## O que não pode quebrar
- Laço dentro de uma sessão continua negado no teto, na janela e em subagente.
- Contador, teto declarado ou liberação ilegível continua negando com exit 2 (D12 do flaky-teto).
- O respondedor da vigia do WhatsApp segue fora da conta (#805).
- Fora de fluxo, o hook segue saindo 0 sem contar.

## Tarefas

### 1. O hook compara o teto com a contagem da sessão, com casos novos nas duas baterias [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6, D7
prova-na-base: verde — os casos novos entram em baterias que já existem e passam na base; a prova de que mordem é a catraca de mutação abaixo
arquivos: `hooks/gate-teto-despachos.cjs`, `hooks/testa-gate-teto-despachos.cjs`, `hooks/testa-gate-teto-declarado.cjs`
depende de: nenhuma
busca:
- repo | grep -rn "session_id" hooks/lib | `hooks/lib/transcrito-subagente.cjs` já lê o session_id do payload como string; nenhuma função de contagem por sessão
- repo | grep -n "Number.isSafeInteger" hooks/gate-teto-despachos.cjs | a validação do total, molde da validação da contagem da sessão
- catalogo | pulado: mudança de comparação num hook que já existe, sem função a reusar
desfecho: estender
- `sessaoDe(payload)`: devolve o `session_id` quando casa `^[A-Za-z0-9-]{1,128}$`, senão `null`.
- Dentro da trava: `total` é lido como hoje. `sessoes` ausente vale `{}`; presente e não objeto nega. A contagem da sessão é a propriedade própria, 0 quando ausente, e nega se não for inteiro não negativo.
- A comparação usa a contagem da sessão; sem sessão utilizável, usa o `total`.
- A gravação soma 1 no `total` e 1 na sessão.
- A mensagem de negação diz "nesta sessao" e o total do fluxo, e mantém `tarefas do plano: N`.

mutacao:
  arquivo: `hooks/gate-teto-despachos.cjs`
  de: `const usados = sessao === null ? total : daSessao;`
  para: `const usados = total;`
  bateria: `node hooks/testa-gate-teto-despachos.cjs`
  fixture: `testa-gate-teto-despachos.cjs, seção 15 (sessão nova com total acima do teto e arquivo antigo sem sessoes)`
pronto quando: num repo com fluxo aberto e contador `{"total":60,"sessoes":{"outra":60}}`, o payload real de `Agent` da janela sai 0 e o arquivo fica com total 61 e 1 na sessão do payload; com `{"total":40,"sessoes":{"<sessão do payload>":40}}` sai 2. Provado por `node hooks/testa-gate-teto-despachos.cjs` e `node hooks/testa-gate-teto-declarado.cjs` saindo 0 com `falhou: 0`. Com a mutação do plano, os casos de sessão nova saem `FALHA` e o exit é 1. Com a segunda mutação (`const usados = sessao === null ? total : daSessao;` para `const usados = daSessao;`), conferida por `node scripts/conferir-mutacao.cjs`, o caso sem `session_id` sai `FALHA`.

### 2. Versão 2.33.0 e os textos que dizem "conta cumulativa por fluxo" [tipo: docs]
atende: D8
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `README.en.md`, `CHANGELOG.md`, `docs/travas-mecanicas.md`, `skills/plano/references/teto-despachos.md`, `skills/revisar/references/laco.md`
depende de: 1
- Versão 2.33.0 nos dois `plugin.json`.
- A linha do `gate-teto-despachos.cjs` nos dois README e em `docs/travas-mecanicas.md`, e as duas referências de skill, dizem que a conta é por sessão dentro do fluxo.
- CHANGELOG: entrada 2.33.0 citando a #812.

mutacao: n/a
  motivo: só texto e versão
pronto quando: `node scripts/conferir-versao.cjs` sai 0, `grep -c '2.33.0' .claude-plugin/plugin.json .codex-plugin/plugin.json` dá 1 em cada, e `git grep -n -i "cumulativa por fluxo\|cumulativa do fluxo inteiro\|cumulative count over the whole flow" -- README.md README.en.md docs/travas-mecanicas.md skills` não acha nada.
