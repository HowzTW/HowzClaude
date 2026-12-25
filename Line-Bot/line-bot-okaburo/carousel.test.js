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