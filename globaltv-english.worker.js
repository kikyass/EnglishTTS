'use strict';

// English synthesis uses the open-source Kokoro browser runtime. Model files
// are pinned and served through this app's allowlisted same-origin Worker API.
const MODEL_ID='onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_JS='https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
const cancelledJobs=new Set();
let tts=null,loadPromise=null,originalFetch=null;

const say=(type,extra={},transfer)=>self.postMessage({type,...extra},transfer||[]);
const errorText=error=>String(error?.message||error||'Unknown Kokoro error');

function installSameOriginModelProxy(){
  if(originalFetch)return;
  originalFetch=globalThis.fetch.bind(globalThis);
  globalThis.fetch=(input,init)=>{
    let request;
    try{request=input instanceof Request?input:new Request(input,init);}
    catch(_){return originalFetch(input,init);}
    let url;
    try{url=new URL(request.url);}
    catch(_){return originalFetch(input,init);}
    const match=url.hostname==='huggingface.co'
      ?url.pathname.match(/^\/onnx-community\/Kokoro-82M-v1\.0-ONNX\/resolve\/[^/]+\/(.+)$/)
      :null;
    if(!match)return originalFetch(input,init);
    const proxyUrl=new URL('/api/kokoro/'+match[1]+url.search,self.location.origin);
    return originalFetch(new Request(proxyUrl,request));
  };
}

async function loadKokoro(){
  if(tts)return tts;
  if(loadPromise)return loadPromise;
  loadPromise=(async()=>{
    say('init-progress',{text:'Loading the Kokoro browser runtime…',percent:2});
    installSameOriginModelProxy();
    const {KokoroTTS}=await import(KOKORO_JS);
    if(typeof KokoroTTS?.from_pretrained!=='function')throw Error('The Kokoro browser runtime did not expose its TTS loader.');
    say('init-progress',{text:'Downloading Kokoro English model through Cloudflare…',percent:5});
    tts=await KokoroTTS.from_pretrained(MODEL_ID,{
      dtype:'q8',device:'wasm',
      progress_callback:info=>{
        const raw=Number(info?.progress);
        const percent=Number.isFinite(raw)?Math.round(Math.max(0,Math.min(100,raw<=1?raw*100:raw))):5;
        const detail=[info?.status,info?.file].filter(Boolean).join(' · ');
        say('init-progress',{text:detail||'Loading Kokoro model…',percent:Math.max(5,percent)});
      }
    });
    return tts;
  })();
  try{return await loadPromise;}
  catch(error){loadPromise=null;tts=null;throw error;}
}

function audioSamples(output){
  const candidate=output?.audio?.data||output?.audio||output?.data;
  if(candidate instanceof Float32Array)return candidate;
  if(candidate instanceof Float64Array)return Float32Array.from(candidate);
  if(candidate instanceof ArrayBuffer)return new Float32Array(candidate);
  if(ArrayBuffer.isView(candidate))return Float32Array.from(candidate);
  if(Array.isArray(candidate))return Float32Array.from(candidate);
  throw Error('Kokoro returned an unsupported audio buffer.');
}

function pauseAfter(text){
  const tail=String(text||'').trimEnd();
  if(/[.!?…][”’"')\]]*$/u.test(tail))return .42;
  if(/[,;:][”’"')\]]*$/u.test(tail))return .16;
  if(/[—–-][”’"')\]]*$/u.test(tail))return .18;
  return .12;
}

async function generate(job){
  const id=job.id,segments=Array.isArray(job.segments)?job.segments:[];
  if(!segments.length)throw Error('There is no speakable English text.');
  const model=await loadKokoro();
  if(cancelledJobs.has(id)){cancelledJobs.delete(id);say('cancelled',{id});return;}
  const voice=String(job.settings?.voice||'af_heart');
  const speed=Math.max(.8,Math.min(1.2,Number(job.settings?.speed)||1));
  const started=performance.now();
  let synthMs=0,totalSamples=0,sampleRate=24000;

  for(let index=0;index<segments.length;index++){
    if(cancelledJobs.has(id)){cancelledJobs.delete(id);say('cancelled',{id});return;}
    const text=String(segments[index]||'').trim();
    if(!text)throw Error('A generated English chunk was empty.');
    const mark=performance.now();
    const output=await model.generate(text,{voice,speed});
    synthMs+=performance.now()-mark;
    if(cancelledJobs.has(id)){cancelledJobs.delete(id);say('cancelled',{id});return;}
    const samples=audioSamples(output);
    sampleRate=Number(output?.sampling_rate||output?.samplingRate)||24000;
    if(!samples.length)throw Error('Kokoro returned an empty audio chunk.');
    const gap=Math.max(0,Math.round(sampleRate*pauseAfter(text)));
    const raw=new Float32Array(samples.length+gap);
    raw.set(samples);
    totalSamples+=raw.length;
    say('part-recording',{
      id,index,total:segments.length,sampleRate,text,raw:raw.buffer,
      elapsed:(performance.now()-started)/1000,synthMs,
      cacheHits:0,audioSeconds:totalSamples/sampleRate,timings:{}
    },[raw.buffer]);
  }

  say('result',{id,sampleRate,elapsed:(performance.now()-started)/1000,
    synthMs,audioSeconds:totalSamples/sampleRate,cacheHits:0});
}

self.addEventListener('message',async event=>{
  const message=event.data||{};
  if(message.type==='cancel'){
    cancelledJobs.add(message.id);return;
  }
  if(message.type==='init'){
    try{
      await loadKokoro();
      say('ready',{model:MODEL_ID,voiceCount:7});
    }catch(error){say('init-error',{message:errorText(error)});}
    return;
  }
  if(message.type==='generate'){
    try{await generate(message);}
    catch(error){
      const cancelled=cancelledJobs.delete(message.id);
      say(cancelled?'cancelled':'gen-error',cancelled?{id:message.id}:{id:message.id,message:errorText(error)});
    }
  }
});
