'use strict';
// Short-lived direct transport check. No signing key or image is stored here.
const { verify, createHash } = require('node:crypto');
const { inspect } = require('./receiver');
const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA2LQB8K0fBAh3bUFZSSH6ll6l+z4j3H+l1fbzJygsrfY=
-----END PUBLIC KEY-----`;
const expires = Date.parse('2026-12-19T03:05:00Z');

module.exports = async function testCard(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const stop = code => { res.statusCode = code; res.end(); };
  const now = Date.now();
  if (now >= expires) return stop(410);
  if (req.method !== 'POST') return stop(405);
  const stamp = req.headers['x-card-time'];
  const signature = req.headers['x-card-signature'];
  if (!signature || !/^\d{10}$/.test(stamp) || Math.abs(now - Number(stamp)*1000) > 90000) return stop(401);
  if (req.headers['content-type'] !== 'image/png') return stop(415);
  const size = Number(req.headers['content-length']);
  if (!Number.isInteger(size) || size < 45 || size > 4000000) return stop(413);
  try {
    let data = req.body;
    if (!Buffer.isBuffer(data)) {
      const chunks = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > size) return stop(413);
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks);
    }
    if (data.length !== size) return stop(400);
    const sha256 = createHash('sha256').update(data).digest('hex');
    const claim = Buffer.from('okaburo-test-v1:' + stamp + ':' + sha256);
    if (!verify(null, claim, publicKey, Buffer.from(signature,'base64'))) return stop(401);
    const result = inspect(data);
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ ...result, sha256 }));
  } catch { return stop(422); }
};
