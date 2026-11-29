// 人體比例（v13 S1）：一個身高 H → 骨長、關節高度、寬度。玩家與對手共用。
// 來源與可信度（見研究紀錄 16）：
// - 上臂 0.170H、前臂 0.133H、手 0.108H：MotCo 上肢資料（平均身高 185.05 cm：31.476／24.56／19.938 cm）【已驗證】
// - 肩高 0.818H、下巴 0.870H、眼 0.936H、胸 0.720H、髖（大轉子）0.530H、膝 0.285H、踝 0.039H、
//   肩寬（肩峰間）0.259H、髖寬 0.191H、頭高 0.130H：Drillis & Contini 1966 常用比例【推測：原文沒讀到，是常用引用值】
// 風格只允許調頭的大小（headScale），骨長一律照人體。
export const HUMAN_RATIOS = Object.freeze({
  shoulderHeight: 0.818,
  chinHeight: 0.870,
  eyeHeight: 0.936,
  chestHeight: 0.720,
  hipHeight: 0.530,
  kneeHeight: 0.285,
  ankleHeight: 0.039,
  shoulderBreadth: 0.259,
  hipBreadth: 0.191,
  headHeight: 0.130,
  upperArm: 0.170,
  forearm: 0.133,
  hand: 0.108
});

// 不是比例表裡的項目，用一般解剖常識估的值【推測】
const ESTIMATES = Object.freeze({
  shoulderJointInset: 0.040,   // 肩關節中心在肩峰內側約 4 cm
  hipJointFraction: 0.50,      // 兩髖關節中心距 ≈ 髖寬的一半
  headBreadthToHeight: 0.66,   // 頭寬／頭高
  headDepthToHeight: 0.85,     // 頭前後／頭高
  chestBreadthToShoulder: 0.70,
  chestDepthToBreadth: 0.70,
  gloveCenterFromWrist: 0.35   // 拳套中心在手腕往外 0.35 個手長
});

const finitePositive = (value, name) => {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(name + " must be a positive number");
  return value;
};

export function bodyFromHeight(height, { headScale = 1 } = {}) {
  const H = finitePositive(height, "height");
  finitePositive(headScale, "headScale");
  const r = HUMAN_RATIOS, e = ESTIMATES;
  const shoulderY = r.shoulderHeight * H;
  const chinY = r.chinHeight * H;
  const headHeight = r.headHeight * H;
  const headCenterY = chinY + headHeight / 2;
  const hipY = r.hipHeight * H;
  const kneeY = r.kneeHeight * H;
  const ankleY = r.ankleHeight * H;
  const upperArm = r.upperArm * H;
  const forearm = r.forearm * H;
  const hand = r.hand * H;
  const shoulderHalfWidth = r.shoulderBreadth * H / 2 - e.shoulderJointInset;
  const chestHalfWidth = r.shoulderBreadth * H / 2 * e.chestBreadthToShoulder;
  return Object.freeze({
    height: H,
    headScale,
    shoulderY,
    chinY,
    eyeY: r.eyeHeight * H,
    chestY: r.chestHeight * H,
    hipY,
    kneeY,
    ankleY,
    headCenterY,
    headRadii: Object.freeze({
      x: headHeight * e.headBreadthToHeight / 2 * headScale,
      y: headHeight / 2 * headScale,
      z: headHeight * e.headDepthToHeight / 2 * headScale
    }),
    shoulderHalfWidth,
    hipHalfWidth: r.hipBreadth * H / 2 * e.hipJointFraction,
    chestHalfWidth,
    chestHalfDepth: chestHalfWidth * e.chestDepthToBreadth,
    upperArm,
    forearm,
    hand,
    // 肩到拳套中心的「前臂段」：前臂＋一部分手長（IK 用）
    forearmToGlove: forearm + hand * e.gloveCenterFromWrist,
    armReach: upperArm + forearm + hand * e.gloveCenterFromWrist,
    thigh: hipY - kneeY,
    shank: kneeY - ankleY
  });
}
