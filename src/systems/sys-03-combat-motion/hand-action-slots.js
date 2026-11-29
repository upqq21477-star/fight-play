const VALID_HANDS=new Set(["L","R"]);
export function createHandActionSlots(){return {L:null,R:null};}
export function canStartHandAction(slots,hand,{bodyLocked=false}={}){
  if(!slots||!VALID_HANDS.has(hand))return false;
  return !bodyLocked&&slots[hand]===null;
}
export function assignHandAction(slots,hand,action,{bodyLocked=false}={}){
  if(!action||!canStartHandAction(slots,hand,{bodyLocked}))return false;
  slots[hand]=action;return true;
}
export function releaseHandAction(slots,hand,expectedAttackId=null){
  if(!slots||!VALID_HANDS.has(hand)||!slots[hand])return false;
  if(expectedAttackId&&slots[hand].attackId!==expectedAttackId)return false;
  slots[hand]=null;return true;
}
export function getActiveHandActions(slots){
  if(!slots)return Object.freeze([]);
  return Object.freeze(["L","R"].filter(hand=>slots[hand]).map(hand=>Object.freeze({hand,action:slots[hand]})));
}
