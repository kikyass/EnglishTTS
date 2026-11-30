'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),policy=require('../globaltv-refinement.js');
test('Tone allowances lengthen voiced vowels and preserve checked endings',()=>{
 const run=(text,speaker)=>{const phones=[1,2],config={symbols:['','a','t']},weights=[1,1],cue=policy.refineCue(text,{},{});policy.prepareWeights(weights,text,phones,config,cue,new Map([[0,0],[text.length,2]]));const amount=[20,5];const stats=policy.govern(amount,phones,config,weights,text,cue,{speaker},24000);return {amount,stats};};
 const plain=run('ma',0),hoi=run('mả',0),nga=run('mã',0),south=run('mã',1);
 assert(hoi.stats.toneExtraFrames>0);assert(hoi.stats.toneExtraFrames>=nga.stats.toneExtraFrames);
 assert.equal(south.stats.toneExtraFrames,hoi.stats.toneExtraFrames);
 assert.equal(hoi.amount[1],plain.amount[1]);
 assert.equal(run('mát',0).stats.toneExtraFrames,0);
 assert.equal(run('mạ',0).stats.toneExtraFrames,0);
 assert.equal(run('mâ',0).stats.toneExtraFrames,0);
 assert.deepEqual(run('ma\u0309',0).amount,hoi.amount);
});
function engine(){const c={console,performance,URL,Blob,setTimeout,clearTimeout,Float32Array,Float64Array,Uint8Array};c.self=c;c.postMessage=()=>{};vm.createContext(c);vm.runInContext(fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8'),c);vm.runInContext(fs.readFileSync(path.join(__dirname,'model-fixtures/vietnamese_g2p.js'),'utf8'),c);vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);c.cfg=JSON.parse(fs.readFileSync(path.join(__dirname,'model-fixtures/tts_config.json'),'utf8'));return c;}
test('Cadence governs every grid row and pitch without changing phones or tones',()=>{
 const c=engine();for(const rate of [1.2,1.3,1.4,1.5,1.6])for(const pitch of [-2,-.8,0,.8,2]){
 c.rate=rate;c.pitch=pitch;
 const r=vm.runInContext(`(()=>{const text='Chúng ta cùng xây dựng một tương lai tốt đẹp cho mọi người',settings={targetTempo:rate,cast:{pitch}},cue=GlobalTVRefinement.refineCue(text,{style:'off'},settings);const plan=phonemePlan(text,cfg,cfg.language_id_map.VI),before=JSON.stringify(plan),weights=readingTempoWeights(text,plan.phonemes,[],cfg,cfg.language_id_map.VI,cue,plan.boundaries),amount=plan.phonemes.map(id=>id?7:1);const stats=GlobalTVRefinement.govern(amount,plan.phonemes,cfg,weights,text,cue,settings,24000);return {stats,preserved:before===JSON.stringify(plan),floors:amount.every((n,i)=>n>=weights.articulationFloor[i])};})()`,c);
 assert(r.preserved&&r.floors);assert(Number.isFinite(r.stats.speechWpm));if(!r.stats.constrained)assert(Math.abs(r.stats.speechWpm-policy.pace(rate))<2);
 }
});
test('Keyword pauses survive pitch conversion and terminal samples remain intact',()=>{
 const c=engine();for(const pitch of [-2.25,0,2.25]){c.pitch=pitch;
 const r=vm.runInContext(`(()=>{const text='Chúng ta cần tự do',settings={targetTempo:1.4,cast:{pitch}},cue=GlobalTVRefinement.refineCue(text,{style:'off',punctuation:'period',pauses:{breathing:false,forcedJoin:true,internalCompression:true},marks:[{start:12,end:17,kind:'focus'}]},settings);cue.refinement.pitchRatio=2**((pitch+cue.pitchSemitones)/12);const plan=phonemePlan(text,cfg,cfg.language_id_map.VI),weights=readingTempoWeights(text,plan.phonemes,cue.marks,cfg,cfg.language_id_map.VI,cue,plan.boundaries),amounts=plan.phonemes.map(()=>3),audio=new Float32Array(24000).fill(.25),after=addInternalParagraphBreaths(audio,amounts,weights,cue,24000),mixed=deliveryAudio(after,24000,cue);return {pause:(after.length-audio.length)/24000/cue.refinement.pitchRatio,tail:(mixed.length-after.length)/24,last:mixed[after.length-1],joining:cue.pauses.forcedJoin,compress:cue.pauses.internalCompression};})()`,c);
 assert(r.pause>=.2&&r.pause<=.4);assert(r.tail>=600&&r.tail<=1000);assert.equal(r.last,.25);assert(!r.joining&&!r.compress);
 }
});
test('All styles receive the shared policy without mutating source cues',()=>{
 const original={style:'off',punctuation:'period',pauses:{comma:0},marks:[]},copy=JSON.stringify(original);
 for(const style of ['off','natural','poetry','story','restrained','expressive']){const c=policy.refineCue('Chúng ta bảo vệ phẩm giá và tự do.',{...original,style},{targetTempo:1.6});assert.equal(c.refinement.targetWpm,270);assert(c.marks.some(m=>m.kind==='focus'));assert(policy.tailMs(c)>=600&&policy.tailMs(c)<=900);assert(Math.abs(c.pitchSemitones)<=.18);}
 assert.equal(JSON.stringify(original),copy);assert.equal(policy.refineCue('Xin chào quý vị.',original,{}).marks.length,0);
});
test('Unsafe duration demands report limits and preserve active phone floors',()=>{
 const cue=policy.refineCue('một hai ba bốn năm sáu bảy tám',{},{}),amounts=[1,1,1],weights={articulationFloor:new Uint8Array([3,2,3])};const stats=policy.govern(amounts,[1,2,3],{},weights,'một hai ba bốn năm sáu bảy tám',cue,{},24000);assert(stats.constrained);assert(amounts.every((n,i)=>Number.isInteger(n)&&n>=weights.articulationFloor[i]));
});
test('Punctuation minimums, longer custom pauses and paragraph spacing remain meaningful',()=>{
 for(const [kind,min] of [['comma',160],['semicolon',280],['period',500]]){const cue=policy.refineCue('xin chào',{punctuation:kind,pauses:{[kind]:0}},{});assert.equal(policy.tailMs(cue),min);cue.pauses[kind]=1400;assert.equal(policy.tailMs(cue),1400);}
 const cue=policy.refineCue('sự thật',{punctuation:'period',paragraphBreakLines:2,pauses:{blankLine:1600}},{});assert.equal(policy.tailMs(cue),1600);
});
test('App and worker embed the same canonical policy',()=>{const shared=fs.readFileSync(path.join(root,'globaltv-refinement.js'),'utf8');for(const name of ['globaltv-app.js','globaltv-inference.worker.js'])assert(fs.readFileSync(path.join(root,name),'utf8').startsWith(shared));});
test('Foreign and English-looking words have no pre-word pause',()=>{
 const app=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8'),worker=fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8');
 assert(!app.includes("kind==='foreign'?pauseMs(cue,'foreign'"));assert(!worker.includes("kind==='foreign'?pauseMs(cue,'foreign'"));
 assert(app.includes('Foreign, English-looking and custom-English words have no pause before'));
});
test('Default foreign-word pause controls are zero before and after',()=>{
 const app=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.match(app,/natural:Object\.freeze\(\{[^\n]*foreign:0,foreignAfter:0/);
 assert.match(html,/id="pause-foreign"[^>]*value="0"/);
 assert.match(html,/id="pause-foreignAfter"[^>]*value="0"/);
});
test('Filler tails stay voiced; progressive focused sentences stay bounded',()=>{
 const c=engine(),r=vm.runInContext(`(()=>{const audio=new Float32Array(12000).fill(1),amount=Array(10).fill(1),weights={fillerMask:new Uint8Array(10)};for(let i=2;i<7;i++)weights.fillerMask[i]=1;applyProsodyEnvelope(audio,amount,weights,GlobalTVRefinement.refineCue('xin chào',{style:'off'},{}),24000);return {body:audio[4200],end:audio[8399]};})()`,c);assert(r.end>r.body*.9);
 const focused=policy.refineCue('sự thật',{punctuation:'period',periodAfterBreakCount:12,pauses:{progressive:true}},{}),plain=policy.refineCue('xin chào',{punctuation:'period',periodAfterBreakCount:12,pauses:{progressive:true}},{});assert(policy.tailMs(focused)<=1000);assert(policy.tailMs(plain)>1000);
});
