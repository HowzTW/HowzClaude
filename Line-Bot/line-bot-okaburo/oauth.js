'use strict';
const { available, grant, origin } = require('./grant');
module.exports = async (req,res) => {
  if (req.headers.host !== new URL(origin).host || !available(process.env)) {
    res.statusCode = 404;
    return res.end();
  }
  try { await grant(process.env).handle(req,res); }
  catch { res.statusCode = 503; res.end(); }
};
