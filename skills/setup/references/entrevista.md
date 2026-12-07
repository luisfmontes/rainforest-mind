# Setup: como conduzir e fechar a entrevista

## Como andar cada passo

- **Uma pergunta por turno**, com `AskUserQuestion`. Opções geradas do que o
  `--plano-entrevista` e a máquina mostram, nunca lista inventada; marque a recomendada.
- **Chave com `perguntar: false` não vira pergunta.** É ferramenta que não está nesta
  máquina (`detectado: false`) ou chave fixa. Ela aparece no resumo final, não na conversa.
- **Já configurado vira "manter / ajustar / refazer".** Se a chave tem `origem` diferente
  de `padrao`, ou o projeto já está registrado, mostre o valor atual e ofereça manter
  (recomendada), ajustar ou refazer. Valor no padrão é pergunta comum.
- **Nada é gravado durante a entrevista.** As respostas se acumulam e só viram arquivo no
  fim, de uma vez — entrevista abandonada no meio não deixa configuração pela metade.
- **Respondeu "pula" ou "depois"**: fica o valor atual, e segue.

## Fechar a entrevista

1. Monte o payload num arquivo temporário (nome único, fora do repositório):
   `{ "chaves": {...}, "projetos": [{ "slug", "caminho" }], "estrategia": "..." }` —
   só o que ele decidiu; campo ausente fica como está.
2. `node scripts/setup.cjs --aplicar <arquivo> --ensaio` e mostre a saída **inteira**:
   cada chave com valor de antes e de depois, cada projeto, o `ESTRATEGIA.md` e o escopo.
   Acrescente a lista das `fixas` — os gates de segurança ficam ligados sem pergunta, e
   ele precisa saber que existem.
3. Confirme com `AskUserQuestion`: **"Gravar"** (recomendada) ou **"Ajustar"** (volta à
   pergunta que ele apontar). Sem a palavra dele, nada é gravado.
4. `node scripts/setup.cjs --aplicar <arquivo>`. Exit 2 é recusa e **nada foi
   gravado**: leia o stderr. Erro de chave, valor ou caminho se corrige no payload — volte
   ao passo 2. Recusa de escopo `usuario` porque a pasta de dados resolvida é a
   `.rainforest/` do **projeto** não se corrige no payload: diga a ele que a configuração
   de usuário iria parar no repositório, e ofereça as duas saídas — gravar no projeto
   (`--escopo projeto`, sabendo que pode ir para o commit) ou apontar `RFM_ROOT` para uma
   pasta de dados própria e refazer o `--ensaio`.
5. **Confira pela saída real**: rode `node scripts/setup.cjs --plano-entrevista` e
   confira, chave a chave, que o `valor` de cada chave do payload é o decidido — é ele que
   traz o valor de chave de texto (`idioma`), que o estado sem argumento não mostra. Linha
   do `--ensaio` com aviso de que o projeto vence o escopo usuário termina com o valor do
   projeto, e isso é o esperado; fora disso, divergência é defeito a reportar, não detalhe.
6. Entregue o foco ao `/foco` e apague o arquivo temporário.

