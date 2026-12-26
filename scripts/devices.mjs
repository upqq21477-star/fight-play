// 多機型版面檢查：每種螢幕拍 開始畫面／對打中（破綻＋命中）／結算；回報超出畫面的元素與頁面錯誤。
import http from "node:http";import { readFile, stat, mkdir } from "node:fs/promises";import path from "node:path";import { fileURLToPath } from "node:url";import { chromium } from "playwright";
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const OUT=process.env.OUT||path.join(ROOT,"shots-dev");await mkdir(OUT,{recursive:true});
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json",".webmanifest":"application/manifest+json",".png":"image/png",".svg":"image/svg+xml"};
const server=http.createServer(async(req,res)=>{try{const pn=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);const t=path.resolve(ROOT,"."+pn);const info=await stat(t),f=info.isDirectory()?path.join(t,"index.html"):t;res.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});res.end(await readFile(f));}catch{res.writeHead(404).end("nf");}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const DEV=[
 ["small-android-640x360",640,360,2,true],["iphone-se-667x375",667,375,2,true],["iphone-15pm-932x430",932,430,3,true],
 ["tall-21x9-960x411",960,411,2.6,true],["fold-cover-882x344",882,344,2.5,true],["fold-open-1104x884",1104,884,2,true],
 ["ipad-mini-1024x768",1024,768,2,true],["ipad-pro-1366x1024",1366,1024,2,true],["portrait-390x844",390,844,3,true],
 ["desktop-1600x900",1600,900,1,false]];
const only=process.argv[2];const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
for(const [name,w,h,dpr,touch] of DEV){
  if(only&&!name.includes(only))continue;
  const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:touch,isMobile:touch,deviceScaleFactor:Math.min(dpr,2)});
  const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
  if(process.env.THREE_LOCAL_DIR)await page.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
  await page.goto("http://127.0.0.1:"+server.address().port+"/index.html?runtime-simulation=1&diff=easy");
  await page.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:30000});
  await page.screenshot({path:path.join(OUT,name+"-0start.png")});
  const startInfo=await page.evaluate(()=>{const b=document.getElementById('startBtn').getBoundingClientRect();return {btnTop:Math.round(b.top),btnBottom:Math.round(b.bottom),iw:innerWidth,ih:innerHeight,rot:document.documentElement.classList.contains('rot')};});
  await page.evaluate(()=>document.getElementById('startBtn').click());await page.waitForTimeout(900);
  // 讓對手露出破綻並命中一拳（用除錯入口，與觸控無關，只看版面）
  await page.evaluate(()=>{const r=window.__fightRuntime;r.debugPlace(1.5);});
  await page.waitForTimeout(300);
  await page.screenshot({path:path.join(OUT,name+"-1fight.png")});
  await page.addStyleTag({content:".fxBurst b,.fxBurst i,.fxNum,#fxFlash.on,#fxBanner.on{animation-duration:3s!important}"});
  let hit=false,held=false;
  for(let k=0;k<400&&!hit;k++){await page.waitForTimeout(30);
    const open=await page.evaluate(()=>!document.getElementById('openCue').hidden);
    if(open){await page.screenshot({path:path.join(OUT,name+"-2open.png")});await page.evaluate(()=>window.__fightRuntime.debugPunch('R','jab'));await page.waitForTimeout(330);hit=true;}
    else if(!held){held=true;
      if(!touch)await page.keyboard.down('Space');
      else{const cdp=await ctx.newCDPSession(page);const rot=startInfo.rot,GW=rot?h:w,GH=rot?w:h;const pt=(gx,gy,id)=>rot?{x:w-gy,y:gx,id,radiusX:5,radiusY:5}:{x:gx,y:gy,id,radiusX:5,radiusY:5};
        const a=pt(GW*.17,GH*.72,1),b=pt(GW*.83,GH*.72,2);await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[a]});await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[a,b]});}}
  }
  await page.screenshot({path:path.join(OUT,name+"-3hit.png")});
  // 量各 HUD 元素有沒有超出遊戲畫面（橫向座標）
  const off=await page.evaluate(()=>{const W=window.VW(),H=window.VH(),rot=document.documentElement.classList.contains('rot');const out=[];
    for(const id of ['hud','modeText','fsBtn','labToggle','openCue','comboCue','fxBanner','message','hint','buttons','gyroRecenterBtn']){const el=document.getElementById(id);if(!el||el.hidden)continue;const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity===0)continue;const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;
      if(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1)out.push(id+':'+[r.left,r.top,r.right,r.bottom].map(Math.round).join(','));}
    return {W,H,rot,out};});
  await page.evaluate(()=>window.__fightRuntime.finishRound());await page.waitForTimeout(2300);
  await page.screenshot({path:path.join(OUT,name+"-4result.png")});
  const card=await page.evaluate(()=>{const c=document.getElementById('card').getBoundingClientRect(),o=document.getElementById('overlay');return {top:Math.round(c.top),bottom:Math.round(c.bottom),left:Math.round(c.left),right:Math.round(c.right),scroll:o.scrollHeight>o.clientHeight+2};});
  console.log(JSON.stringify({name,hit,startInfo,off,card,errors:errors.slice(0,3)}));
  await ctx.close();
}
await browser.close();server.close();
