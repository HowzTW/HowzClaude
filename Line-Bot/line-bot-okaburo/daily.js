'use strict';
// Preserve existing image URLs until their 24-hour TTL expires. GET only.
const {storeFor,origin,available}=require('./grant');
const {createHash}=require('node:crypto');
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
module.exports=media;
