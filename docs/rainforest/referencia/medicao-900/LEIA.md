# Medição da #900

Comandos para comparar um conserto com a 2.49.12 (`bef3f6cc`). São material do desenho, não baterias do repo.

- `g31.cjs` e `g51.cjs`: geram as listas de casos (`g31.json` e `g51.json`, ao lado do script).
- `tabela-da-issue.cjs <saida.json>`: gera os exemplos das duas listas do comentário da #900.
- `p31.cjs <casos.json> <raizA> <raizB>`: roda os gates das duas raízes (pastas com `hooks/` e `scripts/`) e conta o que a A barra e a B deixa passar (`perdeu`) e o contrário (`novo`). A variável `N` limita os processos em paralelo.

No `35f5cdc0`, `g51` dá 78 perdas e a tabela da Issue dá 13. O conserto novo precisa dar zero, fora `-wd "$D"`.
