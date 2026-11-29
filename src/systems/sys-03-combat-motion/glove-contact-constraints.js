/*
 * 拳套碰撞停止（v10）：純函式，全部在玩家的靜態控制座標（相機基準座標）中計算。
 * 1. 兩隻拳套不互穿；拳套不穿過另一隻手的前臂。優先權低的手讓位，同優先權各讓一半。
 * 2. 拳套不穿進對手（頭、身體、手臂、拳套）：沿「肩膀 → 拳套」這條線退回到表面，
 *    看起來就是拳停在對方身上，而不是側滑或穿過去。
 * 3. 拳套不貼進自己的臉（相機近平面）。
 * 判定用的命中半徑比這裡的外觀半徑大，所以先判到命中、後停在表面，戰鬥結算不受影響。
 */

export const GLOVE_CONTACT = Object.freeze({
  gloveRadius: 0.15,
  forearmRadius: 0.075,
  forearmLength: 0.40,
  allowance: 0.01,
  minForward: 0.30,
  iterations: 2
});

const HANDS = ["L", "R"];
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = a => Math.hypot(a.x, a.y, a.z);
const lerp3 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

function point(value, label) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y) || !Number.isFinite(value.z)) {
    throw new TypeError(label + " must be a finite {x,y,z}");
  }
  return { x: value.x, y: value.y, z: value.z };
}

export function closestPointOnSegment(p, a, b) {
  const ab = sub(b, a);
  const denom = dot(ab, ab);
  const t = denom > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / denom)) : 0;
  return add(a, mul(ab, t));
}

/** Penetration depth of a sphere (center p, radius r) into capsule obstacle {a,b,r}. <=0 means clear. */
export function penetration(p, radius, obstacle) {
  const c = closestPointOnSegment(p, obstacle.a, obstacle.b);
  return radius + obstacle.r - len(sub(p, c));
}

function deepest(p, radius, obstacles, allowance) {
  let best = null;
  for (const obstacle of obstacles) {
    const depth = penetration(p, radius, obstacle) - allowance;
    if (depth > 0 && (!best || depth > best.depth)) best = { obstacle, depth };
  }
  return best;
}

/**
 * 沿 anchor→point 退回到第一個不穿模的位置（二分搜尋）。
 * anchor 本身就在障礙物裡（貼太近）時，改成從障礙物中心線往外推。
 */
export function pushOutAlongLine({ point: rawPoint, anchor: rawAnchor, obstacles, radius = GLOVE_CONTACT.gloveRadius, allowance = GLOVE_CONTACT.allowance }) {
  let p = point(rawPoint, "point");
  let anchor = point(rawAnchor, "anchor");
  if (!Array.isArray(obstacles) || !obstacles.length) return { point: p, contact: null };
  const hit = deepest(p, radius, obstacles, allowance);
  if (!hit) return { point: p, contact: null };
  // 起點只是稍微貼進表面（上一格停在表面、對手又靠過來一點）：先把起點推出來再沿線找，
  // 不要直接對終點做徑向推出（v10 的錯誤：直拳會從護架後面被推到頭的表面，穿過手臂）。
  if (deepest(anchor, radius, obstacles, allowance)) {
    const cleared = radialPushOut(anchor, radius, obstacles, allowance);
    if (!deepest(cleared, radius, obstacles, allowance) && len(sub(cleared, anchor)) < 0.08) anchor = cleared;
  }
  if (!deepest(anchor, radius, obstacles, allowance)) {
    // 從肩膀往拳套走，找「第一次」碰到的表面（避免停在對方身體另一側）
    const STEPS = 48;
    let lo = 0, hi = 1, first = hit;
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS;
      const h = deepest(lerp3(anchor, p, t), radius, obstacles, allowance);
      if (h) { hi = t; first = h; break; }
      lo = t;
    }
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const h = deepest(lerp3(anchor, p, mid), radius, obstacles, allowance);
      if (h) { hi = mid; first = h; } else lo = mid;
    }
    // 回報「真正停在上面」的那個障礙物，不是終點最深的那個
    return { point: lerp3(anchor, p, lo), contact: first.obstacle.id || "OBSTACLE" };
  }
  return { point: radialPushOut(p, radius, obstacles, allowance), contact: hit.obstacle.id || "OBSTACLE" };
}

/** 從障礙物中心線往外推到不穿模（安全網：對手往拳套靠過來、或前一步沒完全解掉時用）。 */
export function radialPushOut(rawPoint, radius, obstacles, allowance = GLOVE_CONTACT.allowance) {
  let p = point(rawPoint, "point");
  for (let i = 0; i < 6; i++) {
    const worst = deepest(p, radius, obstacles, allowance);
    if (!worst) break;
    const c = closestPointOnSegment(p, worst.obstacle.a, worst.obstacle.b);
    let n = sub(p, c);
    const d = len(n);
    n = d > 1e-9 ? mul(n, 1 / d) : { x: 0, y: 0, z: 1 };
    p = add(p, mul(n, worst.depth + 1e-6));
  }
  return p;
}

function forearmSegment(wrist, shoulder, length) {
  const toShoulder = sub(shoulder, wrist);
  const d = len(toShoulder);
  const dir = d > 1e-9 ? mul(toShoulder, 1 / d) : { x: 0, y: 0, z: 1 };
  return { a: wrist, b: add(wrist, mul(dir, Math.min(length, d))) };
}

function shiftShares(pa, pb) {
  if (pa > pb) return [0, 1];
  if (pb > pa) return [1, 0];
  return [0.5, 0.5];
}

/** 兩手互不穿：拳套對拳套、拳套對另一手前臂。回傳新目標與哪隻手被推開。 */
export function separateHands({ targets, priority = { L: 1, R: 1 }, shoulders, config = GLOVE_CONTACT }) {
  const t = { L: point(targets.L, "targets.L"), R: point(targets.R, "targets.R") };
  const s = { L: point(shoulders.L, "shoulders.L"), R: point(shoulders.R, "shoulders.R") };
  const moved = { L: false, R: false };
  const r = config.gloveRadius;
  for (let iter = 0; iter < config.iterations; iter++) {
    // 拳套對拳套
    let n = sub(t.R, t.L);
    let d = len(n);
    const minGap = 2 * r;
    if (d < minGap) {
      n = d > 1e-6 ? mul(n, 1 / d) : { x: 1, y: 0, z: 0 };
      const depth = minGap - d;
      const [shareL, shareR] = shiftShares(priority.L, priority.R);
      if (shareL) { t.L = sub(t.L, mul(n, depth * shareL)); moved.L = true; }
      if (shareR) { t.R = add(t.R, mul(n, depth * shareR)); moved.R = true; }
    }
    // 拳套對另一手前臂
    for (const hand of HANDS) {
      const other = hand === "L" ? "R" : "L";
      const seg = forearmSegment(t[other], s[other], config.forearmLength);
      const c = closestPointOnSegment(t[hand], seg.a, seg.b);
      let away = sub(t[hand], c);
      d = len(away);
      const depth = r + config.forearmRadius - d;
      if (depth <= 0) continue;
      away = d > 1e-6 ? mul(away, 1 / d) : { x: hand === "L" ? -1 : 1, y: 0, z: 0 };
      if (priority[hand] > priority[other]) {
        t[other] = sub(t[other], mul(away, depth)); moved[other] = true;
      } else if (priority[other] > priority[hand]) {
        t[hand] = add(t[hand], mul(away, depth)); moved[hand] = true;
      } else {
        t[hand] = add(t[hand], mul(away, depth / 2));
        t[other] = sub(t[other], mul(away, depth / 2));
        moved[hand] = moved[other] = true;
      }
    }
  }
  return { targets: t, moved };
}

/**
 * 完整一步：兩手互不穿 → 拳套停在對手表面 → 不貼臉。
 * shoulderFor(hand, target) 回傳該目標下（含肩腰前送）的肩膀位置，用來決定退回的方向。
 */
export function constrainPlayerGloves({ targets, priority, shoulderFor, reachFor = (hand, t) => t, obstacles = [], previous = null, previousContacts = null, holdOn = ["HEAD", "TORSO"], config = GLOVE_CONTACT }) {
  if (typeof shoulderFor !== "function") throw new TypeError("shoulderFor must be a function");
  // 先換成手臂真的伸得到的位置，碰撞檢查才會和最後畫出來的拳套一致
  const reach = { L: reachFor("L", point(targets.L, "targets.L")), R: reachFor("R", point(targets.R, "targets.R")) };
  const shoulders = { L: shoulderFor("L", reach.L), R: shoulderFor("R", reach.R) };
  const separated = separateHands({ targets: reach, priority, shoulders, config });
  const out = { L: reachFor("L", separated.targets.L), R: reachFor("R", separated.targets.R) };
  const contacts = { L: null, R: null };
  // 伸得到才算數：收回到手臂伸得到的位置，再對頭與身體做徑向安全推出。
  // 安全網只針對頭與身體（最容易看到穿模的地方）；對方手臂上的接觸交給命中判定的「被攔截」處理，
  // 否則徑向推開會把直拳推進護架、拳反而打不出去（實測直拳命中 5→1）。
  const body = obstacles.filter(o => holdOn.includes(o.id));
  const settle = (hand, start) => {
    let q = start;
    for (let i = 0; i < 3; i++) q = radialPushOut(reachFor(hand, q), config.gloveRadius, body, config.allowance);
    q = reachFor(hand, q);
    if (deepest(q, config.gloveRadius, body, config.allowance)) {
      // 伸得到與不穿模互相衝突（對手貼很近）：保持拳的高度與左右，只往自己這邊收。
      // 不沿肩膀連線收，因為肩膀較低，會把拳壓進對方護架（實測直拳命中 4→0）。
      const back = { x: q.x, y: q.y, z: -config.minForward };
      q = reachFor(hand, pushOutAlongLine({ point: q, anchor: back, obstacles: body, radius: config.gloveRadius, allowance: config.allowance }).point);
    }
    return q;
  };
  for (const hand of HANDS) {
    // 連續性：上一格已經打在頭或身體上，就從上一格位置掃過來，停在原本碰到的那一面
    // （勾拳打到頭側就留在頭側，不會被重新算回護架前方而跳位）。
    // 其他情況（還沒碰到、或卡在對方手臂上）每格沿「肩膀→拳路」重算，拳可以順著護架邊緣滑過去。
    const prev = previous && previous[hand];
    const heldOnBody = previousContacts && holdOn.includes(previousContacts[hand]);
    const prevClear = heldOnBody && prev && Number.isFinite(prev.x) && Number.isFinite(prev.y) && Number.isFinite(prev.z) &&
      !obstacles.some(o => penetration(prev, config.gloveRadius, o) - config.allowance > 0.01);
    const anchor = prevClear ? { x: prev.x, y: prev.y, z: prev.z } : shoulderFor(hand, out[hand]);
    const result = pushOutAlongLine({ point: out[hand], anchor, obstacles, radius: config.gloveRadius, allowance: config.allowance });
    let q = settle(hand, result.point);
    out[hand] = q;
    contacts[hand] = result.contact;
    if (out[hand].z > -config.minForward) out[hand] = { ...out[hand], z: -config.minForward };
  }
  // 兩拳同時停在對手臉上時會被推回同一點：最後再分開一次，分開後再確認沒推進對手
  for (let pass = 0; pass < 5; pass++) {
    const again = separateHands({ targets: out, priority, shoulders: { L: shoulderFor("L", out.L), R: shoulderFor("R", out.R) }, config });
    if (!again.moved.L && !again.moved.R) break;
    for (const hand of HANDS) {
      if (!again.moved[hand]) continue;
      let q = settle(hand, again.targets[hand]);
      if (q.z > -config.minForward) q = { ...q, z: -config.minForward };
      out[hand] = q;
      separated.moved[hand] = true;
    }
  }
  return { targets: out, contacts, separated: separated.moved };
}
