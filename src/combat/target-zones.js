import { distancePointToSegmentSq } from "./capsule-collision.js";

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);

export const TARGET_ZONE_DEFINITIONS=Object.freeze({
  HEAD:Object.freeze({localPosition:Object.freeze({x:0,y:1.66,z:.015}),radius:.27,weakpoint:true}),
  TORSO:Object.freeze({localPosition:Object.freeze({x:0,y:1.08,z:.10}),radius:.39,weakpoint:false}),
  ABDOMEN:Object.freeze({localPosition:Object.freeze({x:0,y:.91,z:.18}),radius:.19,weakpoint:true}),
  LIVER_RIGHT:Object.freeze({localPosition:Object.freeze({x:.18,y:.97,z:.16}),radius:.135,weakpoint:true}),
  LIVER_LEFT:Object.freeze({localPosition:Object.freeze({x:-.18,y:.97,z:.16}),radius:.135,weakpoint:true})
});

export const WEAKPOINT_EXPOSURE_DAMAGE_BONUS=.15;

export function getTargetZoneDefinition(zone){
  const value=TARGET_ZONE_DEFINITIONS[zone];
  if(!value)throw new RangeError("Unknown target zone: "+zone);
  return value;
}

export function computeZoneExposure({point,blockers=[],targetRadius=.15}={}){
  if(!finitePoint(point))throw new TypeError("point must be a finite 3D point");
  if(!Array.isArray(blockers))throw new TypeError("blockers must be an array");
  if(!Number.isFinite(targetRadius)||targetRadius<0)throw new RangeError("targetRadius must be non-negative");
  let maximumCoverage=0,coveringBlockerCount=0;
  for(const blocker of blockers){
    if(!blocker||!finitePoint(blocker.start)||!finitePoint(blocker.end)||!Number.isFinite(blocker.radius)||blocker.radius<0){
      throw new TypeError("Each blocker needs finite start/end points and a non-negative radius");
    }
    const distance=Math.sqrt(distancePointToSegmentSq(point,blocker.start,blocker.end));
    const reach=targetRadius+blocker.radius;
    if(distance<=reach){
      coveringBlockerCount++;
      maximumCoverage=Math.max(maximumCoverage,clamp((reach-distance)/Math.max(.001,reach),0,1));
    }
  }
  const coverage=clamp(maximumCoverage,0,1);
  return Object.freeze({exposure:1-coverage,coverage,covered:coverage>=.75,coveringBlockerCount});
}

export function weakpointDamageMultiplier(zone,exposure=1,{maxBonus=WEAKPOINT_EXPOSURE_DAMAGE_BONUS}={}){
  const definition=getTargetZoneDefinition(zone);
  if(!definition.weakpoint)return 1;
  if(!Number.isFinite(exposure)||exposure<0||exposure>1)throw new RangeError("exposure must be within [0,1]");
  if(!Number.isFinite(maxBonus)||maxBonus<0)throw new RangeError("maxBonus must be non-negative");
  return 1+maxBonus*exposure;
}
