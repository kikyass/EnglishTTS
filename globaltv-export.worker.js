'use strict';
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


function pcmBytes(samples,bits){
 const bytes=bits/8,buffer=new ArrayBuffer(samples.length*bytes),d=new DataView(buffer);
 for(let i=0;i<samples.length;i++){
  const sample=Number.isFinite(samples[i])?samples[i]:0;
  const dither=bits===16?(Math.random()-Math.random())/65536:0;
  const v=Math.max(-1,Math.min(1,sample+dither));
  const max=bits===16?32767:8388607;
  const q=Math.round(v<0?v*(max+1):v*max),at=i*bytes;
  if(bits===16)d.setInt16(at,q,true);
  else{d.setUint8(at,q&255);d.setUint8(at+1,(q>>8)&255);d.setUint8(at+2,(q>>16)&255);}
 }
 return buffer;
}

self.onmessage=event=>{
 const msg=event.data||{};
 if(msg.type!=='encode')return;
 try{
  const raw=msg.raw instanceof Float32Array?msg.raw:new Float32Array(msg.raw);
  const enhanced=castAndMaster(raw,msg.sr,msg.cast,msg.cleanup,msg.volume);
  const pcm=pcmBytes(enhanced,msg.bits);
  self.postMessage({type:'encoded',id:msg.id,pcm},[pcm]);
 }catch(e){self.postMessage({type:'error',id:msg.id,message:String(e?.message||e)});}
};
