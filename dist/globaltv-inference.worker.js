'use strict';
// Shared vocal policy: phonemes and lexical tones are preserved.
const GlobalTVRefinement=(()=>{
 const version='5.46.0',frameSamples=512;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const words=text=>[...String(text||'').matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu)].length;
 const pace=rate=>260+25*(clamp(Number(rate)||1.4,1.2,1.6)-1.2);
 function hash(text){let h=2166136261;for(const c of text)h=Math.imul(h^c.codePointAt(0),16777619);return h>>>0;}
 function refineCue(text,cue={},settings={}){
  const c={...cue,pauses:{...cue.pauses,breathing:true,forcedJoin:false,internalCompression:false},marks:(cue.marks||[]).map(m=>({...m}))};
  if(!c.marks.some(m=>m.kind==='focus')){
   const rx=/\b(?:dignity|freedom|responsibility|purpose|truth)\b|phẩm giá|tự do|trách nhiệm|ý nghĩa|sự thật|hòa bình/giu;
   for(const m of String(text).matchAll(rx)){
    if(c.marks.some(x=>x.start<m.index+m[0].length&&x.end>m.index))continue;
    c.marks.push({start:m.index,end:m.index+m[0].length,kind:'focus',level:'auto'});
    if(c.marks.filter(x=>x.kind==='focus').length>=2)break;
   }
  }
  const seed=hash(text),focus=c.marks.some(m=>m.kind==='focus');
  const core=focus&&/^(period|question|exclaim|ellipsis)$/.test(c.punctuation||'');
  const rate=Number(settings.targetWpm)||pace(settings.targetTempo??settings.tempo??1.4);
  c.refinement={version,targetWpm:clamp(rate,260,270),wordCount:words(text),core,keywordPauseMs:200+seed%151,pointPauseMs:620+seed%181};
  c.pitchSemitones=clamp((Number(c.pitchSemitones)||0)*.35+((seed%5)-2)*.025,-.18,.18);
  c.tempoFactor=1;c.level=clamp(Number(c.level)||1,.97,1.035);
  return c;
 }
 function tailMs(cue){
  const r=cue.refinement,kind=cue.punctuation||'none';
  const floors={comma:160,semicolon:280,colon:250,dash:180,period:500,question:600,exclaim:550,ellipsis:650,parenOpen:80,parenClose:80,none:0};
  const value=Number(cue.pauses?.[kind]),mode=cue.punctMode==='dramatic'?1.15:cue.punctMode==='subtle'?.9:1;
  let ms=Math.max(floors[kind]??0,(Number.isFinite(value)?value:0)*mode);
  if(kind==='period'&&cue.pauses?.progressive===true){
   const ordinal=Math.max(1,Number(cue.periodAfterBreakCount)||1);
   ms=Math.max(ms,(Number(cue.pauses.progressiveStart)||680)+(Number(cue.pauses.progressiveGrowth)||1800)*(1-Math.exp(-.116*(ordinal-1))));
  }
  if(r?.core)ms=clamp(Math.max(ms,r.pointPauseMs),600,900);
  if(cue.paragraphBreakLines){const k=cue.paragraphBreakLines>1?'blankLine':'lineBreak';ms=Math.max(ms,Number(cue.pauses?.[k])||0,k==='blankLine'?800:600);}
  return clamp(ms,0,5000);
 }
 function prepareWeights(weights,text,phones,config,cue,boundaries){
  if(!cue.refinement)return weights;
  const symbol=i=>config.symbols?.[phones[i]]||Object.keys(config.symbol_to_id||{}).find(k=>config.symbol_to_id[k]===phones[i])||'';
  const stops=/^(?:t|d|k|p|b|g|c|ɗ|tʰ|kʰ|pʰ|t̚|k̚|p̚)$/u;
  weights.articulationFloor=new Uint8Array(phones.length);
  for(let i=0;i<phones.length;i++){
   const name=symbol(i),silent=phones[i]===0||/^(?:_|SP|sp|sil|SIL|pau|<sp>)$/.test(name);
   if(!silent){weights.articulationFloor[i]=stops.test(name)?3:2;weights[i]=Math.min(weights[i],stops.test(name)?.91:.98);}
  }
  const tokens=[...text.matchAll(/\S+/gu)];
  const last=tokens.at(-1);
  weights.terminalRange=last&&boundaries?.has(last.index)?{start:boundaries.get(last.index),end:boundaries.get(last.index+last[0].length),checked:/(?:ch|c|t|p)$/iu.test(last[0])}:null;
  // Tone accents are distinct from vowel-quality marks (ă â ê ô ơ ư).
  // Store exact G2P ranges; never guess alignment from character proportions.
  weights.toneRanges=tokens.flatMap(m=>{
   const nfd=m[0].normalize('NFD'),tone=/\u0309/u.test(nfd)?'hoi':/\u0303/u.test(nfd)?'nga':/\u0300/u.test(nfd)?'huyen':/\u0301/u.test(nfd)?'sac':/\u0323/u.test(nfd)?'nang':'ngang';
   const start=boundaries?.get(m.index),end=boundaries?.get(m.index+m[0].length);
   if(start===undefined||end===undefined)return [];
   const checked=/(?:ch|c|t|p)$/iu.test(m[0]);
   const foreign=(cue.marks||[]).some(x=>/foreign|english|abbr|acronym/.test(x.kind)&&x.start<m.index+m[0].length&&x.end>m.index);
   return foreign?[]:[{start,end,tone,checked}];
  });
  const boundary=offset=>{const word=tokens.find(m=>offset<m.index+m[0].length),start=word?.index??text.length;return boundaries?.get(start)??Math.round(phones.length*start/Math.max(1,text.length));};
  const joins=new Set(weights.withinWordJoins||[]),extra=[];
  for(const m of cue.marks||[]){if(m.kind!=='focus')continue;const at=boundary(m.start);if(at<0||joins.has(at))continue;extra.push({index:at,kind:'keyword',seconds:cue.refinement.keywordPauseMs/1000});}
  const points=[...(weights.breaths||[]),...extra].map(p=>p.seconds!==undefined?p:{...p,seconds:tailMs({...cue,punctuation:p.kind,paragraphBreakLines:0,refinement:{...cue.refinement,core:false}})/1000});
  const merged=new Map();for(const p of points){const prior=merged.get(p.index);if(!prior||p.seconds>prior.seconds)merged.set(p.index,p);}
  weights.breaths=[...merged.values()].sort((a,b)=>a.index-b.index);
  weights.joinSilenceMask=new Uint8Array(phones.length);weights.joinFlowMask=new Uint8Array(phones.length);
  return weights;
 }
 function govern(amount,phones,config,weights,text,cue,settings,sr){
  if(!cue.refinement)return null;
  const pitch=clamp((Number(settings.cast?.pitch)||0)+(Number(cue.pitchSemitones)||0),-2.25,2.25);
  const pitchRatio=2**(pitch/12),count=words(text),wpm=cue.refinement.targetWpm;
  const desired=Math.round(count*60/wpm*sr*pitchRatio/frameSamples);
  const floors=amount.map((v,i)=>v?Math.max(1,weights.articulationFloor?.[i]||1):0);
  const ceilings=amount.map((v,i)=>!v?0:Math.max(floors[i],Math.min(100,Math.ceil(v*(weights.articulationFloor?.[i]?3.5:2.5)))));
  // Alignment blanks are neural transition frames, not digital silence.
  const value=(i,scale)=>!amount[i]?0:clamp(amount[i]*scale,floors[i],ceilings[i]);
  let low=0,high=4;
  for(let step=0;step<30;step++){const mid=(low+high)/2,sum=amount.reduce((s,_,i)=>s+value(i,mid),0);if(sum<desired)low=mid;else high=mid;}
  const scaled=amount.map((_,i)=>value(i,(low+high)/2));
  const target=clamp(desired,Math.ceil(scaled.reduce((s,v)=>s+Math.floor(v),0)),Math.floor(scaled.reduce((s,v)=>s+Math.ceil(v),0)));
  const result=scaled.map(Math.floor);let remaining=target-result.reduce((s,v)=>s+v,0);
  const fractions=scaled.map((v,i)=>({i,f:v-Math.floor(v)})).sort((a,b)=>b.f-a.f);
  for(const {i,f} of fractions)if(remaining>0&&f>0){result[i]++;remaining--;}
  // Add voiced frames after the rate governor so it cannot cancel the allowance.
  // Modest tuning values, not universal measured tone-duration ratios.
  const southern=[1,3].includes(Number(settings.speaker));
  const allowances={ngang:1,huyen:1.04,sac:1.03,hoi:1.14,nga:southern?1.14:1.08,nang:1};
  let toneExtraFrames=0;
  for(const range of weights.toneRanges||[]){
   const factor=range.checked?1:allowances[range.tone];
   if(!(factor>1))continue;
   const vowels=[];
   for(let i=range.start;i<Math.min(range.end,result.length);i++){
    const name=config.symbols?.[phones[i]]||Object.keys(config.symbol_to_id||{}).find(k=>config.symbol_to_id[k]===phones[i])||'';
    if(result[i]>0&&/^[aeiouyɐɑɒæəɘɛɜɞɤɨɪɔɵœøʉʊʌɯɶɚɝ]/u.test(name))vowels.push(i);
   }
   const extra=Math.round(vowels.reduce((sum,i)=>sum+result[i],0)*(factor-1));
   for(let j=0;j<extra&&vowels.length;j++){result[vowels[j%vowels.length]]++;toneExtraFrames++;}
  }
  const ending=weights.terminalRange,allowance={question:.16,exclaim:.10,ellipsis:.20}[cue.punctuation]||0;
  let endingExtraFrames=0;
  if(ending&&allowance){
   const vowels=[];
   for(let i=ending.start;i<Math.min(ending.end,result.length);i++){
    const name=config.symbols?.[phones[i]]||Object.keys(config.symbol_to_id||{}).find(k=>config.symbol_to_id[k]===phones[i])||'';
    if(result[i]>0&&/^[aeiouyɐɑɒæəɘɛɜɞɤɨɪɔɵœøʉʊʌɯɶɚɝ]/u.test(name))vowels.push(i);
   }
   const extra=Math.min(4,Math.round(vowels.reduce((s,i)=>s+result[i],0)*allowance*(ending.checked?.35:1)));
   for(let j=0;j<extra&&vowels.length;j++){result[vowels[j%vowels.length]]++;endingExtraFrames++;}
  }
  for(let i=0;i<amount.length;i++)amount[i]=result[i];
  const frames=amount.reduce((s,v)=>s+v,0),seconds=frames*frameSamples/sr/pitchRatio;
  return {words:count,targetWpm:wpm,toneExtraFrames,endingExtraFrames,speechSeconds:seconds,speechWpm:seconds?count*60/seconds:0,constrained:Math.abs(frames-toneExtraFrames-endingExtraFrames-desired)>1};
 }
 function endingEnvelope(samples,amount,weights,cue){
  const range=weights.terminalRange,k=cue.punctuation;
  if(!range||!['question','exclaim','ellipsis'].includes(k))return samples;
  const total=amount.reduce((s,v)=>s+v,0);if(!total)return samples;
  const start=Math.floor(amount.slice(0,range.start).reduce((s,v)=>s+v,0)/total*samples.length),end=Math.min(samples.length,Math.ceil(amount.slice(0,range.end).reduce((s,v)=>s+v,0)/total*samples.length));
  for(let i=start;i<end;i++){const swell=Math.sin(Math.PI*(i-start)/Math.max(1,end-start-1))**2;samples[i]*=1+(k==='exclaim'?.12:k==='question'?.05:-.08)*swell;}
  return samples;
 }
 return {version,frameSamples,words,pace,refineCue,tailMs,prepareWeights,govern,endingEnvelope};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=GlobalTVRefinement;

'use strict';
// Runs on a dedicated Web Worker: no DOM or network speech API.
let models={},config=null,sessionReady=false,activeJob=0,wasmURLs=[];
let cancelRequested=false,workerBusy=false;
// Reuse zero-valued BERT buffers across paragraphs instead of allocating
// up to several megabytes for every text encoder call. Inference is serial.
let bertZeros=new Float32Array(0),jaZeros=new Float32Array(0);
function zeroEncoderTensor(width,n,which){
 const need=width*n;
 let pool=which==='bert'?bertZeros:jaZeros;
 if(pool.length<need){
  pool=new Float32Array(Math.max(need,Math.min(width*800,Math.max(width*64,pool.length*2))));
  if(which==='bert')bertZeros=pool;else jaZeros=pool;
 }
 return new ort.Tensor('float32',pool.subarray(0,need),[1,width,n]);
}

const say=(type,extra={})=>self.postMessage({type,...extra});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const humanError=e=>String(e&&e.message||e||'Unknown error');
function sanitizeG2PInput(text){return String(text||'').replace(/[^\p{L}\p{M}\p{N}\s]/gu,c=>' '.repeat(c.length));}

// The supplied G2P is syllable-local. Reassemble its exact output once,
// retaining character boundaries instead of re-phonemizing every prefix.
const wordTokens=new Map();
function phonemePlan(text,modelConfig,language){
 const clean=sanitizeG2PInput(text),symbols=modelConfig.symbol_to_id;
 const boundary=symbols['_']||0;
 const phones=[boundary],tones=[16],languages=[language],boundaries=new Map([[0,0]]);
 for(const match of clean.matchAll(/\S+/gu)){
  const key=language+'|'+match[0];
  let token=wordTokens.get(key);
  if(token){wordTokens.delete(key);wordTokens.set(key,token);}
  else{
   token=VietnameseG2P.textToPhonemes(match[0],symbols,language);
   // Very long malformed tokens must not occupy the reusable word cache.
   if(match[0].length<160){wordTokens.set(key,token);if(wordTokens.size>2048)wordTokens.delete(wordTokens.keys().next().value);}
  }
  const at=match.index,end=at+match[0].length;
  if(at)boundaries.set(at,phones.length===1?0:phones.length*2+1);
  for(let i=1;i<token.phonemes.length-1;i++){
   phones.push(token.phonemes[i]);tones.push(token.tones[i]);languages.push(token.languages[i]);
  }
  boundaries.set(end,phones.length*2+1);
 }
 phones.push(boundary);tones.push(16);languages.push(language);
 const result=VietnameseG2P.addBlanks({phonemes:phones,tones,languages},language);
 boundaries.set(clean.length,result.phonemes.length);
 result.boundaries=boundaries;
 return result;
}

// A single source of truth for the requested effective voice pace.
// Pitch shifting changes playback duration, so the neural-frame tempo is
// pre-compensated. After waveform pitch shift the final baseline stays inside
// the user-requested 1.20–1.60x range, regardless of the reading style.
function resolveGridTempo(settings,cue={}){
 const castPitch=Number(settings?.cast?.pitch)||0;
 const cuePitch=Number(cue?.pitchSemitones)||0;
 const recoveredRate=Number(settings?.tempo)*Math.pow(2,castPitch/12);
 const targetRate=Number(settings?.targetTempo??recoveredRate);
 const rate=Number.isFinite(targetRate)?Math.max(1.2,Math.min(1.6,targetRate)):1.4;
 const expression=Math.max(.86,Math.min(1.12,Number(cue?.tempoFactor)||1));
 return Math.max(1.2,Math.min(1.6,rate*expression))/Math.pow(2,Math.max(-2.25,Math.min(2.25,castPitch+cuePitch))/12);
}

// Cache original per-chunk audio only; enhancement can change independently.
// Copy on read/write because Float32 backing buffers are transferred for export.
const audioMemo=new Map();
// Voice-over editing benefits from reusing unchanged phrases across revisions.
// The former 8 MB limit discarded common news-length recordings too early.
const AUDIO_CACHE_LIMIT=24*1024*1024;
// V5.36.3 requested acoustic release allowance: 5 ms, with 0 ending words
// selected by default. Zero words disables added speech duration entirely.
// Neural frames are 512 samples: 5 ms is below one full frame at 24 kHz.
const SYNTHESIS_SEGMENT_RELEASE_MS=5;
// The supplied V-TTS decoder produces 512 output samples for each model frame.
const NEURAL_DECODER_HOP_SAMPLES=GlobalTVRefinement.frameSamples;
let audioMemoBytes=0;
function audioCacheKey(text,settings,cue){
 return JSON.stringify([text,settings.speaker,settings.tempo,settings.targetTempo,settings.variation,
  settings.variationValue,settings.cast?.pitch||0,GlobalTVRefinement.version,settings.tuning||{},cue]);
}
function cachedAudio(key){
 const audio=audioMemo.get(key);if(!audio)return null;
 audioMemo.delete(key);audioMemo.set(key,audio);return audio.slice();
}
function cacheAudio(key,audio){
 if(!audio?.length||audio.byteLength>AUDIO_CACHE_LIMIT/2)return;
 const old=audioMemo.get(key);if(old){audioMemoBytes-=old.byteLength;audioMemo.delete(key);}
 while(audioMemo.size&&audioMemoBytes+audio.byteLength>AUDIO_CACHE_LIMIT){
  const first=audioMemo.keys().next().value;audioMemoBytes-=audioMemo.get(first).byteLength;audioMemo.delete(first);
 }
 audioMemo.set(key,audio.slice());audioMemoBytes+=audio.byteLength;
}
// Any nonzero RELEASE BUDGET is contained within the current lexical phrase.
// This code only increases vowel frames within the selected 1-3 complete words
// at the end of this segment. Selecting 0 words disables the extension.
// Each comma is independently segmented, avoiding spillover to the next word.
function extendNeuralSegmentEnd(amount,phones,modelConfig,sampleRate,breaths=[],extraMs=SYNTHESIS_SEGMENT_RELEASE_MS,lexical=null){
 // A zero-word selection must be honored even for legacy settings imports.
 if(lexical && Number(lexical.maxWords)===0)return 0;
 const target=Math.max(0,Math.round(Math.max(0,extraMs)*sampleRate/(1000*NEURAL_DECODER_HOP_SAMPLES)));
 if(!target||!amount?.length)return 0;
 const symbols=modelConfig?.symbol_to_id||{};
 const silent=new Set([0]);
 for(const name of ['_','SP','sp','sil','SIL','pau','PAU','<space>','<sp>','<sil>']){
  if(Number.isInteger(symbols[name]))silent.add(symbols[name]);
 }
 // Never stretch phonemes before the last interior punctuation boundary.
 const kinds=new Set(['comma','period','question','exclaim','ellipsis','semicolon','colon','dash','restart']);
 let start=0;
 for(const b of breaths||[]){
  if(kinds.has(b.kind)&&b.index<amount.length)start=Math.max(start,b.index);
 }
 // An explicit word boundary is more reliable than an acoustic-time window:
 // it cannot touch the first syllable after a comma or after this chunk.
 let lastWordStart=start;
 if(lexical?.text&&lexical?.boundaries){
  const words=[...String(lexical.text).matchAll(/\S+/gu)].map(m=>m.index);
  if(words.length){
   const last=lexical.boundaries.get(words[words.length-1]);
   if(Number.isInteger(last))lastWordStart=Math.max(start,last);
   const maxWords=Math.max(0,Math.min(3,Math.round(Number(lexical.maxWords??3))));
   if(!maxWords)return 0;
   const earliest=lexical.boundaries.get(words[Math.max(0,words.length-maxWords)]);
   if(Number.isInteger(earliest))start=Math.max(start,earliest);
  }
 }
 // Vowels (not final stops or the onset of the next word) can be lengthened.
 // The fallback for unusual OOV symbols remains restricted to the same words.
 const symbolNames=modelConfig?.symbols||[];
 const isVowel=index=>{
  const id=phones[index];
  const name=symbolNames[id];
  return typeof name==='string'&&/^(?:ʷ)?[aeiouyɐɑɒæɛəɘɚɜɞɤɨɪʊʌɔœøɯʉɶă]/iu.test(name);
 };
 function collect(vowelsOnly){
  const found=[];
  for(let i=amount.length-1;i>=start;i--){
   const original=amount[i];
   if(!original||silent.has(phones[i])||vowelsOnly&&!isVowel(i))continue;
   // Bound stretch for each existing sound so the model cannot hallucinate
   // an additional syllable. Very short endings may use less than the allowance.
   const capacity=Math.min(100-original,Math.max(10,Math.ceil(original*1.55)));
   if(capacity>0)found.push({index:i,original,added:0,capacity,
    priority:i>=lastWordStart?1.40:1});
  }
  return found;
 }
 let candidates=collect(true);
 if(!candidates.length)candidates=collect(false);
 if(!candidates.length)return 0;
 let granted=0;
 while(granted<target){
  let chosen=null,highest=-1;
  for(const candidate of candidates){
   if(candidate.added>=candidate.capacity)continue;
   const score=candidate.original*candidate.priority/(candidate.added+1);
   if(score>highest){chosen=candidate;highest=score;}
  }
  if(!chosen)break;
  amount[chosen.index]++;chosen.added++;granted++;
 }
 return granted;
}
function disposeTensors(values){
 for(const tensor of new Set(Object.values(values||{}))){
  try{if(typeof tensor?.dispose==='function')tensor.dispose();}catch(_){ }
 }
}

async function setup(files){
  if(sessionReady)return;
  if(!files||!files['ort.min.js']||!files['vietnamese_g2p.js'])throw Error('Model files are missing');
  const loadJS=(name)=>{
    const u=URL.createObjectURL(new Blob([files[name]],{type:name.endsWith('.wasm')?'application/wasm':'text/javascript'}));
    try{importScripts(u);}finally{URL.revokeObjectURL(u);delete files[name];}
  };
  say('init-progress',{text:'Loading inference runtime in background…',percent:8});
  loadJS('ort.min.js');loadJS('vietnamese_g2p.js');
  // Some model-pack G2P builds export only to window, absent in a Worker.
  if(typeof VietnameseG2P==='undefined'&&typeof textToPhonemes==='function'&&typeof addBlanks==='function')self.VietnameseG2P={textToPhonemes,addBlanks};
  if(typeof ort==='undefined'||typeof VietnameseG2P==='undefined')throw Error('ONNX or Vietnamese text converter did not load in the worker');
  const paths={};
  for(const name of ['ort-wasm-simd.wasm','ort-wasm.wasm']){
    const u=URL.createObjectURL(new Blob([files[name]],{type:name.endsWith('.wasm')?'application/wasm':'text/javascript'}));wasmURLs.push(u);paths[name]=u;delete files[name];
  }
  ort.env.wasm.wasmPaths=paths;
  ort.env.wasm.numThreads=1;
  ort.env.wasm.simd=true;
  const loadModel=async(name,percent)=>{
    say('init-progress',{text:'Preparing '+name.replace('.onnx','')+'…',percent});
    const bytes=new Uint8Array(await files[name].arrayBuffer());
    delete files[name];
    models[name]=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all',enableCpuMemArena:true});
  };
  await loadModel('text_encoder.onnx',18);await pause(0);
  await loadModel('duration_predictor.onnx',42);await pause(0);
  await loadModel('flow.onnx',64);await pause(0);
  await loadModel('decoder.onnx',82);
  config=JSON.parse(await files['tts_config.json'].text());
  delete files['tts_config.json'];
  if(!config.symbol_to_id||!config.language_id_map)throw Error('Invalid AI configuration');
  sessionReady=true;
  say('ready',{sampleRate:config.sample_rate||24000});
}


// V5.3: low-memory broadcast voice-cast shaping. Post-synthesis pitch shifts are
// paired with a complementary model duration adjustment so final speaking TEMPO
// remains the chosen generated tempo (default 1.35x female / 1.50x male in v5.36.5).
function castPitch(samples,semitones){
  const semis=Math.max(-2.25,Math.min(2.25,Number(semitones)||0));
  if(Math.abs(semis)<.001)return new Float32Array(samples);
  const ratio=Math.pow(2,semis/12),n=Math.max(2,Math.round(samples.length/ratio));
  const out=new Float32Array(n);
  // Linear interpolation is cheap enough for low-memory Android worker execution.
  // The +/- 2.25 semitone safety limit keeps formant shifts moderate.
  for(let i=0;i<n;i++){
    const pos=Math.min(samples.length-1,i*ratio),j=Math.floor(pos),f=pos-j;
    const a=Number.isFinite(samples[j])?samples[j]:0;
    const b=Number.isFinite(samples[Math.min(samples.length-1,j+1)])?samples[Math.min(samples.length-1,j+1)]:0;
    out[i]=a+(b-a)*f;
  }
  return out;
}
function castTone(samples,sr,cast){
  const out=new Float32Array(samples.length);
  if(!cast)return out.set(samples),out;
  const body=Math.max(.75,Math.min(1.35,Number(cast.body)||1));
  const presence=Math.max(.75,Math.min(1.35,Number(cast.presence)||1));
  const dynamics=Math.max(0,Math.min(.60,Number(cast.dynamics)||0));
  const loAlpha=1-Math.exp(-2*Math.PI*430/sr);
  const hiAlpha=1-Math.exp(-2*Math.PI*2600/sr);
  let lo=0,hi=0,env=0;
  const release=Math.exp(-1/(sr*.08));
  for(let i=0;i<samples.length;i++){
    const x=Number.isFinite(samples[i])?samples[i]:0;
    lo+=loAlpha*(x-lo);hi+=hiAlpha*(x-hi);
    const shaped=lo*body+(hi-lo)+(x-hi)*presence;
    // Gentle, envelope-driven broadcast levelling; peak limiting stays in
    // existing Studio Clean/Warm mastering, which runs after this step.
    env=Math.max(Math.abs(shaped),env*release);
    const gain=1/(1+dynamics*Math.max(0,env-.18)*2.6);
    out[i]=shaped*gain;
  }
  return out;
}

function smoothing(samples,sr,preset='clean',peakTarget=.92){
  const out=new Float32Array(samples.length);
  if(preset==='raw'){
    out.set(samples);return out;
  }
  const warm=preset==='warm';
  const hpHz=warm?72:62,shelfHz=warm?3150:4300,highGain=warm?.88:.94,cutoff=warm?8500:9000;
  const w=2*Math.PI*Math.min(cutoff,sr*.45)/sr,c=Math.cos(w),s=Math.sin(w),alpha=s/Math.SQRT2,a0=1+alpha;
  const b0=(1-c)/2/a0,b1=(1-c)/a0,b2=(1-c)/2/a0,a1=-2*c/a0,a2=(1-alpha)/a0;
  const rc=1/(2*Math.PI*hpHz),hpAlpha=rc/(rc+1/sr),shelfAlpha=1-Math.exp(-2*Math.PI*shelfHz/sr);
  let prevIn=0,prevHP=0,shelf=0,x1=0,x2=0,y1=0,y2=0,peak=0;
  for(let i=0;i<samples.length;i++){
    const input=Number.isFinite(samples[i])?samples[i]:0;
    const hp=hpAlpha*(prevHP+input-prevIn);prevIn=input;prevHP=hp;
    shelf+=shelfAlpha*(hp-shelf);
    const shaped=shelf+(hp-shelf)*highGain;
    const y=b0*shaped+b1*x1+b2*x2-a1*y1-a2*y2;
    x2=x1;x1=shaped;y2=y1;y1=y;out[i]=y;
    const m=Math.abs(y);if(m>peak)peak=m;
  }
  const gain=peak?Math.min(1.22,Math.max(.01,Number(peakTarget)||.92)/peak):1;
  for(let i=0;i<out.length;i++)out[i]*=gain;
  return out;
}
// V5.10: combine broadcast coloration and cleanup in one streaming DSP pass.
// This is mathematically the same castTone -> smoothing chain, with one fewer
// full-size intermediate buffer and fewer memory bandwidth passes.
function castAndMaster(samples,sr,cast,preset='clean',peakTarget=.92){
 const len=samples.length,out=new Float32Array(len);
 const body=Math.max(preset==='raw'?.75:1.04,Math.min(1.35,Number(cast?.body)||1));
 const presence=Math.max(preset==='raw'?.75:1.02,Math.min(1.35,Number(cast?.presence)||1));
 const dynamics=Math.max(0,Math.min(.60,Number(cast?.dynamics)||0));
 const loAlpha=1-Math.exp(-2*Math.PI*430/sr);
 const hiAlpha=1-Math.exp(-2*Math.PI*2600/sr);
 const release=Math.exp(-1/(sr*.08));
 const warm=preset==='warm',raw=preset==='raw';
 const hpHz=warm?72:62,shelfHz=warm?3150:4300,highGain=warm?.88:.94,cutoff=warm?8500:9000;
 const w=2*Math.PI*Math.min(cutoff,sr*.45)/sr,c=Math.cos(w),s=Math.sin(w),alpha=s/Math.SQRT2,a0=1+alpha;
 const b0=(1-c)/2/a0,b1=(1-c)/a0,b2=(1-c)/2/a0,a1=-2*c/a0,a2=(1-alpha)/a0;
 const rc=1/(2*Math.PI*hpHz),hpAlpha=rc/(rc+1/sr),shelfAlpha=1-Math.exp(-2*Math.PI*shelfHz/sr);
 let lo=0,hi=0,env=0,prevIn=0,prevHP=0,shelf=0,x1=0,x2=0,y1=0,y2=0,peak=0;
 for(let i=0;i<len;i++){
  const x=Number.isFinite(samples[i])?samples[i]:0;
  lo+=loAlpha*(x-lo);hi+=hiAlpha*(x-hi);
  const shaped=lo*body+(hi-lo)+(x-hi)*presence;
  env=Math.max(Math.abs(shaped),env*release);
  const colored=Math.fround(shaped/(1+dynamics*Math.max(0,env-.18)*2.6));
  if(raw){out[i]=colored;peak=Math.max(peak,Math.abs(colored));continue;}
  const hp=hpAlpha*(prevHP+colored-prevIn);prevIn=colored;prevHP=hp;
  shelf+=shelfAlpha*(hp-shelf);
  const sh=shelf+(hp-shelf)*highGain;
  const y=b0*sh+b1*x1+b2*x2-a1*y1-a2*y2;
  x2=x1;x1=sh;y2=y1;y1=y;out[i]=y;
  const abs=Math.abs(out[i]);if(abs>peak)peak=abs;
 }
 if(!raw){
  const gain=peak?Math.min(1.22,Math.max(.01,Number(peakTarget)||.92)/peak):1;
  for(let i=0;i<len;i++)out[i]*=gain;
  peak*=gain;
 }
 // V5.36.7: master FIRST, then apply the selected grid row's gain.
 // Applying gain before normalization would cancel the variation. The final
 // output ceiling also protects RAW cleanup and 16/24-bit WAV exports.
 const selectedGain=Number(cast?.tempoGain);
 if(Number.isFinite(selectedGain)){
  const target=Math.max(.6,Math.min(1,selectedGain));
  const safe=peak>0?Math.min(target,.985/peak):target;
  if(safe!==1)for(let i=0;i<len;i++)out[i]*=safe;
 }
 return out;
}

function fade(samples,sr,tailMs=0){
  const head=Math.min(Math.floor(sr*.001),Math.floor(samples.length/3));
  const tail=Math.min(Math.floor(sr*Math.max(0,Number(tailMs)||0)/1000),Math.floor(samples.length/4));
  for(let i=0;i<head;i++){
    const v=Math.sin(((i+1)/(head+1))*Math.PI/2)**2;samples[i]*=v;
  }
  for(let i=0;i<tail;i++){
    const v=Math.sin(((i+1)/(tail+1))*Math.PI/2)**2;samples[samples.length-1-i]*=v;
  }
  return samples;
}
// Duration-based focus protects Vietnamese tones.
// V5.34: pause control values are millisecond outputs, not raw phoneme units.
function pauseMs(cue,key,fallback){
 const v=cue?.pauses?.[key];
 if(v===undefined||v===null||v==='')return fallback;
 const n=Number(v);return Number.isFinite(n)?Math.max(0,Math.min(5000,n)):fallback;
}
function readingTempoWeights(text,phones,marks,modelConfig,language,cue={},boundaries=null){
 const n=phones.length,weights=new Float32Array(n).fill(cue?.clarity==='extra'?.955:1);
 const focusMask=new Uint8Array(n),foreignMask=new Uint8Array(n),properMask=new Uint8Array(n),repeatMask=new Uint8Array(n),firstTakeMask=new Uint8Array(n),fillerMask=new Uint8Array(n);
 const endingWordMask=new Uint8Array(n);
 weights.focusMask=focusMask;weights.properMask=properMask;weights.repeatMask=repeatMask;weights.firstTakeMask=firstTakeMask;weights.fillerMask=fillerMask;
 weights.endingWordMask=endingWordMask;
 // Mark converted non-Vietnamese words for LOCAL loudness, never for an
 // increase to the whole recording. The same marking also drives slower G2P.
 weights.foreignMask=foreignMask;
 const memo=new Map(boundaries||[[0,0],[text.length,n]]);
 function boundary(offset){
  offset=Math.max(0,Math.min(text.length,Math.round(Number(offset)||0)));
  if(memo.has(offset))return memo.get(offset);
  let value=Math.round(n*offset/Math.max(1,text.length));
  try{
   const prefix=text.slice(0,offset).trimEnd();
   if(!prefix)value=0;
   else{
    const phones2=VietnameseG2P.addBlanks(VietnameseG2P.textToPhonemes(prefix,modelConfig.symbol_to_id,language),language).phonemes;
    let same=0;while(same<Math.min(n,phones2.length)&&phones[same]===phones2[same])same++;
    if(same>0)value=same;
   }
  }catch(_){ /* fallback to proportional index */ }
  value=Math.max(0,Math.min(n,value));memo.set(offset,value);return value;
 }
 function markEndingWord(offset,kind){
  let end=Math.max(0,Math.min(text.length,Math.round(Number(offset)||0)));
  while(end>0&&/\s/u.test(text[end-1]))end--;
  let start=end;
  while(start>0&&!/\s/u.test(text[start-1]))start--;
  if(start>=end)return;
  const from=boundary(start),to=boundary(end),level=kind==='period'?2:1;
  for(let j=Math.max(0,from);j<Math.min(n,to);j++)endingWordMask[j]=Math.max(endingWordMask[j],level);
 }
 // Give the lexical word immediately before commas and periods a controlled
 // phrase-final lengthening and localized prominence. Internal punctuation is
 // carried in cue.breaks; the chunk's own punctuation is carried separately.
 for(const point of cue?.breaks||[]){
  if(point.kind==='comma'||point.kind==='period')markEndingWord(point.at,point.kind);
 }
 if(cue?.punctuation==='comma'||cue?.punctuation==='period')markEndingWord(text.length,cue.punctuation);
 const style=cue?.style||'natural',s=style==='expressive'?1.35:style==='restrained'?.55:1;
 const wordPauses=[],withinWordJoins=[],tightWordJoins=[];
 for(const mark of (marks||[]).slice(0,160)){
  const start=boundary(mark.start),end=Math.max(start+1,boundary(mark.end));
  const kind=mark.kind||'english';
  if(kind==='syllable-join'){
   // This boundary is INSIDE an English word such as Glo-bal, not a
   // pause. Never add a word, letter or repeat break at this point.
   if(start>0&&start<n){
    withinWordJoins.push(start);
    // Global repeatedly sounded separated even when there was no digital
    // silence. Explicit forced coarticulation is limited to that complete
    // word, not arbitrary Vietnamese word boundaries or acronym letters.
    if(mark.sourceWord==='global')tightWordJoins.push(start);
   }
   continue;
  }
  const focus=kind==='focus'||kind==='repeat-clear';
  if(kind==='focus'&&cue?.style==='off'&&!cue?.refinement)continue;
  // Foreign tokens/initialisms receive explicit extra enunciation time;
  // English-looking words have already been transcribed for this VI-only model.
  const foreign=kind==='foreign'||kind==='english'||kind==='english-stress'||kind==='abbr'||kind==='abbr-letter'||kind==='acronym-word'||kind==='custom-english';
  // A repeat remains intelligible in both takes. The second is slower and
  // clearer, while the first is only slightly measured; neither take is
  // shortened or converted into a synthetic mumble.
  const natural=cue?.pauses?.naturalRhythm===true;
  const fillerDuration=Math.max(.70,Math.min(2,Number(cue?.tuning?.fillerDurationPercent??100)/100));
  const scale=kind==='repeat-clear'?(natural?.72:.64):kind==='repeat-first'?(natural?.94:.90):kind==='filler'?((natural?.44:.40)/fillerDuration):focus?(mark.level==='manual' ? Math.max(.72,1-.18*s):Math.max(.82,1-.105*s)):
   kind==='proper'?(natural?.94:.79):kind==='abbr'?(natural?.88:.71):kind==='abbr-letter'?(natural?.92:.78):kind==='acronym-word'?(natural?.90:.73):kind==='custom-english'?(natural?.90:.74):kind==='foreign'?(natural?.86:.68):kind==='english-stress'?(natural?.90:.74):kind==='english'?(natural?.92:.76):.82;
  const clarity=cue?.clarity||'clear';
  const clarityScale=clarity==='extra'?(natural?.96:.87):clarity==='original'?1.055:1;
  const adjusted=Math.min(1,scale*clarityScale);
  for(let j=start;j<Math.min(n,end);j++){
   weights[j]=Math.min(weights[j],adjusted);
   if(focus)focusMask[j]=Math.max(focusMask[j],kind==='repeat-clear'||mark.level==='manual'?2:1);
   if(kind==='repeat-clear')repeatMask[j]=1;
   if(kind==='repeat-first')firstTakeMask[j]=1;
   if(kind==='filler')fillerMask[j]=1;
   if(foreign)foreignMask[j]=1;
   if(kind==='proper')properMask[j]=1;
  }
  // Proper names, abbreviations and acronyms retain their lead-in cues.
  // Foreign, English-looking and custom-English words have no pause before
  // speech; their pronunciation clarity remains controlled by duration.
  const endOffset=Math.max(0,Math.min(text.length,mark.end));
  const before=kind==='proper'?pauseMs(cue,'properName',120):
    kind==='abbr'?pauseMs(cue,'abbr',135):kind==='acronym-word'?pauseMs(cue,'acronym',145):0;
  if(before>0)wordPauses.push({index:start,kind:'word',seconds:before/1000});
  if(kind==='filler'){
   // Fillers are deliberate conversational beats: let the voiced syllable
   // finish, then leave a clearly audible post-filler pause.
   const after=pauseMs(cue,'filler',180);
   if(after>0)wordPauses.push({index:Math.min(n,end),kind:'filler-after',seconds:after/1000});
  }
  if(kind==='abbr-letter'){
   const lead=pauseMs(cue,'letterBefore',60),tail=pauseMs(cue,'letterAfter',65);
   if(lead>0)wordPauses.push({index:start,kind:'letter',seconds:lead/1000});
   if(tail>0)wordPauses.push({index:Math.max(start,boundary(endOffset)),kind:'letter',seconds:tail/1000});
  }
  // Avoid stacking a new foreign after-gap on a punctuation chunk ending.
  // Foreign names may keep a lead-in pause before the complete name.
  if((kind==='english'||kind==='foreign'||kind==='custom-english')&&
     /[\p{L}\p{N}]/u.test(text.slice(endOffset))){
   const post=pauseMs(cue,'foreignAfter',80);
   if(post>0)wordPauses.push({index:Math.min(n,end),kind:'word-after-foreign',seconds:post/1000});
  }
 }
 // Periods receive a little more lengthening than commas. This applies even
 // when automatic expression is off, because it is lexical phrase timing,
 // not an emotional pitch effect.
 for(let j=0;j<n;j++){
  const ending=endingWordMask[j];
  if(ending){
   const desired=ending===2?(cue?.tuning?.periodDurationPercent??152):(cue?.tuning?.commaDurationPercent??139);
   weights[j]=Math.min(weights[j],100/Math.max(100,Math.min(220,Number(desired))));
  }
 }
 // Phrase-final slowing is a hallmark of Southern Vietnamese rhythm.
 // Avoid stretching the EOS/blank padding excessively.
 if(cue?.ending&&cue?.style!=='off'){
  const left=Math.max(0,n-Math.max(4,Math.ceil(n*.085)));
  for(let j=left;j<n-1;j++)weights[j]=Math.min(weights[j],cue?.style==='poetry'?.86:cue?.style==='story'?.91:.952);
 }
 // Only internal punctuation creates micro-breaks. Avoid the
 // lengthy sentence-final silences of the previous streaming implementation.
 const restartBreaks=(marks||[]).filter(m=>m.kind==='repeat-clear').map(m=>({at:m.start,kind:'restart',quote:false}));
 weights.breaths=[...(cue?.pauses?.breathing===false?[]:(cue?.breaks||[])),...restartBreaks].slice(0,42).map(b=>({index:boundary(b.at),kind:b.kind,quote:b.quote}))
   .concat(wordPauses).filter(b=>b.index>=0&&b.index<=n);
 weights.withinWordJoins=[...new Set(withinWordJoins)].sort((a,b)=>a-b);
 weights.tightWordJoins=[...new Set(tightWordJoins)].sort((a,b)=>a-b);
 // A proper noun / transcribed English word is ONE lexical unit, even when the
 // Vietnamese-only G2P receives multiple readable syllables (gô bồ).
 // Duration scaling applies to VOICED phones, never to its inserted blank
 // tokens. In V5.25, the extra-slow repeat could stretch those blanks by 3x.
 // Known G2P silence symbols are also guarded, if present in this model.
 const silenceIds=new Set([0]);
 const symbols=modelConfig?.symbol_to_id||{};
 for(const symbol of ['SP','sp','sil','SIL','pau','PAU','<space>','<sp>','<sil>']){
  if(Number.isInteger(symbols[symbol]))silenceIds.add(symbols[symbol]);
 }
 const joins=new Uint8Array(n);
 for(const index of weights.withinWordJoins){
  // At a boundary, G2P may insert one or more padding/silence IDs.
  for(let j=Math.max(0,index-3);j<=Math.min(n-1,index+3);j++){
   if(silenceIds.has(phones[j]))joins[j]=1;
  }
 }
 const forcedJoining=cue?.pauses?.forcedJoin===true;
 if(forcedJoining){
  for(let j=0;j<n;j++){
   if(!silenceIds.has(phones[j]))continue;
   if(joins[j])weights[j]=Math.max(1,weights[j]);
   else if(repeatMask[j]||firstTakeMask[j]||foreignMask[j]||properMask[j])weights[j]=Math.max(weights[j],1);
  }
 }
 // With original pacing, no blank phoneme is forced to one frame.
 weights.joinSilenceMask=forcedJoining?joins:new Uint8Array(n);
 // V5.31: a slow second reading must NEVER turn the last vowel of a
 // foreign syllable into an elongated hold immediately before the next.
 // This limits ONLY phones adjacent to an internal pronunciation join;
 // the rest of the word keeps its requested slow, loud delivery.
 const joinFlowMask=new Uint8Array(n);
 for(const index of weights.withinWordJoins){
  for(let j=Math.max(0,index-2);j<=Math.min(n-1,index+1);j++){
   if(!silenceIds.has(phones[j]))joinFlowMask[j]=1;
  }
 }
 weights.joinFlowMask=forcedJoining?joinFlowMask:new Uint8Array(n);
 // No intentionally inserted name, letter, or restart pause may
 // lie at an internal syllable join. Move a misaligned boundary to the
 // beginning of the original lexical span rather than inside its syllables.
 const atJoin=index=>weights.withinWordJoins.includes(index);
 weights.breaths=weights.breaths.filter(p=>p.kind==='letter'||p.kind==='restart'||!atJoin(p.index));
 if(cue?.refinement)GlobalTVRefinement.prepareWeights(weights,text,phones,modelConfig,cue,boundaries);
 return weights;
}
function applyProsodyEnvelope(samples,amount,weights,cue,sr=24000){
 if(!samples?.length)return samples;
 if(cue?.refinement)GlobalTVRefinement.endingEnvelope(samples,amount,weights,cue);
 const n=samples.length,styleEnabled=!!cue?.refinement||cue?.style!=='off';
 const focused=weights.focusMask||new Uint8Array(amount.length);
 const foreign=weights.foreignMask||new Uint8Array(amount.length);
 const proper=weights.properMask||new Uint8Array(amount.length);
 const repeated=weights.repeatMask||new Uint8Array(amount.length);
 const firstTakes=weights.firstTakeMask||new Uint8Array(amount.length);
 const fillers=weights.fillerMask||new Uint8Array(amount.length);
 let frameTotal=0;for(const v of amount)frameTotal+=v;
 if(frameTotal<1)return samples;
 // Convert contiguous aligned phoneme marks to audio-sample envelopes.
 // Smooth 12ms attack/release so volume does not click at word boundaries.
 function regionsFrom(mask){
  const out=[];let position=0,on=-1,level=0;
  for(let i=0;i<amount.length;i++){
   const marked=mask[i]||0;
   if(marked&&on<0){on=position;level=marked;}
   else if(marked&&on>=0){level=Math.max(level,marked);}
   else if(!marked&&on>=0){
    out.push({from:Math.floor(on*n/frameTotal),to:Math.ceil(position*n/frameTotal),manual:level>1,level});on=-1;level=0;
   }
   position+=amount[i];
  }
  if(on>=0)out.push({from:Math.floor(on*n/frameTotal),to:n,manual:level>1,level});
  return out.slice(0,90);
 }
 const emphasis=styleEnabled?regionsFrom(focused):[];
 const foreignWords=regionsFrom(foreign);
 const properWords=regionsFrom(proper);
 const repeatWords=regionsFrom(repeated);
 const firstWords=regionsFrom(firstTakes);
 const fillerWords=regionsFrom(fillers);
 const endingWords=regionsFrom(weights.endingWordMask||new Uint8Array(amount.length));
 if(!styleEnabled&&!foreignWords.length&&!properWords.length&&!repeatWords.length&&!firstWords.length&&!fillerWords.length&&!endingWords.length)return samples;
 const base=styleEnabled?Math.max(.91,Math.min(1.09,Number(cue?.level)||1)):1;
 const sampleRate=Math.max(1,Number(sr)||24000);
 const fade=Math.max(1,Math.round(sampleRate*.012)); // 12ms attack/release
 function swell(i,region){
  if(!region||i<region.from-fade||i>region.to+fade)return 0;
  const a=Math.max(0,Math.min(1,(i-(region.from-fade))/fade));
  const b=Math.max(0,Math.min(1,((region.to+fade)-i)/fade));
  return Math.min(a,b);
 }
 let fi=0,ei=0,pi=0,ri=0,xi=0,yi=0,ci=0;
 for(let i=0;i<n;i++){
  const t=i/Math.max(1,n-1);
  let gain=base*(styleEnabled?1.014-.030*t:1);
  while(fi<foreignWords.length&&i>foreignWords[fi].to+fade)fi++;
  while(ei<emphasis.length&&i>emphasis[ei].to+fade)ei++;
  while(pi<properWords.length&&i>properWords[pi].to+fade)pi++;
  while(ri<repeatWords.length&&i>repeatWords[ri].to+fade)ri++;
  while(xi<firstWords.length&&i>firstWords[xi].to+fade)xi++;
  while(yi<fillerWords.length&&i>fillerWords[yi].to+fade)yi++;
  while(ci<endingWords.length&&i>endingWords[ci].to+fade)ci++;
  const foreignGain=swell(i,foreignWords[fi]);
  const emphasisGain=swell(i,emphasis[ei]);
  const properGain=swell(i,properWords[pi]);
  const repeatGain=swell(i,repeatWords[ri]);
  const firstGain=swell(i,firstWords[xi]);
  const fillerGain=swell(i,fillerWords[yi]);
  const endingGain=swell(i,endingWords[ci]);
  // A modest localized +~1.3dB foreign-word lift (16%), with the current
  // mastering limiter still providing final clipping protection.
  if(foreignGain)gain*=1+.16*foreignGain;
  if(properGain)gain*=1+.12*properGain;
  if(emphasisGain)gain*=1+(emphasis[ei].manual?.095:.055)*emphasisGain;
  // The second repeat is clearly stronger, while the first remains audible.
  // Final studio mastering scales the complete waveform to avoid PCM clipping.
  if(firstGain)gain*=1+(Math.max(.4,Math.min(1.25,Number(cue?.tuning?.repeatFirstGainPercent??88)/100))-1)*firstGain;
  if(repeatGain)gain*=1+(Math.max(.75,Math.min(1.8,Number(cue?.tuning?.repeatSecondGainPercent??134)/100))-1)*repeatGain;
  // Keep fillers noticeably below normal words (~5 dB quieter than the
  // former +18% boost), without lowering surrounding narration.
  if(fillerGain)gain*=1+(Math.max(.15,Math.min(1.2,Number(cue?.tuning?.fillerGainPercent??66)/100))-1)*fillerGain;
  // Local +~1.6 dB on the word before a comma and +~2.2 dB before a period.
  // The later mastering pass protects the overall peak while preserving this
  // relative prominence inside the phrase.
  if(endingGain){const percent=endingWords[ci].level===2?(cue?.tuning?.periodGainPercent??128):(cue?.tuning?.commaGainPercent??120);
   gain*=1+(Math.max(.8,Math.min(1.6,Number(percent)/100))-1)*endingGain;}
  samples[i]*=gain;
 }
 // A filler should remain fully voiced long enough to be understood, then
 // taper naturally instead of stopping abruptly at its marker boundary.
 // This is applied after all local gain envelopes so the fade cannot be
 // undone by the filler loudness lift above.
 if(fillerWords.length){
  const fillerFade=Math.max(0,Math.round(sampleRate*Math.max(0,Math.min(350,Number(cue?.tuning?.fillerFadeMs??170)))/1000)); // configurable fade-out
  for(const region of fillerWords){
   if(!fillerFade)continue;
   const from=Math.max(region.from,region.to-fillerFade),span=Math.max(1,region.to-from);
   for(let i=from;i<region.to&&i<n;i++){
    const t=Math.max(0,Math.min(1,(region.to-i)/span));
    const eased=t*t*(3-2*t);
    samples[i]*=cue?.refinement?(.94+.06*eased):eased;
   }
  }
 }
 return samples;
}

// V5.31: Vietnamese-only G2P sees "gô bồ" as two Vietnamese syllables,
// even though both belong to the ONE English word "Global". Neural silence
// at their junction can sound like "Glo ... bal", especially when a repeat
// is slowed down 3x. Trim only demonstrably quiet gaps at tagged internal
// boundaries; NEVER delete voiced syllables or gaps between complete words.
function compactWithinWordSilence(samples,amount,weights,sr,settings={}){
 const compress=settings.internalCompression===true,force=settings.forcedJoin===true;
 if(!compress&&!force)return {audio:samples,cuts:[],originalLength:samples?.length||0};
 const joins=weights?.withinWordJoins||[];
 if(!samples?.length||!joins.length)return {audio:samples,cuts:[],originalLength:samples?.length||0};
 const n=samples.length;
 const total=amount.reduce((a,b)=>a+b,0);
 if(!total)return {audio:samples,cuts:[],originalLength:n};
 const prefix=new Float64Array(amount.length+1);
 for(let i=0;i<amount.length;i++)prefix[i+1]=prefix[i]+amount[i];
 const sampleAt=index=>Math.round(n*prefix[Math.max(0,Math.min(amount.length,index))]/total);
 const hop=Math.max(40,Math.round(sr*.004));
 const window=Math.max(hop,Math.round(sr*.008));
 const search=Math.round(sr*.190),maxCut=Math.round(sr*.155);
 const cuts=[];
 function level(center){
  const a=Math.max(0,center-Math.floor(window/2));
  const b=Math.min(n,center+Math.ceil(window/2));
  let sum=0,count=0;
  for(let i=a;i<b;i+=3){sum+=Math.abs(samples[i]);count++;}
  return count?sum/count:0;
 }
 if(compress)for(const index of joins.slice(0,80)){
  const expected=sampleAt(index);
  if(expected<sr*.035||expected>n-sr*.045)continue;
  const a=Math.max(0,expected-search),b=Math.min(n,expected+search);
  const bins=[];let peak=0;
  for(let pos=a+window;pos<=b-window;pos+=hop){
   const amp=level(pos);bins.push({pos,amp});peak=Math.max(peak,amp);
  }
  if(peak<.0015||bins.length<7)continue;
  const quietLimit=Math.max(.0016,Math.min(.022,peak*.235));
  let best=null,run=null;
  function consider(){
   if(!run)return;
   const duration=run.end-run.start;
   const middle=(run.start+run.end)*.5;
   if(duration>=sr*.019&&Math.abs(middle-expected)<=sr*.165){
    const score=Math.abs(middle-(expected-sr*.022));
    if(!best||score<best.score)best={start:run.start,end:run.end,score};
   }
   run=null;
  }
  for(const bin of bins){
   if(bin.amp<quietLimit){
    if(!run)run={start:bin.pos-hop,end:bin.pos+hop};
    else run.end=bin.pos+hop;
   }else consider();
  }
  consider();
  if(!best)continue;
  const remain=Math.round(sr*.008);
  const surplus=Math.min(maxCut,Math.max(0,best.end-best.start-remain));
  if(surplus<sr*.010)continue;
  const midpoint=(best.start+best.end)*.5;
  const from=Math.max(1,Math.round(midpoint-surplus/2));
  const to=Math.min(n-1,from+surplus);
  const intentional=(weights.breaths||[]).some(p=>{
   const point=sampleAt(p.index);
   return point>=from-sr*.050&&point<=to+sr*.050;
  });
  if(!intentional&&to>from)cuts.push({from,to,kind:'quiet'});
 }
 // V5.31: the most stubborn Global problem is a vowel HOLD / acoustic
 // syllable boundary, not necessarily a digitally silent valley.  Instead of
 // trying another silence threshold, shorten the tail immediately BEFORE
 // the /b/ onset by a modest, dynamically bounded amount and smooth the join.
 // This does NOT split the word or add a syllable: both original syllables
 // survive, and the consonant onset of the second syllable stays intact.
 if(force)for(const index of (weights?.tightWordJoins||[]).slice(0,30)){
  const expected=sampleAt(index);
  const minBefore=Math.round(sr*.082),minAfter=Math.round(sr*.080);
  if(expected<minBefore+sr*.027||expected>n-minAfter)continue;
  // If a previous quiet-gap correction already removed >=65ms here, skip
  // the forced compaction. It already produced the tight transition.
  const nearby=cuts.filter(c=>Math.abs((c.from+c.to)/2-expected)<sr*.125);
  const quietRemoved=nearby.reduce((v,c)=>v+c.to-c.from,0);
  if(quietRemoved>=sr*.065)continue;
  const repeated=!!weights.repeatMask?.[Math.min(index,amount.length-1)];
  const desired=Math.round(sr*(repeated?.112:.072));
  const room=Math.max(0,expected-minBefore);
  const leftTake=Math.min(desired,room);
  if(leftTake<sr*.022)continue;
  // End at most 7ms into the next onset, avoiding erosion of the /b/.
  const from=Math.max(1,expected-leftTake);
  const to=Math.min(n-1,expected+Math.round(sr*.006));
  // Leave deliberate start-of-word/letter/repeat punctuation pauses intact.
  const crossesIntentional=(weights.breaths||[]).some(p=>{
   const point=sampleAt(p.index);
   return point>=from-sr*.018&&point<=to+sr*.018;
  });
  const conflicts=cuts.some(c=>from<c.to+sr*.020&&to>c.from-sr*.020);
  if(!crossesIntentional&&!conflicts&&to>from)cuts.push({from,to,kind:'connected'});
 }
 if(!cuts.length)return {audio:samples,cuts:[],originalLength:n};
 cuts.sort((x,y)=>x.from-y.from);
 const filtered=[];
 for(const cut of cuts){
  if(!filtered.length||cut.from>filtered[filtered.length-1].to+sr*.020)filtered.push(cut);
 }
 const removed=filtered.reduce((sum,c)=>sum+c.to-c.from,0);
 const out=new Float32Array(n-removed);
 let src=0,dst=0;
 const joinsAt=[];
 for(const cut of filtered){
  out.set(samples.subarray(src,cut.from),dst);dst+=cut.from-src;
  joinsAt.push({at:dst,kind:cut.kind});src=cut.to;
 }
 out.set(samples.subarray(src),dst);
 // Long (14ms) tapered joining on CONNECTED words. Four milliseconds was
 // sufficient for digital clicks, but not for perceptual syllable transitions.
 for(const join of joinsAt){
  const fade=Math.max(2,Math.round(sr*(join.kind==='connected'?.014:.004)));
  const at=join.at,len=Math.min(fade,at,out.length-at);
  for(let j=0;j<len;j++){
   const k=at-len+j,t=(j+1)/(len+1);
   out[k]=out[k]*(1-t)+out[at+j]*t;
  }
 }
 return {audio:out,cuts:filtered,originalLength:n};
}

function addInternalParagraphBreaths(samples,amount,weights,cue,sr){
 const points=weights?.breaths||[];
 if(!samples?.length)return samples;
 const compact=compactWithinWordSilence(samples,amount,weights,sr,cue?.pauses||{});
 samples=compact.audio;
 if(!points.length)return samples;
 const n=samples.length,totalFrames=amount.reduce((a,b)=>a+b,0);
 if(totalFrames<=0)return samples;
 const prefix=new Float64Array(amount.length+1);
 for(let i=0;i<amount.length;i++)prefix[i+1]=prefix[i]+amount[i];
 // Preserve exact requested pause positions after any internal-only cuts.
 function mappedSampleAt(index){
  const originalAt=Math.round(compact.originalLength*prefix[Math.max(0,Math.min(amount.length,index))]/totalFrames);
  let at=originalAt,removed=0;
  for(const cut of compact.cuts){
   if(originalAt>=cut.to)removed+=cut.to-cut.from;
   else if(originalAt>cut.from){at=cut.from;break;}
  }
  return Math.max(0,Math.min(n,at-removed));
 }
 // Pauses inside a chunk are inserted in the waveform, never sent to the phonemizer.
 const pauseSeconds={comma:.050,semicolon:.165,colon:.145,dash:.090,
   period:.125,question:.255,exclaim:.145,ellipsis:.235,parenOpen:.035,
   parenClose:.045,restart:.360,none:0};
 const endDefaults={comma:170,semicolon:330,colon:290,dash:270,period:470,
   question:890,exclaim:510,ellipsis:780,parenOpen:150,parenClose:170,none:210};
 const factor=cue?.refinement?(cue.refinement.pitchRatio||1):(cue?.punctMode==='dramatic'?1.20:cue?.punctMode==='subtle'?.75:1);
 const breaks=[];
 for(const p of points){
  const at=mappedSampleAt(p.index);
  const natural=p.kind==='restart'?pauseMs(cue,'repeat',720)/2000:
   cue?.pauses?.naturalRhythm&&p.kind in endDefaults?pauseMs(cue,p.kind,endDefaults[p.kind])/2000:
   (pauseSeconds[p.kind]??0)*(p.kind in endDefaults?
    pauseMs(cue,p.kind,endDefaults[p.kind])/endDefaults[p.kind]:1);
  const seconds=p.seconds!==undefined?Math.max(0,Math.min(5,Number(p.seconds)||0)):
    natural+(p.quote?.032:0);
  // Older structural punctuation pauses are doubled by studio policy. New
  // localized abbreviation pauses use their stated seconds directly.
  const count=Math.round(sr*seconds*(p.seconds!==undefined?1:2)*factor);
  if(count>0&&at>=0&&at<=n)breaks.push({at,count,kind:p.kind});
 }
 if(!breaks.length)return samples;
 breaks.sort((a,b)=>a.at-b.at);
 const merged=[];
 for(const b of breaks){const prior=merged[merged.length-1];
  if(prior&&b.at===prior.at){prior.count=cue?.pauses?.naturalRhythm?Math.max(prior.count,b.count):prior.count+b.count;if(b.kind==='comma')prior.kind='comma';continue;}
  if(prior&&b.at-prior.at<sr*.030){prior.count=cue?.pauses?.naturalRhythm?Math.max(prior.count,b.count):prior.count+b.count;if(b.kind==='comma')prior.kind='comma';continue;}
  merged.push(b);
 }
 const out=new Float32Array(n+merged.reduce((v,b)=>v+b.count,0));
 const fade=Math.max(1,Math.round(sr*.004));
 const commaFade=Math.max(0,Math.round(sr*Math.max(0,Math.min(10,Number(cue?.tuning?.commaClickFadeMs??1)))/1000));
 let previous=0,dst=0;
 for(const b of merged){
  const count=b.at-previous;
  out.set(samples.subarray(previous,b.at),dst);
  if(previous>0)for(let k=0;k<Math.min(fade,count);k++)out[dst+k]*=k/fade;
  dst+=count;
  // Do not erase the last 4ms of a word before every comma. A comma is
  // silent timing, not an audible phoneme; its pause must begin after the
  // completed word. Keep only a very short click-safe release for commas.
  const preFade=b.kind==='comma'?commaFade:fade;
  for(let k=0;k<Math.min(preFade,count);k++)out[dst-1-k]*=k/preFade;
  dst+=b.count;previous=b.at;
 }
 out.set(samples.subarray(previous),dst);
 for(let k=0;k<Math.min(fade,n-previous);k++)out[dst+k]*=k/fade;
 return out;
}

// Newsreader endings are preserved in final playback and 24-bit WAV export.
function naturalDeliveryAudio(samples,sr,cue){
 const defaults={comma:150,semicolon:240,colon:220,dash:210,period:360,
  question:460,exclaim:380,ellipsis:560,parenOpen:90,parenClose:100,none:35};
 const kind=cue.punctuation||'none';
 let gap=pauseMs(cue,kind,defaults[kind]??35);
 const style=cue.punctMode==='dramatic'?1.25:cue.punctMode==='subtle'?.78:1;
 gap*=style*(cue.style==='poetry'?1.18:cue.style==='story'?1.10:1);
 if(cue.style!=='off'&&/^(solemn|insistent)$/u.test(cue.mood||''))gap*=1.12;
 if(cue.pauses?.progressive===true&&kind==='period'){
  const ordinal=Math.max(1,Number(cue.periodAfterBreakCount)||1);
  gap=Math.max(gap,pauseMs(cue,'progressiveStart',680)+pauseMs(cue,'progressiveGrowth',1800)*(1-Math.exp(-.116*(ordinal-1))));
 }
 const lines=Math.max(0,Math.min(4,Number(cue.paragraphBreakLines)||0));
 if(lines)gap=Math.max(gap,pauseMs(cue,lines===1?'lineBreak':'blankLine',lines===1?620:900));
 // The selected pause is the complete added interval. No hidden minimum
 // turns a 360ms sentence into an 820ms one or grows it later in a paragraph.
 gap+=Math.max(0,Math.min(130,Number(cue.extraPause||0)*1000));
 const lead=cue.quoteStart?Math.round(sr*.035):0,tail=Math.round(sr*gap/1000);
 if(!lead&&!tail)return samples;
 const out=new Float32Array(lead+samples.length+tail);out.set(samples,lead);return out;
}
function deliveryAudio(samples,sr,cue){
 const c=cue||{},n=samples.length;
 if(c.refinement){const tail=Math.round(sr*GlobalTVRefinement.tailMs(c)/1000);if(!tail)return samples;const out=new Float32Array(n+tail);out.set(samples);return out;}
 if(c.pauses?.naturalRhythm===true)return naturalDeliveryAudio(samples,sr,c);
 if(c.style!=='off'&&c.exclaim&&n){
  // Controlled expressive swell, not a synthetic rise in Vietnamese syllable tone.
  const from=Math.floor(n*.66);
  for(let i=from;i<n;i++){
   const u=(i-from)/Math.max(1,n-from-1);
   samples[i]*=1+.065*Math.sin(Math.PI*u);
  }
 }
 // Punctuation-ending gaps are doubled and included in the exported WAV.
 const pauseMap={comma:pauseMs(c,'comma',170)/2000,
   semicolon:pauseMs(c,'semicolon',330)/2000,colon:pauseMs(c,'colon',290)/2000,
   dash:pauseMs(c,'dash',270)/2000,period:pauseMs(c,'period',470)/2000,
   question:pauseMs(c,'question',890)/2000,exclaim:pauseMs(c,'exclaim',510)/2000,
   ellipsis:pauseMs(c,'ellipsis',780)/2000,parenOpen:pauseMs(c,'parenOpen',150)/2000,
   parenClose:pauseMs(c,'parenClose',170)/2000,none:pauseMs(c,'none',210)/2000};
 let tail=pauseMap[c.punctuation]??(c.exclaim?.27:c.question?.30:c.quoteEnd?.23:c.ending?.19:.085);
 if(c.punctMode==='dramatic')tail*=1.31;
 else if(c.punctMode==='subtle')tail*=.73;
 if(c.style==='story')tail*=1.12;
 if(c.style==='poetry')tail*=1.24;
 if(c.parenthetical)tail=Math.max(tail,.17);
 if(c.style!=='off'){
  if(c.mood==='joyful')tail*=.92;
  if(c.mood==='solemn'||c.mood==='insistent')tail=Math.max(tail,.29);
  if(c.mood==='urgent')tail=Math.max(tail,.22);
  if(c.ellipsis)tail=Math.max(tail,.36);
  if(c.dashBreak)tail=Math.max(tail,.24);
 }
 // Never truncate an interrogative pause for an upbeat quotation or a fast-news preset.
 if(c.punctuation==='question')tail=Math.max(tail,c.punctMode==='subtle'?.325:.405);
 if(c.punctuation==='period'||c.punctuation==='exclaim')tail=Math.max(tail,c.punctMode==='subtle'?.155:.205);
 if(c.punctuation==='colon')tail=Math.max(tail,.120);
 if(c.punctuation==='semicolon')tail=Math.max(tail,.135);
 // V5.20: count every period in the CURRENT paragraph (even the first).
 // Reset at EACH line break, including a single newline. Every successive
 // period receives a strictly longer silent ending until the next reset.
 // This saturating rise prevents excessively long pauses in long paragraphs:
 // #1=.68s, #2~.88s, #3~1.05s, #4~1.21s, approaching 2.48s.
 // The final waveform writer below multiplies this half-second value by two.
 const ordinal=Math.max(0,Number(c.periodAfterBreakCount)||0);
 if(c.punctuation==='period'&&ordinal>0&&c.pauses?.progressive!==false){
  const seconds=(pauseMs(c,'progressiveStart',680)+
    pauseMs(c,'progressiveGrowth',1800)*(1-Math.exp(-.116*(ordinal-1))))/1000;
  tail=Math.max(tail,seconds/2);
 }
 // Line and blank-line gaps always dominate the ordinary punctuation gap.
 // Not additive: avoid a duplicated pause at 'sentence.\nNext sentence'.
 const breakLines=Math.max(0,Math.min(4,Number(c.paragraphBreakLines)||0));
 if(breakLines){
  const minMs=breakLines===1?pauseMs(c,'lineBreak',1400):
    pauseMs(c,'blankLine',1700)+300*Math.min(1,breakLines-2);
  tail=Math.max(tail,minMs/2000);
 }
 const lead=c.quoteStart?.105:0;
 const pause=tail+(c.quoteEnd?.065:0)+Math.max(0,Math.min(.13,Number(c.extraPause)||0));
 const start=Math.round(sr*lead*2),end=Math.round(sr*pause*2);
 if(!start&&!end)return samples;
 const out=new Float32Array(start+n+end);out.set(samples,start);return out;
}
async function segment(text,settings,cue,timings={}){
  let mark=performance.now(),encoderFeeds,enc,duration,flowFeeds,result,wav;
  try{
  const language=config.language_id_map['VI'];
  const tokens=phonemePlan(text,config,language);
  const n=tokens.phonemes.length;
  if(!n||n>800)throw Error('Text segment is too long');
  const matrix=a=>new ort.Tensor('int64',BigInt64Array.from(a,x=>BigInt(x)),[1,a.length]);
  const vector=a=>new ort.Tensor('int64',BigInt64Array.from(a,x=>BigInt(x)),[a.length]);
  encoderFeeds={
    phone_ids:matrix(tokens.phonemes),phone_lengths:vector([n]),
    tone_ids:matrix(tokens.tones),language_ids:matrix(tokens.languages),
    bert:zeroEncoderTensor(1024,n,'bert'),
    ja_bert:zeroEncoderTensor(768,n,'ja'),
    speaker_id:vector([settings.speaker])
  };
  timings.g2p=(timings.g2p||0)+performance.now()-mark;mark=performance.now();
  enc=await models['text_encoder.onnx'].run(encoderFeeds);
  timings.encoder=(timings.encoder||0)+performance.now()-mark;mark=performance.now();
  duration=await models['duration_predictor.onnx'].run({x:enc.x_encoded,x_mask:enc.x_mask,g:enc.g});
  timings.duration=(timings.duration||0)+performance.now()-mark;mark=performance.now();
  const raw=duration.logw.data,mask=enc.x_mask.data,amount=[];
  const weights=readingTempoWeights(text,tokens.phonemes,cue?.marks,config,language,cue,tokens.boundaries);
  const tempo=resolveGridTempo(settings,cue);
  // Quoted words are intentionally more measured than the surrounding narration.
  const quoteFactor=(cue&&cue.quote)?(cue?.pauses?.naturalRhythm?.97:.90):1;
  let frames=0;
  for(let i=0;i<raw.length;i++){
    const predicted=Math.exp(Math.max(-8,Math.min(raw[i],7)));
    let count=mask[i]>0?Math.max(1,Math.min(100,Math.ceil(predicted/(tempo*quoteFactor*weights[i]*(cue?.exclaim&&i>raw.length*.68?.925:1))-1e-6))):0;
    // An INTERNAL syllable join must not acquire a neural pause, even when
    // the surrounding foreign word is intentionally read very slowly.
    if(count&&weights.joinSilenceMask?.[i])count=1;
    else if(count&&weights.joinFlowMask?.[i])count=Math.min(count,weights.repeatMask?.[i]?14:11);
    amount.push(count);frames+=count;
  }
  // Model timing, not a post-synthesis sleep and not appended zero samples.
  // Speech remains natural because the decoder creates the extra phonemes.
  if(cue?.segmentRelease!==false){
   const allowedMs=Math.max(0,Math.min(600,Number(settings?.tuning?.segmentReleaseMs??SYNTHESIS_SEGMENT_RELEASE_MS)));
   const released=extendNeuralSegmentEnd(amount,tokens.phonemes,config,
     config.sample_rate||24000,weights.breaths,allowedMs,
     {text,boundaries:tokens.boundaries,maxWords:settings?.tuning?.releaseWords??0});
   frames+=released;
   timings.neuralReleaseFrames=(timings.neuralReleaseFrames||0)+released;
  }
  const cadence=GlobalTVRefinement.govern(amount,tokens.phonemes,config,weights,text,cue,settings,config.sample_rate||24000);
  if(cadence){frames=amount.reduce((a,b)=>a+b,0);if(cadence.constrained)timings.cadenceLimited=(timings.cadenceLimited||0)+1;}
  if(frames<1||frames>8500)throw Error('Speech segment is too long for this phone');
  const channels=enc.m_p.dims[1],means=enc.m_p.data,logs=enc.logs_p.data;
  const latent=new Float32Array(channels*frames);
  const original=settings.variation==='original',noiseScale=original?.667:settings.variationValue;
  let spare=null;
  // Marsaglia polar method: still true Gaussian noise, but no sin/cos calls.
  function normal(){
    if(spare!==null){const v=spare;spare=null;return v;}
    let x,y,s;
    do{x=2*Math.random()-1;y=2*Math.random()-1;s=x*x+y*y;}while(s>=1||s<=1e-12);
    const scale=Math.sqrt(-2*Math.log(s)/s);
    spare=y*scale;return x*scale;
  }
  // Cache the phoneme/channel variance once and write contiguous time frames.
  // This eliminates repeated Math.exp per frame and improves memory locality.
  let offset=0;
  for(let i=0;i<amount.length;i++){
    const repeat=amount[i];
    for(let c=0;c<channels;c++){
      const k=c*n+i,mean=means[k],spread=Math.exp(Math.min(4,logs[k]))*noiseScale;
      const dest=c*frames+offset;
      for(let j=0;j<repeat;j++){
        latent[dest+j]=mean+spread*(original?(Math.random()*2-1):normal());
      }
    }
    offset+=repeat;
  }
  flowFeeds={z_p:new ort.Tensor('float32',latent,[1,channels,frames]),y_mask:new ort.Tensor('float32',new Float32Array(frames).fill(1),[1,1,frames]),g:enc.g};
  timings.latent=(timings.latent||0)+performance.now()-mark;mark=performance.now();
  result=await models['flow.onnx'].run(flowFeeds);
  timings.flow=(timings.flow||0)+performance.now()-mark;mark=performance.now();
  wav=await models['decoder.onnx'].run({z:result.z,g:enc.g});
  timings.decoder=(timings.decoder||0)+performance.now()-mark;
 const output=addInternalParagraphBreaths(applyProsodyEnvelope(wav.audio.data,amount,weights,cue,config.sample_rate||24000),amount,weights,cue,config.sample_rate||24000);
  return output===wav.audio.data?output.slice():output;
  }finally{
   disposeTensors(wav);disposeTensors(result);
   // g is owned by the encoder and is shared by both subsequent runs.
   if(flowFeeds)disposeTensors({z_p:flowFeeds.z_p,y_mask:flowFeeds.y_mask});
   disposeTensors(duration);disposeTensors(enc);disposeTensors(encoderFeeds);
  }
}


// V5.10: attempt complete-paragraph inference first. Split ONLY if the neural
// model's actual phoneme / frame limit is exceeded, retaining the same
// paragraph-level emotional/voice context for fallback pieces.
function splitParagraphCue(cue,start,end,total){
 return {...cue,
  marks:(cue?.marks||[]).filter(m=>m.end>start&&m.start<end)
    .map(m=>({...m,start:Math.max(0,m.start-start),end:Math.min(end-start,m.end-start)})),
  breaks:(cue?.breaks||[]).filter(b=>b.at>start&&b.at<end)
    .map(b=>({...b,at:b.at-start})),
  quoteStart:!!cue?.quoteStart&&start===0,
  quoteEnd:!!cue?.quoteEnd&&end===total,
  ending:end===total&&!!cue?.ending,
  // Emergency inference splits are NOT segment endings. Grant the requested
  // neural release only once, to the rightmost piece of the real segment.
  segmentRelease:end===total&&cue?.segmentRelease!==false,
  punctuation:end===total?(cue?.punctuation||'period'):'none',
  exclaim:end===total&&!!cue?.exclaim,
  question:end===total&&!!cue?.question};
}
function findContextualCut(text,cue){
 const middle=Math.floor(text.length/2),start=Math.floor(text.length*.25),end=Math.ceil(text.length*.75);
 const safe=at=>!(cue?.marks||[]).some(m=>m.kind!=='focus'&&at>m.start&&at<m.end);
 let best=-1,score=Infinity;
 for(const b of cue?.breaks||[]){
  if(b.at>=start&&b.at<=end&&safe(b.at)&&Math.abs(b.at-middle)<score){best=b.at;score=Math.abs(b.at-middle);}
 }
 if(best>0)return best;
 for(let at=start;at<=end;at++){
  if(!/\s/u.test(text[at]||'')||!safe(at))continue;
  const distance=Math.abs(at-middle);
  if(distance<score){best=at;score=distance;}
 }
 return best;
}
function joinContextualPieces(left,right,sr){
 const gap=Math.round(sr*.050),fade=Math.max(1,Math.round(sr*.006));
 const out=new Float32Array(left.length+gap+right.length);
 out.set(left,0);out.set(right,left.length+gap);
 // Softened continuation at an emergency model-size split.
 for(let i=0;i<Math.min(fade,left.length);i++)out[left.length-1-i]*=i/fade;
 for(let i=0;i<Math.min(fade,right.length);i++)out[left.length+gap+i]*=i/fade;
 return out;
}
async function synthesizeParagraphAdaptive(text,cue,sr,infer,depth=0){
 try{return await infer(text,cue);}
 catch(error){
  const message=String(error?.message||error);
  if(!/too long|too many|Invalid.*(dimension|shape)|out of memory/i.test(message)||depth>=7||text.length<65)throw error;
  const cut=findContextualCut(text,cue);
  if(cut<25||cut>text.length-25)throw error;
  const l=text.slice(0,cut).trimEnd(),r=text.slice(cut).trimStart();
  const startRight=text.length-r.length;
  if(!l||!r)throw error;
  const lCue=splitParagraphCue(cue,0,l.length,text.length),rCue=splitParagraphCue(cue,startRight,text.length,text.length);
  const first=await synthesizeParagraphAdaptive(l,lCue,sr,infer,depth+1);
  const second=await synthesizeParagraphAdaptive(r,rCue,sr,infer,depth+1);
  return joinContextualPieces(first,second,sr);
 }
}

async function generate(message){
  if(!sessionReady)throw Error('AI engine is not initialized');
  if(workerBusy)throw Error('Generation is already running');
  workerBusy=true;cancelRequested=false;activeJob=message.id;
  const t0=performance.now(),sr=config.sample_rate||24000;
  const segments=message.segments,job=activeJob;
  let totalSamples=0,synthMs=0,cacheHits=0;
  try{
    for(let i=0;i<segments.length;i++){
       if(cancelRequested)throw Error('Cancelled');
       const cue=GlobalTVRefinement.refineCue(segments[i],message.delivery?.[i]||{},message.settings);
       cue.refinement.pitchRatio=2**(Math.max(-2.25,Math.min(2.25,(message.settings.cast?.pitch||0)+(cue.pitchSemitones||0)))/12);
      const partStart=performance.now(),timings={};
      const key=audioCacheKey(segments[i],message.settings,cue);
      const useCache=message.settings?.tuning?.cacheEnabled!==false;
      let base=useCache?cachedAudio(key):null;
      const cacheHit=!!base;if(cacheHit)cacheHits++;
      if(!base){
       const synthesized=await synthesizeParagraphAdaptive(segments[i],cue,sr,(piece,pcue)=>segment(piece,message.settings,pcue,timings));
       // Delivery DSP supplies the silence/release after a phrase. Do not
       // fade the last voiced samples themselves; that was the source of the
       // perceived comma clipping.
       base=deliveryAudio(fade(castPitch(synthesized,(message.settings.cast?.pitch||0)+(cue.pitchSemitones||0)),sr),sr,cue);
       if(!cancelRequested&&useCache)cacheAudio(key,base);
      }
      // base already includes the configured neural speech release allowance.
      // Keep only the user's existing punctuation/paragraph pauses. There is
      // no synthetic tail-silence cushion on any segment, including the last.
      const raw=base;
      // A cancellation may arrive while ONNX inference is running; check again.
      if(cancelRequested)throw Error('Cancelled');
      totalSamples+=raw.length;
      if(totalSamples>sr*420)throw Error('Audio is over seven minutes. Split the script.');
       // Voice-over mode stores the original Float32 result. Mastering and PCM
       // conversion happen only when the completed recording is played or
       // exported, eliminating a full DSP pass and a 16-bit copy per chunk.
       const partMs=performance.now()-partStart;synthMs+=partMs;
       const data={type:'part-recording',id:job,index:i,done:i+1,total:segments.length,
         sampleRate:sr,text:segments[i],raw:raw.buffer,
         partMs,synthMs,cacheHit,cacheHits,audioSeconds:totalSamples/sr,timings,
         elapsed:(performance.now()-t0)/1000};
       self.postMessage(data,[raw.buffer]);
      // One event-loop turn keeps cancellation responsive. It is not a paced
      // synthesis delay and is independent of punctuation or speech timing.
      await pause(0);
    }
    if(cancelRequested)throw Error('Cancelled');
    // The complete raw recording has been transferred. No playback wait,
    // credit gate, rest interval, or completion delay participates in this time.
    say('result',{id:job,sampleRate:sr,total:segments.length,synthMs,cacheHits,audioSeconds:totalSamples/sr,elapsed:(performance.now()-t0)/1000});
  }catch(err){say(humanError(err)==='Cancelled'?'cancelled':'gen-error',{id:job,message:humanError(err)});}
  finally{workerBusy=false;activeJob=0;cancelRequested=false;}
}
self.onmessage=event=>{
  const msg=event.data||{};
  if(msg.type==='init'){
    setup(msg.files).catch(e=>say('init-error',{message:humanError(e)}));
  }else if(msg.type==='generate'){
    generate(msg).catch(e=>say('gen-error',{id:msg.id,message:humanError(e)}));
   }else if(msg.type==='cancel'&&msg.id===activeJob){cancelRequested=true;}
};

