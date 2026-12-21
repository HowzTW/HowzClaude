'use strict';
const {storeFor}=require('./grant');
const {createHash,randomBytes}=require('node:crypto');
const recipients='groups:daily-maxim:v1';
const manual='groups:manual:v1';
const hash=s=>createHash('sha256').update(s).digest('hex');
const pending=name=>'pair:pending:'+hash(name);
const digest=(name,code)=>hash(name+':'+code);
const unique=`
  for i=1,2 do
    for _,n in ipairs(redis.call('HVALS',KEYS[i])) do
      if n==ARGV[1] then return 0 end
    end
  end
`;
async function issue(db,name){
  if(typeof name!=='string'||!name.trim()||name.length>128||/[\x00-\x1f]/.test(name))return {error:'invalid group'};
  const code=randomBytes(16).toString('hex');
  const expiresAt=new Date(Date.now()+3600000).toISOString();
  const ok=await db('EVAL',unique+`
    redis.call('SET',KEYS[3],ARGV[2],'EX',3600)
    return 1`,3,recipients,manual,pending(name),name,digest(name,code));
  return ok===1?{group:name,command:'/配對 '+code,expiresAt}:{error:'group already registered'};
}
async function capture(event,client){
  const id=event.source.groupId;
  if(event.source.type!=='group'||!/^C[0-9a-f]{32}$/i.test(id))return;
  const code=event.message.text.trim().match(/^\/配對 ([a-f0-9]{32})$/)?.[1];
  if(!code)return;
  const {groupName:name,groupId}=await client.getGroupSummary(id);
  if(groupId!==id||typeof name!=='string'||!name.trim())return;
  const d=digest(name,code);
  return storeFor(process.env)('EVAL',unique+`
    if redis.call('HEXISTS',KEYS[1],ARGV[3])==1 or redis.call('HEXISTS',KEYS[2],ARGV[3])==1 then return 0 end
    if redis.call('GET',KEYS[3])~=ARGV[2] then return 0 end
    redis.call('DEL',KEYS[3])
    return redis.call('HSETNX',KEYS[2],ARGV[3],ARGV[1])`,3,
    recipients,manual,pending(name),name,d,id);
}
async function status(env,db=storeFor(env)){
  try{
    // Both legacy keys form a single paired directory. No subscription semantics.
    const [a,b,x,y]=await Promise.all([db('HVALS',recipients),db('HVALS',manual),db('TTL',recipients),db('TTL',manual)]);
    return {pairedGroups:[...a,...b],persistent:[x,y].every(t=>t===-1||t===-2)};
  }catch{return {unavailable:true};}
}
module.exports={capture,status,recipients,manual,issue};
