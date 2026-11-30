const MODEL_ORIGIN='https://huggingface.co/letrggghieu/v-tts-onnx/resolve/main/';
const ALLOWED_MODELS=new Set([
  'text_encoder.onnx',
  'duration_predictor.onnx',
  'flow.onnx',
  'decoder.onnx',
  'tts_config.json'
]);
const KOKORO_ORIGIN='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/';
const ALLOWED_KOKORO_FILES=new Set([
  'config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json',
  'onnx/model_quantized.onnx',
  'voices/af_heart.bin','voices/af_bella.bin','voices/af_nicole.bin',
  'voices/am_michael.bin','voices/am_fenrir.bin','voices/bf_emma.bin','voices/bm_fable.bin'
]);

function corsHeaders(headers=new Headers()){
  headers.set('Access-Control-Allow-Origin','*');
  headers.set('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers','Range, If-Range, If-None-Match, If-Modified-Since');
  headers.set('Access-Control-Expose-Headers','Accept-Ranges, Content-Length, Content-Range, ETag, Last-Modified');
  headers.set('X-Content-Type-Options','nosniff');
  return headers;
}

function response(message,status){
  const headers=corsHeaders(new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}));
  return new Response(JSON.stringify({error:message}),{status,headers});
}

async function proxyModel(request,name,url,ctx){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders()});
  if(request.method!=='GET'&&request.method!=='HEAD')return response('Method not allowed.',405);
  if(!ALLOWED_MODELS.has(name))return response('Model file is not allowlisted.',404);

  const cacheable=request.method==='GET'&&!request.headers.has('Range');
  const cacheKey=new Request(url.origin+url.pathname,{method:'GET'});
  if(cacheable){
    try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}
    catch(_){/* The origin request remains available if edge caching is unavailable. */}
  }

  const upstreamHeaders=new Headers();
  for(const name of ['range','if-range','if-none-match','if-modified-since']){
    const value=request.headers.get(name);if(value)upstreamHeaders.set(name,value);
  }
  let upstream;
  try{
    upstream=await fetch(new Request(MODEL_ORIGIN+encodeURIComponent(name),{
      method:request.method,
      headers:upstreamHeaders,
      redirect:'follow'
    }));
  }catch(_){return response('The model origin could not be reached.',502);}

  const headers=new Headers();
  for(const header of ['accept-ranges','content-length','content-range','content-type','etag','last-modified']){
    const value=upstream.headers.get(header);if(value)headers.set(header,value);
  }
  if(!headers.has('Content-Type'))headers.set('Content-Type',name.endsWith('.json')?'application/json; charset=utf-8':'application/octet-stream');
  if(upstream.ok)headers.set('Cache-Control','public, max-age=3600, s-maxage=86400, immutable');
  else headers.set('Cache-Control','no-store');
  corsHeaders(headers);

  const result=new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers});
  if(cacheable&&result.status===200){
    try{ctx.waitUntil(caches.default.put(cacheKey,result.clone()).catch(()=>{}));}
    catch(_){/* A cache write must never interrupt the model download. */}
  }
  return result;
}

async function proxyKokoro(request,name,url,ctx){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders()});
  if(request.method!=='GET'&&request.method!=='HEAD')return response('Method not allowed.',405);
  if(!ALLOWED_KOKORO_FILES.has(name))return response('Kokoro model file is not allowlisted.',404);

  const cacheable=request.method==='GET'&&!request.headers.has('Range');
  const cacheKey=new Request(url.origin+url.pathname,{method:'GET'});
  if(cacheable){
    try{const cached=await caches.default.match(cacheKey);if(cached)return cached;}
    catch(_){/* Continue with the pinned model origin when edge cache is unavailable. */}
  }

  const upstreamHeaders=new Headers();
  for(const header of ['range','if-range','if-none-match','if-modified-since']){
    const value=request.headers.get(header);if(value)upstreamHeaders.set(header,value);
  }
  const safePath=name.split('/').map(encodeURIComponent).join('/');
  let upstream;
  try{
    upstream=await fetch(new Request(KOKORO_ORIGIN+safePath,{method:request.method,headers:upstreamHeaders,redirect:'follow'}));
  }catch(_){return response('The Kokoro model origin could not be reached.',502);}

  const headers=new Headers();
  for(const header of ['accept-ranges','content-length','content-range','content-type','etag','last-modified']){
    const value=upstream.headers.get(header);if(value)headers.set(header,value);
  }
  if(!headers.has('Content-Type'))headers.set('Content-Type',name.endsWith('.json')?'application/json; charset=utf-8':'application/octet-stream');
  if(upstream.ok)headers.set('Cache-Control','public, max-age=3600, s-maxage=86400, immutable');
  else headers.set('Cache-Control','no-store');
  corsHeaders(headers);

  const result=new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers});
  if(cacheable&&result.status===200){
    try{ctx.waitUntil(caches.default.put(cacheKey,result.clone()).catch(()=>{}));}
    catch(_){/* Cache writes must not interrupt model delivery. */}
  }
  return result;
}

export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    const prefix='/api/model/';
    if(url.pathname.startsWith(prefix)){
      let name;
      try{name=decodeURIComponent(url.pathname.slice(prefix.length));}
      catch(_){return response('Invalid model filename.',400);}
      if(name.includes('/'))return response('Invalid model filename.',400);
      return proxyModel(request,name,url,ctx);
    }
    const kokoroPrefix='/api/kokoro/';
    if(url.pathname.startsWith(kokoroPrefix)){
      let name;
      try{name=decodeURIComponent(url.pathname.slice(kokoroPrefix.length));}
      catch(_){return response('Invalid Kokoro model path.',400);}
      if(name.includes('\\')||name.split('/').some(part=>!part||part==='.'||part==='..'))return response('Invalid Kokoro model path.',400);
      return proxyKokoro(request,name,url,ctx);
    }
    if(env.ASSETS)return env.ASSETS.fetch(request);
    return new Response('Static asset binding is unavailable.',{status:500});
  }
};
