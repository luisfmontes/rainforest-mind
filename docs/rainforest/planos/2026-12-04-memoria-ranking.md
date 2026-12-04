# Plano: memória da abertura, o próprio projeto ranqueado pela utilidade (#762)

Design: docs/rainforest/design/2026-12-04-memoria-ranking.md

## O que não pode quebrar
- A degradação: banco ausente, vazio ou corrompido dá bloco vazio e nunca erro (`hooks/testa-memoria-session-start.sh`, `scripts/testa-memoria-degradacao.sh`).
- Os tetos de bytes: 3000 B sem `--destino mod` e o `orcamentoMemoria` do `hooks/abertura-mod.json` com ele (`hooks/testa-abertura-mod-memoria.sh`).
- O registro das servidas (`gravarServidas`) e a posição de cada servida (`hooks/testa-abertura-grava-servidas.cjs`, `scripts/testa-utilidade-posicao.sh`).
- O banco aberto só para leitura na abertura (`scripts/testa-memoria-somente-leitura.sh`).
- Sem `projetosList` (projeto não resolvido), a abertura continua servindo as mais recentes de todos os projetos, como hoje.

## Tarefas

### 1. O foco desligado não decide a memória, e só o próprio projeto entra [tipo: implementar]
atende: D1, D2
prova: `node hooks/testa-memoria-abertura-projeto.cjs`
arquivos: `hooks/memoria-session-start.cjs`, `hooks/testa-memoria-session-start.sh`, `hooks/testa-memoria-abertura-projeto.cjs` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova), `hooks/testa-leitores-canonicos.cjs` (emenda do CI: o caso da outra caixa fixava beta completando o bloco)
depende de: nenhuma
busca:
- repo | grep -n "FOCO.md\|lerObservacoesComFTS\|completar\|NOT IN" hooks/memoria-session-start.cjs | o título do foco é lido em :427 sem checar a chave; a perna FTS (:96-108) não filtra projeto; o completar com outros está em :134-152 e :237-255
- repo | grep -n "focoLigado" hooks/foco-session-start.cjs hooks/lib/config.cjs | `focoLigado({ projeto, dados })` já existe e trata config ilegível como desligado
- catalogo | pulado: troca de condição e remoção de consulta em funções que já existem
desfecho: estender
- No topo do hook, `const FOCO_LIGADO = require('./lib/config.cjs').focoLigado({ projeto: process.env.CLAUDE_PROJECT_DIR || process.cwd(), ...(RAIZ_RESOLVIDA ? { dados: RAIZ_RESOLVIDA } : {}) });`, igual ao `hooks/foco-session-start.cjs:37-40`.
- O `FOCO.md` só é lido quando `FOCO_LIGADO` é verdadeiro: `const focoText = FOCO_LIGADO ? readSafe(path.join(ROOT, 'FOCO.md')) : '';`.
- A consulta das casadas por FTS ganha `AND o.${PROJETO_NOCASE} IN (...)` quando `projetosList` não está vazia.
- O "completar com outros projetos" sai de `lerObservacoes` e do recurso de FTS. Com `projetosList` preenchida, só o próprio projeto entra, e a vaga que sobra fica vazia.
- **Testes, em `hooks/testa-memoria-session-start.sh`:**
  - O item que fixa "exatamente 12 de outros projetos" (perto de :515-538) passa a afirmar que nenhuma linha é de outro projeto e que entram só as próprias.
  - O item 17.a-d (perto de :929-996), que espera 9 recentes + 5 casadas, liga `"foco": true` no `config.json` do sandbox.
- **Bateria nova `hooks/testa-memoria-abertura-projeto.cjs`** (sandbox com `RFM_ROOT` temporário, banco montado pelo `criarSchema` de `scripts/memoria.cjs`, hook rodado com `spawnSync` e `windowsHide: true`):
  - Sandbox sem `foco: true` e com `FOCO.md` cujo título casa uma observação de outro projeto: nenhuma linha de outro projeto entra.
  - Projeto com 3 observações vivas e outro projeto com 20: entram só as 3.
  - Com `foco: true`, a casada por FTS de outro projeto também não entra.

mutacao:
  arquivo: `hooks/memoria-session-start.cjs`
  de: `  const focoText = FOCO_LIGADO ? readSafe(path.join(ROOT, 'FOCO.md')) : '';`
  para: `  const focoText = readSafe(path.join(ROOT, 'FOCO.md'));`
  bateria: `node hooks/testa-memoria-abertura-projeto.cjs`
pronto quando: `node hooks/testa-memoria-abertura-projeto.cjs` e `bash hooks/testa-memoria-session-start.sh` saem 0. Com a mutação, o caso do foco desligado falha porque a casada do `FOCO.md` entra. Ela é do próprio projeto, porque o filtro da D2 já segura a de outro (emenda do executar).

### 2. Ranking: recência normalizada mais a nota média prévia [tipo: implementar]
atende: D3
prova: `node hooks/testa-memoria-abertura-ranking.cjs`
arquivos: `hooks/memoria-session-start.cjs`, `hooks/testa-memoria-abertura-ranking.cjs` (novo), `scripts/tempos-baterias.json` (se a bateria de shards exigir a entrada nova), `scripts/testa-memoria-somente-leitura.sh` (emenda do executar: a fixture e a mutação seguem o caminho novo do hook, `lerCandidatasRanqueadas`)
depende de: 1
busca:
- repo | grep -n "uso_memoria" scripts/lib/utilidade.cjs scripts/memoria.cjs | tabela `uso_memoria(origem, ref_id, sessao, servida, nota, canal, posicao)`, gravada em `utilidade.cjs:611-618`
- repo | grep -n "slice(0, 14)" hooks/memoria-session-start.cjs | o corte final por data está em :441-443
- catalogo | pulado: o mecanismo de nota e o corte por bytes já existem; falta só a ordenação
desfecho: estender
- **Função nova `ranquear(candidatas, notas)`**, testada de ponta a ponta pelo hook, já que importar o hook executa o nível superior (emenda do executar):
  - Ordena as candidatas por `criada_em` decrescente e dá recência `1 - i / max(1, n - 1)`.
  - Soma `notas.get(id) || 0` e devolve as de maior pontuação primeiro.
  - Em empate, vale a mais recente.
  - O peso é a constante `PESO_NOTA = 1`, com comentário citando a tabela do design.
- **Função nova `lerNotasMedias(conexao, ids)`.** Devolve um `Map` de id para a média da nota em `uso_memoria` (`origem = 'observacao'`, `nota IS NOT NULL`, qualquer canal). Tabela ausente ou erro devolve `Map` vazio, sem erro.
- **Candidatas com `projetosList` preenchida:**
  - as 20 vivas mais recentes do próprio projeto;
  - mais até 20 do próprio projeto com nota média maior que 0, em ordem decrescente de nota;
  - mais os resumos recentes, que entram como hoje;
  - sem repetir id.
- **Corte final.** A ordenação por data e o corte em 14 (:441-443) passam a usar `ranquear(...).slice(0, 14)`. As linhas saem em ordem de pontuação.
- **Sem `projetosList`,** o comportamento de hoje continua.
- **Bateria nova `hooks/testa-memoria-abertura-ranking.cjs`**, no mesmo molde da tarefa 1:
  - Sandbox com 25 observações próprias e uma tabela `uso_memoria` em que a observação mais antiga tem nota 1,0 em duas sessões. Ela entra na abertura (em 2º lugar: empata em 1,0 com a mais nova, e o empate vai para a mais recente), e a mais nova sem histórico também entra.
  - Sem `uso_memoria`, as 14 que entram são as 14 mais recentes.

mutacao:
  arquivo: `hooks/memoria-session-start.cjs`
  de: `const PESO_NOTA = 1;`
  para: `const PESO_NOTA = 0;`
  bateria: `node hooks/testa-memoria-abertura-ranking.cjs`
pronto quando: `node hooks/testa-memoria-abertura-ranking.cjs` e `bash hooks/testa-memoria-session-start.sh` saem 0. Com a mutação, o caso da observação antiga com nota 1,0 falha porque ela fica de fora. E `CLAUDE_PROJECT_DIR=<raiz do rainforest-mind> node hooks/memoria-session-start.cjs --destino mod` no banco real não imprime linha com rótulo de outro projeto.

### 3. Versão 2.22.0, notas e documentação [tipo: docs]
atende: D1, D2, D3
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md` (selo da versão e a seção da memória da abertura), `README.en.md` (a mesma seção), `CHANGELOG.md`, `docs/runtime-e-orcamento.md` (se descrever a seleção das 14)
depende de: 2
- Versão 2.22.0 (MINOR, porque o que a abertura serve muda).
- A nota do CHANGELOG diz o que muda para quem usa: só o próprio projeto, o foco desligado não pesa e o ranking usa a nota de utilidade.
- A seção da memória no README e no README.en descreve a seleção nova.

mutacao: n/a
  motivo: só texto e número de versão; a bateria de versão do CI confere a igualdade entre os manifestos
pronto quando: `grep -n '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.22.0 nos dois, `grep -c "2.22.0" CHANGELOG.md` dá 1 ou mais, `bash scripts/testa-plugin-codex.sh` sai 0, e `bash hooks/testa-abertura-mod-config.sh` sai 0.
