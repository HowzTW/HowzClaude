'use strict';
const {storeFor} = require('./grant');
// Retire the consumed command without forwarding it to chat.
async function capture(){ return true; }
const recipients = 'groups:daily-maxim:v1';
async function status(env,db=storeFor(env)) {
  try {
    const names = await db('HVALS',recipients);
    return {dailyMaxim:names, pending:null,
      persistent:await db('TTL',recipients) === -1};
  } catch { return {unavailable:true}; }
}
module.exports={capture,status,recipients};
