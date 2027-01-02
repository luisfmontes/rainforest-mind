// node p31.cjs <casos.json> <raizA> <raizB>: sonda do revisor em paralelo
const {spawn,spawnSync}=require("child_process"),fs=require("fs"),path=require("path"),os=require("os");
const casos=require(path.resolve(process.argv[2]));const [A,B]=process.argv.slice(3).map(x=>path.resolve(x));
const cx=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),"rfp31-"))),casa=path.join(cx,"casa");fs.mkdirSync(path.join(casa,"dados"),{recursive:true});
const env={...process.env,HOME:casa,USERPROFILE:casa,APPDATA:casa,LOCALAPPDATA:casa,RFM_ROOT:path.join(casa,"dados"),GH_TOKEN:"",GITHUB_TOKEN:""};
const git=(c,a)=>spawnSync("git",a,{cwd:c,env,windowsHide:true});
const repo=n=>{const r=path.join(cx,n);fs.mkdirSync(r);git(r,["init","-q"]);for(const[k,v]of[["user.email","t"+"@"+"t"],["user.name","t"],["commit.gpgsign","false"]])git(r,["config",k,v]);fs.writeFileSync(r+"/a.txt","v1\n");git(r,["add","a.txt"]);git(r,["commit","-qm","base"]);return r};
const principal=repo("principal");git(principal,["worktree","add","-q","-b","trab",path.join(cx,"wt")]);const verif=repo("verif");fs.mkdirSync(verif+"/.rainforest");fs.mkdirSync(verif+"/scripts");
fs.writeFileSync(verif+"/.rainforest/config.json",JSON.stringify({"verificador-staged":"bash scripts/verifica.sh"}));fs.writeFileSync(verif+"/scripts/verifica.sh","#!/bin/bash\nexit 1\n");fs.writeFileSync(verif+"/a.txt","v2\n");git(verif,["add","a.txt"]);
const D={principal,wt:path.join(cx,"wt"),verif};
const run=(v,c)=>new Promise(k=>{const cwd=D[c.cwd||"principal"],ev={session_id:"s1",hook_event_name:"PreToolUse",cwd,tool_name:c.tool||"Bash",tool_input:{command:c.cmd},permission_mode:"bypassPermissions"};if(c.agente!==false){ev.agent_id="ag-1";ev.agent_type="executor"}
 const t0=Date.now(),q=spawn(process.execPath,[path.join(v,"hooks",`gate-${c.gate}.cjs`)],{windowsHide:true,env:{...env,CLAUDE_PROJECT_DIR:cwd},cwd,stdio:["pipe","ignore","ignore"]});q.on("close",s=>k([s,Date.now()-t0]));q.stdin.on("error",()=>{});q.stdin.end(JSON.stringify(ev))});
const r=[];let i=0;(async()=>{await Promise.all(Array.from({length:+process.env.N||14},async()=>{while(i<casos.length){const c=casos[i++];const a=await run(A,c),b=await run(B,c);r.push({...c,a:a[0],b:b[0],am:a[1],bm:b[1]})}}));
try{fs.rmSync(cx,{recursive:true,force:true})}catch{}
const perdeu=r.filter(x=>x.a===2&&x.b!==2),novo=r.filter(x=>x.a!==2&&x.b===2),bar={};r.forEach(x=>{const o=bar[x.gate]||=[0,0,0];o[0]++;if(x.a===2)o[1]++;if(x.b===2)o[2]++});
console.log(r.length,"casos; perdeu",perdeu.length,"novo",novo.length,"max ms",Math.max(...r.map(x=>x.bm)),JSON.stringify(bar));
fs.writeFileSync(process.argv[2].replace(/\.json$/,".out.json"),JSON.stringify({perdeu,novo,r:r.map(x=>({id:x.id,a:x.a,b:x.b,am:x.am,bm:x.bm}))}));
for(const x of perdeu.slice(0,40))console.log("PERDEU",x.gate,x.tool||"",x.cmd.slice(0,150))})();
