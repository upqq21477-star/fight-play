const finiteInteger=value=>Number.isFinite(value)?Math.max(0,Math.floor(value)):null;

export function getTouchControlProfile(maxTouchPoints){
  const count=finiteInteger(maxTouchPoints);
  if(count===null||count===0){
    return Object.freeze({tier:"UNKNOWN",reportedPoints:count,maxPointers:4,allowTurn:true,simultaneousHands:2,label:"多點能力未知；完整控制可用，需實機確認"});
  }
  if(count>=4){
    return Object.freeze({tier:"FOUR_POINT",reportedPoints:count,maxPointers:4,allowTurn:true,simultaneousHands:2,label:"四點控制"});
  }
  if(count===3){
    return Object.freeze({tier:"THREE_POINT",reportedPoints:count,maxPointers:3,allowTurn:true,simultaneousHands:1,label:"三點降級：MOVE＋TURN＋單手"});
  }
  if(count===2){
    return Object.freeze({tier:"TWO_POINT",reportedPoints:count,maxPointers:2,allowTurn:false,simultaneousHands:1,label:"兩點降級：MOVE＋單手；轉向停用"});
  }
  return Object.freeze({tier:"SINGLE_POINT",reportedPoints:count,maxPointers:1,allowTurn:false,simultaneousHands:0,label:"單點模式：一次一個控制角色"});
}
