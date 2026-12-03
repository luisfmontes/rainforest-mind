# Plano: revisão bimestral das regras, dezembro de 2026

Design: docs/rainforest/design/2026-12-03-revisao-bimestral-dez.md

## O que não pode quebrar

- Todo caso existente das baterias tocadas mantém o resultado esperado. Nenhum caso é apagado. Única troca prevista: o caso "source compact sem idioma no config sai silencioso", de `hooks/testa-idioma-session-start.cjs`, passa a esperar o aviso em português (D8).
- `estado.cjs iniciar` em repo sem `.gates.json` continua como hoje, com ou sem `docs/rainforest/estado/`.
- `verificarMutacao` continua recusando HEAD novo com qualquer caminho fora de `docs/rainforest/estado/<slug>.json`.
- No `gate-publicacao-destino`, os casos #707 e #726 continuam barrando (`726 campo de org com termo barra` sai 2).
- As elaborações injetadas inteiras (regras 11, 12 e 16) não crescem mais que a linha de ponteiro: o texto novo mora em arquivo irmão (D7).

## Tarefas

### 1. `iniciar` recusa repo do trilho protheus [tipo: implementar]
atende: D2, D3, D11
arquivos: `scripts/estado.cjs`, `scripts/testa-estado-principal.sh`, `hooks/lib/caminho-leve.cjs`, `hooks/lib/aviso-fluxo-comum.cjs` (emenda da volta 2 do revisor: o `detectarTrilho` passa do aviso-fluxo-comum para o caminho-leve, e o `iniciar` o reusa)
depende de: nenhuma
busca:
- repo | grep -n "temGates\|gates.json" scripts/estado.cjs | a detecção do `leve` (linhas ~2606-2608), reaproveitada
- catalogo | pulado: uma função pequena ao lado da detecção que o `leve` já faz
desfecho: estender
O que fazer:
- `scripts/estado.cjs`: função `repoDoTrilhoProtheus(cwd)`. Ela acha a raiz por `git rev-parse --show-toplevel` a partir de `cwd` e devolve `true` quando existe `docs/plans/*.gates.json` e não existe `docs/rainforest/estado/`. Se o git falhar, devolve `false`. No ramo `iniciar`, logo depois do bloco do `checkout_problema` e antes de `const e = novo(...)`:
  ```js
    // S7 (revisao-bimestral-dez, D11): repo do trilho protheus nao abre fluxo do rainforest.
    if (repoDoTrilhoProtheus(process.cwd())) {
      console.error('RECUSADO: este repositório segue o trilho protheus (docs/plans/*.gates.json, sem docs/rainforest/estado/).');
      console.error('Abra o trabalho pelo plugin protheus (/protheus:trabalhar), não pelo fluxo do rainforest.');
      process.exit(2);
    }
  ```
- `scripts/testa-estado-principal.sh`, casos novos:
  - `S7-a`: repo temporário na branch padrão com `docs/plans/a.gates.json` e sem `docs/rainforest/estado/`. O `iniciar --slug s7` sai 2, a saída cita "trilho protheus", e `docs/rainforest/estado/s7.json` não existe.
  - `S7-b`: o mesmo repo com `docs/rainforest/estado/` criado. O `iniciar` sai 0.
  - `S7-c`: repo sem nenhum dos dois. O `iniciar` sai 0.
mutacao:
  arquivo: `scripts/estado.cjs`
  de: `    if (repoDoTrilhoProtheus(process.cwd())) {`
  para: `    if (false) {`
  bateria: `bash scripts/testa-estado-principal.sh`
  fixture: testa-estado-principal.sh, caso "S7-a"
prova-na-base: verde — caso novo. Na base `9b44016a`, o `iniciar` em repo com `.gates.json` sai 0 e grava o estado (observação fluxo-rainforest-em-repo-advpl).
pronto quando: `bash scripts/testa-estado-principal.sh` imprime ok em S7-a, S7-b e S7-c, e a linha final não tem falha.

### 2. Commit só do estado do fluxo não invalida a revisão [tipo: implementar]
atende: D2, D3, D10
arquivos: `scripts/estado.cjs`, `scripts/testa-estado.sh`
depende de: 1
busca:
- repo | grep -n "function verificarMutacao\|head_agora !== snapshot_anterior.head" scripts/estado.cjs | a comparação do HEAD inteiro
- catalogo | pulado: uma condição a mais na comparação que já existe
desfecho: estender
O que fazer:
- `scripts/estado.cjs`: função `soEstadoDoFluxo(slug, de, ate)`. Ela roda `git diff --name-only <de> <ate>` em `RAIZ` e devolve `true` só quando a lista não está vazia e todo caminho é `docs/rainforest/estado/<slug>.json`, comparado com barra normal. Se o git falhar, devolve `false`. Em `verificarMutacao`, a comparação vira:
  ```js
    if (head_agora !== snapshot_anterior.head && !soEstadoDoFluxo(slug, snapshot_anterior.head, head_agora)) {
  ```
- `scripts/testa-estado.sh`, junto dos casos backstop do instantâneo de revisar, casos novos (emenda do executar: é ali que a bateria exercita `exigir` e `marcar` de revisar):
  - `S5-a`: depois de `exigir --estagio revisar`, um commit que toca só `docs/rainforest/estado/<slug>.json`. O `marcar --estagio revisar --status ok` não sai com "HEAD mudou durante a revisao".
  - `S5-b`: um commit que toca também `docs/x.md`. A saída cita "HEAD mudou durante a revisao", com exit 2.
mutacao:
  arquivo: `scripts/estado.cjs`
  de: `    if (head_agora !== snapshot_anterior.head && !soEstadoDoFluxo(slug, snapshot_anterior.head, head_agora)) {`
  para: `    if (head_agora !== snapshot_anterior.head) {`
  bateria: `bash scripts/testa-estado.sh`
  fixture: testa-estado.sh, caso "S5-a"
  timeout: 1200000
prova-na-base: verde — caso novo. Na base `9b44016a`, um commit só do estado recusa o `marcar revisar` (memória "Commitar o estado entre a volta do revisor e o 'marcar revisar ok'").
pronto quando: a bateria imprime ok em S5-a e S5-b, e a linha final não tem falha.

### 3. Idioma padrão `português do Brasil` [tipo: implementar]
atende: D2, D3, D8
arquivos: `hooks/lib/config.cjs`, `hooks/idioma-session-start.cjs` (comentários, volta 2), `hooks/testa-idioma-session-start.cjs`, `hooks/testa-config.sh`, `scripts/testa-setup-entrevista.sh` (as duas últimas afirmavam o padrão nulo da chave `idioma`)
depende de: nenhuma
busca:
- repo | grep -rn "idioma" hooks/testa-*.cjs hooks/testa-*.sh scripts/testa-*.sh | os casos que leem a chave
- catalogo | pulado: troca de um valor padrão
desfecho: estender
O que fazer:
- `hooks/lib/config.cjs`, chave `idioma`: a linha do padrão vira `    padrao: 'português do Brasil', // S2 (revisao-bimestral-dez, D8)`, e a descrição diz que o padrão é português do Brasil.
- `hooks/testa-idioma-session-start.cjs`: o caso "source compact sem idioma no config" passa a esperar `Responda ao usuário em português do Brasil.` no `additionalContext`. Caso novo `S2-config-vence`: com `{"idioma":"ingles"}` no config, a saída diz `ingles`. Na abertura (`source: startup`), o hook continua mudo.
mutacao:
  arquivo: `hooks/lib/config.cjs`
  de: `    padrao: 'português do Brasil', // S2 (revisao-bimestral-dez, D8)`
  para: `    padrao: null, // S2 (revisao-bimestral-dez, D8)`
  bateria: `node hooks/testa-idioma-session-start.cjs`
  fixture: caso "source compact sem idioma no config"
prova-na-base: verde — caso alterado. Na base `9b44016a`, a compactação sem a chave sai muda (`hooks/idioma-session-start.cjs:41`).
pronto quando: `node hooks/testa-idioma-session-start.cjs` sai 0 com o caso alterado ok, e `bash hooks/testa-ferramentas-nao-toca-abertura.sh` segue sem falha.

### 4. `gate-pergunta-memoria` não induz broadcast [tipo: implementar]
atende: D2, D3, D13
arquivos: `hooks/gate-pergunta-memoria.cjs`, `hooks/testa-gate-pergunta-memoria.cjs`
depende de: nenhuma
busca:
- repo | grep -n "Sessões vivas em outros repositórios" hooks/gate-pergunta-memoria.cjs | a linha única da instrução
- catalogo | pulado: troca de texto
desfecho: estender
O que fazer:
- `hooks/gate-pergunta-memoria.cjs`: a linha do cabeçalho da lista vira
  ```js
      `\nSessões vivas em outros repositórios. Se uma delas cuida do assunto, pergunte só a ela; se não souber qual, pergunte ao usuário — nunca a todas:\n` +
  ```
- `hooks/testa-gate-pergunta-memoria.cjs`, caso `D13-uma-so`: com duas sessões vivas de outros repos, o stderr contém "nunca a todas" e não contém "pergunte a elas antes".
mutacao:
  arquivo: `hooks/gate-pergunta-memoria.cjs`
  de: `      `\nSessões vivas em outros repositórios. Se uma delas cuida do assunto, pergunte só a ela; se não souber qual, pergunte ao usuário — nunca a todas:\n` +`
  para: `      `\nSessões vivas em outros repositórios (pergunte a elas antes de perguntar ao usuário):\n` +`
  bateria: `node hooks/testa-gate-pergunta-memoria.cjs`
  fixture: caso "D13-uma-so"
prova-na-base: verde — caso novo. Na base `9b44016a`, o texto manda "pergunte a elas" (`hooks/gate-pergunta-memoria.cjs:253`).
pronto quando: `node hooks/testa-gate-pergunta-memoria.cjs` sai 0 com D13-uma-so ok.

### 5. Convite e filiação a org não são publicação (#761) [tipo: implementar]
atende: D2, D3, D12
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: nenhuma
busca:
- repo | grep -n "repoFlag = \"?\";" hooks/gate-publicacao-destino.cjs | o ramo final de `textosDoGhApi`
- catalogo | pulado: um ramo a mais no `if` do destino que já existe
desfecho: estender
O que fazer:
- `hooks/gate-publicacao-destino.cjs`: constante junto das outras do #707:
  ```js
  // #761 (D12): convite e filiação a org não publicam texto em lugar nenhum.
  const RE_API_SO_MEMBRO = /^orgs\/[^/?#]+\/(?:invitations|memberships\/[^/?#]+|teams\/[^/?#]+\/memberships\/[^/?#]+)\/?(?:[?#].*)?$/i;
  ```
  Em `textosDoGhApi`, antes do `} else {` final da escolha do destino:
  ```js
    } else if (!grupoIlegivel && RE_API_SO_MEMBRO.test(ep)) {
      return null;
  ```
- `hooks/testa-gate-publicacao-destino.sh`, junto dos casos 726 (`confere702`):
  - `761-a`: `gh api -X POST orgs/termo702/invitations -f email=<email> -f role=direct_member` sai 0. O e-mail da fixture é montado em tempo de execução (por exemplo com `printf '\100'` para a arroba), porque o gate de publicação barra e-mail literal em arquivo versionado;
  - `761-b`: `gh api -X PUT orgs/termo702/teams/t/memberships/login` sai 0;
  - `761-c`: `gh api -X POST orgs/termo702/invitations/x/teams -f description=termo702` sai 2, porque o endpoint não é dos três.
  Os casos `726 campo de org com termo barra` e os da #707 seguem como estão.
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: `  } else if (!grupoIlegivel && RE_API_SO_MEMBRO.test(ep)) {`
  para: `  } else if (false) {`
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  fixture: caso "761-a"
  timeout: 1200000
prova-na-base: verde — caso novo. Na base `9b44016a`, o convite sai 2 com "visibilidade desconhecida" (corpo da #761).
pronto quando: `bash hooks/testa-gate-publicacao-destino.sh` imprime ok em 761-a, 761-b, 761-c e em todos os 726, com 0 falha na linha final.

### 6. Regras 1 e 5 e brainstorm: decisão dita não se reabre [tipo: docs]
atende: D1, D7
arquivos: `skills/rainforest-mind/references/regra-01.md`, `skills/rainforest-mind/references/regra-05.md`, `skills/brainstorm/SKILL.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto de regra e de skill, sem comportamento de código a inverter; a prova é o grep e as baterias de teto do critério
O que fazer: família 1 do design. A `Q` reescrita conserva a ordem e as letras; "resolvo depois" é resposta e vira pendência datada; decisão, recusa ou validação dita vale até ele mudar, e termo recusado sai na hora; no brainstorm, resposta ambígua se confirma em uma linha.
pronto quando: `grep -c "resolvo depois" skills/rainforest-mind/references/regra-01.md` ≥ 1, `grep -c "termo recusado" skills/rainforest-mind/references/regra-05.md` ≥ 1, `grep -c "resposta literal" skills/brainstorm/SKILL.md` ≥ 1, e `bash hooks/testa-teto-skills.sh` sem falha.

### 7. Regra 16 em arquivo irmão: ordem, varredura, fato datado e fato dele [tipo: docs]
atende: D6, D7
arquivos: `skills/rainforest-mind/references/regra-16.md`, `skills/rainforest-mind/references/regra-16-decisao.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto de regra e de skill, sem comportamento de código a inverter; a prova é o grep e as baterias de teto do critério
O que fazer: famílias 2, 3 e 4 do design num arquivo novo, `regra-16-decisao.md`. A `regra-16.md` ganha só a linha de ponteiro, ao lado da que já aponta para `regra-16-fontes.md`.
pronto quando: `test -f skills/rainforest-mind/references/regra-16-decisao.md`, `grep -c "regra-16-decisao.md" skills/rainforest-mind/references/regra-16.md` = 1, e `bash hooks/testa-abertura-mod-config.sh` e `bash hooks/testa-contexto-sessao.sh` sem falha.

### 8. Regras 12, 15 e 17 e regra 11 irmã [tipo: docs]
atende: D7
arquivos: `skills/rainforest-mind/references/regra-11.md`, `skills/rainforest-mind/references/regra-12.md` (ponteiros, volta 2), `skills/rainforest-mind/references/regra-12-prova.md`, `skills/rainforest-mind/references/regra-15.md`, `skills/rainforest-mind/references/regra-17.md`, `skills/rainforest-mind/references/regra-11-atividade.md`, `skills/rainforest-mind/references/regra-17-sessoes.md`, `hooks/testa-abertura-mod-config.sh` (emenda do executar: a regra 17 é injetada inteira, então o texto novo foi para o irmão, e a bateria da abertura fixa os bytes novos das elaborações, 34086 B, e do total, 40008 B)
depende de: nenhuma
mutacao: n/a
  motivo: texto de regra e de skill, sem comportamento de código a inverter; a prova é o grep e as baterias de teto do critério
O que fazer:
- regra 12: controle positivo em relatório alheio que não lista X;
- regra 15: ligar serviço já instalado e parado é fato;
- regra 17: sessões vizinhas recebem uma mensagem, para a sessão certa, e aprovação repassada vale para leitura e diagnóstico;
- regra 11: entregável ignorado pelo git some com o worktree.
pronto quando: `grep -c "controle positivo" skills/rainforest-mind/references/regra-12-prova.md` ≥ 1, `grep -c "parado" skills/rainforest-mind/references/regra-15.md` ≥ 1, `grep -c "repassada" skills/rainforest-mind/references/regra-17.md` ≥ 1, `grep -c "ignorado" skills/rainforest-mind/references/regra-11-atividade.md` ≥ 1, e `bash hooks/testa-abertura-mod-config.sh` sem falha.

### 9. Skills do fluxo, comando de Issue e CONTRIBUTING [tipo: docs]
atende: D7, D9
arquivos: `scripts/contrato-plugin-codex.cjs` (emenda do executar: âncoras dos corpos de fechar e modo-dev, mudados de propósito), `skills/modo-dev/SKILL.md`, `skills/executar/SKILL.md`, `skills/executar/references/modo-autonomo.md`, `skills/revisar/SKILL.md`, `skills/revisar/references/laco.md`, `skills/fechar/SKILL.md`, `skills/verificar/SKILL.md`, `skills/depurar/SKILL.md`, `commands/issue.md`, `CONTRIBUTING.md`
depende de: nenhuma
mutacao: n/a
  motivo: texto de regra e de skill, sem comportamento de código a inverter; a prova é o grep e as baterias de teto do critério
O que fazer: famílias 6 e 7 do design. A linha do `mktemp` em `skills/modo-dev/SKILL.md` passa a mandar caminho literal ou a ferramenta Write (D9).
pronto quando: `skills/modo-dev/SKILL.md` não cita mais o `mktemp` como forma de gerar destino de redirecionamento, `grep -c "caminho literal" skills/executar/SKILL.md` ≥ 1, e `bash hooks/testa-teto-skills.sh` e `bash hooks/testa-plugin-codex.sh` sem falha.

### 10. Data da revisão e versão 2.21.0 [tipo: docs]
atende: D14, D15
arquivos: `skills/rainforest-mind/SKILL.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1, 2, 3, 4, 5, 6, 7, 8, 9
mutacao: n/a
  motivo: texto de regra e de skill, sem comportamento de código a inverter; a prova é o grep e as baterias de teto do critério
O que fazer: `Última revisão: 2026-12-03`; versão 2.21.0 nos dois `plugin.json` e no selo do README; entrada 2.21.0 no CHANGELOG.
pronto quando: `node scripts/conferir-versao.cjs` sai 0, `bash hooks/testa-versao.sh` sem falha, e `grep -c "Última revisão: 2026-12-03" skills/rainforest-mind/SKILL.md` = 1.

### 11. Plantar o que sai deste fluxo [tipo: configurar]
atende: D4, D5
arquivos: nenhum no repositório (acervo em ~/.rainforest/ideias.jsonl, via scripts/ideias.cjs)
depende de: 10
mutacao: n/a
  motivo: registro no acervo fora do repositório, sem código
O que fazer: plantar o fluxo dos gates S1, S3, S6 e S8 e da checagem de briefing na portaria como ideia com gancho "logo depois do merge da revisão bimestral de dezembro"; replantar as observações locais do Protheus com o gancho "na próxima sessão naquele repo". Os PRs do whatsapp-mcp e do message-standards (D5) saem depois do merge.
pronto quando: `node scripts/ideias.cjs listar` mostra a ideia dos gates novos com o gancho, e as observações locais do Protheus seguem plantadas com o gancho novo.
