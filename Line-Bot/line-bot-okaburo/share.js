'use strict';
const {createHash}=require('node:crypto');
const {storeFor,origin}=require('./grant');
const sha=s=>createHash('sha256').update(s).digest('hex');
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
function appId(env){
  const id=env.OKABURO_LIFF_ID??(env.VERCEL_ENV==='production'?'2013436089-UdyJL6xl':'');
  return /^[0-9]+-[a-zA-Z0-9_-]+$/.test(id)?id:'';
}
async function resolve(db,id){
  if(!uuid(id))return null;
  const thumb=await db('GET','share:'+sha(id));
  if(!uuid(thumb)||await db('EXISTS','media:'+sha(id),'media:'+sha(thumb))!==2)return null;
  return {type:'image',originalContentUrl:origin+'/daily/'+id+'.png',previewImageUrl:origin+'/daily/'+thumb+'.png'};
}
function page(id){
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>岡武郎｜分享給好友</title>
<style>body{background:#f4f7f4;color:#17382a;text-align:center;font:16px system-ui;margin:0;padding:5vh 16px}main{max-width:420px;margin:auto}h1{font-size:21px}img{max-height:56vh;max-width:100%;border-radius:14px;box-shadow:0 8px 24px #163b3020}button{background:#097748;color:white;border:0;border-radius:14px;padding:15px;width:100%;font:bold 17px system-ui}button:disabled{opacity:.6}p{line-height:1.65}</style>
<main><h1>分享給好友</h1><img hidden alt="這次分享的圖片"><p role="status">${id?'正在開啟 LINE…':'分享功能尚未啟用'}</p><button hidden>選擇 LINE 好友或群組</button></main>
${id?'<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>':''}
<script>
const hint=document.querySelector('p'),btn=document.querySelector('button'),pic=document.querySelector('img');
const say=s=>{hint.textContent=s};
async function start(){
  const liffId='${id}';
  if(!liffId)return;
  await liff.init({liffId});
  const card=new URL(location.href).searchParams.get('card');
  if(!card)return say('請從輪播小卡下方的「分享給好友」開啟。');
  if(!liff.isLoggedIn()){
    say('請登入 LINE 後選擇好友。');
    btn.hidden=false;btn.textContent='登入 LINE';
    btn.onclick=()=>liff.login({redirectUri:location.origin+'/share?card='+encodeURIComponent(card)});
    return;
  }
  if(!liff.isApiAvailable('shareTargetPicker'))return say('目前無法使用好友選擇器，請用最新版 LINE 開啟。');
  const r=await fetch('/share?lookup='+encodeURIComponent(card),{cache:'no-store'});
  if(r.status===404)return say('這張圖片已過期或連結無效。');
  if(!r.ok)throw Error();
  const message=await r.json();
  pic.src=message.previewImageUrl;pic.hidden=false;
  async function pick(){
    btn.disabled=true;
    try{
      const result=await liff.shareTargetPicker([message]);
      if(result&&result.status==='success'){
        say('已分享這張圖片。');btn.hidden=true;
        if(liff.isInClient())liff.closeWindow();
      }else{say('未確認分享完成。若剛才取消，可再選擇好友。');btn.disabled=false;}
    }catch{say('請先確認是否已送出。需要時可按下方按鈕選擇好友。');btn.disabled=false;}
  }
  say('只會分享這一張圖片。');btn.hidden=false;btn.onclick=pick;
  if(liff.isInClient())await pick();
}
start().catch(()=>say('無法開啟分享，請稍後從 LINE 再試。'));
</script></html>`;
}
async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'){res.statusCode=405;return res.end()}
  const id=appId(process.env);
  const q=new URL(req.url,origin).searchParams;
  if(q.has('lookup')){
    res.setHeader('Content-Type','application/json');
    try{
      const msg=id&&await resolve(storeFor(process.env),q.get('lookup'));
      if(!msg)res.statusCode=404;
      return res.end(JSON.stringify(msg||{}));
    }catch{res.statusCode=503;return res.end('{}')}
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(page(id));
}
module.exports=Object.assign(handler,{appId,resolve,page});
