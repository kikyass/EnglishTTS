'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'globaltv-app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const code=src.slice(src.indexOf('// Five distinct native V-TTS speaker embeddings'),src.indexOf('let autoSetupPromise=null;'));
const config=JSON.parse(fs.readFileSync(path.join(root,'tests/model-fixtures/tts_config.json'),'utf8'));
function node(tag='div'){
 const state={tag,children:[],attributes:{},className:'',value:'',textContent:'',onclick:null};
 state.classList={toggle(cls,enabled){state.selected=!!enabled;}};
 state.append=(...xs)=>state.children.push(...xs);
 state.replaceChildren=(...xs)=>{state.children=[...xs];};
 state.setAttribute=(k,v)=>{state.attributes[k]=v;};
 return state;
}
function harness(init={},tuning={}){
 const elements={};const values=new Map(Object.entries(init));
 const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,val)=>values.set(key,String(val))};
 const $=id=>elements[id]??(elements[id]=node());
 const context={console,document:{createElement:node},$,localStorage,show(){},overrides:tuning};
 vm.createContext(context);
 vm.runInContext('function readStudioTuning(){return {...{tempoGainEnabled:true,tempoGainMinPercent:72,pitchOffset:0,bodyPercent:100,presencePercent:100,dynamicsPercent:100},...overrides};}',context);
 vm.runInContext(code,context,{filename:'dialect-voice-types.js'});
 return {context,values,elements,get:expr=>vm.runInContext(expr,context)};
}
test('Exactly two dialects each expose six gender-balanced, acoustically distinct voice types',()=>{
 const {get}=harness();
 assert.deepEqual([...get('Object.keys(DIALECT_VOICE_SOURCES)')],['Southern','Northern']);
 assert.deepEqual([...get('Object.keys(VOICE_TYPES)')],['bass','baritone','tenor','alto','mezzo','soprano']);
 for(const dialect of ['Southern','Northern']){
  const types=get(`Object.keys(DIALECT_VOICE_SOURCES.${dialect})`);
  assert.equal(types.length,6);
  const signatures=get(`Object.entries(DIALECT_VOICE_SOURCES.${dialect}).map(([id,s])=>[id,VOICE_IDENTITIES[s].speaker,VOICE_TYPES[id].pitch,VOICE_TYPES[id].body,VOICE_TYPES[id].presence,VOICE_TYPES[id].gender])`);
  assert.equal(new Set(signatures.map(x=>x.slice(1,5).join(':'))).size,6);
  assert.equal(signatures.filter(x=>x[5]==='female').length,3);
  assert.equal(signatures.filter(x=>x[5]==='male').length,3);
  for(const x of signatures){
   const native=get(`voiceFor(sourceForDialectType('${dialect}','${x[0]}'))`);
   assert.equal(native.dialect,dialect);
   assert.equal(native.gender,x[5]);
   assert.equal(config.speakers[native.code],native.speaker);
  }
 }
 assert.equal(get('new Set(Object.values(VOICE_IDENTITIES).map(v=>v.speaker)).size'),5);
});
test('The pitch/tempo/gain grid remains independent of six types and dialect',()=>{
 const {get}=harness();
 for(const dialect of ['Southern','Northern']){
  for(const type of ['bass','baritone','tenor','alto','mezzo','soprano']){
   get(`activeDialect='${dialect}';activeVoiceType='${type}';activeVoiceId=sourceForDialectType(activeDialect,activeVoiceType)`);
   const rows=get('Object.values(VOICE_VARIANTS).map(v=>({tempo:voiceTempo(undefined,undefined,v),gain:voiceTempoGain(v),pitch:profilePitch(undefined,undefined,v)}))');
   assert.equal(rows.length,25);
   for(let i=0;i<25;i++){
    assert.equal(rows[i].tempo,[1.2,1.3,1.4,1.5,1.6][Math.floor(i/5)]);
    assert(Math.abs(rows[i].gain-[.72,.79,.86,.93,1][Math.floor(i/5)])<1e-8);
    if(i>=5)assert.equal(rows[i].pitch,rows[i-5].pitch);
   }
  }
 }
});
test('Changing voice type uses the real native speaker and changes acoustic shaping without changing style or grid',()=>{
 const h=harness();h.get('initVoiceCast()');
 h.get("chooseVoiceVariant('p4_t160',false);chooseReadingStyle('story',false,false)");
 h.get("chooseVoiceType('bass',true)");
 assert.equal(h.get('activeVoiceId'),'sm');
 assert.equal(h.get('voiceCastSettings().tempoGain'),1);
 const bass=h.get('voiceCastSettings()');
 h.get("chooseVoiceType('tenor',true)");
 const tenor=h.get('voiceCastSettings()');
 assert.equal(h.get('activeVoiceId'),'sm');
 assert(tenor.pitch>bass.pitch);
 assert(tenor.presence>bass.presence);
 assert(tenor.body<bass.body);
 assert.equal(h.get('activeVariantId'),'p4_t160');
 assert.equal(h.get('activeStyleId'),'story');
 assert.equal(h.elements['ai-speaker'].value,'3');
 assert.equal(h.elements['cast-selected-name'].textContent,'Southern · Tenor (male)');
 assert.equal(h.elements['voice-type-grid'].children.length,6);
 assert.equal(h.elements['voice-type-grid'].children.filter(b=>b.attributes['aria-pressed']==='true').length,1);
 assert.equal(h.values.get('globaltv-vtts-vocal-type-v5368'),'tenor');
});
test('Switching Northern/Southern keeps the same type, pitch/tempo cell and reading style',()=>{
 const h=harness();h.get('initVoiceCast()');
 h.get("chooseVoiceType('bass',true);chooseVoiceVariant('p1_t130',false);chooseReadingStyle('documentary',false,false)");
 h.get("chooseDialect('Northern',true)");
 assert.equal(h.get('activeVoiceId'),'nm2');
 assert.equal(h.elements['ai-speaker'].value,'4');
 assert.equal(h.get('activeVoiceType'),'bass');
 assert.equal(h.get('activeVariantId'),'p1_t130');
 assert.equal(h.get('activeStyleId'),'documentary');
 assert.equal(h.get('voiceTempo()'),1.3);
 assert.equal(h.values.get('globaltv-vtts-dialect-v5368'),'Northern');
 assert.equal(h.elements['cast-selected-name'].textContent,'Northern · Bass (male)');
 assert.equal(h.elements['dialect-northern'].attributes['aria-pressed'],'true');
 h.get("chooseVoiceType('soprano',true)");
 assert.equal(h.get('activeVoiceId'),'nf');
 assert.equal(h.elements['ai-speaker'].value,'0');
 assert.equal(h.get('activeStyleId'),'documentary');
 assert.equal(h.get('voiceTempo()'),1.3);
 assert.equal(h.get('voiceTempoGain()'),.79);
});
test('Six voice cards display underlying native source and each is selectable',()=>{
 const h=harness();h.get('initVoiceCast()');
 const cards=h.elements['voice-type-grid'].children;
 assert.equal(cards.length,6);
 assert.deepEqual(cards.map(x=>x.children[1].textContent),['Bass','Baritone','Tenor','Alto','Mezzo','Soprano']);
 for(const card of cards)assert.match(card.children[3].textContent,/Source: (Lan|Nam) · (SF|SM)/);
 cards[0].onclick();
 assert.equal(h.get('activeVoiceType'),'bass');
 assert.equal(h.elements['cast-selected-name'].textContent,'Southern · Bass (male)');
 h.elements['dialect-northern'].onclick();
 assert.equal(h.get('activeVoiceId'),'nm2');
 const more=h.elements['voice-type-grid'].children;
 assert.match(more[0].children[3].textContent,/Bảo · NM2/);
 more[4].onclick();
 assert.equal(h.get('activeVoiceId'),'nf');
});
test('Existing saved v5.36.7 native identities migrate without losing regional origin',()=>{
 const key='globaltv-vtts-native-speaker-v5364';
 const expected={sf:['Southern','mezzo','sf'],sm:['Southern','baritone','sm'],nf:['Northern','mezzo','nf'],nm1:['Northern','baritone','nm1'],nm2:['Northern','bass','nm2']};
 for(const [id,tuple] of Object.entries(expected)){
  const h=harness({[key]:id});h.get('initVoiceCast()');
  assert.deepEqual([h.get('activeDialect'),h.get('activeVoiceType'),h.get('activeVoiceId')],tuple,id);
  assert.equal(h.values.get('globaltv-vtts-dialect-v5368'),tuple[0]);
  assert.equal(h.values.get('globaltv-vtts-vocal-type-v5368'),tuple[1]);
 }
});
test('New saved dialect and type take precedence; 5×5 and reading style persist through reload',()=>{
 const original=harness();original.get('initVoiceCast()');
 original.get("chooseDialect('Northern');chooseVoiceType('tenor');chooseVoiceVariant('p0_t120');chooseReadingStyle('podcast',false,false)");
 const reloaded=harness(Object.fromEntries(original.values));reloaded.get('initVoiceCast()');
 assert.equal(reloaded.get('activeDialect'),'Northern');
 assert.equal(reloaded.get('activeVoiceType'),'tenor');
 assert.equal(reloaded.get('activeVoiceId'),'nm1');
 assert.equal(reloaded.get('activeVariantId'),'p0_t120');
 assert.equal(reloaded.get('activeStyleId'),'podcast');
});
test('On Air profile is positioned after reading-style grid and summary',()=>{
 const cast=html.slice(html.indexOf('id="section-voice"'),html.indexOf('id="section-timing"'));
 const positions=['id="dialect-title"','id="voice-type-title"','id="control-voice-variants"','id="reading-style-title"','id="reading-style-grid"','id="reading-style-meta"','id="cast-selected-profile"','id="preview-cast"'].map(x=>cast.indexOf(x));
 assert(positions.every(x=>x>=0),positions.join(','));
 for(let i=1;i<positions.length;i++)assert(positions[i]>positions[i-1]);
 assert.match(html,/data-control-target="dialect-title"/);
 assert.match(html,/data-control-target="voice-type-title"/);
 assert.match(html,/type="button" id="dialect-southern"/);
 assert.match(html,/type="button" id="dialect-northern"/);
 assert.doesNotMatch(html,/id="cast-tab-female"|id="cast-tab-male"/);
});
