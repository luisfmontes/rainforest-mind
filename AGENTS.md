# rainforest-mind: onde mora cada coisa

Este repositório é um plugin do Claude Code com um fluxo de desenvolvimento em estágios. As regras moram em `skills/rainforest-mind/SKILL.md`, e o comando `scripts/ponte.cjs` gera a versão delas para outro agente.

- Regras: `skills/rainforest-mind/references/`, com um arquivo regra-<n>.md por regra, que traz a elaboração dela.
- Estágio zero, opcional: `skills/arqueologia/SKILL.md`, que mapeia o código legado antes do design.
- Primeiro estágio: `skills/brainstorm/SKILL.md`, que entrevista até fechar o design.
- Plano: `skills/plano/SKILL.md`, que transforma o design aprovado em tarefas.
- Execução: `skills/executar/SKILL.md`, que despacha os agentes sobre o plano.
- Revisão: `skills/revisar/SKILL.md`, que revisa a entrega contra o diff real.
- Verificação: `skills/verificar/SKILL.md`, que roda o critério de cada tarefa.
- Fechamento: `skills/fechar/SKILL.md`, que faz o commit, remove os worktrees e abre o PR.
- Estado do fluxo: `scripts/estado.cjs` grava e confere o estado; o estado de cada fluxo fica em docs/rainforest/estado/, um JSON por slug.
- Design e plano: `scripts/pastas-docs.cjs`, que dá o caminho do design e do plano de um slug.
- Repositório conduzido (Protheus com mapa de território): `skills/executar/references/repo-conduzido.md` traz o passo a passo; `scripts/plano-time.cjs`, `scripts/gates-time.cjs` e `scripts/rastro-local.cjs` escrevem o plano do time, os gates e a cópia do estado local. O mapa segue `docs/rainforest/referencia/contrato-territorio.md`.
- Worktree e base: a regra 11, em `skills/rainforest-mind/references/regra-11.md`, manda todo trabalho nascer num worktree; `scripts/preparar-worktree.cjs` confere a base do worktree de um agente, e `scripts/conferir-entrega.cjs` confere a entrega dele na integração.
- Livro de repos: `scripts/livro.cjs`, que registra os repos analisados, e `scripts/conferir-livro-de-repos.cjs`, que confere o livro-de-repos.jsonl da raiz de dados e recusa veredito fora do vocabulário, definido na constante `scripts/conferir-livro-de-repos.cjs#VOCAB`.
- Agentes: `agents/executor.md` e `agents/revisor.md`; os outros agentes estão na mesma pasta `agents/`.
- Baterias: `scripts/varrer-baterias.sh`, que roda as baterias testa- do repo.
- Versão: `scripts/conferir-versao.cjs`; a tabela de PATCH e MINOR está no CONTRIBUTING.md.
