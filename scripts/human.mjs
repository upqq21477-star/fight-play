// 真人模擬評測（Human-model playtest）
// 用「有誤差的人」而不是「精準的機器人」去操作：反應時間、兩手不同步、滑動距離與方向不準、放開晚、手抖、握姿漂移。
// 量的是：人想做的動作，遊戲有沒有認成那個動作；教學課過不過得去；對打贏不贏得了。
// 用法：node scripts/human.mjs <novice|average|skilled> <gestures|gyro|lessons|match> [次數] [選項]
// 這是模型，不是真人：誤差參數是依一般動作控制常識設的（見 PROFILES），只能找出「容錯太窄」的設計，不能取代真機試玩。
import http from "node:http";import { readFile, stat } from "node:fs/promises";import path from "node:path";import { fileURLToPath } from "node:url";import { chromium } from "playwright";
const ROOT=process.env.FIGHT_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");// FIGHT_ROOT：拿別的版本來對照
const WHO=process.argv[2]||"average",SUITE=process.argv[3]||"gestures",N=Number(process.argv[4]||20),OPT=process.argv[5]||"";
const W=844,H=390,MM=1/0.159;
const PROFILES={
  // rt=[中位數毫秒, 對數標準差]；其餘 [平均, 標準差]
  novice: {name:"新手",rt:[420,.28],read:900,async:45,flickAmp:[11,3.5],flickDur:[190,50],liftDelay:[35,45],dirErr:14,swipeAmp:[13,4],swipeDur:[260,60],wrongDir:.12,tilt:[21,5],tiltDur:[200,45],slowTilt:[13,4],slowDur:[750,150],tiltHold:[600,200],duckTilt:[19,4],wander:2.2,timing:.14,posNoise:4,between:[260,80],tremor:.25},
  average:{name:"普通",rt:[330,.22],read:600,async:30,flickAmp:[13,3],flickDur:[150,35],liftDelay:[10,30],dirErr:10,swipeAmp:[15,3.5],swipeDur:[220,45],wrongDir:.05,tilt:[23,5],tiltDur:[160,35],slowTilt:[16,3.5],slowDur:[700,130],tiltHold:[450,150],duckTilt:[22,4],wander:1.6,timing:.10,posNoise:3,between:[200,60],tremor:.18},
  skilled:{name:"熟練",rt:[260,.18],read:400,async:18,flickAmp:[15,3],flickDur:[120,25],liftDelay:[-15,20],dirErr:7,swipeAmp:[17,3],swipeDur:[180,30],wrongDir:.02,tilt:[25,4],tiltDur:[130,25],slowTilt:[18,3],slowDur:[650,110],tiltHold:[350,100],duckTilt:[25,4],wander:1.2,timing:.06,posNoise:2,between:[150,40],tremor:.12}
};
const P=PROFILES[WHO];if(!P){console.error("unknown profile");process.exit(2);}
let seed=(Number(process.env.SEED)||12345)^(WHO.length*7919)^(SUITE.length*104729);
const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
const gauss=()=>{let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
const nv=([m,s],lo=-1e9,hi=1e9)=>Math.min(hi,Math.max(lo,m+s*gauss()));
const rt=()=>P.rt[0]*Math.exp(P.rt[1]*gauss());
const sleep=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
const mj=t=>t<=0?0:t>=1?1:t*t*t*(10-15*t+6*t*t);

const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8"};
const server=http.createServer(async(req,res)=>{try{const pn=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);const t=path.resolve(ROOT,"."+pn);const info=await stat(t),f=info.isDirectory()?path.join(t,"index.html"):t;res.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});res.end(await readFile(f));}catch{res.writeHead(404).end("nf");}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});

async function session(diff,settings){
  const ctx=await browser.newContext({viewport:{width:W,height:H},hasTouch:true,isMobile:true,deviceScaleFactor:1});
  const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{window.__buzz=[];navigator.vibrate=function(p){window.__buzz.push(p);return true;};});
  if(settings)await page.addInitScript(v=>{try{localStorage.setItem("fight.settings.v1",v);}catch(e){}},JSON.stringify(settings));
  if(process.env.THREE_LOCAL_DIR)await page.route("https://cdn.jsdelivr.net/npm/three@0.180.0/**",r=>{const u=new URL(r.request().url());r.fulfill({path:path.join(process.env.THREE_LOCAL_DIR,u.pathname.replace("/npm/three@0.180.0","")),contentType:"application/javascript"});});
  await page.goto("http://127.0.0.1:"+server.address().port+"/index.html?runtime-simulation=1&diff="+diff+(process.env.OPP?"&opp="+process.env.OPP:""));
  await page.waitForFunction(()=>!!window.__fightRuntime,null,{timeout:30000});
  const cdp=await ctx.newCDPSession(page);
  // ---- 手指 ----
  const down=new Map();let edgeExits=0;
  const pt=(id,p)=>({x:p.x,y:p.y,id,radiusX:6,radiusY:6,force:.5});
  const pts=()=>[...down].map(([id,p])=>pt(id,p));
  const HOME={L:{x:W*.17,y:H*.72},R:{x:W*.83,y:H*.72}},FID={L:1,R:2};let gen=10;
  const hand={L:null,R:null};// 目前這隻手用的觸控 id
  async function press(h){if(hand[h]!=null)return;const id=gen++;hand[h]=id;down.set(id,{x:HOME[h].x+gauss()*P.posNoise*MM*.5,y:HOME[h].y+gauss()*P.posNoise*MM*.5});await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:pts()});}
  async function lift(h){const id=hand[h];if(id==null)return;const p=down.get(id);down.delete(id);hand[h]=null;await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[pt(id,p)]});}
  async function liftAll(){await lift("L");await lift("R");}
  // tracks: [{h,dx,dy(毫米),t0,dur,liftAt,curv}]；同一個迴圈裡同時動，約 60Hz
  async function animate(tracks,total){
    for(const tr of tracks){const p=down.get(hand[tr.h]);tr.x0=p.x;tr.y0=p.y;tr.id=hand[tr.h];tr.len=Math.hypot(tr.dx,tr.dy)||1;}
    const T0=performance.now();
    for(;;){
      const t=performance.now()-T0;const lifts=[];
      for(const tr of tracks){
        if(tr.lifted)continue;
        const k=mj((t-tr.t0)/tr.dur),c=(tr.curv||0)*Math.sin(Math.PI*k)*tr.len;
        const nx=-tr.dy/tr.len,ny=tr.dx/tr.len;
        down.set(tr.id,{x:tr.x0+(tr.dx*k+nx*c+gauss()*P.tremor)*MM,y:tr.y0+(tr.dy*k+ny*c+gauss()*P.tremor)*MM});
        const q=down.get(tr.id);
        if((tr.liftAt!=null&&t>=tr.liftAt)||q.y>H-1||q.y<1||q.x<1||q.x>W-1){if(tr.liftAt==null||t<tr.liftAt)edgeExits++;lifts.push(tr);}
      }
      if(down.size)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:pts()});
      for(const tr of lifts){tr.lifted=true;await lift(tr.h);}
      if(t>=total)break;
      await sleep(11);
    }
  }
  const inward=h=>h==="L"?1:-1;
  // 甩出去放開。theta：0＝正上方，90＝往畫面中間。拇指往上甩會自然往內偏一點（繞著拇指根部畫弧）
  async function flick(h,theta){
    await press(h);
    page.evaluate(a=>{if(window.__hand)window.__hand.jolt(a);},gauss()*2.5).catch(()=>{});
    const amp=nv(P.flickAmp,4,26),dur=nv(P.flickDur,70,400),th=(theta+8+gauss()*P.dirErr)*Math.PI/180;
    const dx=inward(h)*Math.sin(th)*amp,dy=-Math.cos(th)*amp;
    const liftAt=Math.max(dur*.55,dur+nv(P.liftDelay));
    await animate([{h,dx,dy,t0:0,dur,liftAt,curv:gauss()*.06}],liftAt+5);
    return {amp:+amp.toFixed(1),dur:Math.round(dur),lift:Math.round(liftAt-dur)};
  }
  // v28：快甩（五連鞭起手用）：幅度小、時間短
  async function fastFlick(h){await press(h);const amp=nv([11,2],7,16),dur=nv([75,15],50,120);await animate([{h,dx:inward(h)*amp*.15,dy:-amp,t0:0,dur,liftAt:dur+8,curv:0}],dur+12);}
  // 兩指同步滑（不放開）。ux,uy：方向（畫面座標，右＝+x，下＝+y）
  async function swipe2(ux,uy){
    await press("L");await press("R");
    const off=gauss()*P.async,tracks=[];let total=0;
    for(const h of ["L","R"]){
      const amp=nv(P.swipeAmp,5,28),dur=nv(P.swipeDur,90,500),e=gauss()*P.dirErr*Math.PI/180,c=Math.cos(e),s=Math.sin(e);
      const t0=h==="L"?Math.max(0,off):Math.max(0,-off);
      tracks.push({h,dx:(ux*c-uy*s)*amp,dy:(ux*s+uy*c)*amp,t0,dur,curv:gauss()*.05});total=Math.max(total,t0+dur);
    }
    await animate(tracks,total+20);
    return {async:Math.round(off),amp:tracks.map(t=>+Math.hypot(t.dx,t.dy).toFixed(1)),dur:tracks.map(t=>Math.round(t.dur))};
  }
  // 拇指慢慢回到原位（人會自然把手指挪回舒服的位置）
  async function rehome(ms){
    const tracks=[];for(const h of ["L","R"]){if(hand[h]==null)continue;const p=down.get(hand[h]);tracks.push({h,dx:(HOME[h].x-p.x)/MM,dy:(HOME[h].y-p.y)/MM,t0:0,dur:ms});}
    if(tracks.length)await animate(tracks,ms+10);
  }
  async function rehome1(h,ms){if(hand[h]==null)return;const p=down.get(hand[h]);await animate([{h,dx:(HOME[h].x-p.x)/MM,dy:(HOME[h].y-p.y)/MM,t0:0,dur:ms}],ms+10);}
  async function dragLow(h){await press(h);const d=nv([9.5,2.5],5,18);await animate([{h,dx:gauss()*1.5,dy:d,t0:0,dur:nv([320,60],180,600)}],340);return d;}
  // ---- 手機姿態（陀螺儀）：頁面內 60Hz 持續送 deviceorientation，含握姿晃動 ----
  async function gyroOn(){
    await page.evaluate(()=>{for(const C of [window.DeviceMotionEvent,window.DeviceOrientationEvent])if(C)C.requestPermission=async()=>"granted";});
    await page.evaluate(async(wander)=>{
      const g=await import("/src/systems/sys-01-input/gyro-head.js");const D=Math.PI/180,qN=g.quatFromDeviceOrientation(0,70,0);
      const mj=t=>t<=0?0:t>=1?1:t*t*t*(10-15*t+6*t*t);const gs=()=>{let u=0,v=0;while(!u)u=Math.random();while(!v)v=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
      const hd=window.__hand={roll:0,pitch:0,wr:0,wp:0,wander,bias:0,traj:null,jt:0,ja:0,jolt(a){hd.jt=performance.now();hd.ja=a;},
        tilt(r,p,dur){hd.traj={t0:performance.now(),dur,r0:hd.roll,p0:hd.pitch,r1:r,p1:p};}};
      setInterval(()=>{
        const now=performance.now(),tr=hd.traj;
        if(tr){const k=mj((now-tr.t0)/tr.dur);hd.roll=tr.r0+(tr.r1-tr.r0)*k;hd.pitch=tr.p0+(tr.p1-tr.p0)*k;if(k>=1)hd.traj=null;}
        hd.wr+=-hd.wr*.04+gs()*hd.wander*.28;hd.wp+=-hd.wp*.04+gs()*hd.wander*.28;// 緩慢晃動（OU 過程，穩態標準差≈wander）
        const eff=window.__fightRuntime.debugGyroEff(),a=-eff*D;
        const ju=(now-hd.jt)/230,jj=ju>=0&&ju<1?hd.ja*Math.sin(Math.PI*ju):0;let q=g.quatMul(qN,g.quatFromAxisAngle(0,0,1,-(hd.roll+hd.bias+hd.wr+jj)*D));q=g.quatMul(q,g.quatFromAxisAngle(Math.cos(a),Math.sin(a),0,-(hd.pitch+hd.wp)*D));
        const o=g.deviceOrientationFromQuat(q);window.dispatchEvent(new DeviceOrientationEvent("deviceorientation",{alpha:o.alpha,beta:o.beta,gamma:o.gamma}));
      },16);
    },0);// 校正時先不晃（人會照指示拿穩）
    await page.click("#gyroMenuBtn");await sleep(1500);
    await page.evaluate(()=>window.__hand.tilt(11,0,300));await sleep(500);await page.evaluate(()=>window.__hand.tilt(0,0,300));await sleep(500);
    await page.click("#gyroCalDone").catch(()=>{});await sleep(150);
    await page.evaluate(w=>{window.__hand.wander=w;},P.wander);
  }
  const tiltTo=(r,p,dur)=>page.evaluate(([r,p,dur])=>window.__hand.tilt(r,p,dur),[r,p,dur]);
  async function gyroSlip(dir){const a=nv(P.tilt,5,35),dur=nv(P.tiltDur,90,700);await tiltTo(dir*a,0,dur);await sleep(dur+nv(P.tiltHold,100,1500));const back=nv([420,80],200,800);await tiltTo(gauss()*1.5,0,back);await sleep(back);return {deg:+a.toFixed(1),dur:Math.round(dur)};}
  async function gyroDuck(){const a=nv(P.duckTilt,8,40),dur=nv(P.tiltDur,90,700)*.9;await tiltTo(gauss()*2,a,dur);await sleep(dur+nv(P.tiltHold,100,1500));const back=nv([420,80],200,800);await tiltTo(gauss()*1.5,0,back);await sleep(back);return {deg:+a.toFixed(1),dur:Math.round(dur),rate:Math.round(a/dur*1000)};}
  const animate1=(h,dx,dy,dur)=>animate([{h,dx,dy,t0:0,dur}],dur+10);
  const animate2=(dx,dy,dur)=>animate(["L","R"].filter(x=>hand[x]!=null).map(x=>({h:x,dx,dy,t0:0,dur})),dur+10);
  const st=()=>page.evaluate(()=>window.__fightRuntime.debugHuman());
  const events=i=>page.evaluate(i=>window.__fightRuntime.debugEvents(i),i);
  const pos=()=>page.evaluate(()=>{const s=window.__fightRuntime.snapshot();return {x:s.player.x,z:s.player.z,movers:s.input.movers};});
  const fps=()=>page.evaluate(()=>JSON.parse(window.__fightLab.logPayload()).device.fps);
  return {ctx,page,cdp,errors,press,lift,liftAll,animate1,animate2,edge:()=>edgeExits,flick,fastFlick,swipe2,rehome,dragLow,gyroOn,gyroSlip,gyroDuck,tiltTo,st,events,fps,hand,pos,animate,rehome1};
}
const out={who:P.name,suite:SUITE};
const pct=(a,b)=>b?Math.round(100*a/b):0;

// ===== 一、手勢辨識率：人想做 X，遊戲認成什麼 =====
async function suiteGestures(gyro){
  const S=await session("easy");
  if(gyro)await S.gyroOn();
  await S.page.click("#startBtn");await sleep(700);
  await S.page.evaluate(()=>{window.__fightRuntime.debugFreezeEnemy(true);window.__fightRuntime.debugPlace(1.7);});
  const res={};
  const classify=ev=>{const a=[];for(const e of ev){if(e.type==="punch")a.push(e.kind+":"+e.hand);else if(e.type==="slip")a.push("slip:"+(e.dir>0?"R":"L")+":"+e.src);else if(e.type==="duck")a.push("duck:"+(e.src||"thumb"));else if(e.type==="release_no_punch")a.push("nopunch"+(e.why?":"+e.why:"")+"("+e.mm+")");else if(e.type==="move_enter")a.push("move");else if(e.type==="step")a.push("step");}return a;};
  let afterThumbDodge=false;
  async function trial(name,want,fn){
    if(process.env.ONLY&&!new RegExp(process.env.ONLY).test(name))return;
    const r=res[name]=res[name]||{n:0,ok:0,wrong:0,none:0,extra:0,fails:{}};
    if(afterThumbDodge){afterThumbDodge=false;await S.liftAll();await sleep(200);}// FS-12 規則 6：拇指閃身／下潛後要放開重按才能再出拳
    if(/^拇指/.test(name))afterThumbDodge=true;
    await S.press("L");await S.press("R");await S.rehome(200);await sleep(450+rnd()*250);
    await S.page.evaluate(()=>window.__fightRuntime.debugKeep());
    const i0=(await S.st()).nEv;const info=await fn();await sleep(650);
    const got=classify(await S.events(i0));
    const hit=got.filter(g=>want(g)).length,other=got.filter(g=>!want(g)&&!g.startsWith("nopunch")).length;
    r.n++;
    if(hit>=1&&other===0)r.ok++;else if(hit>=1){r.ok++;r.extra++;}else if(other>0)r.wrong++;else r.none++;
    if(!(hit>=1&&other===0)){const k=got.join("+")||"(沒反應)";r.fails[k]=(r.fails[k]||0)+1;}
    if(process.env.HDEBUG)console.error((hit>=1&&other===0?"OK   ":"FAIL ")+name+" "+JSON.stringify(info)+" => "+got.join("+"));
    await S.rehome(250);await sleep(nv(P.between,60,900));
    return info;
  }
  if(!gyro){
    for(let i=0;i<N;i++){
      const h=i%2?"L":"R";
      await trial("直拳（往上甩放開）",g=>g==="jab:"+h,()=>S.flick(h,0));
      await trial("勾拳（往中間甩放開）",g=>g==="hook:"+h,()=>S.flick(h,90));
      await trial("上勾拳（先放低再往上甩）",g=>g==="upper:"+h,async()=>{await S.dragLow(h);await sleep(nv([260,80],80,700));return S.flick(h,0);});
      const d=i%2?1:-1;
      await trial("拇指閃身（兩指同步橫滑）",g=>g==="slip:"+(d>0?"R":"L")+":thumb",async()=>{const x=await S.swipe2(d,0);await sleep(nv([300,100],80,900));return x;});
      await trial("拇指下潛（兩指同步下滑）",g=>g.startsWith("duck"),async()=>{await S.animate2(0,-H*.10/MM,400);await sleep(500);const x=await S.swipe2(0,1);await sleep(nv([300,100],80,900));return x;});
      await trial("放開拇指（不想出拳）",g=>false,async()=>{await S.lift(h);});
      await trial("挪一下拳套再放開（不想出拳）",g=>false,async()=>{const a=rnd()*Math.PI*2,d=nv([8,2],4,14);await S.press(h);await S.animate1(h,Math.cos(a)*d,-Math.abs(Math.sin(a))*d,nv([380,80],220,700));await sleep(nv([260,120],90,900));await S.lift(h);});
    }
    for(const k of ["放開拇指（不想出拳）","挪一下拳套再放開（不想出拳）"]){const r=res[k];if(!r)continue;r.ok=r.none;r.none=0;}// 這一項「沒反應」才是對的
    // ---- v21 走路：兩指一起往同方向慢慢拖 ----
    if(!process.env.ONLY||/走/.test(process.env.ONLY)){
      const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),add=(k,ok,note)=>{const r=res[k]=res[k]||{n:0,ok:0,wrong:0,none:0,extra:0,fails:{}};r.n++;if(ok)r.ok++;else{r.none++;r.fails[note]=(r.fails[note]||0)+1;}};
      const ready=async(d)=>{await S.liftAll();await sleep(250);await S.page.evaluate(d=>{window.__fightRuntime.debugKeep();window.__fightRuntime.debugPlace(d,true);},d);await S.press("L");await S.press("R");await sleep(350+rnd()*200);};
      // 兩指各自有距離、時間、方向誤差，也不會同時起步
      const drag2=async(ux,uy)=>{const off=gauss()*P.async,tracks=[];let total=0;
        for(const h of ["L","R"]){const amp=nv([7,1.5],4.5,11),dur=nv([420,90],250,800),e=gauss()*P.dirErr*Math.PI/180,c=Math.cos(e),sn=Math.sin(e),t0=h==="L"?Math.max(0,off):Math.max(0,-off);
          tracks.push({h,dx:(ux*c-uy*sn)*amp,dy:(ux*sn+uy*c)*amp,t0,dur});total=Math.max(total,t0+dur);}
        await S.animate(tracks,total+20);};
      const DIRS=[["往上拖＝前進",0,-1,2.6],["往下拖＝後退",0,1,1.4],["往左拖＝往左",-1,0,2.2],["往右拖＝往右",1,0,2.2]];
      for(let i=0;i<N;i++){
        const [nm,ux,uy,d0]=DIRS[i%4];
        await ready(d0);const i0=(await S.st()).nEv,a=await S.pos();
        await drag2(ux,uy);await sleep(700);const b=await S.pos();
        const bad=classify(await S.events(i0)).filter(g=>!g.startsWith("nopunch"));
        if(process.env.HDEBUG)console.error("WALK "+nm+" "+JSON.stringify({a,b,ev:(await S.events(i0)).map(e=>e.type+(e.src?":"+e.src:""))}));
        add("兩指同向慢拖＝走路（"+nm+"）",dist(a,b)>.12&&bad.length===0,bad.join("+")||("只走 "+dist(a,b).toFixed(2)+" 公尺"));
        // 拖回原位：要停
        await S.rehome(nv([380,80],220,700));await sleep(200);const c=await S.pos();await sleep(500);const d=await S.pos();
        add("拖回原位＝停下來",dist(c,d)<.03,"還在走 "+dist(c,d).toFixed(2)+" 公尺");
        // 單指拖高低護架：不該走
        await ready(2.0);const h=i%2?"L":"R",e0=await S.pos();
        await S.animate1(h,gauss()*1.2,(i%4<2?-1:1)*nv([8,2],5,13),nv([380,80],220,700));await sleep(600);const e1=await S.pos();
        add("單指拖高低護架（不該走）",dist(e0,e1)<.03,"走了 "+dist(e0,e1).toFixed(2)+" 公尺");
        // v25：一指滑到下方中間停住＝鎖定成搖桿；另一手護架。推了會走；滑出小框也不解除；另一手甩＝照常出拳；放開才解除
        await ready(2.4);const f0=await S.pos();
        const mh=i%2?"R":"L",oh=mh==="L"?"R":"L",CX=((mh==="L"?W*.5-W*.08-W*.17:W*.5+W*.08-W*.83))/MM,DY=(H*.88-H*.72)/MM;
        await S.animate([{h:mh,dx:CX+gauss(),dy:DY+gauss()*.6,t0:0,dur:nv([420,80],260,700)}],760);
        await sleep(Math.max(260,rt()*.6));// 滑進去會自然停一下再推
        const fl=await S.pos();
        await S.animate1(mh,(i%4<2?1:-1)*nv([7,1.5],4,10),0,nv([300,60],180,500));await sleep(600);const f1=await S.pos();
        add("一指滑到下方中間停住＝鎖定成搖桿，推了會走",fl.movers===mh&&f1.movers===mh&&dist(f0,f1)>.12,"鎖定="+fl.movers+" 走 "+dist(f0,f1).toFixed(2));
        await S.animate1(mh,0,-nv([14,2],9,18),nv([300,60],180,500));await sleep(250);const f2=await S.pos();
        add("滑出小框不解除（放開才解除）",f2.movers===mh,"movers="+f2.movers);
        const j1=(await S.st()).nEv;await S.flick(oh,0);await sleep(600);const got=classify(await S.events(j1)),f3=await S.pos();
        add("鎖定移動中，另一隻手甩＝照常出拳",got.some(g=>new RegExp("^(jab|hook|upper):"+oh+"$").test(g))&&f3.movers===mh,got.join("+")||"(沒反應)");
        const j2=(await S.st()).nEv;await S.lift(mh);await sleep(350);const f4=await S.pos(),rel=classify(await S.events(j2)).filter(g=>!g.startsWith("nopunch"));
        add("放開搖桿那根拇指＝解除、不出拳",f4.movers===""&&rel.length===0,"movers="+f4.movers+" "+rel.join("+"));
      }
      // 兩指只是按著 20 秒（手自然晃）：不該走
      await ready(2.0);const h0=await S.pos();await sleep(20000);const h1=await S.pos();
      res["兩指按著不動 20 秒（位移，公分）"]={n:1,driftCm:Math.round(dist(h0,h1)*100)};
    }
  }else{
    for(let i=0;i<N;i++){
      const d=i%2?1:-1,h=i%2?"L":"R";
      await trial("歪手機閃身",g=>g==="slip:"+(d>0?"R":"L")+":gyro",()=>S.gyroSlip(d));
      await trial("手機往前倒下潛",g=>g==="duck:gyro",()=>S.gyroDuck());
      await trial("直拳（陀螺儀開著）",g=>g==="jab:"+h,()=>S.flick(h,0));
    }
    // 只是拿著不動 20 秒（手自然晃）：不該閃身
    {const i0=(await S.st()).nEv;await S.press("L");await S.press("R");await sleep(20000);const got=classify(await S.events(i0)).filter(g=>/slip|duck/.test(g));res["拿著不動 20 秒（誤觸發次數）"]={n:1,falseTriggers:got.length,what:got.slice(0,6)};}
    // v27：慢慢歪手機（一般的側身）不該觸發閃身步
    {let fp=0;const M=Math.max(6,N);for(let i=0;i<M;i++){const d=i%2?1:-1,i0=(await S.st()).nEv,a=nv(P.slowTilt,5,30),dur=nv(P.slowDur,350,1200);await S.tiltTo(d*a,0,dur);await sleep(dur+500);await S.tiltTo(0,0,600);await sleep(800);
      if(classify(await S.events(i0)).some(g=>/slip/.test(g)))fp++;}
     res["慢慢歪手機（不該閃身；誤觸發次數）"]={n:M,falseTriggers:fp};}
    // 玩一陣子後握姿慢慢歪掉 8 度（人不會一直維持校正時的角度）：之後往兩邊閃還靈不靈
    {await S.page.evaluate(()=>{const h=window.__hand;const t0=performance.now();const id=setInterval(()=>{const k=Math.min(1,(performance.now()-t0)/3000);h.bias=8*k;if(k>=1)clearInterval(id);},50);});
     const i0=(await S.st()).nEv;await sleep(4000);const drift=classify(await S.events(i0)).filter(g=>/slip|duck/.test(g));
     const lat=(await S.st()).lat;
     for(let i=0;i<Math.max(6,N>>1);i++){const d=i%2?1:-1;await trial("握姿歪掉 8° 後：歪手機閃身"+(d>0?"（往歪的那邊）":"（往另一邊）"),g=>g==="slip:"+(d>0?"R":"L")+":gyro",()=>S.gyroSlip(d));}
     res["握姿慢慢歪掉 8°（過程誤觸發／之後頭偏離）"]={n:1,falseTriggers:drift.length,headOffsetCm:Math.round(lat*100)};}
  }
  out.fps=await S.fps();out.errors=S.errors.slice(0,3);out.edgeExits=S.edge();out.gestures=res;await S.ctx.close();
}

// ===== 二、教學課：照畫面指示做，過不過得去 =====
async function runLesson(id,gyro,maxMs){
  const S=await session("easy");if(gyro)await S.gyroOn();
  await S.page.evaluate(()=>{document.getElementById("overlay").style.display="flex";window.__fightLab.startTutorial();});await sleep(400);
  await S.page.evaluate(id=>window.__fightLab.selectLabItem(id),id);await sleep(500+P.read);
  const i0=(await S.st()).nEv,T0=Date.now();let lastAttackT=-1,plan=null,first=true,passed=false,tries=0,wrongDir=0;
  await S.press("L");await S.press("R");
  const dodge=async(need,dir)=>{
    tries++;let d=dir;if(need==="slip"&&rnd()<P.wrongDir){d=-dir;wrongDir++;}
    if(gyro){if(need==="slip")await S.gyroSlip(d);else await S.gyroDuck();}
    else{await S.press("L");await S.press("R");if(need==="slip")await S.swipe2(d,0);else{await S.animate2(0,-H*.10/MM,300);await sleep(250);await S.swipe2(0,1);}}
  };
  const punch=async()=>{const h=rnd()<.5?"L":"R";await S.flick(h,0);await sleep(nv(P.between,60,900)*.6);await S.press(h);};
  while(Date.now()-T0<maxMs){
    const s=await S.st();
    if(s.lesson!==id){passed=true;break;}
    const need=id==="duck"?"duck":id==="counter"?(s.kind==="hook"?"duck":"slip"):"slip",dir=-Math.sign(s.side||1);
    if(id==="walk"||id==="inner"){
      // 照畫面寫的做：兩指一起拖著走（左右輪流，才不會撞到他或退到擂台邊）；「走近再打」那課走完甩一拳
      tries++;const d=tries%2?1:-1,amp=nv([7,1.5],4.5,11);
      await S.press("L");await S.press("R");await sleep(first?P.read:rt());first=false;
      await S.animate2(d*amp,gauss(),nv([420,90],250,800));await sleep(id==="walk"?1400:700);
      if(id==="inner"){await S.flick("R",0);await sleep(nv(P.between,60,900));}
      await S.rehome(nv([380,80],220,700));await sleep(250);continue;
    }
    if(id==="combo"){// 組合拳課：對手不擋，左、右、左輪流甩（每拳隔約 0.33 秒；新手會有幾次甩太急）
      await S.press("L");await S.press("R");await sleep(rt()*.5);
      for(const h of ["L","R","L"]){await S.flick(h,0);await sleep(nv([330,70],170,560));await S.press(h);}
      await sleep(800);continue;
    }
    if(id==="break"){// 破防：連打他的護架，他出拳時按著擋
      await S.press("L");await S.press("R");
      if(s.es!=="windup"&&s.es!=="active"){const h=tries++%2?"L":"R";await S.flick(h,0);await sleep(nv(P.between,60,900)*.5);await S.press(h);}
      await sleep(16);continue;
    }
    if(s.hold){// 停格：畫面寫著要做什麼，讀完再做
      await sleep(rt()+(first?P.read:P.read*.3));first=false;await dodge(s.hold.need,s.hold.dir);
      if(id==="counter"){await sleep(rt()*.6);await punch();}
      if(!gyro){await sleep(nv([350,120],100,1200));await S.rehome(nv([450,100],250,900));}
      plan=null;lastAttackT=s.t;await sleep(30);continue;
    }
    if(s.es==="windup"&&!s.feint&&!s.resolved){
      if(!plan||plan.key!==Math.round((s.t+s.et)*20)){plan={key:Math.round((s.t+s.et)*20),seen:Date.now(),rt:rt(),at:Math.max(.06,.30+gauss()*P.timing),done:false,slowSeen:0};}
      if(s.slow&&!plan.slowSeen)plan.slowSeen=Date.now();
      const ready=Date.now()>=plan.seen+plan.rt;
      const go=!plan.done&&ready&&((plan.slowSeen&&Date.now()>=plan.slowSeen+plan.rt*.8)||s.et<=plan.at);
      if(go){plan.done=true;await dodge(need,dir);
        if(id==="counter"){await sleep(rt()*.6);await punch();}
        if(!gyro){await sleep(nv([350,120],100,1200));await S.rehome(nv([450,100],250,900));}}
    }
    await sleep(14);
  }
  const ev=await S.events(i0),c=t=>ev.filter(e=>e.type===t).length;
  if(process.env.HDEBUG)console.error(id+(gyro?":gyro ":":thumb ")+ev.filter(e=>!/parry_window|tut_|enemy_attack|body_power/.test(e.type)).map(e=>e.type+(e.kind?":"+e.kind:"")+(e.mm?"("+e.mm+")":"")+(e.why?":"+e.why:"")).join(" "));
  const r={passed,sec:Math.round((Date.now()-T0)/100)/10,attacks:c("enemy_attack"),tries,recognized:ev.filter(e=>e.type==="slip"||e.type==="duck").length,evaded:c("evaded"),hit:c("hit_taken"),blocked:c("blocked")+c("arm_block"),wrongDir,holdsOk:ev.filter(e=>e.type==="tut_hold_done"&&e.ok).length,holdsBad:ev.filter(e=>e.type==="tut_hold_done"&&!e.ok).length,fps:await S.fps(),errors:S.errors.slice(0,2)};
  await S.ctx.close();return r;
}
async function suiteLessons(){
  const list=(OPT||"slip:thumb,slip:gyro,duck:thumb,duck:gyro,counter:gyro,combo:thumb,break:thumb,walk:thumb,inner:thumb").split(",");out.lessons={};
  for(const item of list){const [id,mode]=item.split(":");const runs=[];for(let k=0;k<N;k++)runs.push(await runLesson(id,mode==="gyro",75000));
    out.lessons[item]={pass:runs.filter(r=>r.passed).length+"/"+runs.length,runs};}
}

// ===== 三、對打：擋下 → 看到破綻 → 反擊（有反應時間與失誤） =====
async function suiteMatch(){
  out.matches=[];const strat=process.env.STRAT||"dodge";out.strategy=strat;
  for(const diff of (OPT||"easy,normal").split(","))for(let k=0;k<N;k++){
    const S=await session(diff);if(strat==="dodge")await S.gyroOn();
    if(process.env.SIDESTEP!=="0")await S.page.evaluate(()=>{window.__fightLab.TUNING_INPUT.E_SIDESTEP=1;});await S.page.click("#startBtn");await sleep(600);const T0=Date.now();let lastOpen=false,plan=null,dodges=0,mashN=0;const useSkill=process.env.SKILL!=="0",useBear=+(process.env.BEAR||0),useRam=process.env.RAM==="1",poke=process.env.POKE==="1",eRam=process.env.ERAM==="1";let nextPoke=0;   // v30：POKE=1 對手舉著護架時也會試探出拳（真人常這樣）；ERAM=1 看到對手亂晃就往前撞
    await S.press("L");await S.press("R");
    const combo=async()=>{const n=2+(rnd()<.75?1:0)+(rnd()<.35?1:0);let h=rnd()<.5?"L":"R";
      for(let j=0;j<n;j++){const s2=await S.st();if(!s2.open&&j>0)break;await S.flick(h,0);await sleep(nv(P.between,60,900)*.5);h=h==="L"?"R":"L";}
      await S.press("L");await S.press("R");};
    // v28：氣滿＋對手有破綻 → 左右手快甩五下（閃電五連鞭）→ 破防後接組合拳
    const whip=async()=>{let h=rnd()<.5?"L":"R";for(let j=0;j<5;j++){await S.fastFlick(h);await sleep(nv([30,12],10,70));h=h==="L"?"R":"L";}
      const t1=Date.now();while(Date.now()-t1<1600){const s2=await S.st();if(!s2.whip&&s2.open){await sleep(rt()*.5);await combo();break;}await sleep(16);}
      await S.press("L");await S.press("R");};
    const strike=async s2=>{if(useRam){await S.swipe2(0,-1);await sleep(60);}if(useSkill&&s2.ki>=100)await whip();else await combo();};
    for(;;){
      const s=await S.st();if(Date.now()-T0>330000)break;
      if(s.ended){if(s.over)break;
        // v26：回合結束 → 等卡片出來 → 按「下一回合」→ 兩指重新按上
        await S.liftAll();await sleep(2100);await S.page.click("#startBtn");await sleep(700);lastOpen=false;plan=null;await S.press("L");await S.press("R");continue;}
      if(s.kd){lastOpen=false;plan=null;await sleep(120);continue;}
      if(strat==="mash"){// 亂打：不看對手，左右手輪流一直甩（對照組：應該贏不了節制的打法）
        const h=mashN++%2?"L":"R";await S.press(h);await sleep(40);await S.flick(h,0);await sleep(nv([170,40],90,320));continue;
      }
      await S.press("L");await S.press("R");
      if(strat==="dodge"&&s.es==="windup"&&!s.resolved){
        // 看到起手 → 反應時間 → 歪手機（假動作人分不出來，照樣會閃）；勾拳往下躲，其他往出拳手的另一邊閃
        const key=Math.round((s.t+s.et)*20);
        if(!plan||plan.key!==key)plan={key,seen:Date.now(),rt:rt(),at:Math.max(.06,.30+gauss()*P.timing),done:false};
        if(!plan.done&&Date.now()>=plan.seen+plan.rt&&s.et<=plan.at){
          plan.done=true;dodges++;
          const duck=s.kind==="hook",dur=nv(P.tiltDur,90,700);let d=-Math.sign(s.side||1);if(!duck&&rnd()<P.wrongDir)d=-d;
          if(useBear&&!duck&&s.stam>30){// v28：狗熊哆嗦毛：不看方向，連續左右急翻三下
            // BEAR=1：亂晃（不看對手出哪一手，一直搖）；2：看對手出手，最後停在閃身步會閃的那一邊；3：最後停在另一邊（對照）
            const a=nv(P.tilt,12,35),q=Math.min(dur,170),e=useBear===3?-d:d,seq=useBear===1?(rnd()<.5?[1,-1,1,-1,1,-1]:[-1,1,-1,1,-1,1]):[e,-e,e];
            for(const sg of seq){await S.tiltTo(sg*a,0,q);await sleep(q+15);}if(useBear!==1)await sleep(250);
          }else{
          if(duck)await S.tiltTo(gauss()*2,nv(P.duckTilt,8,40),dur*.9);else await S.tiltTo(d*nv(P.tilt,5,35),0,dur);
          await sleep(dur);}
          // 身體還歪著，拇指就可以出拳：等破綻出現（最多 0.7 秒）
          const t1=Date.now();let hit=false;
          while(Date.now()-t1<(useBear?1300:700)){const s2=await S.st();if(s2.open&&!s2.bear){await sleep(rt()*.5);await strike(s2);hit=true;break;}await sleep(16);}
          const back=nv([420,80],200,800);await S.tiltTo(gauss()*1.5,0,back);await sleep(back);
          lastOpen=true;continue;
        }
      }
      if(eRam&&s.ebear&&s.es==="guard"&&!s.lock){await sleep(rt()*.6);await S.swipe2(0,-1);await sleep(320);continue;}
      if(poke&&s.es==="guard"&&!s.open&&Date.now()>nextPoke&&s.stam>35){nextPoke=Date.now()+nv([1100,300],500,2400);await S.flick(rnd()<.5?"L":"R",0);await sleep(120);continue;}
      if(s.open&&!lastOpen){await sleep(rt());await strike(s);await sleep(nv(P.between,60,900)*.5);}
      lastOpen=s.open;await sleep(16);
    }
    await sleep(2300);
    const s=await S.st(),ev=await S.events(0),c=t=>ev.filter(e=>e.type===t).length;
    const card=await S.page.evaluate(()=>{const c=document.getElementById("card");const g=/評價 ([SABCD])/.exec(c.textContent);return {title:(c.querySelector("h1")||{}).textContent||"",grade:g?g[1]:""};});
    out.matches.push({diff,strat,opp:s.opp,score:s.pw+":"+s.ew,rounds:(s.rounds||[]).map(r=>({w:r.won===true?"W":r.won===false?"L":"D",sec:r.sec,thrown:r.thrown,landed:r.landed,cap:Math.round(r.cap),ecap:Math.round(r.eCap)})),kd:s.kdE,kdTaken:s.kdP,late:ev.filter(e=>e.type==="evaded"&&e.late).length,tl:process.env.TL?ev.filter(e=>/^(whiff|punch|clean_hit|combo_punch|combo_finish|enemy_block|evaded|opening|knockdown|getup|enemy_attack)$/.test(e.type)).slice(0,90).map(e=>(e.t!=null?(+e.t).toFixed(2):"?")+" "+e.type+" "+(e.kind||e.punch||"")+(e.hand?" "+e.hand:"")+(e.step?" s"+e.step:"")+(e.dist?" d"+e.dist:"")):undefined,whips:ev.filter(e=>e.type==="skill"&&e.name==="閃電五連鞭").length,whipHits:ev.filter(e=>e.type==="whip_hit"&&e.ok).length,whipTry:c("whip_charge"),bears:c("bear"),bearEv:ev.filter(e=>e.type==="evaded"&&e.dodge==="bear").length,armBlock:c("arm_block"),hitTaken:c("hit_taken"),eBears:c('enemy_bear'),bearRead:c('bear_read'),vsBear:(()=>{let on=false;const r={};for(const e of ev){if(e.type==='enemy_bear')on=true;else if(e.type==='enemy_bear_end')on=false;else if(on&&/^(whiff|clean_hit|enemy_block|glancing_hit|counter_hit)$/.test(e.type))r[e.type]=(r[e.type]||0)+1;}return r;})(),rams:ev.filter(e=>e.type==="ram").map(e=>e.res).join(","),whipRes:ev.filter(e=>e.type==="whip_end").map(e=>e.n).join(","),kiFull:c("ki_full"),finishers:c("combo_finish"),finTried:ev.filter(e=>e.type==="combo_punch"&&e.fin).length,rushed:ev.filter(e=>e.type==="combo_punch"&&e.rushed).length,kinds:ev.filter(e=>e.type==="clean_hit").reduce((m,e)=>{m[e.punch]=(m[e.punch]||0)+1;return m;},{}),leads:ev.filter(e=>e.type==="evaded").map(e=>e.lead),result:card.title,grade:card.grade,sec:Math.round((Date.now()-T0)/1000),hp:Math.round(s.hp),ehp:Math.round(s.ehp),dodges,evaded:c("evaded"),blocked:c("player_block")+c("arm_block"),punches:c("punch"),noPunch:c("release_no_punch"),landed:c("clean_hit"),enemyBlock:c("enemy_block"),taken:c("hit_taken"),openings:c("opening"),fps:await S.fps(),errors:S.errors.slice(0,2)});
    await S.ctx.close();
  }
}
// ===== 四、哆嗦毛實驗（v29）：先搖起來，再讓對手出指定的拳，看拳到的時候實際閃不閃得掉 =====
// 晃法：none＝不晃（對照）；random＝一直亂晃；away／toward＝看到對手起手後停在某一邊不動
async function suiteBear(){
  const diff=OPT||"normal",S=await session(diff);await S.gyroOn();await S.page.click("#startBtn");await sleep(700);
  await S.press("L");await S.press("R");out.bear={diff,cells:{}};
  for(const type of (process.env.TYPES||"jab,hook,body").split(","))for(const mode of (process.env.MODES||"none,random,away,toward").split(",")){
    const cell={n:0,evaded:0,hit:0,arm:0,other:0};out.bear.cells[type+"/"+mode]=cell;
    for(let k=0;k<N;k++){
      const side=rnd()<.5?1:-1;
      await S.page.evaluate(([type,side])=>{const R=window.__fightRuntime,L=window.__fightLab;R.debugFreezeEnemy(true);R.debugPlace(1.7);L.SKILL.bearSeen=0;L.SKILL.bearReadyAt=0;L.SKILL.flips.length=0;window.__forceAttack={type,side};},[type,side]);
      await S.tiltTo(0,0,200);await sleep(900);
      const i0=(await S.st()).nEv,a=nv(P.tilt,12,35),q=nv([150,25],110,220);let sg=rnd()<.5?1:-1,released=false,held=false,t0=Date.now(),res=null;
      while(Date.now()-t0<4200&&!res){
        const s=await S.st();
        if(!released&&(mode==="none"?Date.now()-t0>300:s.bear)){released=true;await S.page.evaluate(()=>window.__fightRuntime.debugFreezeEnemy(false));}
        if(mode!=="none"&&!held){
          if(released&&(mode==="away"||mode==="toward")&&s.es==="windup"&&s.et<=.32){held=true;const d=(mode==="away"?-1:1)*side;if(sg!==d){await S.tiltTo(d*a,0,q);}}   // 拳快到了：晃到指定那一邊停住
          else{sg=-sg;await S.tiltTo(sg*a,0,q);await sleep(q+12);}
        }else await sleep(20);
        const ev=await S.events(i0),e=ev.find(e=>e.type==="evaded"||e.type==="hit_taken"||e.type==="arm_block"||e.type==="player_block"||e.type==="parry");
        if(e)res=e.type==="evaded"?"evaded":e.type==="hit_taken"?"hit":"arm";
        else if(released&&s.es==="recover"&&s.resolved)res="other";
      }
      cell.n++;cell[res||"other"]++;
      if(process.env.HDEBUG){const ev=await S.events(i0),z=await S.st();console.error(type,mode,side,res,"sway",z.sway,"bear",z.bear,ev.filter(e=>!/skill|slip|tired|parry_window/.test(e.type)).map(e=>e.type+(e.dodge?":"+e.dodge:"")+(e.sw!=null?"[sw "+e.sw+" br "+e.br+"]":"")+"@"+e.t).join(" "));}
    }
  }
  await S.ctx.close();
}
try{
  if(SUITE==="bear")await suiteBear();
  else if(SUITE==="gestures")await suiteGestures(false);
  else if(SUITE==="gyro")await suiteGestures(true);
  else if(SUITE==="lessons")await suiteLessons();
  else if(SUITE==="match")await suiteMatch();
}catch(e){out.fatal=String(e&&e.stack||e).slice(0,400);}
if(out.gestures)for(const [k,r] of Object.entries(out.gestures))if(r.ok!=null)r.rate=pct(r.ok,r.n)+"%";
console.log(JSON.stringify(out));
await browser.close();server.close();
