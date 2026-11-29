export const SHORT_TRAJECTORY_WINDOW_MS=300;
export const LONG_INTENT_WINDOW_MS=1500;

const finite=(value,fallback=0)=>Number.isFinite(value)?value:fallback;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function analyzeTrajectory(samples,now){
  if(!Array.isArray(samples)||samples.length<2)return Object.freeze({valid:false,displacement:0,dx:0,dy:0,speed:0,acceleration:0,curvature:1,durationMs:0});
  const valid=samples.filter(p=>p&&Number.isFinite(p.time)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.time<=now&&p.time>=now-LONG_INTENT_WINDOW_MS).sort((a,b)=>a.time-b.time);
  if(valid.length<2)return Object.freeze({valid:false,displacement:0,dx:0,dy:0,speed:0,acceleration:0,curvature:1,durationMs:0});
  const recent=valid.filter(p=>p.time>=now-SHORT_TRAJECTORY_WINDOW_MS);
  const points=recent.length>=2?recent:valid.slice(-2);
  const first=points[0],last=points[points.length-1];
  const durationMs=Math.max(1,last.time-first.time);
  let path=0;
  for(let i=1;i<points.length;i++)path+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);
  const dx=last.x-first.x,dy=last.y-first.y;
  const displacement=Math.hypot(dx,dy);
  const speed=path/(durationMs/1000);
  let acceleration=0;
  if(points.length>=4){
    const mid=Math.floor(points.length/2);
    const a=points.slice(0,mid+1),b=points.slice(mid);
    const speedOf=arr=>{
      let d=0;for(let i=1;i<arr.length;i++)d+=Math.hypot(arr[i].x-arr[i-1].x,arr[i].y-arr[i-1].y);
      return d/Math.max(.001,(arr[arr.length-1].time-arr[0].time)/1000);
    };
    acceleration=(speedOf(b)-speedOf(a))/Math.max(.001,durationMs/1000);
  }
  return Object.freeze({valid:true,displacement,dx,dy,speed,acceleration,curvature:path/Math.max(.0001,displacement),durationMs,pathLength:path,firstTime:first.time,lastTime:last.time});
}

export function evaluateStrikeCommit(input,thresholds={}){
  const minDisplacement=finite(thresholds.minDisplacement,.12);
  const minSpeed=finite(thresholds.minSpeed,.35);
  const minJointMargin=finite(thresholds.minJointMargin,.08);
  const reasons=[];
  if(!input||!input.active)reasons.push("NO_ACTIVE_HAND");
  if(input?.alreadyCommitted)reasons.push("ALREADY_COMMITTED");
  if(input?.recoveryLocked)reasons.push("RECOVERY_LOCKED");
  if(input?.reachValid!==true)reasons.push("OUT_OF_REACH");
  if(finite(input?.displacement)<minDisplacement)reasons.push("INSUFFICIENT_DISPLACEMENT");
  if(finite(input?.speed)<minSpeed)reasons.push("INSUFFICIENT_SPEED");
  if(finite(input?.jointMargin)<minJointMargin)reasons.push("JOINT_LIMIT");
  return Object.freeze({commit:reasons.length===0,reasons:Object.freeze(reasons),thresholds:Object.freeze({minDisplacement,minSpeed,minJointMargin})});
}

export function classifyBilateralIntent(left,right,now,thresholds={}){
  if(left?.committed&&right?.committed)return "DOUBLE_STRIKE";
  if(left?.committed||right?.committed)return "SINGLE_STRIKE_SUPPORT_GUARD";
  if(!left?.active||!right?.active)return "HAND_POSITIONING";
  const l=analyzeTrajectory(left.samples,now),r=analyzeTrajectory(right.samples,now);
  const syncWindow=finite(thresholds.syncWindowMs,LONG_INTENT_WINDOW_MS);
  if(Math.abs(finite(left.startTime)-finite(right.startTime))>syncWindow)return "HAND_POSITIONING";
  const minDisplacement=finite(thresholds.minDisplacement,.08);
  const minSpeed=finite(thresholds.minSpeed,.35);
  const horizontalSameDirection=Math.sign(l.dx)!==0&&Math.sign(l.dx)===Math.sign(r.dx);
  const horizontalOpposite=Math.sign(l.dx)!==0&&Math.sign(r.dx)!==0&&Math.sign(l.dx)!==Math.sign(r.dx);
  const verticalQuiet=Math.abs(l.dy)<=Math.max(.08,Math.abs(l.dx)*.65)&&Math.abs(r.dy)<=Math.max(.08,Math.abs(r.dx)*.65);
  const bothMoving=l.displacement>=minDisplacement&&r.displacement>=minDisplacement&&l.speed>=minSpeed&&r.speed>=minSpeed;
  if(bothMoving&&horizontalSameDirection&&verticalQuiet)return "BILATERAL_LEAN";
  if(bothMoving&&horizontalOpposite)return "TORSO_ROTATION_GUARD_SPLIT";
  return "HAND_POSITIONING";
}
