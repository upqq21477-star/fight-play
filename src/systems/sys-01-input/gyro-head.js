/*
 * 陀螺儀頭部追蹤（v12，實驗功能，預設關）：手機＝頭，參考手機 VR（Cardboard／magic window）。純函式，不碰 DOM。
 *
 * 來源與取捨（研究紀錄 14）：
 *   - Cardboard SDK：重新置中只歸零 yaw；頸部模型只改位置、不改方向；
 *     偏移向量 (0, 0.075, -0.080) 公尺，offset = R·v − (0, 0.075, 0)。
 *   - 手持玩法和戴頭盔不同：平常握姿不是水平，所以校正時把「整個姿勢」（含前後、左右）記成中立。
 *   - 頸部 7.5 公分在 15° 只移 2 公分，不夠閃拳，所以同一套算法改用「從腰部彎」的轉軸長度（可調）。
 *   - 不加平滑（VR 延遲目標 < 20 ms），只在算位移前扣掉死區。
 *   - 不用 yaw：遊戲自動面向對手。
 *
 * 輸入二選一：
 *   deviceorientation（瀏覽器已做感測融合，優先）：{alpha, beta, gamma}（度）
 *   devicemotion 備援：accelerationIncludingGravity {x, y, z}（只有重力，較不穩，會受手抖影響）
 * 兩種都換成「相對中立姿勢、在中立時手機座標系裡的旋轉向量」，再換到遊戲的左右／上下軸。
 */

export const GYRO_HEAD_DEFAULTS = Object.freeze({
  deadDeg: 2,          // 死區：比這小的歪斜不移動頭
  pivotCm: 55,         // 轉軸長度：從腰部彎（Cardboard 頸部模型是 7.5 公分）
  leanMaxCm: 18,       // 頭部最大側移
  duckMaxCm: 25,       // 頭部最大下沉
  fwdMaxCm: 15,        // v16：頭部最大前傾（往對手方向）
  slipCm: 9,           // 側移超過＝閃身
  duckCm: 12,          // v16：前傾超過這個距離、而且倒得夠快＝下潛（慢慢倒＝只是前傾）
  duckRate: 80,        // v16：下潛要的前倒速度（度／秒）
  driftSec: 0,         // 握姿自動回正的時間常數（秒）。預設 0＝關（企劃書 FS-16 規則 7：不自動慢慢回中）；要試再從齒輪打開
  driftZoneDeg: 9,     // v19：歪超過這個角度（＝故意閃身）不回正
  driftRate: 20,       // v19：轉動比這個快（度／秒）＝正在做動作，不回正
  viewPct: 100,        // 畫面跟著手機轉多少（100＝地平線跟真實世界一樣水平）
  invertRoll: false,
  invertPitch: false,
  gravityLowPass: 0.25, // 只用重力備援時的低通係數（每筆）
  gravityTilt: true    // v25：左右歪只看重力方向（不受朝向漂移、轉身影響）
});

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- 四元數（{x,y,z,w}） ----
export function quatMul(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}
export const quatConj = q => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export function quatFromAxisAngle(ax, ay, az, rad) {
  const n = Math.hypot(ax, ay, az) || 1, s = Math.sin(rad / 2) / n;
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(rad / 2) };
}

/** W3C Device Orientation：R = Rz(alpha)·Rx(beta)·Ry(gamma)，手機座標 → 地球座標。 */
export function quatFromDeviceOrientation(alpha, beta, gamma) {
  const qz = quatFromAxisAngle(0, 0, 1, (alpha || 0) * D2R);
  const qx = quatFromAxisAngle(1, 0, 0, beta * D2R);
  const qy = quatFromAxisAngle(0, 1, 0, gamma * D2R);
  return quatMul(quatMul(qz, qx), qy);
}

/** 反過來（測試與模擬用）：四元數 → W3C alpha/beta/gamma（Z-X'-Y''）。 */
export function deviceOrientationFromQuat(q) {
  const { x, y, z, w } = q;
  // 旋轉矩陣
  const m = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
  ];
  // R = Rz(a)Rx(b)Ry(g)：m[2][1] = sin b；m[2][0] = -cos b sin g；m[2][2] = cos b cos g；m[0][1] = -sin a cos b；m[1][1] = cos a cos b
  const beta = Math.asin(clamp(m[2][1], -1, 1));
  const gamma = Math.atan2(-m[2][0], m[2][2]);
  const alpha = Math.atan2(-m[0][1], m[1][1]);
  return { alpha: ((alpha * R2D) % 360 + 360) % 360, beta: beta * R2D, gamma: gamma * R2D };
}

/** 從 q0 轉到 q1 的旋轉，表示成 q0 當時手機座標系裡的旋轉向量（弧度）。 */
export function relativeRotationVector(q0, q1) {
  let r = quatMul(quatConj(q0), q1);
  if (r.w < 0) r = { x: -r.x, y: -r.y, z: -r.z, w: -r.w };
  const s = Math.hypot(r.x, r.y, r.z);
  if (s < 1e-9) return [0, 0, 0];
  const ang = 2 * Math.atan2(s, r.w);
  return [r.x / s * ang, r.y / s * ang, r.z / s * ang];
}

/** 重力備援：從中立重力轉到現在重力的最小旋轉 → 手機自己的旋轉向量（方向相反，因為重力在手機座標裡反著轉）。 */
export function rotationVectorFromGravity(g0, g1) {
  const n0 = Math.hypot(g0.x, g0.y, g0.z), n1 = Math.hypot(g1.x, g1.y, g1.z);
  if (n0 < 1e-6 || n1 < 1e-6) return [0, 0, 0];
  const a = [g0.x / n0, g0.y / n0, g0.z / n0], b = [g1.x / n1, g1.y / n1, g1.z / n1];
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const s = Math.hypot(...c), d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (s < 1e-9) return [0, 0, 0];
  const ang = Math.atan2(s, d);
  return [-c[0] / s * ang, -c[1] / s * ang, -c[2] / s * ang];
}

/**
 * 有效畫面角度：screen.orientation.angle，加上「直拿時遊戲整個畫面轉 90°」。
 * 遊戲的右方＝Rz(−角度)·手機 X；上方＝Rz(−角度)·手機 Y；Z 一律朝向玩家。
 */
export function effectiveScreenAngle(screenAngleDeg, cssRotated) {
  return (((screenAngleDeg || 0) + (cssRotated ? 90 : 0)) % 360 + 360) % 360;
}

/**
 * 旋轉向量 → 遊戲角度（度）
 *   rollRight：手機順時針轉（上緣往右）＝頭往右歪，正。
 *   pitchDown：手機上緣往外倒、螢幕朝上（像低頭看）＝頭往前低，正。
 *   yaw：只回報，不使用。
 */
export function gameAnglesFromRotation(v, effAngleDeg, cfg = GYRO_HEAD_DEFAULTS) {
  const a = -effAngleDeg * D2R;
  const right = [Math.cos(a), Math.sin(a), 0], up = [-Math.sin(a), Math.cos(a), 0];
  let rollRight = -v[2] * R2D;
  let pitchDown = -(v[0] * right[0] + v[1] * right[1]) * R2D;
  const yaw = (v[0] * up[0] + v[1] * up[1]) * R2D;
  if (cfg.invertRoll) rollRight = -rollRight;
  if (cfg.invertPitch) pitchDown = -pitchDown;
  return { rollRight, pitchDown, yaw };
}

/** 世界「上方」在手機座標裡的方向（單位向量）。和朝向（alpha）無關；靜止時等於 accelerationIncludingGravity 的方向。 */
export function upInDevice(q) {
  const { x, y, z, w } = q;
  return { x: 2 * (x * z - y * w), y: 2 * (y * z + x * w), z: 1 - 2 * (x * x + y * y) };
}

/**
 * v25：只用重力方向算歪斜（度）。u0＝中立時的上方向量、u1＝現在的。
 *   rollRight：繞螢幕法線轉（像方向盤），上緣往右＝正。pitchDown：螢幕更朝上（上緣往外倒）＝正。
 * 為什麼：deviceorientation 的朝向（alpha）沒有磁力計校正會慢慢漂，人也會轉身；手機斜著拿時，
 * 朝向變化有一部分會被舊算法（相對旋轉向量）算成「左右歪」，回正後畫面還是歪的。重力方向不會漂。
 * 手機接近平放（螢幕朝天）時量不到繞法線的轉動：沿用上一次的 roll（holdRoll）。
 */
export function tiltFromUp(u0, u1, holdRoll = 0) {
  const p0 = Math.hypot(u0.x, u0.y), p1 = Math.hypot(u1.x, u1.y);
  const n0 = Math.hypot(p0, u0.z) || 1, n1 = Math.hypot(p1, u1.z) || 1;
  let rollRight = holdRoll, rollValid = false;
  if (p0 / n0 >= 0.26 && p1 / n1 >= 0.26) {
    const d = Math.atan2(u0.x, u0.y) - Math.atan2(u1.x, u1.y);
    rollRight = Math.atan2(Math.sin(d), Math.cos(d)) * R2D; rollValid = true;
  }
  const pitchDown = (Math.atan2(u1.z, p1) - Math.atan2(u0.z, p0)) * R2D;
  return { rollRight, pitchDown, rollValid };
}

const soft = (deg, dead) => Math.sign(deg) * Math.max(0, Math.abs(deg) - dead);

/**
 * 角度 → 頭部位移（公尺）與畫面旋轉（弧度）。
 * 側移用轉軸模型：L·sin(roll)（Cardboard 頸部模型同式，只是 L 換成腰部轉軸）。
 * v16 前傾（使用者 2026-11-29：前傾也用陀螺儀）：頭往前 L·sin(pitch)（上限 fwdMaxCm），
 * 同時自然下沉 L·(1−cos(pitch))。後仰不動。v12～v15 是把前傾全部換成下沉、不往前。
 */
export function headPoseFromAngles(angles, cfg = GYRO_HEAD_DEFAULTS) {
  const c = { ...GYRO_HEAD_DEFAULTS, ...cfg };
  const L = c.pivotCm / 100;
  const r = soft(angles.rollRight, c.deadDeg) * D2R;
  const p = Math.max(0, soft(angles.pitchDown, c.deadDeg)) * D2R;
  const lateral = clamp(L * Math.sin(r), -c.leanMaxCm / 100, c.leanMaxCm / 100);
  const forward = clamp(L * Math.sin(p), 0, c.fwdMaxCm / 100);
  const drop = clamp(L * (1 - Math.cos(p)), 0, c.duckMaxCm / 100);
  const k = c.viewPct / 100;
  return {
    lateral, forward, drop,
    viewRoll: -angles.rollRight * D2R * k,  // three.js camera.rotateZ：負＝往右歪（地平線保持水平）
    viewPitch: -angles.pitchDown * D2R * k  // camera.rotateX：負＝往下看
  };
}

export function createGyroHeadState() {
  return { source: null, q: null, g: null, neutralQ: null, neutralG: null, count: 0, lastT: null, slipArmed: true, duckArmed: true, hist: [] };
}

/** 收一筆感測資料。sample = {t, alpha, beta, gamma} 或 {t, gx, gy, gz}。 */
export function pushGyroSample(state, sample, cfg = GYRO_HEAD_DEFAULTS) {
  const c = { ...GYRO_HEAD_DEFAULTS, ...cfg };
  const next = { ...state, count: state.count + 1, lastT: sample.t };
  if (Number.isFinite(sample.beta) && Number.isFinite(sample.gamma)) {
    next.source = "orientation";
    next.q = quatFromDeviceOrientation(sample.alpha, sample.beta, sample.gamma);
  } else if (Number.isFinite(sample.gx) && Number.isFinite(sample.gy) && Number.isFinite(sample.gz)) {
    if (state.source === "orientation") return { ...next, count: state.count }; // 有融合資料時忽略重力
    next.source = "gravity";
    const k = state.g ? c.gravityLowPass : 1;
    const g0 = state.g || { x: sample.gx, y: sample.gy, z: sample.gz };
    next.g = { x: g0.x + (sample.gx - g0.x) * k, y: g0.y + (sample.gy - g0.y) * k, z: g0.z + (sample.gz - g0.z) * k };
  } else {
    return { ...next, count: state.count };
  }
  return next;
}

// 重新置中那一刻＝角度 0（之後算角速度的起點）
const neutralHist = state => (Number.isFinite(state.lastT) ? [{ t: state.lastT, roll: 0, pitch: 0, yaw: 0 }] : []);

/** 把目前姿勢記成中立（校正／重新置中）。沒有資料時回傳原狀態。 */
export function recenterGyroHead(state) {
  if (state.source === "orientation" && state.q) return { ...state, neutralQ: state.q, neutralG: null, slipArmed: true, duckArmed: true, hist: neutralHist(state), base: { roll: 0, pitch: 0 }, baseT: state.lastT };
  if (state.source === "gravity" && state.g) return { ...state, neutralG: state.g, neutralQ: null, slipArmed: true, duckArmed: true, hist: neutralHist(state), base: { roll: 0, pitch: 0 }, baseT: state.lastT };
  return state;
}

export function isCalibrated(state) {
  return !!((state.source === "orientation" && state.neutralQ) || (state.source === "gravity" && state.neutralG));
}

/** 相對中立的旋轉向量；還沒校正時回傳 null。 */
export function currentRotation(state) {
  if (state.source === "orientation" && state.neutralQ && state.q) return relativeRotationVector(state.neutralQ, state.q);
  if (state.source === "gravity" && state.neutralG && state.g) return rotationVectorFromGravity(state.neutralG, state.g);
  return null;
}

/**
 * 角速度（度／秒）：最近一段角度紀錄裡，和約 windowMs 之前那一筆相比。
 * turnRight：手機像轉頭一樣往右轉（繞螢幕的上下軸）＝身體往右轉，正。yaw 正＝往左轉（右手定則，螢幕法線朝使用者）。
 */
export function gyroRates(hist, windowMs = 100) {
  const zero = { rollRight: 0, pitchDown: 0, turnRight: 0 };
  if (!hist || hist.length < 2) return zero;
  const last = hist[hist.length - 1];
  let ref = hist[0];
  for (const h of hist) { if (h.t <= last.t - windowMs) ref = h; else break; }
  const dt = (last.t - ref.t) / 1000;
  if (dt <= 0.004) return zero;
  return { rollRight: (last.roll - ref.roll) / dt, pitchDown: (last.pitch - ref.pitch) / dt, turnRight: -(last.yaw - ref.yaw) / dt };
}

/**
 * 每幀讀取：角度、頭部姿勢、角速度，與閃身／下潛觸發（超過門檻觸發一次；回到門檻一半以內才重新上膛）。
 * v16 下潛：前傾超過 duckCm 而且前倒速度 ≥ duckRate；慢慢倒下去只是前傾，不會下潛。
 */
export function readGyroHead(state, effAngleDeg, cfg = GYRO_HEAD_DEFAULTS) {
  const c = { ...GYRO_HEAD_DEFAULTS, ...cfg };
  const v = currentRotation(state);
  if (!v) return { state, valid: false, angles: { rollRight: 0, pitchDown: 0, yaw: 0 }, pose: { lateral: 0, forward: 0, drop: 0, viewRoll: 0, viewPitch: 0 }, rates: { rollRight: 0, pitchDown: 0, turnRight: 0 }, slip: 0, duck: false };
  const raw = gameAnglesFromRotation(v, effAngleDeg, c);
  const next = { ...state };
  if (c.gravityTilt) {
    // v25：左右歪改用重力方向算（朝向漂移、轉身不會變成歪斜，而且斜著拿也是 1:1）。
    // 前後倒照舊用相對旋轉（朝向變化對它幾乎沒有影響，而且側躺著玩也量得到）。手機接近平放時量不到，退回舊算法。
    const u0 = state.source === "orientation" ? upInDevice(state.neutralQ) : state.neutralG;
    const u1 = state.source === "orientation" ? upInDevice(state.q) : state.g;
    const tl = tiltFromUp(u0, u1, 0);
    if (tl.rollValid) raw.rollRight = c.invertRoll ? -tl.rollRight : tl.rollRight;
  }
  const t = Number.isFinite(state.lastT) ? state.lastT : 0;
  const hist = (state.hist || []).filter(h => h.t >= t - 300 && h.t <= t);
  if (!hist.length || hist[hist.length - 1].t !== t) hist.push({ t, roll: raw.rollRight, pitch: raw.pitchDown, yaw: raw.yaw });
  next.hist = hist;
  const rates = gyroRates(hist);
  // v19 握姿漂移補償：人玩久了手機會慢慢歪掉（不會一直維持校正時的角度）。
  // 手機拿穩（轉得慢）而且歪得不多（還不到閃身）時，把中立慢慢拉向現在的角度；快速歪（閃身）或歪很多時不動。
  const base = state.base ? { ...state.base } : { roll: 0, pitch: 0 };
  const dt = Number.isFinite(state.baseT) ? clamp((t - state.baseT) / 1000, 0, 0.1) : 0;
  if (c.driftSec > 0 && dt > 0) {
    const k = 1 - Math.exp(-dt / c.driftSec);
    const steady = Math.abs(rates.rollRight) < c.driftRate && Math.abs(rates.pitchDown) < c.driftRate;
    if (steady && Math.abs(raw.rollRight - base.roll) < c.driftZoneDeg) base.roll += (raw.rollRight - base.roll) * k;
    if (steady && Math.abs(raw.pitchDown - base.pitch) < c.driftZoneDeg) base.pitch += (raw.pitchDown - base.pitch) * k;
  }
  next.base = base; next.baseT = t;
  const angles = { rollRight: raw.rollRight - base.roll, pitchDown: raw.pitchDown - base.pitch, yaw: raw.yaw };
  const pose = headPoseFromAngles(angles, c);
  let slip = 0, duck = false;
  const latCm = pose.lateral * 100, fwdCm = pose.forward * 100;
  if (next.slipArmed && Math.abs(latCm) >= c.slipCm) { slip = Math.sign(latCm); next.slipArmed = false; }
  else if (!next.slipArmed && Math.abs(latCm) <= c.slipCm / 2) next.slipArmed = true;
  if (next.duckArmed && fwdCm >= c.duckCm && rates.pitchDown >= c.duckRate) { duck = true; next.duckArmed = false; }
  else if (!next.duckArmed && fwdCm <= c.duckCm / 2) next.duckArmed = true;
  return { state: next, valid: true, angles, pose, rates, slip, duck };
}

/**
 * 校正用：最近一段時間的晃動量（度）。samples = [{t, v:[x,y,z]}]（相對任一固定參考的旋轉向量）。
 * 回傳窗口內兩兩最大角距離的近似（對第一筆的最大偏差 ×2 上限）。
 */
export function stillnessDeg(samples, windowMs, nowT) {
  const inWin = samples.filter(s => s.t >= nowT - windowMs);
  if (inWin.length < 2 || inWin[0].t > nowT - windowMs * 0.9) return Infinity;
  const ref = inWin[0].v;
  let m = 0;
  for (const s of inWin) m = Math.max(m, Math.hypot(s.v[0] - ref[0], s.v[1] - ref[1], s.v[2] - ref[2]));
  return m * R2D;
}

/** 目前姿勢相對「某個參考姿勢」的旋轉向量（校正時判斷是否靜止用）。 */
export function rotationFromReference(state, ref) {
  if (state.source === "orientation" && state.q && ref.q) return relativeRotationVector(ref.q, state.q);
  if (state.source === "gravity" && state.g && ref.g) return rotationVectorFromGravity(ref.g, state.g);
  return null;
}
