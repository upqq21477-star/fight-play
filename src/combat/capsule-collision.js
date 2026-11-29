const EPSILON=1e-9;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const vector3=value=>value&&Number.isFinite(value.x)&&Number.isFinite(value.y)&&Number.isFinite(value.z);
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const addScaled=(a,b,t)=>({x:a.x+b.x*t,y:a.y+b.y*t,z:a.z+b.z*t});
const lengthSq=a=>dot(a,a);

function assertPoint(value,name){
  if(!vector3(value))throw new TypeError(name+" must be a finite 3D point");
}

export function closestPointOnSegment(point,start,end){
  assertPoint(point,"point");assertPoint(start,"start");assertPoint(end,"end");
  const delta=sub(end,start),denom=lengthSq(delta);
  const t=denom>EPSILON?clamp(dot(sub(point,start),delta)/denom,0,1):0;
  return Object.freeze(addScaled(start,delta,t));
}

export function distancePointToSegmentSq(point,start,end){
  const closest=closestPointOnSegment(point,start,end);
  return lengthSq(sub(point,closest));
}

export function closestPointsBetweenSegments(a0,a1,b0,b1){
  assertPoint(a0,"a0");assertPoint(a1,"a1");assertPoint(b0,"b0");assertPoint(b1,"b1");
  const u=sub(a1,a0),v=sub(b1,b0),w=sub(a0,b0);
  const aa=dot(u,u),bb=dot(u,v),cc=dot(v,v),dd=dot(u,w),ee=dot(v,w);
  let sN,sD=aa*cc-bb*bb,tN,tD=sD;
  if(aa<=EPSILON&&cc<=EPSILON){
    return Object.freeze({pointA:Object.freeze({...a0}),pointB:Object.freeze({...b0}),s:0,t:0,distanceSq:lengthSq(sub(a0,b0))});
  }
  if(aa<=EPSILON){
    const t=cc<=EPSILON?0:clamp(ee/cc,0,1);
    const pointB=addScaled(b0,v,t);
    return Object.freeze({pointA:Object.freeze({...a0}),pointB:Object.freeze(pointB),s:0,t,distanceSq:lengthSq(sub(a0,pointB))});
  }
  if(cc<=EPSILON){
    const s=clamp(-dd/aa,0,1),pointA=addScaled(a0,u,s);
    return Object.freeze({pointA:Object.freeze(pointA),pointB:Object.freeze({...b0}),s,t:0,distanceSq:lengthSq(sub(pointA,b0))});
  }
  if(sD<=EPSILON){sN=0;sD=1;tN=ee;tD=cc;}
  else{sN=bb*ee-cc*dd;tN=aa*ee-bb*dd;if(sN<0){sN=0;tN=ee;tD=cc;}else if(sN>sD){sN=sD;tN=ee+bb;tD=cc;}}
  if(tN<0){tN=0;if(-dd<0)sN=0;else if(-dd>aa)sN=sD;else{sN=-dd;sD=aa;}}
  else if(tN>tD){tN=tD;const value=-dd+bb;if(value<0)sN=0;else if(value>aa)sN=sD;else{sN=value;sD=aa;}}
  const s=Math.abs(sN)<EPSILON?0:sN/sD,t=Math.abs(tN)<EPSILON?0:tN/tD;
  const pointA=addScaled(a0,u,s),pointB=addScaled(b0,v,t);
  return Object.freeze({pointA:Object.freeze(pointA),pointB:Object.freeze(pointB),s,t,distanceSq:lengthSq(sub(pointA,pointB))});
}

export function distanceSegmentToSegmentSq(a0,a1,b0,b1){
  return closestPointsBetweenSegments(a0,a1,b0,b1).distanceSq;
}

function assertRadius(radius,name){
  if(!Number.isFinite(radius)||radius<0)throw new RangeError(name+" must be non-negative");
}

export function capsulesIntersect(a,b){
  if(!a||!b)throw new TypeError("two capsules are required");
  assertRadius(a.radius,"a.radius");assertRadius(b.radius,"b.radius");
  const distanceSq=distanceSegmentToSegmentSq(a.start,a.end,b.start,b.end);
  const radius=a.radius+b.radius;
  return Object.freeze({intersects:distanceSq<=radius*radius,distanceSq,combinedRadius:radius});
}

export function sweptSphereIntersectsCapsule(sweep,capsule){
  if(!sweep||!capsule)throw new TypeError("sweep and capsule are required");
  assertRadius(sweep.radius,"sweep.radius");assertRadius(capsule.radius,"capsule.radius");
  const closest=closestPointsBetweenSegments(sweep.from,sweep.to,capsule.start,capsule.end);
  const combinedRadius=sweep.radius+capsule.radius,radiusSq=combinedRadius*combinedRadius;
  if(closest.distanceSq>radiusSq){
    return Object.freeze({intersects:false,distanceSq:closest.distanceSq,combinedRadius,contactFraction:null,contactPoint:null});
  }
  const delta=sub(sweep.to,sweep.from);
  const distanceAt=fraction=>distancePointToSegmentSq(addScaled(sweep.from,delta,fraction),capsule.start,capsule.end);
  const minimumFraction=clamp(closest.s,0,1);
  let contactFraction=0;
  if(distanceAt(0)>radiusSq){
    let low=0,high=minimumFraction;
    for(let i=0;i<24;i++){
      const mid=(low+high)*.5;
      if(distanceAt(mid)<=radiusSq)high=mid;
      else low=mid;
    }
    contactFraction=high;
  }
  const contactPoint=addScaled(sweep.from,delta,contactFraction);
  const capsulePoint=closestPointOnSegment(contactPoint,capsule.start,capsule.end);
  return Object.freeze({
    intersects:true,distanceSq:closest.distanceSq,combinedRadius,
    contactFraction,contactPoint:Object.freeze(contactPoint),capsulePoint
  });
}

export function sweptSpheresIntersect(a,b){
  if(!a||!b)throw new TypeError("two sphere sweeps are required");
  assertPoint(a.from,"a.from");assertPoint(a.to,"a.to");
  assertPoint(b.from,"b.from");assertPoint(b.to,"b.to");
  assertRadius(a.radius,"a.radius");assertRadius(b.radius,"b.radius");
  const relativeStart=sub(a.from,b.from);
  const relativeEnd=sub(a.to,b.to);
  const relativeDelta=sub(relativeEnd,relativeStart);
  const radius=a.radius+b.radius,radiusSq=radius*radius;
  const pointAt=t=>addScaled(relativeStart,relativeDelta,t);
  const distanceAt=t=>lengthSq(pointAt(t));
  const deltaLengthSq=lengthSq(relativeDelta);
  const closestFraction=deltaLengthSq>EPSILON
    ?clamp(-dot(relativeStart,relativeDelta)/deltaLengthSq,0,1)
    :0;
  const closestDistanceSq=distanceAt(closestFraction);
  if(closestDistanceSq>radiusSq){
    return Object.freeze({intersects:false,contactFraction:null,distanceSq:closestDistanceSq,combinedRadius:radius,pointA:null,pointB:null});
  }
  let contactFraction=0;
  if(distanceAt(0)>radiusSq){
    let low=0,high=closestFraction;
    for(let i=0;i<24;i++){
      const mid=(low+high)*.5;
      if(distanceAt(mid)<=radiusSq)high=mid;
      else low=mid;
    }
    contactFraction=high;
  }
  const pointA=addScaled(a.from,sub(a.to,a.from),contactFraction);
  const pointB=addScaled(b.from,sub(b.to,b.from),contactFraction);
  return Object.freeze({
    intersects:true,contactFraction,distanceSq:closestDistanceSq,combinedRadius:radius,
    pointA:Object.freeze(pointA),pointB:Object.freeze(pointB)
  });
}
