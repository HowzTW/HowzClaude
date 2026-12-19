'use strict';
const { available, grant, origin } = require('./grant');
module.exports = async (req,res) => {
  if (req.headers.host !== new URL(origin).host || !available(process.env)) {
    res.statusCode = 404;
    return res.end();
  }
  try { await grant(process.env).handle(req,res); }
  catch {
    res.statusCode = 503;
    res.setHeader('Cache-Control','no-store');
    if (req.method === 'GET' && req.url.split('?')[0] === '/oauth/authorize') {
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      return res.end('岡武郎授權服務暫時無法使用。請稍後回到 ChatGPT 重新建立連結。');
    }
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({error:'temporarily_unavailable'}));
  }
};
