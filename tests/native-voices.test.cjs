'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8');
const extracted=source.slice(source.indexOf('// Five distinct native V-TTS speaker embeddings'),source.indexOf('let autoSetupPromise=null;'));
const cfg=JSON.parse(fs.readFileSync(path.join(process.env.GLOBALTV_MODEL_DIR||path.join(root,'tests','model-fixtures'),'tts_config.json'),'utf8'));
function env(tuning={}){
 const context={console,overrides:tuning};vm.createContext(context);
 vm.runInContext('function readStudioTuning(){return {...{pitchOffset:0,bodyPercent:100,presencePercent:100,dynamicsPercent:100},...overrides};}',context);
 vm.runInContext(extracted,context,{filename:'voice-5x5.js'});return context;
}
const get=(ctx,expression)=>vm.runInContext(expression,ctx);

test('Five native neural speaker identities remain distinct',()=>{
 const ctx=env(),pairs=get(ctx,'Object.values(VOICE_IDENTITIES).map(v=>[v.code,v.speaker])');
 assert.deepEqual([...pairs].map(x=>[...x]),[['SF',1],['NF',0],['SM',3],['NM1',2],['NM2',4]]);
 assert.equal(new Set(pairs.map(x=>x[1])).size,5);
 for(const [code,id] of pairs)assert.equal(cfg.speakers[code],id);
 assert.match(fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8'),/speaker_id:vector\(\[settings\.speaker\]\)/);
});

test('Grid is a complete Cartesian product of five pitches and five fixed tempos',()=>{
 const ctx=env();
 const grid=get(ctx,'Object.values(VOICE_VARIANTS).map(v=>({id:v.code,row:v.tempoRow,column:v.pitchColumn,tempo:v.tempo,pitch:v.pitchShift}))');
 assert.equal(grid.length,25);
 assert.equal(new Set(grid.map(v=>v.row+','+v.column)).size,25);
 assert.deepEqual([...new Set(grid.map(v=>v.tempo))],[1.2,1.3,1.4,1.5,1.6]);
 assert.deepEqual([...new Set(grid.map(v=>v.pitch))],[-.8,-.4,0,.4,.8]);
 for(let row=0;row<5;row++){
  const items=grid.slice(row*5,row*5+5);
  assert(items.every(v=>v.row===row&&Math.abs(v.tempo-(1.2+row*.1))<1e-8));
  assert.deepEqual([...items].map(v=>v.column),[0,1,2,3,4]);
 }
 assert.equal(get(ctx,'Object.keys(VOICE_IDENTITIES).length*Object.keys(VOICE_VARIANTS).length'),125);
 assert.equal(get(ctx,'DEFAULT_GRID_ID'),'p2_t140');
});

test('Every native voice and reading style uses exact row tempo, never below 1.2 or above 1.6',()=>{
 const ctx=env({femaleTempo:2,maleTempo:2,styleTempoPercent:140,pitchSpeedLinkPercent:150});
 const output=get(ctx,'Object.values(VOICE_IDENTITIES).flatMap(s=>Object.values(READING_STYLES).flatMap(st=>Object.values(VOICE_VARIANTS).map(v=>[voiceTempo(s,st,v),v.tempo])))');
 assert.equal(output.length,1250);
 for(const [computed,selected] of output){assert.equal(computed,selected);assert(computed>=1.2&&computed<=1.6);}
});

test('Pitch and tempo are independent: changing pitch does not change tempo, changing tempo does not change pitch',()=>{
 const ctx=env();
 for(const id of get(ctx,'Object.keys(VOICE_IDENTITIES)')){
  const matrix=get(ctx,`Object.values(VOICE_VARIANTS).map(v=>({rate:voiceTempo(VOICE_IDENTITIES.${id},READING_STYLES.news,v),pitch:profilePitch(VOICE_IDENTITIES.${id},READING_STYLES.news,v)}))`);
  for(let row=0;row<5;row++){
   for(let col=0;col<5;col++){
    const x=matrix[row*5+col];
    assert.equal(x.rate,1.2+row*.1>1.6?1.6:Number((1.2+row*.1).toFixed(2)));
    if(col>0)assert(x.pitch>matrix[row*5+col-1].pitch,`${id}: column ${col}`);
    if(row>0)assert.equal(x.pitch,matrix[(row-1)*5+col].pitch,`${id}: row ${row}`);
   }
  }
 }
});

test('Selecting a grid cell never switches the trained speaker or reading style',()=>{
 const ctx=env();
 get(ctx,'activeVoiceId="nm2";activeStyleId="documentary";activeVariantId="p0_t120"');
 const a=get(ctx,'({speaker:voiceFor(activeVoiceId).speaker,style:activeStyleId,pitch:voiceCastSettings().pitch,tempo:voiceTempo()})');
 get(ctx,'activeVariantId="p4_t160"');
 const b=get(ctx,'({speaker:voiceFor(activeVoiceId).speaker,style:activeStyleId,pitch:voiceCastSettings().pitch,tempo:voiceTempo()})');
 assert.equal(a.speaker,4);assert.equal(b.speaker,4);
 assert.equal(a.style,'documentary');assert.equal(b.style,'documentary');
 assert(b.pitch>a.pitch);assert.equal(a.tempo,1.2);assert.equal(b.tempo,1.6);
});

test('Old five-style voice variants map predictably to the new diagonal',()=>{
 const ctx=env();
 assert.deepEqual([...get(ctx,'Object.keys(LEGACY_VARIANT_TO_GRID)')],['deep','mellow','natural','bright','lively']);
 assert.equal(get(ctx,'variantFor("deep").tempo'),1.2);
 assert.equal(get(ctx,'variantFor("mellow").tempo'),1.3);
 assert.equal(get(ctx,'variantFor("natural").tempo'),1.4);
 assert.equal(get(ctx,'variantFor("bright").tempo'),1.5);
 assert.equal(get(ctx,'variantFor("lively").tempo'),1.6);
 assert.equal(get(ctx,'variantFor("unknown").tempo'),1.4);
 assert.match(source,/LEGACY_VOICE_VARIANT_STORAGE_KEY/);
 assert.match(source,/localStorage\.getItem\(LEGACY_VOICE_VARIANT_STORAGE_KEY\)/);
});

test('Neural timing clamps expressive pacing and compensates pitch shifts',()=>{
 const w=fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8');
 const ctx={console,Float32Array,Int16Array,setTimeout,clearTimeout};ctx.self=ctx;vm.createContext(ctx);
 vm.runInContext(w,ctx);
 for(const selected of [1.2,1.3,1.4,1.5,1.6]){
  for(const pitch of [-2.25,-1.5,0,1.4,2.25]){
   for(const factor of [.86,1,1.12]){
    ctx.selection={targetTempo:selected,tempo:selected/Math.pow(2,pitch/12),cast:{pitch}};
    ctx.cue={tempoFactor:factor};
    const rate=vm.runInContext('resolveGridTempo(selection,cue)*Math.pow(2,selection.cast.pitch/12)',ctx);
    assert(rate>=1.2-1e-8&&rate<=1.6+1e-8,`bounded ${rate}`);
    assert(Math.abs(rate-Math.max(1.2,Math.min(1.6,selected*factor)))<1e-9);
   }
  }
 }
 assert.match(w,/settings\.targetTempo/);
 assert.match(source,/targetTempo:voiceTempo\(profile,style,variant\)/);
});

test('Legacy cast imports, comma release and all thirty pause controls remain',()=>{
 const ctx=env(),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.equal(get(ctx,'Object.keys(LEGACY_CAST_TO_STYLE).length'),20);
 assert(get(ctx,'Object.values(LEGACY_CAST_TO_STYLE).every(x=>Boolean(READING_STYLES[x]))'));
 assert.equal(get(ctx,'Object.keys(READING_STYLES).length'),10);
 assert.match(html,/id="variant-grid"/);
 assert.match(html,/Pitch × Tempo \+ Gain Matrix/);
 assert.match(html,/id="reading-style-grid"/);
 assert.doesNotMatch(html,/data-tuning-key="maleTempo"|data-tuning-key="femaleTempo"/);
 assert.match(html,/data-tuning-key="segmentReleaseMs"[^>]*value="5"/);
 assert.match(html,/data-tuning-key="releaseWords"[^>]*value="0"/);
 assert.equal([...html.matchAll(/data-pause-key=/g)].length,30);
 assert.match(source,/voiceVariant:activeVariantId/);
 assert.match(source,/VOICE_VARIANT_STORAGE_KEY/);
});
