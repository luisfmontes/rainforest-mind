// casos com aspas internas, todos os gates, para a sonda do revisor
const fs=require("fs"),out=[];let n=0;const B="ZQBjAGgAbwA=",C=String.fromCharCode(92);
const P={worktree:["git -c user.name=@a b@ commit -m x","git -c @core.x=a b@ reset --hard","git commit -m @a; b@","bash -c @git checkout main@","echo a > @z.txt@"],
"staging-total":["git -c user.name=@a b@ add -A","bash -c @git add -A@","git -C @.@ add -A"],"subagente-sem-instalar":["npm --prefix @a b@ install x","bash -c @npm install x@"],
"mensagem-commit":["git commit -m @Assunto curto.@","git commit -m @"+"x y ".repeat(30)+"@"],"fechar-issue":["gh issue close 5 --comment @a b@","gh issue comment 5 --body @a; b@"],"subagente-sem-gh":["gh pr merge 5 --body @a b@"],
"matar-por-nome":["Stop-Process -Name @node@","taskkill /IM @node.exe@ /F","bash -c @pkill node@"],"bateria-sem-timeout":["bash -c @bash hooks/testa-gate-worktree.sh@"],
"publicacao-destino":["gh issue create --repo @x/y@ --body @a b@","git push @origin@ main"],"verificador-staged":["git commit -m @a b@"]};
const sep=[["x; ",""],["x;",";"],["x | ",""],["","; y"],["(",")"]];
for(const tool of ["Bash","PowerShell"])for(const g in P)for(const p of P[g])for(const o of ["-wd","-if","-of","-WorkingDirectory"])for(const[a,b]of sep)
 for(const v of [`"${a}${p.split("@").join("'")}${b}"`,`'${a}${p.split("@").join('"')}${b}'`,`"${a}${p.split("@").join(C+'"')}${b}"`])
  for(const f of [""," -File a.ps1",' -Command "ls"'," -ec "+B]) out.push({id:"q"+ ++n,gate:g,cwd:g==="verificador-staged"?"verif":"principal",tool,cmd:`powershell ${o} ${v}${f}`});
fs.writeFileSync(__dirname+"/g31.json",JSON.stringify(out));console.log(n);
