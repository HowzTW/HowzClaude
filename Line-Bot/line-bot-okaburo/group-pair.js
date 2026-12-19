'use strict';
const {createHash} = require('node:crypto');
const {available,storeFor} = require('./grant');
const digest = 'ef03b50400a4a8d3c4a22cbf2997636ddd8f83e40874133cbca362fe3b0fd110';
const until = Date.parse('2026-12-19T15:30:00Z');
const key = 'groups:pending:' + digest;
async function capture(event, client, env=process.env, db=storeFor(env), now=Date.now()) {
  const text = event.message.text.trim();
  if (!text.startsWith('/配對')) return false;
  if (digest === approvedDigest) return true;
  const id = event.source.groupId;
  if (!available(env) || event.source.type !== 'group' || !/^C[0-9a-f]{32}$/i.test(id) ||
      now >= until || !/^\/配對 [0-9a-f]{32}$/.test(text) ||
      createHash('sha256').update(text.slice(4)).digest('hex') !== digest) return true;
  const summary = await client.getGroupSummary(id);
  if (summary.groupId !== id || summary.groupName !== '自言自語') return true;
  await db('SET',key,JSON.stringify({id,name:summary.groupName}),'NX','EX',86400);
  return true;
}

const approvedDigest = 'ef03b50400a4a8d3c4a22cbf2997636ddd8f83e40874133cbca362fe3b0fd110';
const recipients = 'groups:daily-maxim:v1';
async function status(env,db=storeFor(env)) {
  try {
    const names = await db('HVALS',recipients);
    const row = await db('GET',key);
    return {dailyMaxim:names, pending:row ? JSON.parse(row).name : null,
      persistent:await db('TTL',recipients) === -1};
  } catch { return {unavailable:true}; }
}
module.exports={capture,status,recipients,approvedDigest};
