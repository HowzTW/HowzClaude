'use strict';

const owner = require('./grant');
const statusTool = {
  name: 'check_connection', description: 'Check owner pairing only. No file access or messaging.',
  inputSchema: {type:'object',properties:{},additionalProperties:false},
  securitySchemes: [{type:'oauth2',scopes:['cards:verify']}],
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const { createHash } = require('node:crypto');
const { PNG } = require('pngjs');
const fields = ['first', 'second', 'third'];
const file = {
  type: 'object', required: ['download_url', 'file_id'],
  properties: {
    download_url: { type: 'string' }, file_id: { type: 'string' },
    file_name: { type: 'string' }, mime_type: { type: 'string' }
  }
};
const scope = 'cards:verify';
const securitySchemes = [{ type: 'oauth2', scopes: [scope] }];
const tool = {
  name: 'verify_three_cards',
  description: 'Verify three distinct 1536x2048 PNG cards in memory. No storage or delivery.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: fields,
    properties: Object.fromEntries(fields.map(key => [key, file]))
  },
  securitySchemes,
  _meta: { securitySchemes, 'openai/fileParams': fields },
  annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true }
};
const dailyAuth=[{type:'oauth2',scopes:['line:send']}];
const dateField={date:{type:'string',description:'Taipei YYYY-MM-DD'}};
const prep={...tool,name:'prepare_daily_cards',description:'Stage three dated PNGs in Redis for 24 hours for 自言自語. Does not send.',
  securitySchemes:dailyAuth,_meta:{securitySchemes:dailyAuth,'openai/fileParams':fields},
  inputSchema:{type:'object',additionalProperties:false,properties:{...tool.inputSchema.properties,...dateField},required:[...fields,'date']},
  annotations:{...tool.annotations,readOnlyHint:false}};
const push={...prep,name:'send_daily_cards',description:'Send today’s three prepared cards once to LINE group 自言自語, 08:00–08:29 Taiwan.',
  inputSchema:{type:'object',additionalProperties:false,properties:dateField,required:['date']},
  _meta:{securitySchemes:dailyAuth},annotations:{...prep.annotations,destructiveHint:true}};
const sourceTool = {
  ...tool, name: 'inspect_card_source',
  description: 'Report only the HTTPS hostname of one ChatGPT card file reference. No download, storage or messaging.',
  inputSchema: {type:'object', additionalProperties:false, required:['card'], properties:{card:file}},
  _meta: {securitySchemes, 'openai/fileParams':['card']},
  annotations: statusTool.annotations
};
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];

function check(condition) {
  if (!condition) throw new Error('invalid input');
}

async function readLimited(stream, limit) {
  const parts = [];
  let length = 0;
  for await (const part of stream) {
    length += part.length;
    check(length <= limit);
    parts.push(part);
  }
  return Buffer.concat(parts, length);
}

function inspect(bytes) {
  check(bytes.length >= 45 && bytes.length <= 10000000);
  check(bytes.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452');
  check(bytes.readUInt32BE(16) === 1536 && bytes.readUInt32BE(20) === 2048);
  // Limit the decoder to regular non-interlaced 8-bit RGB/RGBA cards.
  check(bytes[24] === 8 && [2, 6].includes(bytes[25]) && bytes[28] === 0);
  check(bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082');
  const { width, height, data } = PNG.sync.read(bytes, { checkCRC: true });
  check(data.length === 1536 * 2048 * 4);
  return { width, height, bytes: bytes.length,
    pixels: createHash('sha256').update(data).digest('hex') };
}

function settings(env) {
  if (owner.available(env)) {
    const pilot = env.VERCEL_ENV === 'production' && env.OKABURO_FILE_HOST === undefined;
    const host = pilot ? 'sdmntprnznorth.oaiusercontent.com' : env.OKABURO_FILE_HOST;
    return {origin:owner.origin, issuer:owner.origin, resource:owner.resource,
      local:true, pilot, host:host && /^[a-z0-9.-]+$/.test(host) ? host : null};
  }
  if (env.VERCEL_ENV !== 'preview' && !(env.VERCEL_ENV === 'production' && env.OKABURO_ENABLE_OAUTH === 'true')) return null;
  try {
    const { OKABURO_ORIGIN: origin, OKABURO_ISSUER: issuer,
      OKABURO_JWKS_URL: jwks, OKABURO_SUBJECT: subject, OKABURO_FILE_HOST: host } = env;
    for (const url of [origin, issuer, jwks]) {
      const u = new URL(url);
      check(u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.search);
    }
    check(new URL(origin).origin === origin && subject?.trim() && host && /^[a-z0-9.-]+$/.test(host));
    return { origin, issuer, jwks, subject, host, resource: origin + '/mcp' };
  } catch { return null; }
}

function metadata(req, res) {
  const config = settings(process.env);
  if (config?.local && req.headers.host !== new URL(owner.origin).host) {
    res.statusCode = 404;
    return res.end();
  }
  if (!config || req.method !== 'GET') {
    res.statusCode = config ? 405 : 404;
    return res.end();
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ resource: config.resource, authorization_servers: [config.issuer],
    scopes_supported: config.local ? ['line:send'] : [scope], bearer_methods_supported: ['header'] }));
}

function receiver(env, download, testKey) {
  const config = settings(env);
  let keys = testKey;
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const stop = code => { res.statusCode = code; res.end(); };
    if (config?.local && req.headers.host !== new URL(owner.origin).host) return stop(404);
    if (req.headers.origin && req.headers.origin !== config?.origin) return stop(403);
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return stop(405); }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return stop(415);

    let id = null;
    const reply = payload => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id, ...payload }));
    };
    const fail = (code, message) => reply({ error: { code, message } });
    let rpc;
    try {
      const limit=config?.local && req.headers.authorization ? 4400000 : 65536;
      const body = req.body ?? await readLimited(req, limit);
      check(Buffer.isBuffer(body) ? body.length <= limit : Buffer.byteLength(JSON.stringify(body)) <= limit);
      rpc = typeof body === 'string' || Buffer.isBuffer(body) ? JSON.parse(body.toString()) : body;
    } catch { return fail(-32700, 'Invalid JSON'); }
    if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return fail(-32600, 'Invalid request');
    if (rpc.id === undefined) return stop(202);
    if (!['string', 'number'].includes(typeof rpc.id)) return fail(-32600, 'Invalid id');
    id = rpc.id;
    const params = rpc.params || {};
    switch (rpc.method) {
      case 'initialize':
        return reply({ result: {
          protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
          capabilities: { tools: {} }, serverInfo: { name: 'okaburo', version: '1.1.0' }
        } });
      case 'ping': return reply({ result: {} });
      case 'tools/list': return reply({ result: { tools: config?.local ? (config.host ? [{...statusTool,description:'Check pairing, on-demand LINE consent and daily batch status.', securitySchemes:dailyAuth},{...tool,securitySchemes:dailyAuth,_meta:{...tool._meta,securitySchemes:dailyAuth}},prep,push,...require("./flex").tools] : [statusTool,sourceTool]) : config ? [tool] : [] } });
      case 'tools/call': break;
      default: return fail(-32601, 'Unknown method');
    }
    if (!config) return stop(503);
    const { origin, host, issuer, subject, resource, jwks } = config;
    const staging=config.local && params.name===prep.name;
    const sending=config.local && params.name===push.name;
    const flexible=config.local && !!host && require('./flex').tools.some(t=>t.name===params.name);
    const challenge = 'Bearer resource_metadata="' + origin +
      '/.well-known/oauth-protected-resource/mcp", scope="' + (config.local?'line:send':scope) + '"';
    const reject = code => {
      res.setHeader('WWW-Authenticate', challenge +
        (code === 403 ? ', error="insufficient_scope"' : ''));
      return stop(code);
    };
    const match = /^Bearer ([^ ]+)$/i.exec(req.headers.authorization || '');
    if (!match) return reject(401);
    if (config.local) {
      try {
        if (!await owner.grant(env).valid(match[1])) return reject(401);
      } catch { return stop(503); }
      const daily=require('./daily');
      const allowed=await owner.grant(env).valid(match[1],true);
      if ((staging||sending)&&!allowed)return reject(403);
      const report=x=>reply({result:{content:[{type:'text',text:JSON.stringify(x)}]}});
      if(flexible){
        if(!await owner.grant(env).valid(match[1],'line:send'))return reject(403);
        try{return report(await require('./flex').run(env,params.name,params.arguments||{}))}
        catch{return fail(-32603,'Check request status before retrying')}
      }
      if (sending){
        try{return report(await daily.send(env,params.arguments?.date,await owner.grant(env).valid(match[1],'line:send')))}
        catch{return fail(-32603,'Check status before any retry')}
      }
      if (params.name === statusTool.name) {
        return reply({result:{content:[{type:'text',text:JSON.stringify({
          group:await require('./group-pair').status(env), paired:true, fileHostConfigured:!!host, delivery:allowed, flexibleDelivery:await owner.grant(env).valid(match[1],'line:send'), batch:await daily.status(env)
        })}]}});
      }
      if (!host && params.name === sourceTool.name) {
        try {
          const card = params.arguments?.card;
          check(typeof card?.file_id === 'string' && card.file_id.trim());
          check(typeof card.download_url === 'string');
          const u = new URL(card.download_url);
          check(u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash);
          check(/^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname));
          return reply({result:{content:[{type:'text',text:JSON.stringify({
            hostname:u.hostname, downloaded:false, delivery:false
          })}]}});
        } catch { return fail(-32602, 'Expected one HTTPS card reference'); }
      }
      if (!host) return fail(-32602, 'Image origin not configured');
    } else try {
      const { jwtVerify, createRemoteJWKSet } = await import('jose');
      keys ||= createRemoteJWKSet(new URL(jwks), { timeoutDuration: 4000 });
      const { payload } = await jwtVerify(match[1], keys, {
        issuer, audience: resource, subject, algorithms: ['RS256', 'ES256'],
        requiredClaims: ['exp', 'iat'], maxTokenAge: '1h'
      });
      if (typeof payload.scope !== 'string' || !payload.scope.split(' ').includes(scope)) return reject(403);
    } catch { return reject(401); }
    if (!staging && params.name !== tool.name) return fail(-32602, 'Unknown tool');
    let urls;
    try {
      const args = params.arguments;
      check(Object.keys(args).length === (staging?4:3));
      const ids = new Set();
      urls = fields.map(key => {
        const item = args[key];
        check(typeof item.file_id === 'string' && item.file_id.trim() && !ids.has(item.file_id));
        ids.add(item.file_id);
        check(item.mime_type === undefined || item.mime_type === 'image/png');
        check(typeof item.download_url === 'string');
        const u = new URL(item.download_url);
        check(u.protocol === 'https:' && (u.origin === 'https://' + host ||
          (config.pilot && !u.port && /^sdmnt[a-z0-9]+\.oaiusercontent\.com$/.test(u.hostname))) && !u.username && !u.password && !u.hash);
        return u.href;
      });
      check(new Set(urls).size === 3);
    } catch { return fail(-32602, 'Expected three distinct PNG files from the configured origin'); }

    const cards = [], files=[];
    const signal = AbortSignal.timeout(20000);
    try {
      for (const url of urls) {
        const response = await download(url, { redirect: 'error', signal, cache: 'no-store' });
        check(response.status === 200);
        const size = response.headers.get('content-length');
        check(!size || Number(size) <= 10000000);
        const bytes=await readLimited(response.body,10000000);
        const card=inspect(bytes);
        if(staging)files.push(bytes);
        check(!cards.some(other => other.pixels === card.pixels));
        cards.push(card);
      }
    } catch {
      return reply({ result: { isError: true, content: [{ type: 'text',
        text: 'Download, decode or distinctness check failed at card ' + (cards.length + 1) }] } });
    }
    if(staging){
      try{return reply({result:{content:[{type:'text',text:JSON.stringify(await require('./daily').stage(env,files,params.arguments.date))}]}})}
      catch{return fail(-32603,'Staging failed')}
    }
    return reply({ result: { content: [{ type: 'text', text: JSON.stringify({ cards }) }] } });
  };
}

module.exports = receiver(process.env, globalThis.fetch);
module.exports.receiver = receiver;

module.exports.metadata = metadata;
