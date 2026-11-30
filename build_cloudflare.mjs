#!/usr/bin/env node
import {cp,mkdir,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const dist=path.join(root,'dist');
const files=[
  'index.html',
  'globaltv-app.js',
  'globaltv-preprocess.worker.js',
  'globaltv-inference.worker.js',
  'globaltv-english.worker.js',
  'globaltv-export.worker.js',
  'globaltv-refinement.js',
  'vietnamese-numbers.js',
  'manifest.webmanifest',
  'service-worker.js',
  'assets/vietnamese_g2p.js'
];

const shared=await readFile(path.join(root,'globaltv-refinement.js'),'utf8');
for(const runtime of ['globaltv-app.js','globaltv-inference.worker.js']){
  const source=await readFile(path.join(root,runtime),'utf8');
  if(!source.startsWith(shared))throw new Error('Run node sync-refinement.cjs before building: shared policy differs.');
}

await rm(dist,{recursive:true,force:true});
for(const relative of files){
  const source=path.join(root,relative);
  const target=path.join(dist,relative);
  await mkdir(path.dirname(target),{recursive:true});
  await cp(source,target);
}
console.log(`Prepared ${files.length} static files in ${dist}`);
