export const DEFAULT_TRADE_WINDOW_SECONDS=1/120;

export function groupContactCandidates(candidates,{tradeWindowSeconds=DEFAULT_TRADE_WINDOW_SECONDS}={}){
  if(!Array.isArray(candidates))throw new TypeError("Contact candidates must be an array");
  if(!Number.isFinite(tradeWindowSeconds)||tradeWindowSeconds<0)throw new RangeError("tradeWindowSeconds must be non-negative");
  const ordered=candidates.slice();
  for(const candidate of ordered){
    if(!candidate||typeof candidate.attackId!=="string"||!candidate.attackId)throw new TypeError("Every contact candidate needs an attackId");
    if(typeof candidate.attackerId!=="string"||!candidate.attackerId)throw new TypeError("Every contact candidate needs an attackerId");
    if(typeof candidate.targetId!=="string"||!candidate.targetId)throw new TypeError("Every contact candidate needs a targetId");
    if(typeof candidate.type!=="string"||!candidate.type)throw new TypeError("Every contact candidate needs an outcome type");
    if(!Number.isFinite(candidate.contactTime))throw new TypeError("Every contact candidate needs a finite contactTime");
  }
  ordered.sort((a,b)=>a.contactTime-b.contactTime||a.attackId.localeCompare(b.attackId)||a.attackerId.localeCompare(b.attackerId)||a.targetId.localeCompare(b.targetId));
  const groups=[];
  for(const candidate of ordered){
    let group=groups[groups.length-1];
    if(!group||candidate.contactTime-group[0].contactTime>tradeWindowSeconds){group=[candidate];groups.push(group);}
    else group.push(candidate);
  }
  return Object.freeze(groups.map(group=>Object.freeze({contacts:Object.freeze(group),simultaneous:group.length>1,firstContactTime:group[0].contactTime,lastContactTime:group[group.length-1].contactTime})));
}
