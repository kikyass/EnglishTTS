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
