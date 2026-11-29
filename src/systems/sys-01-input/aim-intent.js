const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const finite=(value,fallback=0)=>Number.isFinite(value)?value:fallback;
const vector2=value=>value&&Number.isFinite(value.x)&&Number.isFinite(value.y)?value:null;

export function scoreAimAlignment(gestureDelta,targetDelta){
  const gesture=vector2(gestureDelta),target=vector2(targetDelta);
  if(!gesture||!target)return Object.freeze({valid:false,dot:0,alignment:0,angleRadians:Math.PI});
  const gl=Math.hypot(gesture.x,gesture.y),tl=Math.hypot(target.x,target.y);
  if(gl<1e-6||tl<1e-6)return Object.freeze({valid:false,dot:0,alignment:0,angleRadians:Math.PI});
  const dot=clamp((gesture.x*target.x+gesture.y*target.y)/(gl*tl),-1,1);
  return Object.freeze({valid:true,dot,alignment:clamp(dot,0,1),angleRadians:Math.acos(dot)});
}

export function selectAimTarget({gestureDelta,targets,minAlignment=.25}={}){
  if(!Array.isArray(targets))throw new TypeError("targets must be an array");
  if(!Number.isFinite(minAlignment)||minAlignment<0||minAlignment>1)throw new RangeError("minAlignment must be within [0,1]");
  const matches=[];
  for(const target of targets){
    if(!target||typeof target.id!=="string"||!target.id)continue;
    const score=scoreAimAlignment(gestureDelta,target.vector);
    if(score.valid)matches.push({...score,id:target.id});
  }
  matches.sort((a,b)=>b.alignment-a.alignment||a.id.localeCompare(b.id));
  const best=matches[0];
  if(!best||best.alignment<minAlignment)return Object.freeze({valid:false,targetId:null,alignment:best?.alignment||0,score:best||null});
  return Object.freeze({valid:true,targetId:best.id,alignment:best.alignment,score:best});
}

export function deriveAimIntent({
  gestureDelta,targetDelta,pathLength,speed,acceleration=0,curvature=1,thresholds={}
}={}){
  const aim=scoreAimAlignment(gestureDelta,targetDelta);
  const minPath=finite(thresholds.minPathLength,.10);
  const fullPath=finite(thresholds.fullPathLength,.58);
  const minSpeed=finite(thresholds.minSpeed,.25);
  const fullSpeed=finite(thresholds.fullSpeed,1.25);
  const minAim=finite(thresholds.minAimAlignment,.24);
  const commitSpeed=finite(thresholds.commitSpeed,.35);
  const explosiveSpeed=finite(thresholds.explosiveSpeed,.95);
  const explosivePath=finite(thresholds.explosivePathLength,.34);
  const curveLimit=finite(thresholds.curveLimit,2.2);
  for(const [name,value] of Object.entries({minPath,fullPath,minSpeed,fullSpeed,minAim,commitSpeed,explosiveSpeed,explosivePath,curveLimit})){
    if(!Number.isFinite(value)||value<0)throw new RangeError(name+" must be non-negative");
  }
  const safePath=Math.max(0,finite(pathLength));
  const safeSpeed=Math.max(0,finite(speed));
  const safeAcceleration=finite(acceleration);
  const safeCurvature=Math.max(1,finite(curvature,1));
  const pathScore=clamp((safePath-minPath)/Math.max(.001,fullPath-minPath),0,1);
  const speedScore=clamp((safeSpeed-minSpeed)/Math.max(.001,fullSpeed-minSpeed),0,1);
  const curvePenalty=clamp((safeCurvature-1)/Math.max(.001,curveLimit-1),0,1);
  const reachIntent=clamp(pathScore*(.58+.42*speedScore)*(1-.35*curvePenalty),0,1);
  const aimAlignment=aim.valid?aim.alignment:0;
  const depthIntent=clamp(reachIntent*aimAlignment,0,1);
  const accelerationScore=clamp(Math.max(0,safeAcceleration)/Math.max(1,finite(thresholds.fullAcceleration,3)),0,1);
  const strikeQuality=clamp((.30*speedScore+.24*pathScore+.36*aimAlignment+.10*accelerationScore)*(1-.2*curvePenalty),0,1);
  let mode="HAND_POSITIONING";
  if(aim.valid&&aimAlignment>=minAim&&pathScore>0)mode="AIMED_EXTEND";
  if(mode==="AIMED_EXTEND"&&safeSpeed>=commitSpeed)mode="STRIKE_COMMIT";
  if(mode==="STRIKE_COMMIT"&&safeSpeed>=explosiveSpeed&&safePath>=explosivePath&&aimAlignment>=.62)mode="EXPLOSIVE_COMMIT";
  return Object.freeze({
    valid:aim.valid,mode,aimAlignment,depthIntent,reachIntent,pathScore,speedScore,
    accelerationScore,curvePenalty,strikeQuality,targetDot:aim.dot,angleRadians:aim.angleRadians
  });
}
