const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));
const wrapAngle=value=>{while(value>Math.PI)value-=Math.PI*2;while(value<-Math.PI)value+=Math.PI*2;return value;};

export function captureRenderState({player,enemy}){
  if(!player||!enemy)throw new TypeError("player and enemy render sources are required");
  const values=[player.x,player.z,player.facing,enemy.x,enemy.z];
  if(!values.every(Number.isFinite))throw new TypeError("render source coordinates must be finite");
  return Object.freeze({
    player:Object.freeze({x:player.x,z:player.z,facing:player.facing}),
    enemy:Object.freeze({x:enemy.x,z:enemy.z})
  });
}

export function interpolateRenderState(previous,current,alpha){
  if(!current)return null;
  if(!previous)return current;
  const t=clamp(alpha,0,1);
  const angleDelta=wrapAngle(current.player.facing-previous.player.facing);
  return Object.freeze({
    player:Object.freeze({
      x:previous.player.x+(current.player.x-previous.player.x)*t,
      z:previous.player.z+(current.player.z-previous.player.z)*t,
      facing:wrapAngle(previous.player.facing+angleDelta*t)
    }),
    enemy:Object.freeze({
      x:previous.enemy.x+(current.enemy.x-previous.enemy.x)*t,
      z:previous.enemy.z+(current.enemy.z-previous.enemy.z)*t
    })
  });
}
