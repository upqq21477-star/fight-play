// 對打量測：用機器人打完整場，量勝負、時間、命中、被打。不是真人；只用來比較改動前後。
// 用法：node scripts/bench.mjs <diff> <bot> [場數]   bot＝spam｜novice｜counter
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8"};
const server=http.createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    const target=path.resolve(ROOT,"."+pathname);
    if(target!==ROOT&&!target.startsWith(ROOT+path.sep)){res.writeHead(403).end("Forbidden");return;}
    const info=await stat(target),file=info.isDirectory()?path.join(target,"index.html"):target;
    res.writeHead(200,{"content-type":MIME[path.extname(file)]||"application/octet-stream","cache-control":"no-store"});
    res.end(await readFile(file));
  }catch{res.writeHead(404).end("Not found");}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const [diff="normal",bot="novice",nStr="2"]=process.argv.slice(2);
const N=Number(nStr);
const url="http://127.0.0.1:"+server.address().port+"/index.html?runtime-simulation=1&diff="+diff+(process.env.SIM_QS||"");
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});

async function match(i){
  const ctx=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  const page=await ctx.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  if(process.env.THREE_LOCAL_DIR)await page.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
  await page.goto(url);await page.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:30000});
  const cdp=await ctx.newCDPSession(page);
  const down=new Map();
  const send=type=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:[...down.entries()].map(([id,p])=>({x:p[0],y:p[1],id,radiusX:5,radiusY:5}))});
  const press=async(id,x,y)=>{down.set(id,[x,y]);await send("touchStart");};
  const move=async(id,x,y)=>{down.set(id,[x,y]);await send("touchMove");};
  const endOne=async id=>{const p=down.get(id);if(!p)return;down.delete(id);await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[{x:p[0],y:p[1],id,radiusX:5,radiusY:5}]});};
  // CDP：touchEnd 列出的是「放開的那一指」
  const HOME={L:[200,250],R:[640,250]},ID={L:1,R:2};
  const flick=async(hand)=>{const [x,y]=HOME[hand],id=ID[hand]+10;await press(id,x,y);for(let k=1;k<=4;k++){await move(id,x,y-20*k);await page.waitForTimeout(16);}await endOne(id);};
  const hold=async hand=>{if(!down.has(ID[hand]))await press(ID[hand],...HOME[hand]);};
  const unhold=async hand=>{await endOne(ID[hand]);};
  const snap=()=>page.evaluate(()=>{const s=window.__fightRuntime.snapshot();const oc=document.getElementById("openCue");return {ended:s.gameEnded,es:(oc&&!oc.hidden)?"open":"closed",php:s.playerHp,t:s.gameTime,ehp:Number(document.getElementById("enemyHpText").textContent.split("/")[0])};});
  await page.click("#startBtn");await page.waitForTimeout(700);
  const t0=Date.now();let s=await snap(),k=0,last="";
  while(!s.ended&&Date.now()-t0<110000){
    if(bot==="spam"){await flick(k++%2?"R":"L");await page.waitForTimeout(380);}
    else if(bot==="novice"){await hold("L");await flick("R");await page.waitForTimeout(850);}
    else{ // counter：兩指護架；對手收拳或失衡時放開右手打兩拳
      await hold("L");await hold("R");
      if(s.es==="open"&&last!==s.es){await unhold("R");await flick("R");await page.waitForTimeout(120);await unhold("L");await flick("L");await page.waitForTimeout(200);}
      last=s.es;await page.waitForTimeout(30);
    }
    s=await snap();
  }
  const ev=await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events);
  const cnt=t=>ev.filter(e=>e.type===t).length,sum=t=>ev.filter(e=>e.type===t).reduce((a,e)=>a+(e.damage||0),0);
  const title=await page.evaluate(()=>{const h=document.querySelector("#card h1");return h?h.textContent:"";});
  if(process.env.HIST){const h={};for(const e of ev)h[e.type]=(h[e.type]||0)+1;console.log("HIST "+JSON.stringify(h));console.log("SAMPLE "+JSON.stringify(ev.filter(e=>/punch|release|block|whiff|flick/.test(e.type)).slice(0,14)));}
  const r={i,diff,bot,result:title,time:+s.t.toFixed(1),php:Math.round(s.php),ehp:s.ehp,landed:cnt("clean_hit"),dealt:sum("clean_hit"),enemyBlock:cnt("enemy_block"),taken:cnt("hit_taken"),takenDmg:sum("hit_taken"),blocks:cnt("player_block")+cnt("arm_block"),parry:cnt("parry"),evade:cnt("evaded"),errors:errors.slice(0,2)};
  await ctx.close();return r;
}
const out=await Promise.all(Array.from({length:N},(_,i)=>match(i)));
for(const r of out)console.log(JSON.stringify(r));
await browser.close();server.close();
