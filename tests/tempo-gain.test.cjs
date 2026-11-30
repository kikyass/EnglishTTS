'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8');
const worker=fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8');
const exportWorker=fs.readFileSync(path.join(root,'globaltv-export.worker.js'),'utf8');
function matrix(tuning={}){
 const ctx={console,overrides:tuning};vm.createContext(ctx);
 vm.runInContext('function readStudioTuning(){return {...{tempoGainEnabled:true,tempoGainMinPercent:72,pitchOffset:0,bodyPercent:100,presencePercent:100,dynamicsPercent:100},...overrides};}',ctx);
 vm.runInContext(app.slice(app.indexOf('// Five distinct native V-TTS speaker embeddings'),app.indexOf('let autoSetupPromise=null;')),ctx);
 return ctx;
}
function get(ctx,js){return vm.runInContext(js,ctx);}
function mastering(source,name,endMarker){
 const from=source.indexOf('function castAndMaster('),end=source.indexOf(endMarker,from);
 assert(from>0&&end>from,name);
 const c={console,Float32Array,Math};vm.createContext(c);vm.runInContext(source.slice(from,end),c);
 return c;
}
const masteringContexts=[mastering(app,'app','function fadeSegment('),mastering(worker,'inference','function fade('),mastering(exportWorker,'export','function pcmBytes(')];
const sample=new Float32Array(2400).map((_,i)=>.36*Math.sin(2*Math.PI*230*i/24000)+.04*Math.sin(2*Math.PI*590*i/24000));
const peak=a=>Math.max(...a.map(v=>Math.abs(v)));
const rms=a=>Math.sqrt([...a].reduce((s,x)=>s+x*x,0)/a.length);

test('Tempo and gain are paired, independent of all five pitch columns',()=>{
 const c=matrix();
 const levels=get(c,'Object.values(VOICE_VARIANTS).map(v=>[v.tempo,voiceTempoGain(v),v.pitchShift])');
 assert.equal(levels.length,25);
 for(let row=0;row<5;row++){
  const gain=(72+row*7)/100;
  for(let column=0;column<5;column++){
   const [tempo,actual,pitch]=levels[row*5+column];
   assert.equal(tempo,Number((1.2+row*.1).toFixed(2)));
   assert(Math.abs(actual-gain)<1e-9);
   assert.equal(pitch,[-.8,-.4,0,.4,.8][column]);
  }
 }
 assert.equal(get(c,'VOICE_VARIANTS[DEFAULT_GRID_ID].tempo'),1.4);
 assert.equal(get(c,'voiceTempoGain(VOICE_VARIANTS[DEFAULT_GRID_ID])'),.86);
});

test('Five trained voices and ten styles preserve the same gain for each row',()=>{
 const c=matrix();
 const all=get(c,'Object.values(VOICE_IDENTITIES).flatMap(s=>Object.values(READING_STYLES).flatMap(style=>Object.values(VOICE_VARIANTS).map(v=>voiceTempoGain(v))))');
 assert.equal(all.length,1250);
 for(let i=0;i<all.length;i++)assert(Math.abs(all[i]-([.72,.79,.86,.93,1][Math.floor((i%25)/5)]))<1e-9);
});

test('Volume linkage can be disabled; slower-row floor is adjustable',()=>{
 const off=matrix({tempoGainEnabled:false});
 assert.deepEqual([...get(off,'Object.values(VOICE_VARIANTS).map(v=>voiceTempoGain(v))')],Array(25).fill(1));
 const more=matrix({tempoGainMinPercent:60});
 assert.deepEqual([...get(more,'[0,1,2,3,4].map(row=>voiceTempoGain(VOICE_VARIANTS[`p2_t${120+row*10}`]))')],[.6,.7,.8,.9,1]);
 const equal=matrix({tempoGainMinPercent:100});
 assert.equal(get(equal,'voiceTempoGain(VOICE_VARIANTS.p2_t120)'),1);
});

test('Mastered PCM gain monotonically changes real samples and is identical in all three pipelines',()=>{
 const cast={body:1.05,presence:1.02,dynamics:.10};
 for(const cleanup of ['clean','warm','raw']){
  const reference=[];
  for(const c of masteringContexts){
   c.input=sample;c.config=cast;c.preset=cleanup;
   const measures=[];
   for(const level of [.72,.79,.86,.93,1]){
    c.level=level;
    const a=vm.runInContext('castAndMaster(input,24000,{...config,tempoGain:level},preset,.98)',c);
    measures.push({rms:rms(a),peak:peak(a),head:a.slice(10,18)});
   }
   for(let i=1;i<measures.length;i++)assert(measures[i].rms>measures[i-1].rms,cleanup+' needs audible gain ordering');
   assert(measures.every(x=>x.peak<.985001),cleanup+' output must not clip');
   reference.push(measures);
  }
  for(let engine=1;engine<reference.length;engine++)for(let i=0;i<5;i++){
   assert(Math.abs(reference[engine][i].rms-reference[0][i].rms)<1e-7,'stream/WAV levels identical');
  }
 }
});

test('Peak protection caps overly loud RAW waveforms without hard clipping',()=>{
 for(const c of masteringContexts){
  c.loud=new Float32Array(1024).fill(1.8);
  c.level=1;
  const safe=vm.runInContext('castAndMaster(loud,24000,{tempoGain:level},"raw",.98)',c);
  assert(peak(safe)<=.985001);
 }
});

test('Control panel persists both linked-gain settings and shows row gain',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.match(html,/data-tuning-key="tempoGainEnabled"[^>]*checked/);
 assert.match(html,/data-tuning-key="tempoGainMinPercent"[^>]*value="72"/);
 assert.match(html,/Link output volume to tempo/);
 assert.match(app,/tempoGain:voiceTempoGain\(variant,t\)/);
 assert.match(app,/tempoGainEnabled:true,tempoGainMinPercent:72/);
 assert.match(app,/renderVoiceVariants\(\);renderVoiceCast\(\);renderReadingStyles\(\)/);
 assert.match(app,/localStorage\.setItem\(TUNING_STORAGE_KEY/);
 assert.match(exportWorker,/const selectedGain=Number\(cast\?\.tempoGain\)/);
 assert.match(worker,/const selectedGain=Number\(cast\?\.tempoGain\)/);
});

test('Matrix renderer displays 25 cells and all five tempo/gain pairs',()=>{
 const elements={};
 function node(tag='div'){
  return {tag,children:[],textContent:'',className:'',style:{},attributes:{},
   append(...items){this.children.push(...items);},replaceChildren(...items){this.children=[...items];},
   setAttribute(k,v){this.attributes[k]=v;}};
 }
 for(const name of ['variant-grid','variant-summary'])elements[name]=node();
 const ctx={console,document:{createElement:node},$:name=>elements[name],overrides:{tempoGainEnabled:true,tempoGainMinPercent:72}};
 vm.createContext(ctx);
 vm.runInContext('function readStudioTuning(){return {...{tempoGainEnabled:true,tempoGainMinPercent:72,pitchOffset:0,bodyPercent:100,presencePercent:100,dynamicsPercent:100},...overrides};}',ctx);
 vm.runInContext(app.slice(app.indexOf('// Five distinct native V-TTS speaker embeddings'),app.indexOf('let autoSetupPromise=null;')),ctx);
 vm.runInContext('renderVoiceVariants()',ctx);
 let grid=elements['variant-grid'].children;
 assert.equal(grid.length,36); // corner + five headings + five *(row header + five cells)
 const labels=grid.filter(x=>x.className==='variant-axis-row');
 const buttons=grid.filter(x=>x.tag==='button');
 assert.equal(labels.length,5);assert.equal(buttons.length,25);
 assert.deepEqual(labels.map(l=>l.children[1].textContent),['72% gain','79% gain','86% gain','93% gain','100% gain']);
 assert(buttons[0].attributes['aria-label'].includes('72% output gain'));
 assert(buttons[12].attributes['aria-label'].includes('86% output gain'));
 assert(elements['variant-summary'].textContent.includes('86% volume linked to tempo'));
 ctx.overrides.tempoGainEnabled=false;
 vm.runInContext('renderVoiceVariants()',ctx);
 grid=elements['variant-grid'].children;
 assert(grid.filter(x=>x.className==='variant-axis-row').every(x=>x.children[1].textContent==='100% gain'));
 assert(elements['variant-summary'].textContent.includes('(link off)'));
});
