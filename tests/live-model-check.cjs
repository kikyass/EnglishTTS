'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dir=process.env.GLOBALTV_MODEL_DIR;
if(!dir)throw Error('Set GLOBALTV_MODEL_DIR to extracted original model assets');
const messages=[],c={console,performance,TextDecoder,TextEncoder,URL,Blob,Response,WebAssembly,
 Uint8Array,Int8Array,Int16Array,Uint16Array,Uint32Array,Float32Array,Float64Array,Int32Array,BigInt64Array,BigUint64Array,ArrayBuffer,SharedArrayBuffer,setTimeout,clearTimeout,
 navigator:{hardwareConcurrency:2,userAgent:'Local integration check'},location:{href:'http://localhost/ort.min.js'},
 importScripts(){throw Error('Unexpected import');},
 fetch:async url=>new Response(fs.readFileSync(path.join(dir,path.basename(String(url)))),{headers:{'Content-Type':'application/wasm'}}),postMessage:m=>messages.push(m)};
c.self=c;vm.createContext(c);
const run=file=>vm.runInContext(fs.readFileSync(file,'utf8'),c,{filename:file});
(async()=>{
 run(path.join(dir,'ort.min.js'));run(path.join(dir,'vietnamese_g2p.js'));
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);run(path.join(root,'globaltv-inference.worker.js'));
 c.ort.env.wasm.numThreads=1;c.ort.env.wasm.wasmPaths='http://localhost/';c.loaded={};
 for(const name of ['text_encoder.onnx','duration_predictor.onnx','flow.onnx','decoder.onnx'])c.loaded[name]=await c.ort.InferenceSession.create(fs.readFileSync(path.join(dir,name)),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
 c.cfg=JSON.parse(fs.readFileSync(path.join(dir,'tts_config.json'),'utf8'));c.cadenceChecks=[];
 vm.runInContext(`models=loaded;config=cfg;sessionReady=true;const originalGovernor=GlobalTVRefinement.govern;GlobalTVRefinement.govern=(...args)=>{const stats=originalGovernor(...args);cadenceChecks.push(stats);return stats;};`,c);
 const decoder=c.loaded['decoder.onnx'],originalDecode=decoder.run.bind(decoder);
 decoder.run=async feeds=>{const out=await originalDecode(feeds);assert.equal(out.audio.data.length/feeds.z.dims[2],512);return out;};
 const report=[];
 for(const [speaker,targetTempo,pitch] of [[0,1.3,-1],[1,1.2,0],[2,1.4,1],[3,1.6,0],[4,1.5,-2]]){
  messages.length=0;const text='Chúng ta cùng bảo vệ sự thật và phẩm giá của mọi người',start=text.indexOf('sự thật');
  const delivery={style:'natural',punctuation:'period',marks:[{start,end:start+7,kind:'focus',level:'manual'}],pauses:{naturalRhythm:true},tuning:{releaseWords:0,segmentReleaseMs:5}};
  const settings={speaker,targetTempo,tempo:targetTempo,variation:'0.38',variationValue:.38,cast:{pitch,body:1.08,presence:1.06,dynamics:.2},tuning:{cacheEnabled:true,releaseWords:0,segmentReleaseMs:5}};
  await c.generate({id:speaker+1,segments:[text],delivery:[delivery],settings});
  const failure=messages.find(m=>m.type==='gen-error');assert(!failure,failure?.message);
  const part=messages.find(m=>m.type==='part-recording'),result=messages.find(m=>m.type==='result');assert(part&&result);
  const samples=new Float32Array(part.raw);let peak=0,power=0;for(const x of samples){assert(Number.isFinite(x));peak=Math.max(peak,Math.abs(x));power+=x*x;}assert(peak>.01);
 const cadence=c.cadenceChecks.at(-1);assert(!cadence.constrained||cadence.speechWpm>cadence.targetWpm-40);assert(Math.abs(cadence.speechWpm-cadence.targetWpm)<5||cadence.constrained);
  c.checkText=text;c.checkDelivery=delivery;c.checkSettings=settings;
  const pauses=vm.runInContext('(()=>{const cue=GlobalTVRefinement.refineCue(checkText,checkDelivery,checkSettings);return (cue.refinement.keywordPauseMs+GlobalTVRefinement.tailMs(cue))/1000;})()',c);
  assert(Math.abs(result.audioSeconds-cadence.speechSeconds-pauses)<.002);
  report.push({speaker,pitch,cadence,seconds:result.audioSeconds,estimatedWpmIncludingPauses:13*60/result.audioSeconds,peak,rms:Math.sqrt(power/samples.length),generationSeconds:result.elapsed});
  messages.length=0;await c.generate({id:101+speaker,segments:[text],delivery:[delivery],settings});
  assert.equal(messages.find(m=>m.type==='result').cacheHits,1);assert.deepEqual(new Float32Array(messages.find(m=>m.type==='part-recording').raw),samples);
 }
 console.log(JSON.stringify({liveModelChecks:'passed',report},null,2));for(const s of Object.values(c.loaded))await s.release();
})().catch(e=>{console.error(e);process.exitCode=1;});
