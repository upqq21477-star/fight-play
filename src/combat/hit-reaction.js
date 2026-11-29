const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));
const finite=(value,fallback=0)=>Number.isFinite(value)?value:fallback;
const magnitude=v=>Math.hypot(finite(v?.x),finite(v?.y),finite(v?.z));

/* Maps a normalized game impact proxy to constrained skeletal response; not a physical impulse solver. */
export function deriveHitReaction({direction={x:0,y:0,z:1},impactScore=.5,zone="head"}={}){
  const length=Math.max(.0001,magnitude(direction));
  const x=finite(direction?.x)/length;
  const y=finite(direction?.y)/length;
  const z=finite(direction?.z)/length;
  const strength=clamp(impactScore,0,1);
  const face=zone==="head";
  return Object.freeze({
    strength,
    zone,
    side:x<-.04?-1:x>.04?1:0,
    headPitch:clamp(-z*strength*(face?.28:.12),-.32,.32),
    headYaw:clamp(-x*strength*.24,-.28,.28),
    headRoll:clamp(-x*strength*.18,-.22,.22),
    neckPitch:clamp(-z*strength*.16,-.20,.20),
    torsoPitch:clamp(-z*strength*.18,-.22,.22),
    torsoRoll:clamp(-x*strength*.16,-.20,.20),
    pelvisCounterYaw:clamp(x*strength*.12,-.16,.16),
    supportLateral:clamp(x*strength,-1,1),
    supportForward:clamp(z*strength,-1,1),
    recoverySeconds:.16+strength*.36
  });
}

export function blendHitReaction(current,next,weight=1){
  const t=clamp(weight,0,1);
  const a=current||{};
  const b=next||{};
  const result={};
  for(const key of ["headPitch","headYaw","headRoll","neckPitch","torsoPitch","torsoRoll","pelvisCounterYaw","supportLateral","supportForward"]){
    result[key]=clamp(finite(a[key])*(1-t)+finite(b[key])*t,-1,1);
  }
  result.strength=clamp(Math.max(finite(a.strength),finite(b.strength)),0,1);
  result.zone=b.zone||a.zone||"none";
  result.side=finite(b.side,finite(a.side));
  result.recoverySeconds=Math.max(finite(a.recoverySeconds),finite(b.recoverySeconds));
  return Object.freeze(result);
}
