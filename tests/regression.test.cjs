'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const nativeDir=process.env.GLOBALTV_MODEL_DIR||path.join(root,'tests','model-fixtures');
const nativeReady=fs.existsSync(path.join(nativeDir,'vietnamese_g2p.js'))&&fs.existsSync(path.join(nativeDir,'tts_config.json'));
function context(extra={}){
 const c={console,performance,URL,Blob,setTimeout,clearTimeout,Float32Array,Float64Array,Int16Array,Uint8Array,BigInt64Array,...extra};
 c.self=c;vm.createContext(c);return c;
}
function run(c,name){vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),c,{filename:name});}
function inference(){const messages=[],c=context({postMessage:(m,transfer=[])=>messages.push(structuredClone(m,{transfer}))});run(c,'globaltv-inference.worker.js');return {c,messages};}
function planner(){const messages=[],c=context({postMessage:m=>messages.push(m)});run(c,'vietnamese-numbers.js');run(c,'globaltv-preprocess.worker.js');return {c,messages};}
const controls={'auto-english':true,'acronym-style':'english','pronunciation-rules':'TV = ti vi\nT.V. = ti vi','prosody-mode':'natural','human-mode':'broadcast','punct-mode':'natural','clarity-mode':'clear'};
const natural={naturalRhythm:true,progressive:false,breathing:true,period:360,question:460,comma:150,lineBreak:620,blankLine:900};
function prepare(text,chunk=144,firstChunk=76){const {c,messages}=planner();c.self.onmessage({data:{type:'prepare',id:1,payload:{text,chunk,firstChunk,controls,pauses:natural}}});assert.equal(messages[0].type,'prepared',messages[0].message);return messages[0].result;}

test('Vietnamese numbers, dates, times, decimals, units and phone digits',()=>{
 const c=context();run(c,'vietnamese-numbers.js');
 const cases=[
 ['28/10/2026 lúc 09:05, tăng 12,5%.','ngày hai mươi tám tháng mười năm hai ngàn không trăm hai mươi sáu lúc chín giờ năm phút, tăng mười hai phẩy năm phần trăm.'],
 ['ngày 01/02/2026 lúc 09:00','ngày một tháng hai năm hai ngàn không trăm hai mươi sáu lúc chín giờ'],
 ['Giá $1,250.50 và 1.250.000 VND.','Giá một ngàn hai trăm năm mươi phẩy năm không đô la và một triệu hai trăm năm mươi ngàn đồng.'],
 ['090 123 4567','không chín không một hai ba bốn năm sáu bảy'],
 ['32°C; 60km/h; 24kg','ba mươi hai độ xê; sáu mươi ki lô mét trên giờ; hai mươi tư ki lô gam'],
 ['-3,14; 0012; 105','âm ba phẩy một bốn; không không một hai; một trăm lẻ năm'],
 ['một ma má mà mả mã mạ','một ma má mà mả mã mạ']
 ];
 for(const [input,expected]of cases)assert.equal(c.GlobalTVNumbers.normalize(input),expected,input);
});

test('Speech expands digits while preserving caption content and written tones',()=>{
 const text='Hôm nay, ngày 28/10/2026, Nguyễn Thị Minh Anh nói: “Tăng 12,5% lúc 09:05!”';
 const result=prepare(text);
 assert.equal(result.segments.join('').replace(/\s/gu,''),text.replace(/\s/gu,''));
 assert(!/\d/u.test(result.spoken.join(' ')));
 assert(result.spoken.join(' ').includes('mười hai phẩy năm phần trăm'));
 assert(result.spoken.join(' ').includes('Nguyễn Thị Minh Anh'));
 assert(result.delivery.every(c=>c.pitchSemitones===0));
});

test('Punctuation-only chunks retain complete unpunctuated phrases',()=>{
 const text='Chúng tôi xin gửi đến quý vị những thông tin mới nhất trong ngày và các hoạt động đáng chú ý tại địa phương với nhiều câu chuyện có ý nghĩa trong cuộc sống hôm nay giúp mọi người cùng tìm hiểu và chia sẻ những giá trị tốt đẹp trong cộng đồng. Một bản tin khác sẽ được gửi đến quý vị ngay sau đây.';
 const result=prepare(text,192,76);
 assert(result.segments[0].length>90);
 assert(result.segments.slice(0,-1).every(s=>/[.!?…]$/u.test(s.trim())));
 assert.equal(result.segments.join('').replace(/\s/gu,''),text.replace(/\s/gu,''));
});

test('Segment chunks divide only after punctuation',()=>{
 const unpunctuated=prepare('Một hai ba bốn năm sáu bảy tám chín mười',48,48);
 assert.equal(unpunctuated.delivery.length,1);
 const punctuated=prepare('Một hai ba, bốn năm sáu. Bảy tám chín?',48,48);
 assert(punctuated.delivery.length>=3);
 assert(punctuated.delivery.every((cue,i)=>i===punctuated.delivery.length-1||cue.punctuation!=='none'));
});

test('Expanded dates are included in startup budgets, not just raw digit characters',()=>{
 const result=prepare('Hôm nay, ngày 28/10/2026, Nguyễn Thị Minh Anh xin gửi đến quý vị những thông tin mới nhất trong ngày và các hoạt động đáng chú ý tại địa phương.',144,76);
 assert(result.spoken[0].length<=80);
 assert(result.segments.some(s=>s.includes('28/10/2026')));
 assert.equal(result.delivery[0].punctuation,'comma'); // A short opening comma now ends the first chunk.
 assert(!result.segments[0].includes('Nguyễn Thị Minh Anh'));
});

test('Markup, proper names, custom pronunciation and explicit repeats survive splitting',()=>{
 const text='Xin chào quý vị khán giả đang theo dõi chương trình với Nguyễn Thị Minh Anh và [[rất quan trọng]] trong phần tin hôm nay. Sau đây là {{repeat:Global TV}} và một thông báo mới.';
 const result=prepare(text,96,64);
 assert(result.segments.some(s=>s.includes('Nguyễn Thị Minh Anh')));
 assert(result.delivery.some(c=>c.marks.some(m=>m.kind==='repeat-clear')));
 assert(!/[{}⟦⟧⟬⟭]/u.test(result.spoken.join(' ')));
 assert(result.spoken.join(' ').includes('ti vi'));
 const custom=planner(),c=custom.c;c.self.onmessage({data:{type:'prepare',id:2,payload:{text:'VietSing US xin chào.',chunk:96,controls:{...controls,'pronunciation-rules':'VietSing US = Việt Sing Hoa Kỳ'},pauses:natural}}});assert(custom.messages[0].result.spoken.join(' ').includes('Việt Sing Hoa Kỳ'));
});

test('Explicit fillers are retained as timed speech and repeats say the requested phrase twice',()=>{
 const filler=prepare('Xin chào {{filler:ờ}} quý vị hôm nay.');
 assert(filler.spoken.join(' ').includes('ờ'));
 assert(filler.delivery.some(c=>c.marks.some(m=>m.kind==='filler')));
 const repeat=prepare('Đây là {{repeat:Global TV}} trong chương trình.');
 const spoken=repeat.spoken.join(' ');
 assert.equal((spoken.match(/gô bồ ti vi/gu)||[]).length,2);
 assert(repeat.delivery.some(c=>c.marks.some(m=>m.kind==='repeat-first')));
 assert(repeat.delivery.some(c=>c.marks.some(m=>m.kind==='repeat-clear')));
});

test('Numeric custom pronunciations take precedence without cascading',()=>{
 const {c,messages}=planner();
 c.self.onmessage({data:{type:'prepare',id:1,payload:{text:'Năm 2026 có giá 12,5%.',chunk:144,controls:{...controls,'pronunciation-rules':'2026 = hai không hai sáu\n12,5% = mười hai phần trăm rưỡi'},pauses:natural}}});
 assert.equal(messages[0].type,'prepared');
 assert(messages[0].result.spoken.join(' ').includes('hai không hai sáu'));
 assert(messages[0].result.spoken.join(' ').includes('mười hai phần trăm rưỡi'));
});

test('Natural sentence gaps stay constant, zero is honored, historical progression remains available',()=>{
 const {c}=inference();c.base=new Float32Array(2400);c.cue={punctuation:'period',style:'natural',pauses:natural};
 const length=()=>vm.runInContext('deliveryAudio(base,24000,cue).length',c);
 assert.equal(length(),2400+8640);c.cue.periodAfterBreakCount=20;assert.equal(length(),2400+8640);
 c.cue.pauses={...natural,period:0};assert.equal(length(),2400);
 c.cue={punctuation:'question',style:'natural',pauses:natural};assert.equal(length(),2400+11040);
 c.cue={punctuation:'period',style:'natural',periodAfterBreakCount:1,pauses:{progressive:true}};
 const first=length();c.cue.periodAfterBreakCount=4;assert(length()>first);
});

test('The word before punctuation gets localized slow-down and gain',()=>{
 const {c}=inference();
 const result=vm.runInContext(`(()=>{
  const samples=new Float32Array(1000).fill(1),amount=new Float32Array(10).fill(1);
  const weights={endingWordMask:new Uint8Array(10)};
  for(let i=7;i<10;i++)weights.endingWordMask[i]=2;
  applyProsodyEnvelope(samples,amount,weights,{style:'off'});
  let before=0,after=0;
  for(let i=100;i<300;i++)before+=samples[i];
  for(let i=820;i<980;i++)after+=samples[i];
  return {before:before/200,after:after/160};
 })()`,c);
 assert(result.after>result.before*1.15);
});

test('Fillers stay voiced longer, fade out, and do not clip at the marker',()=>{
 const {c}=inference();
 const result=vm.runInContext(`(()=>{
  const samples=new Float32Array(12000).fill(1),amount=new Float32Array(10).fill(1);
  const weights={fillerMask:new Uint8Array(10)};
  for(let i=2;i<7;i++)weights.fillerMask[i]=1;
  applyProsodyEnvelope(samples,amount,weights,{style:'off'},24000);
  return {before:samples[200],body:samples[4200],tail:samples[8300],end:samples[8399]};
 })()`,c);
 assert(result.body>.54&&result.body<.77); // Fillers are quieter than ordinary speech.
 assert(result.before>.95); // Other words retain original volume.
 assert(result.tail<result.body*.20);
 assert(Math.abs(result.end)<.01);
});

test('Every ordinary comma is a hard segment boundary, protecting the next word',()=>{
 const result=prepare('Kính chào quý vị, hôm nay chúng tôi có tin mới, và xin cảm ơn quý vị.',192,192);
 assert.equal(result.segments.length,3);
 assert.deepEqual(Array.from(result.delivery,c=>c.punctuation),['comma','comma','period']);
 assert(!result.spoken[0].includes('hôm nay'));
 assert(result.spoken[1].startsWith('hôm nay'));
 assert(!result.spoken[1].includes('và xin'));
 assert(result.spoken[2].startsWith('và xin'));
 assert(result.delivery.every(c=>!c.breaks.some(b=>b.kind==='comma')));
 // Numeric commas must not become a hard break inside 12,5%.
 const numeric=prepare('Tỉ lệ 12,5% tăng, hôm nay rất khả quan.',192,192);
 assert.equal(numeric.segments.length,2);
 assert(numeric.segments[0].includes('12,5%'));
});

test('300 ms release is limited to existing terminal vowel phonemes, not another word',{skip:!nativeReady},()=>{
 const {c}=inference();
 vm.runInContext(fs.readFileSync(path.join(nativeDir,'vietnamese_g2p.js'),'utf8'),c);
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);
 c.cfg=JSON.parse(fs.readFileSync(path.join(nativeDir,'tts_config.json'),'utf8'));
 const result=vm.runInContext(`(()=>{
  const text='Kính chào quý vị khán giả';
  const plan=phonemePlan(text,cfg,cfg.language_id_map.VI);
  const amounts=plan.phonemes.map(id=>id?11:1);
  const before=amounts.slice();
  const added=extendNeuralSegmentEnd(amounts,plan.phonemes,cfg,24000,[],300,{text,boundaries:plan.boundaries});
  const safe=plan.boundaries.get(text.indexOf('quý'));
  const changed=[];
  for(let i=0;i<amounts.length;i++)if(amounts[i]!==before[i])changed.push({i,name:cfg.symbols[plan.phonemes[i]]});
  return {added,changed,safe};
 })()`,c);
 assert(result.added>0&&result.added<=28);
 assert(result.changed.length>0);
 assert(result.changed.every(x=>x.i>=result.safe));
 assert(result.changed.every(x=>/^(?:ʷ)?[aeiouyɐɑɒæɛəɘɚɜɞɤɨɪʊʌɔœøɯʉɶă]/iu.test(x.name)));
});

test('A comma begins its silent pause after the word, not during its final syllable',()=>{
 const {c}=inference();
 const result=vm.runInContext(`(()=>{
  const samples=new Float32Array(1000).fill(1),amount=new Float32Array([1,1]);
  const weights={breaths:[{index:1,kind:'comma'}]};
  const out=addInternalParagraphBreaths(samples,amount,weights,{pauses:{naturalRhythm:true,comma:100}},24000);
  return {before:out[475],edge:out[477],last:out[499],pause:out[500],length:out.length};
 })()`,c);
 assert(result.before>.80);
 assert(result.edge>.80);
 assert.equal(result.last,0);
 assert.equal(result.pause,0);
});

test('300 ms segment release goes to neural voiced frames, not padding, and respects internal commas',()=>{
 const {c}=inference();
 const release=vm.runInContext(`(()=>{
  const amount=[2,12,2,9,1,2,15,2,12,1,2];
  const phones=[0,31,0,32,0,0,33,0,34,0,0];
  const original=amount.slice(),sum=a=>a.reduce((x,y)=>x+y,0);
  const extra=extendNeuralSegmentEnd(amount,phones,{symbol_to_id:{_:0,SP:99}},24000,[{index:5,kind:'comma'}],300);
  return {amount,original,extra,frames:sum(amount)-sum(original)};
 })()`,c);
 assert.equal(vm.runInContext('SYNTHESIS_SEGMENT_RELEASE_MS',c),5);
 assert.equal(release.extra,14); // 14 model frames x 512 / 24k = 298.67 ms
 assert.equal(release.frames,14);
 assert.deepEqual(release.amount.slice(0,6),release.original.slice(0,6));
 for(const index of [7,9,10])assert.equal(release.amount[index],release.original[index]); // neural blanks
 assert(release.amount[6]>release.original[6]||release.amount[8]>release.original[8]);
 const left=vm.runInContext("splitParagraphCue({punctuation:'period',ending:true},0,4,10)",c);
 const right=vm.runInContext("splitParagraphCue({punctuation:'period',ending:true},4,10,10)",c);
 assert.equal(left.segmentRelease,false);assert.equal(right.segmentRelease,true);
 const source=fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8');
 assert(!source.includes('appendTailSilence('));
 assert(!source.includes('await pause(SYNTHESIS_END_DELAY_MS)'));
});

test('Audio cache respects parameters, survives transfer and stays within 24 MiB',()=>{
 const {c}=inference();c.audio=new Float32Array(12000).fill(.25);
 vm.runInContext("cacheAudio('one',audio)",c);c.audio.fill(0);
 assert.equal(vm.runInContext("cachedAudio('one')[0]",c),.25);
 const copy=vm.runInContext("cachedAudio('one')",c);structuredClone(copy,{transfer:[copy.buffer]});
 assert.equal(vm.runInContext("cachedAudio('one')[0]",c),.25);
 assert.notEqual(vm.runInContext("audioCacheKey('xin',{speaker:1,tempo:1},{})",c),vm.runInContext("audioCacheKey('xin',{speaker:3,tempo:1},{})",c));
 assert.notEqual(vm.runInContext("audioCacheKey('xin',{speaker:1,tempo:1},{pauses:{period:360}})",c),vm.runInContext("audioCacheKey('xin',{speaker:1,tempo:1},{pauses:{period:470}})",c));
 vm.runInContext("for(let i=0;i<30;i++)cacheAudio('item'+i,new Float32Array(250000))",c);
 assert(vm.runInContext('audioMemoBytes<=AUDIO_CACHE_LIMIT',c));assert.equal(vm.runInContext("cachedAudio('one')",c),null);
});

test('Offline synthesis runs without playback credits, transfers raw source, caches, and cancels',async()=>{
 const {c,messages}=inference();vm.runInContext('sessionReady=true;config={sample_rate:24000};segment=async()=>new Float32Array(2400).fill(.1)',c);
 const message={id:1,segments:Array.from({length:7},(_,i)=>'xin chào '+i),delivery:Array.from({length:7},()=>({style:'off',punctuation:'none',pauses:{naturalRhythm:true,none:0}})),settings:{speaker:1,tempo:1,variation:'0.38',variationValue:.38,cast:{pitch:0,body:1,presence:1,dynamics:0},tuning:{cacheEnabled:true}}};
 await c.generate(message);
 const parts=messages.filter(m=>m.type==='part-recording');
 assert.equal(parts.length,7);
 const policy=vm.runInContext('GlobalTVRefinement',c);
 const expected=message.segments.map((text,i)=>Math.round(2400/2**(policy.refineCue(text,message.delivery[i],message.settings).pitchSemitones/12)));
 assert.equal(parts[0].raw.byteLength,expected[0]*4);
 assert.equal('pcm' in parts[0],false);
 // The mock bypasses neural inference: no artificial 150/300 ms zero tail
 // may be appended to its natural waveform, including the final segment.
 assert.equal(parts[6].raw.byteLength,expected[6]*4);
 assert(Math.abs(messages.find(m=>m.type==='result').audioSeconds-expected.reduce((a,b)=>a+b,0)/24000)<1e-9);
 messages.length=0;await c.generate({...message,id:2,segments:message.segments.slice(0,2),delivery:message.delivery.slice(0,2)});
 assert.equal(messages.find(m=>m.type==='result').cacheHits,2);
 assert(messages.filter(m=>m.type==='part-recording').every(m=>m.raw.byteLength>0&&m.pcm===undefined));
 vm.runInContext('segment=async()=>{await new Promise(resolve=>setTimeout(resolve,12));return new Float32Array(2400).fill(.1)}',c);
 messages.length=0;const cancelled=c.generate({...message,id:3,segments:Array(20).fill('đoạn mới'),delivery:Array(20).fill(message.delivery[0])});await new Promise(r=>setTimeout(r,30));c.self.onmessage({data:{type:'cancel',id:3}});await cancelled;
 assert(messages.some(m=>m.type==='cancelled'));assert.equal(vm.runInContext('workerBusy',c),false);
 messages.length=0;
 vm.runInContext('segment=async()=>new Float32Array(2400).fill(.1)',c);
 const commaMessage={...message,id:4,segments:['xin chào','tiếp tục'],delivery:[{style:'off',punctuation:'comma',pauses:{naturalRhythm:true,comma:0}},{style:'off',punctuation:'none',pauses:{naturalRhythm:true,none:0}}]};
 await c.generate(commaMessage);
 const commaParts=messages.filter(m=>m.type==='part-recording');
 // Global breathing enforces the documented 160 ms comma minimum.
 assert(commaParts[0].raw.byteLength>=((2400+3840)*4));
});

test('Quick playback scheduler and playback credit gate are removed',()=>{
 const app=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8');
 const worker=fs.readFileSync(path.join(root,'globaltv-inference.worker.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert(!app.includes('PCMStreamPlayer')&&!app.includes('streamPlayer.enqueue'));
 assert(!worker.includes('takeCredit')&&!worker.includes("msg.type==='credit'"));
 assert(!html.includes('Live Monitor')&&!html.includes('Generate &amp; Live Playback'));
 assert(html.includes('playback is enabled')&&html.includes('Complete source recording is always retained'));
});

test('Completed archived synthesis automatically prepares and starts playback',()=>{
 const app=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8');
 assert(app.includes("show('Complete voice-over ready. Starting playback…','good');"));
 assert(app.includes('await renderAudio(true);'));
 assert(app.indexOf('await renderAudio(true);')>app.indexOf('s.archive.count===segments.length'));
});

test('Native G2P token equivalence, including all six lexical tones',{skip:!nativeReady},()=>{
 const modelDir=nativeDir,{c}=inference();
 vm.runInContext(fs.readFileSync(path.join(modelDir,'vietnamese_g2p.js'),'utf8'),c);
 vm.runInContext('globalThis.VietnameseG2P={textToPhonemes,addBlanks}',c);
 c.cfg=JSON.parse(fs.readFileSync(path.join(modelDir,'tts_config.json'),'utf8'));
 for(const text of ['Kính chào quý vị khán giả','Nguyễn Thị Minh Anh','gô bồ ti vi','ma má mà mả mã mạ','Một ngàn hai trăm lẻ năm','  Đây  là  Việt Nam  ','Xin chào 🙂 quý vị']){
  c.input=text;const result=vm.runInContext('(()=>{const language=cfg.language_id_map.VI;return {a:phonemePlan(input,cfg,language),b:VietnameseG2P.addBlanks(VietnameseG2P.textToPhonemes(sanitizeG2PInput(input),cfg.symbol_to_id,language),language)};})()',c);
  for(const field of ['phonemes','tones','languages'])assert.deepEqual([...result.a[field]],[...result.b[field]],text+' '+field);
 }
 const phrase='xin chào quý vị',language=c.cfg.language_id_map.VI;
 const plan=vm.runInContext(`phonemePlan(${JSON.stringify(phrase)},cfg,${JSON.stringify(language)})`,c);
 const period=vm.runInContext(`readingTempoWeights(${JSON.stringify(phrase)},plan.phonemes,[],cfg,${JSON.stringify(language)},{style:'off',punctuation:'period',pauses:{naturalRhythm:true}},plan.boundaries)`,Object.assign(c,{plan}));
 const finalStart=plan.boundaries.get('xin chào quý '.length),finalEnd=plan.boundaries.get(phrase.length);
 assert([...period.endingWordMask.slice(finalStart,finalEnd)].some(v=>v===2));
 assert(Math.min(...period.slice(finalStart,finalEnd))<=.84);
 const comma=vm.runInContext(`readingTempoWeights(${JSON.stringify(phrase)},plan.phonemes,[],cfg,${JSON.stringify(language)},{style:'off',punctuation:'comma',pauses:{naturalRhythm:true}},plan.boundaries)`,c);
 assert([...comma.endingWordMask.slice(finalStart,finalEnd)].some(v=>v===1));
 assert(Math.min(...comma.slice(finalStart,finalEnd))<=.721);
});
