const OUTCOMES=new Set(["CLEAN_HIT","GLANCING_HIT","BLOCKED","PARRIED","EVADED","WHIFF","COUNTERED"]);
const FACE_REGIONS=new Set(["LEFT_CHEEK","RIGHT_CHEEK","JAW_CHIN","NOSE_MIDFACE","BROW"]);
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
const vector=value=>value&&[value.x,value.y,value.z].every(Number.isFinite)
  ?Object.freeze({x:value.x,y:value.y,z:value.z}):null;

export function resolveCombatOutcome(candidate){
  if(!candidate||typeof candidate.attackId!=="string"||!candidate.attackId)throw new TypeError("attackId is required");
  if(!OUTCOMES.has(candidate.type))throw new TypeError("Unsupported combat outcome type");
  const time=finite(candidate.time);
  if(candidate.faceRegion&&!FACE_REGIONS.has(candidate.faceRegion))throw new TypeError("Unsupported faceRegion");
  const outcomeId=candidate.outcomeId||candidate.attackId+":"+candidate.type+":"+Math.round(time*1000);
  const contactId=candidate.contactId===undefined||candidate.contactId===null?null:candidate.contactId;
  if(contactId!==null&&(typeof contactId!=="string"||!contactId.trim()))throw new TypeError("contactId must be a non-empty string when provided");
  return Object.freeze({
    outcomeId,contactId,attackId:candidate.attackId,
    attackerId:candidate.attackerId||"unknown",
    targetId:candidate.targetId||"unknown",
    type:candidate.type,time,
    zone:candidate.zone||"none",
    faceRegion:candidate.faceRegion||null,
    contactPoint:vector(candidate.contactPoint),
    contactNormal:vector(candidate.contactNormal),
    relativeVelocity:vector(candidate.relativeVelocity),
    impactScore:Math.max(0,Math.min(1,finite(candidate.impactScore))),
    damage:Math.max(0,finite(candidate.damage)),
    staminaCost:Math.max(0,finite(candidate.staminaCost)),
    postureDamage:Math.max(0,finite(candidate.postureDamage)),
    balanceDamage:Math.max(0,finite(candidate.balanceDamage)),
    injuryDelta:Math.max(0,finite(candidate.injuryDelta))
  });
}

export function outcomeDeltas(outcome){
  return Object.freeze({
    hpDelta:-outcome.damage,
    staminaDelta:-outcome.staminaCost,
    postureDelta:-outcome.postureDamage,
    balanceDelta:-outcome.balanceDamage,
    injuryDelta:outcome.injuryDelta
  });
}
