'use strict';
// Single-owner authorization for the production verifier. No LINE credentials.
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const origin = 'https://line-bot-okaburo.vercel.app';
const resource = origin + '/mcp';
const client = 'https://chatgpt.com/oauth/client.json';
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
const scope = 'cards:verify';
const random = () => randomBytes(32).toString('base64url');
const digest = s => createHash('sha256').update(s).digest('base64url');
const good = s => typeof s === 'string' && /^[\w-]{43}$/.test(s);
const metadata = {
  issuer: origin, authorization_endpoint: origin + '/oauth/authorize',
  token_endpoint: origin + '/oauth/token', revocation_endpoint: origin + '/oauth/revoke',
  authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true,
  response_types_supported: ['code'], grant_types_supported: ['authorization_code','refresh_token'],
  code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['line:send','cards:daily']
};

function available(e) {
  return e.VERCEL_ENV === 'production' && e.OKABURO_OWNER_KEY?.length >= 32 &&
    e.OKABURO_KV_REST_API_TOKEN && /^https:\/\/[a-z0-9-]+\.upstash\.io\/?$/.test(e.OKABURO_KV_REST_API_URL);
}

function storeFor(e) {
  return async (...args) => {
    const r = await fetch(e.OKABURO_KV_REST_API_URL, { method:'POST', redirect:'error',
      headers:{ Authorization:'Bearer ' + e.OKABURO_KV_REST_API_TOKEN, 'Content-Type':'application/json' },
      signal: AbortSignal.timeout(4000), body:JSON.stringify(args) });
    if (!r.ok) throw Error('store');
    const data = await r.json();
    if (data.error || !Object.hasOwn(data,'result')) throw Error('store');
    return data.result;
  };
}

// A single active grant. Compare before writing so simultaneous refreshes cannot both succeed.
const swap = "if redis.call('get',KEYS[1]) ~= ARGV[1] then return 0 end " +
  "if ARGV[2] == '' then redis.call('del',KEYS[1]) else redis.call('set',KEYS[1],ARGV[2],'EX',ARGV[3]) end return 1";
function grant(e, db = storeFor(e), clock = Date.now) {
  const prefix = 'okaburo:verify:v1:' + digest('namespace:' + e.OKABURO_OWNER_KEY) + ':';
  const key = prefix + 'session';
  const exchange = async (prior, next) => db('EVAL',swap,1,key,prior,next,2592000);
  const valid = async (value,daily=false) => {
    if (!good(value)) return false;
    const record = JSON.parse(await db('GET',key) || 'null');
    return !!record && record.a === digest(value) && record.exp > clock() && (!daily || record.scope==='line:send' || (daily===true && record.scope==='cards:daily'));
  };
  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://chatgpt.com");
    const json = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(body));
    };
    const bad = (error = 'invalid_request') => json(400,{error});
    if (req.url.length > 8192) return bad();
    const url = new URL(req.url,origin);
    const path = url.pathname;
    if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') return json(200,metadata);
    if (req.method === 'GET' && path === '/oauth/authorize') {
      const q = url.searchParams;
      if (q.get('client_id') !== client || q.get('redirect_uri') !== callback ||
          q.get('response_type') !== 'code' || q.get('resource') !== resource ||
          ![scope,'cards:daily','line:send'].includes(q.get('scope')) || q.get('code_challenge_method') !== 'S256' ||
          !good(q.get('code_challenge')) || !q.get('state') || q.get('state').length > 2048) return bad();
      // Preserve query only in a short-lived server-side transaction.
      const nonce = random();
      await db('SET',prefix+'consent:'+digest(nonce),JSON.stringify({
        scope:q.get('scope'),state:q.get('state'), challenge:q.get('code_challenge')
      }),'EX',300);
      // Keep Origin on same-origin form POSTs without sending OAuth query parameters.
      res.setHeader('Referrer-Policy','strict-origin');
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.setHeader('Set-Cookie','__Host-okaburo='+nonce+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=300');
      return res.end(`<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>岡武郎授權</title><h1>授權 ChatGPT ${q.get('scope')==='line:send'?'傳送 LINE 訊息':q.get('scope')==='cards:daily'?'每日傳送小卡':'驗證小卡'}</h1>
<p>僅限由你從 ChatGPT 主動發起的連線。${q.get('scope')==='line:send'?'允許 ChatGPT 隨時向已配對的指定 LINE 群組傳送文字及圖片，可多次傳送，含每日小卡、驗圖及 24 小時暫存。':q.get('scope')==='cards:daily'?'允許驗圖、暫存 24 小時，每天台灣時間 08:00 至 08:29 可傳送一次三張圖到「自言自語」。':'允許檢查圖片，無法傳送 LINE 訊息。'}配對成功會取代先前的連線。閒置 30 天後失效。</p>
<form method="post" action="/oauth/authorize">
<input type="hidden" name="nonce" value="${nonce}">
<label>岡武郎專用配對密碼 <input type="password" name="key" required autocomplete="off"></label>
<button>同意配對</button></form><p>不授權請關閉頁面。</p></html>`);
    }
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) return bad();
    if (Number(req.headers['content-length']) > 8192) return bad();
    let body = req.body;
    if (!body) {
      const parts = [];
      let n = 0;
      for await (const part of req) { n += part.length; if (n > 8192) return bad(); parts.push(part); }
      body = Buffer.concat(parts);
    }
    if (typeof body === 'string' || Buffer.isBuffer(body)) body = Object.fromEntries(new URLSearchParams(body.toString()));
    if (!body || typeof body !== 'object' || Object.values(body).some(x=>typeof x !== 'string')) return bad();
    if (path === '/oauth/authorize') {
      if (req.headers.origin !== origin || !good(body.nonce) ||
          !req.headers.cookie?.split(/; */).includes('__Host-okaburo='+body.nonce)) return bad();
      const pending = await db('GETDEL',prefix+'consent:'+digest(body.nonce));
      if (!pending || typeof body.key !== 'string' ||
          !timingSafeEqual(Buffer.from(digest(body.key)),Buffer.from(digest(e.OKABURO_OWNER_KEY)))) return json(403,{error:'access_denied'});
      const { state,challenge,scope:chosen } = JSON.parse(pending);
      const code = random();
      await db('SET',prefix+'code:'+digest(code),JSON.stringify({challenge,chosen}),'EX',90);
      const redirect = new URL(callback);
      redirect.search = new URLSearchParams({code,state,iss:origin});
      res.statusCode = 303;
      res.setHeader('Location',redirect.href);
      return res.end();
    }
    if (body.client_id !== client) return bad('invalid_client');
    if (path === '/oauth/revoke') {
      if (!good(body.token)) return json(200,{});
      const prior = await db('GET',key);
      const g = JSON.parse(prior || 'null');
      if (g && [g.a,g.r].includes(digest(body.token))) await exchange(prior,'');
      return json(200,{});
    }
    if (path !== '/oauth/token' || body.resource !== resource ||
        (body.scope !== undefined && ![scope,'cards:daily','line:send'].includes(body.scope))) return bad();
    const access = random(), refresh = random();
    let chosen;
    const record = () => JSON.stringify({scope:chosen,a:digest(access), r:digest(refresh), exp:clock()+600000});
    if (body.grant_type === 'authorization_code') {
      if (body.redirect_uri !== callback || !good(body.code) ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier || '')) return bad();
      const challenge = await db('GETDEL',prefix+'code:'+digest(body.code));
      const issued=JSON.parse(challenge||'null');
      chosen=issued?.chosen;
      if (!chosen || (body.scope && body.scope!==chosen) || issued.challenge !== digest(body.code_verifier)) return bad('invalid_grant');
      await db('SET',key,record(),'EX',2592000);
    } else if (body.grant_type === 'refresh_token' && good(body.refresh_token)) {
      const prior = await db('GET',key);
      chosen=JSON.parse(prior||'null')?.scope||scope;
      if ((body.scope && body.scope!==chosen) || !prior || JSON.parse(prior).r !== digest(body.refresh_token) || !(await exchange(prior,record()))) return bad('invalid_grant');
    } else return bad('unsupported_grant_type');
    return json(200,{access_token:access,refresh_token:refresh,token_type:'Bearer',expires_in:600,scope:chosen});
  }
  return {handle,valid};
}
module.exports = {grant,available,origin,resource,metadata,storeFor};
