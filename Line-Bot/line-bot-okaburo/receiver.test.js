'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { receiver } = require('./receiver');
const env = { VERCEL_ENV: 'preview', OKABURO_TEST_TOKEN: 'x'.repeat(32), OKABURO_FILE_HOST: 'files.example' };
const headers = { authorization: 'Bearer ' + env.OKABURO_TEST_TOKEN, 'content-type': 'application/json' };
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
  let status = 200, result, count = 0;
  const handler = receiver(config, async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    assert.equal(url, 'https://files.example/' + count);
    return new Response(source[count++]);
  });
  const body = { jsonrpc: '2.0', id: 1, method, params: { name: 'verify_three_cards', arguments: input } };
  await handler({ headers: auth, method: 'POST', body }, {
    setHeader() {}, set statusCode(n) { status = n; }, end(s) { if (s) result = JSON.parse(s); }
  });
  return { status, result, count };
}
test('disabled outside preview, without config or without authentication', async () => {
  assert.equal((await call({config:{}})).status,404);
  assert.equal((await call({config:{...env,VERCEL_ENV:'production'}})).status,404);
  assert.equal((await call({auth:{}})).status,401);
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
