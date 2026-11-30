'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const nativeDir=process.env.GLOBALTV_MODEL_DIR||path.join(root,'tests','model-fixtures');
const nativeReady=fs.existsSync(path.join(nativeDir,'vietnamese_g2p.js'))&&fs.existsSync(path.join(nativeDir,'tts_config.json'));
function context(extra={}){
 const c={console,performance,URL,Blob,setTimeout,clearTimeout,Float32Array,Float64Array,Int16Array,Uint8Array,...extra};
 c.self=c;vm.createContext(c);return c;
}
function read(n){return fs.readFileSync(path.join(n==='vietnamese_g2p.js'||n==='tts_config.json'?nativeDir:root,n),'utf8');}
function planner(tuning,script='Xin chao quy vi, hom nay co thong bao moi.'){
 const msgs=[],c=context({postMessage:m=>msgs.push(m)});
 vm.runInContext(read('vietnamese-numbers.js'),c);
 vm.runInContext(read('globaltv-preprocess.worker.js'),c);
 c.self.onmessage({data:{type:'prepare',id:1,payload:{text:script,chunk:192,firstChunk:192,
  controls:{'pronunciation-rules':'','auto-english':false,'prosody-mode':'natural','human-mode':'off','punct-mode':'natural','clarity-mode':'clear'},
  pauses:{naturalRhythm:true,comma:150},tuning}}});
 assert.equal(msgs[0]?.type,'prepared',msgs[0]?.message);
 return msgs[0].result;
}
function engine(){const c=context({postMessage(){}});vm.runInContext(read('globaltv-inference.worker.js'),c);return c;}

test('Control panel exposes 23 active engine knobs including linked gain and 30 real pause values',()=>{
 const html=read('index.html'),app=read('globaltv-app.js'),worker=read('globaltv-inference.worker.js'),prep=read('globaltv-preprocess.worker.js');
 const keys=[...html.matchAll(/data-tuning-key="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(keys.length,23);assert.equal(new Set(keys).size,23);
 assert(!keys.includes('firstChunkChars')&&!keys.includes('workerCredits'));
 assert(keys.includes('tempoGainEnabled')&&keys.includes('tempoGainMinPercent'));
 const pauseKeys=[...html.matchAll(/data-pause-key="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(pauseKeys.length,30);assert.equal(new Set(pauseKeys).size,30);
 assert(pauseKeys.includes('filler'));assert(html.includes('data-pause-key="comma"'));
 assert(html.includes('data-section-number="5.4"')&&html.includes('Settings Profiles &amp; Defaults'));
 for(const key of keys){assert(app.includes(key),'Missing control schema: '+key);assert(prep.includes(key)||worker.includes(key)||app.includes(key));}
 assert(app.includes("localStorage.setItem(TUNING_STORAGE_KEY"));
 assert(app.includes("localStorage.setItem(UI_STORAGE_KEY"));
 assert(html.includes('tune-import-file')&&html.includes('tune-export'));
 assert(html.includes('pause-natural')&&html.includes('pause-restore'));
});

test('Studio categories follow the reordered Voice, Timing, Script workflow and index labels match',()=>{
 const html=read('index.html'),content=html.slice(html.indexOf('<div id="studio-content"'));
 const order=['section-voice','section-timing','section-script','section-audio','ai-panel'];
 const positions=order.map(id=>content.indexOf(`id="${id}"`));
 assert(positions.every((value,i)=>value>=0&&(i===0||value>positions[i-1])));
 assert.match(html,/id="section-voice"[^>]*data-section-number="1\.0"/);
 assert.match(html,/id="section-timing"[^>]*data-section-number="2\.0"/);
 assert.match(html,/id="section-script"[^>]*data-section-number="3\.0"/);
 assert(html.includes('>1.0  Voice &amp; Reading Style</a>'));
 assert(html.includes('>2.0  Speech Timing &amp; Pauses</a>'));
 assert(html.includes('>3.0  Script &amp; Pronunciation</a>'));
 assert(html.includes('>1.5  ON AIR · SELECTED PROFILE</a>'));
 assert(html.includes('id="cast-selected-profile" aria-live="polite" data-section-number="1.5"'));
});

test('Comma-protection switch is real: default separates, disabled can combine',()=>{
 const text='Xin chao cac ban, hom nay co tin moi.';
 const strict=planner({},text),off=planner({hardCommaBoundary:false},text);
 assert.equal(strict.delivery.length,2);
 assert.equal(strict.delivery[0].punctuation,'comma');
 assert.equal(off.delivery.length,1);
 assert(off.delivery[0].breaks.some(b=>b.kind==='comma'));
 assert.strictEqual(planner({hardCommaBoundary:true},text).delivery.length,2);
});

test('All engine tuning properties reach synthesis cues unchanged',()=>{
 const tuning={segmentReleaseMs:420,releaseWords:1,hardCommaBoundary:true,fillerGainPercent:37,
  fillerDurationPercent:180,fillerFadeMs:240,commaDurationPercent:170,periodGainPercent:142};
 const p=planner(tuning,'Xin chao quy vi, rat han hanh duoc gap lai.');
 assert.equal(JSON.stringify(p.delivery[0].tuning),JSON.stringify(tuning));
});

test('Filler gain and fade can be tuned without changing adjacent speech',()=>{
 const c=engine();
 const evaluate=tuning=>{
  c.tuning=tuning;
  return vm.runInContext(`(()=>{
   const samples=new Float32Array(12000).fill(1),amount=new Float32Array(10).fill(1);
   const weights={fillerMask:new Uint8Array(10)};
   for(let i=2;i<7;i++)weights.fillerMask[i]=1;
   applyProsodyEnvelope(samples,amount,weights,{style:'off',tuning},24000);
   return {neighbor:samples[200],body:samples[4200],tail:samples[8350]};
  })()`,c);
 };
 const base=evaluate({}),quieter=evaluate({fillerGainPercent:30,fillerFadeMs:280});
 assert(quieter.body<base.body*.55);
 assert(Math.abs(quieter.neighbor-base.neighbor)<.01);
 const zeroFade=evaluate({fillerFadeMs:0});
 assert(zeroFade.tail>base.tail);
});

test('Longer filler percentage slows marked neural phonemes',{skip:!nativeReady},()=>{
 const c=engine();
 vm.runInContext(read('vietnamese_g2p.js'),c);
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);
 c.cfg=JSON.parse(read('tts_config.json'));
 const get=percent=>{
  c.percent=percent;
  return vm.runInContext(`(()=>{
   const text='day la um mot cau',lang=cfg.language_id_map.VI;
   const p=phonemePlan(text,cfg,lang),start=text.indexOf('um');
   const w=readingTempoWeights(text,p.phonemes,[{start,end:start+2,kind:'filler',level:'manual'}],
    cfg,lang,{style:'natural',pauses:{naturalRhythm:true},tuning:{fillerDurationPercent:percent}},p.boundaries);
   return [...w].filter((n,i)=>w.fillerMask[i]).reduce((a,b)=>a+b,0)/
     [...w.fillerMask].reduce((a,b)=>a+b,0);
  })()`,c);
 };
 assert(get(160)<get(100));
});

test('Word duration adjustment changes only punctuation word weights',{skip:!nativeReady},()=>{
 const c=engine();
 vm.runInContext(read('vietnamese_g2p.js'),c);
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);
 c.cfg=JSON.parse(read('tts_config.json'));
 const get=percent=>{
  c.percent=percent;
  return vm.runInContext(`(()=>{
   const text='xin chao cac ban',lang=cfg.language_id_map.VI;
   const p=phonemePlan(text,cfg,lang),weights=readingTempoWeights(text,p.phonemes,[],cfg,lang,
    {style:'off',punctuation:'comma',tuning:{commaDurationPercent:percent},pauses:{naturalRhythm:true}},p.boundaries);
   const end=p.boundaries.get(text.indexOf('ban'));
   return {tail:weights.slice(end).reduce((a,b)=>a+b,0)/weights.slice(end).length,
    first:weights[1]};
  })()`,c);
 };
 const a=get(139),b=get(190);
 assert(b.tail<a.tail);
 assert.equal(a.first,b.first);
});

test('End allowance and zero-word mode can disable release; one-word restriction cannot affect earlier words',{skip:!nativeReady},()=>{
 const c=engine();
 vm.runInContext(read('vietnamese_g2p.js'),c);
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);
 c.cfg=JSON.parse(read('tts_config.json'));
 const result=vm.runInContext(`(()=>{
  const text='kinh chao quy vi khan gia',lang=cfg.language_id_map.VI;
  const p=phonemePlan(text,cfg,lang),phonemes=p.phonemes;
  const make=()=>phonemes.map(id=>id?11:1),zero=make(),none=make(),tiny=make(),one=make(),three=make();
  const v0=extendNeuralSegmentEnd(zero,phonemes,cfg,24000,[],0,{text,boundaries:p.boundaries,maxWords:3});
  const vn=extendNeuralSegmentEnd(none,phonemes,cfg,24000,[],300,{text,boundaries:p.boundaries,maxWords:0});
  const vt=extendNeuralSegmentEnd(tiny,phonemes,cfg,24000,[],5,{text,boundaries:p.boundaries,maxWords:1});
  const v1=extendNeuralSegmentEnd(one,phonemes,cfg,24000,[],300,{text,boundaries:p.boundaries,maxWords:1});
  const v3=extendNeuralSegmentEnd(three,phonemes,cfg,24000,[],300,{text,boundaries:p.boundaries,maxWords:3});
  const start=p.boundaries.get(text.lastIndexOf('gia'));
  return {v0,vn,vt,v1,v3,unchanged:none.every((v,i)=>v===zero[i]),earlier:one.slice(0,start).some((v,i)=>v!==zero[i])};
 })()`,c);
 assert.equal(result.v0,0);assert.equal(result.vn,0);assert.equal(result.vt,0);assert(result.unchanged);assert(result.v1>0);assert(result.v3>=result.v1);
 assert.equal(result.earlier,false);
});

test('Worker cache control can disable reuse between repeated generations',async()=>{
 const messages=[],c=context({postMessage:(m,transfer=[])=>messages.push(structuredClone(m,{transfer}))});
 vm.runInContext(read('globaltv-inference.worker.js'),c);
 vm.runInContext('sessionReady=true;config={sample_rate:24000};segment=async()=>new Float32Array(2400).fill(.1)',c);
 const base={credits:4,segments:['xin chao'],delivery:[{style:'off',punctuation:'none',pauses:{naturalRhythm:true,none:0}}],
  settings:{speaker:1,tempo:1,variation:'0.38',variationValue:.38,cast:{pitch:0,body:1,presence:1,dynamics:0},
   cleanup:'raw',volume:.92,tuning:{cacheEnabled:false}},record:false};
 await c.generate({...base,id:1});await c.generate({...base,id:2});
 const stats=messages.filter(m=>m.type==='result');
 assert.equal(stats.length,2);assert.equal(stats[1].cacheHits,0);
});


test('V5.36.3 UI and engine defaults use zero final words and 5 ms release',()=>{
 const html=read('index.html'),app=read('globaltv-app.js'),worker=read('globaltv-inference.worker.js');
 assert.match(html,/data-tuning-key="segmentReleaseMs"[^>]+min="0" max="600" step="1" value="5"/);
 assert.match(html,/data-tuning-key="releaseWords"[^>]+min="0" max="3" step="1" value="0"/);
 assert.match(app,/segmentReleaseMs:5,releaseWords:0/);
 assert.match(app,/RELEASE_DEFAULT_MIGRATION_KEY/);
 const c=engine();
 assert.equal(vm.runInContext('SYNTHESIS_SEGMENT_RELEASE_MS',c),5);
});
