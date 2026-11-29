export const BALANCE_PHASES=Object.freeze([
  "STABLE","COMPENSATING","OVERREACH","RECOVERY_STEP","STUMBLE","FALLEN"
]);

const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));

export function createBalanceState(seed={}){
  return {
    lateralOffset:clamp(seed.lateralOffset??0,-1.2,1.2),
    forwardOffset:clamp(seed.forwardOffset??0,-1.2,1.2),
    lateralVelocity:clamp(seed.lateralVelocity??0,-4,4),
    forwardVelocity:clamp(seed.forwardVelocity??0,-4,4),
    phase:seed.phase||"STABLE",
    phaseTime:0,
    recoverySteps:0,
    fallen:seed.phase==="FALLEN"
  };
}

/* Impulses and offsets are normalized gameplay proxies, not physical units. */
export function applyBalanceImpulse(state,{direction={x:0,y:0,z:1},strength=0.5}={}){
  if(!state||!Number.isFinite(state.lateralOffset)||!Number.isFinite(state.forwardOffset))throw new TypeError("A valid balance state is required");
  const impulse=clamp(strength,0,1.5);
  const x=clamp(direction.x??0,-1,1);
  const z=clamp(direction.z??0,-1,1);
  state.lateralVelocity=clamp(state.lateralVelocity+x*impulse*1.05,-4,4);
  state.forwardVelocity=clamp(state.forwardVelocity+z*impulse*.55,-4,4);
  return state;
}

function classifyPhase(state,balance,supportWidth=.38){
  if(balance<=0)return "FALLEN";
  const lateral=Math.abs(state.lateralOffset);
  const forward=Math.abs(state.forwardOffset);
  const speed=Math.hypot(state.lateralVelocity,state.forwardVelocity);
  const supportLoad=Math.hypot(lateral/Math.max(.1,supportWidth),forward/.62);
  const severity=Math.max(supportLoad,speed/1.8);
  const current=state.phase;
  const hysteresis=0.045;
  const thresholds={STABLE:.16,COMPENSATING:.34,OVERREACH:.58,RECOVERY_STEP:.82,STUMBLE:1.12};
  const currentRank=Math.max(0,BALANCE_PHASES.indexOf(current));
  const nextRank=severity>thresholds.STUMBLE?"STUMBLE"
    :severity>thresholds.RECOVERY_STEP?"RECOVERY_STEP"
    :severity>thresholds.OVERREACH?"OVERREACH"
    :severity>thresholds.COMPENSATING?"COMPENSATING":"STABLE";
  const nextValue=thresholds[nextRank]??Infinity;
  if(BALANCE_PHASES.indexOf(nextRank)>currentRank)return nextRank;
  if(nextRank!==current&&severity>nextValue-hysteresis)return current;
  return nextRank;
}

export function stepBalanceState(state,dt,{balance=100,supportWidth=.38,stiffness=8.5,damping=4.8}={}){
  if(!state||!Number.isFinite(state.lateralOffset)||!Number.isFinite(state.forwardOffset))throw new TypeError("A valid balance state is required");
  const safeDt=clamp(dt,0,.05);
  const currentBalance=clamp(balance,0,100);
  if(state.fallen&&currentBalance<=8){state.phaseTime+=safeDt;return state;}
  const halfWidth=Math.max(.1,supportWidth);
  const lateralAccel=-state.lateralOffset*stiffness-state.lateralVelocity*damping;
  const forwardAccel=-state.forwardOffset*(stiffness*.72)-state.forwardVelocity*(damping*.92);
  state.lateralVelocity=clamp(state.lateralVelocity+lateralAccel*safeDt,-4,4);
  state.forwardVelocity=clamp(state.forwardVelocity+forwardAccel*safeDt,-4,4);
  state.lateralOffset=clamp(state.lateralOffset+state.lateralVelocity*safeDt,-1.2,1.2);
  state.forwardOffset=clamp(state.forwardOffset+state.forwardVelocity*safeDt,-1.2,1.2);
  if(state.fallen){
    const supportLoad=Math.hypot(Math.abs(state.lateralOffset)/halfWidth,Math.abs(state.forwardOffset)/.62);
    const speed=Math.hypot(state.lateralVelocity,state.forwardVelocity);
    if(currentBalance>8&&supportLoad<.45&&speed<.45){
      state.fallen=false;state.phase="STUMBLE";state.phaseTime=0;return state;
    }
    state.phaseTime+=safeDt;
    return state;
  }
  const phase=classifyPhase(state,currentBalance,halfWidth);
  if(state.phase==="STUMBLE"&&phase==="STABLE"&&state.phaseTime<.16){
    state.phaseTime+=safeDt;
    return state;
  }
  if(phase!==state.phase){state.phase=phase;state.phaseTime=0;if(phase==="RECOVERY_STEP")state.recoverySteps+=1;}
  else state.phaseTime+=safeDt;
  if(state.phase==="FALLEN")state.fallen=true;
  return state;
}

export function balancePresentation(state){
  if(!state)return Object.freeze({lean:0,roll:0,stumble:0,fallen:false});
  return Object.freeze({
    lean:clamp(state.lateralOffset,-1,1),
    roll:clamp(state.lateralOffset*.42,-.38,.38),
    stumble:state.phase==="STUMBLE"||state.phase==="FALLEN"?1:0,
    fallen:state.phase==="FALLEN",
    phase:state.phase
  });
}
