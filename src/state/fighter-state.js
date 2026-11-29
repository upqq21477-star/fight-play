const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));

export function createFighterState(seed={}){
  return {
    id:seed.id||"fighter",
    hp:clamp(seed.hp===undefined?100:seed.hp,0,100000),
    maxStamina:clamp(seed.maxStamina===undefined?100:seed.maxStamina,1,100000),
    stamina:clamp(seed.stamina===undefined?100:seed.stamina,0,seed.maxStamina===undefined?100:seed.maxStamina),
    posture:clamp(seed.posture===undefined?100:seed.posture,0,100000),
    balance:clamp(seed.balance===undefined?100:seed.balance,0,100000),
    injury:clamp(seed.injury===undefined?0:seed.injury,0,100000),
    appliedOutcomeIds:new Set(),
    appliedResourceRequestIds:new Set()
  };
}

export function applyCombatOutcome(fighter,outcome){
  if(!fighter||!(fighter.appliedOutcomeIds instanceof Set))throw new TypeError("fighter state must be created by createFighterState");
  if(!outcome||typeof outcome.outcomeId!=="string"||!outcome.outcomeId)throw new TypeError("outcomeId is required");
  if(fighter.appliedOutcomeIds.has(outcome.outcomeId))return Object.freeze({applied:false,reason:"DUPLICATE",outcomeId:outcome.outcomeId});
  fighter.appliedOutcomeIds.add(outcome.outcomeId);
  for(const key of ["hp","stamina","posture","balance","injury"]){
    const delta=Number.isFinite(outcome[key+"Delta"])?outcome[key+"Delta"]:0;
    const maximum=key==="fatigue"?100:100000;
    fighter[key]=clamp(fighter[key]+delta,0,maximum);
  }
  return Object.freeze({applied:true,outcomeId:outcome.outcomeId,hp:fighter.hp,stamina:fighter.stamina,posture:fighter.posture,balance:fighter.balance,injury:fighter.injury});
}

const RESOURCE_REQUEST_SCHEMA="fight.sys07-resource-request/v1";

export function createResourceRequest({
  requestId,actorId,simTick,source,resource="STAMINA",delta
}={}){
  for(const [key,value] of Object.entries({requestId,actorId,source})){
    if(typeof value!=="string"||!value.trim())throw new TypeError(key+" must be a non-empty string");
  }
  if(!Number.isSafeInteger(simTick)||simTick<0)throw new RangeError("simTick must be a non-negative safe integer");
  if(resource!=="STAMINA")throw new TypeError("Unsupported ResourceRequest resource");
  if(!Number.isFinite(delta)||delta===0)throw new TypeError("delta must be finite and non-zero");
  return Object.freeze({schema:RESOURCE_REQUEST_SCHEMA,requestId,actorId,simTick,source,resource,delta});
}

export function applyResourceRequest(fighter,request){
  if(!fighter||typeof fighter.id!=="string"||!(fighter.appliedResourceRequestIds instanceof Set)){
    throw new TypeError("fighter must have an id and appliedResourceRequestIds Set");
  }
  if(!request||request.schema!==RESOURCE_REQUEST_SCHEMA)throw new TypeError("A SYS-07 ResourceRequest v1 is required");
  if(request.actorId!==fighter.id)throw new Error("ResourceRequest actorId does not match fighter");
  if(typeof request.requestId!=="string"||!request.requestId.trim())throw new TypeError("requestId is required");
  if(request.resource!=="STAMINA"||!Number.isFinite(request.delta)||request.delta===0)throw new TypeError("Invalid STAMINA ResourceRequest");
  if(!Number.isSafeInteger(request.simTick)||request.simTick<0)throw new RangeError("simTick must be a non-negative safe integer");
  if(fighter.appliedResourceRequestIds.has(request.requestId)){
    return Object.freeze({applied:false,reason:"DUPLICATE",requestId:request.requestId,stamina:fighter.stamina});
  }
  if(!Number.isFinite(fighter.stamina))throw new TypeError("fighter stamina must be finite");
  const maxStamina=Number.isFinite(fighter.maxStamina)?Math.max(0,fighter.maxStamina):100;
  const next=fighter.stamina+request.delta;
  fighter.appliedResourceRequestIds.add(request.requestId);
  if(request.delta<0&&next<0){
    return Object.freeze({applied:false,reason:"INSUFFICIENT_STAMINA",requestId:request.requestId,stamina:fighter.stamina});
  }
  fighter.stamina=clamp(next,0,maxStamina);
  return Object.freeze({applied:true,reason:"APPLIED",requestId:request.requestId,resource:request.resource,previousStamina:next-request.delta,stamina:fighter.stamina,delta:fighter.stamina-(next-request.delta)});
}
