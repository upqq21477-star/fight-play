const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));

export function applyFatigueEffort(fighter,effort){
  if(!fighter||!Number.isFinite(fighter.fatigue))throw new TypeError("fighter fatigue state is required");
  fighter.fatigue=clamp(fighter.fatigue+Math.max(0,Number.isFinite(effort)?effort:0),0,100);
  return fighter.fatigue;
}

export function recoverFatigue(fighter,dt,{rate=1.8,resting=true}={}){
  if(!fighter||!Number.isFinite(fighter.fatigue))throw new TypeError("fighter fatigue state is required");
  const seconds=clamp(dt,0,.1);
  if(resting)fighter.fatigue=clamp(fighter.fatigue-Math.max(0,rate)*seconds,0,100);
  return fighter.fatigue;
}

/* Normalized game-capacity proxies; they do not add any input or recognition delay. */
export function fatiguePerformance(fighter){
  const fatigue=clamp(fighter?.fatigue??0,0,100)/100;
  return Object.freeze({
    normalized:fatigue,
    movementMultiplier:1-.16*fatigue,
    armPowerMultiplier:1-.24*fatigue,
    recoveryMultiplier:1+.42*fatigue,
    staminaDrainMultiplier:1+.22*fatigue,
    handFollowMultiplier:1-.18*fatigue
  });
}
