'use strict';
// One-time deployment migration for the owner's confirmed pairing only.
const {storeFor,available} = require('./grant');
const {recipients,approvedDigest} = require('./group-pair');
async function migrate(db) {
  const key='groups:pending:'+approvedDigest;
  const raw=await db('GET',key);
  if (!raw) return;
  const {id,name}=JSON.parse(raw);
  if (name!=='自言自語'||!/^C[0-9a-f]{32}$/.test(id)) throw Error('Unexpected pending group');
  const ok=await db('EVAL',`
    if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end
    redis.call('HSETNX',KEYS[2],ARGV[2],ARGV[3])
    if redis.call('HGET',KEYS[2],ARGV[2]) ~= ARGV[3] then return 0 end
    redis.call('DEL',KEYS[1])
    return 1`,2,key,recipients,raw,id,name);
  if (!ok && await db('HGET',recipients,id)!==name) throw Error('Pairing changed');
}
if (process.env.VERCEL==='1' && available(process.env)) {
  migrate(storeFor(process.env)).catch(()=>{console.error('Group migration failed'); process.exitCode=1;});
}
