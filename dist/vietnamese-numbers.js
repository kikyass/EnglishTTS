/* Global TV V5.36: deterministic Vietnamese numeric speech, shared by UI and planner. */
'use strict';
(function(root){
 const digits=['không','một','hai','ba','bốn','năm','sáu','bảy','tám','chín'];
 const spell=value=>String(value).split('').map(n=>digits[Number(n)]).join(' ');
 function integer(value,preserveZeros=true){
  const source=String(value);
  if(!/^\d+$/u.test(source))return source;
  if(source.length>15||(preserveZeros&&/^0\d/u.test(source)))return spell(source);
  const clean=source.replace(/^0+(?=\d)/u,'');
  if(clean==='0')return digits[0];
  const groups=[];
  for(let end=clean.length;end>0;end-=3)groups.push(Number(clean.slice(Math.max(0,end-3),end)));
  const scales=['','ngàn','triệu','tỷ','ngàn tỷ'],result=[];
  for(let i=groups.length-1;i>=0;i--){
   const value=groups[i];if(!value)continue;
   const h=Math.floor(value/100),t=Math.floor(value/10)%10,u=value%10;
   const full=result.length>0&&value<100,words=[];
   if(h||full)words.push(digits[h],'trăm');
   if(t>1)words.push(digits[t],'mươi');
   else if(t===1)words.push('mười');
   else if((h||full)&&u)words.push('lẻ');
   if(u)words.push(u===1&&t>1?'mốt':u===5&&t>0?'lăm':u===4&&t>1?'tư':digits[u]);
   if(scales[i])words.push(scales[i]);
   result.push(words.join(' '));
  }
  return result.join(' ');
 }
 function number(value){
  let text=String(value),sign='';
  if(text[0]==='-'||text[0]==='+'){sign=text[0]==='-'?'âm ':'cộng ';text=text.slice(1);}
  // Vietnamese comma decimals; dot groups of three are thousands. Mixed
  // English-formatted amounts (1,250.50) are also handled unambiguously.
  const dot=text.lastIndexOf('.'),comma=text.lastIndexOf(',');
  let whole=text,fraction='';
  if(dot>=0&&comma>=0){
   const at=Math.max(dot,comma);whole=text.slice(0,at).replace(/[.,]/gu,'');fraction=text.slice(at+1);
  }else if(comma>=0){
   if(/^\d{1,3}(?:,\d{3}){2,}$/u.test(text))whole=text.replace(/,/gu,'');
   else{whole=text.slice(0,comma).replace(/,/gu,'');fraction=text.slice(comma+1);}
  }else if(dot>=0){
   if(/^\d{1,3}(?:\.\d{3})+$/u.test(text))whole=text.replace(/\./gu,'');
   else{whole=text.slice(0,dot).replace(/\./gu,'');fraction=text.slice(dot+1);}
  }
  return sign+integer(whole)+(fraction?' phẩy '+spell(fraction):'');
 }
 function normalize(value,rules=[]){
  let text=String(value||'').normalize('NFC');
  // Preserve literal custom-rule sources through number expansion. They are
  // restored before the pronunciation matcher runs, so e.g. "2026 = ..."
  // retains priority over automatic cardinal-number readings.
  const matches=[],protectedText=new Map(),original=text;
  for(const rule of rules){
   if(!rule.from)continue;
   const escaped=rule.from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'[\\s\\-]+');
   const pattern=new RegExp('(?<![\\p{L}\\p{N}\\p{M}])'+escaped+'(?![\\p{L}\\p{N}\\p{M}])','giu');
   for(const m of original.matchAll(pattern))matches.push({start:m.index,end:m.index+m[0].length,text:m[0],order:rule.order||0});
  }
  if(matches.length){
   matches.sort((a,b)=>a.start-b.start||(b.end-b.start)-(a.end-a.start)||a.order-b.order);
   let at=0,next=0xF0000,masked='';
   for(const match of matches){
    if(match.start<at)continue;
    let token;do{token=String.fromCodePoint(next++);}while(original.includes(token));
    protectedText.set(token,match.text);masked+=original.slice(at,match.start)+token;at=match.end;
   }
   text=masked+original.slice(at);
  }
  // Only syntactically valid day/month ranges are treated as dates.
  text=text.replace(/(?<![\p{L}\p{N}])(\d{1,2})[\/](\d{1,2})[\/](\d{4})(?!\d)/gu,
   (match,d,m,y,offset,source)=>{
    if(Number(d)<1||Number(d)>31||Number(m)<1||Number(m)>12)return match;
    return (/ngày\s*$/iu.test(source.slice(0,offset))?'':'ngày ')+integer(d,false)+' tháng '+integer(m,false)+' năm '+integer(y,false);
   });
  text=text.replace(/(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/gu,(match,h,m,s)=>{
   if(Number(h)>23||Number(m)>59||(s!==undefined&&Number(s)>59))return match;
   return integer(h,false)+' giờ'+(Number(m)?' '+integer(m,false)+' phút':'')+
    (s!==undefined?' '+integer(s,false)+' giây':'');
  });
  // Preserve telephone/identifier leading zeros and international prefixes.
  text=text.replace(/(?<!\d)(\+84[ .-]?(?:\d[ .-]?){8,10}\d|0(?:\d[ .-]?){8,9}\d)(?!\d)/gu,
   match=>(match[0]==='+'?'cộng ':'')+spell(match.replace(/\D/gu,'')));
  const numeric='([+-]?\\d+(?:[.,]\\d+)*)';
  text=text.replace(new RegExp('([$€£])\\s*'+numeric,'gu'),(_m,c,n)=>n+' '+({'$':'đô la','€':'ơ rô','£':'bảng Anh'}[c]));
  text=text.replace(/(\d)\s*(?:₫|VND)(?!\p{L})/giu,'$1 đồng')
   .replace(/(\d)\s*USD(?!\p{L})/giu,'$1 đô la')
   .replace(/(\d)\s*°\s*C\b/giu,'$1 độ xê')
   .replace(/(\d)\s*km\s*\/\s*h\b/giu,'$1 ki lô mét trên giờ')
   .replace(/(\d)\s*km(?!\p{L})/giu,'$1 ki lô mét')
   .replace(/(\d)\s*kg(?!\p{L})/giu,'$1 ki lô gam')
   .replace(/(\d)\s*m[²2](?!\p{L})/giu,'$1 mét vuông')
   .replace(/(\d)\s*%/gu,'$1 phần trăm');
  text=text.replace(/[+-]?\d+(?:[.,]\d+)*/gu,number);
  return text.replace(/[$]/gu,' đô la ').replace(/€/gu,' ơ rô ').replace(/£/gu,' bảng Anh ')
   .replace(/\s&\s/gu,' và ').replace(/@/gu,' a còng ')
   .replace(/[\u{F0000}-\u{FFFFD}]/gu,token=>protectedText.get(token)||token);
 }
 root.GlobalTVNumbers=Object.freeze({integer,number,normalize});
})(globalThis);
