'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {grant,origin,resource,available} = require('./grant');
const client_id = 'https://chatgpt.com/oauth/client.json';
const redirect_uri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const env = { VERCEL_ENV:'production', OKABURO_OWNER_KEY:crypto.randomBytes(32).toString('hex'),
  OKABURO_KV_REST_API_URL:'https://test.upstash.io',OKABURO_KV_REST_API_TOKEN:'mock' };
const verifier = crypto.randomBytes(32).toString('base64url');
const query = {client_id,redirect_uri,resource,response_type:'code',scope:'cards:verify',state:'check',
  code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'};
function fixture() {
  let time = Date.now();
  const m = new Map();
  async function db(cmd,k,v,...args) {
    if (cmd === 'SET') { m.set(k,v); return 'OK'; }
    if (cmd === 'GET') return m.get(k);
    if (cmd === 'GETDEL') { const val=m.get(k); m.delete(k); return val; }
    if (cmd === 'EVAL') {
      const [key,prior,next] = args;
      if (m.get(key)!==prior) return 0;
      if (next) m.set(key,next); else m.delete(key);
      return 1;
    }
    throw Error(cmd);
  }
  const g=grant(env,db,()=>time);
  async function call(url,body,cookie,source=origin) {
    const res={ statusCode:200,setHeader(k,v){this[k]=v;},end(data){this.data=data;} };
    await g.handle({url,method:body?'POST':'GET',body,headers:{
      'content-type':'application/x-www-form-urlencoded',origin:source,cookie
    }},res);
    return res;
  }
  async function consent(key=env.OKABURO_OWNER_KEY) {
    const form=await call('/oauth/authorize?'+new URLSearchParams(query));
    const cookie=form['Set-Cookie'].split(';')[0];
    return call('/oauth/authorize',{key,nonce:cookie.split('=')[1]},cookie);
  }
  return {call,consent,valid:g.valid,advance(){time+=601000;}};
}
test('owner setup and rejected login',async()=>{
  assert.ok(available(env));
  assert.ok(!available({...env,OKABURO_OWNER_KEY:''}));
  const f=fixture();
  assert.equal((await f.consent('wrong')).statusCode,403);
  for (const change of [{redirect_uri:'https://example.org'}, {client_id:'other'}, {scope:'send'}, {resource:'wrong'}, {code_challenge_method:'plain'}]) {
    assert.equal((await f.call('/oauth/authorize?'+new URLSearchParams({...query,...change}))).statusCode,400);
  }
});
test('PKCE, single use, expiry, rotation and revocation',async()=>{
  const f=fixture();
  const exchange=async v=>{
    const u=new URL((await f.consent()).Location);
    assert.equal(u.searchParams.get('iss'),origin);
    return {client_id,resource,redirect_uri,grant_type:'authorization_code',code:u.searchParams.get('code'),code_verifier:v};
  };
  const token=params=>f.call('/oauth/token',params);
  assert.equal((await token(await exchange('z'.repeat(43)))).statusCode,400);
  const params=await exchange(verifier);
  const first=JSON.parse((await token(params)).data);
  assert.ok(await f.valid(first.access_token));
  assert.equal((await token(params)).statusCode,400);
  f.advance();
  assert.ok(!await f.valid(first.access_token));
  const refresh={client_id,resource,grant_type:'refresh_token',refresh_token:first.refresh_token};
  const next=JSON.parse((await token(refresh)).data);
  assert.ok(await f.valid(next.access_token));
  assert.notEqual(next.refresh_token,first.refresh_token);
  assert.equal((await token(refresh)).statusCode,400);
  await f.call('/oauth/revoke',{client_id,token:next.refresh_token});
  assert.ok(!await f.valid(next.access_token));
  assert.equal((await token({...refresh,refresh_token:next.refresh_token})).statusCode,400);
});

test('OAuth requires the dedicated Redis connection even when legacy settings exist', () => {
  const legacy = { ...env, KV_REST_API_URL:'https://old.upstash.io', KV_REST_API_TOKEN:'old' };
  assert.ok(available(legacy));
  assert.ok(!available({...legacy, OKABURO_KV_REST_API_URL:undefined}));
  assert.ok(!available({...legacy, OKABURO_KV_REST_API_TOKEN:undefined}));
});

test('consent permits origin-only referrers and rejects null or foreign origins', async () => {
  const f = fixture();
  const form = await f.call('/oauth/authorize?'+new URLSearchParams(query));
  assert.equal(form['Referrer-Policy'], 'strict-origin');
  const cookie = form['Set-Cookie'].split(';')[0];
  const body = {key:env.OKABURO_OWNER_KEY, nonce:cookie.split('=')[1]};
  for (const source of ['null','https://example.org']) {
    assert.equal((await f.call('/oauth/authorize',body,cookie,source)).statusCode,400);
  }
  const result = await f.call('/oauth/authorize',body,cookie);
  assert.equal(result.statusCode,303);
  assert.equal(result['Referrer-Policy'],'no-referrer');
});
