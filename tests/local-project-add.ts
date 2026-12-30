import "./lib/isolated-env.mjs";
import {readFileSync,mkdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {assertTempRepo} from './lib/git-hygiene.mjs';
import {createProjectOverview} from '../src/project-overview';
import {Projects} from '../src/doors';
import {projectFixture} from './lib/firstmate-project-fixture';
// Projects → Add local project (docs/units/local-project-add.md): one authenticated desktop POST registers the repository at
// once, with no card and no Task; the repository checks, aliases, duplicates and access gates still hold.
let pass=0,fail=0;const ok=(v:unknown,n:string)=>{console.log((v?'ok ':'FAIL ')+n);v?pass++:fail++;};
const f=await projectFixture();
try{
 const projects=async()=>(await f.api('/api/policies')).body.projects as any[],runs=async()=>(await f.api('/api/wruns')).body.runs as any[];
 const before=(await projects()).length,runsBefore=(await runs()).length,cardsBefore=(await f.api('/api/scards')).body.cards.length;
 const add=await f.api('/api/projects/local-registration',{path:f.repo,name:'Local fixture'});
 const after=await projects(),added=JSON.parse(readFileSync(join(f.data,'projects.json'),'utf8')).find((p:any)=>p.id===add.body.project);
 ok(add.status===200&&typeof add.body.project==='string'&&add.body.href===`#/project/${add.body.project}`&&add.body.existing===false&&!add.body.task,'one POST registers the local project and answers the project, not a Task');
 ok(after.length===before+1&&added?.name==='Local fixture'&&added?.base==='main','the project is in the registry with its name and base');
 ok((await f.api('/api/scards')).body.cards.length===cardsBefore,'no confirmation card is raised');
 ok((await runs()).length===runsBefore,'no Task is started: no coding, staffing or proposal');
 const repeat=await f.api('/api/projects/local-registration',{path:f.repo});
 ok(repeat.status===200&&repeat.body.project===add.body.project&&repeat.body.existing===true&&(await projects()).length===before+1,'already registered returns the existing project');
 for(const [label,path] of [['missing',join(f.root,'missing')],['nonrepo',f.root],['protected',f.data],['relative','./repo']]){
  const r=await f.api('/api/projects/local-registration',{path});ok(r.status===409&&r.body.code&&r.body.tw,label+' returns safe actionable error');
 }
 const make=(name:string)=>{const path=assertTempRepo(join(f.root,name));mkdirSync(path);for(const args of [['init','-b','main'],['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-m','Fixture']])if(Bun.spawnSync(['git',...args],{cwd:path,stdout:'pipe',stderr:'pipe'}).exitCode)throw new Error('fixture git setup');return path;};
 const alias=join(f.root,'alias');symlinkSync(f.repo,alias);
 const viaAlias=await f.api('/api/projects/local-registration',{path:alias});
 ok(viaAlias.body.existing&&viaAlias.body.project===add.body.project,'symlink alias opens existing canonical project');
 const simultaneous=make('dedup'),count=(await projects()).length;const pair=await Promise.all([f.api('/api/projects/local-registration',{path:simultaneous}),f.api('/api/projects/local-registration',{path:simultaneous})]);
 ok(pair.every(r=>r.status===200)&&pair[0].body.project===pair[1].body.project&&(await projects()).length===count+1,'two requests at once for one repository register it once');
 const two=await Promise.all([f.api('/api/projects/local-registration',{path:make('one')}),f.api('/api/projects/local-registration',{path:make('two')})]);
 ok(two.every(r=>r.status===200&&r.body.existing===false)&&(await projects()).length===count+3,'two different repositories at once are both registered (one write at a time)');
 const invalid=await f.api('/api/projects/local-registration',{path:make('fields'),base:'other'});ok(invalid.status===409,'unknown authority fields refused');
 let called=0;const overview=createProjectOverview({dataDir:f.data,engine:{} as any,projects:new Projects(f.data),session:'local-test-session',worktrees:{all:()=>[]},registerLocalProject:async()=>{called++;return{};}});
 const req=new Request('http://127.0.0.1/api/projects/local-registration',{method:'POST',body:'{}'}),url=new URL(req.url);
 ok((await overview.handle(req,url,{kind:'desktop'},true))?.status===401&&!called,'unauthenticated registration refused before inspection');
 ok((await overview.handle(req,url,{kind:'phone'},true))?.status===403&&!called,'phone cannot register local paths');
 ok((await overview.handle(new Request(req.url),url,{kind:'desktop'},false))?.status===405&&!called,'GET cannot register');
 const file=join(f.data,'projects.json'),saved=readFileSync(file,'utf8');
 const missingRoot={id:'missing-old',name:'Missing old',path:join(f.root,'absent-old'),base:'main',sensitive:[],proposed:null,proposedAt:null,approvedAt:null};writeFileSync(file,JSON.stringify([...JSON.parse(saved),missingRoot]));
 const next=await f.api('/api/projects/local-registration',{path:make('with-missing-old')});ok(next.status===200&&next.body.project&&!next.body.existing,'unrelated nonexistent project root does not block new registration');
}finally{await f.close();}
console.log(`local-project-add: ${pass} passed, ${fail} failed`);process.exitCode=fail?1:0;
