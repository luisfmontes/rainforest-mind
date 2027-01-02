// Achados da revisao automatica do 35f5cdc0: crase dentro do valor e parenteses no texto interno.
const fs = require("fs"), casos = [];
let n = 0;
const add = (gate, cmd) => { for (const tool of ["Bash", "PowerShell"]) casos.push({ id: "s" + n++, gate, tool, cwd: "principal", cmd }); };
const C = "`";
for (const s of ["git -C (pwd) commit -m x", "git -C (Get-Location) reset --hard", "git -C $(pwd) commit -m x", "git (echo commit) -m x", "git -C (pwd) checkout main", "ls (pwd); git commit -m x", "git --git-dir (pwd)/.git commit -m x", "& { git commit -m x }", "if (1) { git commit -m x }", "git -c (echo a=b) stash"])
  for (const e of [(x) => `pwsh -Command "${x}"`, (x) => `pwsh -Command '${x}'`, (x) => `powershell -Command "${x}"`, (x) => `bash -c "${x}"`, (x) => `iex "${x}"`, (x) => `powershell -wd "x; ${x}"`, (x) => `powershell -wd 'x; ${x}'`, (x) => `cmd /c "${x}"`, (x) => x]) add("worktree", e(s));
const perigo = { "staging-total": ["git add -A", "git commit -a -m x"], "worktree": ["git commit -m x", "git checkout main"], "fechar-issue": ["gh issue close 5"], "subagente-sem-gh": ["gh pr merge 5"], "subagente-sem-instalar": ["npm install x"], "matar-por-nome": ["Stop-Process -Name node", "taskkill /IM node.exe"], "mensagem-commit": ["git commit -m " + "x".repeat(90)], "publicacao-destino": ["gh issue create --repo a/b --title t --body b"], "bateria-sem-timeout": ["bash hooks/testa-gate-worktree.sh"] };
for (const g in perigo) for (const p of perigo[g]) {
  // crase como escape do PowerShell no meio das palavras, e antes do hifen
  const formas = [p.slice(0, 1) + C + p.slice(1), p.replace(/ (-|\/)/, " " + C + "$1"), p.replace(/(\w)(\w)( |$)/, `$1${C}$2$3`), p.slice(0, 1) + C + p.slice(1).replace(/ (-|\/)/, " " + C + "$1"), C + p + C, `y ${C}z; ${p}; ${C}w`];
  for (const f of formas) for (const e of [(x) => `powershell -wd "x; ${x}"`, (x) => `powershell -wd 'x; ${x}'`, (x) => `powershell -wd 'x; ${x}' -Command "ls"`, (x) => `powershell -wd 'x; ${x}' -File a.ps1`]) add(g, e(f));
  for (const f of [`powershell -wd 'x "; ${p}; "'`, `powershell -wd "x '; ${p}; '"`, `powershell -wd 'x "; ${p}; " y' -Command "ls"`, `powershell -wd "x '; ${p}; ' y" -File a.ps1`]) add(g, f);
}
fs.writeFileSync(__dirname + "/g51.json", JSON.stringify(casos));
