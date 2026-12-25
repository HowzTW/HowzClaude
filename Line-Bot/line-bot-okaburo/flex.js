'use strict';
const {storeFor,origin}=require('./grant');
const {recipients,manual,issue}=require('./group-pair');
const {PNG}=require('pngjs');
const {randomUUID,createHash}=require('node:crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
const media=id=>'media:'+hash(id);
const url=id=>origin+'/daily/'+id+'.png';
const ttl=86400;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const auth=[{type:'oauth2',scopes:['line:send']}];
function define(name,description,properties,required){
  return {name,description,securitySchemes:auth,_meta:{securitySchemes:auth},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:['send_line','send_line_carousel'].includes(name),idempotentHint:['send_line','send_line_carousel'].includes(name)},
    inputSchema:{type:'object',properties,required,additionalProperties:false}};
}
const tools=[
  define('send_line_carousel','Push ONE Flex carousel of three distinct staged 3:4 PNG originals to one exact paired group. Original links last 7 days. Use a fresh lowercase UUID v4 per intent. Never resend on unknown outcome.',
    {group:{type:'string',minLength:1},requestId:{type:'string',format:'uuid'},
     images:{type:'array',minItems:3,maxItems:3,uniqueItems:true,items:{type:'string',format:'uuid'}}},['group','images','requestId']),
  define('create_group_pairing','Issue a single-use 1-hour code for an exact LINE group name at owner request. Replaces any previous code for that name. Show privately to owner only. No send or daily subscription.',
    {group:{type:'string',minLength:1,maxLength:128}},['group']),
  define('stage_line_png','Stage one complete PNG as raw base64 for 24 hours. Never sends. Return imageId.',
    {png:{type:'string',maxLength:4200000}},['png']),
  define('send_line','Send now to one exact paired LINE group. Reuse requestId on retries. Up to five messages, text first.',
    {group:{type:'string'},requestId:{type:'string',format:'uuid'},text:{type:'string',maxLength:5000},
    images:{type:'array',maxItems:5,items:{type:'string'}}},['group','requestId'])
];
async function stage(db,png){
  if(typeof png!=='string'||png.length>4200000)return {error:'size'};
  const b=Buffer.from(png,'base64');
  if(b.length<33||b.toString('base64')!==png||b.readUInt32BE(0)!==0x89504e47||
     b.readUInt32BE(16)>4096||b.readUInt32BE(20)>4096||b[24]!==8||b[28]!==0)return {error:'png'};
  const pic=PNG.sync.read(b),{width:w,height:h}=pic;
  const ratio=Math.min(1,400/Math.max(w,h));
  const small=new PNG({width:Math.max(1,Math.round(w*ratio)),height:Math.max(1,Math.round(h*ratio))});
  for(let y=0;y<small.height;y++)for(let x=0;x<small.width;x++){
    const p=(Math.floor(y*h/small.height)*w+Math.floor(x*w/small.width))*4;
    pic.data.copy(small.data,(y*small.width+x)*4,p,p+4);
  }
  const imageId=randomUUID(),thumb=randomUUID();
  await db('SET',media(imageId),png,'EX',ttl);
  await db('SET',media(thumb),PNG.sync.write(small).toString('base64'),'EX',ttl);
  await db('SET','thumb:'+imageId,thumb,'EX',ttl);
  return {imageId,width:w,height:h,bytes:b.length,sha256:hash(b)};
}
async function run(env,name,args,db=storeFor(env),call=fetch){
  if(name==='send_line_carousel')return require('./carousel').send(env,args,db,call);
  if(name==='create_group_pairing')return issue(db,args.group);
  if(name==='stage_line_png')return stage(db,args.png);
  const {group,requestId,text,images=[]}=args;
  if(name!=='send_line'||typeof group!=='string'||!group.trim()||typeof requestId!=='string'||!uuid.test(requestId)||
     !Array.isArray(images)||images.length>5||images.some(x=>typeof x!=='string'||!uuid.test(x))||
     (text!==undefined&&(typeof text!=='string'||!text.trim()||text.length>5000))||
     !(images.length||text)||images.length+Number(!!text)>5)return {error:'arguments'};
  const all=(await Promise.all([db('HGETALL',recipients),db('HGETALL',manual)])).flat();
  const ids=all.filter((id,i)=>i%2===0&&all[i+1]===group&&/^C[0-9a-f]{32}$/i.test(id));
  if(ids.length!==1)return {error:'unknown or ambiguous group'};
  const to=ids[0],messages=text?[{type:'text',text}]:[];
  for(const id of images){
    const thumb=await db('GET','thumb:'+id);
    if(!thumb||await db('EXISTS',media(id),media(thumb))!==2)return {error:'image expired'};
    messages.push({type:'image',originalContentUrl:url(id),previewImageUrl:url(thumb)});
  }
  const headers={Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json'};
  const api=(path,opts)=>call('https://api.line.me/v2/bot/'+path,{headers,redirect:'error',signal:AbortSignal.timeout(7000),...opts});
  const summary=await api('group/'+to+'/summary',{});
  if(!summary.ok||(await summary.json()).groupName!==group)return {error:'group mismatch'};
  const body=JSON.stringify({to,messages}),key='push:'+requestId;
  if(!await db('SET',key,hash(body),'NX','EX',ttl))return {error:'duplicate requestId',state:await db('GET',key+':state')};
  const r=await api('message/push',{method:'POST',headers:{...headers,'X-Line-Retry-Key':requestId},body});
  const state=r.ok&&(await r.json()).sentMessages?.length===messages.length?'accepted_'+messages.length:'check_http_'+r.status;
  await db('SET',key+':state',state,'EX',ttl);
  return {group,requestId,state};
}
module.exports={tools,run};
