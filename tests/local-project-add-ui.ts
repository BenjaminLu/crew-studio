import "./lib/isolated-env.mjs";
import {readFileSync,readdirSync,mkdirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {projectFixture} from './lib/firstmate-project-fixture';
import {withSession} from './boot.mjs';
const f=await projectFixture();const record=readdirSync(join(f.root,'runtime')).find(x=>x.endsWith('.json'))!;const base=JSON.parse(readFileSync(join(f.root,'runtime',record),'utf8')).origin;
let pass=0,fail=0;const ok=(v:unknown,n:string)=>{console.log((v?'ok ':'FAIL ')+n);v?pass++:fail++;};
const browser=withSession(await chromium.launch({headless:true}),base,'offline-project-session');
try{
 for(const [width,lang,theme] of [[1280,'en','light'],[390,'zh-TW','dark']] as const){
 const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:theme});const page=await ctx.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(([lang,theme])=>{localStorage.setItem('crew.lang',lang);localStorage.setItem('crew.theme',theme);localStorage.setItem('crew.chatOpen','0');},[lang,theme]);
 await page.goto(base+'/#/projects');await page.locator('[data-add-local-project]').click();await page.locator('#project-local-path').fill('/missing-fixture-path');await page.locator('[data-local-project-form] button[type=submit]').click();await page.locator('[data-local-project-form] [role=alert]').waitFor();ok((await page.locator('[data-local-project-form] [role=alert]').innerText()).includes(lang==='en'?'unavailable':'無法使用'),`${width}: missing path has actionable localized error`);
 await page.locator('[data-local-project-form] [data-cancel-add-project]').click();ok(await page.locator('[data-local-project-form]').count()===0,`${width}: cancel closes form`);
 await page.locator('[data-add-local-project]').click();await page.locator('#project-local-path').fill(f.repo);await page.locator('#project-local-name').fill('Browser fixture');
 const screenshots=join(import.meta.dir,'out/local-project-add');mkdirSync(screenshots,{recursive:true});await page.screenshot({path:join(screenshots,`${width}-${lang}-${theme}-form.png`),fullPage:true});
 ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${width}: no horizontal overflow`);
 await page.locator('[data-local-project-form] button[type=submit]').click();await page.waitForURL(/#\/project\/local-[0-9a-f]+$/);const added=(await f.api('/api/projects')).body.find((p:any)=>p.path===realpathSync(f.repo));
 ok(!!added&&page.url().endsWith('#/project/'+added.id)&&(width===1280?added.name==='Browser fixture':true),`${width}: Add registers at once and lands on the new project (the second time: the existing one)`);
 await page.locator('h1').waitFor();ok((await page.locator('h1').innerText()).includes('Browser fixture'),`${width}: the project page shows the project`);await page.screenshot({path:join(screenshots,`${width}-${lang}-${theme}-project.png`),fullPage:true});ok((await f.api('/api/scards')).body.cards.every((c:any)=>c.status!=='open'),`${width}: no confirmation card`);ok((await f.api('/api/projects')).body.filter((p:any)=>p.path===realpathSync(f.repo)).length===1,`${width}: registered once`);ok(!errors.length,`${width}: no page errors`);await ctx.close();
 }
 {// Projects lives in Settings (docs/units/backbone-nav.md): the + beside it opens the form, without a stop at the projects index
 const ctx=await browser.newContext({viewport:{width:1280,height:900}});const page=await ctx.newPage();await page.addInitScript(()=>{localStorage.setItem('crew.lang','en');localStorage.setItem('crew.chatOpen','0');});await page.goto(base+'/#/settings');
 const plus=page.locator('[data-settings-studio] [data-settings-add-project]');await plus.waitFor();ok(await plus.isVisible(),'Settings\' Projects entry carries a visible add button');
 await plus.click();await page.waitForURL(/#\/projects$/);await page.locator('[data-local-project-form]').waitFor();await page.waitForFunction(()=>document.activeElement?.id==='project-local-path',null,{timeout:3000}).catch(()=>{});ok(await page.evaluate(()=>document.activeElement?.id==='project-local-path'),'add from Settings opens the form with the path field focused');
 await page.locator('[data-local-project-form] [data-cancel-add-project]').click();await page.locator('[data-add-local-project]').click();ok(await page.locator('[data-local-project-form]').count()===1,'add on the projects index itself opens the form');await ctx.close();}
 ok(!(await f.api('/api/wruns')).body.runs.length,'browser registration starts no Task');
}finally{await browser.close();await f.close();}
console.log(`local-project-add-ui: ${pass} passed, ${fail} failed`);process.exitCode=fail?1:0;
