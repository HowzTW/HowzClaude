'use strict';
const {createHash}=require('node:crypto');
const {origin}=require('./grant');
const {recipients,manual}=require('./group-pair');
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const lifetime=7*86400;
const {appId}=require('./share');
function carousel(images,liffId){
  return {type:'flex',altText:'三張圖片｜左右滑動瀏覽，點圖開啟原圖',
    contents:{type:'carousel',contents:images.map(id=>{
      const url=origin+'/daily/'+id+'.png';
      const bubble={type:'bubble',size:'giga',hero:{type:'image',url,size:'full',
        aspectRatio:'3:4',aspectMode:'fit',action:{type:'uri',label:'查看原圖',uri:url}}};
      if(liffId)bubble.footer={type:'box',layout:'vertical',paddingAll:'sm',contents:[
        {type:'button',height:'sm',style:'link',color:'#127650',
          action:{type:'uri',label:'分享給好友',uri:'https://liff.line.me/'+liffId+'?card='+id}}
      ]};
      return bubble;
    })}};
}
// The current OAuth server has one owner. Only accept original IDs issued by
// stage_line_png in that owner's store, never external URLs or thumbnail IDs.
const reserve=`
  if redis.call('EXISTS',KEYS[1])==1 then return 0 end
  for i=2,math.min(#KEYS,10) do if redis.call('EXISTS',KEYS[i])==0 then return -1 end end
  redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2])
  for i=2,4 do redis.call('EXPIRE',KEYS[i],ARGV[2]) end
  if #KEYS==13 then
    for i=8,10 do
      redis.call('EXPIRE',KEYS[i],ARGV[2])
      redis.call('SET',KEYS[i+3],redis.call('GET',KEYS[i-3]),'EX',ARGV[2])
    end
  end
  return 1`;
async function send(env,args,db,call){
  const {group,images,requestId}=args;
  if(Object.keys(args).length!==3||typeof group!=='string'||!group.trim()||!uuid(requestId)||
    !Array.isArray(images)||images.length!==3||!images.every(uuid)||new Set(images).size!==3)
    return {error:'invalid arguments'};
  const out={group,requestId},key='push:'+requestId;
  const fail=error=>({...out,error,state:'not_sent'});
  const all=(await Promise.all([db('HGETALL',recipients),db('HGETALL',manual)])).flat();
  const ids=all.filter((v,i)=>i%2===0&&all[i+1]===group&&/^C[0-9a-f]{32}$/i.test(v));
  if(ids.length!==1)return fail('unknown or ambiguous group');
  const to=ids[0],messages=[carousel(images,appId(env))],body=JSON.stringify({to,messages});
  const fingerprint=sha(body);
  async function previous(value){
    if(value!==fingerprint)return fail('requestId conflict');
    return {...out,state:await db('GET',key+':state')||'unknown',duplicate:true};
  }
  const existing=await db('GET',key);
  if(existing)return previous(existing);
  const keys=images.map(id=>'media:'+sha(id));
  const hashes=new Set();
  for(const k of keys){
    const png=await db('GET',k);
    if(!png)return fail('image expired');
    const bytes=Buffer.from(png,'base64');
    if(bytes.length<33||bytes.readUInt32BE(0)!==0x89504e47||!bytes.readUInt32BE(16)||
      bytes.readUInt32BE(16)*4!==bytes.readUInt32BE(20)*3)return fail('expected 3:4 PNG');
    hashes.add(sha(bytes));
  }
  if(hashes.size!==3)return fail('duplicate image');
  const headers={Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json'};
  const api=(path,opts={})=>call('https://api.line.me/v2/bot/'+path,{headers,redirect:'error',signal:AbortSignal.timeout(10000),...opts});
  const summary=await api('group/'+to+'/summary');
  const live=summary.ok&&await summary.json();
  if(!live||live.groupId!==to||live.groupName!==group)return fail('group mismatch');
  const valid=await api('message/validate/push',{method:'POST',body:JSON.stringify({messages})});
  if(valid.status!==200)return fail('validation HTTP '+valid.status);
  const mappings=images.map(id=>'thumb:'+id);
  const reserveKeys=[key,...keys,...mappings];
  const shareKeys=[];
  if(appId(env)){
    const thumbs=await Promise.all(mappings.map(k=>db('GET',k)));
    if(!thumbs.every(uuid))return fail('preview expired');
    reserveKeys.push(...thumbs.map(t=>'media:'+sha(t)));
    shareKeys.push(...images.map(id=>'share:'+sha(id)));
  }
  const locked=await db('EVAL',reserve,reserveKeys.length+shareKeys.length,...reserveKeys,...shareKeys,fingerprint,lifetime);
  if(locked===0)return previous(await db('GET',key));
  if(locked!==1)return fail('staging expired');
  let state='unknown';
  try{
    const r=await api('message/push',{method:'POST',body,headers:{...headers,'X-Line-Retry-Key':requestId}});
    if(r.status===200)state='accepted_carousel_3';
    else if(r.status>=400&&r.status<500&&![408,409,429].includes(r.status))state='rejected_'+r.status;
  }catch{} // Never retry after dispatch, including on timeout.
  try{await db('SET',key+':state',state,'EX',lifetime)}catch{return {...out,state,receiptStored:false}}
  return {...out,state};
}
module.exports={send,carousel};
