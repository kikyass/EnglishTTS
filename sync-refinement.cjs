'use strict';
const fs=require('node:fs'),path=require('node:path');
const shared=fs.readFileSync(path.join(__dirname,'globaltv-refinement.js'),'utf8');
const end="if(typeof module!=='undefined'&&module.exports)module.exports=GlobalTVRefinement;";
for(const name of ['globaltv-app.js','globaltv-inference.worker.js']){
 const file=path.join(__dirname,name),source=fs.readFileSync(file,'utf8'),at=source.indexOf(end);if(at<0)throw Error('Missing policy in '+name);
 fs.writeFileSync(file,shared+source.slice(at+end.length).replace(/^\r?\n/,''));
}
