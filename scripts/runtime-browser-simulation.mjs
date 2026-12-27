import assert from "node:assert/strict";
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { quatFromDeviceOrientation, quatFromAxisAngle, quatMul, deviceOrientationFromQuat } from "../src/systems/sys-01-input/gyro-head.js";

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8"};
const server=http.createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    const target=path.resolve(ROOT,"."+pathname);
    if(target!==ROOT&&!target.startsWith(ROOT+path.sep)){res.writeHead(403).end("Forbidden");return;}
    const info=await stat(target),file=info.isDirectory()?path.join(target,"index.html"):target;
    const body=await readFile(file);
    res.writeHead(200,{"content-type":MIME[path.extname(file)]||"application/octet-stream","cache-control":"no-store"});
    res.end(body);
  }catch{res.writeHead(404).end("Not found");}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const url="http://127.0.0.1:"+server.address().port+"/index.html?runtime-simulation=1"+(process.env.SIM_QS||"");
// 雙拇指單機版瀏覽器模擬：開始 → 雙指前進 → 快滑出拳到 K.O. 或時間到 → 重新開始。
// 若 CI 無法連 jsDelivr，可設 THREE_LOCAL_DIR 指向本機 three@0.180.0 套件根目錄。
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
if(process.env.THREE_LOCAL_DIR)await page.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
const errors=[];page.on("pageerror",e=>errors.push(e.message));
let failed=0;const check=(name,ok)=>{process.stdout.write((ok?"PASS  ":"FAIL  ")+name+"\n");if(!ok)failed++;};
try{
  await page.goto(url);await page.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:20000});
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,pts)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:pts.map(([x,y,id])=>({x,y,id,radiusX:5,radiusY:5}))});
  const snap=()=>page.evaluate(()=>{const s=window.__fightRuntime.snapshot();return {ehp:Number(document.getElementById("enemyHpText").textContent.split("/")[0]),pz:s.player.z,ended:s.gameEnded,guard:s.playerGuard};});
  // v12 全螢幕：被拒絕時，開始畫面上看得到原因（不再被開始卡蓋住）
  await page.evaluate(()=>{Element.prototype.requestFullscreen=function(){const e=new Error("Permissions check failed");e.name="TypeError";return Promise.reject(e);};});
  await page.click("#fsBtn");await page.waitForTimeout(200);
  const fsSeen=()=>page.evaluate(()=>{const n=document.getElementById("fsNote");if(n.hidden)return {ok:false};const r=n.getBoundingClientRect();const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {ok:r.width>0&&r.height>0&&(top===n||n.contains(top)),text:n.textContent,btn:document.getElementById("fsBtn").textContent};});
  const fs1=await fsSeen();
  check("全螢幕被拒絕：開始畫面上看得到原因與替代做法",fs1.ok&&/拒絕/.test(fs1.text)&&/橫拿/.test(fs1.text));
  await page.screenshot({path:process.env.FS_SHOT||"/dev/null"}).catch(()=>{});
  await page.evaluate(()=>{Object.defineProperty(document,"fullscreenEnabled",{configurable:true,get:()=>false});});
  await page.click("#fsBtn");await page.waitForTimeout(200);
  const fs2=await fsSeen();
  check("不能全螢幕：按鈕改成「無法全螢幕」並說明替代做法",fs2.ok&&/無法全螢幕/.test(fs2.btn)&&/橫拿/.test(fs2.text));
  await page.evaluate(()=>{delete document.fullscreenEnabled;document.getElementById("fsNote").hidden=true;});
  await page.click("#startBtn");await page.waitForTimeout(600);
  const s0=await snap();
  const L=[200,280,1],R=[640,280,2];
  await touch("touchStart",[L,R]);check("雙拇指按住＝主動護架",(await snap()).guard===true);
  await page.waitForTimeout(200);await touch("touchEnd",[]);
  // v21：兩指一起往上慢慢拖＝前進
  await touch("touchStart",[[200,280,1],[640,280,2]]);await page.waitForTimeout(100);
  for(let i=1;i<=8;i++){await touch("touchMove",[[200,280-i*5,1],[640,280-i*5,2]]);await page.waitForTimeout(40);}
  await page.waitForTimeout(1200);await touch("touchEnd",[]);
  check("v21：兩指一起往上慢拖＝前進",(await snap()).pz<s0.pz-.3);
  const flick=async(hand,dx,dy)=>{const p=hand==="L"?[200,250,3]:[640,250,4];await touch("touchStart",[p]);for(let i=1;i<=4;i++){await touch("touchMove",[[p[0]+dx*i/4,p[1]+dy*i/4,p[2]]]);await page.waitForTimeout(16);}await touch("touchEnd",[]);};
  const seq=[["L",0,-80],["R",-80,0],["L",0,80],["R",0,-80],["L",80,0],["R",0,80]];
  for(let k=0;k<120&&!(await snap()).ended;k++){const [h,dx,dy]=seq[k%6];await flick(h,dx,dy);await page.waitForTimeout(650);}
  process.stdout.write("INFO  input "+JSON.stringify(await page.evaluate(()=>window.__fightRuntime.snapshot().input))+"\n");
  const end=await snap();
  check("快滑出拳造成傷害",end.ehp<100);
  check("回合結束（K.O. 或時間到）",end.ended===true);
  await page.waitForTimeout(2200);await page.click("#startBtn");await page.waitForTimeout(600);
  const again=await snap();check("可重新開始（v26：可能是下一回合，血量上限最低 80）",again.ended===false&&again.ehp>=80);
  // 2026-11-28 操作 v2：放開才出拳、雙指快速左右滑＝閃身；第二階段：單指移手、墊步
  const inp=()=>page.evaluate(()=>window.__fightRuntime.snapshot().input);
  const drag=async(pts,dx,dy,steps,wait,release=true,hold=0)=>{await touch("touchStart",pts.map(p=>[...p]));if(hold)await page.waitForTimeout(hold);for(let i=1;i<=steps;i++){await touch("touchMove",pts.map(p=>[p[0]+dx*i/steps,p[1]+dy*i/steps,p[2]]));await page.waitForTimeout(wait);}if(release)await touch("touchEnd",[]);};
  let before=await inp();
  await drag([[200,260,5]],0,-30,10,60);await page.waitForTimeout(300);
  check("單指慢拖後放開不出拳",(await inp()).punches===before.punches);
  await page.waitForTimeout(1500);before=await inp();
  // 走位中慌張快滑：不算閃身
  await touch("touchStart",[[200,260,11],[640,260,12]]);
  for(let i=1;i<=8;i++){await touch("touchMove",[[200+i*6,260-i*6,11],[640+i*6,260-i*6,12]]);await page.waitForTimeout(40);}
  for(let i=1;i<=3;i++){await touch("touchMove",[[248+i*30,212,11],[688+i*30,212,12]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[]);await page.waitForTimeout(300);
  check("走位中快速側滑不算閃身",(await inp()).slips===before.slips);
  await page.waitForTimeout(800);before=await inp();
  await drag([[200,260,6],[640,260,7]],90,0,3,16,true,300);await page.waitForTimeout(200);
  const afterSlip=await inp();
  check("雙指同步快速右滑＝閃身",afterSlip.slips===before.slips+1);
  check("閃身後放開不會變成雙拳",afterSlip.punches===before.punches);
  await page.waitForTimeout(900);before=await inp();
  await drag([[200,200,13],[640,200,14]],0,90,3,16,true,300);await page.waitForTimeout(200);
  check("站定後雙指快速下滑＝下潛",((await inp()).ducks||0)===(before.ducks||0)+1);
  await page.waitForTimeout(900);
  await drag([[200,260,15]],40,-40,8,60,false);
  const g1=(await inp()).guardL;await touch("touchEnd",[]);
  check("第一階段：單指慢拖也會移動該手護架",Math.abs(g1.x)>.02||Math.abs(g1.y)>.02);
  // 不分階段：墊步直接可用
  await page.waitForTimeout(900);before=await inp();
  await drag([[180,280,9],[660,280,10]],0,-90,3,16);await page.waitForTimeout(200);
  check("外側雙指快速前推＝墊步（完整內容，不分階段）",(await inp()).steps===before.steps+1);
  // ===== v17 移動區＋拳套位置（規格草稿規則 1～11）=====
  await page.waitForTimeout(900);
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(true));
  const ppos=()=>page.evaluate(()=>{const s=window.__fightRuntime.snapshot();return {x:s.player.x,z:s.player.z};});
  const pd=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  const evts=()=>page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events);
  await page.evaluate(()=>window.__fightRuntime.debugPlace(2.4));await page.waitForTimeout(200);
  const stillFor=async(ms)=>{const a=await ppos();await page.waitForTimeout(ms);return +pd(a,await ppos()).toFixed(3);};
  const slowDrag=async(pts,dx,dy)=>{await touch("touchStart",pts.map(p=>[...p]));await page.waitForTimeout(100);for(let i=1;i<=8;i++){await touch("touchMove",pts.map((p,k)=>[p[0]+(Array.isArray(dx)?dx[k]:dx)*i/8,p[1]+(Array.isArray(dy)?dy[k]:dy)*i/8,p[2]]));await page.waitForTimeout(40);}};
  {
    // v21：走路只有一種手勢——兩指一起往同方向拖。單指、兩指反方向、握著不動都不會走
    await slowDrag([[200,220,11]],0,-40);const one=await stillFor(600);await touch("touchEnd",[]);await page.waitForTimeout(300);
    await slowDrag([[200,220,11],[640,220,12]],0,[-40,40]);const opp=await stillFor(600);await touch("touchEnd",[]);await page.waitForTimeout(300);
    await touch("touchStart",[[200,220,11],[640,220,12]]);const still=await stillFor(900);await touch("touchEnd",[]);await page.waitForTimeout(300);
    const dirs={};
    for(const [k,dx,dy] of [['up',0,-40],['down',0,40],['left',-40,0],['right',40,0]]){
      // 先把對手放回擂台中間（不然背後可能就是擂台邊，退不動）；後退那一趟站近一點
      await page.evaluate((d)=>window.__fightRuntime.debugPlace(d,true),k==='down'?1.4:2.6);await page.waitForTimeout(200);
      await slowDrag([[150,200,11],[700,200,12]],dx,dy);await page.waitForTimeout(150);dirs[k]=await stillFor(600);
      // 拖回原位就停
      for(let i=1;i<=8;i++){await touch("touchMove",[[150+dx*(8-i)/8,200+dy*(8-i)/8,11],[700+dx*(8-i)/8,200+dy*(8-i)/8,12]]);await page.waitForTimeout(40);}
      await page.waitForTimeout(150);dirs[k+'Back']=await stillFor(400);await touch("touchEnd",[]);await page.waitForTimeout(300);
    }
    // 往回拉到一半就停（不用拉得剛剛好）；停住後從那裡再拖一次照樣會走
    await page.evaluate(()=>window.__fightRuntime.debugPlace(2.2,true));await page.waitForTimeout(200);
    await slowDrag([[150,200,11],[700,200,12]],40,0);await page.waitForTimeout(300);
    for(let i=1;i<=6;i++){await touch("touchMove",[[190-i*4,200,11],[740-i*4,200,12]]);await page.waitForTimeout(40);}
    await page.waitForTimeout(300);const half=await stillFor(500);
    for(let i=1;i<=8;i++){await touch("touchMove",[[166+i*5,200,11],[716+i*5,200,12]]);await page.waitForTimeout(40);}
    await page.waitForTimeout(250);const again=await stillFor(500);await touch("touchEnd",[]);await page.waitForTimeout(300);
    // 往回拉過頭、拉到另一邊很遠＝反方向走
    await page.evaluate(()=>window.__fightRuntime.debugPlace(2.2,true));await page.waitForTimeout(200);
    await slowDrag([[150,200,11],[700,200,12]],40,0);await page.waitForTimeout(300);const r0=await ppos();
    for(let i=1;i<=10;i++){await touch("touchMove",[[190-i*8,200,11],[740-i*8,200,12]]);await page.waitForTimeout(40);}
    await page.waitForTimeout(700);const r1=await ppos();await touch("touchEnd",[]);await page.waitForTimeout(300);
    console.log("INFO  v21 pull back "+JSON.stringify({half,again,reverse:+(r1.x-r0.x).toFixed(3)}));
    check("v21：往回拉到一半就停（不用拉得剛剛好）",half<.02);
    check("v21：停住後從那裡再拖一次照樣會走",again>.15);
    check("v21：一路拉到另一邊＝反方向走",Math.abs(r1.x-r0.x)>.15&&dirs.right>0);
    console.log("INFO  v21 slow walk "+JSON.stringify({one,opp,still,dirs}));
    check("v21：單指拖不會走",one<.02);
    check("v21：兩指往相反方向拖不會走",opp<.02);
    check("v21：兩指按著不動不會走",still<.02);
    check("v21：兩指一起慢拖，上下左右四個方向都會走",dirs.up>.15&&dirs.down>.15&&dirs.left>.15&&dirs.right>.15);
    check("v21：拖回原位就停",dirs.upBack<.02&&dirs.downBack<.02&&dirs.leftBack<.02&&dirs.rightBack<.02);
  }
  await page.evaluate(()=>window.__fightRuntime.debugPlace(2.4));await page.waitForTimeout(200);
  {
    // v25：單指滑進移動區停住＝鎖定成搖桿（放開才解除）；另一隻手照常護架、出拳（邊走邊防）
    const i0=await inp(),p0=await ppos();
    await touch("touchStart",[[640,250,20],[240,340,21]]);await page.waitForTimeout(80);
    for(let i=1;i<=10;i++){await touch("touchMove",[[640,250,20],[240+i*10,340,21]]);await page.waitForTimeout(30);}
    await page.waitForTimeout(350);
    const lk=await inp();
    for(let i=1;i<=5;i++){await touch("touchMove",[[640,250,20],[340+i*10,340,21]]);await page.waitForTimeout(30);}
    await page.waitForTimeout(500);
    const mv=await inp(),p1=await ppos(),g1=(await snap()).guard;
    console.log("INFO  v25 single lock "+JSON.stringify({lock:lk.movers,movers:mv.movers,moved:+pd(p0,p1).toFixed(3),guard:g1}));
    check("v25：單指滑進移動區停住＝鎖定成搖桿，推了會走",lk.movers==='L'&&mv.movers==='L'&&pd(p0,p1)>.1);
    check("v25：鎖定移動時，另一隻手照常是護架",g1===true&&Math.abs(mv.guardR.y)<.05);
    for(let i=1;i<=6;i++){await touch("touchMove",[[640,250,20],[390,340-i*20,21]]);await page.waitForTimeout(30);}
    await page.waitForTimeout(200);
    check("v25：滑出移動區不解除（放開才解除）",(await inp()).movers==='L');
    for(let i=1;i<=4;i++){await touch("touchMove",[[640,250-i*22,20],[390,220,21]]);await page.waitForTimeout(16);}
    await touch("touchEnd",[[640,162,20]]);await page.waitForTimeout(500);
    const pn=await inp();
    check("v25：鎖定移動中，另一隻手照常出拳",pn.punches===i0.punches+1&&pn.movers==='L');
    await touch("touchEnd",[]);await page.waitForTimeout(200);
    const en=await inp(),after=await stillFor(300);
    check("v25：放開搖桿那根拇指＝停、不出拳、解除",en.movers===''&&en.punches===i0.punches+1&&after<.02);
  }
  {
    // v25：兩指都滑進移動區停住＝走更快、兩手拳套放低；一指滑出也不解除，放開哪一指就解除哪一指
    await page.waitForTimeout(600);await page.evaluate(()=>window.__fightRuntime.debugPlace(2.4));await page.waitForTimeout(200);
    const i0=await inp(),p0=await ppos();
    await touch("touchStart",[[330,262,22],[510,262,23]]);await page.waitForTimeout(80);
    for(let i=1;i<=5;i++){await touch("touchMove",[[330,262+i*12,22],[510,262+i*12,23]]);await page.waitForTimeout(60);}
    await page.waitForTimeout(300);
    for(let i=1;i<=5;i++){await touch("touchMove",[[330+i*10,322,22],[510+i*10,322,23]]);await page.waitForTimeout(30);}
    await page.waitForTimeout(500);
    const mv=await inp(),p1=await ppos();
    console.log("INFO  v25 both in zone "+JSON.stringify({movers:mv.movers,moved:+pd(p0,p1).toFixed(3),guardL:mv.guardL,guardR:mv.guardR}));
    check("v25：兩指都滑進移動區＝走更快，兩手拳套放低",mv.movers==='LR'&&pd(p0,p1)>.1&&mv.guardL.y<-.05&&mv.guardR.y<-.05);
    for(let i=1;i<=6;i++){await touch("touchMove",[[380,322-i*16,22],[560,322,23]]);await page.waitForTimeout(40);}
    await page.waitForTimeout(300);
    check("v25：兩指鎖定後，一指滑出也不解除",(await inp()).movers==='LR');
    await touch("touchEnd",[[380,226,22]]);await page.waitForTimeout(250);
    const one=await inp();
    check("v25：放開一指，另一指仍是搖桿、不出拳",one.movers==='R'&&one.punches===i0.punches);
    await touch("touchEnd",[]);await page.waitForTimeout(400);
    await touch("touchStart",[[640,250,26]]);await page.waitForTimeout(150);
    for(let i=1;i<=4;i++){await touch("touchMove",[[640,250-i*22,26]]);await page.waitForTimeout(16);}
    await touch("touchEnd",[]);await page.waitForTimeout(500);
    const pn=await inp();
    check("v25：解除之後照常出拳",pn.punches===i0.punches+1&&pn.movers==='');
  }
  {
    await page.waitForTimeout(700);
    const i0=await inp();
    await touch("touchStart",[[330,330,24],[500,330,25]]);await page.waitForTimeout(80);
    for(let i=1;i<=5;i++){await touch("touchMove",[[330+i*10,330,24],[500+i*10,330,25]]);await page.waitForTimeout(30);}
    await page.waitForTimeout(300);
    const on=(await inp()).movers;
    for(let i=1;i<=3;i++){await touch("touchMove",[[380+i*20,330,24],[550+i*20,330,25]]);await page.waitForTimeout(16);}
    await touch("touchEnd",[]);await page.waitForTimeout(150);
    const i1=await inp(),after=await stillFor(300);
    console.log("INFO  v21 fast walk release "+JSON.stringify({on,punches:i1.punches-i0.punches,movers:i1.movers,guardL:i1.guardL,after}));
    check("v25：兩指搖桿中放開＝停、不出拳、回一般護架",on==='LR'&&i1.punches===i0.punches&&i1.movers===''&&Math.hypot(i1.guardL.x,i1.guardL.y)<.02&&after<.01);
  }
  // 快走速度：左指從左側滑進移動區、右指直接按在區內（起點＝兩指都進去那一刻），一起往右推 dx；y＝拇指高度
  const moveRun=async(y,dx)=>{
    await page.evaluate(()=>window.__fightRuntime.debugPlace(3.0));await page.waitForTimeout(150);
    await touch("touchStart",[[280,y,31],[480,y,32]]);
    for(let i=1;i<=3;i++){await touch("touchMove",[[280+i*10,y,31],[480,y,32]]);await page.waitForTimeout(25);}
    await page.waitForTimeout(320);
    for(let i=1;i<=5;i++){await touch("touchMove",[[310+dx*i/5,y,31],[480+dx*i/5,y,32]]);await page.waitForTimeout(20);}
    await page.waitForTimeout(150);const d=await stillFor(700);
    await touch("touchEnd",[]);await page.waitForTimeout(200);return d;};
  const slowPush=await moveRun(325,14),fullPush=await moveRun(325,60);
  await page.evaluate(()=>{window.__fightLab.TUNING_INPUT.MZ_SPEED_BY=1;});
  const shallow=await moveRun(318,60),deep=await moveRun(368,60);
  await page.evaluate(()=>{window.__fightLab.TUNING_INPUT.MZ_SPEED_BY=0;});
  await page.evaluate(()=>window.__fightRuntime.debugPlace(3.0));await page.waitForTimeout(150);
  await slowDrag([[150,200,31],[700,200,32]],40,0);await page.waitForTimeout(150);const outside=await stillFor(700);await touch("touchEnd",[]);await page.waitForTimeout(200);
  console.log("INFO  move speed "+JSON.stringify({slowPush,fullPush,outside,depthMode:{shallow,deep}}));
  check("快走：推離起點越遠走越快（預設：MZ_SPEED_BY＝0）",fullPush>slowPush*1.6&&slowPush>.05);
  check("v25：兩指都在移動區比在外面拖（慢走）快",fullPush>outside*1.5&&outside>.05);
  check("切到「看深度」：拇指越低走越快",deep>shallow*1.6&&shallow>.05);
  // v21：兩指拖著走，走完馬上甩一指＝出拳（算「走近再打」）
  {
    await page.evaluate(()=>window.__fightRuntime.debugPlace(2.0));await page.waitForTimeout(150);
    const i0=await inp(),p0=await ppos();
    await slowDrag([[200,300,33],[640,300,34]],40,0);await page.waitForTimeout(500);const p1=await ppos();
    for(let i=1;i<=4;i++){await touch("touchMove",[[240,300,33],[680,300-i*22,34]]);await page.waitForTimeout(16);}
    await touch("touchEnd",[[680,212,34]]);await page.waitForTimeout(400);
    const mid=await inp();await touch("touchEnd",[]);
    const lastPunch=(await evts()).filter(e=>e.type==='punch').pop();
    console.log("INFO  walk then punch "+JSON.stringify({punches:mid.punches-i0.punches,moved:+pd(p0,p1).toFixed(3),lastPunch}));
    check("v21：兩指拖著走，走完馬上甩一指＝出拳（算走近再打）",mid.punches===i0.punches+1&&lastPunch&&lastPunch.moving===true&&lastPunch.hand==='R'&&pd(p0,p1)>.1);
  }
  // 上勾拳：拳套先放低（中層）再往上甩；從平常握持位置放低不會掉進移動區；直接往下甩不出拳
  await page.waitForTimeout(700);
  for(const [x,id] of [[640,35],[200,36]]){
    const enters0=(await inp()).moveEnters||0,pc0=(await inp()).punches;
    await touch("touchStart",[[x,270,id]]);
    for(let i=1;i<=10;i++){await touch("touchMove",[[x,270+i*5,id]]);await page.waitForTimeout(35);}
    await page.waitForTimeout(250);const lay=await inp();
    for(let i=1;i<=4;i++){await touch("touchMove",[[x,320-i*22,id]]);await page.waitForTimeout(16);}
    await touch("touchEnd",[]);await page.waitForTimeout(150);
    const lp=(await evts()).filter(e=>e.type==='punch').pop(),after=await inp();
    console.log("INFO  uppercut "+JSON.stringify({x,layer:x<400?lay.layerL:lay.layerR,movers:lay.movers,enters:(after.moveEnters||0)-enters0,punch:lp}));
    check("上勾拳（"+(x<400?"左":"右")+"手）：拳套放低再往上甩＝上勾拳，放低不會掉進移動區",(x<400?lay.layerL:lay.layerR)==='low'&&lay.movers===''&&(after.moveEnters||0)===enters0&&after.punches===pc0+1&&lp.kind==='upper'&&lp.layer==='low');
    await page.waitForTimeout(800);
  }
  {const pc0=(await inp()).punches;await drag([[640,230,37]],0,80,4,16,true,250);await page.waitForTimeout(200);
   check("直接往下快甩不出拳（v16 的「往下＝上勾拳」已拿掉）",(await inp()).punches===pc0);}
  // 高護架：兩拇指往上＝拳套擋對手的臉，對手肩膀和手看得到（量 1.3、1.8 公尺）
  await page.waitForTimeout(600);
  await touch("touchStart",[[200,300,38],[640,300,39]]);
  for(let i=1;i<=10;i++){await touch("touchMove",[[200,300-i*7,38],[640,300-i*7,39]]);await page.waitForTimeout(30);}
  const hiLayer=await inp();const hx=[];
  for(const d of [1.3,1.8]){await page.evaluate(d=>window.__fightRuntime.debugPlace(d),d);await page.waitForTimeout(200);hx.push(await page.evaluate(()=>window.__fightRuntime.debugExposure()));if(d===1.8)await page.screenshot({path:process.env.HIGH_SHOT||"/dev/null"}).catch(()=>{});}
  await touch("touchEnd",[]);
  const hAvg=k=>hx.reduce((a,e)=>a+e[k],0)/hx.length;
  console.log("INFO  high guard "+JSON.stringify({layers:hiLayer.layerL+hiLayer.layerR,head:+hAvg('head').toFixed(2),shoulders:+hAvg('shoulders').toFixed(2),fists:+hAvg('fists').toFixed(2),chest:+hAvg('chest').toFixed(2),raw:hx}));
  check("高護架：對手的臉擋住 ≥ 65%、肩膀露出 ≥ 60%、手露出 ≥ 50%（1.3／1.8 公尺平均）",hiLayer.layerL==='high'&&hiLayer.layerR==='high'&&hAvg('head')<=.35&&hAvg('shoulders')>=.6&&hAvg('fists')>=.5);
  // 移動區最深：拳套放到最低（截圖）
  await page.evaluate(()=>window.__fightRuntime.debugPlace(1.8));await page.waitForTimeout(300);
  await touch("touchStart",[[330,250,40],[510,250,41]]);
  for(let i=1;i<=6;i++){await touch("touchMove",[[330,250+i*12,40],[510,250+i*12,41]]);await page.waitForTimeout(30);}
  await page.waitForTimeout(320); // 滑進去先停一下：停住才鎖定，起點＝停住的地方
  for(let i=1;i<=5;i++){await touch("touchMove",[[330,322+i*12,40],[510,322+i*12,41]]);await page.waitForTimeout(30);}
  await page.waitForTimeout(250);await page.screenshot({path:process.env.MOVE_SHOT||"/dev/null"}).catch(()=>{});
  const deepIn=await inp();await touch("touchEnd",[]);
  check("兩指都在移動區、推到底：兩手拳套都放低",deepIn.movers.length===2&&deepIn.guardL.y<-.2&&deepIn.guardR.y<-.2);
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));
  // 對手 AI：難度
  await page.evaluate(()=>{document.querySelector('#diffTabs [data-diff="hell"]').click();document.getElementById('overlay').style.display='flex';});
  await page.click("#startBtn");await page.waitForTimeout(600);
  check("難度分頁生效（地獄）",await page.evaluate(()=>document.getElementById('modeText').textContent.startsWith('地獄')));
  const flickUp=async(x,id)=>{await touch("touchStart",[[x,300,id]]);await page.waitForTimeout(220);for(let i=1;i<=4;i++){await touch("touchMove",[[x,300-i*22,id]]);await page.waitForTimeout(18);}await touch("touchEnd",[]);};
  // 新手教學：逐課解鎖
  await page.evaluate(()=>{document.getElementById('overlay').style.display='flex';window.__fightLab.startTutorial();});
  await page.waitForTimeout(500);
  check("新手教學從第 1 課開始、教學卡顯示、調整面板預設關",await page.evaluate(()=>window.__fightLab.LAB.on&&window.__fightLab.LAB.item==='guard'&&!document.getElementById('coach').hidden&&document.getElementById('labPanel').hidden));
  check("第 1 課只解鎖護架（出拳、走位、閃身還不能用）",await page.evaluate(()=>{const c=window.__fightLab.can;return c('guard')&&!c('jab')&&!c('walk')&&!c('slip');}));
  check("第 1 課有光圈指引",await page.evaluate(()=>document.querySelectorAll('#tutRings .tutRing').length===2));
  await flickUp(640,40);await page.waitForTimeout(400);
  check("還沒學的拳不會打出去",await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return p.events.some(e=>e.type==='locked_punch')&&!p.events.some(e=>e.type==='punch');}));
  await page.evaluate(()=>window.__fightLab.selectLabItem('slip'));
  await page.evaluate(()=>document.getElementById('labToggle').click());
  check("齒輪打開調整面板（只顯示這一課的調控條）",await page.evaluate(()=>!document.getElementById('labPanel').hidden&&!!document.querySelector('#labSliders input[data-key="SLIP_MIN"]')&&!document.querySelector('#labSliders input[data-key="PUNCH_MIN"]')));
  const slid=await page.evaluate(()=>{const i=document.querySelector('#labSliders input[data-key="SLIP_MIN"]');i.value="12";i.dispatchEvent(new Event('input'));return {v:window.__fightLab.TUNING_INPUT.SLIP_MIN,saved:JSON.parse(localStorage.getItem('fight.settings.v1')||'{}').SLIP_MIN};});
  check("調控條即時生效並存成設定",slid.v===12&&slid.saved===12);
  await page.evaluate(()=>document.getElementById('labReset').click());
  check("恢復預設",await page.evaluate(()=>window.__fightLab.TUNING_INPUT.SLIP_MIN===8));
  check("閃身課已解鎖閃身、還沒有下潛",await page.evaluate(()=>{const c=window.__fightLab.can;return c('slip')&&c('walk')&&!c('duck');}));
  let cue=false;for(let k=0;k<25&&!cue;k++){await page.waitForTimeout(200);cue=await page.evaluate(()=>!document.getElementById('enemyCue').hidden);}
  check("閃身課：對手出拳時標出出拳的手",cue);
  await page.evaluate(()=>document.getElementById('labMin').click());
  check("調整面板可關閉",await page.evaluate(()=>document.getElementById('labPanel').hidden));
  await page.evaluate(()=>window.__fightLab.selectLabItem('jab'));
  for(let k=0;k<3;k++){await flickUp(640,41+k);await page.waitForTimeout(900);}
  let adv=false;for(let k=0;k<15&&!adv;k++){await page.waitForTimeout(200);adv=await page.evaluate(()=>window.__fightLab.LAB.item==='hook');}
  check("直拳課 3 拳完成後自動進到勾拳課",adv);
  await page.screenshot({path:process.env.LAB_SHOT||"/dev/null"}).catch(()=>{});
  // 地獄難度（教學中不會倒下、對手不出拳）：對手在架勢中會擋拳
  await page.evaluate(()=>{window.__fightLab.selectLabItem('jab');document.querySelector('#diffTabs [data-diff="hell"]').click();});
  for(let k=0;k<10;k++){await flickUp(k%2?640:200,50+k);await page.waitForTimeout(900);if(await page.evaluate(()=>window.__fightLab.LAB.item!=='jab'))await page.evaluate(()=>{window.__fightLab.selectLabItem('jab');document.querySelector('#diffTabs [data-diff="hell"]').click();});}
  const ai=await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()));console.log("INFO  hell",JSON.stringify({diff:ai.difficulty,punches:ai.counters.punches,enemyBlocks:ai.counters.enemyBlocks||0}));
  check("對手在架勢中會擋拳",(ai.counters.enemyBlocks||0)>0);
  // v15：第 1 課按住護架、手臂擋下的拳也算（v13～v14 只算 player_block → 第 1 課永遠過不了）
  await page.evaluate(()=>window.__fightLab.selectLabItem('guard'));await page.waitForTimeout(200);
  await touch("touchStart",[[143,281,71],[701,281,72]]);
  let tut1Pass=false;for(let k=0;k<120&&!tut1Pass;k++){await touch("touchMove",[[143+(k%2),281,71],[701-(k%2),281,72]]);await page.waitForTimeout(150);tut1Pass=await page.evaluate(()=>window.__fightLab.LAB.item!=="guard");}
  await touch("touchEnd",[]);
  check("第 1 課：按住護架擋下 3 拳就過課（手臂擋下也算）",tut1Pass);
  // v15：閃身課照動作遊戲教學：該閃的那一刻停格＋提示方向，照做就閃過
  await page.evaluate(()=>window.__fightLab.selectLabItem('slip'));
  let hold=false;for(let k=0;k<200&&!hold;k++){await page.waitForTimeout(50);hold=await page.evaluate(()=>!document.getElementById('tutHold').hidden);}
  const holdInfo=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());const h=[...p.events].reverse().find(e=>e.type==='tut_hold');return {dir:h?h.dir:0,text:document.getElementById('tutHoldMain').textContent,frozen:document.body.classList.contains('tutFreeze')};});
  await page.screenshot({path:process.env.TUT_HOLD_SHOT||"/dev/null"}).catch(()=>{});
  check("閃身課：對手拳快到時停格，提示「兩根拇指按住」",hold&&holdInfo.frozen&&/按住/.test(holdInfo.text));
  await touch("touchStart",[[200,260,73],[640,260,74]]);await page.waitForTimeout(280);
  const holdText2=await page.evaluate(()=>document.getElementById('tutHoldMain').textContent);
  for(let i=1;i<=4;i++){await touch("touchMove",[[200+holdInfo.dir*20*i,260,73],[640+holdInfo.dir*20*i,260,74]]);await page.waitForTimeout(20);}
  await page.waitForTimeout(400);await touch("touchEnd",[]);
  for(let k=0;k<40;k++){await page.waitForTimeout(100);if(await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return p.events.slice(p.events.findLastIndex(e=>e.type==='tutorial_step')).some(e=>e.type==='evaded'||e.type==='hit_taken'||e.type==='arm_block');}))break;}
  const slipRes=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());const t0=p.events.findLastIndex(e=>e.type==='tutorial_step');const ev=p.events.slice(t0);return {ok:ev.some(e=>e.type==='tut_hold_done'&&e.ok),evaded:ev.filter(e=>e.type==='evaded'&&e.dodge==='slip').length,frozen:document.body.classList.contains('tutFreeze')};});
  console.log("INFO  tutorial slip guide "+JSON.stringify({dir:holdInfo.dir,holdText2,...slipRes}));
  check("閃身課：按住後提示往哪邊滑；照做＝停格解除、閃過（不再被自己的手臂算成格擋）",/往(左|右)快滑/.test(holdText2)&&slipRes.ok&&slipRes.evaded===1&&!slipRes.frozen);
  await page.evaluate(()=>window.__fightLab.exitTutorial(false));
  check("離開教學回到開始畫面、全部動作解鎖",await page.evaluate(()=>document.getElementById('overlay').style.display==='flex'&&window.__fightLab.can('duck')&&!window.__fightLab.LAB.on));
  // v10 身體動作與穿模：開一場、對手停在架勢，量拳套外觀穿進對手與兩拳套重疊的最大值
  await page.click("#startBtn");await page.waitForTimeout(500);
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(true));
  const V=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const SD=(p,a,b)=>{const ab={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},ap={x:p.x-a.x,y:p.y-a.y,z:p.z-a.z};const L=ab.x*ab.x+ab.y*ab.y+ab.z*ab.z;const t=L>0?Math.max(0,Math.min(1,(ap.x*ab.x+ap.y*ab.y+ap.z*ab.z)/L)):0;return V(p,{x:a.x+ab.x*t,y:a.y+ab.y*t,z:a.z+ab.z*t});};
  let pen=0,overlap=0,armFloat=0,armPen=0;
  for(const [dist,punches] of [[1.35,[["L","jab"]]],[1.35,[["R","hook"]]],[1.35,[["L","upper"]]],[1.35,[["L","hook"],["R","hook"]]],[1.6,[["L","jab"],["R","jab"]]]]){
    await page.evaluate(d=>window.__fightRuntime.debugPlace(d),dist);await page.waitForTimeout(250);
    for(const [h,t] of punches)await page.evaluate(([h,t])=>window.__fightRuntime.debugPunch(h,t),[h,t]);
    const t0=Date.now();
    while(Date.now()-t0<1000){
      const p=await page.evaluate(()=>window.__fightRuntime.debugPose());if(!p)continue;
      for(const k of ["L","R"]){
        pen=Math.max(pen,.15+p.cr.head-V(p[k],p.head),.15+p.cr.torso-SD(p[k],p.torso.s,p.torso.e)); /* v13 S1：用對手實際接觸半徑（原寫死 0.23／0.19） */
        for(const a of p.arms)armPen=Math.max(armPen,.15+a.r-SD(p[k],a.s,a.e));
        // 肩膀（上臂起點）不能飄到鏡頭前方超過 0.45 公尺
        const up=p.own.find(b=>b.o===k+"_UPPER_ARM");armFloat=Math.max(armFloat,p.cam.z-up.s.z);
      }
      overlap=Math.max(overlap,.30-V(p.L,p.R));
      if(process.env.CLIP_DEBUG&&(.38-V(p.L,p.head)>.04||.38-V(p.R,p.head)>.04||.30-V(p.L,p.R)>.02))console.log("DBG",dist,JSON.stringify(punches),p.t.toFixed(2),(.38-V(p.L,p.head)).toFixed(3),(.38-V(p.R,p.head)).toFixed(3),(.30-V(p.L,p.R)).toFixed(3),p.es,p.dist.toFixed(2),JSON.stringify(p.contacts));
    }
  }
  console.log("INFO  clip "+JSON.stringify({headTorsoPenetration:+pen.toFixed(3),gloveOverlap:+overlap.toFixed(3),shoulderAheadOfCamera:+armFloat.toFixed(3)}));
  check("拳套不穿進對手頭與身體（容許 4 公分）",pen<=.04);
  check("兩隻拳套不互穿（容許 2 公分）",overlap<=.02);
  check("肩膀固定在身體上（出拳時肩膀最多到鏡頭前 0.5 公尺）",armFloat<=.5);
  check("拳套不壓進對手手臂與拳套（容許 4 公分，以命中判定的手臂粗細量）",armPen<=.04);
  // v11 對手拳套：停在玩家護架表面、不穿過鏡頭
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));
  let eGuard=9,eCam=9;
  {const t0=Date.now();while(Date.now()-t0<7000){await page.evaluate(()=>window.__fightRuntime.debugPlace(1.3));const p=await page.evaluate(()=>window.__fightRuntime.debugPose());if(!p||(p.es!=="active"&&p.es!=="windup"))continue;
    const g=p.eSide>0?p.eR:p.eL;eCam=Math.min(eCam,V(g,p.cam));eGuard=Math.min(eGuard,Math.min(V(g,p.L),V(g,p.R))-.25); /* v13 S1：對手拳套半徑 0.16 → 0.10（照真實拳套），0.10＋玩家拳套 0.15 */}}
  console.log("INFO  enemy glove "+JSON.stringify({toPlayerGuard:+eGuard.toFixed(3),toCamera:+eCam.toFixed(3)}));
  check("對手拳套不穿進玩家拳套（容許 4 公分）",eGuard>=-.04);
  check("對手拳套不穿過鏡頭（拳套中心離鏡頭至少 0.3 公尺）",eCam>=.3);
  // v12 招架：對手拳到前 0.15 秒內才按下護架＝招架；太早按住＝一般格擋（用新手教學第 1 課：慢直拳、不會倒下）
  await page.evaluate(()=>window.__fightRuntime.finishRound());await page.waitForTimeout(2100);
  await page.evaluate(()=>{document.getElementById('overlay').style.display='flex';window.__fightLab.startTutorial();window.__fightLab.selectLabItem('guard');});
  await page.waitForTimeout(400);
  const guardAt=lead=>page.evaluate(async lead=>{
    const rt=window.__fightRuntime,pad=document.getElementById('gesturePad');let e;
    if(window.__fightLab.LAB.item!=='guard')window.__fightLab.selectLabItem('guard');
    for(let i=0;i<900;i++){rt.debugPlace(1.35);e=rt.debugEnemy();if(e.state==='windup'&&e.timer<=lead)break;await new Promise(r=>requestAnimationFrame(r));}
    const mk=(id,x)=>new PointerEvent('pointerdown',{pointerId:id,clientX:x,clientY:280,bubbles:true,cancelable:true,pointerType:'touch',isPrimary:id===91});
    pad.dispatchEvent(mk(91,200));pad.dispatchEvent(mk(92,640));return e;},lead);
  const guardHold=ms=>page.evaluate(async ms=>{const t0=performance.now();while(performance.now()-t0<ms){window.__fightRuntime.debugPlace(1.35);await new Promise(r=>requestAnimationFrame(r));}},ms);
  const guardUp=()=>page.evaluate(()=>{const pad=document.getElementById('gesturePad');for(const [id,x] of [[91,200],[92,640]])pad.dispatchEvent(new PointerEvent('pointerup',{pointerId:id,clientX:x,clientY:280,bubbles:true,pointerType:'touch'}));});
  const defCount=()=>page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());const c=t=>p.events.filter(e=>e.type===t).length;return {parry:c('parry'),block:c('player_block')+c('arm_block'),hit:c('hit_taken')};});
  let c0=await defCount();
  let timedOk=0;
  for(let k=0;k<3;k++){await guardAt(.02);await guardHold(900);await guardUp();await page.waitForTimeout(300);const c1=await defCount();if(c1.parry>c0.parry)timedOk++;c0=c1;}
  console.log("INFO  parry timed "+timedOk+"/3");
  check("招架：拳到前 0.15 秒內按下護架＝PARRIED（3 次至少 2 次）",timedOk>=2);
  let earlyBlock=0,earlyParry=0;
  for(let k=0;k<3;k++){await guardAt(9);await guardHold(2600);await guardUp();await page.waitForTimeout(300);const c1=await defCount();if(process.env.PARRY_DEBUG)console.log("DBG early",JSON.stringify(c1),JSON.stringify(await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events.slice(-14).map(e=>e.type+'@'+e.t))));if(c1.block>c0.block)earlyBlock++;if(c1.parry>c0.parry)earlyParry++;c0=c1;}
  console.log("INFO  parry early "+JSON.stringify({earlyBlock,earlyParry}));
  check("招架：太早按住＝BLOCKED（不算招架）",earlyParry===0&&earlyBlock>=2);
  await page.evaluate(()=>window.__fightLab.exitTutorial(false));await page.waitForTimeout(300);
  // v12 陀螺儀頭部（手機＝頭）：先校正；沒資料 2 秒內說收不到；靜止 1 秒記住中立；側傾＝頭側移、地平線保持水平；超過門檻＝閃身一次
  // 雲端 Chromium 沒有真的感測器：權限詢問換成「允許」，資料用合成的 deviceorientation 事件送
  await page.evaluate(()=>{for(const C of [window.DeviceMotionEvent,window.DeviceOrientationEvent])if(C)C.requestPermission=async()=>"granted";});
  await page.click("#gyroMenuBtn");
  check("開始畫面打開陀螺儀＝先出校正畫面",await page.evaluate(()=>/：開/.test(document.getElementById('gyroMenuBtn').textContent)&&!document.getElementById('gyroCal').hidden));
  await page.waitForTimeout(2150);
  const calText=await page.evaluate(()=>({phase:document.getElementById('gyroCal').dataset.phase,text:document.getElementById('gyroCalStep').textContent}));
  check("校正畫面：2 秒內沒有感測資料＝顯示「收不到感測資料」",calText.phase==='nodata'&&/收不到感測資料/.test(calText.text));
  await page.screenshot({path:process.env.GYRO_NODATA_SHOT||"/dev/null"}).catch(()=>{});
  const D=Math.PI/180,qN=quatFromDeviceOrientation(0,70,0);
  const eff=await page.evaluate(()=>window.__fightRuntime.debugGyroEff());
  // 在手機自己的座標系轉：roll＝繞 Z（負＝順時針＝頭往右）；pitch＝繞遊戲右方軸
  const posed=(rollRight,pitchDown=0)=>{const a=-eff*D;let q=quatMul(qN,quatFromAxisAngle(0,0,1,-rollRight*D));q=quatMul(q,quatFromAxisAngle(Math.cos(a),Math.sin(a),0,-pitchDown*D));return deviceOrientationFromQuat(q);};
  const sendOri=(from,to,ms,pitch=0)=>{const n=Math.max(2,Math.round(ms/16));const seq=Array.from({length:n+1},(_,i)=>posed(from+(to-from)*i/n,pitch));
    return page.evaluate(async seq=>{for(const o of seq){window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:o.alpha,beta:o.beta,gamma:o.gamma}));await new Promise(r=>setTimeout(r,16));}},seq);};
  await sendOri(0,0,1300);
  check("校正：靜止 1 秒後記住中立姿勢、還不能按完成",await page.evaluate(()=>{const g=window.__fightRuntime.snapshot().gyro;return g.calibrated&&g.calPhase==='try'&&document.getElementById('gyroCalDone').disabled;}));
  const bar0=await page.evaluate(()=>parseFloat(document.getElementById('gyroCalBar').style.left));
  await sendOri(0,10,300);await page.waitForTimeout(150);
  const bar1=await page.evaluate(()=>({left:parseFloat(document.getElementById('gyroCalBar').style.left),done:!document.getElementById('gyroCalDone').disabled}));
  check("校正：手機往右歪，指示條往右動、才可以按完成",bar1.left>bar0+5&&bar1.done);
  await sendOri(10,0,300);
  await page.screenshot({path:process.env.GYRO_CAL_SHOT||"/dev/null"}).catch(()=>{});
  await page.click("#gyroCalDone");await page.waitForTimeout(100);
  await page.click("#startBtn");await page.waitForTimeout(500);
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(true));
  await sendOri(0,0,200);
  const cam0=await page.evaluate(()=>window.__fightRuntime.debugPose().cam);
  await sendOri(0,8,1000);await page.waitForTimeout(100);
  const gy1=(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro;
  const cam1=await page.evaluate(()=>window.__fightRuntime.debugPose().cam);
  console.log("INFO  gyro lean "+JSON.stringify({roll:+gy1.roll.toFixed(1),lateralCm:+(gy1.lateral*100).toFixed(1),viewRollDeg:+(gy1.viewRoll/D).toFixed(1),slips:gy1.slips,camShift:+V(cam0,cam1).toFixed(3)}));
  check("手機慢慢往右歪 8°＝頭往右移（連續）、畫面同步轉 8°（地平線保持水平）、還不到閃身",gy1.lateral>.03&&gy1.slips===0&&Math.abs(gy1.viewRoll/D+8)<.6&&V(cam0,cam1)>.02);
  // v27 閃身步：只有急速翻轉才觸發；慢慢歪（一般側身）再多也不算
  await sendOri(8,18,900);await page.waitForTimeout(80);
  check("v27：慢慢歪到 18°（0.9 秒）不會閃身",(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro.slips===0);
  await sendOri(18,0,900);await page.waitForTimeout(200);
  check("v27：慢慢回正也不會閃身",(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro.slips===0);
  const px0=(await page.evaluate(()=>window.__fightRuntime.snapshot())).player;
  await sendOri(0,16,130);await page.waitForTimeout(80);
  const g2=await page.evaluate(()=>window.__fightRuntime.snapshot());
  check("v27：急速翻轉（0.13 秒翻 16°）＝閃身步一次",g2.gyro.slips===1&&g2.playerAction==="slip");
  check("v27：閃身步有招式演出（字幕＋喊招事件）",(await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type==='skill'&&e.who==='player').length))>=1);
  await sendOri(16,16,700);
  const px1=(await page.evaluate(()=>window.__fightRuntime.snapshot())).player;
  check("一直歪著不會連續閃身",(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro.slips===1);
  console.log("INFO  v27 step "+JSON.stringify({dx:+(px1.x-px0.x).toFixed(2),dz:+(px1.z-px0.z).toFixed(2)}));
  check("v27：閃身步真的往旁邊踏一步，閃完位置留在那裡",Math.hypot(px1.x-px0.x,px1.z-px0.z)>.3);
  await page.waitForTimeout(700);
  check("遊戲中有「置中」按鈕",await page.evaluate(()=>!document.getElementById('gyroRecenterBtn').hidden));
  await page.click("#gyroRecenterBtn");await sendOri(16,16,100);
  check("按「置中」後，現在的姿勢變成中間（頭部回正）",Math.abs((await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro.lateral)<.005);
  await sendOri(16,16,100,20);await page.waitForTimeout(60);
  const g3=await page.evaluate(()=>window.__fightRuntime.snapshot());
  console.log("INFO  gyro duck "+JSON.stringify({pitch:+g3.gyro.pitch.toFixed(1),dropCm:+(g3.gyro.drop*100).toFixed(1),ducks:g3.gyro.ducks,action:g3.playerAction}));
  check("手機快速往前倒（低頭）＝頭往前、超過門檻＝下潛",g3.gyro.forward>.08&&g3.gyro.ducks===1);
  // v15：陀螺儀閃身時按著的拇指不被鎖住（使用者真機回報「陀螺儀動作時手不能控制」）
  await page.waitForTimeout(900);await page.click("#gyroRecenterBtn");await sendOri(16,16,100,20);await page.waitForTimeout(700);
  const pc0=await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type==='punch').length);
  await touch("touchStart",[[640,280,81]]);await page.waitForTimeout(250);
  await sendOri(16,34,120,20);await page.waitForTimeout(60);
  const gs=await page.evaluate(()=>window.__fightRuntime.snapshot());
  for(let i=1;i<=4;i++){await touch("touchMove",[[640,280-i*22,81]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[]);await page.waitForTimeout(900);
  const pc1=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return {punch:p.events.filter(e=>e.type==='punch').length,clean:p.events.filter(e=>e.type==='clean_hit'||e.type==='enemy_block'||e.type==='punch_whiff').length};});
  console.log("INFO  gyro+thumb "+JSON.stringify({slipAction:gs.playerAction,gyroSlips:gs.gyro.slips,punchBefore:pc0,punchAfter:pc1.punch}));
  check("陀螺儀閃身中，按著的拇指甩出去仍會出拳（閃完就出）",gs.playerAction==='slip'&&pc1.punch>pc0);
  await sendOri(34,34,100,20);await page.click("#gyroRecenterBtn");
  // v16：閃身、下潛、前傾都用陀螺儀；拇指只管手、走位、墊步
  const logCount=t=>page.evaluate(t=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type===t).length,t);
  const logLast=t=>page.evaluate(t=>{const a=JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type===t);return a[a.length-1]||null;},t);
  await page.waitForTimeout(800);await sendOri(0,0,200);await page.click("#gyroRecenterBtn");await sendOri(0,0,150);
  // v28：狗熊哆嗦毛（連續左右急翻三下）
  {
    await page.waitForTimeout(1200);
    const b0=await page.evaluate(()=>window.__fightRuntime.debugHuman().nEv),st0=(await page.evaluate(()=>window.__fightRuntime.debugHuman())).stam;
    await sendOri(0,16,100);await sendOri(16,-16,120);await sendOri(-16,16,120);await page.waitForTimeout(150);
    const be=await page.evaluate(n=>window.__fightRuntime.debugEvents(n),b0),bh=await page.evaluate(()=>window.__fightRuntime.debugHuman());
    console.log("INFO  v28 bear "+JSON.stringify({ev:be.map(e=>e.type+(e.name?":"+e.name:"")),bear:bh.bear,lock:bh.lock,stam:[st0,bh.stam]}));
    check("v28：連續左右急翻三下＝狗熊哆嗦毛（有招式演出、雙手失控、扣耐力）",be.some(e=>e.type==='skill'&&e.name==='狗熊哆嗦毛')&&bh.bear&&bh.lock&&bh.stam<st0-10);
    // v30：你在晃的時候，對手看得到（會改打身體）
    {
      const n0=await page.evaluate(()=>window.__fightRuntime.debugHuman().nEv);
      const picks=await page.evaluate(()=>{window.__bearBodyP=1;const a=window.__fightRuntime.debugEnemyPick();window.__bearBodyP=0;const b=[];for(let i=0;i<3;i++)b.push(window.__fightRuntime.debugEnemyPick());window.__bearBodyP=null;return {a,b,bear:window.__fightRuntime.debugHuman().bear};});
      await page.waitForTimeout(60);
      const re=(await page.evaluate(n=>window.__fightRuntime.debugEvents(n),n0)).filter(e=>e.type==='bear_read').length;
      console.log("INFO  v30 bear read "+JSON.stringify({picks,re}));
      check("v30：你在搖哆嗦毛時對手看得到：看穿了就改打身體（看穿機率 0 時照平常選拳）",picks.bear&&picks.a==='body'&&re===1);
    }
    await page.waitForTimeout(1200);
    check("v28：哆嗦毛搖完就結束（不會卡住）",!(await page.evaluate(()=>window.__fightRuntime.debugHuman())).bear);
    await sendOri(16,0,700);await page.waitForTimeout(600);await page.click("#gyroRecenterBtn");await sendOri(0,0,150);
  }
  const slips0=await logCount('slip');
  await touch("touchStart",[[200,280,91],[640,280,92]]);
  const keepOri=sendOri(0,0,900);await page.waitForTimeout(400);
  for(let i=1;i<=4;i++){await touch("touchMove",[[200+i*20,280,91],[640+i*20,280,92]]);await page.waitForTimeout(16);}
  await page.waitForTimeout(200);await touch("touchEnd",[]);await keepOri;
  const gDrive=(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro.drives;
  check("陀螺儀在帶身體時：兩指快速左右滑不閃身（閃身只看陀螺儀）",gDrive&&(await logCount('slip'))===slips0);
  // 慢慢往前倒＝前傾（頭往前）不下潛
  await page.waitForTimeout(500);
  const camF0=await page.evaluate(()=>window.__fightRuntime.debugPose().cam);const ducks0=await logCount('duck');
  await sendOri(0,0,1000,14);
  const gF=(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro;const camF1=await page.evaluate(()=>window.__fightRuntime.debugPose().cam);
  console.log("INFO  gyro lean forward "+JSON.stringify({pitch:+gF.pitch.toFixed(1),forwardCm:+(gF.forward*100).toFixed(1),camMove:+V(camF0,camF1).toFixed(3),ducks:(await logCount('duck'))-ducks0}));
  check("手機慢慢往前倒＝身體前傾（頭往前），不會下潛",gF.forward>.08&&V(camF0,camF1)>.06&&(await logCount('duck'))===ducks0);
  // 前傾中直拳有前傾加成
  await page.evaluate(()=>window.__fightRuntime.debugPlace(1.5));
  await touch("touchStart",[[640,280,93]]);const keepF=sendOri(0,0,500,14);await page.waitForTimeout(250);
  for(let i=1;i<=4;i++){await touch("touchMove",[[640,280-i*22,93]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[]);await keepF;await page.waitForTimeout(300);
  const bpLean=await logLast('body_power');
  check("前傾時出直拳＝前傾加成",!!bpLean&&bpLean.lean>.05);
  await sendOri(0,0,400,0);await page.click("#gyroRecenterBtn");await sendOri(0,0,200);await page.waitForTimeout(500);
  // 傾斜帶動的旋轉：出右手時手機往左歪＝轉身發力（拳更快、更重）；同時超過門檻也會閃身，拳照樣出
  const bp0=await logCount('body_power');
  await touch("touchStart",[[640,280,94]]);await sendOri(0,0,200);
  // v27：拇指先開始甩，手機才跟著轉＝轉身發力；順序反過來（先急翻手機）＝閃身步
  for(let i=1;i<=2;i++){await touch("touchMove",[[640-i*4,280-i*22,94]]);await page.waitForTimeout(16);}
  const tilt=sendOri(0,-14,140);
  for(let i=3;i<=4;i++){await touch("touchMove",[[640-i*4,280-i*22,94]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[]);await tilt;await page.waitForTimeout(60);
  const sTurn=await page.evaluate(()=>window.__fightRuntime.snapshot());
  const bpTurn=await logLast('body_power');
  console.log("INFO  body turn "+JSON.stringify({bp:bpTurn,action:sTurn.playerAction,hands:sTurn.playerHands,n:(await logCount('body_power'))-bp0}));
  check("出右手時手機往左歪＝轉身發力：拳變快（動作時間變短）",!!bpTurn&&bpTurn.turn>=.3&&bpTurn.hand==='R');
  check("v27：出拳中急翻手機＝轉身發力，不會變成閃身步（拳照樣出）",sTurn.playerAction!=='slip'&&sTurn.playerHands.includes('R'));
  await page.waitForTimeout(900);await sendOri(-14,0,300);await page.click("#gyroRecenterBtn");await sendOri(0,0,200);
  // v16：左手按住護架、右手甩出拳
  await page.evaluate(()=>window.__fightRuntime.debugPlace(1.6));await page.waitForTimeout(600);
  const p0=await logCount('punch');
  await touch("touchStart",[[200,280,95]]);await page.waitForTimeout(200);
  await touch("touchStart",[[200,280,95],[640,280,96]]);await page.waitForTimeout(200);
  for(let i=1;i<=4;i++){await touch("touchMove",[[200,280,95],[640,280-i*22,96]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[[640,192,96]]);await page.waitForTimeout(90);// CDP：touchEnd 列出的是「放開的那一指」
  const sGuard=await page.evaluate(()=>window.__fightRuntime.snapshot());
  await page.waitForTimeout(500);await touch("touchEnd",[]);
  console.log("INFO  guard+punch "+JSON.stringify({guard:sGuard.playerGuard,hands:sGuard.playerHands,punches:(await logCount('punch'))-p0}));
  check("左手按住護架、右手甩出拳：右拳出去時護架還在",sGuard.playerGuard===true&&sGuard.playerHands==='R'&&(await logCount('punch'))===p0+1);
  // 規則 9：兩指剛滑進移動區 0.2 秒內，陀螺儀不觸發閃身（換握法會讓手機歪）；之後照常
  await page.waitForTimeout(600);await sendOri(0,0,200);await page.click("#gyroRecenterBtn");await sendOri(0,0,200);await page.waitForTimeout(500);
  {
    const sl0=await logCount('slip');
    await touch("touchStart",[[330,330,99],[500,330,96]]); // v25：直接按在移動區＝馬上鎖定成搖桿
    await sendOri(0,16,80);await page.waitForTimeout(60);
    const blocked=(await logCount('slip'))===sl0;
    await sendOri(16,0,250);await page.waitForTimeout(150);
    await sendOri(0,16,80);await page.waitForTimeout(80);
    const later=(await logCount('slip'))===sl0+1;
    await touch("touchEnd",[]);await sendOri(16,0,300);await page.click("#gyroRecenterBtn");await sendOri(0,0,200);
    console.log("INFO  gyro move-zone hold "+JSON.stringify({blocked,later}));
    check("拇指剛進移動區（鎖定）0.2 秒內歪手機不閃身；之後照常閃身",blocked&&later);
  }
  // v16 墊步：走位中兩指往前快推也算；墊步後馬上甩右手會出拳
  await page.waitForTimeout(400);await page.evaluate(()=>window.__fightRuntime.debugPlace(2.6));await page.waitForTimeout(300);
  const st0=await logCount('step'),p1=await logCount('punch');
  // v21：兩指在外側一起拖著走；再一起快推＝墊步；右手再甩＝出拳
  await touch("touchStart",[[150,330,97],[690,330,98]]);await page.waitForTimeout(100);
  for(let i=1;i<=8;i++){await touch("touchMove",[[150,330-i*5,97],[690,330-i*5,98]]);await page.waitForTimeout(40);}
  await page.waitForTimeout(250);
  const walking=(await page.evaluate(()=>window.__fightRuntime.snapshot().input.joy.y))<-.1;
  for(let i=1;i<=4;i++){await touch("touchMove",[[150,290-i*14,97],[690,290-i*14,98]]);await page.waitForTimeout(16);}
  await page.waitForTimeout(250);
  const stepped=(await logCount('step'))-st0;
  for(let i=1;i<=4;i++){await touch("touchMove",[[150,234,97],[690,234-i*22,98]]);await page.waitForTimeout(16);}
  await touch("touchEnd",[[690,146,98]]);await page.waitForTimeout(400);await touch("touchEnd",[]);
  console.log("INFO  walk+step+punch "+JSON.stringify({walking,steps:stepped,punches:(await logCount('punch'))-p1}));
  check("v21：兩指拖著走的時候往前快推＝墊步（不用先站定）",walking&&stepped===1);
  check("墊步後不用放開重按，右手甩出去就出拳",(await logCount('punch'))===p1+1);
  // v12 近距離護架：最近距離時對手胸口露出 ≥ 60%、頭完全露出（量 8 次取最小）
  await page.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(false);});
  await page.click("#gyroRecenterBtn");
  await touch("touchStart",[[200,280,61],[640,280,62]]);
  const ex=[];for(let i=0;i<8;i++){await page.evaluate(()=>window.__fightRuntime.debugPlace(1.3));await page.waitForTimeout(250);ex.push(await page.evaluate(()=>window.__fightRuntime.debugExposure()));}
  await page.screenshot({path:process.env.CLOSE_SHOT||"/dev/null"}).catch(()=>{});
  await touch("touchEnd",[]);
  const exMin=k=>Math.min(...ex.map(e=>e[k]));
  console.log("INFO  close exposure "+JSON.stringify({chestMin:exMin('chest'),armsMin:exMin('arms'),headMin:exMin('head'),armsAvg:+(ex.reduce((a,e)=>a+e.arms,0)/ex.length).toFixed(2)}));
  check("最近距離按住護架：對手胸口露出 ≥ 60%、頭完全露出",exMin('chest')>=.6&&exMin('head')===1);
  // v13 對手蒙皮：畫面上的手臂要連到拳套與手肘（v10～v12 模型綁錯骨頭，手臂停在初始姿勢、拳套飛出去）
  const sk=[];let skAttack=0;
  await page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));
  for(let t=0;t<400&&(sk.length<12||skAttack<2);t++){await page.evaluate(()=>window.__fightRuntime.debugPlace(1.8));await page.waitForTimeout(40);
    const e=await page.evaluate(()=>window.__fightRuntime.debugEnemy());if(e.state==='active'||((e.state==='windup'||t%10===0)&&sk.length<12)){if(e.state==='active')skAttack++;sk.push(await page.evaluate(()=>window.__fightRuntime.debugSkin()));}}
  const skMax=k=>Math.max(...sk.map(x=>x[k]));
  console.log("INFO  enemy skin "+JSON.stringify({samples:sk.length,active:skAttack,bones:sk[0]&&sk[0].bonesUsed,handGap:Math.max(skMax('handGapL'),skMax('handGapR')),elbowGap:Math.max(skMax('elbowGapL'),skMax('elbowGapR')),armStretch:skMax('armStretch'),reachLean:skMax('reachLean'),reachStep:skMax('reachStep')}));
  await page.screenshot({path:process.env.ARM_SHOT||"/dev/null"}).catch(()=>{});
  check("對手模型綁到各自骨頭（不是全部綁在根骨頭）",sk.length>0&&sk[0].bonesUsed>=15);
  check("對手手臂照人體長度、出拳不拉長（肩到拳套 ≤ 手臂長 × 1.05）",sk.length>0&&skMax('armStretch')<=1.05);
  check("對手出拳時畫面上的前臂連到拳套、上臂連到手肘（誤差 ≤ 2 公分）",sk.length>=6&&skAttack>=1&&Math.max(skMax('handGapL'),skMax('handGapR'),skMax('elbowGapL'),skMax('elbowGapR'))<=.02);
  // v15 S2：對手出拳路線與衝擊姿勢（研究紀錄 16 §5：直拳肘 113°、勾拳 117°、上勾／身體拳 100°；膝 143～146°）
  // 距離 1.3 公尺（拳打得到的距離），每種拳左右手各一次；量「判定那一刻」（出手後 0.08 秒）的出拳手肘角與兩膝角。
  // 量的時候關掉「對手拳套停在玩家護架表面」，量的是拳本身的姿勢。
  const s2=[];
  for(const [type,side] of [["jab",-1],["jab",1],["hook",-1],["hook",1],["body",-1],["body",1]]){
    s2.push(await page.evaluate(async ([type,side])=>{const rt=window.__fightRuntime;rt.debugForceAttack(type,side,true);const t0=performance.now();let prev=rt.debugImpactPose();
      while(performance.now()-t0<9000){const p=rt.debugImpactPose();if(p&&p!==prev&&p.type===type&&p.side===side)return p;if(!(p&&p!==prev))rt.debugPlace(1.3);prev=p;await new Promise(r=>requestAnimationFrame(r));}return null;},[type,side]));
  }
  await page.evaluate(()=>window.__fightRuntime.debugForceAttack(null));
  console.log("INFO  S2 impact "+JSON.stringify(s2.map(p=>p&&[p.type,p.side,p.kind,p.elbow,p.knees])));
  check("S2：四種拳都量到衝擊姿勢（前手／後手直拳、勾拳、身體拳）",s2.every(p=>p&&p.u>=.36&&p.u<=.42));
  check("S2：衝擊瞬間出拳手肘角 100～120°（手臂沒有伸直）",s2.every(p=>p&&p.elbow>=100&&p.elbow<=120));
  check("S2：衝擊瞬間前腳膝 140～150°、後腳膝 138～153°",s2.every(p=>p&&p.knees[0]>=140&&p.knees[0]<=150&&p.knees[1]>=138&&p.knees[1]<=153));
  // v16：陀螺儀開著時，閃身課用陀螺儀教：說明改成歪手機、停格時寫「手機往哪邊歪」，歪了就解除停格並閃開
  await page.evaluate(()=>window.__fightRuntime.finishRound());await page.waitForTimeout(2100);
  await page.click("#gyroRecenterBtn").catch(()=>{});
  await page.evaluate(()=>{document.getElementById('overlay').style.display='flex';window.__fightLab.startTutorial();window.__fightLab.selectLabItem('slip');});
  await sendOri(0,0,300);await page.click("#gyroRecenterBtn").catch(()=>{});
  const gyroCoach=await page.evaluate(()=>document.getElementById('coachText').textContent);
  let gHold=false;for(let k=0;k<80&&!gHold;k++){await sendOri(0,0,100);gHold=await page.evaluate(()=>!document.getElementById('tutHold').hidden);}
  const gInfo=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());const h=[...p.events].reverse().find(e=>e.type==='tut_hold');return {dir:h?h.dir:0,text:document.getElementById('tutHoldMain').textContent};});
  await page.screenshot({path:process.env.TUT_GYRO_SHOT||"/dev/null"}).catch(()=>{});
  await sendOri(0,gInfo.dir*14,120);await sendOri(gInfo.dir*14,gInfo.dir*14,300);
  for(let k=0;k<30;k++){await sendOri(gInfo.dir*14,gInfo.dir*14,100);if(await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());return p.events.slice(p.events.findLastIndex(e=>e.type==='tutorial_step')).some(e=>e.type==='evaded'||e.type==='hit_taken'||e.type==='arm_block');}))break;}
  const gRes=await page.evaluate(()=>{const p=JSON.parse(window.__fightLab.logPayload());const ev=p.events.slice(p.events.findLastIndex(e=>e.type==='tutorial_step'));return {ok:ev.some(e=>e.type==='tut_hold_done'&&e.ok),evaded:ev.filter(e=>e.type==='evaded'&&e.dodge==='slip').length,frozen:document.body.classList.contains('tutFreeze')};});
  console.log("INFO  tutorial gyro slip "+JSON.stringify({coach:gyroCoach.slice(0,16),hold:gHold,...gInfo,...gRes}));
  check("陀螺儀開著：閃身課說明改成歪手機，停格時寫「手機往哪邊歪」",/歪/.test(gyroCoach)&&gHold&&/手機往(左|右)歪/.test(gInfo.text));
  check("陀螺儀閃身課：照提示歪手機＝停格解除、閃過",gRes.ok&&gRes.evaded>=1&&!gRes.frozen);
  await page.evaluate(()=>window.__fightLab.exitTutorial(false));
  // ===== v25：陀螺儀只看重力（朝向漂移不會變成歪斜）、開打自動置中、組合拳課 =====
  {
    const snapG=async()=>(await page.evaluate(()=>window.__fightRuntime.snapshot())).gyro;
    const sendQ=(fn,ms)=>{const n=Math.max(2,Math.round(ms/16));const seq=Array.from({length:n+1},()=>deviceOrientationFromQuat(fn()));
      return page.evaluate(async seq=>{for(const o of seq){window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:o.alpha,beta:o.beta,gamma:o.gamma}));await new Promise(r=>setTimeout(r,16));}},seq);};
    await sendOri(0,0,300);await page.click("#gyroRecenterBtn").catch(()=>{});await sendOri(0,0,200);
    // 人轉身／朝向感測漂移 25°（繞世界垂直軸），手機本身沒有歪
    await sendQ(()=>quatMul(quatFromAxisAngle(0,0,1,25*D),qN),400);
    const gDrift=await snapG();
    console.log("INFO  v25 heading drift "+JSON.stringify({roll:+gDrift.roll.toFixed(2),lateralCm:+(gDrift.lateral*100).toFixed(1)}));
    check("v25：朝向漂移／轉身 25° 不會被算成左右歪（只看重力方向）",Math.abs(gDrift.roll)<1&&Math.abs(gDrift.lateral)<.01);
    await sendOri(0,0,200);
    // 開打自動置中：拿法和校正時差 9°，兩指按上、拿穩 → 現在的拿法變正中
    await page.evaluate(()=>{window.__fightLab.TUNING_INPUT.GYRO_AUTO_CENTER=1;document.getElementById('overlay').style.display='flex';window.__fightLab.startTutorial('combo');});
    await sendOri(9,9,250);
    const gEarly=await snapG();
    await touch("touchStart",[[150,250,61],[690,250,62]]);
    await sendOri(9,9,700);
    const gCen=await snapG(),auto=await page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type==='gyro_auto_center').length);
    await sendOri(9,17,400);await page.waitForTimeout(80);
    const gLean=await snapG();
    await sendOri(17,9,300);
    console.log("INFO  v25 auto center "+JSON.stringify({earlyLatCm:+(gEarly.lateral*100).toFixed(1),roll:+gCen.roll.toFixed(1),auto,leanRoll:+gLean.roll.toFixed(1)}));
    check("v25：開打還沒置中前不動鏡頭",Math.abs(gEarly.lateral)<.005);
    check("v25：兩指按上、拿穩＝自動置中（現在的拿法＝正中）",auto>=1&&Math.abs(gCen.roll)<1);
    check("v25：置中之後照常跟著手機歪",Math.abs(gLean.roll-8)<1);
    await touch("touchEnd",[]);await page.waitForTimeout(200);
    // 組合拳課：對手不擋，左、右、左 → 第 3 拳自動變勾拳＝重擊
    await page.evaluate(()=>{window.__fightRuntime.debugPlace(1.6,true);});await page.waitForTimeout(500);
    const es0=await page.evaluate(()=>window.__fightRuntime.debugHuman().es),cN=await page.evaluate(()=>window.__fightRuntime.debugHuman().nEv);
    for(let r=0;r<3;r++){
      for(const h of ['L','R','L']){await page.evaluate(h=>window.__fightRuntime.debugPunch(h,'jab'),h);await page.waitForTimeout(320);}
      await page.waitForTimeout(900);
    }
    const cl=await page.evaluate(n=>{const ev=window.__fightRuntime.debugEvents(n);
      return {fin:ev.filter(e=>e.type==='combo_finish').length,hook:ev.filter(e=>e.type==='combo_punch'&&e.kind==='hook'&&e.auto).length,next:window.__fightLab.LAB.item};},cN);
    console.log("INFO  v25 combo lesson "+JSON.stringify({es0,...cl}));
    check("v25：組合拳課：對手不擋（手放下來）",es0==='stagger'||es0==='recover');
    check("v25：組合拳課：左、右、左 → 第 3 拳自動變勾拳，打中 2 次＝過關、進下一課",cl.hook>=2&&cl.fin>=2&&cl.next!=='combo');
    await page.evaluate(()=>{window.__fightLab.TUNING_INPUT.GYRO_AUTO_CENTER=0;window.__fightLab.exitTutorial(false);});
  }
  // ===== v18／v22：破綻（閃過→反擊；擋下不給）、破防、命中回饋（震動＋特效）、預設簡單、結算評價 =====
  {
    const p2=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    p2.on("pageerror",e=>errors.push("v18: "+e.message));
    await p2.addInitScript(()=>{window.__buzz=[];navigator.vibrate=function(p){window.__buzz.push(p);return true;};});
    if(process.env.THREE_LOCAL_DIR)await p2.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
    await p2.goto(url.replace(/&diff=[a-z]+/,""));await p2.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:20000});
    check("v18：第一次玩預設難度＝簡單",await p2.evaluate(()=>document.querySelector('#diffTabs .diffTab.selected').dataset.diff==='easy'));
    const c2=await p2.context().newCDPSession(p2);
    const tp=(type,pts)=>c2.send("Input.dispatchTouchEvent",{type,touchPoints:pts.map(([x,y,id])=>({x,y,id,radiusX:5,radiusY:5}))});
    const ev2=t=>p2.evaluate(t=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type===t).length,t);
    const openNow=()=>p2.evaluate(()=>!document.getElementById('openCue').hidden);
    await p2.click("#startBtn");await p2.waitForTimeout(700);
    const L=[200,250,1],R=[640,250,2];
    let sawOpen=false,landed=false,fxSeen=false,blockedBefore=0;
    // v22：按住擋 3 拳——擋得住，但不會出現破綻
    await tp("touchStart",[L]);await tp("touchStart",[L,R]);
    let blockOpen=false,blocks=0;
    for(let k=0;k<600&&blocks<3;k++){await p2.waitForTimeout(25);if(await openNow())blockOpen=true;blocks=(await ev2('player_block'))+(await ev2('arm_block'));}
    await p2.waitForTimeout(500);if(await openNow())blockOpen=true;
    console.log("INFO  v22 block "+JSON.stringify({blocks,blockOpen}));
    check("v22：按住護架擋下對手 3 拳，不會出現「破綻！」（擋只是少受傷）",blocks>=3&&!blockOpen);
    await tp("touchEnd",[]);await p2.waitForTimeout(200);
    // 閃過（兩指同步快滑＝沒有陀螺儀時的閃身）→ 破綻 → 放開重按 → 出拳
    const hs=()=>p2.evaluate(()=>window.__fightRuntime.debugHuman());
    for(let round=0;round<6&&!landed;round++){
      let id=10+round*4;const a=[200,250,id],b=[640,250,id+1];
      await tp("touchStart",[a]);await tp("touchStart",[a,b]);
      let go=false;for(let k=0;k<400&&!go;k++){await p2.waitForTimeout(20);const s=await hs();go=s.es==='windup'&&!s.feint&&s.et<.22;}
      if(!go){await tp("touchEnd",[]);continue;}
      const s0=await hs(),dir=s0.side>0?-1:1;
      for(let i=1;i<=3;i++){await tp("touchMove",[[200+dir*30*i,250,id],[640+dir*30*i,250,id+1]]);await p2.waitForTimeout(16);}
      let open=false;for(let k=0;k<50&&!open;k++){await p2.waitForTimeout(20);open=await openNow();}
      await tp("touchEnd",[]);
      if(!open){await p2.waitForTimeout(600);continue;}
      sawOpen=true;const h0=await ev2('clean_hit');blockedBefore=await ev2('enemy_block');
      await tp("touchStart",[[640,250,id+2]]);await p2.waitForTimeout(30);
      for(let i=1;i<=4;i++){await tp("touchMove",[[640,250-i*20,id+2]]);await p2.waitForTimeout(16);}
      await tp("touchEnd",[[640,170,id+2]]);
      for(let k=0;k<40&&!landed;k++){await p2.waitForTimeout(20);landed=(await ev2('clean_hit'))>h0;}
      if(landed)fxSeen=await p2.evaluate(()=>document.querySelectorAll('#fx .fxBurst,#fx .fxNum').length>0);
      await p2.waitForTimeout(500);
    }
    const buzz=await p2.evaluate(()=>window.__buzz);
    console.log("INFO  v18 counter "+JSON.stringify({sawOpen,landed,fxSeen,buzz:buzz.slice(0,10)}));
    check("v22：閃過對手的拳後，出現「破綻！」提示",sawOpen);
    check("v18：破綻中出直拳打得進去（v17 幾乎都被手臂攔下）",landed);
    check("v18：命中時畫面出現星爆／傷害數字",fxSeen);
    check("v18：命中時呼叫震動（打中的那一下 ≥ 40 毫秒）",buzz.some(b=>(Array.isArray(b)?b[0]:b)>=40));
    // 破防：對手架著不動，連打他的護架
    await p2.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.6);});await p2.waitForTimeout(500);
    let brk=0;for(let k=0;k<12&&!brk;k++){await p2.evaluate(k=>window.__fightRuntime.debugPunch(k%2?'L':'R','jab'),k);await p2.waitForTimeout(750);await p2.evaluate(()=>window.__fightRuntime.debugKeep());brk=await ev2('guard_break');}
    console.log("INFO  v18 guard break "+JSON.stringify({brk,blocks:await ev2('enemy_block')}));
    check("v18：連打對手護架會破防",brk>=1);
    // ===== v24：智慧組合拳（閃過 → 破綻 → 左右輪流出直拳：第 3 拳自動變勾拳、第 4 拳上勾拳＝重擊） =====
    {
      const hs3=()=>p2.evaluate(()=>window.__fightRuntime.debugHuman());
      const evs=()=>p2.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).events.filter(e=>e.type==='combo_punch'||e.type==='combo_finish'));
      await p2.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(false);window.__fightRuntime.debugPlace(1.6,true);});
      let slipId=200;
      const openBySlip=async()=>{
        for(let r=0;r<6;r++){
          const id=slipId;slipId+=4;const a=[200,250,id],b=[640,250,id+1];
          await p2.evaluate(()=>window.__fightRuntime.debugKeep());
          await tp("touchStart",[a]);await tp("touchStart",[a,b]);
          let go=false;for(let k=0;k<400&&!go;k++){await p2.waitForTimeout(20);const s=await hs3();go=s.es==='windup'&&!s.feint&&s.et<.22;}
          if(!go){await tp("touchEnd",[]);continue;}
          const s0=await hs3(),dir=s0.side>0?-1:1;
          for(let i=1;i<=3;i++){await tp("touchMove",[[200+dir*30*i,250,id],[640+dir*30*i,250,id+1]]);await p2.waitForTimeout(16);}
          let open=false;for(let k=0;k<50&&!open;k++){await p2.waitForTimeout(20);open=await openNow();}
          await tp("touchEnd",[]);if(open)return true;await p2.waitForTimeout(600);
        }
        return false;
      };
      let fin=0,ce=[];
      for(let round=0;round<3&&!fin;round++){
        if(!(await openBySlip()))continue;
        await p2.waitForTimeout(200);
        for(const h of ['L','R','L','R']){await p2.evaluate(h=>window.__fightRuntime.debugPunch(h,'jab'),h);await p2.waitForTimeout(300);}
        await p2.waitForTimeout(900);fin=await ev2('combo_finish');ce=await evs();
      }
      console.log("INFO  v24 combo "+JSON.stringify(ce.slice(-4)));
      check("v24：破綻中左右輪流出直拳，第 3 拳自動變勾拳",ce.some(e=>e.type==='combo_punch'&&e.kind==='hook'&&e.auto&&e.step===3));
      check("v24：第 4 拳自動變上勾拳（重擊），打中＝組合拳完成",ce.some(e=>e.type==='combo_punch'&&e.kind==='upper'&&e.fin)&&fin>=1);
      // 同一隻手連打不算組合
      await p2.waitForTimeout(1200);const n0=(await evs()).filter(e=>e.type==='combo_punch').length;
      for(const h of ['R','R','R']){await p2.evaluate(h=>window.__fightRuntime.debugPunch(h,'jab'),h);await p2.waitForTimeout(620);}
      check("v24：同一隻手連打不會變成組合拳",(await evs()).filter(e=>e.type==='combo_punch').length===n0);
      await p2.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugKeep();});await p2.waitForTimeout(400);
    }
    // ===== v23：擊倒讀秒、對手 =====
    {
      const hs2=()=>p2.evaluate(()=>window.__fightRuntime.debugHuman());
      const waitUp=async()=>{for(let k=0;k<80;k++){await p2.waitForTimeout(100);if(!(await hs2()).kd)return true;}return false;};
      const k1=await p2.evaluate(()=>window.__fightRuntime.debugKnock('enemy'));await p2.waitForTimeout(1500);
      const mid=await hs2(),cue=await p2.evaluate(()=>{const c=document.getElementById('kdCue');return {shown:!c.hidden,num:c.querySelector('b').textContent};});
      const up1=await waitUp(),a1=await hs2();
      console.log("INFO  v23 knockdown "+JSON.stringify({k1,kd:mid.kd,cue,up1,hpE:a1.hpE,es:a1.es,kdE:a1.kdE}));
      check("v23：對手倒地＝讀秒（畫面出現數字），不是直接結束",k1&&mid.kd==='enemy'&&cue.shown&&Number(cue.num)>=1&&!mid.ended);
      check("v23：對手讀秒後站起來，生命回到 65、回到護架",up1&&a1.hpE===65&&a1.es==='guard'&&a1.kdE===1);
      const k2=await p2.evaluate(()=>window.__fightRuntime.debugKnock('player'));const up2=await waitUp(),a2=await hs2();
      check("v23：你被擊倒也會讀秒後站起來，生命回到 60",k2&&up2&&a2.hpP===60&&a2.kdP===1&&!a2.ended);
      await p2.evaluate(()=>window.__fightRuntime.debugKnock('enemy'));await waitUp();
      const k3=await p2.evaluate(()=>window.__fightRuntime.debugKnock('enemy'));
      check("v23：同一場第 3 次倒地不再讀秒（直接 K.O.）",k3===false&&(await hs2()).kdE===2);
      const tabs=await p2.evaluate(()=>[...document.querySelectorAll('#oppTabs .oppTab')].map(b=>({k:b.dataset.opp,dis:b.disabled,sel:b.classList.contains('selected')})));
      console.log("INFO  v23 opponents "+JSON.stringify(tabs));
      check("v23：三個對手，第一次玩只開放第一個（其他要打贏才解鎖）",tabs.length===3&&tabs[0].sel&&!tabs[0].dis&&tabs[1].dis&&tabs[2].dis);
    }
    await p2.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(false);window.__fightRuntime.finishRound();});await p2.waitForTimeout(2200);
    const card=await p2.evaluate(()=>document.getElementById('card').textContent);
    check("v18：結算卡有評價、命中率、最高連擊",/評價 [SABCD]/.test(card)&&/命中 \d+／出拳 \d+/.test(card)&&/最高連擊/.test(card));
    await p2.close();
  }
  // ===== v19：真人模擬評測找到的三個輸入問題 =====
  {
    const p3=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    p3.on("pageerror",e=>errors.push("v19: "+e.message));
    if(process.env.THREE_LOCAL_DIR)await p3.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
    await p3.goto(url);await p3.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:20000});
    const c3=await p3.context().newCDPSession(p3);
    const tp=(type,pts)=>c3.send("Input.dispatchTouchEvent",{type,touchPoints:pts.map(([x,y,id])=>({x,y,id,radiusX:5,radiusY:5}))});
    const evs=i=>p3.evaluate(i=>window.__fightRuntime.debugEvents(i),i),nEv=()=>p3.evaluate(()=>window.__fightRuntime.debugHuman().nEv);
    await p3.click("#startBtn");await p3.waitForTimeout(600);
    await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);});
    // ① 甩到底、停約 0.05 秒才抬手：要算出拳（v18 以前會被當成沒出拳）
    // 雲端環境第一下觸控常被延遲（著色器編譯），所以做三次，取「真的停了 30～110 毫秒才放開」的那幾次來判
    let i0=await nEv(),e1=[],stopLift={tried:0,valid:0,punched:0};
    await p3.waitForTimeout(1200);
    for(let k=0;k<4;k++){
      i0=await nEv();
      await tp("touchStart",[[640,280,1]]);await p3.waitForTimeout(300);
      for(let i=1;i<=4;i++){await tp("touchMove",[[640,280-i*20,1]]);await p3.waitForTimeout(16);}
      await p3.waitForTimeout(45);await tp("touchEnd",[[640,200,1]]);await p3.waitForTimeout(500);
      e1=await evs(i0);stopLift.tried++;
      const pu=e1.find(e=>e.type==='punch'),no=e1.find(e=>e.type==='release_no_punch');
      const gaps=no&&no.gaps?no.gaps.split('/').map(Number):null,lastGap=gaps?gaps[gaps.length-2]:60;
      if(pu){stopLift.valid++;stopLift.punched++;}else if(lastGap<=110)stopLift.valid++;
    }
    console.log("INFO  v19 stop-then-lift "+JSON.stringify(stopLift));
    check("v19：甩到底停一下才放開，也算出拳",stopLift.valid>=2&&stopLift.punched===stopLift.valid);
    // ② 拳套放低、往上甩到底、停一下才放開：要是上勾拳（以前會被認成直拳）
    i0=await nEv();
    await tp("touchStart",[[640,270,2]]);await p3.waitForTimeout(150);
    for(let i=1;i<=10;i++){await tp("touchMove",[[640,270+i*6,2]]);await p3.waitForTimeout(30);}
    await p3.waitForTimeout(250);
    for(let i=1;i<=5;i++){await tp("touchMove",[[640,330-i*18,2]]);await p3.waitForTimeout(16);}
    await p3.waitForTimeout(50);await tp("touchEnd",[[640,240,2]]);await p3.waitForTimeout(300);
    e1=await evs(i0);
    check("v19：放低後往上甩、停一下才放開＝上勾拳",e1.some(e=>e.type==='punch'&&e.kind==='upper'));
    // （拇指備援閃身後放開不出拳＝FS-12 規則 6，已由前面「閃身後放開不會變成雙拳」檢查）
    // ③ v25：單指「快速甩過」移動區不會鎖定（那是出拳）；要停住才鎖
    await p3.waitForTimeout(900);i0=await nEv();
    await tp("touchStart",[[250,250,5]]);await p3.waitForTimeout(200);
    for(let i=1;i<=5;i++){await tp("touchMove",[[250+i*20,250+i*18,5]]);await p3.waitForTimeout(16);}
    await p3.waitForTimeout(60);
    e1=await evs(i0);
    await tp("touchEnd",[[350,340,5]]);await p3.waitForTimeout(200);
    console.log("INFO  v21 single thumb into move zone "+JSON.stringify(e1.map(e=>e.type)));
    check("v25：單指快速甩過移動區不會鎖定成搖桿",!e1.some(e=>e.type==='move_zone'));
    // v27：對手的閃身步（你出拳的瞬間他跳開 → 揮空 → 他跳回來時雙手失控＝短暫破綻）
    {
      await p3.evaluate(()=>{window.__fightLab.TUNING_INPUT.E_SIDESTEP=1;window.__sidestepP=1;window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(400);
      i0=await nEv();
      await tp("touchStart",[[640,250,8]]);await p3.waitForTimeout(40);for(let i=1;i<=4;i++){await tp("touchMove",[[640,250-i*20,8]]);await p3.waitForTimeout(16);}await tp("touchEnd",[[640,170,8]]);
      for(let k=0;k<40;k++){await p3.waitForTimeout(15);if(await p3.evaluate(()=>window.__fightRuntime.debugHuman().eside))break;}
      await p3.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));
      let opened=false;for(let k=0;k<70&&!opened;k++){await p3.waitForTimeout(20);opened=await p3.evaluate(()=>{const h=window.__fightRuntime.debugHuman();return !h.eside&&h.open;});}
      await p3.waitForTimeout(300);e1=await evs(i0);
      console.log("INFO  v27 enemy sidestep "+JSON.stringify(e1.map(e=>e.type+(e.who?":"+e.who:""))));
      check("v27：對手會用閃身步躲開你的拳（有招式演出）",e1.some(e=>e.type==='skill'&&e.who==='enemy'));
      check("v27：被閃身步躲掉的拳＝揮空，不是打中也不是被擋",e1.some(e=>e.type==='whiff')&&!e1.some(e=>e.type==='clean_hit'||e.type==='enemy_block'));
      check("v27：對手閃完雙手失控＝短暫破綻",opened);
      await p3.evaluate(()=>{window.__sidestepP=null;window.__fightLab.TUNING_INPUT.E_SIDESTEP=0;window.__fightRuntime.debugFreezeEnemy(true);});await p3.waitForTimeout(1600);
    }
    // v28：氣＋閃電五連鞭（氣滿時左右手快甩五下；前兩下照常出拳、第三下起是起手式、第五下發動）
    {
      const fl=async(x,id)=>{await tp("touchStart",[[x,250,id]]);await p3.waitForTimeout(24);for(let i=1;i<=3;i++){await tp("touchMove",[[x,250-i*26,id]]);await p3.waitForTimeout(16);}await tp("touchEnd",[[x,172,id]]);};
      const hum=()=>p3.evaluate(()=>window.__fightRuntime.debugHuman());
      await p3.evaluate(()=>{window.__fightRuntime.debugPlace(1.7);window.__fightRuntime.debugKi(100);});await p3.waitForTimeout(300);
      i0=await nEv();
      for(let i=0;i<4;i++){await fl(i%2?200:640,30+i);await p3.waitForTimeout(300);}
      e1=await evs(i0);
      check("v28：氣滿時用組合拳的節奏出拳，不會誤觸五連鞭",!e1.some(e=>e.type==='skill'||e.type==='whip_charge')&&(await hum()).ki===100&&e1.filter(e=>e.type==='punch').length===4);
      await p3.waitForTimeout(900);await p3.evaluate(()=>{window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(200);
      i0=await nEv();
      // 雲端瀏覽器每次觸控指令都有延遲，甩不到真人的速度 → 這一段把「每下最多隔多久」放寬到 0.8 秒，只驗流程；速度門檻由上一項（慢慢打不觸發）把關
      await p3.evaluate(()=>{window.__fightLab.TUNING_SKILL.WHIP_GAP=.8;window.__fightLab.TUNING_SKILL.AGI=1;});
      for(let i=0;i<5;i++){await fl(i%2?200:640,40+i);await p3.waitForTimeout(50);}
      await p3.waitForTimeout(700);const aimOn=await p3.evaluate(()=>{const a=document.getElementById('whipAim');return !!a&&!a.hidden&&a.getBoundingClientRect().width>20&&a.children.length>=2;});
      await p3.waitForTimeout(800);e1=await evs(i0);const hw=await hum();
      console.log("INFO  v28 whip "+JSON.stringify({ev:e1.map(e=>e.type+(e.n?":"+e.n:"")+(e.name?":"+e.name:"")),ki:hw.ki,open:hw.open,es:hw.es}));
      check("v28：氣滿時左右手快甩五下＝閃電五連鞭（前兩下出拳、後三下起手式）",e1.some(e=>e.type==='skill'&&e.name==='閃電五連鞭')&&e1.filter(e=>e.type==='whip_charge').length===3&&e1.filter(e=>e.type==='enemy_block'||e.type==='clean_hit'||e.type==='whiff').length<=2);
      check("v29：五連鞭準度拉滿時五下都碰到（打在護架上＝削護架）、破防、氣歸零",e1.filter(e=>e.type==='whip_hit'&&e.ok).length===5&&e1.some(e=>e.type==='whip_hit'&&e.res==='block')&&hw.ki===0&&e1.some(e=>e.type==='guard_break'));
      check("v29：五連鞭發動後畫面上有靶心，落點一個一個標出來",aimOn);
      // 散布放到很大＝幾乎都打不準 → 碰不到三下，不破防（招式不保證結果）
      await p3.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));await p3.waitForTimeout(1500);await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);window.__fightRuntime.debugKi(100);window.__fightLab.TUNING_SKILL.AGI=0;window.__fightLab.TUNING_SKILL.WHIP_SCATTER=4;});await p3.waitForTimeout(600);
      i0=await nEv();
      for(let i=0;i<5;i++){await fl(i%2?200:640,60+i);await p3.waitForTimeout(50);}
      await p3.waitForTimeout(1600);e1=await evs(i0);
      console.log("INFO  v29 whip scatter "+JSON.stringify(e1.filter(e=>e.type.startsWith('whip_')).map(e=>e.type+":"+(e.res||e.n))));
      check("v29：五連鞭打不準（散布很大）＝碰不到三下，不靠五連鞭破防",e1.some(e=>e.type==='skill')&&e1.filter(e=>e.type==='whip_hit'&&e.ok).length<3);
      await p3.evaluate(()=>{window.__fightLab.TUNING_SKILL.WHIP_GAP=.26;window.__fightLab.TUNING_SKILL.WHIP_SCATTER=.36;});
      await p3.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));await p3.waitForTimeout(1500);await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(600);
      i0=await nEv();
      for(let i=0;i<5;i++){await fl(i%2?200:640,50+i);await p3.waitForTimeout(50);}
      await p3.waitForTimeout(1200);e1=await evs(i0);
      check("v28：氣沒滿時快甩五下＝普通（太急的）拳，不會放大招",!e1.some(e=>e.type==='skill'||e.type==='whip_charge'||e.type==='whip_hit'));
      await p3.waitForTimeout(800);
    }
    // v29：浪子踢球（墊步前衝時撞到對手；護架＝撞開，破綻＝撞進肝臟）
    {
      const push=async id=>{await tp("touchStart",[[150,300,id],[690,300,id+1]]);await p3.waitForTimeout(260);for(let i=1;i<=4;i++){await tp("touchMove",[[150,300-i*22,id],[690,300-i*22,id+1]]);await p3.waitForTimeout(16);}await p3.waitForTimeout(120);await tp("touchEnd",[]);};
      const hum=()=>p3.evaluate(()=>window.__fightRuntime.debugHuman());
      await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(3.2);});await p3.waitForTimeout(1300);
      const d0=(await hum()).dist;i0=await nEv();await push(70);await p3.waitForTimeout(500);e1=await evs(i0);
      console.log("INFO  v29 far step "+JSON.stringify({ev:e1.map(e=>e.type+(e.res?":"+e.res:"")),dist:[d0,(await hum()).dist]}));
      check("v29：離得遠墊步＝只是往前，不會出浪子踢球",e1.some(e=>e.type==='step')&&!e1.some(e=>e.type==='ram'));
      await p3.evaluate(()=>{window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(900);
      const g0=(await hum()).eg;i0=await nEv();await push(72);await p3.waitForTimeout(500);e1=await evs(i0);const h1=await hum();
      console.log("INFO  v29 ram "+JSON.stringify({ev:e1.map(e=>e.type+(e.res?":"+e.res:"")+(e.name?":"+e.name:"")),guard:[g0,h1.eg],dist:h1.dist}));
      check("v29：貼近後墊步撞上舉著護架的對手＝浪子踢球，撞開護架（削護架、把他頂退）",e1.some(e=>e.type==='skill'&&e.name==='浪子踢球')&&e1.some(e=>e.type==='ram'&&e.res==='guard')&&h1.eg<g0);
      // 對手凍結時每一格都被拉回護架，破防的硬直留不住 → 護架快破時改成「不凍結、但 4 秒內不出拳」，再撞兩次：第一次撞破，第二次撞進肝臟
      let liver=false,cap0=(await hum()).ecap;
      i0=await nEv();
      for(let k=0;k<5&&(await hum()).eg>25;k++){await p3.waitForTimeout(330);await push(74+k*2);}
      await p3.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false,4));
      for(let k=0;k<3&&!liver;k++){await p3.waitForTimeout(330);await push(86+k*2);await p3.waitForTimeout(60);liver=(await evs(i0)).some(e=>e.type==='ram'&&e.res==='liver');}
      const cap1=(await hum()).ecap;
      console.log("INFO  v29 ram liver "+JSON.stringify({liver,cap:[cap0,cap1],ev:(await evs(i0)).filter(e=>e.type==='ram'||e.type==='guard_break'||e.type==='enemy_attack').map(e=>e.type+(e.res?":"+e.res:""))}));
      check("v29：護架被撞破後再撞＝撞進肝臟，扣對手體能上限",liver&&cap1<cap0);
      await p3.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));await p3.waitForTimeout(1500);await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(800);
    }
    // v30：對手的狗熊哆嗦毛（你出拳時他左右亂晃；照實際位置算；晃完會暈；往前撞＝直接撞進去）
    {
      const hum=()=>p3.evaluate(()=>window.__fightRuntime.debugHuman());
      const jab=async id=>{await tp("touchStart",[[640,250,id]]);await p3.waitForTimeout(40);for(let i=1;i<=4;i++){await tp("touchMove",[[640,250-i*20,id]]);await p3.waitForTimeout(16);}await tp("touchEnd",[[640,170,id]]);};
      const push=async id=>{await tp("touchStart",[[150,300,id],[690,300,id+1]]);await p3.waitForTimeout(260);for(let i=1;i<=4;i++){await tp("touchMove",[[150,300-i*22,id],[690,300-i*22,id+1]]);await p3.waitForTimeout(16);}await p3.waitForTimeout(120);await tp("touchEnd",[]);};
      await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightLab.TUNING_INPUT.E_SIDESTEP=1;window.__bearP=1;window.__fightRuntime.debugBearReset();window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(900);
      i0=await nEv();await jab(90);
      const xs=[],ts=[];for(let k=0;k<20;k++){await p3.waitForTimeout(45);const h=await hum();if(h.ebear){xs.push(h.ehx);ts.push(h.etx);}}
      await p3.evaluate(()=>{window.__bearP=0;window.__fightRuntime.debugFreezeEnemy(false,4);});
      let dizzy=false;for(let k=0;k<80&&!dizzy;k++){await p3.waitForTimeout(25);const h=await hum();dizzy=!h.ebear&&h.open;}
      e1=await evs(i0);
      console.log("INFO  v30 enemy bear "+JSON.stringify({ev:e1.map(e=>e.type+(e.who?":"+e.who:"")+(e.name?":"+e.name:"")),head:[Math.min(...xs),Math.max(...xs)],pelvis:Math.max(...ts.map(Math.abs)),n:xs.length,dizzy}));
      check("v30：你出拳時對手會用狗熊哆嗦毛（有招式演出）",e1.some(e=>e.type==='skill'&&e.who==='enemy'&&e.name==='狗熊哆嗦毛')&&e1.some(e=>e.type==='enemy_bear'));
      check("v30：對手晃的時候看得到：頭往左右各移開 0.3 公尺以上，骨盆幾乎不動",xs.length>=6&&Math.max(...xs)>.3&&Math.min(...xs)<-.3&&Math.max(...ts.map(Math.abs))<.12);
      check("v30：對手晃完會暈＝短暫破綻",dizzy&&e1.some(e=>e.type==='enemy_bear_end'));
      await p3.evaluate(()=>{window.__bearP=1;window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugBearReset();window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(1300);
      i0=await nEv();await jab(94);await p3.waitForTimeout(520);const hb=await hum();await push(96);await p3.waitForTimeout(400);e1=await evs(i0);
      console.log("INFO  v30 ram into bear "+JSON.stringify({ebear:hb.ebear,ev:e1.filter(e=>/ram|bear|skill|whiff|hit|block/.test(e.type)).map(e=>e.type+(e.res?":"+e.res:"")+(e.name?":"+e.name:""))}));
      check("v30：對手在亂晃時往前撞＝直接撞進肝臟（他沒有護架）",hb.ebear&&e1.some(e=>e.type==='ram'&&e.res==='liver'));
      await p3.evaluate(()=>{window.__bearP=null;window.__fightLab.TUNING_INPUT.E_SIDESTEP=0;window.__fightRuntime.debugBearReset();window.__fightRuntime.debugFreezeEnemy(false);});await p3.waitForTimeout(1500);
      await p3.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);});await p3.waitForTimeout(600);
    }
    // v26：三戰兩勝＋耐力上限（對手凍結＝一直舉著護架）
    {
      const H=()=>p3.evaluate(()=>window.__fightRuntime.debugHuman());
      const title=()=>p3.evaluate(()=>{const c=document.getElementById("card"),b=document.getElementById("startBtn");return {h:(c.querySelector("h1")||{}).textContent||"",next:!!(b&&b.dataset.next),shown:document.getElementById("overlay").style.display!=="none"};});
      await p3.evaluate(()=>window.__fightRuntime.debugPlace(1.7));await p3.waitForTimeout(300);
      const a=await H();
      for(let k=0;k<6;k++){const x=k%2?640:200,id=k%2?7:6;await tp("touchStart",[[x,250,id]]);await p3.waitForTimeout(40);for(let i=1;i<=4;i++){await tp("touchMove",[[x,250-i*20,id]]);await p3.waitForTimeout(16);}await tp("touchEnd",[[x,170,id]]);await p3.waitForTimeout(420);}
      const b=await H();
      console.log("INFO  v26 stamina "+JSON.stringify({stam0:a.stam,cap0:a.cap,stam:+b.stam.toFixed(1),cap:+b.cap.toFixed(2)}));
      check("v26：出拳會消耗肌耐力（不再幾乎免費）",a.stam===100&&b.stam<=90);
      check("v26：被擋／揮空會扣耐力上限",a.cap===100&&b.cap<99.5&&b.cap>90);
      await p3.evaluate(()=>window.__fightRuntime.debugEndRound(true));await p3.waitForTimeout(2200);
      const c1=await H(),t1=await title();
      check("v26：贏一回合不會結束比賽，出現「第 2 回合」按鈕",c1.ended&&!c1.over&&c1.pw===1&&c1.ew===0&&t1.shown&&t1.next&&/第 1 回合/.test(t1.h));
      await p3.click("#startBtn");await p3.waitForTimeout(700);
      const c2=await H();
      check("v26：下一回合耐力上限延續、血量回滿",!c2.ended&&c2.round===2&&Math.abs(c2.cap-c1.cap)<.01&&Math.abs(c2.stam-c2.cap)<1.5&&c2.hp===100&&c2.ehp===100);
      await p3.evaluate(()=>window.__fightRuntime.debugEndRound(true));await p3.waitForTimeout(2200);
      const c3=await H(),t3=await title();
      check("v26：先贏 2 回合＝比賽勝利",c3.over&&c3.pw===2&&/比賽勝利/.test(t3.h)&&!t3.next);
      await p3.click("#startBtn");await p3.waitForTimeout(700);
      const c4=await H();
      check("v26：重新開始＝新的一場（回合、比數、耐力上限歸零）",!c4.ended&&c4.round===1&&c4.pw===0&&c4.cap===100);
      await p3.evaluate(()=>window.__fightRuntime.debugEndRound(false));await p3.waitForTimeout(2200);await p3.click("#startBtn");await p3.waitForTimeout(700);
      await p3.evaluate(()=>window.__fightRuntime.debugEndRound(true));await p3.waitForTimeout(2200);await p3.click("#startBtn");await p3.waitForTimeout(700);
      const c5=await H();
      check("v26：1：1 會打第 3 回合",!c5.ended&&c5.round===3&&c5.pw===1&&c5.ew===1);
      await p3.evaluate(()=>window.__fightRuntime.debugEndRound(false));await p3.waitForTimeout(2200);
      const c6=await H(),t6=await title();
      check("v26：第 3 回合輸＝比賽落敗",c6.over&&c6.ew===2&&/比賽落敗/.test(t6.h));
    }
    await p3.close();
  }
  check("沒有頁面錯誤",errors.length===0);
}catch(e){check("模擬執行: "+e.message,false);}
await browser.close();server.close();
process.exit(failed?1:0);
