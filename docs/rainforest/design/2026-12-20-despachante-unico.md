# Despachante único dos gates do PreToolUse (#811 P1)

## Objetivo
Trocar os processos `node` que cada chamada de ferramenta abre só com os gates do plugin
por **um** processo, sem mudar o veredito de nenhum gate. Hoje uma chamada de `Bash` abre
14 processos (P2/P3 da #811, 2.36.0, já tiraram os 8 de `Read`/`Grep`/`Glob`/MCP).

Medido em 2026-12-20 (Windows, payload `git status`, 4 rodadas de cada):

| caminho | processos node | espera | CPU no node |
|---|---|---|---|
| hoje: 14 processos em paralelo | 14 | 500–620 ms | 1,7–2,1 s |
| 1 processo, um `worker_thread` por gate | 1 | 330–560 ms | 1,7–1,9 s |
| 1 processo, gates carregados como módulo | 1 | ~400 ms | ~0,4 s (com 3 exit 2 falsos e 1 crash) |

## Decisões fechadas
- **D1 — Mecanismo: um `worker_thread` por gate, gates intocados.** O despachante lê o payload uma vez e roda cada gate aplicável num worker, servindo o payload no lugar de `fs.readFileSync(0)`. O `process.exit(n)` do gate encerra só o worker, e o código de saída e o stderr chegam ao despachante. — porquê: o protótipo acertou 14 de 14 vereditos e barrou `pkill node` com a mensagem inteira, sem editar gate nenhum. Carregar como módulo no mesmo contexto quebra: os gates já trocam `fs.readFileSync` e `process.exit` (`hooks/lib/duas-leituras.cjs`), guardam estado global (`definirLeituraAntiga` em `hooks/lib/cwd-efetivo.cjs`) e fazem `require` uns dos outros (`hooks/gate-matar-por-nome.cjs:63`). O ganho dos workers é processo criado (e a varredura do antivírus por processo), não CPU do node; a conversão para módulo virou a ideia `gates-como-modulo-gate-a-gate`.
- **D2 — Escopo: os gates do PreToolUse de `Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit`.** Entram os 16 hoje registrados nesses blocos: `gate-worktree`, `gate-staging-total`, `gate-verificador-staged`, `gate-mensagem-commit`, `gate-fechar-issue`, `gate-git-verificacao`, `gate-publicacao-destino`, `gate-repo-alheio`, `ferramentas-consulta`, `gate-busca-raiz`, `gate-bateria-sem-timeout`, `gate-subagente-sem-gh`, `gate-issue-no-pr`, `gate-subagente-sem-instalar`, `gate-matar-por-nome` e `aviso-fluxo`. O bloco `Task|Agent` (`portaria`, `gate-teto-despachos`, `memoria-assunto-agente`) fica como está. — porquê: a #811 mediu o PreToolUse e o ganho está no Bash; despacho é raro, e o `memoria-assunto-agente` devolve `updatedInput` em JSON no stdout, que o despachante teria de compor.
- **D3 — O `matcher` de cada gate passa a ser uma tabela dentro do despachante, com os mesmos conjuntos de hoje** (D1 do design `2026-12-18-gates-matcher`). O `hooks.json` registra o despachante com a união dos `matcher`; o despachante só roda num worker o gate cuja ferramenta casa `^(?:<matcher>)$`, como o harness lê. — porquê: o `matcher` só pode cortar o que o gate já ignora; a tabela reproduz o que existe, não redesenha.
- **D4 — Todos os gates em paralelo; bloqueio igual ao do harness.** O despachante espera todos os workers, junta o stderr de todo gate que saiu com 2, na ordem da tabela, e sai com 2 se qualquer um barrou. Sem bloqueio, o stderr dos gates que saíram 0 vai ao stderr com exit 0, como hoje. — porquê: com workers em paralelo, parar no primeiro quase não economiza e mudaria o que aparece na recusa.
- **D5 — Modelo de ameaça: o despachante protege contra ele próprio mudar o veredito de algum gate; defeito do próprio gate fica fora.** Gate que lança exceção, termina com código diferente de 0 e 2, ou estoura o prazo, não barra, como hoje (o `exit 1` do harness não bloqueia). Se nenhum gate barrou e algum falhou, o despachante sai com 1 e a mensagem nomeia cada gate que falhou. — porquê: barrar na falha mudaria a postura atual e travaria todo Bash por causa de um gate com defeito. Fica fora: vulnerabilidade de um gate, gate que libera o que devia barrar, e os gates de `Task|Agent`.
- **D6 — Prazo explícito.** A entrada do despachante no `hooks.json` declara `timeout`, e cada worker tem prazo menor que ele; worker que estoura é terminado e conta como falha (D5). O plano fixa os números a partir do padrão do harness. — porquê: sem prazo próprio, um gate preso derruba a chamada inteira pelo timeout do harness, e a mensagem não diz qual foi.
- **D7 — Convivência: o despachante substitui as entradas dos 16 gates no `hooks.json`; cada gate continua executável sozinho.** As baterias `testa-gate-*`, que rodam o gate como processo, não mudam. Uma variável de ambiente (`RAINFOREST_DESPACHANTE_OFF=1`) faz o despachante rodar cada gate como processo filho, com a mesma composição de D4 e D5. — porquê: sem recuo, um defeito no despachante deixa a sessão sem saída; a chave é por variável, como os outros gates.
- **D8 — Critério de pronto: bateria de equivalência + teto novo.** A bateria nova roda os payloads das baterias `testa-gate-*` dos 16 gates pelos dois caminhos, worker e processo, e exige o mesmo exit e o mesmo stderr, byte a byte. A mutação que reverte o comportamento real (o despachante ignorar o exit 2 de um worker) tem de pôr a bateria em vermelho. O teto de processos do Bash no `testa-gates-matcher.cjs` cai de 14 para 1, e a direção inversa dele (ferramenta examinada casa o `matcher`) passa a ler a tabela do despachante. — porquê: as baterias atuais rodam cada gate como processo e ficariam verdes com o despachante quebrado.
- **D9 — Versão MINOR.** — porquê: muda como os gates são carregados e o contrato do `hooks.json` (tabela do CONTRIBUTING.md; precedente na D5 do `2026-12-18-gates-matcher`).
- **D10 — Emenda de 2026-12-22: a trava do orquestrador (2.43.0, PR #841) é o 17º gate da tabela, em primeiro, com `prazoMs` de 5000.** Onde este documento diz 16 gates e 14 processos, leia 17 e 15; a versão é a 2.44.0. — porquê: ela entrou no `hooks.json` depois deste design, no mesmo `Bash|PowerShell`. Ela reconhece a própria recusa pelos primeiros 500 caracteres do `tool_result` (D7 do `2026-12-22-trava-orquestrador`), e o despachante junta as recusas na ordem da tabela: atrás de outra, a marca sairia do trecho e a recusa se repetiria. O prazo de 5 s é o que ela tinha no `hooks.json`; o dos outros continua o da D6.
- **D11 — Emenda de 2026-12-22: no worker, `spawnSync`, `execFileSync` e `execSync` ficam limitados ao que resta do prazo do gate.** O limite é o fim do prazo mais 200 ms, para o prazo do despachante vencer primeiro; um `timeout` menor que o gate já declare continua valendo. — porquê: o `worker.terminate()` não interrompe chamada síncrona, e o `process.exit` espera a thread. Medido com o `gate-verificador-staged` parado num verificador de 25 s e prazo de 3 s: o despachante saía aos 25,5 s, e a recusa de outro gate só aparecia aí. Morto pelo harness antes disso, a recusa se perdia, contra a D6. Com o limite, sai aos 3,3 s. Descartado: rodar esses gates como processo, porque são a maioria e a D1 perderia o ganho. Fica fora: leitura síncrona de arquivo presa no sistema operacional, que nada na thread interrompe.

## Avaliado e descartado
- **Gates carregados como módulo no mesmo contexto, interceptando `process.exit` e o stdin:** protótipo de 2026-12-20 deu exit 2 falso em `gate-worktree`, `gate-staging-total` e `gate-mensagem-commit` (`[duas-leituras] a leitura antiga falhou`) e crash em `gate-matar-por-nome` (`segmentosParaGate is not a function`). Estado global e `require` cruzado vazam entre gates.
- **Reescrever os gates para exportar uma função agora:** economizaria ~1,4 s de CPU por Bash, mas toca os 16 gates de segurança e cada `process.exit` deles, e 12 decisões ancoradas em `hooks/gate-worktree.cjs`, `hooks/gate-staging-total.cjs` e `hooks/hooks.json` estão intactas. Plantado como `gates-como-modulo-gate-a-gate`, para converter gate a gate.
- **Parar no primeiro gate que barrar (sugestão da Issue):** descartado pela D4.

## Fora de escopo
- O bloco `Task|Agent` do PreToolUse, o PostToolUse, o Stop, o SessionStart e os demais eventos.
- Os processos `git` que os gates chamam (2 chamadas estáticas em cada um de `gate-worktree`, `gate-staging-total` e `gate-git-verificacao`).
- A CPU do node, que fica igual com workers (ideia `gates-como-modulo-gate-a-gate`).

## Varredura
docs/rainforest/varredura/2026-12-20-despachante-unico.txt — achou a #811 (aberta só pela P1, decisão de 18/12 revertida em 20/12) e o PR #823 (P2/P3, design `2026-12-18-gates-matcher`), cuja D1 vira a tabela da D3 e cuja D4 deixava a P1 para depois. Nenhum PR, branch ou ideia anterior sobre despachante. O `deriva` listou 12 decisões intactas nos arquivos tocados; nenhuma muda, porque os gates não são editados.

## Em aberto
- nada.
