'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { receiver } = require('./receiver');
const env = { VERCEL_ENV:'preview', OKABURO_FILE_HOST:'files.example',
  OKABURO_ORIGIN:'https://cards.example', OKABURO_ISSUER:'https://identity.example',
  OKABURO_JWKS_URL:'https://identity.example/keys', OKABURO_SUBJECT:'owner' };
let pair, headers;
async function sign(changes = {}, key = pair.privateKey) {
  const { SignJWT } = await import('jose');
  const claims = { iss: env.OKABURO_ISSUER, sub: 'owner', aud: env.OKABURO_ORIGIN + '/mcp',
    scope: 'cards:verify', exp: Math.floor(Date.now()/1000)+600, ...changes };
  const jwt = await new SignJWT(claims).setProtectedHeader({alg:'ES256'}).setIssuedAt().sign(key);
  return { authorization:'Bearer ' + jwt, 'content-type':'application/json' };
}
test.before(async () => {
  pair = await (await import('jose')).generateKeyPair('ES256');
  headers = await sign();
});
const files = ['first','second','third'].map((key,i) => {
  const png = new PNG({ width: 1536, height: 2048 });
  png.data.fill(255 - i);
  return PNG.sync.write(png);
});
function args() {
  return Object.fromEntries(['first','second','third'].map((key,i) =>
    [key, { file_id: key, download_url: 'https://files.example/' + i }]));
}
async function call({ config = env, auth = headers, method = 'tools/call', input = args(), source = files } = {}) {
  const responseHeaders = {}; let status = 200, result, count = 0;
  const handler = receiver(config, async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    assert.equal(url, 'https://files.example/' + count);
    return new Response(source[count++]);
  }, pair.publicKey);
  const body = { jsonrpc: '2.0', id: 1, method, params: { name: 'verify_three_cards', arguments: input } };
  await handler({ headers: auth, method: 'POST', body }, {
    setHeader(k,v) { responseHeaders[k]=v; }, set statusCode(n) { status = n; }, end(s) { if (s) result = JSON.parse(s); }
  });
  return { status, result, count, responseHeaders };
}
test('disabled without production opt-in or configuration and requires authentication', async () => {
  assert.equal((await call({config:{}})).status,503);
  assert.equal((await call({config:{...env,VERCEL_ENV:'production'}})).status,503);
  assert.equal((await call({auth:{'content-type':'application/json'}})).status,401);
});
test('MCP handshake and file parameters', async () => {
  assert.ok((await call({method:'initialize'})).result.result.capabilities.tools);
  const [tool] = (await call({method:'tools/list'})).result.result.tools;
  assert.deepEqual(tool._meta['openai/fileParams'], Object.keys(args()));
});
test('rejects untrusted links before any download', async () => {
  const input = args();
  input.third.download_url = 'https://other.example/a';
  const r = await call({input});
  assert.equal(r.count, 0);
  assert.equal(r.result.error.code,-32602);
});
test('rejects duplicate pixels, oversized or damaged images', async () => {
  for (const bad of [files[0], Buffer.alloc(10000001), files[1].subarray(0,100)]) {
    const r = await call({source:[files[0],bad,files[2]]});
    assert.equal(r.result.result.isError,true);
    assert.equal(r.count,2);
  }
});
test('three full PNG decodes in order', async () => {
  const r = await call();
  const cards = JSON.parse(r.result.result.content[0].text).cards;
  assert.deepEqual(cards.map(c => c.bytes),files.map(f => f.length));
  assert.equal(new Set(cards.map(c => c.pixels)).size,3);
});

test('reject wrong issuer, audience, account, expiration, key and scope before fetching', async () => {
  for (const claims of [{iss:'other'}, {aud:'other'}, {sub:'other'}, {exp:1}]) {
    const r = await call({auth:await sign(claims)});
    assert.equal(r.status,401);
    assert.equal(r.count,0);
  }
  const other = await (await import('jose')).generateKeyPair('ES256');
  assert.equal((await call({auth:await sign({},other.privateKey)})).status,401);
  assert.equal((await call({auth:await sign({scope:'cards:verify2'})})).status,403);
  assert.ok((await call({auth:{'content-type':'application/json'}})).responseHeaders['WWW-Authenticate'].includes('oauth-protected-resource/mcp'));
});

test('public discovery does not advertise a disabled receiver', async () => {
  const config = { VERCEL_ENV:'production' };
  const r = await call({config,method:'tools/list'});
  assert.deepEqual(r.result.result.tools, []);
  assert.equal(r.count,0);
  assert.equal((await call({config:{...env,...config,OKABURO_ENABLE_OAUTH:'true'},auth:{'content-type':'application/json'}})).status,401);
});
