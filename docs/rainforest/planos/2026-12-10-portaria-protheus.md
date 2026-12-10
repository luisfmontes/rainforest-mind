# Plano: portaria barra agentes do fluxo rainforest em repositório Protheus (#795)

Design: docs/rainforest/design/2026-12-10-portaria-protheus.md

## O que não pode quebrar
- Repositório sem trilho, ou com trilho rainforest, despacha `executor`, `revisor`, `planejador` e `tester` como hoje: as baterias `hooks/testa-portaria-*.cjs` existentes seguem verdes.
- `protheus:protheus-implementer` em repositório Protheus segue passando pela regra do `protheusLibera` (zerar-issues-21 D2), sem mudança.
- A negação de agente-folha continua vindo antes de todas: a recusa nova entra **depois** dela.

## Tarefas

### 1. Portaria nega os quatro agentes do fluxo rainforest em repositório Protheus [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6
prova: `node hooks/testa-portaria-protheus.cjs`
arquivos: `hooks/portaria.cjs`, `hooks/testa-portaria-protheus.cjs` (novo), `hooks/testa-portaria-fluxo-pulado.cjs`, `scripts/tempos-baterias.json` (se exigir)
depende de: nenhuma
busca:
- repo | grep -n "function detectarTrilhoFluxo" hooks/portaria.cjs | o critério de trilho que a portaria já tem (D1 reusa)
- repo | grep -n "agenteFolhaLigado(raiz)" hooks/portaria.cjs | o ponto de inserção, logo depois da checagem de folha (D3)
- repo | grep -n "function novoRepo" hooks/testa-portaria-fluxo-pulado.cjs | molde da bateria: repo git real em mkdtemp, RFM_ROOT na caixa
- catalogo | pulado: condição nova numa decisão que já existe, sem função a reusar além de detectarTrilhoFluxo
desfecho: estender
- Em `hooks/portaria.cjs`, uma constante `AGENTES_DO_FLUXO_RAINFOREST = new Set(["planejador", "executor", "revisor", "tester"])` e uma função `agenteDoFluxoRainforest(bruto)`. Ela devolve true quando o nome bruto é `rainforest-mind:<x>` ou `<x>` nu, com `<x>` no conjunto. Nome com outro prefixo (`protheus:...`) devolve false.
- Logo depois do bloco de agente-folha em `main()`: se `detectarTrilhoFluxo(raiz) === "protheus"` e `agenteDoFluxoRainforest(nomeAgenteBruto)`, monta a mensagem com o equivalente (D4), chama `gravarDespacho(raiz, "deny", nomeAgente, estagioLog, sessao, motivo)` e depois `negar(motivo)`. A mensagem cita: `/protheus:plan`, `/protheus:implement` (`protheus-implementer`), `protheus-reviewer`/`protheus-spec-reviewer`, `/protheus:test-web` ou `/protheus:qa`, e a saída `docs/rainforest/estado/` (repositório misto).
- **Bateria nova `hooks/testa-portaria-protheus.cjs`**, no molde de `testa-portaria-fluxo-pulado.cjs`: repo git real em `mkdtemp`, `RFM_ROOT` na caixa, payload `PreToolUse` de `Agent` no stdin do hook real. Os nove casos do D6, cada um conferindo exit code e texto:
  - casos 1–4: `docs/plans/x.gates.json` na raiz. `rainforest-mind:executor`, `tester` nu, `rainforest-mind:revisor` e `rainforest-mind:planejador` dão exit 2. A saída contém `trilho protheus`, e o caso 1 contém `/protheus:implement`.
  - casos 5–8: a saída **não** contém o marcador da recusa nova (`agente do fluxo rainforest`). São o `protheus:protheus-implementer`, o `rainforest-mind:documentador`, o repositório sem `.gates.json` e o repositório misto (com `docs/rainforest/estado/`). Exit livre, porque outras checagens podem negar por outro motivo.
  - caso 9: a última linha do `despachos.jsonl` do caso 1 tem `decisao: "deny"` e `agente: "executor"`.
  - Placar no fim (`ok N, falhou M`), exit 1 se houver falha.
- **Emenda da execução:** `hooks/testa-portaria-fluxo-pulado.cjs` usava `rainforest-mind:executor` como o escritor que o trilho protheus aberto libera (seções F, G e O). Com a recusa nova, 13 casos ficaram vermelhos. Essas seções passam a usar `rainforest-mind:resolvedor-de-build`, que declara `escreve: true` e cai no mesmo ramo (`escreveDeclarado`), com comentário na bateria.

mutacao:
  arquivo: `hooks/portaria.cjs`
  de: `if (detectarTrilhoFluxo(raiz) === "protheus" && agenteDoFluxoRainforest(nomeAgenteBruto)) {`
  para: `if (false && agenteDoFluxoRainforest(nomeAgenteBruto)) {`
  bateria: `node hooks/testa-portaria-protheus.cjs`
  fixture: `testa-portaria-protheus.cjs, casos 1-4 (repositório com docs/plans/x.gates.json)`
pronto quando: com um payload real de `Agent` (`subagent_type: "rainforest-mind:executor"`) num repo git com `docs/plans/x.gates.json`, o `node hooks/portaria.cjs` sai 2 e cita `/protheus:implement`. Provado por `node hooks/testa-portaria-protheus.cjs` saindo 0 com `falhou 0`. Com a mutação, os casos 1–4 saem `FALHA` e o exit é 1. Contornos que não podem ser barrados: o implementer do protheus, o documentador, o repositório sem trilho e o repositório misto (casos 5–8). As outras `hooks/testa-portaria-*.cjs` seguem com exit 0. Parada: a recusa vale só para os quatro nomes e só no trilho `"protheus"`.

### 2. Versão 2.28.0, README, CHANGELOG e regra 10 [tipo: docs]
atende: D7
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`, `skills/rainforest-mind/references/regra-10-portaria.md`
depende de: 1
- Versão 2.28.0 (MINOR, porque é trava nova).
- README: a linha do `portaria.cjs` na tabela de travas ganha a recusa nova.
- CHANGELOG: uma entrada 2.28.0.
- `regra-10-portaria.md`: um parágrafo curto sobre a recusa em repositório Protheus, com a saída de repositório misto.

mutacao: n/a
  motivo: só texto e versão
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.28.0 nos dois. `node scripts/conferir-versao.cjs` sai 0. `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e `bash scripts/testa-plugin-codex.sh` (as que existirem com esse nome) saem 0.

## Rodada 2 (achados [baixa] da revisão 1)

- `hooks/testa-portaria-fluxo-pulado.cjs`: rótulos de F1–F3 e G1–G3 dizem `resolvedor`, o agente que de fato despacham.
- `hooks/testa-portaria-protheus.cjs`: casos em ordem (o deny no log passa a ser o caso 5) e caso negativo novo, `protheus:tester`. Só os dois formatos exatos (`rainforest-mind:<x>` e `<x>` nu) são do rainforest (D2). Agora são 10 casos, e a mutação continua deixando vermelhos os casos 1–5.
