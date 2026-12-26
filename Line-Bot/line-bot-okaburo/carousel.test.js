'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {PNG}=require('pngjs');
const {run,tools}=require('./flex');
const {manual}=require('./group-pair');
test('carousel: validate, reserve once, push once, fail closed',async()=>{
  const data=new Map(),to='C'+'a'.repeat(32),group='自言自語';
  const db=async(cmd,k,v,...rest)=>{
    if(cmd==='HGETALL')return k===manual?[to,group]:[];
    if(cmd==='GET')return data.get(k)||null;
    if(cmd==='EXISTS')return [k,v].filter(x=>data.has(x)).length;
    if(cmd==='SET'){if(rest.includes('NX')&&data.has(k))return null;data.set(k,v);return 'OK'}
    assert.equal(cmd,'EVAL');
    if(data.has(rest[0]))return 0;
    if(!rest.slice(1,7).every(key=>data.has(key)))return -1;
    assert.equal(rest[8],604800);
    data.set(rest[0],rest[7]);return 1;
  };
  const posts=[];let status=200;
  const call=async(path,opt)=>{
    if(path.endsWith('/summary'))return {ok:true,json:()=>({groupId:to,groupName:group})};
    if(path.endsWith('/validate/push'))return {status:200};
    posts.push([JSON.parse(opt.body),opt.headers['X-Line-Retry-Key']]);
    if(!status)throw Error('timeout');
    return {status,ok:true,json:()=>({sentMessages:JSON.parse(opt.body).messages.map(()=>({}))})};
  };
  const stage=async(i,w=3)=>{
    const p=new PNG({width:w,height:4});p.data.fill(i);
    return (await run({},'stage_line_png',{png:PNG.sync.write(p).toString('base64')},db,call)).imageId;
  };
  const images=await Promise.all([1,2,3].map(i=>stage(i))),requestId=randomUUID();
  const args={group,images,requestId};
  const send=more=>run({},'send_line_carousel',{...args,...more},db,call);
  assert(tools.some(t=>t.name==='send_line_carousel'));
  await Promise.all([send(),send()]);
  assert.equal(posts.length,1);
  const [[{messages,to:dest},retry]]=posts;
  assert.equal(dest,to);assert.equal(retry,requestId);assert.equal(messages.length,1);
  assert.equal(messages[0].type,'flex');assert.equal(messages[0].contents.type,'carousel');
  assert.deepEqual(messages[0].contents.contents.map(({hero},i)=>[hero.aspectRatio,hero.aspectMode,hero.url===hero.action.uri,hero.url.endsWith('/'+images[i]+'.png')]),Array(3).fill(['3:4','fit',true,true]));
  assert.equal((await send()).state,'accepted_carousel_3');
  for(const o of [{group:'unknown'},{images:images.slice(1)},
    {images:[images[0],images[0],images[1]]},{images:[images[0],images[1],await stage(1)]},
    {images:[images[0],images[1],await stage(4,4)]},{images:[images[0],images[1],randomUUID()]}])
    assert((await send({requestId:randomUUID(),...o})).error);
  assert((await send({images:[...images].reverse()})).error);
  assert.equal(posts.length,1);
  for(status of [409,0]){
    const id=randomUUID();
    for(let i=0;i<2;i++)assert.equal((await send({requestId:id})).state,'unknown');
  }
  assert.equal(posts.length,3);
  status=200;
  assert.equal((await run({},'send_line',{group,images,text:'test',requestId:randomUUID()},db,call)).state,'accepted_4');
  assert.equal(posts[3][0].messages.length,4);
});
test('share one card only and preserve original action',async()=>{
  const {carousel}=require('./carousel'),{appId,resolve,page}=require('./share');
  const images=[randomUUID(),randomUUID(),randomUUID()],thumb=randomUUID();
  const id=appId({OKABURO_LIFF_ID:'1234-test'});
  assert.equal(appId({VERCEL_ENV:'production'}),'2013436089-UdyJL6xl');
  assert.equal(appId({VERCEL_ENV:'preview'}),'');
  assert.equal(appId({OKABURO_LIFF_ID:'https://invalid'}),'');
  assert(!carousel(images).contents.contents[0].footer);
  const cards=carousel(images,id).contents.contents;
  for(const [i,c] of cards.entries()){
    assert.equal(c.hero.action.uri,c.hero.url);
    assert.equal(c.footer.contents[0].action.uri,'https://liff.line.me/'+id+'?card='+images[i]);
  }
  const msg=await resolve(async cmd=>cmd==='GET'?thumb:2,images[1]);
  assert.equal(msg.originalContentUrl,cards[1].hero.url);
  assert.equal(msg.type,'image');
  assert.equal(await resolve(async()=>null,images[0]),null);
  assert.equal(await resolve(async()=>thumb,'https://invalid'),null);
  const code=page(id).split('<script>')[1].split('</script>')[0];
  for(const status of ['success','cancel']){
    let closes=0,shares=0;
    const liff={init:async()=>{},isLoggedIn:()=>true,isInClient:()=>true,isApiAvailable:()=>true,
      shareTargetPicker:async msgs=>{shares++;assert.deepEqual(msgs,[msg]);return status==='success'?{status}:undefined},
      closeWindow:()=>closes++};
    const elements={};
    await new Function('document','location','fetch','liff',code.replace('start().catch','return start().catch'))(
      {querySelector:k=>elements[k]={}},{href:'https://example.com/share?card='+images[1]},async()=>({ok:true,json:async()=>msg}),liff);
    assert.equal(shares,1);assert.equal(closes,status==='success'?1:0);
    if(!closes)assert.equal(elements.button.disabled,false);
  }
});
