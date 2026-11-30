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
const $=id=>document.getElementById(id);
const SAMPLES={
 news:'Kính chào quý vị khán giả. Đây là bản tin thời sự của Global TV. Mời quý vị cùng theo dõi những thông tin đáng chú ý trong ngày hôm nay.',
 south:'Dạ, xin chào bà con cô bác gần xa! Hôm nay tụi mình có nhiều chuyện vui muốn chia sẻ cùng quý vị. Chúc mọi người một ngày thiệt nhiều niềm vui và bình an.',
 closing:'Chương trình Global TV xin được khép lại tại đây. Cảm ơn quý vị đã theo dõi. Kính chúc quý vị và gia đình nhiều sức khỏe, hạnh phúc. Xin chào và hẹn gặp lại!',
 expression:'Kính chào quý vị! Đây là Global TV. Ông phát biểu: “Chúng tôi đã sẵn sàng!” Phóng viên hỏi: “Khi nào chương trình bắt đầu?” Sau đó ông trả lời: “Ngay hôm nay!”',
 restarts:'Kính chào quý vị! Đây là {{repeat:Global TV}}, kênh truyền hình của cộng đồng. Phóng viên nhắc lại: {{repeat:TV}}. Chúng ta sẽ tiếp tục theo dõi những tin tức mới nhất.',
 conversation:'Kính chào quý vị. Hôm nay chúng ta gặp nhau tại Global TV để trò chuyện về văn hóa và đời sống. Vâng, có rất nhiều câu chuyện thú vị để chúng ta cùng chia sẻ. Đây là {{filler:ừm}} một suy nghĩ cần thêm thời gian. {{repeat:Chúng ta}} cũng sẽ lắng nghe ý kiến của quý vị. Sau đó, người dẫn chương trình kết thúc bằng một lời cảm ơn chân thành.',
 prosody:'Kính chào quý vị. Đây là [[thông tin quan trọng]] từ Global TV. Tin khẩn: thời tiết đang thay đổi. Người dân cần lưu ý! Một vị khách reo lên: “Tuyệt vời! Chúc mừng các bạn!” Ông nói chậm rãi: “Đừng làm như thế nữa!” Sau đó, phóng viên hỏi: “Bao giờ chương trình bắt đầu?” Chương trình BBC và NASA sẽ được giới thiệu rõ ràng.'
 ,
 punctuation:'Kính chào quý vị! Global TV xin chào! Thật tuyệt vời!!! Nhưng... điều gì sẽ xảy ra tiếp theo? Đúng vậy; chúng tôi có ba thông tin: tin mới, tin sâu, và câu chuyện phía sau. “Tôi đồng ý!” bà Nguyễn Thị Minh nói. Phóng viên hỏi: “Ông đã sẵn sàng chưa?!” Ông trả lời: “Sẵn sàng!” Giá dự kiến là 3.14 đô la và tỷ lệ 25%.',
 international:'Global TV chào mừng bà Nguyễn Thị Minh và ông Trần Quốc Hùng. Khách mời Marie Curie, Jean-Luc Martin và Zhang Wei cùng thảo luận về technology, podcast và breaking news. Một vị khách Pháp nói: “Bonjour! Merci beaucoup!” Khách Trung Hoa mỉm cười: “你好!” rồi nói: “谢谢!” Chúng tôi xin chào Paris, Beijing và Shanghai.',
 storytelling:'Đêm đã khuya... con đường bỗng yên lặng. Bà Lan khẽ hỏi: “Có ai ở đó không?” Không một tiếng trả lời. Bỗng nhiên, cánh cửa mở ra! [[Một ánh sáng lạ]] xuất hiện giữa sân. “Đừng sợ,” ông Minh nói chậm rãi. Rồi cả hai cùng bật cười: “Thật là một điều kỳ diệu!”',
 poetry:'Một dòng sông, một nhịp thở... một mùa trăng. Tiếng gió nhẹ nhàng đi qua hàng cây; sóng vỗ, rồi lại lặng im. Ta kể câu chuyện của quê hương — bình dị mà sâu sắc. [[Từng lời]] xin được nói thật rõ, thật ấm, và thật chậm.',
 interview:'Phóng viên Global TV hỏi bà Nguyễn Thị Minh: “Vì sao dự án này quan trọng?” Bà đáp: “Chúng tôi đặt sự chính xác lên hàng đầu!” Ông Jean-Luc Martin nhận xét: “Bonjour! Đây là một cơ hội tuyệt vời.” Người dẫn chương trình nói: “Cảm ơn các vị khách mời.”',
 science:'Bản tin Global TV giới thiệu Nguyễn Văn An tại Paris. Ông nói về NASA, NATO, UNESCO, CNN, BBC, FBI và TV. Bà Marie Curie ghé thăm Google và Microsoft. Chúng ta xin chào mọi người!',
 saved:''
};
const ENGLISH_SAMPLES=Object.freeze({
 news:'Good evening. This is Global TV. Tonight, city leaders are considering a new public safety plan. We will examine the proposal, the cost, and the questions residents still need answered.',
 south:'Welcome, neighbors. We are glad you are here. Let us share a few good stories from our community and make space for every voice.',
 closing:'That concludes today’s program. Thank you for watching Global TV. We wish you and your family health, peace, and happiness. Good night, and we will see you again soon.',
 expression:'Our guest said, “We are ready!” The reporter asked, “When does the program begin?” She smiled and answered, “Right now!”',
 restarts:'Welcome to {{repeat:Global TV}}, your source for community news. Our newsroom will continue to follow the story and share verified updates.',
 conversation:'Today, we are talking about culture, public service, and the next generation. There is a lot to consider. Let us begin with the voices of our neighbors.',
 prosody:'Here is an important update. Severe weather is moving through the region. Residents should remain alert. What happens next? We will have the latest information after this break.',
 punctuation:'Global TV is here! What changed? The answer may surprise you… First, we will review the facts; then, we will hear from local residents. Stay with us.',
 international:'Guests from Paris, London, and San Francisco joined our newsroom today. They discussed technology, education, and the future of local journalism.',
 storytelling:'The room grew quiet. “Is anyone there?” she asked. No one answered. Then, the door opened, and a warm light filled the hallway.',
 poetry:'A river moves beneath the morning sky. The wind crosses the trees; the city begins to wake. Every new day gives us another chance to listen.',
 interview:'The reporter asked, “Why does this proposal matter?” The councilmember replied, “Because the decision will affect every neighborhood.”',
 science:'The report lists three figures: 3.14, 25 percent, and 9:30 a.m. We will explain what each number means and how it was calculated.',
 saved:''
});
// V5.13: Vietnamese words remain original; other English words are
// interpreted by English SOUND rules, then articulated by the Southern VI voice.
// No bulk English dictionary or synthetic letter-name prefix is embedded.
const DEFAULT_PRONUNCIATION_RULES='TV = ti vi\nT.V. = ti vi';
const PREVIOUS_DEFAULT_PRONUNCIATION_RULES='Global TV = g\u1edd l\u00f4 b\u1ed3 ti vi\nGlobal = g\u1edd l\u00f4 b\u1ed3\nTV = ti vi\nT.V. = ti vi';
const LEGACY_AUTOMATIC_RULES=new Map([
 ['global tv', new Set(['g\u1edd l\u00f4 b\u1ed3 ti vi','g\u00f4 b\u1ed3 ti vi'])],
 ['global', new Set(['g\u1edd l\u00f4 b\u1ed3','g\u00f4 b\u1ed3'])],
 ['jean-luc',new Set(['gi\u0103ng l\u00fac'])],
 ['marie curie',new Set(['ma ri kiu ri'])],
 ['zhang wei',new Set(['chang u\u00e2y'])],
 ['li wei',new Set(['li u\u00e2y'])],
 ['bonjour',new Set(['b\u00f4n giua'])],
 ['merci beaucoup',new Set(['m\u00e9c xi b\u00f4 cu'])],
 ['beijing',new Set(['b\u00e2y jing'])],
 ['shanghai',new Set(['sang hai'])],
 ['tv',new Set(['ti vi'])],
 ['t.v.',new Set(['ti vi'])]
]);
function migrateLegacyPronunciationRules(value){
 let changed=false;
 const text=String(value||'').split(/\r?\n/u).filter(line=>{
  const m=line.match(/^\s*(.*?)\s*(?:=>|=)\s*(.*?)\s*$/u);
  if(!m)return true;
  const key=m[1].replace(/\s+/gu,' ').toLocaleLowerCase('vi');
  const spoken=m[2].replace(/\s+/gu,' ').toLocaleLowerCase('vi');
  if(LEGACY_AUTOMATIC_RULES.get(key)?.has(spoken)){changed=true;return false;}
  return true; // never delete a genuinely different user-authored rule
 }).join('\n');
 return {text,changed};
}
// Restore the original explicit TV rule used before automatic acronym handling.
// This is intentional pronunciation markup, not an English dictionary lookup.
// Migrate previously saved TV/T.V. rules while keeping unrelated custom words.
function restoreClassicTVRules(value){
 const existing=String(value||'');
 const retained=existing.split(/\r?\n/u).filter(line=>{
  const m=line.match(/^\s*(.*?)\s*(?:=>|=)\s*(.*?)\s*$/u);
  return !m||!/^(?:TV|T\.V\.)$/iu.test(m[1].trim());
 }).filter(line=>line.trim());
 return [DEFAULT_PRONUNCIATION_RULES,...retained].join('\n');
}
const PRONUNCIATION_STORAGE_KEY='globaltv-vtts-pronunciation-guide';
const ENGLISH_AUTO_KEY='globaltv-vietnamese-first-fallback-enabled';
const ACRONYM_STYLE_KEY='globaltv-acronym-reading-style';
const VIETNAMESE_ASCII= new Set((
 'a ai am an anh ao au ba bai ban bang bao bay be ben bi binh bo bon bu bui ca cai cam can cao cau cay cha chai chan chang chao che chen chi chia chim chinh cho choi chu chua chung co coi con cong cu cua cung da dai dan dang dao dau day de den di dinh do doi dong du dua duoc duong em ga gai gan gap gi gia gian giao gio gioi giu go hai han hang hay he hen hi hien hieu hoa hoan hoang hoc hoi hon hop hu hue hung huong huy i in it la lam lan lang lau le len lo loai long lu lui luon luong ly ma mai man mang mat mau may me men mi minh mo moi mon mot mua muoi muon my na nam nay ne nen neu nha nhan nhanh nhe nhi nhieu nhin nho nhom nhu nhung no noi nu nua nuoc o oi om on pa pe phai pham phan phong pho phu phuc qua quan quang quoc que quen qui quy ra rang rat re roi sao sau se sen si so song sua su ta tai tam tan tang tao tay te ten tha thai tham than thang thanh thao thay the thi thich thieu thoi thong thu thua thuc thuy thuyen ti tim tin tinh to toi tom ton tong tra trai tram tran trang trao tre tren tri trinh trong tro tru trung truong tu tua tui tung tuy u ua um ung uy va van vang vao ve vi viec vien viet voi von vu vua vui xa xac xanh xem xe xi xin xo xong xu xuan yeu nam theo nguoi ngon nguyen truyen chuyen phuong').split(/\s+/));
const NOT_ACRONYMS=new Set(('AN BAN BINH CHAO CHU CHUNG CON DANG DAN HAI HOA HOI NAM NHA NHAN NHU NO NOI PHAN PHONG PHU QUA QUANG QUOC THAN THANH THE THI THO THONG THU TIN TOI TRANG TRAN TRONG TU VAN VI VIET XIN').split(' '));
// English alphabet letter names written for the Vietnamese TTS front-end.
const ENGLISH_LETTER_NAMES={A:'ây',B:'bi',C:'xi',D:'đi',E:'i',F:'ép',G:'gi',H:'ây ch',I:'ai',J:'giây',K:'cây',L:'eo',M:'em',N:'en',O:'âu',P:'pi',Q:'kiu',R:'a',S:'ét',T:'ti',U:'iu',V:'vi',W:'đắp bồ iu',X:'ếch',Y:'oai',Z:'di'};
const VIETNAMESE_LETTER_NAMES={A:'a',B:'bê',C:'xê',D:'dê',E:'e',F:'ép',G:'giê',H:'hát',I:'i',J:'giây',K:'ca',L:'e lờ',M:'em',N:'en',O:'ô',P:'pê',Q:'quy',R:'e rờ',S:'ét',T:'tê',U:'u',V:'vê',W:'vê kép',X:'ích',Y:'i dài',Z:'dét'};
const ABBREVIATION_OVERRIDES={
 'AI':'ây ai','TV':'ti vi','CNN':'xi en en','BBC':'bi bi xi','FBI':'ép bi ai',
 'USA':'iu ét ây','US':'iu ét','UK':'iu cây','EU':'i iu','UN':'iu en',
 'CEO':'xi i ô','GPS':'gi pi ét','USB':'iu ét bi',
 'DR':'đốc tơ','MR':'mít tơ','MRS':'mít xịt','MS':'mít',
 'PROF':'prô phét xơ','JR':'giu ni ơ','SR':'xi ni ơ',
 'EG':'i gi','IE':'ai i','PHD':'pi ây ch đi',
 'NASA':'na sa','NATO':'nây tô','UNESCO':'iu nét cô','ASEAN':'a xi an',
 'WHO':'đắp bồ iu ây ch âu','UNICEF':'iu ni xép',
 'HCM':'Hồ Chí Minh','TP':'thành phố','UBND':'ủy ban nhân dân',
 'VN':'Việt Nam','VTV':'vê tê vê'
};
const VIETNAMESE_ABBREVIATION_OVERRIDES={
 'TV':'tê vê','AI':'a i','USA':'u ét a','CNN':'xê en en',
 'HCM':'Hồ Chí Minh','TP':'thành phố','UBND':'ủy ban nhân dân',
 'VN':'Việt Nam','VTV':'vê tê vê'
};
function parsePronunciationRules(value){
 const rules=[];
 for(const raw of String(value||'').split(/\r?\n/).slice(0,120)){
  const line=raw.trim();if(!line||line.startsWith('#'))continue;
  const separator=line.includes('=>')?'=>':'=';
  const position=line.indexOf(separator);
  if(position<1)continue;
  const from=line.slice(0,position).trim().normalize('NFC');
  const to=line.slice(position+separator.length).trim().normalize('NFC');
  if(!from||!to||from.length>90||to.length>160)continue;
  rules.push({from,to,order:rules.length});
 }
 return rules;
}
function getPronunciationRules(){return parsePronunciationRules($('pronunciation-rules').value);}
function autoEnglishEnabled(){return !!$('auto-english')?.checked;}
function selectedAcronymStyle(){return $('acronym-style')?.value==='vietnamese'?'vietnamese':'english';}
function letterReading(letters,style=selectedAcronymStyle()){
 const dict=style==='vietnamese'?VIETNAMESE_LETTER_NAMES:ENGLISH_LETTER_NAMES;
 return letters.toUpperCase().replace(/[^A-Z]/g,'').split('').map(c=>dict[c]||c).join(' ');
}
// Vietnamese-first classifier. No English dictionary, English lexicon,
// or injected English prefixes; preserve ambiguous Vietnamese-like words.
function hasVietnameseDiacritic(token){
 return /[\u00e0\u00e1\u1ea1\u1ea3\u00e3\u0103\u1eaf\u1eb1\u1eb3\u1eb5\u1eb7\u00e2\u1ea5\u1ea7\u1ea9\u1eab\u1ead\u00e8\u00e9\u1eb9\u1ebb\u1ebd\u00ea\u1ebf\u1ec1\u1ec3\u1ec5\u1ec7\u00ec\u00ed\u1ecb\u1ec9\u0129\u00f2\u00f3\u1ecd\u1ecf\u00f5\u00f4\u1ed1\u1ed3\u1ed5\u1ed7\u1ed9\u01a1\u1edb\u1edd\u1edf\u1ee1\u1ee3\u00f9\u00fa\u1ee5\u1ee7\u0169\u01b0\u1ee9\u1eeb\u1eed\u1eef\u1ef1\u1ef3\u00fd\u1ef5\u1ef7\u1ef9\u0111]/iu.test(token);
}
function plausibleVietnameseAscii(word){
 if(!/^[a-z]{1,10}$/.test(word)||/[fjwz]/.test(word))return false;
 // Recognize Vietnamese onset/nucleus/coda structure. When ambiguous,
 // preserve the ORIGINAL text rather than turning Vietnamese into English.
 const onset=word.match(/^(ngh|ng|gh|gi|qu|ch|kh|nh|ph|th|tr|[bcdghklmnprstvx])?/);
 const body=word.slice(onset?onset[0].length:0);
 if(!body)return false;
 if(!/^(?:[aeiouy]{1,4}|[aeiouy]{1,4}(?:ch|nh|ng|[cmnpt]))$/.test(body))return false;
 if(/[^aeiouy]{2,}/.test(body))return false;
 return true;
}
function isVietnameseWord(token){
 const word=String(token||'').normalize('NFC').toLocaleLowerCase('vi');
 if(hasVietnameseDiacritic(word))return true;
 if(VIETNAMESE_ASCII.has(word))return true;
 return plausibleVietnameseAscii(word);
}
function removeAccidentalForeignLead(text){
 // Applies ONLY to automatic foreign-word transcriptions, never to letters,
 // ordinary Vietnamese, or user-authored custom pronunciations.
 // The disallowed lead syllable sounded like an unrelated word on Android.
 return String(text||'').replace(/^(?:gờ|bờ|xờ|ờ)\s+(?=[\p{L}\p{M}])/iu,'');
}
// V5.13 - English sound-rule front end for the Vietnamese-only speech model.
// No English word dictionary; a small irregular-phoneme exception list is used.
// All emitted syllables use Vietnamese-friendly orthography and NEVER insert
// standalone letter-name prefixes to repair unsupported consonant clusters.
const ENGLISH_PHONEME_EXCEPTIONS=Object.freeze({
 global:'G L OW B AH L',google:'G UW G AH L',youtube:'Y UW T UW B',
 breaking:'B R EY K IH NG',news:'N Y UW Z',microsoft:'M AY K R OW S AO F T',
 facebook:'F EY S B UH K',instagram:'IH N S T AH G R AE M',
 technology:'T EH K N AA L AH JH IY',podcast:'P AA D K AE S T',
 internet:'IH N T ER N EH T',computer:'K AH M P Y UW T ER',
 world:'W ER L D',english:'IH NG G L IH SH',
 american:'AH M EH R IH K AH N',america:'AH M EH R IH K AH',
 program:'P R OW G R AE M',radio:'R EY D IY OW',
 interview:'IH N T ER V Y UW',story:'S T AO R IY',
 video:'V IH D IY OW',audio:'AO D IY OW',
 globaltv:'G L OW B AH L T IY V IY',
 apple:'AE P AH L',amazon:'AE M AH Z AA N',
 hello:'HH AH L OW',good:'G UH D',morning:'M AO R N IH NG',
 happy:'HH AE P IY',people:'P IY P AH L',
 name:'N EY M',like:'L AY K',time:'T AY M',
 live:'L AY V',voice:'V OY S',
 youtube:'Y UW T UW B',
 china:'CH AY N AH',beijing:'B EY JH IH NG',
 shanghai:'SH AE NG HH AY',
 marie:'M AH R IY',curie:'K Y UH R IY',
 jean:'JH IY N',luc:'L UW K',
 donald:'D AA N AH L D',trump:'T R AH M P',
 john:'JH AA N',smith:'S M IH TH',
 new:'N UW',television:'T EH L AH V IH ZH AH N',
 facebook:'F EY S B UH K',
 spotify:'S P AA T AH F AY',
 youtube:'Y UW T UW B'
});
const ENGLISH_VOWEL_PHONES=new Set(['AA','AE','AH','AO','AW','AY','EH','ER','EY','IH','IY','OW','OY','UH','UW']);
const ENGLISH_GRAPHEME_RULES=[
 ['eigh',['EY']],['tion',['SH','AH','N']],['sion',['ZH','AH','N']],
 ['ture',['CH','ER']],['sure',['ZH','ER']],['tch',['CH']],['dge',['JH']],
 ['igh',['AY']],['ough',['OW']],['augh',['AO']],
 ['ee',['IY']],['ea',['IY']],['oo',['UW']],['ou',['AW']],
 ['ow',['OW']],['ai',['EY']],['ay',['EY']],['oa',['OW']],
 ['oi',['OY']],['oy',['OY']],['au',['AO']],['aw',['AO']],
 ['ew',['UW']],['ue',['UW']],['ui',['UW']],['ei',['EY']],
 ['ey',['IY']],['ie',['IY']],
 ['sh',['SH']],['ch',['CH']],['th',['TH']],['ph',['F']],
 ['wh',['W']],['qu',['K','W']],['ck',['K']],['ng',['NG']],
 ['kn',['N']],['wr',['R']],['gh',[]]
];
const ENGLISH_LETTER_PHONES={
 a:['AE'],b:['B'],c:['K'],d:['D'],e:['EH'],f:['F'],g:['G'],
 h:['HH'],i:['IH'],j:['JH'],k:['K'],l:['L'],m:['M'],n:['N'],
 o:['AA'],p:['P'],q:['K'],r:['R'],s:['S'],t:['T'],u:['AH'],
 v:['V'],w:['W'],x:['K','S'],y:['IH'],z:['Z']
};
function englishSpellingToPhonemes(word){
 const normalized=String(word||'').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'');
 if(!normalized||normalized.length>42)return [];
 if(Object.prototype.hasOwnProperty.call(ENGLISH_PHONEME_EXCEPTIONS,normalized))
  return ENGLISH_PHONEME_EXCEPTIONS[normalized].split(' ');
 let w=normalized;
 // Word-final silent e usually marks the preceding long vowel.
 const makeLong=/[aeiou][bcdfghjklmnpqrstvwxyz]e$/.test(w);
 if(makeLong){
  const lastV=w.length-3,short=w[lastV];
  const long=({a:'EY',e:'IY',i:'AY',o:'OW',u:'UW'})[short];
  const before=englishSpellingToPhonemes(w.slice(0,lastV));
  const consonant=englishSpellingToPhonemes(w.slice(lastV+1,-1));
  if(long&&before.length+consonant.length)return [...before,long,...consonant];
 }
 if(w.length>4&&w.endsWith('e')&&!/[aeiou]e$/.test(w)&&!w.endsWith('le'))w=w.slice(0,-1);
 const phones=[];
 for(let i=0;i<w.length;){
  // Vowel at end of open word is commonly longer.
  const rem=w.slice(i);
  if(rem==='y'){phones.push('IY');i++;continue;}
  if(rem==='o'){phones.push('OW');i++;continue;}
  if(rem==='a'){phones.push('AH');i++;continue;}
  if(rem==='e'){phones.push('IY');i++;continue;}
  let matched=false;
  for(const [spelling,sounds] of ENGLISH_GRAPHEME_RULES){
   if(w.startsWith(spelling,i)){
    phones.push(...sounds);i+=spelling.length;matched=true;break;
   }
  }
  if(matched)continue;
  const c=w[i];
  if(c==='c'&&/[eiy]/.test(w[i+1]||'')){phones.push('S');i++;continue;}
  if(c==='g'&&/[eiy]/.test(w[i+1]||'')&&!w.startsWith('get',i)){phones.push('JH');i++;continue;}
  if(c==='s'&&i>0&&i<w.length-1&&/[aeiou]/.test(w[i-1])&&/[aeiou]/.test(w[i+1])){
   phones.push('Z');i++;continue;
  }
  if(c==='y'&&i===0){phones.push('Y');i++;continue;}
  phones.push(...(ENGLISH_LETTER_PHONES[c]||[]));i++;
 }
 return phones;
}
const ENGLISH_ACCENT_VOWELS={
 AA:'a',AE:'e',AH:'\u01a1',AO:'o',AW:'ao',AY:'ai',EH:'e',ER:'\u01a1',
 EY:'\u00e2y',IH:'i',IY:'i',OW:'\u00f4',OY:'oi',UH:'u',UW:'u'
};
const ENGLISH_ACCENT_ONSETS={
 P:'p',B:'b',T:'t',D:'\u0111',K:'c',G:'g',F:'ph',V:'v',TH:'th',DH:'d',
 S:'s',Z:'d',SH:'s',ZH:'gi',CH:'ch',JH:'gi',HH:'h',M:'m',N:'n',NG:'ng',
 L:'l',R:'r',W:'u',Y:'i'
};
const ENGLISH_ACCENT_CODAS={
 P:'p',B:'p',T:'t',D:'t',K:'c',G:'c',F:'p',V:'p',M:'m',N:'n',NG:'ng',
 TH:'t',DH:'t',CH:'ch'
};
function englishAccentSyllables(phones){
 if(!phones.length)return [];
 const nucleusIndices=[];
 for(let i=0;i<phones.length;i++)if(ENGLISH_VOWEL_PHONES.has(phones[i]))nucleusIndices.push(i);
 if(!nucleusIndices.length)return [];
 const result=[];
 const chooseOnset=(cluster,vowel)=>{
  if(!cluster.length)return '';
  const onset=cluster.slice();
  // In Vietnamese-accented English, clusters are often simplified, but
  // the original first consonant remains present. Never invent extra sounds.
  let selected=onset[0];
  if(selected==='S'&&onset.length>1)selected=onset[1];
  if(onset.length>1&&onset[0]==='G'&&onset[1]==='L'&&vowel==='i')selected='L';
  if(onset[0]==='Y')selected='Y';
  if(onset[0]==='W')selected='W';
  let value=ENGLISH_ACCENT_ONSETS[selected]||'';
  if(selected==='JH'&&vowel==='i')value='d';
  if(onset[0]==='N'&&onset[1]==='Y'&&vowel==='u')value='ni';
  if(onset[0]==='W'&&vowel==='\u01a1')value='qu';
  if(selected==='K'&&/^[ie\u00ea]/u.test(vowel))value='k';
  if(selected==='G'&&/^[ie\u00ea]/u.test(vowel))value='gh';
  if(selected==='W'&&vowel==='u')value='';
  if(selected==='Y'&&vowel==='i')value='';
  return value;
 };
 let pendingOnset=phones.slice(0,nucleusIndices[0]);
 for(let i=0;i<nucleusIndices.length;i++){
  const p=nucleusIndices[i],v=phones[p];
  const next=nucleusIndices[i+1];
  const consonants=phones.slice(p+1,next===undefined?phones.length:next);
  const final=next===undefined;
  let vowel=ENGLISH_ACCENT_VOWELS[v]||'a';
  const wordFinalLight=final&&consonants.length&&consonants.every(c=>c==='L'||c==='R');
  if(wordFinalLight&&v==='AH')vowel='\u1ed3'; // weak English -al / -le, e.g. Global / Google
  let coda='';
  if(final&&v==='UW'&&consonants.includes('B'))vowel='\u00fa';
  if(final&&v==='AO'&&consonants.some(c=>c==='F'||c==='T'))vowel='\u00f3';
  if(final){
   const first=consonants.find(c=>Object.prototype.hasOwnProperty.call(ENGLISH_ACCENT_CODAS,c));
   if(first)coda=ENGLISH_ACCENT_CODAS[first];
   if(['AY','EY','AW','OY'].includes(v))coda='';
   if(coda==='ng'&&['IH','IY','EH'].includes(v))coda='nh';
   if(coda==='p'&&v==='AE')vowel='\u00e9';
  }else if(consonants.length===1&&consonants[0]==='P'&&v==='AE'
    &&next!==undefined&&phones.slice(next+1).includes('L')){
    coda='p';vowel='\u00e9';
  }else if(consonants.length>1){
   const front=consonants[0];
   if(Object.prototype.hasOwnProperty.call(ENGLISH_ACCENT_CODAS,front)
       &&!['R','L','W','Y'].includes(consonants[1])){
    coda=ENGLISH_ACCENT_CODAS[front];pendingOnset=consonants.slice(1);
   }else pendingOnset=consonants;
  }else pendingOnset=consonants;
  let onset=chooseOnset(i===0?phones.slice(0,p):pendingOnset,vowel);
  // The original onset for each next syllable is the consonant cluster
  // immediately preceding that syllable's nucleus, not a separate prefix.
  if(i>0){
   const previousEnd=nucleusIndices[i-1];
   const between=phones.slice(previousEnd+1,p);
   let nextOnset=between;
   if(between.length===1&&between[0]==='P'&&phones[previousEnd]==='AE'
      &&phones.slice(p+1).includes('L'))nextOnset=['B'];
   if(between.length>1&&Object.prototype.hasOwnProperty.call(ENGLISH_ACCENT_CODAS,between[0])
       &&!['R','L','W','Y'].includes(between[1]))nextOnset=between.slice(1);
   onset=chooseOnset(nextOnset,vowel);
  }
  let syllable=onset+vowel+coda;
  if(!syllable)continue;
  // Unreleased English terminal plosives become Vietnamese stop codas.
  // An English final voiced obstruent cannot form a new independent syllable.
  result.push(syllable);
 }
 return result;
}
function englishWithSouthernAccent(word){
 const raw=String(word||'');
 if(!/^[A-Za-z]+(?:['\u2019][A-Za-z]+)?$/.test(raw))return {text:raw,stress:0,phones:[]};
 const phones=englishSpellingToPhonemes(raw);
 const syllables=englishAccentSyllables(phones);
 if(!syllables.length)return {text:raw,stress:0,phones};
 const text=syllables.join(' ');
 const stress=syllables.length>2?Math.max(0,Math.floor(syllables.length/2)-1):0;
 return {text,stress,phones};
}

// The app's existing public interface remains unchanged for both worker paths.
function fallbackEnglishPhonetics(word){return englishWithSouthernAccent(word).text;}
// Acronyms with established word pronunciations. Other capitalized letter
// sequences are read as individual letters. Preserve TV = ti vi exactly.
const SPOKEN_ACRONYM_WORDS=Object.freeze({
 NASA:'na sa',NATO:'nây tô',UNESCO:'iu nét cô',ASEAN:'a xi an',
 UNICEF:'iu ni xép',FIFA:'phi pha',OPEC:'ô péc',RADAR:'ra đa',
 LASER:'lây dơ',SCUBA:'scu ba',SONAR:'sô na'
});
const FORCE_SPELL_ACRONYMS=new Set('TV AI CNN BBC FBI USA US UK EU UN CEO GPS USB WHO HCM TP UBND VN VTV UFO API HTML URL SQL PDF CPU GPU RAM ROM DVD LED BBCD'.split(' '));
function pronounceCapsAsWord(letters){
 if(Object.prototype.hasOwnProperty.call(SPOKEN_ACRONYM_WORDS,letters))return true;
 if(FORCE_SPELL_ACRONYMS.has(letters)||letters.length<4||letters.length>7)return false;
 const vowels=(letters.match(/[AEIOUY]/g)||[]).length;
 if(vowels<2||vowels>4||!/[BCDFGHJKLMNPQRSTVWXZ]/.test(letters))return false;
 if(/[^AEIOUY]{3,}|[AEIOUY]{3,}/.test(letters))return false;
 // Conservative orthographic heuristic; user overrides always take priority.
 return /^[A-Z]+$/.test(letters);
}
function classifySpeechWord(text){
 if(hasVietnameseDiacritic(text))return 'vi';
 const dotted=/^(?:[A-Za-z]\.){2,}[A-Za-z]?\.?$/.test(text);
 const title=/^(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr)\.$/i.test(text);
 const cleaned=text.replace(/[.'\u2019]/g,'');
 const lower=cleaned.toLowerCase();
 if(!/^[a-z]+$/.test(lower))return 'vi';
 if(title)return 'title';
 if(dotted)return 'abbr';
 if(/^[A-Z]{2,12}$/.test(cleaned))return pronounceCapsAsWord(cleaned)?'acronym-word':'abbr';
 return isVietnameseWord(lower)?'vi':'en';
}
function spelledLetterParts(raw,style=selectedAcronymStyle()){
 const letters=String(raw).replace(/[^A-Za-z]/g,'').toUpperCase();
 const dict=style==='vietnamese'?VIETNAMESE_LETTER_NAMES:ENGLISH_LETTER_NAMES;
 if(letters==='TV')return ['ti','vi'];
 return letters.split('').map(letter=>dict[letter]||letter);
}
function addLetterMarks(marks,parts,begin){
 let offset=begin;
 for(const part of parts){
  marks.push({start:offset,end:offset+part.length,kind:'abbr-letter'});
  offset+=part.length+1;
 }
}
// One English word may require multiple Vietnamese-readable syllables.
// Preserve those syllables for G2P, but tag the spaces as INTERNAL joins,
// never as intentional speaking pauses (especially in {{repeat:Global}}).
function addWithinWordJoins(marks,adapted,begin,sourceWord=''){
 // Keep lexical identity in a zero-width MARKER: the phoneme model receives
 // the same Vietnamese syllables, but the DSP now knows the two syllables
 // belong to ONE original English word (not two separate lexical words).
 const lexical=String(sourceWord||'').toLocaleLowerCase('en');
 for(let i=1;i<adapted.length-1;i++){
  if(adapted[i]===' '&&/[\p{L}\p{M}]/u.test(adapted[i-1])&&/[\p{L}\p{M}]/u.test(adapted[i+1])){
   marks.push({start:begin+i+1,end:begin+i+1,kind:'syllable-join',sourceWord:lexical});
  }
 }
}
// Non-English loanwords, rendered as Vietnamese approximations.
// A full foreign-language voice/G2P is NOT provided by the V-TTS model.
const FOREIGN_SCRIPT_HINTS=Object.freeze({
 '你好':'nỉ hảo','谢谢':'xiê xiê','再见':'chai chiên','中国':'chung quốc',
 '北京':'bắc kinh','上海':'thượng hải','我爱你':'ủa ai nỉ'
});
const FOREIGN_WORD_HINTS=Object.freeze({
 'bonjour':'bon giua','merci':'méc xi','hola':'ô la','gracias':'ga ra xi át',
 'adios':'a đi ôs','ciao':'chào','arigatou':'a ri ga tô','konnichiwa':'kon ni chi oa',
 'sayonara':'sa dô na ra','danke':'đan kê','bitte':'bi tê','annyeong':'an nhơng'
});
function autoPronounceEnglish(text){
 if(!autoEnglishEnabled())return {text,english:0,foreign:0,abbreviations:0,marks:[]};
 const pattern=/(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr)\.|(?:[A-Za-z]\.){2,}[A-Za-z]?\.?|[\p{Script=Han}]+|[\p{L}\p{M}]+(?:['\u2019][\p{L}\p{M}]+)*/giu;
 let english=0,foreign=0,abbreviations=0,cursor=0,result='',marks=[];
 for(const match of text.matchAll(pattern)){
  const raw=match[0];let adapted=raw,kind='english';
  const type=classifySpeechWord(raw);
  const foreignKey=raw.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC');
  if(Object.prototype.hasOwnProperty.call(FOREIGN_SCRIPT_HINTS,raw)){
   adapted=FOREIGN_SCRIPT_HINTS[raw];kind='foreign';foreign++;
  }else if(type==='en'&&Object.prototype.hasOwnProperty.call(FOREIGN_WORD_HINTS,foreignKey)){
   adapted=removeAccidentalForeignLead(FOREIGN_WORD_HINTS[foreignKey]);kind='foreign';foreign++;
  }else if(type==='abbr'){
   const parts=spelledLetterParts(raw);
   adapted=parts.join(' ');
   kind='abbr';abbreviations++;
  }else if(type==='acronym-word'){
   const letters=raw.toUpperCase();
   adapted=SPOKEN_ACRONYM_WORDS[letters]||englishWithSouthernAccent(raw.toLowerCase()).text;
   kind='acronym-word';abbreviations++;
  }else if(type==='title'){
   const letters=raw.replace(/[^A-Za-z]/g,'').toUpperCase();
   adapted=(selectedAcronymStyle()==='vietnamese'?VIETNAMESE_ABBREVIATION_OVERRIDES:ABBREVIATION_OVERRIDES)[letters]||raw.replace(/\.$/u,'');
   kind='foreign';foreign++;
  }else if(type==='en'){
   const accented=englishWithSouthernAccent(raw);
   adapted=accented.text;english++;
   if(adapted!==raw&&accented.stress>=0){
    const syllables=adapted.split(' ');
    if(syllables.length>1){
     const pos=Math.max(0,Math.min(syllables.length-1,accented.stress));
     const rel=syllables.slice(0,pos).join(' ').length+(pos?1:0);
     const offset=result.length+text.slice(cursor,match.index).length;
     marks.push({start:offset+rel,end:offset+rel+syllables[pos].length,kind:'english-stress'});
    }
   }
  }
  result+=text.slice(cursor,match.index);
  if(adapted!==raw){
   const start=result.length;
   marks.push({start,end:start+adapted.length,kind});
   if(kind==='abbr')addLetterMarks(marks,spelledLetterParts(raw),start);
   // A generated multi-syllable reading still represents ONE English word.
   if(kind==='english'||kind==='foreign'||kind==='acronym-word')addWithinWordJoins(marks,adapted,start,raw);
  }
  result+=adapted;
  cursor=match.index+raw.length;
 }
 return {text:result+text.slice(cursor),english,foreign,abbreviations,marks};
}
function pronunciationInfo(text,rules=getPronunciationRules()){
 // Only match user rules on ORIGINAL text. Literal replacement output is
 // protected: no cascading, no accidental translation of phonetic syllables.
 const original=String(text||'').normalize('NFC');
 const matches=[];
 for(const rule of rules){
  const escaped=rule.from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'[\\s\\-]+');
  try{
   const rex=new RegExp('(?<![\\p{L}\\p{N}\\p{M}])'+escaped+'(?![\\p{L}\\p{N}\\p{M}])','giu');
   for(const match of original.matchAll(rex)){
    matches.push({start:match.index,end:match.index+match[0].length,to:rule.to,size:match[0].length,order:rule.order});
   }
  }catch(error){console.warn('Ignored pronunciation rule:',rule.from,error.message);}
 }
 matches.sort((a,b)=>a.start-b.start||b.size-a.size||a.order-b.order);
 let result='',cursor=0,custom=0,english=0,foreign=0,abbreviations=0,marks=[];
 function appendAutomatic(span){
  const r=autoPronounceEnglish(span),offset=result.length;
  result+=r.text;english+=r.english;foreign+=r.foreign||0;abbreviations+=r.abbreviations;
  for(const mark of r.marks)marks.push({...mark,start:mark.start+offset,end:mark.end+offset});
 }
 for(const match of matches){
  if(match.start<cursor)continue;
  appendAutomatic(original.slice(cursor,match.start));
  // User-defined pronunciations take priority. The classic TV/T.V. rule
  // retains explicit letter markers and spaced lettering in WAV output.
  const source=original.slice(match.start,match.end);
  if(/^(?:TV|T\.V\.)$/iu.test(source)&&match.to.toLocaleLowerCase('vi')==='ti vi'){
   marks.push({start:result.length,end:result.length+match.to.length,kind:'abbr'});
   addLetterMarks(marks,['ti','vi'],result.length);
  }else if(/[A-Za-z]{2,}/.test(source)){
   marks.push({start:result.length,end:result.length+match.to.length,kind:'custom-english'});
   // A custom reading for one foreign WORD also stays continuous. Do not
   // connect acronyms or separate words of a custom phrase.
   if(/^[A-Za-z]+(?:['’][A-Za-z]+)?$/u.test(source))addWithinWordJoins(marks,match.to,result.length,source);
   // Some older saved settings include a complete 'Global TV' phrase rule.
   // Preserve that custom reading, but lock its first two syllables as ONE
   // English word so those users receive the same anti-gap protection.
   if(/^Global\s+TV$/iu.test(source)&&/^gô\s+bồ(?=\s|$)/iu.test(match.to)){
    const firstWord=match.to.match(/^gô\s+bồ/iu)?.[0]||'';
    if(firstWord)addWithinWordJoins(marks,firstWord,result.length,'Global');
   }
  }
  result+=match.to;cursor=match.end;custom++;
 }
 appendAutomatic(original.slice(cursor));
 return {spoken:result,custom,english,foreign,abbreviations,marks};
}
function applyPronunciationRules(text,rules=getPronunciationRules()){
 return pronunciationInfo(text,rules).spoken;
}
function updatePronunciationPreview(){
 const output=$('pronunciation-preview');if(!output)return;
 const script=($('text')?.value||'').trim().slice(0,1200);
 const rules=getPronunciationRules();
 // Preview one short paragraph to keep on-device input handling lightweight.
 const example=chunkText(script,280).slice(0,6).find(item=>pronunciationInfo(item,rules).spoken!==item);
 if(example){
  const result=pronunciationInfo(example,rules);
  output.textContent='AI reads: '+result.spoken;
 }else{
  const sample=pronunciationInfo('Global TV và CNN đưa tin về breaking news.',rules);
  output.textContent='Example: '+sample.spoken;
 }
}
// V5.10 · Human Speech Director. This is not a language-model hallucination layer.
// Research: Clark & Wasow (1998), Clark & Fox Tree (2002), Scherer (2003).
// News must stay factual: never invent a wrong date/name/quote for a fake repair.
const HUMAN_KEY='globaltv-human-speech-v56';
const HUMAN_MODES=new Set(['broadcast','light','radio','interview','off']);
function stableHumanHash(value){
 let h=2166136261>>>0;
 for(const ch of String(value||'')){h^=ch.codePointAt(0);h=Math.imul(h,16777619)>>>0;}
 return h>>>0;
}
// Explicit {{repeat:...}} markup is a complete, intelligible re-reading. The
// first and second takes are both built from the exact requested phrase; the
// first is only a little softer and the second gets the deliberate restart
// pause. Never replace the requested word with a fake mumble: that makes the
// feature sound clipped and prevents pronunciation rules from applying.
function repeatFalseStart(phrase){
 return String(phrase||'').trim()||'ừm';
}
function stripHumanMarkup(text,spoken=false){
 return String(text||'').replace(/\{\{(filler(?::(ờ|ừm|à))?|repeat:([^{}\n]{1,48})|pause)\}\}/giu,(_whole,_type,chosen,repeat)=>{
   if(!spoken)return repeat||'';
   if(repeat){const term=repeat.trim();return '⟬⟬'+repeatFalseStart(term)+'⟭⟭ ⟦⟦'+term+'⟧⟧';}
   if(_type.toLowerCase()==='pause')return ' … ';
   // Preserve the interjection as a marked lexical unit. The worker later
   // gives it enough duration, gain and a short post-filler pause; plain
   // punctuation alone was previously stripped before it reached G2P.
   return ' ⟪⟪'+(chosen||'ừm')+'⟫⟫ ';
 });
}
function humanizeSpeech(unit,index=0,mode='broadcast',tuning={}){
 const script=String(unit.spoken||'');
 let spoken=stripHumanMarkup(script,true);
 const explicit=(script.match(/\{\{(?:filler(?::(?:ờ|ừm|à))?|repeat:[^{}\n]{1,48}|pause)\}\}/giu)||[]).length;
 const changes=[];
 if(explicit)changes.push(explicit+' manually directed detail'+(explicit===1?'':'s'));
 // Direct quotes, serious, urgent and short utterances remain word-for-word.
 const mood=detectSpeechMood(stripHumanMarkup(script,false),unit,'natural');
 const protectedFacts=/(?:tử vong|qua đời|thiệt mạng|tai nạn|thương vong|tin khẩn|cảnh báo|khẩn cấp|giá cổ phiếu|bằng chứng|con số|chính xác|tỉ lệ|tỷ lệ|ngân hàng|thảm họa|động đất|lũ lụt)/iu.test(script);
 const words=stripHumanMarkup(script,false).match(/[\p{L}\p{M}]+/gu)||[];
 const allowed=!unit.quote&&!unit.exclaim&&!unit.question&&!protectedFacts&&
  !['solemn','urgent','insistent'].includes(mood)&&words.length>=11&&
  explicit===0&&!/\d/u.test(script);
 if(allowed&&mode!=='broadcast'&&mode!=='off'){
  // Stable per passage: replaying the same script never changes the words.
  const h=stableHumanHash(script+'|'+index+'|'+mode);
  const targets={light:[18,7],radio:[40,24],interview:[54,34]};
  const [baseFill,baseRepeat]=targets[mode]||[0,0];
  const fillerRate=Math.max(0,Math.min(100,baseFill*(tuning?.autoFillerRatePercent??100)/100));
  const repeatRate=Math.max(0,Math.min(100,baseRepeat*(tuning?.autoRepeatRatePercent??100)/100));
  const fillerEligible=h%100<fillerRate;
  const repeatEligible=Math.floor(h/101)%100<repeatRate;
  // Repeat only a discourse-opening, short, correctly pronounced Vietnamese phrase.
  if(repeatEligible){
   const start=spoken.match(/^\s*(?:dạ|vâng|thì|nhưng|và|chúng ta|chúng tôi|tôi|theo đó|hôm nay|điều này|nói chung|bởi vậy|có thể)(?=\s|[,;:])/iu);
   if(start){
    const term=start[0].trim();
    const lower=term[0].toLocaleLowerCase('vi')+term.slice(1);
    spoken=spoken.replace(start[0],'⟬⟬'+term+'⟭⟭ ⟦⟦'+lower+'⟧⟧');
    changes.push('soft re-read');
   }
  }
  if(fillerEligible){
   const filler=(['ờ','ừm','à'])[(h>>>7)%3];
   // Prefer a phrase boundary, rather than inserting inside a name or number.
   const comma=spoken.search(/[,;:]\s+(?=[\p{L}\p{M}])/u);
   if(comma>12&&comma<Math.min(spoken.length-15,140)){
    const mark=spoken.slice(comma).match(/^[,;:]\s+/u);
    const c=spoken.slice(0,comma+mark[0].length);
    const after=spoken.slice(comma+mark[0].length);
    const next=(after.match(/^([\p{L}\p{M}]+)/u)||[])[1]||'';
    // Never introduce an "ờ" directly before English, acronyms, or names.
    if(next&&classifySpeechWord(next)==='vi'&&!/^[A-Z]{2,}$/.test(next)){
     spoken=c+'⟪⟪'+filler+'⟫⟫ '+after;
     changes.push('soft filler');
    }
   }
   // In particular, never inject an unexpected filler at the start of
   // a sentence. Explicit {{filler:...}} markup remains supported.
  }
 }
 // Preserve text content in captions; all injections stay only in the speech feed.
 return {spoken:spoken.replace(/\s{2,}/gu,' ').trim(),changes,explicit,
   mode,hasFiller:changes.some(x=>x==='soft filler'||/manual/.test(x)),
   hasRestart:changes.includes('soft re-read')};
}
function humanProsodyTuning(unit,output,phraseIndex,mode){
 const changes=output.changes||[];
 if(mode==='off'||!changes.length&&mode==='broadcast')return {tempoFactor:1,level:1,pitchSemitones:0,extraPause:0};
 const mood=detectSpeechMood(unit.spoken,unit,'natural');
 const hash=stableHumanHash(unit.spoken+'|'+phraseIndex);
 // Tiny sentence-to-paragraph variation, with sentence-level (not tonal) pitch.
 const wobble=((hash%7)-3)*.003;
 const amount=mode==='interview'?1.0:mode==='radio'?.7:mode==='light'?.4:.17;
 const t=1+wobble*amount+(mood==='joyful'?.008:mood==='solemn'?-.006:0);
 return {tempoFactor:t,level:1+(((hash>>>5)%5)-2)*.004*amount,
   pitchSemitones:(((hash>>>9)%5)-2)*.013*amount,
   extraPause:(output.hasFiller||output.hasRestart)?.06:0};
}
function updateHumanPreview(){
 const el=$('human-preview');if(!el)return;
 const mode=$('human-mode').value;
 const raw=$('text').value.trim().slice(0,1200);
 if(!raw){el.textContent='Add a script to preview natural speech details.';return;}
 const sample=parseBroadcastScript(raw,280).slice(0,4);
 let modifications=0;
 const lines=sample.map((unit,i)=>{
  const h=humanizeSpeech(unit,i,mode,readStudioTuning());
  modifications+=h.changes.length;
  const label=h.changes.length?' · '+h.changes.join(' / '):' · exact wording';
   return (i+1)+'. '+(unit.quote?'Quoted speech':detectSpeechMood(unit.spoken,unit,'natural'))+label+'\n   '+h.spoken.replace(/⟦⟦([^⟧]+)⟧⟧/gu,'↺ $1').replace(/⟪⟪([^⟫]+)⟫⟫/gu,'$1').slice(0,125);
 });
 el.textContent='HUMAN SPEECH PLAN · '+mode.toUpperCase()+' · '+modifications+' details in '+sample.length+' preview passages\n'+lines.join('\n');
}

// V5.10: light-weight, deterministic prosody planning on-device.
// Research: JIPA (Southern Vietnamese stress and phrasal prominence), JASA
// (clear-speech rate), studies of emotional speech and breath-group resetting.
const PROSODY_KEY='globaltv-prosody-style-v55';
const PROSODY_STYLES=new Set(['natural','expressive','restrained','story','documentary','poetry','off']);
const PROSODY_FOCUS_PATTERNS=[
 /(?<![\p{L}\p{M}])(?:đặc biệt|quan trọng|lần đầu tiên|chưa từng|không thể|ngay lập tức|tin khẩn|cần lưu ý|đáng chú ý|chắc chắn|thật sự|duy nhất|hoàn toàn|chính thức)(?![\p{L}\p{M}])/giu
];
function detectSpeechMood(original,unit,style='natural'){
 if(style==='off')return 'neutral';
 const t=String(original||'').toLocaleLowerCase('vi').normalize('NFC');
 if(/(?:đừng.{0,24}nữa|đã bảo|đã nói|bao nhiêu lần|nhắc lại lần nữa|đừng có)/iu.test(t))return 'insistent';
 if(/(?:qua đời|thiệt mạng|tử vong|tưởng niệm|chia buồn|thảm kịch|đau buồn|mất mát|tang lễ)/iu.test(t))return 'solemn';
 if(/(?:tin khẩn|khẩn cấp|cảnh báo|sơ tán|nguy hiểm)/iu.test(t))return 'urgent';
 if(/(?:tuyệt vời|hay quá|hoan hô|chúc mừng|hạnh phúc|vui quá|thật tuyệt|xuất sắc|thành công tốt đẹp)/iu.test(t))return 'joyful';
 if((style==='story'||style==='poetry')&&/(?:bỗng|đột nhiên|bất ngờ|bất chợt|xuất hiện|mở toang)/iu.test(t))return 'reveal';
 if((style==='story'||style==='poetry')&&/(?:khẽ|thì thầm|im lặng|yên lặng|bóng tối|đêm khuya|rón rén)/iu.test(t))return 'suspense';
 if((style==='story'||style==='poetry')&&/(?:dịu dàng|bình yên|êm đềm|nâng niu|nhẹ nhàng)/iu.test(t))return 'tender';
 if(unit.question)return 'question';
 if(unit.exclaim)return 'emphatic';
 if(unit.quote)return 'quote';
 return 'neutral';
}
function prosodyPlanFor(unit,index=0,style='natural'){
 const mood=detectSpeechMood(unit.spoken,unit,style),strength=style==='expressive'?1.55:style==='story'?1.35:style==='poetry'?.87:style==='documentary'?.75:style==='restrained'?.48:1;
 const m={neutral:{tempo:1,pitch:.02,level:1},quote:{tempo:.97,pitch:-.04,level:.99},
  joyful:{tempo:1.07,pitch:.22,level:1.04},reveal:{tempo:1.035,pitch:.09,level:1.05},
  suspense:{tempo:.925,pitch:-.10,level:.95},tender:{tempo:.955,pitch:-.04,level:.97},emphatic:{tempo:1.015,pitch:.07,level:1.025},
  solemn:{tempo:.925,pitch:-.16,level:.96},insistent:{tempo:.92,pitch:-.13,level:.96},
  urgent:{tempo:1.025,pitch:.08,level:1.025},question:{tempo:.995,pitch:.10,level:1}}[mood];
 if(style==='off')return {mood:'neutral',style:'off',tempoFactor:1,pitchSemitones:0,level:1,breathGroup:0};
 // A very small register decline across successive paragraphs in a paragraph;
 // the count resets after a real paragraph break. No lexical tone flattening.
 const breathGroup=Math.max(0,Math.min(4,index));
 const pitch=Math.max(-.30,Math.min(.30,m.pitch*strength-(breathGroup*.012)*strength));
 return {mood,style,tempoFactor:Math.max(.86,Math.min(1.12,(1+(m.tempo-1)*strength)*(style==='poetry'?.95:style==='story'?.974:style==='documentary'?.988:1))),
  pitchSemitones:pitch,level:Math.max(.91,Math.min(1.09,1+(m.level-1)*strength)),breathGroup};
}
function pronunciationWithFocus(text,rules,style='natural'){
 const original=String(text||'');
 const spans=[];let cleaned='',cursor=0;
 const manual=/(?:\[\[([^\[\]\n]+)\]\]|\*\*([^*\n]+)\*\*|⟦⟦([^⟧\n]+)⟧⟧|⟬⟬([^⟭\n]+)⟭⟭|⟪⟪([^⟫\n]+)⟫⟫)/gu;
 for(const m of original.matchAll(manual)){
  cleaned+=original.slice(cursor,m.index);
  const focus=m[1]??m[2]??m[3]??m[4]??m[5];const start=cleaned.length;
  cleaned+=focus;spans.push({start,end:start+focus.length,kind:m[3]!==undefined?'repeat-clear':m[4]!==undefined?'repeat-first':m[5]!==undefined?'filler':'focus',level:'manual'});
  cursor=m.index+m[0].length;
 }
 cleaned+=original.slice(cursor);
 // Titlecase is a name cue, not proof. Exclude common Vietnamese
 // sentence starters to avoid an intrusive pause at every capitalized clause.
 const ordinaryStarters=new Set('xin kính hôm một đây dạ vâng ông bà chúng tôi bạn quý thưa sau cảm phóng chương bản tin mời thật nếu vì theo trong và nhưng hiện tại như đến chúng mình có các đã đang sẽ với không khi làm cho được lúc rồi vậy hôm nay chào'.split(' '));
 const titleToken=/(?<![\p{L}\p{M}])[\p{Lu}][\p{Ll}\p{M}]{1,}(?![\p{L}\p{M}])/gu;
 const names=[];
 for(const m of cleaned.matchAll(titleToken)){
  if(names.length>=60)break;
  const value=m[0].toLocaleLowerCase('vi');
  if(ordinaryStarters.has(value))continue;
  names.push({start:m.index,end:m.index+m[0].length,kind:'proper',level:'auto'});
 }
 // Coherent multiword names get ONE lead-in pause instead of stuttering
 // between each word of "Nguyễn Thị Minh" or "Marie Curie".
 const groups=[];
 for(const n of names){
  const prior=groups[groups.length-1];
  if(prior&&/^[ -]$/u.test(cleaned.slice(prior.end,n.start)))prior.end=n.end;
  else groups.push({...n});
 }
 for(const name of groups){
  if(!spans.some(s=>name.start<s.end&&name.end>s.start))spans.push(name);
 }
 // Auto emphasis is conservative; max two key phrases per paragraph, never
 // overlapping manual marks. Do not introduce semantic assumptions into quotes.
 if(style!=='off'){
  let auto=0;
  for(const rx of PROSODY_FOCUS_PATTERNS){
   for(const m of cleaned.matchAll(rx)){
    const start=m.index,end=start+m[0].length;
    if(spans.some(x=>start<x.end&&end>x.start))continue;
    spans.push({start,end,kind:'focus',level:'auto'});
    if(++auto>=2)break;
   }
   if(auto>=2)break;
  }
 }
 if(!spans.length){const r=pronunciationInfo(cleaned,rules);return {...r,original:cleaned,focusCount:0};}
 const boundaries=[0,cleaned.length,...spans.flatMap(s=>[s.start,s.end])].sort((a,b)=>a-b);
 const cuts=[...new Set(boundaries)],marks=[];
 let spoken='',english=0,foreign=0,abbreviations=0,custom=0;
 for(let i=1;i<cuts.length;i++){
  const a=cuts[i-1],b=cuts[i];if(b===a)continue;
  const part=pronunciationInfo(cleaned.slice(a,b),rules),offset=spoken.length;
  spoken+=part.spoken;english+=part.english;foreign+=part.foreign||0;abbreviations+=part.abbreviations;custom+=part.custom;
  for(const mark of part.marks)marks.push({...mark,start:offset+mark.start,end:offset+mark.end});
  for(const s of spans){if(s.start<=a&&s.end>=b)marks.push({start:offset,end:offset+part.spoken.length,kind:s.kind||'focus',level:s.level});}
 }
 return {spoken,english,foreign,abbreviations,custom,marks,original:cleaned,focusCount:spans.filter(s=>s.kind==='focus').length,properCount:spans.filter(s=>s.kind==='proper').length};
}
function displayScriptText(text){return stripHumanMarkup(String(text||''),false).replace(/\[\[([^\[\]\n]+)\]\]/gu,'$1').replace(/\*\*([^*\n]+)\*\*/gu,'$1').replace(/[ 	]{2,}/gu,' ');}
function updateProsodyPlan(){
 const element=$('prosody-plan');if(!element)return;
 const style=$('prosody-mode').value,raw=$('text').value.trim().slice(0,1200);
 if(!raw){element.textContent='Add a script to preview reading cues.';return;}
 const units=parseBroadcastScript(raw,280).slice(0,5);
 const moods={neutral:'Neutral broadcast',joyful:'Bright / happy',solemn:'Solemn / serious',insistent:'Insistent / measured',urgent:'Urgent / alert',question:'Question / inquisitive',emphatic:'Exclamation / emphatic',suspense:'Suspense / quiet',reveal:'Surprise / reveal',tender:'Tender / calm',quote:'Quoted speaker'};
 let phraseIndex=0;const lines=units.map((u,i)=>{
  if(i===0||u.paragraph!==units[i-1].paragraph)phraseIndex=0;
  const p=prosodyPlanFor(u,phraseIndex++,style),explicit=(u.spoken.match(/\[\[|\*\*/g)||[]).length;
  return (i+1)+'. '+moods[p.mood]+' · '+(p.tempoFactor*100).toFixed(0)+'% rhythm'+(explicit?' · manually emphasized':'')+'\n   '+displayScriptText(u.visible).slice(0,88);
 });
 element.textContent='READING PLAN · '+(style==='off'?'No automatic expression':style==='natural'?'Natural Newsreader':style==='expressive'?'Expressive Storytelling':'Restrained News')+'\n'+lines.join('\n');
}
const FILES=['ort.min.js','ort-wasm-simd.wasm','ort-wasm.wasm','vietnamese_g2p.js','text_encoder.onnx','duration_predictor.onnx','flow.onnx','decoder.onnx','tts_config.json'];
const BASE_ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.0/dist/';
const PROXIED_MODEL_FILES=new Set(['text_encoder.onnx','duration_predictor.onnx','flow.onnx','decoder.onnx','tts_config.json']);
let embeddedModelPromise=null,embeddedModelManifest=null;
const embeddedModelFiles=new Map();
let ttsToken=0,aiReady=false,aiLoading=false,aiModels={},aiConfig=null,dbPromise=null,audioURL=null,wasmObjectURLs=[];
// Legacy compatibility engine also reuses the large, all-zero encoder inputs.
let legacyBertZeros=new Float32Array(0),legacyJaZeros=new Float32Array(0);
function legacyZeroTensor(width,n,which){
 const needed=width*n;
 let pool=which==='bert'?legacyBertZeros:legacyJaZeros;
 if(pool.length<needed){
  pool=new Float32Array(Math.max(needed,Math.min(width*800,Math.max(width*64,pool.length*2))));
  if(which==='bert')legacyBertZeros=pool;else legacyJaZeros=pool;
 }
 return new ort.Tensor('float32',pool.subarray(0,needed),[1,width,n]);
}

let rawAIAudio=null, finalAIAudio=null, aiSampleRate=24000, latestAudioStats=null;
const ENGLISH_PREVIEW_SCRIPT='Good evening. This is Global TV, with today’s headlines and the stories shaping our community.';
const DEFAULT_ENGLISH_SCRIPT='Good evening. This is Global TV. We bring you today’s headlines and the stories shaping our community.';
const DEFAULT_VIETNAMESE_SCRIPT='Kính chào quý vị khán giả. Đây là Global TV. Chúng tôi xin gửi đến quý vị lời chào trân trọng và lời chúc một ngày thật tốt lành.';
const ENGLISH_VOICE_LABELS=Object.freeze({af_heart:'Heart · American female',af_bella:'Bella · American female',af_nicole:'Nicole · American female',am_michael:'Michael · American male',am_fenrir:'Fenrir · American male',bf_emma:'Emma · British female',bm_fable:'Fable · British male'});
let voiceLanguage='en',englishReady=false,lastGeneratedLanguage='vi',lastEnglishVoice='af_heart',lastEnglishSpeed=1;
function show(message,tone=''){const x=$('notice');x.textContent=message;x.className='notice '+tone;}
function engine(message,tone=''){ $('engine-label').textContent=message;$('engine-dot').className='dot '+tone; }
let textSaveTimer=null,previewUpdateTimer=null;
function persistDraft(){try{localStorage.setItem('globaltv-android-text',$('text').value)}catch(e){}}
function count(){
 const v=$('text').value;
 $('char-count').textContent=v.length.toLocaleString('en-US')+' characters';
 clearTimeout(textSaveTimer);textSaveTimer=setTimeout(persistDraft,450);
}
function updateScriptPreviews(){updatePronunciationPreview();updateProsodyPlan();updateHumanPreview();}
function scheduleScriptPreviews(){
 clearTimeout(previewUpdateTimer);
 previewUpdateTimer=setTimeout(updateScriptPreviews,180);
}

function parseBroadcastScriptCore(text,max=210,firstMax=max){
 // Preserve dotted acronyms and titles so their periods never create pauses.
 const input=String(text||'').normalize('NFC').replace(/\r/g,'').replace(/\b(?:(?:[A-Za-z]\.){2,}|(?:Mr|Mrs|Ms|Dr|Prof|Jr|Sr)\.)/gi,t=>t.replace(/\./g,'\uE000'));
 const parts=[];
 let buf='',quoted=false,quoteStarts=false,quoteEnds=false,stack=[],paragraphNumber=0;
 const openers=new Set(['“','«','„','‘']);
 const closers=new Set(['”','»','’']);
 function isQuote(ch,i){
  if(ch==='\u0022')return 'toggle';
  // Do not mistake English contractions and possessives for spoken quotations.
  if(ch==="'"||ch==='’'){
   if(/[\p{L}\p{N}]/u.test(input[i-1]||'')&&/[\p{L}\p{N}]/u.test(input[i+1]||''))return null;
   if(ch==="'")return 'toggle';
  }
  if(openers.has(ch))return 'open';
  if(closers.has(ch))return 'close';
  return null;
 }
 function speechOnly(visible){
  return visible.replace(/\uE000/g,'.').replace(/[“”«»„"]/g,'')
   .replace(/(?<![\p{L}\p{N}])['‘’]|['‘’](?![\p{L}\p{N}])/gu,'').trim();
 }
 function push(){
  const visible=buf.replace(/\uE000/g,'.').trim(),spoken=speechOnly(buf);
  if(spoken&&/[\p{L}\p{N}]/u.test(spoken)){
   const tail=spoken.match(/[.!?…]+\s*$/u)?.[0]||'';
   parts.push({visible,spoken,paragraph:paragraphNumber,quote:quoted,quoteStart:quoteStarts,quoteEnd:quoteEnds,
    exclaim:tail.includes('!'),question:tail.includes('?'),ending:!!tail});
  }else if(visible&&parts.length){
   // Attach closing punctuation to the prior caption, not a silent AI job.
   const prior=parts[parts.length-1];prior.visible+=visible;
   if(/[!?…]/u.test(visible)){prior.exclaim||=visible.includes('!');prior.question||=visible.includes('?');prior.ending=true;}
  }
  buf='';quoteStarts=false;quoteEnds=false;
 }
 for(let i=0;i<input.length;i++){
  const ch=input[i],action=isQuote(ch,i);
  if(action){
   const isClose=action==='close'||(action==='toggle'&&stack[stack.length-1]===ch);
   if(isClose){
    buf+=ch;quoteEnds=true;
    if(stack.length)stack.pop();
    quoted=stack.length>0;
   }else{
    stack.push(ch);quoted=true;quoteStarts=true;buf+=ch;
   }
   continue;
  }
  if(ch==='\n'){buf+=' ';paragraphNumber++;continue;}
  buf+=ch;
  if(/[.!?…]/u.test(ch)){
   const next=input[i+1]||'';
   // Decimal points, contractions, abbreviations and ellipses are not breaks.
   if(ch==='.'&&/\d/u.test(input[i-1]||'')&&/\d/u.test(next))continue;
   if(/[.!?…]/u.test(next))continue;
   if(next&&isQuote(next,i+1))continue;
   if(!next||/\s/u.test(next)||/\p{Lu}/u.test(next))push();
  }
 }
 push();
 // Segment boundaries are punctuation-only. Do not introduce a character,
 // word, quote, newline, or memory-cap split here; punctuation processing below
 // owns every actual synthesis boundary.
 return parts;
}

// V5.10: punctuation is a structural *instruction*. It never belongs to a
// generated word or to the Vietnamese phoneme model. Each clause is streamed
// as soon as available, with an explicit following pause in the WAV.
function parseBroadcastScript(text,max=210,firstMax=max){
 const bases=parseBroadcastScriptCore(text,max,firstMax),out=[];
 for(const base of bases){
  const t=base.spoken;
  const protection=[];
  for(const m of t.matchAll(/\{\{[^{}\n]{1,90}\}\}|\[\[[^\]\n]{1,90}\]\]|(?:[A-Za-z]\.){2,}|(?:Dr|Mr|Mrs|Ms|Prof|Jr|Sr)\./gu)){
   protection.push([m.index,m.index+m[0].length]);
  }
  const protectedIndex=i=>protection.some(r=>i>=r[0]&&i<r[1]);
  const quotedPrefix=(base.visible.match(/^[“«„‘"']+/u)||[])[0]||'';
  const quotedSuffix=(base.visible.match(/[”»’"']+$/u)||[])[0]||'';
  const displayChars=[...base.visible].map((ch,index)=>({ch,index})).filter(x=>!/[“”«»„"]/u.test(x.ch));
  const displayText=displayChars.map(x=>x.ch).join('').trim();
  const visibleRange=(a,b)=>{
   const from=Math.max(0,displayText.indexOf(t.slice(a,b).trim()));
   const first=displayChars[from]?.index??0,lastText=t.slice(a,b).trim();
   const last=from+lastText.length-1;
   let left=first,right=displayChars[last]?.index+1||base.visible.length;
   while(left>0&&/[“«„‘"']/u.test(base.visible[left-1]))left--;
   if(b>=t.length)while(right<base.visible.length&&/[”»’"']/u.test(base.visible[right]))right++;
   return base.visible.slice(left,right).trim();
  };
  const staged=[];let start=0,parens=0,nextParenthetical=false;
  function emit(end,through,kind){
   const speech=t.slice(start,end).trim(),visible=visibleRange(start,through);
   if(/[\p{L}\p{N}]/u.test(speech)){
    staged.push({...base,spoken:speech,visible:visible,punctuation:kind,
       exclaim:kind==='exclaim',question:kind==='question',ending:kind!=='none',
       parenthetical:parens>0||nextParenthetical,quoteStart:false,quoteEnd:false});
   }else if(staged.length){
    staged[staged.length-1].visible+=t.slice(start,through);
    if(kind!=='none')staged[staged.length-1].punctuation=kind;
   }
   start=through;nextParenthetical=false;
  }
  for(let i=0;i<t.length;i++){
   if(protectedIndex(i))continue;
   const ch=t[i],before=t[i-1]||'',after=t[i+1]||'';
   if(ch==='('||ch==='（'){
    emit(i,i+1,'parenOpen');parens++;nextParenthetical=true;continue;
   }
   if(ch===')'||ch==='）'){
    emit(i,i+1,'parenClose');parens=Math.max(0,parens-1);continue;
   }
   let end=i+1,kind=null;
   if(ch==='!'||ch==='！'||ch==='?'||ch==='？'){
    while(end<t.length&&/[!?！？]/u.test(t[end]))end++;
    const seq=t.slice(i,end);kind=/[?？]/u.test(seq)?'question':'exclaim';
    if(/[!！]/u.test(seq))kind='exclaim';
   }else if(ch==='…'||(ch==='.'&&t.slice(i,i+3)==='...')){
    if(ch==='.')end=i+3;while(t[end]==='…'||t[end]==='.')end++;
    kind='ellipsis';
   }else if(ch==='.'||ch==='。'){
    if(/\d/u.test(before)&&/\d/u.test(after))continue;
    if(ch==='.'&&/[\p{L}]/u.test(before)&&/[\p{L}]/u.test(after))continue;
    kind='period';
   }else if(ch===','||ch==='，'){
    if(/\d/u.test(before)&&/\d/u.test(after))continue;
    kind='comma';
   }else if(ch===';'||ch==='；')kind='semicolon';
   else if(ch===':'||ch==='：'){
    if(/\d/u.test(before)&&/\d/u.test(after))continue;
    kind='colon';
   }else if(ch==='—'||ch==='–')kind='dash';
   else if(ch==='-'&&/\s/u.test(before)&&/\s/u.test(after))kind='dash';
   if(kind){emit(i,end,kind);i=end-1;}
  }
  if(start<t.length)emit(t.length,t.length,'none');
  if(!staged.length)continue;
  // Preserve the original quote characters for captions, but never feed
  // them into the phonemizer. The final clause retains quote-end delivery.
  staged[0].quoteStart=!!base.quoteStart;
  staged[staged.length-1].quoteEnd=!!base.quoteEnd;
  if(base.exclaim){const tail=staged[staged.length-1];if(tail.punctuation==='none'){tail.punctuation='exclaim';tail.exclaim=true;tail.ending=true;}}
  if(base.question){const tail=staged[staged.length-1];if(tail.punctuation==='none'){tail.punctuation='question';tail.question=true;tail.ending=true;}}
  if(base.ending){const tail=staged[staged.length-1];tail.ending=true;if(tail.punctuation==='none')tail.punctuation='period';}
  out.push(...staged);
 }
 return out;
}


// V5.37: punctuation-aware offline synthesis. Each comma, period, question mark,
// and exclamation mark completes a neural chunk. Quotation marks,
// semicolons, colons, and parenthetical cues stay within that chunk. Numeric
// punctuation and dotted abbreviations are protected by parseBroadcastScript.
// Exception: a very long unpunctuated phrase must still be split for the
// neural model's 800-phoneme input/memory limit.
function planPunctuationChunks(clauses,maxChars=144,firstChars=maxChars,adaptations=null,tuning={}){
 const out=[];let group=[],groupLength=0,currentParagraph=null;
 const spokenCost=new Map(clauses.map((clause,i)=>[clause,adaptations?.[i]?.spoken.length||clause.spoken.length]));
 const completesSentence=new Set([...(tuning?.hardCommaBoundary===false?[]:['comma']),'period','question','exclaim','ellipsis']);
 function flush(){
  if(!group.length)return;
  const last=group[group.length-1];
  out.push({paragraph:last.paragraph,clauses:group.slice(),
   visible:group.map(u=>u.visible).join(' ').replace(/\s+([,;:.!?…])/gu,'$1'),
   quote:group.some(u=>u.quote),quoteStart:!!group[0].quoteStart,
   quoteEnd:!!last.quoteEnd,ending:!!last.ending,
   exclaim:!!last.exclaim,question:!!last.question,punctuation:last.punctuation||'none'});
  group=[];groupLength=0;
 }
 for(const c of clauses){
  let limit=out.length===0?firstChars:maxChars;
  const len=spokenCost.get(c)+(group.length?1:0);
  const separate=group.length&&(c.paragraph!==currentParagraph||c.quoteStart||
   (group[group.length-1].quote&&!c.quote)||
   (groupLength+len>limit&&(groupLength>=28||groupLength+len>maxChars)));
  if(separate){flush();limit=out.length===0?firstChars:maxChars;}
  currentParagraph=c.paragraph;group.push(c);groupLength+=spokenCost.get(c)+1;
  if(completesSentence.has(c.punctuation)||c.quoteEnd||
    (c.punctuation==='comma'&&groupLength>=Math.max(28,Math.floor(limit*(out.length===0?.60:.82))))||groupLength>=limit)flush();
 }
 flush();
 let activeParagraph=null,periodOrdinal=0;
 for(let i=0;i<out.length;i++){
  const current=out[i],next=out[i+1];
  if(activeParagraph!==current.paragraph){activeParagraph=current.paragraph;periodOrdinal=0;}
  current.paragraphBreakLines=next?Math.max(0,next.paragraph-current.paragraph):0;
  current.periodAfterBreakCount=current.punctuation==='period'?++periodOrdinal:0;
 }
 return out;
}

// A speech-only punctuation chunk keeps punctuation maps and pronunciation timing.
// Each clause was normalized independently so proper nouns and quotation
// rules still apply, but the neural model sees one complete punctuation chunk.
function assembleParagraphSpeech(plan,clauses,adaptations,delivery){
 const result={segments:[],spoken:[],delivery:[],paragraphs:[],focusCount:0,
  adaptedEnglish:0,adaptedAbbr:0};
 const lookup=new Map(clauses.map((c,i)=>[c,i]));
 for(const part of plan){
  let speech='',marks=[],breaks=[],expression=[];
  for(let j=0;j<part.clauses.length;j++){
   const clause=part.clauses[j],i=lookup.get(clause),adapt=adaptations[i],cue=delivery[i];
   const untrimmed=sanitizeG2PInput(adapt.spoken);
   const leading=(untrimmed.match(/^\s*/u)||[''])[0].length;
   const phrase=untrimmed.trim();
   if(!phrase)continue;
   if(speech){speech+=' ';}
   const offset=speech.length;
   speech+=phrase;
   for(const mark of adapt.marks||[]){
    marks.push({...mark,start:Math.max(0,mark.start-leading)+offset,
      end:Math.max(0,Math.min(phrase.length,mark.end-leading))+offset});
   }
   result.focusCount+=adapt.focusCount||0;
   result.adaptedEnglish+=adapt.english||0;
   result.adaptedAbbr+=adapt.abbreviations||0;
   if(j<part.clauses.length-1){
     breaks.push({at:speech.length,kind:clause.punctuation||'none',quote:clause.quoteEnd||false});
   }
   expression.push(cue);
  }
  if(!speech)continue;
  const finalCue=expression[expression.length-1]||{};
  const moods=expression.filter(c=>c.mood&&c.mood!=='neutral');
  const expressive=moods.length?moods[Math.floor(moods.length/2)]:finalCue;
  const cue={...finalCue,
   // Maintain a coherent emotional register for the entire acoustic paragraph.
   mood:expressive.mood||finalCue.mood,
   // Quoted speech uses a mild lower vocal register; keep pitch shifts
   // well below one semitone to avoid altering Vietnamese lexical tones.
   pitchSemitones:finalCue.pauses?.naturalRhythm&&['natural','restrained','documentary','off'].includes(finalCue.style)?0:Math.max(-.40,Math.min(.32,
      expression.reduce((n,c)=>n+Number(c.pitchSemitones||0),0)/Math.max(1,expression.length)
      -(part.clauses.every(c=>c.quote)?.18:0))),
   tempoFactor:Math.max(.86,Math.min(1.08,
      expression.reduce((n,c)=>n+Number(c.tempoFactor||1),0)/Math.max(1,expression.length)
      *(part.clauses.every(c=>c.quote)?.965:1))),
   quoteStart:!!part.quoteStart,quoteEnd:!!part.quoteEnd,
   exclaim:!!part.exclaim,question:!!part.question,
   punctuation:part.punctuation,ending:['period','question','exclaim','ellipsis'].includes(part.punctuation)||!!part.quoteEnd,breaks,marks,
   // Applied in both worker and fallback DSP, and saved directly in WAV.
   paragraphBreakLines:part.paragraphBreakLines||0,
   periodAfterBreakCount:part.periodAfterBreakCount||0,
   // Vocal-color changes at chunk boundaries while preserving Vietnamese tones.
   quote:part.clauses.every(c=>!!c.quote)};
  result.segments.push(part.visible);
  result.spoken.push(speech);
  result.delivery.push(cue);
  result.paragraphs.push(part.paragraph);
 }
 return result;
}

// Number/symbol normalization is speech-only; displayed script stays literal.
// This prevents 50% or 09:30 from reaching the model as punctuation.
function normalizeSpeechSymbols(text,rules=[]){return GlobalTVNumbers.normalize(text,rules);}
// Immutable-length masking preserves calculated pronunciation/word offsets.
// Crucially NO punctuation symbols, emoji, or music symbols reach G2P.
function sanitizeG2PInput(text){
 return String(text||'').replace(/[^\p{L}\p{M}\p{N}\s]/gu,c=>' '.repeat(c.length));
}

function chunkText(text,max=210){return parseBroadcastScript(text,max).map(x=>x.visible);}
function stopEverything(){
 if(activeGeneration&&usingBackgroundWorker&&workerRunAwait){try{aiWorker.postMessage({type:'cancel',id:workerRunAwait.id})}catch(_){}}
 if(activeGeneration&&englishWorker&&englishRunAwait){try{englishWorker.postMessage({type:'cancel',id:englishRunAwait.id})}catch(_){}}
 if(activeGeneration&&voiceLanguage==='en'&&englishInitAwait&&!englishRunAwait){
  const pending=englishInitAwait;englishInitAwait=null;pending.reject(Error('Cancelled'));destroyEnglishWorker();
 }
 ttsToken++;
 stopRecordingSession();
 try{$('audio').pause()}catch(_){ }
 $('wave').classList.remove('active');
}
function progress(message,percent){$('ai-progress').classList.remove('hidden');$('ai-fill').style.width=Math.min(100,Math.max(0,percent))+'%';$('ai-progress-text').textContent=message;}
// V4.5: Android file:// origins frequently reject IndexedDB; never block AI on it.
// Preferred: persistent IndexedDB. Safe fallback: session-only in-memory Blobs.
let modelStorage='checking', storageError='', storageProbePromise=null;
const sessionModelFiles=new Map();
function storageMessage(){
 const el=$('ai-storage-mode');if(!el)return;
 if(modelStorage==='ram'){
  el.className='storage-status ram';
  el.textContent='SESSION MEMORY MODE · Browser storage is blocked ('+storageError+'). Vietnamese AI can still work without IndexedDB. '+(hasEmbeddedModel()?'The bundled model will be restored locally each time this file opens.':'Keep this tab open; the model will not survive closing or reloading this page.');
  $('ai-help').textContent=hasEmbeddedModel()?'Chrome cannot save model files persistently in this file view, so the embedded bundle is restored into temporary memory for this session.':'Chrome cannot save model files persistently in this file view. Model data will be kept in temporary memory; for reliable saved models, host the PWA on HTTPS.';
 } else if(modelStorage==='persistent') {
  el.className='storage-status ok';
  el.textContent='BROWSER STORAGE AVAILABLE · Model files can be saved and reused from this Chrome website/origin.';
 } else {
  el.className='storage-status';el.textContent='Checking browser storage…';
 }
}
function setSessionMemory(error){
 modelStorage='ram';storageError=String(error?.message||error||'storage unavailable').slice(0,160);
 storageMessage();
}
function openDB(){
 if(!('indexedDB' in window))return Promise.reject(new Error('IndexedDB not supported'));
 return new Promise((resolve,reject)=>{
  let req,done=false;const finish=(error,database)=>{
   if(done){if(database)try{database.close()}catch(_){};return;}
   done=true;clearTimeout(timer);if(error)reject(error);else resolve(database);
  };
  const timer=setTimeout(()=>finish(new Error('IndexedDB open timed out')),6000);
  try{req=indexedDB.open('globaltv-mobile-vtts-v4',1)}catch(e){finish(e);return;}
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('files'))req.result.createObjectStore('files')};
  req.onerror=()=>finish(req.error||new Error('IndexedDB open failed'));
  req.onblocked=()=>finish(new Error('IndexedDB upgrade blocked by another tab'));
  req.onsuccess=()=>finish(null,req.result);
 });
}
function db(){if(!dbPromise)dbPromise=openDB().catch(e=>{dbPromise=null;throw e});return dbPromise}
async function dbOperation(method,name,blob){
 const database=await db();
 return await new Promise((resolve,reject)=>{
  let tx;
  try{
   tx=database.transaction('files',method==='get'?'readonly':'readwrite');
   const os=tx.objectStore('files');
   let request;
   if(method==='get')request=os.get(name);
   else if(method==='put')request=os.put(blob,name);
   else request=os.clear();
   if(method==='get')request.onsuccess=()=>resolve(request.result||null);
   else tx.oncomplete=()=>resolve(null);
   tx.onerror=()=>reject(tx.error||new Error('IndexedDB transaction error'));
   tx.onabort=()=>reject(tx.error||new Error('IndexedDB transaction aborted'));
   if(method==='get')request.onerror=()=>reject(request.error||new Error('IndexedDB read error'));
  }catch(e){reject(e)}
 });
}
async function checkStorage(){
 if(modelStorage!=='checking')return modelStorage;
 if(storageProbePromise)return storageProbePromise;
 storageProbePromise=(async()=>{
  try{
   // A successful open alone is not enough. Test a real writable transaction.
   await dbOperation('put','__probe__',new Blob(['test']));
   modelStorage='persistent';
  }catch(e){setSessionMemory(e)}
  storageMessage();return modelStorage;
 })();
 return storageProbePromise;
}
async function dbGet(name){
 if(sessionModelFiles.has(name))return sessionModelFiles.get(name);
 await checkStorage();
 // If a write failed, earlier successfully saved entries may still be readable.
 if(modelStorage==='ram'&&!dbPromise)return null;
 try{return await dbOperation('get',name)}catch(e){setSessionMemory(e);return sessionModelFiles.get(name)||null}
}
async function dbPut(name,blob){
 await checkStorage();
 if(modelStorage==='persistent'){
  try{await dbOperation('put',name,blob);return}
  catch(e){setSessionMemory(e)}
 }
 sessionModelFiles.set(name,blob);
}
async function dbErase(){
 sessionModelFiles.clear();
 if(modelStorage==='checking')await checkStorage();
 if(dbPromise){try{await dbOperation('clear')}catch(e){setSessionMemory(e)}}
}
async function getBlob(name){
 const val=await dbGet(name);
 return val instanceof Blob?val:(val instanceof ArrayBuffer?new Blob([val]):null);
}
function fileURL(name){if(name==='vietnamese_g2p.js')return './assets/vietnamese_g2p.js';if(PROXIED_MODEL_FILES.has(name))return './api/model/'+encodeURIComponent(name);if(name==='ort.min.js'||name.endsWith('.wasm'))return BASE_ORT+name;throw new Error('Unknown AI asset: '+name);}
function hasEmbeddedModel(){const node=$('globaltv-embedded-model');return !!embeddedModelManifest||!!(node&&node.textContent.trim());}
async function readEmbeddedModelManifest(){
 if(embeddedModelPromise)return embeddedModelPromise;
 embeddedModelPromise=(async()=>{
  const node=$('globaltv-embedded-model');
  if(!node||!node.textContent.trim())return null;
  let manifest;
  try{manifest=JSON.parse(node.textContent)}catch(e){throw new Error('Embedded AI model manifest is invalid: '+e.message)}
  if(manifest?.encoding!=='gzip+base64'||!manifest.files)throw new Error('Embedded AI model bundle is incomplete.');
  embeddedModelManifest=manifest;
  // Remove the large raw-text node after parsing so the browser can reclaim its DOM memory.
  node.remove();
  return manifest;
 })().catch(e=>{embeddedModelPromise=null;throw e});
 return embeddedModelPromise;
}
function decodeEmbeddedBase64(value){
 const chunkSize=1024*1024-(1024*1024)%4;
 const bytes=new Uint8Array(Math.ceil(value.length*3/4));let offset=0;
 for(let i=0;i<value.length;i+=chunkSize){
  const binary=atob(value.slice(i,i+chunkSize));
  for(let j=0;j<binary.length;j++)bytes[offset++]=binary.charCodeAt(j);
 }
 return offset===bytes.length?bytes:bytes.slice(0,offset);
}
async function getEmbeddedBlob(name){
 if(embeddedModelFiles.has(name))return embeddedModelFiles.get(name);
 const manifest=await readEmbeddedModelManifest();
 if(!manifest)return null;
 const record=manifest.files?.[name];
 if(!record?.data)return null;
 const packed=decodeEmbeddedBase64(record.data);
 let blob;
 if(manifest.encoding==='gzip+base64'){
  if(!('DecompressionStream' in window))throw new Error('This browser cannot unpack the embedded model. Use a current Chrome release.');
  const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  blob=await new Response(stream).blob();
 }else blob=new Blob([packed]);
 if(record.bytes&&blob.size!==record.bytes)throw new Error('Embedded '+name+' failed its size check.');
 // Do not keep the multi-megabyte base64 string after this file has been restored.
 delete record.data;
 embeddedModelFiles.set(name,blob);
 return blob;
}
async function hasPack(){if(aiReady)return true;try{for(const f of FILES)if(!(await dbGet(f)))return false;return true;}catch(e){return false;}}
async function checkPack(){const has=await hasPack();$('step-1').classList.toggle('on',has);if(has&&modelStorage!=='ram'){$('ai-help').textContent='The AI model is saved in this browser. Initializing the saved model automatically…';}else if(!has&&hasEmbeddedModel())$('ai-help').textContent='This standalone file contains the AI model. It will be restored locally once, then reused from browser storage when available.';return has;}
async function fetchAndSave(name,callback){const existing=await getBlob(name);if(existing&&existing.size>0){callback(existing.size,existing.size);return existing.size;}
 const embedded=await getEmbeddedBlob(name);
 if(embedded&&embedded.size>0){callback(embedded.size,embedded.size);await dbPut(name,embedded);return embedded.size;}
 let res=null;const isHttp=location.protocol==='http:'||location.protocol==='https:';
 if(name==='vietnamese_g2p.js'){
  if(!isHttp)throw new Error('Vietnamese G2P must be served from the same HTTPS origin as the app.');
  try{res=await fetch('./assets/vietnamese_g2p.js',{cache:'force-cache'});}
  catch(e){throw new Error('Could not load the same-origin /assets/vietnamese_g2p.js file. Include it in the deployment. '+e.message);}
  if(!res.ok)throw new Error('Missing same-origin /assets/vietnamese_g2p.js (HTTP '+res.status+'). Include this file in the deployment.');
 }
 if(!res){const url=fileURL(name),sameOrigin=isHttp&&new URL(url,location.href).origin===location.origin;
  try{res=await fetch(url,{mode:sameOrigin?'same-origin':'cors',redirect:'follow',cache:'force-cache'});}
  catch(e){throw new Error('Download of '+name+' failed'+(PROXIED_MODEL_FILES.has(name)?' through the same-origin model proxy':'')+' (network or CORS). '+e.message);}
 }
 if(!res.ok)throw new Error(PROXIED_MODEL_FILES.has(name)
  ?'Model proxy /api/model/'+name+' returned HTTP '+res.status+'. Deploy the Cloudflare Worker proxy and retry.'
  :'Could not download '+name+': HTTP '+res.status);
 const total=Number(res.headers.get('content-length')||0);let blob;
 if(res.body&&res.body.getReader){const reader=res.body.getReader(),parts=[];let sum=0;while(true){const next=await reader.read();if(next.done)break;parts.push(next.value);sum+=next.value.byteLength;callback(sum,total);}
  blob=new Blob(parts,{type:'application/octet-stream'});
 }else{blob=await res.blob();callback(blob.size,blob.size);}
 if(blob.size<100)throw new Error('The file '+name+' is unusually small. The source URL may be incorrect.');
 await dbPut(name,blob);return blob.size;
}
async function installAI(){
 if(aiReady){show('Vietnamese AI is already initialized. Tap Generate Vietnamese Voice.','good');return;}
 if(aiLoading)return;
 aiLoading=true;$('retry-model').disabled=true;let done=0,success=false;
 try{
  await checkStorage();
  if(modelStorage==='persistent'&&navigator.storage?.estimate){
   try{
    const estimate=await navigator.storage.estimate();
    if(estimate.quota!=null&&estimate.usage!=null&&estimate.quota-estimate.usage<210*1048576)
     setSessionMemory(new Error('Not enough persistent browser storage (under 210 MB free)'));
   }catch(e){/* Storage estimates are not supported in every browser. */}
  }
  if(modelStorage==='persistent'&&navigator.storage?.persist)try{await navigator.storage.persist()}catch(e){}
  for(let i=0;i<FILES.length;i++){
   const name=FILES[i];progress((hasEmbeddedModel()?'Restoring ':'Preparing ')+name+' ('+(i+1)+'/'+FILES.length+')',i/FILES.length*100);
   await fetchAndSave(name,(received,total)=>{
    const action=hasEmbeddedModel()?'Restoring ':'Downloading ';
    progress(action+name+' · '+(received/1048576).toFixed(1)+(total?' / '+(total/1048576).toFixed(1):'')+' MB',100*(i+(total?Math.min(1,received/total):0.25))/FILES.length);
   });
   done++;
  }
  if(!await checkPack())throw new Error('One or more model files are unavailable after download.');
  progress(hasEmbeddedModel()?'Bundled AI model restored · ready to initialize':'AI model downloaded · ready to initialize',100);
  success=true;
  show(modelStorage==='ram'
   ?(hasEmbeddedModel()?'All 9 bundled model files loaded in Session Memory. Initializing Vietnamese AI automatically. Keep this tab open!':'All 9 model files loaded in Session Memory. Initializing Vietnamese AI automatically. Keep this tab open!')
   :(hasEmbeddedModel()?'All 9 bundled model files are restored locally. Initializing Vietnamese AI automatically…':'All 9 model files are available. Initializing Vietnamese AI automatically…'),'good');
 }catch(e){
  console.error(e);
  show((hasEmbeddedModel()?'Bundled AI model restore incomplete':'AI model download incomplete')+' ('+done+'/'+FILES.length+' files): '+e.message+'\nTry using a current Chrome release and keep the screen on.','bad');
 }finally{aiLoading=false;$('retry-model').disabled=false;}
 // Always initialize after download, including on browsers with persistent storage.
 if(success)await initializeAI();
}
async function attachScript(blob){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob);const s=document.createElement('script');s.src=url;s.onload=()=>{URL.revokeObjectURL(url);resolve();};s.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Unable to run the saved script.'));};document.head.appendChild(s);});}
// Voice-over recordings are archived as chunks while the neural worker runs.
// Playback begins only from the completed recording in the audio element.
class ChunkRecordingArchive {
 constructor(){
  this.id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  this.database=null;this.mode='ram';this.ram=new Map();
  this.samples=0;this.count=0;this.ramBytes=0;this.warning='';this.createdAt=Date.now();
 }
 async initialize(){
  if(!('indexedDB' in window)) {this.warning='IndexedDB unavailable; recording is held in session memory.';return;}
  try {
   this.database=await new Promise((resolve,reject)=>{
    let settled=false;
    const req=indexedDB.open('globaltv-v535-chunk-recording',1);
    const timeout=setTimeout(()=>{settled=true;reject(Error('Recording storage did not respond; using session memory'));},1500);
    const fail=error=>{if(settled)return;settled=true;clearTimeout(timeout);reject(error);};
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('chunks'))req.result.createObjectStore('chunks');};
    req.onerror=()=>fail(req.error||Error('Archive database did not open'));
    req.onblocked=()=>fail(Error('Recording database blocked by another tab'));
    req.onsuccess=()=>{if(settled){req.result.close();return;}settled=true;clearTimeout(timeout);resolve(req.result);};
   });
   // Test an actual write, since file:// can allow opening but reject writes.
   await this.operation('put',[this.id,-1],{probe:true});
   await this.operation('delete',[this.id,-1]);
   this.mode='indexeddb';
   this.pruneExpired().catch(()=>{});
  }catch(e){this.mode='ram';this.warning='Recording storage blocked: '+(e.message||e)+'. Using bounded session RAM fallback.';}
 }
 async pruneExpired(){
  // A crashed tab can leave temporary PCM in IndexedDB. Discard records
  // older than one day rather than growing storage indefinitely.
  if(!this.database)return;
  const cutoff=Date.now()-86400000;
  await new Promise((resolve,reject)=>{
   const tx=this.database.transaction('chunks','readwrite');
   const cursor=tx.objectStore('chunks').openCursor();
   cursor.onsuccess=event=>{
    const item=event.target.result;
    if(item){if(!item.value?.createdAt||item.value.createdAt<cutoff)item.delete();item.continue();}
   };
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||Error('Archive pruning failed'));
  });
 }
 operation(type,key,value){
  return new Promise((resolve,reject)=>{
   if(!this.database){reject(Error('Recording database is not available'));return;}
   try{
    const transaction=this.database.transaction('chunks',type==='get'?'readonly':'readwrite');
    const store=transaction.objectStore('chunks');
    const request=type==='put'?store.put(value,key):type==='get'?store.get(key):store.delete(key);
    request.onerror=()=>reject(request.error||Error('Recording chunk operation failed'));
    if(type==='get')request.onsuccess=()=>resolve(request.result||null);
    else transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error||Error('Recording transaction failed'));
    transaction.onabort=()=>reject(transaction.error||Error('Recording transaction aborted'));
   }catch(e){reject(e);}
  });
 }
 async put(index,raw,quote){
  if(!(raw instanceof Float32Array))throw Error('Recording raw PCM is missing');
  const item={raw,quote:!!quote,createdAt:this.createdAt};
  if(this.mode==='indexeddb'){
   try{await this.operation('put',[this.id,index],item);}
   catch(e){this.mode='mixed';this.warning='Recording database writes failed; continuing in session RAM.';}
  }
  if(this.mode!=='indexeddb'){
   this.ramBytes+=raw.byteLength;
   if(this.ramBytes>64*1048576)throw Error('Session RAM recording exceeded 64 MB; use the hosted version with IndexedDB.');
   this.ram.set(index,item);
  }
  this.samples+=raw.length;this.count++;
 }
 async get(index){
  const cached=this.ram.get(index);
  if(cached)return cached;
  if(this.database)return this.operation('get',[this.id,index]);
  return null;
 }
 async clear(){
  this.ram.clear();this.samples=0;this.count=0;this.ramBytes=0;
  if(!this.database)return;
  try{
   await new Promise((resolve,reject)=>{
    const tx=this.database.transaction('chunks','readwrite');
    const store=tx.objectStore('chunks');
    const range=IDBKeyRange.bound([this.id,-1],[this.id,999999]);
    store.openCursor(range).onsuccess=event=>{
     const cursor=event.target.result;
     if(cursor){cursor.delete();cursor.continue();}
    };
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||Error('Cleanup failed'));
   });
  }catch(_){ }
  this.database.close();this.database=null;
 }
}
function wavHeader(samples,sr,bits){
 const bytes=bits/8,total=samples*bytes;
 if(!Number.isSafeInteger(total)||total>0xfffffff0)throw Error('Recording exceeds WAV file format limit');
 const buffer=new ArrayBuffer(44),d=new DataView(buffer);
 const str=(at,text)=>{for(let i=0;i<text.length;i++)d.setUint8(at+i,text.charCodeAt(i));};
 str(0,'RIFF');d.setUint32(4,total+36,true);str(8,'WAVE');str(12,'fmt ');
 d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);
 d.setUint32(24,sr,true);d.setUint32(28,sr*bytes,true);
 d.setUint16(32,bytes,true);d.setUint16(34,bits,true);
 str(36,'data');d.setUint32(40,total,true);
 return buffer;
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
let wavWorker=null,wavWorkerURL=null,wavNextId=0;
const wavPending=new Map();
function startWavEncodingWorker(){
 if(wavWorker)return;
 if(!window.Worker)throw Error('WAV encoding requires a background worker.');
 const inline=$('globaltv-export-worker-code')?.textContent;
 if(inline){
  wavWorkerURL=URL.createObjectURL(new Blob([inline],{type:'text/javascript'}));
  wavWorker=new Worker(wavWorkerURL,{name:'GlobalTV-WAV-Mastering'});
 }else wavWorker=new Worker('./globaltv-export.worker.js',{name:'GlobalTV-WAV-Mastering'});
 wavWorker.onmessage=event=>{
  const msg=event.data||{},pending=wavPending.get(msg.id);
  if(!pending)return;
  wavPending.delete(msg.id);
  if(msg.type==='encoded')pending.resolve(msg.pcm);
  else pending.reject(Error(msg.message||'WAV mastering failed'));
 };
 const failure=e=>{
  for(const pending of wavPending.values())pending.reject(Error(e.message||'WAV worker failed'));
  wavPending.clear();
  try{wavWorker.terminate()}catch(_){ }
  wavWorker=null;
  if(wavWorkerURL)URL.revokeObjectURL(wavWorkerURL);
  wavWorkerURL=null;
 };
 wavWorker.onerror=failure;wavWorker.onmessageerror=failure;
}
function encodeArchivedChunkInWorker(raw,sr,cast,cleanup,volume,bits){
 startWavEncodingWorker();
 const id=++wavNextId;
 return new Promise((resolve,reject)=>{
  wavPending.set(id,{resolve,reject});
  // A small structured clone is intentional: RAM-archive backing buffers must
  // remain intact for repeated listening/export and enhancement switching.
  wavWorker.postMessage({type:'encode',id,raw,sr,cast,cleanup,volume,bits});
 });
}
async function archivedRecordingWAV(record,bits=16){
 if(!record||!record.archive)throw Error('No stored recording is available.');
 if(bits!==16&&bits!==24)throw Error('Unsupported WAV bit depth.');
 const archive=record.archive;
 if(archive.count!==record.total)throw Error('The recording is incomplete.');
 const parts=[wavHeader(archive.samples,record.sr,bits)];
 for(let i=0;i<record.total;i++){
  const part=await archive.get(i);
  if(!part||!part.raw)throw Error('Stored recording chunk '+(i+1)+' is unavailable.');
  const deliveryCast=part.quote?{...record.cast,
   body:(record.cast.body||1)*1.06,presence:(record.cast.presence||1)*.93}:record.cast;
  parts.push(await encodeArchivedChunkInWorker(part.raw,record.sr,deliveryCast,
    $('ai-cleanup').value,Number($('ai-volume').value),bits));
  if(i%3===2){
   progress('Preparing WAV chunk '+(i+1)+' / '+record.total,Math.round((i+1)/record.total*100));
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 return new Blob(parts,{type:'audio/wav'});
}


let prepWorker=null,prepWorkerURL=null,prepNextId=0;
const prepPending=new Map();
function startPreprocessor(){
 if(prepWorker)return;
 const script=$('globaltv-prep-worker-code')?.textContent;
 if(!window.Worker)throw Error('Speech planning requires Web Workers.');
 if(script){
  prepWorkerURL=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
  prepWorker=new Worker(prepWorkerURL,{name:'GlobalTV-Speech-Planning'});
 }else{prepWorker=new Worker('./globaltv-preprocess.worker.js',{name:'GlobalTV-Speech-Planning'}); }
 prepWorker.onmessage=event=>{
  const msg=event.data||{},pending=prepPending.get(msg.id);
  if(!pending)return;
  prepPending.delete(msg.id);
  if(msg.type==='prepared')pending.resolve(msg.result);
  else pending.reject(Error(msg.message||'Preprocessing failed'));
 };
 const failure=e=>{
  for(const pending of prepPending.values())pending.reject(Error(e.message||'Preprocessing worker failed'));
  prepPending.clear();
  prepWorker.terminate();prepWorker=null;
  if(prepWorkerURL)URL.revokeObjectURL(prepWorkerURL);prepWorkerURL=null;
 };
 prepWorker.onerror=failure;prepWorker.onmessageerror=failure;
}
function preprocessScript(payload){
 startPreprocessor();
 const id=++prepNextId;
 return new Promise((resolve,reject)=>{
  prepPending.set(id,{resolve,reject});
  prepWorker.postMessage({type:'prepare',id,payload});
 });
}

// --- V5.37 offline voice-over worker orchestration ---
let aiWorker=null,aiWorkerURL=null,usingBackgroundWorker=false;
let workerInitAwait=null,workerRunAwait=null,workerJobNumber=0;
let activeGeneration=false;
// Every generated chunk is archived immediately. Neural inference never waits
// for playback or IndexedDB completion; storage proceeds concurrently.
let recordingSession=null,completedRecording=null;
function generationReadout(s){
 if(!s||s.stopped)return;
 const finished=s.received>=s.total;
 $('generation-state').textContent=finished?'FINALIZING':'GENERATING';
 $('generation-state').className=finished?'':'playing';
 $('generation-progress').textContent=s.received+' synthesized / '+s.total+' total chunks';
 const stage=Object.entries(s.timings).filter(([name])=>name!=='cadenceLimited').sort((a,b)=>b[1]-a[1])[0];
 $('generation-metrics').textContent=(s.synthMs?'model + voice processing '+(s.synthMs/1000).toFixed(1)+'s':'Preparing neural audio')+
  (s.audioSeconds?' · RTF '+(s.synthMs/1000/s.audioSeconds).toFixed(2):'')+
  (s.cacheHits?' · '+s.cacheHits+' reused':'')+
  (stage?' · largest stage '+stage[0]+' '+(stage[1]/1000).toFixed(1)+'s':'')+
  ' · archive '+(s.archive?.mode==='indexeddb'?'disk':String(s.archive?.mode||'starting').toUpperCase());
}
function stopRecordingSession(){
 if(recordingSession)recordingSession.stopped=true;
 recordingSession=null;
 $('generation-state').textContent='STOPPED';$('generation-state').className='waiting';
}
async function beginOfflineRecording(segments,token,archive=null,archiveReady=null){
 previewRenderToken++;
 const previous=recordingSession;
 stopRecordingSession();
 if(previous?.archive){
  Promise.allSettled([previous.archiveReady,...previous.pendingWrites]).then(()=>previous.archive.clear()).catch(()=>{});
 }
 if(completedRecording?.archive&&completedRecording.archive!==previous?.archive)
  completedRecording.archive.clear().catch(()=>{});
 completedRecording=null;
 $('audio').pause();$('audio').removeAttribute('src');$('audio').classList.add('hidden');
 if(audioURL){URL.revokeObjectURL(audioURL);audioURL=null;}
 rawAIAudio=null;finalAIAudio=null;latestAudioStats=null;
 $('ai-audio').classList.add('hidden');$('step-3').classList.remove('on');
 const s={token,segments,total:segments.length,received:0,stored:0,stopped:false,sr:null,
  synthMs:0,cacheHits:0,audioSeconds:0,pendingWrites:[],archive:archive||new ChunkRecordingArchive(),
  archiveReady:archiveReady||null,archiveFailure:null,timings:{},archiveWriteMs:0};
 if(!s.archiveReady)s.archiveReady=s.archive.initialize();
 s.archiveReady=s.archiveReady.then(()=>{if(!s.stopped&&s.token===ttsToken&&s.archive.warning)show(s.archive.warning,'warn');});
 recordingSession=s;
 $('generation-caption').textContent='Preparing the complete voice-over recording…';
 generationReadout(s);
 progress('Synthesizing chunk 1 / '+segments.length+'…',1);
 return s;
}
function onRecordingPart({index,total,sampleRate,text,raw,elapsed,synthMs=0,cacheHits=0,audioSeconds=0,timings={}}){
 const s=recordingSession;
 if(!s||s.stopped||s.token!==ttsToken||index!==s.received)return;
 if(!raw||!raw.length){s.archiveFailure=Error('Empty recording chunk');throw s.archiveFailure;}
 s.sr=sampleRate;s.received++;s.synthMs=synthMs;s.cacheHits=cacheHits;s.audioSeconds=audioSeconds;
 for(const [name,value] of Object.entries(timings))s.timings[name]=(s.timings[name]||0)+(Number(value)||0);
 const writeStart=performance.now();
 const save=s.archiveReady.then(()=>s.archive.put(index,raw,!!s.delivery?.[index]?.quote)).catch(error=>{
   s.archiveFailure=error;console.warn('Recording storage failed:',error);
  }).finally(()=>{s.stored++;s.archiveWriteMs+=performance.now()-writeStart;});
 s.pendingWrites.push(save);
 $('generation-caption').textContent=String(s.segments[index]||text||'').slice(0,380);
 progress('Generating voice-over '+s.received+' / '+total+' · '+elapsed.toFixed(1)+'s',Math.round(s.received/total*95));
 $('ai-performance-metrics').textContent=s.received+' / '+total+' chunks generated · '+elapsed.toFixed(1)+'s · '+performancePolicy().label+' mode';
 generationReadout(s);
}

function workerStatus(text,tone=''){
 const el=$('ai-worker-status');el.textContent=text;el.className='worker-status '+tone;
}
function performancePolicy(){
 const key=$('ai-performance').value;
 const tuning=readStudioTuning();
 // Offline voice-over generation uses full context from the first chunk.
 // Larger chunks reduce repeated encoder/flow/decoder setup; adaptive splitting
 // remains the safety net for the model's 800-phone / 8,500-frame limits.
 const policy=key==='eco'?{chunk:128,maxSegments:240,label:'Low Power'}:
   key==='fast'?{chunk:320,maxSegments:240,label:'Faster'}:
   {chunk:224,maxSegments:240,label:'Balanced'};
 if(tuning.chunkChars>0)policy.chunk=Math.max(80,Math.min(320,tuning.chunkChars));
 policy.firstChunk=policy.chunk;
 return policy;
}
function destroyWorker(){
 if(aiWorker){try{aiWorker.terminate()}catch(_){}aiWorker=null;}
 if(aiWorkerURL){URL.revokeObjectURL(aiWorkerURL);aiWorkerURL=null;}
 usingBackgroundWorker=false;
}
function workerFailure(e){
 const error=e instanceof Error?e:new Error(String(e?.message||e||'Worker failed'));
 if(workerInitAwait){workerInitAwait.reject(error);workerInitAwait=null;}
 if(workerRunAwait){workerRunAwait.reject(error);workerRunAwait=null;}
 destroyWorker();
 workerStatus('Background engine error: '+error.message,'warn');
}
function onWorkerMessage(ev){
 const m=ev.data||{};
 if(m.type==='init-progress'){progress(m.text,m.percent);return;}
 if(m.type==='ready'){
  if(workerInitAwait){workerInitAwait.resolve(m);workerInitAwait=null;}
  return;
 }
 if(m.type==='init-error'){workerFailure(new Error(m.message||'Worker initialization failed'));return;}
 if(m.type==='part-recording'){
  if(workerRunAwait&&m.id===workerRunAwait.id){
   try{
    onRecordingPart({index:m.index,total:m.total,sampleRate:m.sampleRate,text:m.text,
     raw:m.raw?new Float32Array(m.raw):null,elapsed:m.elapsed,synthMs:m.synthMs,
     cacheHits:m.cacheHits,audioSeconds:m.audioSeconds,timings:m.timings});
   }catch(error){workerFailure(error);}
  }
  return;
 }
 if(['result','gen-error','cancelled'].includes(m.type)){
  if(!workerRunAwait||m.id!==workerRunAwait.id)return;
  const pending=workerRunAwait;workerRunAwait=null;
  if(m.type==='result')pending.resolve({sr:m.sampleRate,elapsed:m.elapsed,synthMs:m.synthMs,cacheHits:m.cacheHits,audioSeconds:m.audioSeconds});
  else pending.reject(new Error(m.type==='cancelled'?'Cancelled':m.message||'Worker synthesis failed'));
 }
}
function startBackgroundWorker(){
 const text=$('globaltv-worker-code')?.textContent;
 if(text?.trim()){
  aiWorkerURL=URL.createObjectURL(new Blob([text],{type:'text/javascript'}));
  aiWorker=new Worker(aiWorkerURL,{name:'GlobalTV-Vietnamese-AI'});
 }else aiWorker=new Worker('./globaltv-inference.worker.js',{name:'GlobalTV-Vietnamese-AI'});
 aiWorker.onmessage=onWorkerMessage;
 aiWorker.onerror=e=>{workerFailure(new Error(e.message||'Background worker crashed'));};
 aiWorker.onmessageerror=()=>workerFailure(new Error('Worker message could not be decoded'));
}
async function initializeBackgroundAI(){
 startBackgroundWorker();
 const files={};
 for(const f of FILES){const b=await getBlob(f);if(!b)throw new Error('Missing model file: '+f);files[f]=b;}
 const outcome=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{if(workerInitAwait){workerInitAwait=null;reject(Error('Worker initialization exceeded 4 minutes'))}},240000);
  workerInitAwait={resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}};
 });
 aiWorker.postMessage({type:'init',files});
 await outcome;
 usingBackgroundWorker=true;
 aiModels={};
 workerStatus('ACTIVE · Neural inference runs in a separate worker with one WASM CPU thread.','good');
}
async function initializeAI(){
 if(aiReady){show('The AI model is initialized. Tap Generate Vietnamese Voice.','good');return;}
 if(aiLoading)return;
 aiLoading=true;$('retry-model').disabled=true;
 try{
  if(!await hasPack())throw Error('Required files are missing. The model download is incomplete. Tap Retry AI Setup.');
  workerStatus('Starting a dedicated background worker…');
  try{
   await initializeBackgroundAI();
  }catch(e){
   destroyWorker();
   throw new Error('Background worker is required for responsive voice-over generation: '+e.message);
  }
  aiConfig=null;aiReady=true;
  $('ai-help').textContent='Vietnamese AI is ready. Select one of five native voices, choose its reading style and tap Generate.';
  if(modelStorage==='ram')sessionModelFiles.clear(); // Keep RAM usage low after worker loaded its model.
  $('step-2').classList.add('on');progress('AI initialized in background',100);
  engine('Vietnamese AI ready · background processing','good');
  show('Background AI ready. Generate a complete voice-over while keeping this page responsive. Try Low Power if other apps slow down.','good');
 }catch(e){
  console.error(e);workerStatus('Unable to initialize: '+e.message,'warn');
  engine('Unable to initialize AI','bad');show('AI initialization failed: '+e.message,'bad');
 }finally{aiLoading=false;$('retry-model').disabled=false;}
}
function synthesizeOnWorker(segments,settings,delivery){
 return new Promise((resolve,reject)=>{
  if(!aiWorker||!usingBackgroundWorker){reject(Error('Background worker is not ready'));return;}
  if(workerRunAwait){reject(Error('AI is still busy. Wait or cancel the current recording.'));return;}
  const id=++workerJobNumber;
  workerRunAwait={id,resolve,reject};
  aiWorker.postMessage({type:'generate',id,segments,settings,delivery});
 });
}
let englishWorker=null,englishInitAwait=null,englishRunAwait=null,englishJobNumber=0,englishInitPromise=null;
function destroyEnglishWorker(){
 if(englishWorker){try{englishWorker.terminate()}catch(_){}englishWorker=null;}
 englishReady=false;
}
function englishWorkerFailure(error){
 const failure=error instanceof Error?error:Error(String(error?.message||error||'Kokoro worker failed'));
 if(englishInitAwait){englishInitAwait.reject(failure);englishInitAwait=null;}
 if(englishRunAwait){englishRunAwait.reject(failure);englishRunAwait=null;}
 destroyEnglishWorker();
 $('english-voice-status').textContent='Kokoro could not start: '+failure.message;
}
function onEnglishWorkerMessage(event){
 const message=event.data||{};
 if(message.type==='init-progress'){
  const percent=Math.max(0,Math.min(100,Number(message.percent)||0));
  progress(message.text||'Loading Kokoro English…',percent);
  $('english-voice-status').textContent=message.text||'Loading Kokoro English…';
  workerStatus('Loading open-weight English model'+(percent?' · '+percent+'%':''));
  return;
 }
 if(message.type==='ready'){
  englishReady=true;
  $('english-voice-status').textContent='Kokoro English model is ready on this device.';
  workerStatus('Kokoro English ready · browser WASM inference','good');
  if(englishInitAwait){englishInitAwait.resolve(message);englishInitAwait=null;}
  return;
 }
 if(message.type==='init-error'){
  englishWorkerFailure(Error(message.message||'Kokoro initialization failed.'));
  return;
 }
 if(message.type==='part-recording'){
  if(englishRunAwait&&message.id===englishRunAwait.id){
   try{onRecordingPart({index:message.index,total:message.total,sampleRate:message.sampleRate,text:message.text,
    raw:message.raw?new Float32Array(message.raw):null,elapsed:message.elapsed,synthMs:message.synthMs,
    cacheHits:message.cacheHits,audioSeconds:message.audioSeconds,timings:message.timings});}
   catch(error){englishWorkerFailure(error);}
  }
  return;
 }
 if(['result','gen-error','cancelled'].includes(message.type)){
  if(!englishRunAwait||message.id!==englishRunAwait.id)return;
  const pending=englishRunAwait;englishRunAwait=null;
  if(message.type==='result')pending.resolve({sr:message.sampleRate,elapsed:message.elapsed,synthMs:message.synthMs,
   cacheHits:message.cacheHits,audioSeconds:message.audioSeconds});
  else pending.reject(Error(message.type==='cancelled'?'Cancelled':message.message||'English synthesis failed.'));
 }
}
function startEnglishWorker(){
 if(englishWorker)return;
 englishWorker=new Worker('./globaltv-english.worker.js',{name:'GlobalTV-Kokoro-English',type:'module'});
 englishWorker.onmessage=onEnglishWorkerMessage;
 englishWorker.onerror=event=>englishWorkerFailure(Error(event.message||'Kokoro background worker failed.'));
 englishWorker.onmessageerror=()=>englishWorkerFailure(Error('Kokoro worker message could not be decoded.'));
}
function initializeEnglishBackgroundAI(){
 if(englishReady)return Promise.resolve(true);
 if(englishInitPromise)return englishInitPromise;
 startEnglishWorker();
 englishInitPromise=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{
   if(englishInitAwait){englishInitAwait=null;destroyEnglishWorker();reject(Error('Kokoro model setup exceeded 10 minutes.'));}
  },600000);
  englishInitAwait={resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}};
  englishWorker.postMessage({type:'init'});
 }).finally(()=>{englishInitPromise=null;});
 return englishInitPromise;
}
function synthesizeEnglishOnWorker(segments,settings){
 return new Promise((resolve,reject)=>{
  if(!englishWorker||!englishReady){reject(Error('Kokoro English is not ready.'));return;}
  if(englishRunAwait){reject(Error('English synthesis is already running.'));return;}
  const id=++englishJobNumber;
  englishRunAwait={id,resolve,reject};
  englishWorker.postMessage({type:'generate',id,segments,settings});
 });
}
function prepareEnglishSegments(text,maxChars=224){
 const parts=parseBroadcastScript(String(text||'').replace(/\r/g,''));
 const segments=[];
 for(const part of parts){
  let remaining=displayScriptText(part.visible).replace(/\s+/gu,' ').trim();
  while(remaining.length>maxChars){
   let cut=remaining.lastIndexOf(' ',maxChars);
   if(cut<Math.floor(maxChars*.55))cut=remaining.indexOf(' ',maxChars);
   if(cut<1)throw Error('An English word is too long to synthesize. Add a space or shorten it.');
   segments.push(remaining.slice(0,cut).trim());
   remaining=remaining.slice(cut).trim();
  }
  if(remaining)segments.push(remaining);
 }
 return segments;
}
function applyVoiceLanguage(){
 const english=voiceLanguage==='en';
 const vietnameseSelectors=['.voice-source-disclosure','#control-dialect','#control-voice-types','#control-voice-variants',
  '#control-voice-tuning','#control-reading-style','#cast-selected-profile','#section-timing','#control-pronunciation'];
 for(const selector of vietnameseSelectors)document.querySelector(selector)?.classList.toggle('hidden',english);
 const vietnameseIndexTargets=new Set(['dialect-title','voice-type-title','native-source-details','control-voice-variants',
  'control-voice-tuning','tempo-gain-controls','tone-controls','control-reading-style','style-library','control-prosody',
  'control-human','human-mode-options','control-fillers','control-repeats','cast-selected-profile','section-timing',
  'control-endings','release-controls','comma-controls','period-controls','pause-studio','pause-presets','pause-group-1',
  'pause-group-2','pause-group-3','pause-flow','control-pronunciation','language-options','pronunciation-dictionary','language-clarity']);
 document.querySelectorAll('#studio-index [data-control-target]').forEach(link=>{
  if(vietnameseIndexTargets.has(link.dataset.controlTarget))link.classList.toggle('hidden',english);
 });
 $('open-pause-controls').classList.toggle('hidden',english);
 $('english-voice-panel').classList.toggle('hidden',!english);
 $('ai-panel').setAttribute('aria-label',english?'English and Vietnamese AI voice settings':'Vietnamese AI voice settings');
 $('script-language-label').textContent=english?'Type or paste English text':'Type or paste Vietnamese text';
 $('text').lang=english?'en':'vi';
 $('text').placeholder=english?'Enter English text here…':'Nhập văn bản tiếng Việt tại đây…';
 let defaultTextChanged=false;
 if(english&&$('text').value.trim()===DEFAULT_VIETNAMESE_SCRIPT){$('text').value=DEFAULT_ENGLISH_SCRIPT;defaultTextChanged=true;}
 if(!english&&$('text').value.trim()===DEFAULT_ENGLISH_SCRIPT){$('text').value=DEFAULT_VIETNAMESE_SCRIPT;defaultTextChanged=true;}
 if(defaultTextChanged){count();scheduleScriptPreviews();}
 $('sample-text').lang=english?'en':'vi';
 $('sample-feedback').textContent=english?'English samples use Kokoro and run on this device.':'Vietnamese samples use the existing native Vietnamese voice.';
 $('ai-help').textContent=english?'Kokoro English loads on first use. Model and voice assets use the same-origin Cloudflare route; text synthesis runs on this device.':'The Vietnamese model loads when you select Vietnamese. HTTPS deployments can reuse browser storage.';
 $('play').disabled=english?false:!aiReady;
 $('play').textContent=english?'✦ GENERATE ENGLISH VOICE':aiReady?'✦ GENERATE VIETNAMESE VOICE':'⌛ PREPARING VIETNAMESE AI…';
 $('preview-cast').disabled=english||!aiReady;
 $('english-preview').disabled=!english||activeGeneration;
 $('voice-language').disabled=activeGeneration;
 $('english-voice').disabled=activeGeneration;
 $('english-speed').disabled=activeGeneration;
 if(english){
  engine(englishReady?'Kokoro English ready · on-device synthesis':'English Kokoro · on-device synthesis','good');
  if(englishReady)show('Kokoro English is ready. Generate or preview with the selected English speaker.','good');
  else show('English generation runs on this device. First use downloads about 92 MB of Kokoro model weights and a small voice pack.','');
 }else if(aiReady){
  engine('Vietnamese AI ready · background processing','good');
  show('Vietnamese AI is ready. Select a dialect and voice, then generate.','good');
 }else{
  engine('Preparing Vietnamese AI…');
  show('Vietnamese model files will load when the Vietnamese voice is selected.','');
 }
}
function initializeVoiceLanguage(){
 const voiceInput=$('english-voice'),speedInput=$('english-speed');
 try{
  const savedLanguage=localStorage.getItem('globaltv-voice-language');
  if(savedLanguage==='vi'||savedLanguage==='en')voiceLanguage=savedLanguage;
  const savedVoice=localStorage.getItem('globaltv-kokoro-voice');
  if(savedVoice&&ENGLISH_VOICE_LABELS[savedVoice])voiceInput.value=savedVoice;
  const savedSpeed=Number(localStorage.getItem('globaltv-kokoro-speed'));
  if(Number.isFinite(savedSpeed)&&savedSpeed>=.8&&savedSpeed<=1.2)speedInput.value=String(savedSpeed);
 }catch(_){}
 $('voice-language').value=voiceLanguage;
 $('english-speed-value').textContent=Number(speedInput.value).toFixed(2)+'×';
 $('voice-language').onchange=()=>{
  if(activeGeneration){$('voice-language').value=voiceLanguage;show('Wait for the current recording to finish or stop it before changing voice language.','warn');return;}
  voiceLanguage=$('voice-language').value;
  try{localStorage.setItem('globaltv-voice-language',voiceLanguage);}catch(_){}
  applyVoiceLanguage();
  if(voiceLanguage==='vi'&&!aiReady)autoStartAI();
 };
 voiceInput.onchange=()=>{lastEnglishVoice=voiceInput.value;try{localStorage.setItem('globaltv-kokoro-voice',voiceInput.value);}catch(_){};};
 speedInput.oninput=()=>{
  $('english-speed-value').textContent=Number(speedInput.value).toFixed(2)+'×';
  try{localStorage.setItem('globaltv-kokoro-speed',speedInput.value);}catch(_){}
 };
 $('english-preview').onclick=()=>startSpeechFromGesture(true);
 applyVoiceLanguage();
}
function cancelGeneration(){
 if(!activeGeneration){show('No AI synthesis is currently running.','warn');return;}
 stopEverything();
 engine('Stopped');show('Voice-over generation stopped; neural cancellation requested.','warn');
}

async function initializeLegacyAI(){if(aiReady){show('The AI model is initialized. Tap Generate Vietnamese Voice.','good');return;}if(aiLoading)return;aiLoading=true;$('retry-model').disabled=true;
 try{if(!await hasPack())throw new Error('Required model files are missing. The model download is incomplete. Tap Retry AI Setup.');
  progress('Starting ONNX WebAssembly…',5);
  if(!window.ort)await attachScript(await getBlob('ort.min.js'));
  if(typeof VietnameseG2P==='undefined')await attachScript(await getBlob('vietnamese_g2p.js'));
  if(typeof VietnameseG2P==='undefined')throw new Error('Unable to initialize Vietnamese grapheme-to-phoneme conversion.');
  // Hold WASM blob URLs for the full ONNX runtime lifetime.
  const paths={};for(const name of ['ort-wasm-simd.wasm','ort-wasm.wasm']){const uri=URL.createObjectURL(await getBlob(name));wasmObjectURLs.push(uri);paths[name]=uri;}
  ort.env.wasm.wasmPaths=paths;ort.env.wasm.numThreads=1;
  async function create(n){const bytes=new Uint8Array(await(await getBlob(n)).arrayBuffer());return await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'});}
  progress('Initializing text encoder…',18);aiModels.encoder=await create('text_encoder.onnx');
  progress('Initializing duration predictor…',40);aiModels.duration=await create('duration_predictor.onnx');
  progress('Initializing flow model…',58);aiModels.flow=await create('flow.onnx');
  progress('Initializing audio decoder…',82);aiModels.decoder=await create('decoder.onnx');
  aiConfig=JSON.parse(await(await getBlob('tts_config.json')).text());if(!aiConfig.symbol_to_id||!aiConfig.language_id_map)throw new Error('Invalid model configuration.');
  aiReady=true;if(modelStorage==='ram')sessionModelFiles.clear();$('step-2').classList.add('on');progress('AI initialized',100);engine('Vietnamese AI is ready','good');show('AI is ready. Choose a voice and tap Generate Vietnamese Voice.'+(modelStorage==='ram'?' Session Memory mode: keep this page open; reloading will require downloading again.':''),'good');
 }catch(e){console.error(e);engine('Unable to initialize AI','bad');show('AI initialization failed: '+e.message+'\nYour phone may not have enough RAM, or the model files may be incompatible. Try Retry AI Setup, closing other apps, or using Chrome.','bad');}
 finally{aiLoading=false;$('retry-model').disabled=false;}
}
// --- V4.2 voice mastering: lightweight, deterministic offline DSP ---
function inspectAudio(data){
 let peak=0,power=0,clips=0,bad=0;
 for(let i=0;i<data.length;i++){
  const x=data[i];if(!Number.isFinite(x)){bad++;continue;}
  const a=Math.abs(x);if(a>peak)peak=a;if(a>=1)clips++;power+=x*x;
 }
 return {peak,rms:Math.sqrt(power/Math.max(1,data.length)),clips,bad,seconds:data.length/aiSampleRate};
}
// RBJ biquad low-pass, 2nd order Butterworth to tame only excess upper-frequency hiss.
function lowpassBiquad(sr,cutoff){
 const w=2*Math.PI*Math.min(cutoff,sr*0.45)/sr,c=Math.cos(w),sin=Math.sin(w),alpha=sin/Math.SQRT2;
 const a0=1+alpha;
 return {b0:(1-c)/2/a0,b1:(1-c)/a0,b2:(1-c)/2/a0,a1:-2*c/a0,a2:(1-alpha)/a0};
}

// V5.3: low-memory broadcast voice-cast shaping. Post-synthesis pitch shifts are
// paired with a complementary model duration adjustment so final speaking TEMPO
// remains the previously requested 1.35x female / 1.20x male.
function castPitch(samples,semitones){
  const semis=Math.max(-2.25,Math.min(2.25,Number(semitones)||0));
  if(Math.abs(semis)<.001)return new Float32Array(samples);
  const ratio=Math.pow(2,semis/12),n=Math.max(2,Math.round(samples.length/ratio));
  const out=new Float32Array(n);
  // Linear interpolation is cheap enough for low-memory Android worker execution.
  // The +/- 1.6 semitone limit keeps formant shifts modest.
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

function masterAudio(samples,sr,preset='clean',peakTarget=0.92){
 const out=new Float32Array(samples.length);
 if(preset==='raw'){
  for(let i=0;i<samples.length;i++)out[i]=Number.isFinite(samples[i])?samples[i]:0;
  return out;
 }
 const warm=preset==='warm';
 const highpassHz=warm?72:62;
 const shelfHz=warm?3150:4300;
 const highGain=warm?0.88:0.94;
 const lp=lowpassBiquad(sr,warm?8500:9000);
 // One-pole DC / sub-bass removal; gentle high-frequency shelf; safe low-pass.
 const dt=1/sr,rc=1/(2*Math.PI*highpassHz),hpAlpha=rc/(rc+dt);
 const a=1-Math.exp(-2*Math.PI*shelfHz/sr);
 let prevIn=0,prevHP=0,shelf=0,x1=0,x2=0,y1=0,y2=0,peak=0;
 for(let i=0;i<samples.length;i++){
  const x=Number.isFinite(samples[i])?samples[i]:0;
  const hp=hpAlpha*(prevHP+x-prevIn);prevIn=x;prevHP=hp;
  shelf+=a*(hp-shelf);
  const shaped=shelf+(hp-shelf)*highGain;
  const y=lp.b0*shaped+lp.b1*x1+lp.b2*x2-lp.a1*y1-lp.a2*y2;
  x2=x1;x1=shaped;y2=y1;y1=y;
  out[i]=y;peak=Math.max(peak,Math.abs(y));
 }
 // Attenuate any over-range samples before PCM conversion instead of hard clipping.
 const gain=peak>0?Math.min(1.22,Math.max(0.01,peakTarget)/peak):1;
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

function fadeSegment(samples,sr){
 const head=Math.min(Math.floor(sr*.001),Math.floor(samples.length/3));
 const tail=0;
 for(let i=0;i<head;i++){
  const t=(i+1)/(head+1),v=Math.sin(t*Math.PI/2);samples[i]*=v*v;
 }
 for(let i=0;i<tail;i++){
  const t=(i+1)/(tail+1),v=Math.sin(t*Math.PI/2);samples[samples.length-1-i]*=v*v;
 }
 return samples;
}
function encodeWav(samples,sr,bits=16){
 if(bits!==16&&bits!==24)throw new Error('Unsupported WAV bit depth');
 const bps=bits/8,length=samples.length*bps;
 if(length>0xfffffff0)throw new Error('Audio is too large for one WAV file');
 const data=new ArrayBuffer(44+length),d=new DataView(data);
 const str=(off,text)=>{for(let i=0;i<text.length;i++)d.setUint8(off+i,text.charCodeAt(i));};
 str(0,'RIFF');d.setUint32(4,data.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');
 d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);
 d.setUint32(24,sr,true);d.setUint32(28,sr*bps,true);d.setUint16(32,bps,true);d.setUint16(34,bits,true);
 str(36,'data');d.setUint32(40,length,true);
 for(let i=0;i<samples.length;i++){
  const raw=Number.isFinite(samples[i])?samples[i]:0;
  // Tiny triangular dither reduces PCM quantization error in the 16-bit path.
  const v=Math.max(-1,Math.min(1,raw+(bits===16?(Math.random()-Math.random())/65536:0)));
  const scale=bits===16?32767:8388607;
  const q=Math.round(v<0?v*(scale+1):v*scale);
  const p=44+i*bps;
  if(bits===16)d.setInt16(p,q,true);
  else{d.setUint8(p,q&255);d.setUint8(p+1,(q>>8)&255);d.setUint8(p+2,(q>>16)&255);}
 }
 return new Blob([data],{type:'audio/wav'});
}
// V5.10: long WAVs are encoded in small chunks to keep Android's UI responsive.
// PCM and dither match encodeWav. No network, server, or second model needed.
async function encodeWavResponsive(samples,sr,bits=16){
 if(bits!==16&&bits!==24)throw Error('Unsupported WAV bit depth');
 const bps=bits/8,totalBytes=samples.length*bps;
 if(totalBytes>0xfffffff0)throw Error('Audio is too large for WAV');
 // A complete short paragraph is cheaper on the original synchronous path.
 if(samples.length<=sr*8)return encodeWav(samples,sr,bits);
 const header=new ArrayBuffer(44),h=new DataView(header);
 const label=(pos,value)=>{for(let i=0;i<value.length;i++)h.setUint8(pos+i,value.charCodeAt(i));};
 label(0,'RIFF');h.setUint32(4,36+totalBytes,true);label(8,'WAVE');label(12,'fmt ');
 h.setUint32(16,16,true);h.setUint16(20,1,true);h.setUint16(22,1,true);
 h.setUint32(24,sr,true);h.setUint32(28,sr*bps,true);h.setUint16(32,bps,true);h.setUint16(34,bits,true);
 label(36,'data');h.setUint32(40,totalBytes,true);
 const sections=[header],batch=131072;
 for(let offset=0;offset<samples.length;offset+=batch){
  const end=Math.min(samples.length,offset+batch),chunk=new ArrayBuffer((end-offset)*bps),d=new DataView(chunk);
  for(let i=offset;i<end;i++){
   const raw=Number.isFinite(samples[i])?samples[i]:0;
   const v=Math.max(-1,Math.min(1,raw+(bits===16?(Math.random()-Math.random())/65536:0)));
   const scale=bits===16?32767:8388607,q=Math.round(v<0?v*(scale+1):v*scale),p=(i-offset)*bps;
   if(bits===16)d.setInt16(p,q,true);
   else{d.setUint8(p,q&255);d.setUint8(p+1,(q>>8)&255);d.setUint8(p+2,(q>>16)&255);}
  }
  sections.push(chunk);
  if(end<samples.length)await new Promise(resolve=>setTimeout(resolve,0));
 }
 return new Blob(sections,{type:'audio/wav'});
}

function updateQualityMeter(){
 const record=completedRecording;
 if(!record)return;
 $('quality-meter').textContent='Original Float32 source stored as '+record.total+' independently retrievable chunks ('+
  record.archive.mode+'). Playback and WAV export remaster the completed source at '+
  $('ai-export-bits').value+'-bit using '+$('ai-cleanup').selectedOptions[0].textContent.trim()+
  '. The original source remains available for enhancement changes.';
}
let previewRenderToken=0;
async function renderAudio(autoPlay=false){
 const record=completedRecording;
 if(!record){show('No completed recording is available. Generate the voice-over first.','warn');return;}
 const request=++previewRenderToken;
 const wasPlaying=!$('audio').paused;
 $('audio').pause();$('ai-audio').classList.remove('hidden');
 try{
  show('Preparing a 16-bit replay from stored chunks…');
  const blob=await archivedRecordingWAV(record,16);
  if(request!==previewRenderToken||record!==completedRecording)return;
  if(audioURL)URL.revokeObjectURL(audioURL);
  audioURL=URL.createObjectURL(blob);
  $('audio').src=audioURL;$('audio').playbackRate=1;$('audio').classList.remove('hidden');
  if(autoPlay||wasPlaying){
   try{await $('audio').play();}catch(_){show('Recording is ready. Tap the audio player to start.','warn');}
  }
 }catch(e){if(request===previewRenderToken)show('Cannot prepare replay: '+e.message,'bad');}
}
function reprocessAudio(){
 if(activeGeneration){show('Enhancement settings will apply when you generate the next recording.','warn');return;}
 if(!completedRecording)return;
 previewRenderToken++;$('audio').pause();$('audio').removeAttribute('src');$('audio').classList.add('hidden');
 if(audioURL){URL.revokeObjectURL(audioURL);audioURL=null;}
 updateQualityMeter();
 show('Enhancement settings saved. The stored original audio will be remastered for your next Listen or Save action. No neural regeneration is required.','good');
}
// Duration-based focus protects Vietnamese tones.
// V5.34: historical pause profiles. Never silently reintroduce the old dictionary.
const PAUSE_STORAGE_KEY='globaltv-v534-pause-controls';
const PAUSE_PRESETS=Object.freeze({
 natural:Object.freeze({filler:180,properName:40,english:70,foreign:0,foreignAfter:0,abbr:65,acronym:65,letterBefore:35,letterAfter:40,repeat:720,comma:150,semicolon:240,colon:220,dash:210,period:360,question:460,exclaim:380,ellipsis:560,parenOpen:90,parenClose:100,none:35,lineBreak:620,blankLine:900,progressiveStart:680,progressiveGrowth:1800,breathing:true,internalCompression:false,forcedJoin:false,progressive:false,naturalRhythm:true}),
 restored:Object.freeze({"filler":180,"properName": 120, "english": 140, "foreign": 160, "foreignAfter": 80, "abbr": 135, "acronym": 145, "letterBefore": 60, "letterAfter": 65, "repeat": 720, "comma": 170, "semicolon": 330, "colon": 290, "dash": 270, "period": 470, "question": 890, "exclaim": 510, "ellipsis": 780, "parenOpen": 150, "parenClose": 170, "none": 210, "lineBreak": 1400, "blankLine": 1700, "progressiveStart": 680, "progressiveGrowth": 1800, "breathing": true, "internalCompression": false, "forcedJoin": false, "progressive": true,"naturalRhythm":false}),
 v533:Object.freeze({"filler":180,"properName": 65, "english": 140, "foreign": 160, "foreignAfter": 0, "abbr": 135, "acronym": 145, "letterBefore": 60, "letterAfter": 65, "repeat": 720, "comma": 170, "semicolon": 330, "colon": 290, "dash": 270, "period": 470, "question": 890, "exclaim": 510, "ellipsis": 780, "parenOpen": 150, "parenClose": 170, "none": 210, "lineBreak": 1400, "blankLine": 1700, "progressiveStart": 680, "progressiveGrowth": 1800, "breathing": true, "internalCompression": true, "forcedJoin": true, "progressive": true,"naturalRhythm":false})
});
function applyPauseSettings(settings,message='Pause settings updated.'){
 const chosen={...(settings||PAUSE_PRESETS.natural),breathing:true,internalCompression:false,forcedJoin:false};
 document.querySelectorAll('[data-pause-key]').forEach(element=>{
  const key=element.dataset.pauseKey,val=chosen[key];
  if(element.type==='checkbox')element.checked=!!val;
  else element.value=Number.isFinite(Number(val))?String(val):String(PAUSE_PRESETS.restored[key]);
 });
 const status=document.getElementById('pause-status');if(status)status.textContent=message;
 try{localStorage.setItem(PAUSE_STORAGE_KEY,JSON.stringify(readPauseSettings()));}catch(_e){}
}
function readPauseSettings(){
 const values={};
 document.querySelectorAll('[data-pause-key]').forEach(element=>{
  const key=element.dataset.pauseKey;
  if(element.type==='checkbox')values[key]=!!element.checked;
  else{
   const n=Number(element.value);
   values[key]=Math.round(Math.max(0,Math.min(Number(element.max)||5000,Number.isFinite(n)?n:PAUSE_PRESETS.restored[key])));
  }
 });
 return {...values,breathing:true,internalCompression:false,forcedJoin:false};
}
function initPauseStudio(){
 let settings=PAUSE_PRESETS.natural,label='Natural Vietnamese · consistent sentence pauses and connected phrase rhythm.';
 try{const raw=localStorage.getItem(PAUSE_STORAGE_KEY);if(raw){
  const fromStorage=JSON.parse(raw);
  if(fromStorage&&typeof fromStorage==='object'&&!Array.isArray(fromStorage)){
   const untouched=fromStorage.naturalRhythm===undefined&&Object.entries(PAUSE_PRESETS.restored).every(([key,value])=>key==='naturalRhythm'||fromStorage[key]===value);
   if(!untouched){settings={...PAUSE_PRESETS.natural,...fromStorage};label='Your saved pause settings restored.';}
  }
 }}catch(_e){}
 applyPauseSettings(settings,label);
 document.getElementById('pause-natural').addEventListener('click',()=>applyPauseSettings(PAUSE_PRESETS.natural,'Natural Vietnamese applied · 600 ms minimum periods, no progressive stretching, gentler name timing.'));
 document.getElementById('pause-restore').addEventListener('click',()=>applyPauseSettings(PAUSE_PRESETS.restored,'Original pause profile restored. 120 ms before proper names; no forced joins or compression.'));
 document.getElementById('pause-v533').addEventListener('click',()=>applyPauseSettings(PAUSE_PRESETS.v533,'V5.33 timing restored. 65 ms proper names, no post-foreign pause, global articulation keeps joining disabled.'));
 document.querySelectorAll('[data-pause-key]').forEach(element=>{
  const persist=()=>{
   const status=document.getElementById('pause-status');if(status)status.textContent='Custom pause settings saved · generate again to hear the changes.';
   try{localStorage.setItem(PAUSE_STORAGE_KEY,JSON.stringify(readPauseSettings()));}catch(_e){}
  };
  element.addEventListener('input',persist);
  element.addEventListener('change',persist);
 });
}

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
async function aiSegment(text,speaker,tempoOverride=null,variationValue=null,variationKey=null,cue=null){const refinementSettings={targetTempo:tempoOverride||voiceTempo(speaker),cast:{pitch:0}};cue=GlobalTVRefinement.refineCue(text,cue||{},refinementSettings);cue.refinement.pitchRatio=2**(cue.pitchSemitones/12);const lang=aiConfig.language_id_map['VI'];const g2p=VietnameseG2P.addBlanks(VietnameseG2P.textToPhonemes(sanitizeG2PInput(text),aiConfig.symbol_to_id,lang),lang);const n=g2p.phonemes.length;if(!n||n>800)throw new Error('Segment is too long. Use fewer words.');
 // The encoder ONNX signature distinguishes batched token matrices from unbatched scalars.
 // phone_ids, tone_ids, language_ids: [1, N]; phone_lengths and speaker_id: [1].
 // Using [1,1] for a scalar is an invalid rank and triggers OrtRun ERROR_CODE 2.
 const int64Matrix=a=>new ort.Tensor('int64',BigInt64Array.from(a,x=>BigInt(x)),[1,a.length]);
 const int64Vector=a=>new ort.Tensor('int64',BigInt64Array.from(a,x=>BigInt(x)),[a.length]);
 const encoderFeeds={
  phone_ids:int64Matrix(g2p.phonemes),
  phone_lengths:int64Vector([n]),
  tone_ids:int64Matrix(g2p.tones),
  language_ids:int64Matrix(g2p.languages),
  bert:legacyZeroTensor(1024,n,'bert'),
  ja_bert:legacyZeroTensor(768,n,'ja'),
  speaker_id:int64Vector([speaker])
 };
 const enc=await aiModels.encoder.run(encoderFeeds);
 const dur=await aiModels.duration.run({x:enc.x_encoded,x_mask:enc.x_mask,g:enc.g});const raw=dur.logw.data,mask=enc.x_mask.data,amount=[];
 const tempo=tempoOverride||voiceTempo(speaker);
 const weights=readingTempoWeights(text,g2p.phonemes,cue?.marks,aiConfig,lang,cue);
 const effectiveTempo=Math.max(1.2,Math.min(1.6,tempo*Math.max(.86,Math.min(1.12,Number(cue?.tempoFactor)||1))))/
  Math.pow(2,Number(cue?.pitchSemitones||0)/12);
 // Quoted words are intentionally more measured than the surrounding narration.
  const quoteFactor=(cue&&cue.quote)?0.90:1;
 let frames=0;
 for(let i=0;i<raw.length;i++){
  // Shorten or extend predicted phoneme duration BEFORE flow/decoder inference.
  // Unlike HTMLAudioElement.playbackRate, this tempo becomes part of the real WAV.
  const active=mask[i]>0;
  const predicted=Math.exp(Math.max(-8,Math.min(raw[i],7)));
  let v=active?Math.max(1,Math.min(100,Math.ceil(predicted/(effectiveTempo*quoteFactor*weights[i]*(cue?.exclaim&&i>raw.length*.68?.925:1))-1e-6))):0;
  if(v&&weights.joinSilenceMask?.[i])v=1; // never slow internal blank phones
  else if(v&&weights.joinFlowMask?.[i])v=Math.min(v,weights.repeatMask?.[i]?14:11);
  amount.push(v);frames+=v;
 }
 GlobalTVRefinement.govern(amount,g2p.phonemes,aiConfig,weights,text,cue,refinementSettings,aiConfig.sample_rate||24000);frames=amount.reduce((a,b)=>a+b,0);
 if(frames<1||frames>8500)throw new Error('This segment generated too many audio frames. Try a shorter sentence.');
 const channels=enc.m_p.dims[1],means=enc.m_p.data,logs=enc.logs_p.data,zp=new Float32Array(channels*frames);
 // V4.2: Normal-distribution VITS-style latent sampling instead of fixed uniform random noise.
 // Original mode preserves V4.1's exact random method for an honest A/B comparison.
 const choice=variationKey||$('ai-variation').value;
 const original=choice==='original',noiseScale=original?0.667:(variationValue===null?Number(choice):variationValue);
 let spareNoise=null;
 function randomNormal(){
  if(spareNoise!==null){const v=spareNoise;spareNoise=null;return v;}
  let x,y,s;
  do{x=2*Math.random()-1;y=2*Math.random()-1;s=x*x+y*y;}while(s>=1||s<=1e-12);
  const factor=Math.sqrt(-2*Math.log(s)/s);
  spareNoise=y*factor;return x*factor;
 }
 let f=0;
 for(let i=0;i<amount.length;i++){
  for(let j=0;j<amount[i];j++){
   for(let c=0;c<channels;c++){
    const k=c*n+i;
    const noise=original?(Math.random()*2-1):randomNormal();
    zp[c*frames+f]=means[k]+Math.exp(Math.min(4,logs[k]))*noise*noiseScale;
   }
   f++;
  }
 }
 const flow=await aiModels.flow.run({z_p:new ort.Tensor('float32',zp,[1,channels,frames]),y_mask:new ort.Tensor('float32',new Float32Array(frames).fill(1),[1,1,frames]),g:enc.g});const audio=await aiModels.decoder.run({z:flow.z,g:enc.g});return addInternalParagraphBreaths(applyProsodyEnvelope(audio.audio.data,amount,weights,cue,aiConfig.sample_rate||24000),amount,weights,cue,aiConfig.sample_rate||24000);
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

async function createAI(previewOnly=false){
 if(!aiReady){show('AI setup is still running. If it failed, tap Retry AI Setup.','warn');return;}
 if(activeGeneration)return;
 const text=previewOnly?VOICE_PREVIEW_SCRIPT:$('text').value.trim();
 if(!text){show('Enter Vietnamese text first.','warn');return;}
 if(!usingBackgroundWorker) {show('Background worker is required. Tap Retry AI Setup.','bad');return;}
 const token=++ttsToken,policy=performancePolicy();
 activeGeneration=true;
 $('play').disabled=true;$('preview-cast').disabled=true;$('cancel-ai').disabled=false;
 document.body.classList.add('synth-working');
 const variation=$('ai-variation').value;
 const chosenCastId=activeVoiceId,chosenDialect=activeDialect,chosenVoiceType=activeVoiceType,chosenStyleId=activeStyleId,chosenVariantId=activeVariantId,profile=voiceFor(chosenCastId),style=styleFor(chosenStyleId),variant=variantFor(chosenVariantId),cast=voiceCastSettings();
 const pitchFactor=Math.pow(2,cast.pitch/12);
 const settings={speaker:profile.speaker,tempo:voiceTempo(profile,style,variant)/pitchFactor,
  targetTempo:voiceTempo(profile,style,variant),
  variation,variationValue:variation==='original'?.667:Math.max(.1,Number(variation)||.50)*profile.variation*voiceTypeFor(chosenVoiceType).variation*style.variation,
  cast,tuning:readStudioTuning()};
 let s=null;
 const archive=new ChunkRecordingArchive();
 // Storage initialization overlaps text preparation instead of delaying the
 // first neural inference pass.
 const archiveReady=archive.initialize();
 try{
  engine('Preparing speech off the UI thread…');
  const prepared=await preprocessScript({text,chunk:policy.chunk,firstChunk:policy.firstChunk,
   controls:{'pronunciation-rules':$('pronunciation-rules').value,
    'auto-english':$('auto-english').checked,'acronym-style':$('acronym-style').value,
    'prosody-mode':$('prosody-mode').value,'human-mode':$('human-mode').value,
    'punct-mode':$('punct-mode').value,'clarity-mode':$('clarity-mode').value},
   pauses:readPauseSettings(),tuning:settings.tuning});
  if(token!==ttsToken)throw Error('Cancelled');
  const segments=prepared.segments,spokenSegments=prepared.spoken,deliveryPlan=prepared.delivery;
  if(!segments.length)throw Error('The script has no speakable text.');
  if(segments.length>policy.maxSegments)
   throw Error('The script contains '+segments.length+' chunks. Limit is '+policy.maxSegments+'. Split the script.');
  s=await beginOfflineRecording(segments,token,archive,archiveReady);
  if(token!==ttsToken)throw Error('Cancelled');
  s.delivery=deliveryPlan;
  $('ai-performance-metrics').textContent=segments.length+' chunks planned · '+policy.label+' · '+
   prepared.adaptedEnglish+' English adaptations · '+prepared.adaptedAbbr+' acronyms · '+
   prepared.focusCount+' focus spans · '+prepared.humanDetails+' speech details';
  engine('Generating complete Vietnamese voice-over…');
  const result=await synthesizeOnWorker(spokenSegments,settings,deliveryPlan);
  if(token!==ttsToken)throw Error('Cancelled');
  if(s.received!==segments.length)throw Error('One or more recording chunks did not arrive.');
  const storageWaitStart=performance.now();
  await Promise.all(s.pendingWrites);
  const storageFinalizeMs=performance.now()-storageWaitStart;
  if(token!==ttsToken)throw Error('Cancelled');
  aiSampleRate=result.sr;
  lastGeneratedLanguage='vi';
  generatedTempo=voiceTempo(profile,style,variant);lastGeneratedCast=settings.cast;lastGeneratedCastId=chosenCastId;lastGeneratedStyleId=chosenStyleId;lastGeneratedVariantId=chosenVariantId;lastGeneratedDialect=chosenDialect;lastGeneratedVoiceType=chosenVoiceType;
  if(s.archive&&!s.archiveFailure&&s.archive.count===segments.length){
   completedRecording={archive:s.archive,total:segments.length,sr:result.sr,cast:settings.cast,
    performance:{elapsed:result.elapsed,synthMs:result.synthMs,storageFinalizeMs,timings:s.timings,cacheHits:s.cacheHits,audioSeconds:s.audioSeconds}};
   $('ai-audio').classList.remove('hidden');
   updateAudioInfo();updateQualityMeter();
  }else if(s.archiveFailure){show('Speech generated, but the recording archive failed: '+s.archiveFailure.message+'. WAV export is not available.','warn');}
  $('step-3').classList.add('on');
  progress('Complete voice-over generated and archived',100);
  engine('Vietnamese voice-over ready','good');
  const stages=Object.entries(s.timings).filter(([name])=>name!=='cadenceLimited').sort((a,b)=>b[1]-a[1]).slice(0,3)
   .map(([name,ms])=>name+' '+(ms/1000).toFixed(1)+'s').join(' · ');
  $('ai-performance-metrics').textContent='Generation '+result.elapsed.toFixed(1)+'s · neural + voice processing '+
   (result.synthMs/1000).toFixed(1)+'s · RTF '+(result.synthMs/1000/Math.max(.001,result.audioSeconds)).toFixed(2)+
   ' · storage finalization '+(storageFinalizeMs/1000).toFixed(2)+'s · '+result.cacheHits+' reused'+(stages?' · '+stages:'');
  $('generation-state').textContent='READY';$('generation-state').className='';
  $('generation-progress').textContent=segments.length+' / '+segments.length+' chunks complete · playback unlocked';
  $('generation-metrics').textContent=GlobalTVRefinement.pace(settings.targetTempo).toFixed(1)+' estimated WPM speech target · '+(spokenSegments.reduce((sum,text)=>sum+GlobalTVRefinement.words(text),0)*60/Math.max(.001,result.audioSeconds)).toFixed(1)+' estimated WPM including pauses · '+(s.timings.cadenceLimited?'Some phrases reached natural-duration limits · ':'')+
   (stages||'stage timing unavailable')+' · archive '+s.archive.mode;
  if(!s.archiveFailure){
   show('Complete voice-over ready. Starting playback…','good');
   await renderAudio(true);
  }
  recordingSession=null;
 }catch(e){
  if(e.message!=='Cancelled'){
   console.error(e);engine('AI synthesis error','bad');show('Could not finish speech: '+e.message,'bad');
  }else{engine('AI generation cancelled');show('Voice-over generation stopped. The model remains ready.');}
  if(s?.archive)Promise.allSettled([s.archiveReady,...s.pendingWrites]).then(()=>s.archive.clear()).catch(()=>{});
  else archiveReady.then(()=>archive.clear()).catch(()=>{});
  stopRecordingSession();
 }finally{
  activeGeneration=false;$('play').disabled=!aiReady&&voiceLanguage!=='en';$('preview-cast').disabled=!aiReady||voiceLanguage==='en';
  $('cancel-ai').disabled=true;document.body.classList.remove('synth-working');
  applyVoiceLanguage();
 }
}
async function createEnglishAI(previewOnly=false){
 if(voiceLanguage!=='en'){show('Select English in Voice language before generating with Kokoro.','warn');return;}
 if(activeGeneration)return;
 const text=previewOnly?ENGLISH_PREVIEW_SCRIPT:$('text').value.trim();
 if(!text){show('Enter English text first.','warn');return;}
 const policy=performancePolicy(),segments=prepareEnglishSegments(text,policy.chunk);
 if(!segments.length){show('Enter English text first.','warn');return;}
 if(segments.length>policy.maxSegments){show('The script contains '+segments.length+' chunks. Limit is '+policy.maxSegments+'. Split the script.','bad');return;}
 const voice=$('english-voice').value,speed=Number($('english-speed').value)||1;
 const settings={voice,speed};
 const token=++ttsToken;
 activeGeneration=true;
 $('play').disabled=true;$('english-preview').disabled=true;$('cancel-ai').disabled=false;
 $('voice-language').disabled=true;$('english-voice').disabled=true;$('english-speed').disabled=true;
 document.body.classList.add('synth-working');
 let s=null;
 const archive=new ChunkRecordingArchive(),archiveReady=archive.initialize();
 try{
  engine('Preparing open-weight English model…');
  workerStatus('Starting Kokoro browser inference…');
  $('english-voice-status').textContent=englishReady?'Kokoro is ready; preparing text…':'Downloading and initializing Kokoro for first use…';
  await initializeEnglishBackgroundAI();
  if(token!==ttsToken)throw Error('Cancelled');
  s=await beginOfflineRecording(segments,token,archive,archiveReady);
  if(token!==ttsToken)throw Error('Cancelled');
  $('ai-performance-metrics').textContent=segments.length+' English chunks planned · '+policy.label+' · '+ENGLISH_VOICE_LABELS[voice]+' · speed '+speed.toFixed(2)+'×';
  engine('Generating English voice-over with Kokoro…');
  const result=await synthesizeEnglishOnWorker(segments,settings);
  if(token!==ttsToken)throw Error('Cancelled');
  if(s.received!==segments.length)throw Error('One or more English audio chunks did not arrive.');
  const storageWaitStart=performance.now();
  await Promise.all(s.pendingWrites);
  const storageFinalizeMs=performance.now()-storageWaitStart;
  if(token!==ttsToken)throw Error('Cancelled');
  aiSampleRate=result.sr;
  lastGeneratedLanguage='en';lastEnglishVoice=voice;lastEnglishSpeed=speed;generatedTempo=speed;
  if(s.archive&&!s.archiveFailure&&s.archive.count===segments.length){
   completedRecording={archive:s.archive,total:segments.length,sr:result.sr,cast:null,
    performance:{elapsed:result.elapsed,synthMs:result.synthMs,storageFinalizeMs,timings:s.timings,cacheHits:0,audioSeconds:s.audioSeconds}};
   $('ai-audio').classList.remove('hidden');updateAudioInfo();updateQualityMeter();
  }else if(s.archiveFailure){show('English speech generated, but the recording archive failed: '+s.archiveFailure.message+'. WAV export is not available.','warn');}
  $('step-3').classList.add('on');progress('Complete English voice-over generated and archived',100);
  engine('English voice-over ready · Kokoro on-device','good');
  $('ai-performance-metrics').textContent='Generation '+result.elapsed.toFixed(1)+'s · Kokoro inference '+(result.synthMs/1000).toFixed(1)+'s · RTF '+(result.synthMs/1000/Math.max(.001,result.audioSeconds)).toFixed(2)+' · storage finalization '+(storageFinalizeMs/1000).toFixed(2)+'s';
  $('generation-state').textContent='READY';$('generation-state').className='';
  $('generation-progress').textContent=segments.length+' / '+segments.length+' English chunks complete · playback unlocked';
  const spokenWords=GlobalTVRefinement.words(segments.join(' '));
  $('generation-metrics').textContent=spokenWords+' English words · '+(spokenWords*60/Math.max(.001,result.audioSeconds)).toFixed(1)+' estimated WPM including pauses · Kokoro q8 WASM · archive '+s.archive.mode;
  if(!s.archiveFailure){show('Complete English voice-over ready. Starting playback…','good');await renderAudio(true);}
  recordingSession=null;
 }catch(error){
  if(error.message!=='Cancelled'){
   console.error(error);engine('English synthesis error','bad');show('Could not finish English speech: '+error.message,'bad');
  }else{engine('English generation cancelled');show('English voice-over generation stopped. The Kokoro model remains ready if setup completed.');}
  if(s?.archive)Promise.allSettled([s.archiveReady,...s.pendingWrites]).then(()=>s.archive.clear()).catch(()=>{});
  else archiveReady.then(()=>archive.clear()).catch(()=>{});
  stopRecordingSession();
 }finally{
  activeGeneration=false;$('cancel-ai').disabled=true;document.body.classList.remove('synth-working');
  applyVoiceLanguage();
 }
}
function startSpeechFromGesture(previewOnly=false){
 if(voiceLanguage==='en')createEnglishAI(previewOnly);
 else createAI(previewOnly);
}
async function saveWAV(){
 if(!completedRecording){show('No stored WAV is available. Generate the voice-over first.','warn');return;}
 const button=$('save-wav');if(button.disabled)return;
 const record=completedRecording,bits=Number($('ai-export-bits').value);
 button.disabled=true;show('Encoding '+bits+'-bit WAV progressively from archived chunks…');
 try{
  const blob=await archivedRecordingWAV(record,bits);
  if(record!==completedRecording)throw Error('Recording changed during export.');
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;
  const voiceFileLabel=lastGeneratedLanguage==='en'?'English_'+lastEnglishVoice:
   lastGeneratedDialect+'_'+lastGeneratedVoiceType+'_'+lastGeneratedCastId+'_'+lastGeneratedVariantId+'_Enhanced_'+speedLabel(generatedTempo).replace('×','x')+'tempo';
  a.download='GlobalTV_'+voiceFileLabel+'_'+bits+'bit_'+new Date().toISOString().slice(0,10)+'.wav';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),120000);
  show('Saving complete '+bits+'-bit WAV. All original pause intervals are preserved.','good');
 }catch(e){show('WAV export failed: '+e.message,'bad');}
 finally{button.disabled=false;}
}

// Five distinct native V-TTS speaker embeddings from tts_config.json.
// Each is offered with the same independent 5 x 5 pitch/tempo matrix.
// Five trained people; six vocal types per dialect and 25 matrix cells are derived, not additional trained people.
// SF=1 and SM=3 are Southern; NF=0, NM1=2, NM2=4 are Northern.
// Studio names are aliases only, not the real training actors.
const VOICE_IDENTITIES=Object.freeze({
 sf:{speaker:1,code:'SF',alias:'Lan',gender:'female',dialect:'Southern',type:'SOFT & CLEAR',short:'Mid-bright · expressive',description:'Southern Vietnamese woman, with a smooth mid-bright register and balanced articulation.',pitch:.42,body:1.08,presence:1.03,dynamics:.10,variation:1.00},
 nf:{speaker:0,code:'NF',alias:'Vy',gender:'female',dialect:'Northern',type:'BRIGHT & QUICK',short:'Higher · lively',description:'Different trained Northern Vietnamese woman, brighter and naturally paired with a quicker default pace.',pitch:1.06,body:.99,presence:1.09,dynamics:.09,variation:1.04},
 sm:{speaker:3,code:'SM',alias:'Nam',gender:'male',dialect:'Southern',type:'WARM & STEADY',short:'Low-mid · relaxed',description:'Southern Vietnamese man, with a warm lower register and measured natural pacing.',pitch:-.32,body:1.16,presence:1.02,dynamics:.13,variation:.97},
 nm1:{speaker:2,code:'NM1',alias:'Minh',gender:'male',dialect:'Northern',type:'CLEAR & DIRECT',short:'Mid-low · focused',description:'Different trained Northern Vietnamese man, with a clear focused delivery and moderate pace.',pitch:-.04,body:1.05,presence:1.12,dynamics:.11,variation:1.01},
 nm2:{speaker:4,code:'NM2',alias:'Bảo',gender:'male',dialect:'Northern',type:'DEEP & CALM',short:'Lower · grounded',description:'Another trained Northern Vietnamese man with a darker register; the shared cadence keeps delivery measured.',pitch:-1.14,body:1.22,presence:.94,dynamics:.14,variation:.93}
});
// Six vocal-register types PER dialect, derived from the five trained identities.
// The trained source controls the regional accent; vocal type controls a
// moderate register shift and low/high-frequency tonal shaping. These do not
// represent extra neural actors. Types and delivery/reading style are separate.
const VOICE_TYPES=Object.freeze({
 bass:    {name:'Bass',     gender:'male',   register:'Low / full',    tagline:'Deep, weighty resonance',pitch:-.49,body:1.20,presence:.88,dynamics:.03,variation:.95},
 baritone:{name:'Baritone', gender:'male',   register:'Mid-low',      tagline:'Warm, rounded authority',pitch:0,  body:1.09,presence:1.00,dynamics:.01,variation:1.00},
 tenor:   {name:'Tenor',    gender:'male',   register:'Higher / clear',tagline:'Open, forward clarity',pitch:.43,body:.94,presence:1.16,dynamics:.02,variation:1.02},
 alto:    {name:'Alto',     gender:'female', register:'Low / smooth',  tagline:'Velvety, dark coloration',pitch:-.55,body:1.16,presence:.91,dynamics:.02,variation:.97},
 mezzo:   {name:'Mezzo',    gender:'female', register:'Medium / warm', tagline:'Natural, balanced tone',pitch:-.10,body:1.04,presence:1.03,dynamics:.01,variation:1.00},
 soprano: {name:'Soprano',  gender:'female', register:'High / bright',tagline:'Light, bright articulation',pitch:.32,body:.92,presence:1.16,dynamics:.02,variation:1.03}
});
const DIALECT_VOICE_SOURCES=Object.freeze({
 Southern:Object.freeze({bass:'sm',baritone:'sm',tenor:'sm',alto:'sf',mezzo:'sf',soprano:'sf'}),
 Northern:Object.freeze({bass:'nm2',baritone:'nm1',tenor:'nm1',alto:'nf',mezzo:'nf',soprano:'nf'})
});
const DEFAULT_DIALECT='Southern',DEFAULT_VOICE_TYPE='mezzo';
function sourceForDialectType(dialect,type){
 return DIALECT_VOICE_SOURCES[dialect]?.[type]||DIALECT_VOICE_SOURCES[DEFAULT_DIALECT][DEFAULT_VOICE_TYPE];
}
function voiceTypeFor(type){return VOICE_TYPES[type]||VOICE_TYPES[DEFAULT_VOICE_TYPE];}
function legacyIdentityToSelection(id){
 const v=VOICE_IDENTITIES[id]||VOICE_IDENTITIES.sf;
 return {dialect:v.dialect,type:id==='nm2'?'bass':v.gender==='female'?'mezzo':'baritone'};
}
// V5.36.7: 5 pitch columns x 5 ABSOLUTE tempo rows (1.20 through 1.60).
// The pitch adjustment is deliberately moderate to protect Vietnamese tones.
// The neural speaker identity and reading style stay independent.
const PITCH_GRID_COLUMNS=Object.freeze([
 {name:'Low',short:'Low',semitones:-.80},
 {name:'Medium-Low',short:'Med-low',semitones:-.40},
 {name:'Medium',short:'Medium',semitones:0},
 {name:'Medium-High',short:'Med-high',semitones:.40},
 {name:'High',short:'High',semitones:.80}
]);
const TEMPO_GRID_ROWS=Object.freeze([1.20,1.30,1.40,1.50,1.60]);
const VOICE_VARIANTS=Object.freeze(Object.fromEntries(TEMPO_GRID_ROWS.flatMap((tempo,row)=>
 PITCH_GRID_COLUMNS.map((col,column)=>{
  const key=`p${column}_t${Math.round(tempo*100)}`;
  return [key,Object.freeze({name:col.name+' Pitch · '+speedLabel(tempo)+'',
   code:String(row*5+column+1).padStart(2,'0'),pitchName:col.name,
   pitchShift:col.semitones,tempo,tempoRow:row,pitchColumn:column,
   description:col.name+' relative register, fixed '+speedLabel(tempo)+' voice tempo. Same trained speaker.'})];
 }))));
const DEFAULT_GRID_ID='p2_t140';
// Deterministic migration from the five diagonal presets in v5.36.5.
const LEGACY_VARIANT_TO_GRID=Object.freeze({deep:'p0_t120',mellow:'p1_t130',
 natural:'p2_t140',bright:'p3_t150',lively:'p4_t160'});
const READING_STYLES=Object.freeze({
 news:{name:'Evening News',type:'BROADCAST',short:'Clear · authoritative',description:'Balanced television newscast: measured, composed and highly intelligible.',tempoFactor:1.00,pitch:0,body:1.08,presence:1.06,dynamics:.23,variation:.98,prosody:'natural'},
 headlines:{name:'Breaking Headlines',type:'NEWS',short:'Fast · urgent',description:'Faster, sharper headlines with firmer emphasis and more forward clarity.',tempoFactor:1.12,pitch:.07,body:.97,presence:1.16,dynamics:.29,variation:1.05,prosody:'expressive'},
 conversation:{name:'Conversation',type:'EVERYDAY',short:'Easy · natural',description:'Relaxed conversation, gentle inflection and ordinary speech rhythm.',tempoFactor:.98,pitch:0,body:1.04,presence:.99,dynamics:.07,variation:1.07,prosody:'natural'},
 documentary:{name:'Documentary',type:'NARRATION',short:'Slow · precise',description:'Methodical factual narration, with careful cadence and space for details.',tempoFactor:.90,pitch:-.06,body:1.14,presence:1.01,dynamics:.16,variation:.94,prosody:'documentary'},
 morning:{name:'Morning Radio',type:'RADIO',short:'Lively · friendly',description:'Warm, upbeat radio presentation with bright articulation.',tempoFactor:1.07,pitch:.09,body:.99,presence:1.12,dynamics:.11,variation:1.10,prosody:'expressive'},
 story:{name:'Storytelling',type:'STORY',short:'Dramatic · vivid',description:'Expressive scenes, suspense, gentle emphasis and cinematic pacing.',tempoFactor:.95,pitch:-.02,body:1.13,presence:1.07,dynamics:.16,variation:1.10,prosody:'story'},
 audiobook:{name:'Audiobook',type:'LONG FORM',short:'Steady · intimate',description:'Consistent, unhurried long-form reading with soft dynamics.',tempoFactor:.93,pitch:-.05,body:1.13,presence:.96,dynamics:.10,variation:.96,prosody:'restrained'},
 poetry:{name:'Spoken Poetry',type:'SPOKEN WORD',short:'Lyrical · slower',description:'Measured rhythmic spoken poetry; does not synthesize singing.',tempoFactor:.84,pitch:.03,body:1.11,presence:.95,dynamics:.12,variation:.99,prosody:'poetry'},
 podcast:{name:'Podcast',type:'DISCUSSION',short:'Warm · engaging',description:'Conversational explanatory podcast delivery with approachable energy.',tempoFactor:1.01,pitch:.03,body:1.08,presence:1.06,dynamics:.09,variation:1.07,prosody:'natural'},
 latenight:{name:'Late-Night Radio',type:'RADIO',short:'Quiet · reflective',description:'Lower-key intimate style, slower and more reserved.',tempoFactor:.89,pitch:-.08,body:1.18,presence:.91,dynamics:.14,variation:.93,prosody:'restrained'}
});
// Compatibility with the old 20 style-as-voice keys. Native actor is retained.
const LEGACY_CAST_TO_STYLE=Object.freeze({
 sf_anchor:'news',sm_anchor:'news',sf_headlines:'headlines',sm_headlines:'headlines',
 sf_morning:'morning',sm_morning:'morning',sf_talk:'conversation',sm_talk:'conversation',
 sf_evening:'latenight',sm_night:'latenight',sf_documentary:'documentary',sm_documentary:'documentary',
 sf_story:'story',sm_story:'story',sf_audiobook:'audiobook',sm_audiobook:'audiobook',
 sf_poetry:'poetry',sm_poetry:'poetry',sf_podcast:'podcast',sm_podcast:'podcast'
});
const CAST_STORAGE_KEY='globaltv-vtts-broadcast-voice-cast-v53';
const IDENTITY_STORAGE_KEY='globaltv-vtts-native-speaker-v5364';
const READING_STYLE_STORAGE_KEY='globaltv-vtts-reading-style-v5364';
const LEGACY_VOICE_VARIANT_STORAGE_KEY='globaltv-vtts-voice-variant-v5365';
const VOICE_VARIANT_STORAGE_KEY='globaltv-vtts-voice-matrix-v5367';
const VOICE_DIALECT_STORAGE_KEY='globaltv-vtts-dialect-v5368';
const VOICE_TYPE_STORAGE_KEY='globaltv-vtts-vocal-type-v5368';
const VOICE_PREVIEW_SCRIPT='Kính chào quý vị. Đây là Global TV, bản tin hôm nay.';
let activeDialect=DEFAULT_DIALECT,activeVoiceType=DEFAULT_VOICE_TYPE;
let activeVoiceId='sf',activeStyleId='news',activeVariantId=DEFAULT_GRID_ID,lastGeneratedCast=null,lastGeneratedCastId='sf',lastGeneratedVariantId=DEFAULT_GRID_ID;
let lastGeneratedDialect=DEFAULT_DIALECT,lastGeneratedVoiceType=DEFAULT_VOICE_TYPE;
const voiceFor=id=>VOICE_IDENTITIES[id]||VOICE_IDENTITIES.sf;
const styleFor=id=>READING_STYLES[id]||READING_STYLES.news;
const variantFor=id=>VOICE_VARIANTS[id]||VOICE_VARIANTS[LEGACY_VARIANT_TO_GRID[id]]||VOICE_VARIANTS[DEFAULT_GRID_ID];
// Preserve old callsites (WAV filenames and recording display) without
// collapsing distinct neural speaker identities back into reading styles.
const castFor=id=>voiceFor(id);
function profilePitch(v=voiceFor(activeVoiceId),s=styleFor(activeStyleId),variant=variantFor(activeVariantId),t=readStudioTuning()){
 return Math.max(-2.25,Math.min(2.25,v.pitch+voiceTypeFor(activeVoiceType).pitch+s.pitch+variant.pitchShift+t.pitchOffset));
}
function voiceCastSettings(){
 const v=voiceFor(activeVoiceId),s=styleFor(activeStyleId),t=readStudioTuning(),type=voiceTypeFor(activeVoiceType);
 const variant=variantFor(activeVariantId);
 const pitch=profilePitch(v,s,variant,t);
 return {pitch,tempoGain:voiceTempoGain(variant,t),body:v.body*type.body*s.body*t.bodyPercent/100,
  presence:v.presence*type.presence*s.presence*t.presencePercent/100,
  dynamics:Math.min(.60,s.dynamics*t.dynamicsPercent/100+v.dynamics*.30+type.dynamics)};
}
function voiceTempo(voice=voiceFor(activeVoiceId),style=styleFor(activeStyleId),variant=variantFor(activeVariantId)){
 // Fixed grid row is the absolute voice pace. Speaker, pitch, reading style and
 // previous tempo multipliers must not push a 1.2–1.6 selection out of range.
 const rate=Number(variant?.tempo);
 return Math.max(1.2,Math.min(1.6,Number.isFinite(rate)?rate:1.4));
}
// Every tempo row gets a corresponding peak-safe gain (same for all five pitches).
// At the default 72% floor: 72, 79, 86, 93, 100% for 1.20 to 1.60x.
function voiceTempoGain(variant=variantFor(activeVariantId),t=readStudioTuning()){
 if(t?.tempoGainEnabled===false)return 1;
 const entered=Number(t?.tempoGainMinPercent);
 const floor=Number.isFinite(entered)?Math.max(60,Math.min(100,entered)):72;
 const index=Number(variant?.tempoRow);
 const row=Number.isFinite(index)?Math.max(0,Math.min(4,index)):2;
 return (floor+(100-floor)*row/4)/100;
}
function gainLabel(factor){return Math.round(factor*100)+'%';}
function speedLabel(rate){return (260+(Math.max(1.2,Math.min(1.6,Number(rate)||1.4))-1.2)*25).toFixed(1).replace(/\.0$/,'')+' WPM';}
function renderVoiceCast(){
 const picked=voiceFor(activeVoiceId),style=styleFor(activeStyleId),variant=variantFor(activeVariantId);
 const type=voiceTypeFor(activeVoiceType),source=sourceForDialectType(activeDialect,activeVoiceType);
 $('ai-cast').value=source;
 $('ai-speaker').value=String(picked.speaker);
 for(const dialect of Object.keys(DIALECT_VOICE_SOURCES)){
  const b=$('dialect-'+dialect.toLowerCase());
  b.classList.toggle('selected',dialect===activeDialect);
  b.setAttribute('aria-pressed',String(dialect===activeDialect));
 }
 const container=$('voice-type-grid');container.replaceChildren();
 for(const [id,option] of Object.entries(VOICE_TYPES)){
  const native=voiceFor(sourceForDialectType(activeDialect,id)),isSelected=id===activeVoiceType;
  const btn=document.createElement('button');btn.type='button';
  btn.className='voice-type-choice'+(isSelected?' selected':'');
  btn.setAttribute('aria-pressed',String(isSelected));
  btn.setAttribute('aria-label',activeDialect+' '+option.name+' '+option.gender+' voice type, from native '+native.alias+' '+native.code);
  const category=document.createElement('span');category.className='type-category';category.textContent=option.gender==='male'?'Male register':'Female register';
  const title=document.createElement('strong');title.textContent=option.name;
  const hint=document.createElement('small');hint.textContent=option.tagline+' · '+option.register;
  const speaker=document.createElement('span');speaker.className='voice-source';speaker.textContent='Source: '+native.alias+' · '+native.code;
  btn.append(category,title,hint,speaker);btn.onclick=()=>chooseVoiceType(id,true);
  container.append(btn);
 }
 $('cast-selected-name').textContent=activeDialect+' · '+type.name+' ('+type.gender+')';
 $('cast-selected-description').textContent=type.tagline+'; derived from '+picked.alias+' ('+picked.code+'), a trained '+activeDialect.toLowerCase()+' speaker. Reading: '+style.name+'.';
 const pitch=voiceCastSettings().pitch;
 $('cast-selected-meta').textContent='Native '+picked.code+' (ID '+picked.speaker+') · Grid '+variant.code+' / '+variant.pitchName+' · '+speedLabel(voiceTempo())+' tempo · '+gainLabel(voiceTempoGain(variant))+' gain · '+(pitch>=0?'+':'')+pitch.toFixed(2)+' st effective pitch';
}
function renderVoiceVariants(){
 const container=$('variant-grid');if(!container)return;
 container.replaceChildren();
 const picked=voiceFor(activeVoiceId),style=styleFor(activeStyleId),tuning=readStudioTuning();
 const corner=document.createElement('span');corner.className='variant-axis-corner';
 corner.textContent='TEMPO + GAIN ↓ / PITCH →';container.append(corner);
 for(const col of PITCH_GRID_COLUMNS){
  const head=document.createElement('span');head.className='variant-axis-column';
  head.textContent=col.short;head.title=col.name+' pitch';container.append(head);
 }
 for(const tempo of TEMPO_GRID_ROWS){
  const label=document.createElement('span');label.className='variant-axis-row';
  const pace=document.createElement('strong');pace.textContent=speedLabel(tempo)+'';
  const level=document.createElement('small');level.textContent=gainLabel(voiceTempoGain(variantFor(`p2_t${Math.round(tempo*100)}`),tuning))+' gain';
  label.append(pace,level);container.append(label);
  for(let column=0;column<PITCH_GRID_COLUMNS.length;column++){
   const id=`p${column}_t${Math.round(tempo*100)}`,v=variantFor(id),active=id===activeVariantId;
   const btn=document.createElement('button');btn.type='button';
   btn.className='variant-choice'+(active?' selected':'');
   btn.setAttribute('aria-pressed',String(active));
   btn.setAttribute('aria-label',activeDialect+' '+voiceTypeFor(activeVoiceType).name+' · '+v.pitchName+' pitch · '+speedLabel(tempo)+' tempo · '+gainLabel(voiceTempoGain(v,tuning))+' output gain');
   btn.title=picked.alias+' · '+v.name+' · '+gainLabel(voiceTempoGain(v,tuning))+' volume · '+(v.pitchShift>=0?'+':'')+v.pitchShift.toFixed(2)+' semitones';
   const index=document.createElement('strong');index.textContent=v.code;
   const note=document.createElement('small');note.textContent=(v.pitchShift>=0?'+':'')+v.pitchShift.toFixed(1)+' st';
   btn.append(index,note);btn.onclick=()=>chooseVoiceVariant(id,true);
   container.append(btn);
  }
 }
 const variant=variantFor(activeVariantId);
 $('variant-summary').textContent=activeDialect+' '+voiceTypeFor(activeVoiceType).name+' ('+picked.alias+') · '+variant.pitchName+' pitch ('+(variant.pitchShift>=0?'+':'')+
   variant.pitchShift.toFixed(2)+' st relative) · '+speedLabel(variant.tempo)+' target · '+gainLabel(voiceTempoGain(variant,tuning))+' volume'+(tuning.tempoGainEnabled?' linked to tempo':' (link off)')+' · trained speaker '+picked.code+
   '. Reading style: '+style.name+'. Select any of the 25 cells independently.';
}
function chooseVoiceVariant(id,announce=false){
 if(!VOICE_VARIANTS[id])return;
 activeVariantId=id;
 renderVoiceVariants();renderVoiceCast();renderReadingStyles();
 try{localStorage.setItem(VOICE_VARIANT_STORAGE_KEY,id);}catch(_e){}
 if(announce)show(activeDialect+' '+voiceTypeFor(activeVoiceType).name+' / '+variantFor(id).name+' · '+gainLabel(voiceTempoGain(variantFor(id)))+' volume selected. Dialect, voice type and reading style unchanged.','good');
}
function renderReadingStyles(){
 const container=$('reading-style-grid');if(!container)return;
 container.replaceChildren();
 for(const [id,s] of Object.entries(READING_STYLES)){
  const btn=document.createElement('button');btn.type='button';
  btn.className='style-choice'+(id===activeStyleId?' selected':'');
  btn.setAttribute('aria-pressed',String(id===activeStyleId));
  btn.setAttribute('aria-label','Reading style '+s.name);
  const category=document.createElement('span');category.className='cast-type';category.textContent=s.type;
  const title=document.createElement('strong');title.textContent=s.name;
  const small=document.createElement('small');small.textContent=s.short;
  btn.append(category,title,small);btn.onclick=()=>chooseReadingStyle(id,true,true);container.append(btn);
 }
 const s=styleFor(activeStyleId);
 $('reading-style-name').textContent=s.name;
 $('reading-style-description').textContent=s.description;
 $('reading-style-meta').textContent='Applies to '+activeDialect+' '+voiceTypeFor(activeVoiceType).name+' / '+variantFor(activeVariantId).name+' · '+speedLabel(voiceTempo())+' pace · dialect and voice type unchanged';
}
function persistVoiceIdentity(){
 try{
  localStorage.setItem(IDENTITY_STORAGE_KEY,activeVoiceId);
  localStorage.setItem(VOICE_DIALECT_STORAGE_KEY,activeDialect);
  localStorage.setItem(VOICE_TYPE_STORAGE_KEY,activeVoiceType);
 }catch(_e){}
}
function selectDialectType(dialect,type,announce=false){
 if(!DIALECT_VOICE_SOURCES[dialect]||!VOICE_TYPES[type])return;
 activeDialect=dialect;activeVoiceType=type;
 activeVoiceId=sourceForDialectType(dialect,type);
 renderVoiceCast();renderVoiceVariants();renderReadingStyles();persistVoiceIdentity();
 if(announce)show(dialect+' '+voiceTypeFor(type).name+' selected, using native '+voiceFor(activeVoiceId).alias+'. The pitch/tempo matrix and '+styleFor(activeStyleId).name+' reading style remain unchanged.','good');
}
function chooseDialect(dialect,announce=false){selectDialectType(dialect,activeVoiceType,announce);}
function chooseVoiceType(type,announce=false){selectDialectType(activeDialect,type,announce);}
// Backward-compatible entrypoint for imported v5.36.7 voice identities.
function chooseVoice(id,announce=false){
 if(!VOICE_IDENTITIES[id])return;
 const selection=legacyIdentityToSelection(id);
 selectDialectType(selection.dialect,selection.type,announce);
}
function chooseReadingStyle(id,announce=false,syncExpression=true){
 if(!READING_STYLES[id])return;
 activeStyleId=id;
 if(syncExpression){
  const el=$('prosody-mode');if(el)el.value=styleFor(id).prosody;
  try{localStorage.setItem(PROSODY_KEY,styleFor(id).prosody);}catch(_e){}
  if(typeof updateProsodyPlan==='function')updateProsodyPlan();
 }
 renderReadingStyles();renderVoiceCast();renderVoiceVariants();
 try{localStorage.setItem(READING_STYLE_STORAGE_KEY,id);}catch(_e){}
 if(announce)show(styleFor(id).name+' reading style selected for '+voiceFor(activeVoiceId).alias+'. Voice identity is unchanged.','good');
}
function initVoiceCast(){
 try{
  const previous=localStorage.getItem(CAST_STORAGE_KEY);
  const savedVoice=localStorage.getItem(IDENTITY_STORAGE_KEY);
  const savedStyle=localStorage.getItem(READING_STYLE_STORAGE_KEY);
  const savedVariant=localStorage.getItem(VOICE_VARIANT_STORAGE_KEY);
  const savedDialect=localStorage.getItem(VOICE_DIALECT_STORAGE_KEY);
  const savedType=localStorage.getItem(VOICE_TYPE_STORAGE_KEY);
  if(savedDialect&&DIALECT_VOICE_SOURCES[savedDialect]&&savedType&&VOICE_TYPES[savedType]){
   activeDialect=savedDialect;activeVoiceType=savedType;
  }else if(savedVoice&&VOICE_IDENTITIES[savedVoice]){
   const migrated=legacyIdentityToSelection(savedVoice);
   activeDialect=migrated.dialect;activeVoiceType=migrated.type;
  }else if(previous&&LEGACY_CAST_TO_STYLE[previous]){
   activeDialect='Southern';activeVoiceType=previous.startsWith('sm_')?'baritone':'mezzo';
  }
  activeVoiceId=sourceForDialectType(activeDialect,activeVoiceType);
  const previousVariant=localStorage.getItem(LEGACY_VOICE_VARIANT_STORAGE_KEY);
  if(savedVariant&&VOICE_VARIANTS[savedVariant])activeVariantId=savedVariant;
  else if(previousVariant&&LEGACY_VARIANT_TO_GRID[previousVariant])activeVariantId=LEGACY_VARIANT_TO_GRID[previousVariant];
  if(savedStyle&&READING_STYLES[savedStyle])activeStyleId=savedStyle;
  else if(previous&&LEGACY_CAST_TO_STYLE[previous])activeStyleId=LEGACY_CAST_TO_STYLE[previous];
 }catch(_e){}
 renderVoiceCast();renderVoiceVariants();renderReadingStyles();
 $('dialect-southern').onclick=()=>chooseDialect('Southern',true);
 $('dialect-northern').onclick=()=>chooseDialect('Northern',true);
 $('preview-cast').onclick=()=>startSpeechFromGesture(true);
 persistVoiceIdentity();
}
function updateAudioInfo(){
 if(!completedRecording)return;
 const len=completedRecording.archive.samples/completedRecording.sr;
 if(lastGeneratedLanguage==='en')$('audio-info').textContent=`${len.toFixed(1)} s completed recording · English · ${ENGLISH_VOICE_LABELS[lastEnglishVoice]||lastEnglishVoice} · speed ${lastEnglishSpeed.toFixed(2)}× · playback 16-bit / export 16- or 24-bit WAV`;
 else $('audio-info').textContent=`${len.toFixed(1)} s completed recording · ${lastGeneratedDialect} ${voiceTypeFor(lastGeneratedVoiceType).name} (${voiceFor(lastGeneratedCastId).alias}) / ${variantFor(lastGeneratedVariantId).name} · ${styleFor(lastGeneratedStyleId).name} · tempo ${speedLabel(generatedTempo)} · playback 16-bit / export 16- or 24-bit WAV`;
}
let generatedTempo=1.40,lastGeneratedStyleId='news';
function applyVoiceTempoDefault(announce=false){
 const tempo=voiceTempo();
 if(announce)show('Voice and reading style are set. Speech tempo will be '+speedLabel(tempo)+' for the next recording.','good');
}
let autoSetupPromise=null;
function autoStartAI(){
 if(voiceLanguage==='en'){applyVoiceLanguage();return Promise.resolve(false);}
 if(aiReady){applyVoiceLanguage();return Promise.resolve(true);}
 if(autoSetupPromise)return autoSetupPromise;
 autoSetupPromise=(async()=>{
  const retry=$('retry-model');
  retry.classList.add('hidden');retry.disabled=true;
  $('play').disabled=true;$('play').textContent='⌛ PREPARING VIETNAMESE AI…';
  engine('Checking saved AI model…');
  show(hasEmbeddedModel()?'Checking the bundled AI model. It will restore locally and initialize automatically.':'Checking model files. The AI will download and initialize automatically. Please keep Chrome open.');
  try{
   const hasModel=await checkPack();
   if(hasModel){
    $('step-1').classList.add('on');progress('Saved model found · initializing automatically',100);
    show('Saved AI model found. Initializing automatically…');
    await initializeAI();
   }else{
    engine(hasEmbeddedModel()?'Restoring bundled Vietnamese AI model…':'Downloading Vietnamese AI model…');
    show(hasEmbeddedModel()?'Restoring the bundled five-speaker Vietnamese model locally. No network download is needed.':'Downloading the Vietnamese AI model automatically (about 195 MB on first setup). Keep this tab open and preferably use Wi-Fi.');
    await installAI();
   }
   if(!aiReady)throw new Error(($('notice').textContent||'Model download or initialization did not finish.').split('\n')[0]);
   if(voiceLanguage==='vi')applyVoiceLanguage();
   return true;
  }catch(e){
   console.warn('Automatic AI startup could not complete:',e);
   engine('AI startup needs attention','bad');
   show('Automatic AI setup could not finish: '+e.message+'\nTap Retry AI Setup after checking your connection and free phone memory.','bad');
   return false;
  }finally{
   retry.disabled=false;
   if(!aiReady&&voiceLanguage==='vi'){retry.classList.remove('hidden');$('play').textContent='⌛ AI SETUP REQUIRED';$('play').disabled=true;$('preview-cast').disabled=true;}
   else applyVoiceLanguage();
  }
 })().finally(()=>{autoSetupPromise=null});
 return autoSetupPromise;
}

// V5.10: editable, copy/paste-friendly sample studio. Saving is best-effort when
// a local HTML origin blocks browser storage.
function initSampleStudio(){
 const chooser=$('sample-choice'),editor=$('sample-text'),feedback=$('sample-feedback');
 const key='globaltv-sample-studio-v58';
 let personal='';try{personal=localStorage.getItem(key)||''}catch(_){}
 const load=()=>{const samples=voiceLanguage==='en'?ENGLISH_SAMPLES:SAMPLES;editor.value=chooser.value==='saved'?personal:(samples[chooser.value]||'');feedback.textContent='Edit freely; Use in Script applies only when you press it.';};
 chooser.addEventListener('change',load);load();
 function put(append){const value=editor.value.trim();if(!value){feedback.textContent='There is no sample text to insert.';return;}
  $('text').value=append?($('text').value.trim()?$('text').value.trim()+'\n'+value:value):value;
  count();updateScriptPreviews();feedback.textContent=append?'Sample appended to your script.':'Sample loaded into your script.';
  $('text').focus({preventScroll:true});}
 $('use-sample').onclick=()=>put(false);$('append-sample').onclick=()=>put(true);
 $('copy-sample').onclick=async()=>{try{await navigator.clipboard.writeText(editor.value);feedback.textContent='Copied sample text.';}
 catch(_){editor.focus();editor.select();feedback.textContent='Select all is ready. Use the phone Copy command.';}};
 $('paste-sample').onclick=async()=>{try{const pasted=await navigator.clipboard.readText();
   const p=editor.selectionStart,q=editor.selectionEnd;editor.setRangeText(pasted,p,q,'end');feedback.textContent='Pasted from clipboard. You can edit the sample.';}
 catch(_){editor.focus();feedback.textContent='Chrome blocked clipboard access. Long-press inside the sample and tap Paste.';}};
 $('save-sample').onclick=()=>{personal=editor.value;
  try{localStorage.setItem(key,personal);feedback.textContent='Your sample was saved in this browser.';}
  catch(_){feedback.textContent='Your sample is held for this session (browser storage unavailable).';}
  chooser.value='saved';};
}


// V5.38.0: numbered sections are authored in index.html. Keep their DOM stable
// so each saved control, label, worker binding and section link has one home.
function revealStudioSection(id,{updateHash=true,focus=true}={}){
 const target=document.getElementById(id);if(!target)return false;
 for(let el=target;el;el=el.parentElement){
  if(el.tagName==='DETAILS')el.open=true;
 }
 const index=document.getElementById('studio-index');
 if(index&&window.matchMedia('(max-width:1020px)').matches)index.open=false;
 if(updateHash){try{history.replaceState(null,'','#'+encodeURIComponent(id));}catch(_e){}}
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 requestAnimationFrame(()=>{
  target.scrollIntoView({behavior:reduced?'auto':'smooth',block:'start'});
  if(focus){
   const focusTarget=target.tagName==='DETAILS'?target.querySelector(':scope > summary'):target;
   if(focusTarget){focusTarget.setAttribute('tabindex','-1');focusTarget.focus({preventScroll:true});}
  }
 });
 return true;
}
function organizeStudioWorkflow(){
 const key='globaltv-v5369-section-layout';
 let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch(_e){}
 document.querySelectorAll('.studio-content details[id]').forEach(detail=>{
  if(typeof saved[detail.id]==='boolean')detail.open=saved[detail.id];
  detail.addEventListener('toggle',()=>{
   saved[detail.id]=detail.open;
   try{localStorage.setItem(key,JSON.stringify(saved));}catch(_e){}
  });
 });
 const index=document.getElementById('studio-index');
 const wide=window.matchMedia('(min-width:1021px)');
 if(index){
  index.open=wide.matches;
  wide.addEventListener('change',()=>{index.open=wide.matches;});
  // Desktop index remains expanded; on small screens it is a native disclosure.
  index.addEventListener('toggle',()=>{if(wide.matches&&!index.open)index.open=true;});
 }
 const restoreHash=()=>{
  try{const id=decodeURIComponent(location.hash.slice(1));if(id)revealStudioSection(id,{updateHash:false,focus:false});}catch(_e){}
 };
 window.addEventListener('hashchange',restoreHash);restoreHash();
 if('IntersectionObserver' in window){
  const categories=document.querySelectorAll('.studio-category[data-section-number]');
  const observer=new IntersectionObserver(entries=>{
   const first=entries.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top)[0];
   if(!first)return;
   document.querySelectorAll('.index-major').forEach(link=>{
    if(link.dataset.controlTarget===first.target.id)link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
   });
  },{rootMargin:'-5% 0px -65% 0px',threshold:0});
  categories.forEach(section=>observer.observe(section));
 }
 const recording=document.getElementById('ai-audio'),empty=document.getElementById('recording-empty');
 if(recording&&empty){
  const sync=()=>{empty.hidden=!recording.classList.contains('hidden');};sync();
  new MutationObserver(sync).observe(recording,{attributes:true,attributeFilter:['class']});
 }
}

// V5.36.8 Two Dialects, Six Vocal Types, Five-by-Five Pitch/Tempo Grid and Independent Reading Style Control Panel: visible, saved parameters are also passed to the
// two background workers. No inert mock controls: every tuning key has an
// actual waveform, prosody, synthesis or scheduling consumer.
const TUNING_STORAGE_KEY='globaltv-v5362-acoustic-tuning';
const UI_STORAGE_KEY='globaltv-v5362-studio-ui';
// Apply these two requested defaults once to existing V5.36.2 installations,
// without losing any other saved voice, filler, pronunciation or pause values.
const RELEASE_DEFAULT_MIGRATION_KEY='globaltv-v5363-release-defaults-applied';
const STUDIO_TUNING_DEFAULTS=Object.freeze({
 segmentReleaseMs:5,releaseWords:0,commaDurationPercent:139,
 periodDurationPercent:152,commaGainPercent:120,periodGainPercent:128,
 commaClickFadeMs:1,hardCommaBoundary:true,
 fillerGainPercent:66,fillerDurationPercent:100,fillerFadeMs:170,
 repeatFirstGainPercent:88,repeatSecondGainPercent:134,
 autoFillerRatePercent:100,autoRepeatRatePercent:100,
 tempoGainEnabled:true,tempoGainMinPercent:72,
 pitchOffset:0,
 bodyPercent:100,presencePercent:100,dynamicsPercent:100,
 chunkChars:0,cacheEnabled:true
});
const STUDIO_UI_CONTROLS=[
 'punct-mode','clarity-mode','ai-performance','ai-variation',
 'ai-cleanup','ai-volume','ai-export-bits'
];
function clampStudioNumber(value,fallback,min,max){
 const n=Number(value);
 return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
}
function readStudioTuning(){
 const data={...STUDIO_TUNING_DEFAULTS};
 if(typeof document==='undefined')return data;
 document.querySelectorAll('[data-tuning-key]').forEach(el=>{
  const key=el.dataset.tuningKey;
  if(!(key in data))return;
  if(el.type==='checkbox')data[key]=!!el.checked;
  else data[key]=clampStudioNumber(el.value,STUDIO_TUNING_DEFAULTS[key],
   Number(el.min),Number(el.max));
 });
 return data;
}
function applyStudioTuning(settings,message='Control settings loaded.'){
 const input=settings&&typeof settings==='object'&&!Array.isArray(settings)?settings:{};
 document.querySelectorAll('[data-tuning-key]').forEach(el=>{
  const key=el.dataset.tuningKey;
  if(!(key in STUDIO_TUNING_DEFAULTS))return;
  const fallback=STUDIO_TUNING_DEFAULTS[key];
  const value=Object.prototype.hasOwnProperty.call(input,key)?input[key]:fallback;
  if(el.type==='checkbox')el.checked=typeof value==='boolean'?value:fallback;
  else el.value=String(clampStudioNumber(value,fallback,Number(el.min),Number(el.max)));
 });
 persistStudioTuning(message);
}
function persistStudioTuning(message='Saved locally. Changes take effect on next Generate.'){
 const status=document.getElementById('studio-tuning-status');
 if(status)status.textContent=message;
 try{localStorage.setItem(TUNING_STORAGE_KEY,JSON.stringify(readStudioTuning()));}catch(_e){}
}
function persistStudioUI(){
 const settings={};
 for(const id of STUDIO_UI_CONTROLS){
  const el=document.getElementById(id);if(!el)continue;
  settings[id]=el.type==='checkbox'?!!el.checked:el.value;
 }
 try{localStorage.setItem(UI_STORAGE_KEY,JSON.stringify(settings));}catch(_e){}
}
function initStudioUI(){
 let saved={};
 try{saved=JSON.parse(localStorage.getItem(UI_STORAGE_KEY)||'{}')||{};}catch(_e){}
 for(const id of STUDIO_UI_CONTROLS){
  const el=document.getElementById(id);if(!el)continue;
  const value=saved[id];
  if(el.type==='checkbox'){if(typeof value==='boolean')el.checked=value;}
  else if(typeof value==='string'&&Array.from(el.options).some(o=>o.value===value))el.value=value;
  el.addEventListener('change',persistStudioUI);
 }
}
function exportStudioControls(){
 const ids=['auto-english','acronym-style','prosody-mode','human-mode',...STUDIO_UI_CONTROLS];
 const controls={};
 for(const id of ids){const el=document.getElementById(id);if(el)controls[id]=el.type==='checkbox'?!!el.checked:el.value;}
 const data={format:'GlobalTV Voice Studio settings',version:'5.38.0',
  tuning:readStudioTuning(),pauses:readPauseSettings(),
  voiceDialect:activeDialect,voiceType:activeVoiceType,voiceIdentity:activeVoiceId,voiceVariant:activeVariantId,readingStyle:activeStyleId,voiceCast:(activeVoiceId==='sm'?'sm_anchor':activeVoiceId==='sf'?'sf_anchor':null),controls,
  pronunciation:document.getElementById('pronunciation-rules').value};
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 link.href=url;link.download='GlobalTV_Voice_Studio_Settings_v5_37_0.json';
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 persistStudioTuning('Full settings profile exported.');
}
function importStudioControls(data){
 if(!data||data.format!=='GlobalTV Voice Studio settings'||!data.tuning||typeof data.tuning!=='object')
  throw Error('Not a Global TV Voice Studio settings profile.');
 applyStudioTuning(data.tuning,'Imported engine settings.');
 if(data.pauses&&typeof data.pauses==='object')applyPauseSettings({...PAUSE_PRESETS.natural,...data.pauses},'Imported pause profile.');
 if(data.controls&&typeof data.controls==='object'){
  for(const [id,value] of Object.entries(data.controls)){
   if(!['auto-english','acronym-style','prosody-mode','human-mode',...STUDIO_UI_CONTROLS].includes(id))continue;
   const el=document.getElementById(id);if(!el)continue;
   if(el.type==='checkbox'){if(typeof value==='boolean')el.checked=value;}
   else if(typeof value==='string'&&[...el.options].some(o=>o.value===value))el.value=value;
  }
 }
 if(typeof data.pronunciation==='string'&&data.pronunciation.length<12000){
  document.getElementById('pronunciation-rules').value=data.pronunciation;
  try{localStorage.setItem(PRONUNCIATION_STORAGE_KEY,data.pronunciation);}catch(_e){}
 }
 // New profiles save identities and reading styles separately; older profiles
 // still import the exact trained Southern voice and the matching style.
 if(typeof data.voiceDialect==='string'&&DIALECT_VOICE_SOURCES[data.voiceDialect]&&typeof data.voiceType==='string'&&VOICE_TYPES[data.voiceType])selectDialectType(data.voiceDialect,data.voiceType,false);
 else if(typeof data.voiceIdentity==='string'&&VOICE_IDENTITIES[data.voiceIdentity])chooseVoice(data.voiceIdentity,false);
 else if(typeof data.voiceCast==='string'&&LEGACY_CAST_TO_STYLE[data.voiceCast])chooseVoice(data.voiceCast.startsWith('sm_')?'sm':'sf',false);
 if(typeof data.voiceVariant==='string'&&VOICE_VARIANTS[data.voiceVariant])chooseVoiceVariant(data.voiceVariant,false);
 else if(typeof data.voiceVariant==='string'&&LEGACY_VARIANT_TO_GRID[data.voiceVariant])
  chooseVoiceVariant(LEGACY_VARIANT_TO_GRID[data.voiceVariant],false);
 else chooseVoiceVariant(DEFAULT_GRID_ID,false); // Old profiles with no variant use center cell.
 if(typeof data.readingStyle==='string'&&READING_STYLES[data.readingStyle])chooseReadingStyle(data.readingStyle,false,false);
 else if(typeof data.voiceCast==='string'&&LEGACY_CAST_TO_STYLE[data.voiceCast])chooseReadingStyle(LEGACY_CAST_TO_STYLE[data.voiceCast],false,false);
 try{
  localStorage.setItem(ENGLISH_AUTO_KEY,String(document.getElementById('auto-english').checked));
  localStorage.setItem(ACRONYM_STYLE_KEY,document.getElementById('acronym-style').value);
  localStorage.setItem(PROSODY_KEY,document.getElementById('prosody-mode').value);
  localStorage.setItem(HUMAN_KEY,document.getElementById('human-mode').value);
 }catch(_e){}
 persistStudioUI();
 updatePronunciationPreview();updateScriptPreviews();renderVoiceCast();renderVoiceVariants();renderReadingStyles();
 persistStudioTuning('Imported settings saved. Generate again to apply all speech changes.');
}
function initStudioTuning(){
 let saved={};
 try{
  saved=JSON.parse(localStorage.getItem(TUNING_STORAGE_KEY)||'{}')||{};
  if(!localStorage.getItem(RELEASE_DEFAULT_MIGRATION_KEY)){
   // Historical v5.36.3 requested release values, once.
   saved.segmentReleaseMs=STUDIO_TUNING_DEFAULTS.segmentReleaseMs;
   saved.releaseWords=STUDIO_TUNING_DEFAULTS.releaseWords;
   localStorage.setItem(RELEASE_DEFAULT_MIGRATION_KEY,'yes');
  }
  // The fixed 5x5 grid replaces earlier independent male/female tempo defaults.
 // Existing profiles gain the new tempo-linked output control using its safe defaults.
 }catch(_e){}
 applyStudioTuning({...STUDIO_TUNING_DEFAULTS,...saved},'Control panel ready. End release 5 ms / 0 words. Tempo-to-gain link is configurable.');
 document.querySelectorAll('[data-tuning-key]').forEach(el=>{
  const affectsVoice=()=>['pitchOffset','tempoGainEnabled','tempoGainMinPercent'].includes(el.dataset.tuningKey);
  el.addEventListener('input',()=>{persistStudioTuning();if(affectsVoice()){renderVoiceCast();renderVoiceVariants();renderReadingStyles();}});
  el.addEventListener('change',()=>{persistStudioTuning();if(affectsVoice()){renderVoiceCast();renderVoiceVariants();renderReadingStyles();}});
 });
 document.querySelectorAll('[data-control-target]').forEach(link=>link.addEventListener('click',event=>{
  if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();revealStudioSection(link.dataset.controlTarget);
 }));
 document.getElementById('tune-reset').addEventListener('click',()=>{
  applyStudioTuning(STUDIO_TUNING_DEFAULTS,'Acoustic controls restored to V5.42.0 defaults; speech targets 260–270 estimated WPM with linked gain 72–100%. End release stays 5 ms / 0 words.');
  renderVoiceCast();renderVoiceVariants();renderReadingStyles();
 });
 document.getElementById('tune-export').addEventListener('click',exportStudioControls);
 document.getElementById('tune-import-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  try{
   if(file.size>60000)throw Error('Settings file exceeds the allowed size.');
   importStudioControls(JSON.parse(await file.text()));
  }catch(error){persistStudioTuning('Settings import failed: '+error.message);}
  event.target.value='';
 });
}

function wire(){
 organizeStudioWorkflow();
 for(let i=0;i<25;i++)$('wave').append(document.createElement('i'));
 try{
  const saved=localStorage.getItem(PRONUNCIATION_STORAGE_KEY);
  const previouslyRestored=localStorage.getItem('globaltv-tv-classic-restored-v518')==='yes';
  const restored=previouslyRestored&&saved!==null&&saved.length<12000
   ?saved:restoreClassicTVRules(saved!==null&&saved.length<12000?migrateLegacyPronunciationRules(saved).text:'');
  $('pronunciation-rules').value=restored;
  if(saved!==restored)localStorage.setItem(PRONUNCIATION_STORAGE_KEY,restored);
  localStorage.setItem('globaltv-tv-classic-restored-v518','yes');
 }catch(e){$('pronunciation-rules').value=DEFAULT_PRONUNCIATION_RULES;}
 $('pronunciation-rules').addEventListener('input',()=>{try{localStorage.setItem(PRONUNCIATION_STORAGE_KEY,$('pronunciation-rules').value);}catch(e){}updatePronunciationPreview();});
 $('reset-pronunciation').onclick=()=>{$('pronunciation-rules').value=DEFAULT_PRONUNCIATION_RULES;try{localStorage.removeItem(PRONUNCIATION_STORAGE_KEY);}catch(e){}updatePronunciationPreview();show('Classic TV pronunciation restored: TV and T.V. both read ti vi.','good');};
 try{const saved=localStorage.getItem('globaltv-android-text');if(saved&&saved.length<15000)$('text').value=saved;}catch(e){}
 try{const setting=localStorage.getItem(ENGLISH_AUTO_KEY);if(setting!==null)$('auto-english').checked=setting!=='false';}catch(e){}
 try{const setting=localStorage.getItem(ACRONYM_STYLE_KEY);if(setting==='english'||setting==='vietnamese')$('acronym-style').value=setting;}catch(e){}
 $('auto-english').addEventListener('change',()=>{try{localStorage.setItem(ENGLISH_AUTO_KEY,String($('auto-english').checked));}catch(e){}updatePronunciationPreview();});
 $('acronym-style').addEventListener('change',()=>{try{localStorage.setItem(ACRONYM_STYLE_KEY,$('acronym-style').value);}catch(e){}updatePronunciationPreview();});
 $('open-pause-controls').onclick=event=>{event.preventDefault();revealStudioSection('control-endings');};
 initStudioTuning();initStudioUI();initVoiceCast();initializeVoiceLanguage();initSampleStudio();initPauseStudio();count();updatePronunciationPreview();
 $('text').addEventListener('input',()=>{count();scheduleScriptPreviews();});
 window.addEventListener('pagehide',persistDraft);
 try{const saved=localStorage.getItem(PROSODY_KEY);if(PROSODY_STYLES.has(saved))$('prosody-mode').value=saved;}catch(e){}
 $('prosody-mode').addEventListener('change',()=>{try{localStorage.setItem(PROSODY_KEY,$('prosody-mode').value);}catch(e){}updateProsodyPlan();});
 try{const saved=localStorage.getItem(HUMAN_KEY);if(HUMAN_MODES.has(saved))$('human-mode').value=saved;}catch(e){}
 $('human-mode').addEventListener('change',()=>{try{localStorage.setItem(HUMAN_KEY,$('human-mode').value);}catch(e){}updateHumanPreview();});
 updateProsodyPlan();updateHumanPreview();
 document.querySelectorAll('[data-sample]').forEach(b=>b.onclick=()=>{$('text').value=(voiceLanguage==='en'?ENGLISH_SAMPLES:SAMPLES)[b.dataset.sample];count();updateScriptPreviews();});
 $('clear').onclick=()=>{$('text').value='';count();updateScriptPreviews();$('text').focus();};
 $('play').onclick=()=>startSpeechFromGesture(false);
 $('stop').onclick=()=>{stopEverything();engine('Stopped');show('Recording stopped; synthesis cancellation requested.');};
 $('audio').playbackRate=1;
 applyVoiceTempoDefault();
 $('cancel-ai').onclick=cancelGeneration;
 $('ai-performance').onchange=()=>{const p=performancePolicy();$('ai-performance-metrics').textContent=p.label+' mode: one '+p.chunk+'-character context limit from the first chunk onward. Playback begins after final completion.';};
 $('retry-model').onclick=()=>{autoStartAI()};
 $('save-wav').onclick=saveWAV;
 $('ai-cleanup').onchange=reprocessAudio;$('ai-volume').onchange=reprocessAudio;
 $('listen-recording').onclick=()=>renderAudio(true);
 $('ai-variation').onchange=()=>{if(aiReady&&voiceLanguage==='vi')show('Voice Generation changed. Tap GENERATE VIETNAMESE VOICE again to hear the new voice texture. Audio Enhancement can be switched instantly.','warn');};
 if(!window.Worker)workerStatus('This browser does not support background workers; legacy compatibility mode will be used.','warn');
 $('audio').onplay=()=>$('wave').classList.add('active');
 $('audio').onpause=()=>$('wave').classList.remove('active');
 $('audio').onended=()=>$('wave').classList.remove('active');
 if('serviceWorker'in navigator&&/^https?:$/.test(location.protocol)&&!$('globaltv-worker-code')?.textContent.trim())navigator.serviceWorker.register('./service-worker.js').catch(()=>{});
 if(voiceLanguage==='vi')autoStartAI();
}
document.addEventListener('DOMContentLoaded',wire);
