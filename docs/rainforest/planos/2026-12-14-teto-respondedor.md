# Plano: teto de despachos não conta o respondedor da vigia do WhatsApp (#805)

Design: docs/rainforest/design/2026-12-14-teto-respondedor.md

## O que não pode quebrar
- Todo outro despacho do fluxo ativo segue contando e negando no teto como hoje: as seções existentes de `hooks/testa-gate-teto-despachos.cjs` seguem verdes.
- Contador ou teto ilegível segue negando qualquer outro agente (D12 do flaky-teto).
- Fora de fluxo, o hook segue saindo 0 sem contar.

## Tarefas

### 1. O hook isenta os dois nomes exatos do respondedor, com seção nova na bateria [tipo: implementar]
atende: D1, D2, D3, D4, D5
prova-na-base: verde — a seção nova entra numa bateria que já existe e passa na base; a prova de que ela morde é a catraca de mutação abaixo, mais a segunda mutação (casamento alargado) conferida à parte
arquivos: `hooks/gate-teto-despachos.cjs`, `hooks/testa-gate-teto-despachos.cjs`
depende de: nenhuma
busca:
- repo | grep -n "function agenteDoFluxoRainforest" hooks/portaria.cjs | molde de casamento exato por nome com prefixo fixo (D1)
- repo | grep -n "tool_name !== \"Agent\"" hooks/gate-teto-despachos.cjs | o ponto de inserção, logo depois da checagem de tool_name (D2)
- repo | grep -n "function payload" hooks/testa-gate-teto-despachos.cjs | molde do payload real com cwd trocado; Object.assign raso exige trocar tool_input inteiro
- catalogo | pulado: condição nova de saída num hook que já existe, sem função a reusar
desfecho: estender
- Em `hooks/gate-teto-despachos.cjs`: a constante `AGENTES_FORA_DO_TETO = new Set(["whatsapp-respondedor", "whatsapp:whatsapp-respondedor"])` e a função `foraDoTeto(payload)`. Ela devolve true quando `payload.tool_input.subagent_type` é string e está no conjunto, sem normalizar prefixo.
- Em `main()`, logo depois da checagem de `tool_name`: `if (foraDoTeto(payload)) process.exit(0);`. Vem antes de `raizDoProjeto`, do resolvedor de fluxo, do teto e do contador (D2), e vale com ou sem `agent_id` (D3).
- O cabeçalho do hook ganha a exceção: conta todo despacho do fluxo ativo, menos o do respondedor da vigia do WhatsApp (#805, emenda da D10 do flaky-teto).
- **Seção nova em `hooks/testa-gate-teto-despachos.cjs`**, no molde das outras: repo-caixa, fluxo aberto, payload da janela real com `tool_input` trocado inteiro (`{ ...p.tool_input, subagent_type }`).
  - Com o contador gravado no teto (`{"total": 40}`): `whatsapp-respondedor` sai 0 e o contador segue 40; `whatsapp:whatsapp-respondedor` sai 0 e o contador segue 40; o payload de subagente (com `agent_id`) do respondedor sai 0.
  - Abaixo do teto (contador ausente): o respondedor sai 0 e o contador continua ausente.
  - Contador corrompido (`nao e json`): o respondedor sai 0 e o arquivo fica byte a byte igual.
  - Negativos no teto: `outro:whatsapp-respondedor`, `whatsapp-respondedor-x` e `rainforest-mind:executor` saem 2.

mutacao:
  arquivo: `hooks/gate-teto-despachos.cjs`
  de: `if (foraDoTeto(payload)) process.exit(0);`
  para: `if (false && foraDoTeto(payload)) process.exit(0);`
  bateria: `node hooks/testa-gate-teto-despachos.cjs`
  fixture: `testa-gate-teto-despachos.cjs, seção do respondedor (casos positivos no teto, abaixo do teto e com contador corrompido)`
pronto quando: com o payload real de `Agent` da janela trocando só `subagent_type` para `whatsapp-respondedor`, num repo com fluxo aberto e contador `{"total": 40}`, o `node hooks/gate-teto-despachos.cjs` sai 0 e o contador segue 40, enquanto `rainforest-mind:executor` no mesmo repo sai 2. Provado por `node hooks/testa-gate-teto-despachos.cjs` saindo 0 com `falhou: 0`. Com a mutação do plano, os casos positivos saem `FALHA` e o exit é 1. Com a segunda mutação (`AGENTES_FORA_DO_TETO.has(nome)` → `nome.endsWith("whatsapp-respondedor")`), conferida por `node scripts/conferir-mutacao.cjs`, o caso negativo `outro:whatsapp-respondedor` sai `FALHA`. Parada: a isenção vale só para os dois nomes exatos.

### 2. Versão 2.31.0, README e CHANGELOG [tipo: docs]
atende: D6
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1
- Versão 2.31.0 (MINOR, porque o contrato do teto muda de forma).
- README: a linha do `gate-teto-despachos.cjs` na tabela de travas diz que o respondedor da vigia do WhatsApp não conta.
- CHANGELOG: uma entrada 2.31.0 citando a #805.

mutacao: n/a
  motivo: só texto e versão
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.31.0 nos dois. `node scripts/conferir-versao.cjs` sai 0. `grep -n "whatsapp-respondedor" README.md` acha a linha do teto.
