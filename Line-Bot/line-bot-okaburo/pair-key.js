'use strict';
const {createHash} = require('node:crypto');
const script = `
(() => {
  const get = id => document.getElementById(id);
  const field = get('key'), action = get('copy'), show = get('show'), note = get('note');
  function hide() {
    field.type = 'password';
    show.textContent = '顯示';
  }
  function reset() {
    field.value = '';
    hide();
    show.disabled = get('clear').disabled = true;
    action.textContent = '產生並複製密碼';
    note.textContent = '已清除頁面內容，剪貼簿不受影響。';
  }
  action.onclick = async () => {
    if (!field.value) {
      if (!window.isSecureContext || !window.crypto?.getRandomValues) {
        note.textContent = '請使用 Safari 透過 HTTPS 開啟本頁。';
        return;
      }
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
      field.value = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => alphabet[n & 63]).join('');
      action.textContent = '再次複製同一組密碼';
      show.disabled = get('clear').disabled = false;
    }
    const value = field.value;
    try {
      await navigator.clipboard.writeText(value);
      if (value === field.value) note.textContent = '已複製 32 字元。請先存進「密碼」App。';
    } catch {
      if (value !== field.value) return;
      note.textContent = '請點「顯示」，長按密碼並選擇「全選」和「拷貝」。';
    }
  };
  show.onclick = () => {
    if (field.type === 'text') return hide();
    field.type = 'text';
    show.textContent = '隱藏';
    field.focus();
    field.select();
    field.setSelectionRange(0, field.value.length);
  };
  get('clear').onclick = reset;
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  window.addEventListener('pagehide', reset);
})();
`;
const style = `
*{box-sizing:border-box}
body{margin:0;background:#f2f5ef;color:#183932;font:16px/1.65 system-ui,-apple-system,sans-serif}
main{max-width:490px;margin:auto;padding:clamp(24px,8vh,80px) 20px}
header{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.12em}
svg{width:36px;height:36px;background:#155449;padding:7px;border-radius:11px}
h1{font-size:28px;margin:22px 0 8px;letter-spacing:.04em}
p{margin:0;color:#45615a}
section{background:white;border:1px solid #d6e2db;border-radius:20px;padding:20px;margin:24px 0;box-shadow:0 8px 24px #163c3108}
label,code{font:600 14px ui-monospace,monospace}
div{display:flex;gap:8px;margin:10px 0 16px}
input,button{font:inherit;border-radius:12px;min-height:48px}
input{min-width:0;width:100%;border:1px solid #c6d5ce;font:16px monospace;padding:10px;color:inherit;background:#fafcf9}
button{cursor:pointer;border:0;background:#eaf3ed;color:#14574a;font-weight:600;padding:10px 14px;white-space:nowrap}
button:disabled{opacity:.5}
#copy{width:100%;background:#125447;color:white}
#note{font-size:14px;margin:12px 0}
#clear{background:transparent;padding:0;font-size:14px;text-decoration:underline}
ol{margin:8px 0;padding-left:24px}
li{margin:8px 0}
a{color:#125447;text-underline-offset:3px}
`;
const hash = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
module.exports = (req,res) => {
  if (!['GET','HEAD'].includes(req.method)) { res.statusCode=405; return res.end(); }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src " + hash(script) +
    "; style-src " + hash(style) + "; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.end(`<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>配對密碼產生器｜岡武郎</title><style>${style}</style></head>
<body><main><header><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.8" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/></svg>岡武郎</header>
<h1>產生配對密碼</h1>
<p>在這台裝置上隨機產生 32 個字元。本頁不會上傳或儲存密碼。</p>
<section><label for="key">OKABURO_OWNER_KEY</label>
<div><input id="key" type="password" readonly autocomplete="off" placeholder="尚未產生"><button disabled id="show">顯示</button></div>
<button id="copy">產生並複製密碼</button>
<p role="status" id="note">請先保存密碼，再離開本頁。</p>
<button id="clear" disabled>清除頁面上的密碼</button>
<noscript>請在 Safari 開啟 JavaScript。</noscript></section>
<strong>複製後怎麼做？</strong>
<ol><li>在「密碼」App 新增一筆，網站填入 line-bot-okaburo.vercel.app，使用者名稱填入 <code>OKABURO_OWNER_KEY</code>，貼上密碼並儲存。</li>
<li>到 <a href="https://vercel.com/howztw/line-bot-okaburo/settings/environment-variables" target="_blank" rel="noopener noreferrer">Vercel 環境變數</a>，將同一組密碼貼入 Value。只選 Production，開啟 Sensitive 後儲存。</li></ol>
<p>不要把密碼貼到聊天裡。複製其他文字即可取代剪貼簿內容。</p>
</main><script>${script}</script></body></html>`);
};
