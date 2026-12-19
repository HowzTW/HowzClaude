'use strict';
const {createHash,createHmac}=require('node:crypto');
const {PNG}=require('pngjs');
const {available,storeFor,origin}=require('./grant');
const {recipients}=require('./group-pair');
const hashes=["7f9ea6ad487e484b84ce5ed73287e06b0d90f3bbc839c7be24e2ea19a4ff4124","03645f38697e0a4c933a15a36830f4b347f80a404228fd72209dc6007d899b0b","3b82605badb5ba55decf684796af84875f2022a625ca8b17a00410ee3b98ceb9"];
const batch='cda749ca-19b0-4078-81bb-1e5dbc969650';
const sha=x=>createHash('sha256').update(x).digest('hex');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const stop=n=>{res.statusCode=n;res.end()};
  const env=process.env;
  if(!available(env)||req.headers.host!==new URL(origin).host)return stop(404);
  const db=storeFor(env);
  const token=i=>createHmac('sha256',env.OKABURO_OWNER_KEY).update(batch+'/'+i).digest('hex');
  const path=i=>'/trial/'+token(i)+'.png';
  const key=i=>'trial:'+batch+':'+i;
  try{
    if(req.method==='GET'){
      const i=[0,1,2,3,4,5].find(n=>req.url===path(n));
      if(i===undefined)return stop(404);
      const raw=await db('GET',key(i));
      if(!raw)return stop(404);
      res.setHeader('Content-Type','image/png');
      return res.end(Buffer.from(raw,'base64'));
    }
    if(req.method!=='POST'||Date.now()>Date.parse('2026-12-19T15:55Z')||
       sha(req.headers.authorization||'')!=='06bf984f6012e830cc51d8141df9e3c7a6dfcf0fab57150c293580b16e19e521')return stop(403);
    const match=req.url.match(/^\/trial\/([012])$/);
    if(match){
      const i=Number(match[1]), data=req.body;
      if(!Buffer.isBuffer(data)||sha(data)!==hashes[i])return stop(422);
      const pic=PNG.sync.read(data),small=new PNG({width:384,height:512});
      for(let y=0;y<512;y++)for(let x=0;x<384;x++){
        const p=(y*4*1536+x*4)*4;
        pic.data.copy(small.data,(y*384+x)*4,p,p+4);
      }
      const thumb=PNG.sync.write(small);
      if(thumb.length>1000000)return stop(413);
      await Promise.all([data,thumb].map((b,j)=>db('SET',key(i+3*j),b.toString('base64'),'EX',86400)));
      return res.end(JSON.stringify([path(i),path(i+3),sha(thumb)]));
    }
    if(req.url!=='/trial/send')return stop(404);
    const groups=await db('HGETALL',recipients);
    if(groups.length!==2||groups[1]!=='自言自語'||!/^C[0-9a-f]{32}$/i.test(groups[0]))return stop(412);
    if(await db('EXISTS',...Array.from({length:6},(_,i)=>key(i)))!==6)return stop(424);
    const messages=hashes.map((_,i)=>({type:'image',originalContentUrl:origin+path(i),previewImageUrl:origin+path(i+3)}));
    const headers={Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json'};
    const call=(url,opts)=>fetch('https://api.line.me/v2/bot/'+url,{headers,redirect:'error',signal:AbortSignal.timeout(7000),...opts});
    const group=await call('group/'+groups[0]+'/summary',{});
    if(!group.ok||(await group.json()).groupName!=='自言自語')return stop(412);
    const valid=await call('message/validate/push',{method:'POST',body:JSON.stringify({messages})});
    if(!valid.ok)return stop(400);
    if(!await db('SET',key('lock'),'1','NX','EX',86400))return stop(409);
    const result=await call('message/push',{method:'POST',headers:{...headers,'X-Line-Retry-Key':batch},body:JSON.stringify({to:groups[0],messages})});
    const count=(await result.json()).sentMessages?.length||0;
    return res.end(JSON.stringify({line:result.status,count}));
  }catch{return stop(502)}
};