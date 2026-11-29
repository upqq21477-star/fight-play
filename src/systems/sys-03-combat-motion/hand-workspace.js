const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function mapTouchDeltaToHandTarget({hand,startPose,dx,dy,aimAlignment=0,reachIntent=0}){
  if(hand!=="L"&&hand!=="R")throw new TypeError("hand must be L or R");
  if(!startPose||![startPose.x,startPose.y,startPose.z,dx,dy,aimAlignment,reachIntent].every(Number.isFinite))throw new TypeError("Finite start pose, deltas and aim intent are required");
  if(aimAlignment<0||aimAlignment>1||reachIntent<0||reachIntent>1)throw new RangeError("aimAlignment and reachIntent must be within [0,1]");
  const side=hand==="L"?-1:1;
  const lateral=clamp(dx,-0.42,0.42)*0.58;
  const lift=clamp(-dy*0.90,0,0.46);
  const pullBack=clamp(-dy,0,0.50)*0.25;
  return Object.freeze({
    x:clamp(startPose.x+lateral,hand==="L"?-0.92:0.12,hand==="L"?-0.12:0.92),
    y:clamp(startPose.y+lift,-0.32,0.58),
    z:clamp(startPose.z+pullBack-clamp(aimAlignment*reachIntent,0,1)*0.90,-1.65,-0.36),
    side,depthMode:"INFERRED_2_5D",aimAlignment,reachIntent
  });
}
