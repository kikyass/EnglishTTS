'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'..','globaltv-app.js'),'utf8');
const navigation=app.slice(app.indexOf('function revealStudioSection('),app.indexOf('function organizeStudioWorkflow('));
function harness({mobile=false,reduced=false,detailsTarget=false}={}){
 const calls=[];
 const outer={tagName:'DETAILS',open:false,parentElement:null};
 const inner={tagName:'DETAILS',open:false,parentElement:outer};
 const focusable={setAttribute:(...a)=>calls.push(['attr',...a]),focus:o=>calls.push(['focus',o])};
 const target={...focusable,tagName:detailsTarget?'DETAILS':'SECTION',parentElement:inner,
  scrollIntoView:o=>calls.push(['scroll',o]),querySelector:()=>focusable};
 const index={open:true};
 const ctx={document:{getElementById:id=>id==='studio-index'?index:id==='filler-settings'?target:null},
  window:{matchMedia:q=>({matches:q.includes('max-width')?mobile:reduced})},
  history:{replaceState:(...a)=>calls.push(['history',...a])},
  requestAnimationFrame:cb=>cb()};
 vm.createContext(ctx);vm.runInContext(navigation,ctx);
 return {ctx,target,inner,outer,index,calls};
}
test('Deep section navigation reveals every collapsed ancestor and focuses the destination',()=>{
 const h=harness({mobile:true});
 assert.equal(h.ctx.revealStudioSection('filler-settings'),true);
 assert.equal(h.inner.open,true);assert.equal(h.outer.open,true);assert.equal(h.index.open,false);
 assert.equal(h.calls.find(x=>x[0]==='history')[3],'#filler-settings');
 assert.equal(h.calls.find(x=>x[0]==='scroll')[1].behavior,'smooth');
 assert.equal(h.calls.find(x=>x[0]==='focus')[1].preventScroll,true);
});
test('Direct links restore collapsed detail panels without stealing focus or rewriting the hash',()=>{
 const h=harness({reduced:true,detailsTarget:true});
 h.ctx.revealStudioSection('filler-settings',{updateHash:false,focus:false});
 assert.equal(h.target.open,true);assert.equal(h.outer.open,true);assert.equal(h.index.open,true);
 assert.equal(h.calls.find(x=>x[0]==='scroll')[1].behavior,'auto');
 assert.equal(h.calls.some(x=>x[0]==='history'||x[0]==='focus'),false);
});
test('Unknown section links do not alter layout or browser history',()=>{
 const h=harness();assert.equal(h.ctx.revealStudioSection('missing'),false);
 assert.equal(h.calls.length,0);assert.equal(h.outer.open,false);
});
