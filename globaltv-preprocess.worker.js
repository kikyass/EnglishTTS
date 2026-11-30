
'use strict';
if(typeof GlobalTVNumbers==='undefined')importScripts('./vietnamese-numbers.js');
let selectedControls={};
const $=id=>({value:selectedControls[id]??'',checked:!!selectedControls[id]});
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
  const h=humanizeSpeech(unit,i,mode);
  modifications+=h.changes.length;
  const label=h.changes.length?' · '+h.changes.join(' / '):' · exact wording';
   return (i+1)+'. '+(unit.quote?'Quoted speech':detectSpeechMood(unit.spoken,unit,'natural'))+label+'\n   '+h.spoken.replace(/⟦⟦([^⟧]+)⟧⟧/gu,'↺ $1').slice(0,125);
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
// Unpunctuated text remains one segment; the caller must provide punctuation
// when it needs a segment boundary.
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
  const len=spokenCost.get(c)+(group.length?1:0);
  // Never split on paragraph, quote, word, or character limits. The only
  // legal boundary is the punctuation completed by the preceding clause.
  currentParagraph=c.paragraph;group.push(c);groupLength+=spokenCost.get(c)+1;
  // A comma is always a HARD synthesis boundary, even in a short clause.
  // Otherwise the next word can share the neural waveform and be mistaken
  // for the preceding segment's extended ending. Numeric commas are already
  // protected by parseBroadcastScript, and punctuation still sets the pause.
  if(completesSentence.has(c.punctuation))flush();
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

self.onmessage=event=>{
 const msg=event.data||{};
 if(msg.type!=='prepare')return;
 try{
  const q=msg.payload||{};
  selectedControls=q.controls||{};
  const chunk=Math.max(80,Math.min(320,Math.floor(q.chunk||224)));
  const firstChunk=Math.max(48,Math.min(chunk,Math.floor(q.firstChunk||chunk)));
  const units=parseBroadcastScript(q.text||'',chunk,firstChunk);
  const rules=parsePronunciationRules(selectedControls['pronunciation-rules']||'');
  const style=selectedControls['prosody-mode']||'natural';
  const humanMode=selectedControls['human-mode']||'broadcast';
  const humanized=units.map((unit,i)=>humanizeSpeech(unit,i,humanMode,q.tuning||{}));
  const adapted=units.map((unit,i)=>pronunciationWithFocus(
    normalizeSpeechSymbols(humanized[i].spoken,rules),rules,style));
  let phraseIndex=0;
  const delivery=units.map((unit,i)=>{
   if(i===0||unit.paragraph!==units[i-1].paragraph)phraseIndex=0;
   const phrase=phraseIndex++;
   const expression=prosodyPlanFor(unit,phrase,style);
   const nuance=humanProsodyTuning(unit,humanized[i],phrase,humanMode);
   return {quote:unit.quote,quoteStart:unit.quoteStart,quoteEnd:unit.quoteEnd,
    punctuation:unit.punctuation||'none',punctMode:selectedControls['punct-mode']||'natural',
    clarity:selectedControls['clarity-mode']||'clear',pauses:q.pauses||{},tuning:q.tuning||{},
    parenthetical:!!unit.parenthetical,exclaim:unit.exclaim,question:unit.question,
    ending:unit.ending,marks:adapted[i].marks,humanMode,
    humanized:humanized[i].changes.length,extraPause:nuance.extraPause,
    ellipsis:/…|\.\.\./u.test(unit.spoken),dashBreak:/[—–]\s*$/u.test(unit.spoken),
    ...expression,
    tempoFactor:Math.max(.86,Math.min(1.12,expression.tempoFactor*nuance.tempoFactor)),
    pitchSemitones:Math.max(-.4,Math.min(.4,expression.pitchSemitones+nuance.pitchSemitones)),
    level:Math.max(.9,Math.min(1.1,expression.level*nuance.level))};
  });
  const planned=planPunctuationChunks(units,chunk,firstChunk,adapted,q.tuning||{});
  const result=assembleParagraphSpeech(planned,units,adapted,delivery);
  result.humanDetails=humanized.reduce((n,h)=>n+h.changes.length,0);
  self.postMessage({type:'prepared',id:msg.id,result});
 }catch(error){self.postMessage({type:'prep-error',id:msg.id,message:String(error?.message||error)});}
};
