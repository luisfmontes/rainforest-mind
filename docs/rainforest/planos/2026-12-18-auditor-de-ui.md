# Plano: agente `auditor-de-ui` (#825)

Design: `docs/rainforest/design/2026-12-18-auditor-de-ui.md`

## O que não pode quebrar

- Todo `agents/*.md` declara `effort:` dentro do mapa (`scripts/testa-agentes-effort.sh`) e `disallowedTools` com `Agent` (`scripts/testa-agentes-folha.sh`).
- O bloco de perfil de trabalho está igual à fonte em todos os agentes (`node scripts/perfil.cjs --conferir`).
- A portaria continua admitindo e barrando como hoje (`hooks/testa-portaria-*.cjs`).

## Tarefas

### 1. Agente, manifesto e bateria [tipo: implementar]
atende: D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, D11
arquivos: `agents/auditor-de-ui.md`, `scripts/testa-auditor-de-ui.sh`, `.rainforest/agentes.padrao.json`, `scripts/testa-agentes-effort.sh`
depende de: nenhuma
busca:
- repo | rg "auditor-de-seguranca" agents scripts .rainforest | o molde é agents/auditor-de-seguranca.md (formato do achado na seção (e), proibição de consertar em (f)); o manifesto em .rainforest/agentes.padrao.json; o mapa de effort em scripts/testa-agentes-effort.sh (esperado_de)
- catalogo | listar --raiz scripts | reaproveito scripts/perfil.cjs --aplicar para o bloco de perfil; nenhum script novo além da bateria
desfecho: enxertar
mutacao:
  arquivo: `agents/auditor-de-ui.md`
  de: `disallowedTools: Agent, Write, Edit, MultiEdit, NotebookEdit`
  para: `disallowedTools: Agent`
  bateria: `bash scripts/testa-auditor-de-ui.sh`
  fixture: `testa-auditor-de-ui.sh, caso "frontmatter proibe toda ferramenta de escrita"`
prova: `bash scripts/testa-auditor-de-ui.sh`
pronto quando: `bash scripts/testa-auditor-de-ui.sh` imprime `falhou: 0` e sai 0. Também saem 0 `bash scripts/testa-agentes-effort.sh`, `bash scripts/testa-agentes-folha.sh`, `node scripts/perfil.cjs --conferir` e as baterias `node hooks/testa-portaria-manifesto.cjs`, `node hooks/testa-portaria-nucleo.cjs` e `node hooks/testa-portaria-lint.cjs`. Na base, a bateria nova não existe, e a prova sai diferente de 0.

Forma de `agents/auditor-de-ui.md`:
- **Frontmatter:**
  - `name: auditor-de-ui`, `model: sonnet`, `effort: high`;
  - `disallowedTools: Agent, Write, Edit, MultiEdit, NotebookEdit`;
  - uma `description` que diga "aponta e nunca conserta".
- **Blocos e abertura:**
  - o bloco `<!-- ponte-codex -->` no molde dos outros agentes, com o nome trocado;
  - abertura: o que audita (interface de app, Flutter primeiro), as entradas (pasta de PNGs e código) e a tabela das duas fontes com URL, licença MIT e hash do commit lido.
- **Seções do método, nomeadas:**
  - (a) entradas e o que fazer sem prints (D5), com a receita do teste de captura (fontes do app e de ícones carregadas, 390x844, `matchesGoldenFile`, e o aviso do Ahem);
  - (b) uma varredura por categoria, nenhuma pulada sem motivo;
  - (c) a forma do achado (D7);
  - (d) o critério de severidade (D8);
  - (e) você aponta e não conserta;
  - (f) a nota por categoria, os críticos e os avisos no fim.
- **Régua:**
  - uma seção `## Régua`, com as cinco categorias em `### U1 — Acessibilidade`, `### U2 — Toque e interação`, `### U3 — Layout no celular`, `### U4 — Formulários e retorno` e `### U5 — Navegação`;
  - cada regra com id (`U1.1`...), o critério verificável e a linha `fonte:` com `arquivo:linha`;
  - texto com palavras deste arquivo, sem colar a fonte.
- **Fim:** uma seção `## Créditos` com os dois repos, a licença e o hash, e os marcadores do perfil de trabalho, preenchidos por `node scripts/perfil.cjs --aplicar`.

Em `.rainforest/agentes.padrao.json`, o agente entra com `"estagios": ["design", "revisar"]` e `"escreve": false`. Em `scripts/testa-agentes-effort.sh`, `auditor-de-ui` entra na linha `high` do `esperado_de`.

`scripts/testa-auditor-de-ui.sh` lê o agente e confere, imprimindo `ok: <n>   falhou: <m>` e saindo 1 com falha:
- `frontmatter proibe toda ferramenta de escrita`: o `disallowedTools` contém `Agent`, `Write`, `Edit`, `MultiEdit` e `NotebookEdit`;
- as cinco categorias, `### U1` a `### U5`, com pelo menos duas regras cada;
- toda regra da régua tem uma linha `fonte:` com `arquivo:linha`;
- a forma do achado traz `tela`, `arquivo:linha`, `evidência` e `severidade`, e os três valores de evidência;
- a receita de captura cita `390`, `844`, `matchesGoldenFile` e `Ahem`;
- os créditos citam `guanyang/open-agent-hub` e `hamen/material-3-skill`, com MIT;
- a `description` tem no máximo 300 caracteres;
- o manifesto `.rainforest/agentes.padrao.json` declara `auditor-de-ui` com `escreve: false`.

### 2. README, livro de repos, versão e CHANGELOG [tipo: docs]
atende: D12, D13
arquivos: `README.md`, `README.en.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`
depende de: 1
mutacao: n/a
  motivo: texto, versão e registro no livro, sem comportamento.
pronto quando:
- A tabela de agentes do README (`README.md:344`) e a do `README.en.md` citam `auditor-de-ui`.
- A seção de créditos dos dois READMEs cita os dois repos.
- Os dois `plugin.json` e o badge trazem a versão MINOR seguinte à da `main`, e o `CHANGELOG.md` abre com ela. Provado por `node scripts/conferir-versao.cjs` saindo 0.
- `node scripts/livro.cjs buscar open-agent-hub` e `node scripts/livro.cjs buscar material-3-skill` acham uma linha cada.
