'use strict';
const {storeFor} = require('./grant');
const target='小家碧玉';
async function capture(event,client){
  const id=event.source.groupId;
  if(event.source.type!=='group'||!/^C[0-9a-f]{32}$/i.test(id)||Date.now()>=Date.parse('2026-12-21T00:00:00+08:00'))return;
  const token=event.message.text.trim().match(/^\/配對 ([a-f0-9]{20})$/)?.[1];
  if(!token||require('node:crypto').createHash('sha256').update(token).digest('hex')!=='fa9925fc4edbe1a8a6304d03c77b77abd4d1f49ebb1e33ff4972f60eb40e8ea0')return;
  const summary=await client.getGroupSummary(id);
  if(summary.groupName!==target||summary.groupId!==id)return;
  await storeFor(process.env)('EVAL',`
    if redis.call('HLEN',KEYS[1]) ~= 1 or redis.call('HVALS',KEYS[1])[1] ~= ARGV[3] or redis.call('HEXISTS',KEYS[1],ARGV[1]) == 1 then return 0 end
    if not redis.call('SET',KEYS[2],'1','NX','EX',86400) then return 0 end
    return redis.call('HSETNX',KEYS[1],ARGV[1],ARGV[2])`,2,recipients,'pair:fa9925fc4edbe1a8',id,target,'自言自語');
}
const recipients = 'groups:daily-maxim:v1';
async function status(env,db=storeFor(env)) {
  try {
    const names = await db('HVALS',recipients);
    return {dailyMaxim:names, pending:null,
      persistent:await db('TTL',recipients) === -1};
  } catch { return {unavailable:true}; }
}
module.exports={capture,status,recipients};
