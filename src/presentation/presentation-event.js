const COMBAT_TYPES=new Set(["CLEAN_HIT","GLANCING_HIT","BLOCKED","PARRIED","COUNTERED","PLAYER_DAMAGED","EVADED","STAGGERED","KNOCKOUT","WHIFF"]);
const FACE_REGIONS=new Set(["LEFT_CHEEK","RIGHT_CHEEK","JAW_CHIN","NOSE_MIDFACE","BROW"]);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));

export function createPresentationEvent(data){
  if(!data||!Number.isInteger(data.id)||data.id<1)throw new TypeError("Presentation event needs a positive integer id");
  if(typeof data.type!=="string"||!data.type)throw new TypeError("Presentation event type is required");
  if(COMBAT_TYPES.has(data.type)&&!(typeof data.outcomeId==="string"&&data.outcomeId.length>0))throw new TypeError("Combat presentation events require an outcomeId");
  if(data.faceRegion&&!FACE_REGIONS.has(data.faceRegion))throw new TypeError("Unsupported faceRegion");
  const vector=value=>value&&[value.x,value.y,value.z].every(Number.isFinite)?Object.freeze({x:value.x,y:value.y,z:value.z}):null;
  return Object.freeze({
    id:data.id,type:data.type,gameTime:Number.isFinite(data.gameTime)?data.gameTime:0,
    source:data.source||"system",target:data.target||"none",zone:data.zone||"none",
    direction:vector(data.direction),strength:clamp(data.strength===undefined?0.5:data.strength,0,1),
    position:vector(data.position),faceRegion:data.faceRegion||null,attackType:data.attackType||"none",
    attackId:data.attackId||null,outcomeId:data.outcomeId||null
  });
}

export { COMBAT_TYPES };
