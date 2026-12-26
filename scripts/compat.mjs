// 相容性抽查：①模擬瀏海安全區 ②效能自動降級 ③沒有震動 API 的裝置（iPhone）不出錯 ④紀錄帶裝置資訊 ⑤平板教學版面
import http from "node:http";import { readFile, stat, mkdir } from "node:fs/promises";import path from "node:path";import { fileURLToPath } from "node:url";import { chromium } from "playwright";
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");const OUT=path.join(ROOT,"shots-dev");await mkdir(OUT,{recursive:true});
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".webmanifest":"application/manifest+json",".png":"image/png"};
const server=http.createServer(async(req,res)=>{try{const pn=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);const t=path.resolve(ROOT,"."+pn);const info=await stat(t),f=info.isDirectory()?path.join(t,"index.html"):t;res.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});res.end(await readFile(f));}catch{res.writeHead(404).end("nf");}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const base="http://127.0.0.1:"+server.address().port+"/index.html?runtime-simulation=1&diff=easy";
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
async function open(w,h,url,init,ua){const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:true,isMobile:true,deviceScaleFactor:2,...(ua?{userAgent:ua}:{})});const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));if(init)await page.addInitScript(init);
  await page.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
  await page.goto(url);await page.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:30000});return {ctx,page,errors};}
const guardHit=async(ctx,page,w,h)=>{const cdp=await ctx.newCDPSession(page);const a={x:w*.17,y:h*.72,id:1,radiusX:5,radiusY:5},b={x:w*.83,y:h*.72,id:2,radiusX:5,radiusY:5};await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[a]});await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[a,b]});
  for(let k=0;k<400;k++){await page.waitForTimeout(30);if(await page.evaluate(()=>!document.getElementById('openCue').hidden)){await page.evaluate(()=>window.__fightRuntime.debugPunch('R','jab'));await page.waitForTimeout(330);return true;}}return false;};
// ① 瀏海安全區
{const {ctx,page,errors}=await open(932,430,base);await page.addStyleTag({content:":root{--sal:59px!important;--sar:59px!important;--sab:21px!important}"});
 await page.screenshot({path:path.join(OUT,"safe-0start.png")});await page.click("#startBtn");await page.waitForTimeout(800);await page.evaluate(()=>window.__fightRuntime.debugPlace(1.5));await page.addStyleTag({content:".fxBurst b,.fxBurst i,.fxNum,#fxFlash.on,#fxBanner.on{animation-duration:3s!important}"});
 const hit=await guardHit(ctx,page,932,430);await page.screenshot({path:path.join(OUT,"safe-1fight.png")});
 const r=await page.evaluate(()=>{const g=id=>{const b=document.getElementById(id).getBoundingClientRect();return [Math.round(b.left),Math.round(b.right)];};return {hud:g('hud'),mode:g('modeText'),fs:g('fsBtn')};});
 console.log("safe-area",JSON.stringify({hit,r,ok:r.hud[0]>=59&&r.hud[1]<=932-59&&r.mode[1]<=932-59&&r.fs[1]<=932-59,errors}));await ctx.close();}
// ② 效能自動降級（軟體繪圖很慢，應該會降）
{const {ctx,page,errors}=await open(844,390,base+"&autoq=1");await page.click("#startBtn");await page.waitForTimeout(14000);
 const r=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return {auto:p.events.filter(e=>e.type==='auto_quality').map(e=>[e.step,e.fps]),device:p.device,canvas:[document.getElementById('game').width,document.getElementById('game').height]};});
 await page.screenshot({path:path.join(OUT,"autoq.png")});console.log("auto-quality",JSON.stringify({r,errors}));await ctx.close();}
// ③ 沒有震動 API（iPhone）：不出錯、仍有特效
{const {ctx,page,errors}=await open(844,390,base,()=>{try{delete Navigator.prototype.vibrate;}catch(e){}try{Object.defineProperty(navigator,'vibrate',{value:undefined,configurable:true});}catch(e){}},"Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1");
 await page.click("#startBtn");await page.waitForTimeout(800);await page.evaluate(()=>window.__fightRuntime.debugPlace(1.5));const hit=await guardHit(ctx,page,844,390);
 const r=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return {device:{vibrateApi:p.device.vibrateApi,ios:p.device.ios},buzzes:p.counters.buzzes,sw:document.querySelectorAll('input[switch]').length,fx:document.querySelectorAll('#fx .fxBurst,#fx .fxNum').length,fs:document.getElementById('fsBtn').textContent};});
 console.log("no-vibrate",JSON.stringify({hit,r,errors}));await ctx.close();}
// ⑤ 平板教學版面
{const {ctx,page,errors}=await open(1024,768,base);await page.evaluate(()=>{window.__fightLab.startTutorial();});await page.waitForTimeout(900);await page.screenshot({path:path.join(OUT,"ipad-tutorial.png")});
 const r=await page.evaluate(()=>{const b=document.getElementById('coach').getBoundingClientRect();return [Math.round(b.left),Math.round(b.top),Math.round(b.right),Math.round(b.bottom)];});console.log("ipad-tutorial coach",JSON.stringify({r,errors}));await ctx.close();}
await browser.close();server.close();
