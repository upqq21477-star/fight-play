export const FACE_REGIONS=Object.freeze([
  "LEFT_CHEEK","RIGHT_CHEEK","JAW_CHIN","NOSE_MIDFACE","BROW"
]);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));

export function createInjuryState(){
  return {face:Object.fromEntries(FACE_REGIONS.map(region=>[region,{severity:0,marks:0,lastOutcomeId:null}])),outcomeIds:new Set(),total:0};
}

export function classifyFaceRegion(localPoint,headCenterY=1.66){
  if(!localPoint||![localPoint.x,localPoint.y,localPoint.z].every(Number.isFinite))return "NOSE_MIDFACE";
  const vertical=localPoint.y-headCenterY;
  if(vertical>.105)return "BROW";
  if(vertical<-.12)return "JAW_CHIN";
  if(Math.abs(localPoint.x)<.075)return "NOSE_MIDFACE";
  return localPoint.x<0?"LEFT_CHEEK":"RIGHT_CHEEK";
}

export function applyFaceInjury(state,{outcomeId,region,severity=.25}={}){
  if(!state||!(state.outcomeIds instanceof Set))throw new TypeError("A valid injury state is required");
  if(typeof outcomeId!=="string"||!outcomeId)throw new TypeError("outcomeId is required");
  if(!FACE_REGIONS.includes(region))throw new TypeError("Unsupported face region");
  if(state.outcomeIds.has(outcomeId))return Object.freeze({applied:false,reason:"DUPLICATE",region});
  state.outcomeIds.add(outcomeId);
  const amount=clamp(severity,0,1);
  const item=state.face[region];
  item.severity=clamp(item.severity+amount,0,1);
  item.marks+=1;
  item.lastOutcomeId=outcomeId;
  state.total=clamp(state.total+amount,0,FACE_REGIONS.length);
  return Object.freeze({applied:true,region,severity:item.severity,marks:item.marks,total:state.total});
}

export function resetInjuryState(state){
  if(!state||!(state.outcomeIds instanceof Set))throw new TypeError("A valid injury state is required");
  for(const region of FACE_REGIONS)state.face[region]={severity:0,marks:0,lastOutcomeId:null};
  state.outcomeIds.clear();state.total=0;
  return state;
}
