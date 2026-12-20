'use strict';
const {storeFor,origin,available}=require('./grant');
const {PNG}=require('pngjs');
const {randomUUID,createHash}=require('node:crypto');
const {recipients}=require('./group-pair');
const day=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const key=()=> 'maxim:'+day();
const ttl=86400;
const url=id=>origin+'/daily/'+id+'.png';
const dbkey=id=>'media:'+createHash('sha256').update(id).digest('hex');
async function media(req,res){
  const m=req.url.match(/^\/daily\/([0-9a-f-]{36})\.png$/);
  res.setHeader('Cache-Control','private, no-store');
  if(m && req.method==='GET' && available(process.env) && req.headers.host===new URL(origin).host){
    const data=await storeFor(process.env)('GET',dbkey(m[1]));
    if(data){res.setHeader('Content-Type','image/png');return res.end(Buffer.from(data,'base64'))}
  }
  res.statusCode=404;res.end();
}
async function status(env){
  const db=storeFor(env),k=key();
  return {date:day(),ready:!!await db('EXISTS',k),state:await db('GET',k+':state'),secondState:await db('GET',k+':second')};
}
async function stage(env,files,date){
  const db=storeFor(env),k=key();
  if(date!==day()||files.length!==3||new Date().getUTCHours()<22 && new Date().getUTCHours()>0)throw Error('date');
  const items=[];
  if(await db('EXISTS',k))return status(env);
  for(const b of files){
    const pic=PNG.sync.read(b),small=new PNG({width:384,height:512});
    for(let y=0;y<512;y++)for(let x=0;x<384;x++){
      const p=(y*4*1536+x*4)*4;
      pic.data.copy(small.data,(y*384+x)*4,p,p+4);
    }
    const thumb=PNG.sync.write(small);
    if(thumb.length>1000000||b.length>4400000)throw Error('size');
    const ids=[randomUUID(),randomUUID()];
    await Promise.all([b,thumb].map((v,i)=>db('SET',dbkey(ids[i]),v.toString('base64'),'EX',ttl)));
    items.push(ids);
  }
  await db('SET',k,JSON.stringify({items,retry:randomUUID()}),'NX','EX',ttl);
  return status(env);
}
async function send(env,date,flexible=false){
  const db=storeFor(env),k=key(),now=new Date();
  if(date!==day()||now.getUTCHours()!==0||now.getUTCMinutes()>=30)return {error:'outside 08:00–08:29 Taipei'};
  const raw=await db('GET',k);
  if(!raw)return {error:'not prepared'};
  const {items,retry}=JSON.parse(raw);
  if(items.length!==3||await db('EXISTS',...items.flat().map(dbkey))!==6)return {error:'incomplete'};
  const groups=await db('HGETALL',recipients);
  const messages=items.map(([a,b])=>({type:'image',originalContentUrl:url(a),previewImageUrl:url(b)}));
  const headers={Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json'};
  const call=(path,opts)=>fetch('https://api.line.me/v2/bot/'+path,{headers,redirect:'error',signal:AbortSignal.timeout(7000),...opts});
  const states={};
  const names=['自言自語'];
  if(flexible && date>='2026-12-21' && groups.some((v,i)=>i%2 && v==='小家碧玉'))names.push('小家碧玉');
  await Promise.all(names.map(async (name,n)=>{
    const sk=k+(n?':second':':state');
    const ids=groups.filter((v,i)=>i%2===0&&groups[i+1]===name);
    if(ids.length!==1||!/^C[0-9a-f]{32}$/i.test(ids[0]))return states[name]='recipient_error';
    const to=ids[0];
    try{
      const group=await call('group/'+to+'/summary',{});
      if(!group.ok||(await group.json()).groupName!==name)return states[name]='group_error';
      if(!await db('SET',sk,'attempted','NX','EX',ttl))return states[name]=await db('GET',sk);
      const result=await call('message/push',{method:'POST',headers:{...headers,'X-Line-Retry-Key':n?randomUUID():retry},body:JSON.stringify({to,messages})});
      states[name]=result.ok&&(await result.json()).sentMessages?.length===3?'accepted_3':'check_http_'+result.status;
      await db('SET',sk,states[name],'EX',ttl);
    }catch{states[name]='unknown'}
  }));
  return {date,state:states['自言自語'],states};
}
module.exports=media;
Object.assign(module.exports,{stage,send,status});
