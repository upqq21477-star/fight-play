export class FixedStepClock{
  constructor({stepSeconds=1/60,maxCatchUpSteps=5,maxFrameDelta=.25}={}){
    if(!Number.isFinite(stepSeconds)||stepSeconds<=0)throw new RangeError("stepSeconds must be positive");
    if(!Number.isInteger(maxCatchUpSteps)||maxCatchUpSteps<1)throw new RangeError("maxCatchUpSteps must be a positive integer");
    if(!Number.isFinite(maxFrameDelta)||maxFrameDelta<=0)throw new RangeError("maxFrameDelta must be positive");
    this.stepSeconds=stepSeconds;this.maxCatchUpSteps=maxCatchUpSteps;this.maxFrameDelta=maxFrameDelta;
    this.accumulator=0;this.totalSteps=0;this.droppedSeconds=0;
  }
  reset(){this.accumulator=0;}
  advance(frameDelta,paused=false){
    if(paused){this.reset();return Object.freeze({steps:0,alpha:0,droppedSeconds:0,paused:true});}
    const safeDelta=Number.isFinite(frameDelta)?Math.max(0,frameDelta):0;
    const accepted=Math.min(safeDelta,this.maxFrameDelta);
    let dropped=Math.max(0,safeDelta-accepted);
    this.accumulator+=accepted;
    let steps=Math.min(Math.floor(this.accumulator/this.stepSeconds),this.maxCatchUpSteps);
    this.accumulator-=steps*this.stepSeconds;
    if(this.accumulator>=this.stepSeconds){
      const retained=this.accumulator%this.stepSeconds;
      dropped+=this.accumulator-retained;
      this.accumulator=retained;
    }
    this.totalSteps+=steps;this.droppedSeconds+=dropped;
    return Object.freeze({steps,alpha:this.accumulator/this.stepSeconds,droppedSeconds:dropped,paused:false});
  }
}
