import { POSE_JOINT_GROUPS } from "./pose-resolver.js";

const HANDS = Object.freeze(["L", "R"]);
const EPSILON = 1e-9;
const MIN_REACH_MARGIN = 1e-4;

/*
 * Body-anchored first-person arm profile (2026-11-29, v10).
 * - Camera baseline: y=1.61, lookAt drops 0.27 over 4 units (static pitch).
 * - Shoulders are fixed to the torso in the static control frame instead of
 *   sliding 0.50 behind the glove. Long strikes are carried by a bounded
 *   torso drive (shoulder/hip rotation + weight transfer) toward the target.
 * - Bones never stretch: beyond comfortReach + maxBodyDrive the glove
 *   saturates and reachStatus reports TOO_FAR.
 * Runtime camera effects never enter this module.
 */
const CAMERA_BASELINE = Object.freeze({
  height: 1.61,
  lookAtDistance: 4,
  lookAtVerticalDrop: 0.27
});
const INITIAL_CONTROL_HAND_TARGETS = Object.freeze({
  L: Object.freeze({ x: -0.27, y: 0.02, z: -0.50 }),
  R: Object.freeze({ x: 0.27, y: 0.02, z: -0.50 })
});
export const PLAYER_BODY_RIG = Object.freeze({
  // 肩膀在相機（眼睛）下方 0.29、外側 0.21、後方 0.10
  shoulderControl: Object.freeze({
    L: Object.freeze({ x: -0.21, y: -0.29, z: 0.10 }),
    R: Object.freeze({ x: 0.21, y: -0.29, z: 0.10 })
  }),
  upperLength: 0.42,
  forearmLength: 0.44,
  // 手臂伸到總長 93% 以內只靠手臂；再遠由肩腰前送補，最多 0.62 公尺
  comfortReachRatio: 0.93,
  maxBodyDrive: 0.62,
  driveAxisWeight: Object.freeze({ x: 0.35, y: 0.2, z: 1 }),
  // 手肘朝下、略向外、略向後
  elbowPole: Object.freeze({ x: 0.5, y: -0.8, z: 0.3 })
});

function finite(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
  return value;
}

function record(value, label, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be a plain object");
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError(label + " must be a plain object");
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") throw new TypeError(label + " must not contain symbol keys");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      throw new TypeError(label + "." + key + " must be a data property");
    }
    if (keys && !keys.includes(key)) throw new TypeError(label + " contains unsupported field " + key);
  }
  return value;
}

function vector3(value, label) {
  const v = record(value, label, ["x", "y", "z"]);
  return Object.freeze({
    x: finite(v.x, label + ".x"),
    y: finite(v.y, label + ".y"),
    z: finite(v.z, label + ".z")
  });
}

function cleanZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function subtract(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function scale(v, amount) {
  return { x: v.x * amount, y: v.y * amount, z: v.z * amount };
}
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}
function length(v) {
  return Math.hypot(v.x, v.y, v.z);
}
function normalize(v, label) {
  const magnitude = length(v);
  if (!Number.isFinite(magnitude) || magnitude < EPSILON) {
    throw new RangeError(label + " must have a non-zero finite length");
  }
  return scale(v, 1 / magnitude);
}
function freezeVector(v) {
  return Object.freeze({
    x: cleanZero(v.x),
    y: cleanZero(v.y),
    z: cleanZero(v.z)
  });
}

function controlDirectionToActorLocal(local, pitch) {
  const cosine = Math.cos(pitch);
  const sine = Math.sin(pitch);
  return {
    x: local.x,
    y: local.y * cosine + local.z * sine,
    z: -local.y * sine + local.z * cosine
  };
}

function controlPointToActorLocal(local, pitch) {
  const mapped = controlDirectionToActorLocal(local, pitch);
  return {
    x: mapped.x,
    y: CAMERA_BASELINE.height + mapped.y,
    z: mapped.z
  };
}

function quaternionFromUnitVectors(fromValue, toValue) {
  const from = normalize(fromValue, "rest segment");
  const to = normalize(toValue, "solved segment");
  const cosine = Math.max(-1, Math.min(1, dot(from, to)));
  if (cosine < -1 + 1e-10) {
    const candidates = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }];
    candidates.sort((a, b) => Math.abs(dot(a, from)) - Math.abs(dot(b, from)));
    const axis = normalize(cross(from, candidates[0]), "opposite-vector rotation axis");
    return Object.freeze({ x: axis.x, y: axis.y, z: axis.z, w: 0 });
  }
  const axis = cross(from, to);
  const q = { x: axis.x, y: axis.y, z: axis.z, w: 1 + cosine };
  const magnitude = Math.hypot(q.x, q.y, q.z, q.w);
  return Object.freeze({
    x: cleanZero(q.x / magnitude),
    y: cleanZero(q.y / magnitude),
    z: cleanZero(q.z / magnitude),
    w: cleanZero(q.w / magnitude)
  });
}

function choosePerpendicular(direction, pole) {
  const projected = subtract(pole, scale(direction, dot(pole, direction)));
  if (length(projected) >= EPSILON) return normalize(projected, "projected elbow pole");
  const axes = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }];
  axes.sort((a, b) => Math.abs(dot(a, direction)) - Math.abs(dot(b, direction)));
  return normalize(subtract(axes[0], scale(direction, dot(axes[0], direction))), "fallback elbow pole");
}

/**
 * Pure two-bone IK with explicit saturation.
 * It never stretches segments: unreachable targets are clamped to the nearest
 * reachable shell and reported through reachStatus.
 */
export function solveTwoBoneIK({
  shoulder,
  target,
  upperLength,
  forearmLength,
  pole
} = {}) {
  const origin = vector3(shoulder, "shoulder");
  const requested = vector3(target, "target");
  const elbowPole = vector3(pole, "pole");
  const upper = finite(upperLength, "upperLength");
  const forearm = finite(forearmLength, "forearmLength");
  if (upper <= 0 || forearm <= 0) throw new RangeError("bone lengths must be positive");

  const offset = subtract(requested, origin);
  const requestedDistance = length(offset);
  const maximumReach = upper + forearm - MIN_REACH_MARGIN;
  const minimumReach = Math.abs(upper - forearm) + MIN_REACH_MARGIN;
  const reachable = requestedDistance >= minimumReach && requestedDistance <= maximumReach;

  let direction;
  if (requestedDistance < EPSILON) {
    direction = normalize({ x: 0, y: 0, z: -1 }, "zero-distance fallback");
  } else {
    direction = scale(offset, 1 / requestedDistance);
  }
  const solvedDistance = Math.max(minimumReach, Math.min(maximumReach, requestedDistance));
  const solvedWrist = add(origin, scale(direction, solvedDistance));
  const along = Math.max(0, Math.min(upper,
    (upper * upper + solvedDistance * solvedDistance - forearm * forearm) /
      (2 * solvedDistance)
  ));
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  const bend = choosePerpendicular(direction, elbowPole);
  const elbow = add(add(origin, scale(direction, along)), scale(bend, height));
  const reason = reachable ? "REACHABLE"
    : requestedDistance < minimumReach ? "TOO_NEAR" : "TOO_FAR";

  return Object.freeze({
    shoulder: freezeVector(origin),
    elbow: freezeVector(elbow),
    wrist: freezeVector(solvedWrist),
    requestedTarget: freezeVector(requested),
    requestedDistance,
    solvedDistance,
    upperLength: upper,
    forearmLength: forearm,
    reachable,
    reason
  });
}

function createProfile() {
  const pitch = Math.atan2(
    CAMERA_BASELINE.lookAtVerticalDrop,
    CAMERA_BASELINE.lookAtDistance
  );
  const upperLength = PLAYER_BODY_RIG.upperLength;
  const forearmLength = PLAYER_BODY_RIG.forearmLength;
  const shoulders = {};
  const initialControlHandTargets = {};
  const initialGloveLocalPositions = {};
  const elbowPoles = {};

  for (const hand of HANDS) {
    const side = hand === "L" ? -1 : 1;
    initialControlHandTargets[hand] = freezeVector(INITIAL_CONTROL_HAND_TARGETS[hand]);
    shoulders[hand] = freezeVector(controlPointToActorLocal(PLAYER_BODY_RIG.shoulderControl[hand], pitch));
    initialGloveLocalPositions[hand] = freezeVector(controlPointToActorLocal(INITIAL_CONTROL_HAND_TARGETS[hand], pitch));
    const pole = PLAYER_BODY_RIG.elbowPole;
    elbowPoles[hand] = freezeVector({ x: side * pole.x, y: pole.y, z: pole.z });
  }

  return Object.freeze({
    source: "BODY_ANCHORED_SHOULDER_V1",
    controlFrame: Object.freeze({
      pitch,
      cameraHeight: CAMERA_BASELINE.height,
      lookAtDistance: CAMERA_BASELINE.lookAtDistance,
      lookAtVerticalDrop: CAMERA_BASELINE.lookAtVerticalDrop
    }),
    shoulderLocalPositions: Object.freeze(shoulders),
    initialControlHandTargets: Object.freeze(initialControlHandTargets),
    initialGloveLocalPositions: Object.freeze(initialGloveLocalPositions),
    upperLength,
    forearmLength,
    comfortReach: (upperLength + forearmLength) * PLAYER_BODY_RIG.comfortReachRatio,
    maxBodyDrive: PLAYER_BODY_RIG.maxBodyDrive,
    // Rig bones are bound straight along camera -Z.
    restSegmentDirections: Object.freeze({
      upper: freezeVector({ x: 0, y: 0, z: -1 }),
      forearm: freezeVector({ x: 0, y: 0, z: -1 })
    }),
    elbowPoleByHand: Object.freeze(elbowPoles)
  });
}

export const PLAYER_ARM_PROFILE = createProfile();

function driveShoulder(hand, actorTarget, profile) {
  const rest = profile.shoulderLocalPositions[hand];
  const offset = subtract(actorTarget, rest);
  const distance = length(offset);
  const drive = Math.min(profile.maxBodyDrive, Math.max(0, distance - profile.comfortReach));
  if (drive <= 0 || distance < EPSILON) return { shoulder: { ...rest }, drive: 0 };
  // 肩腰前送以「往前」為主：左右只帶 35%、上下只帶 20%（肩膀不會跟著勾拳抬到鏡頭前）
  const w = PLAYER_BODY_RIG.driveAxisWeight;
  const direction = normalize({ x: offset.x * w.x, y: offset.y * w.y, z: offset.z * w.z }, "drive direction");
  return { shoulder: add(rest, scale(direction, drive)), drive };
}

/** Torso drive (meters, 0..maxBodyDrive) that a control-frame glove target asks for. */
export function computeBodyDrive(hand, controlTarget, profile = PLAYER_ARM_PROFILE) {
  if (!HANDS.includes(hand)) throw new TypeError("hand must be L or R");
  const target = vector3(controlTarget, "controlTarget");
  return driveShoulder(hand, controlPointToActorLocal(target, profile.controlFrame.pitch), profile).drive;
}

/** Static control frame <-> world, using the player's spatial snapshot {x,z,facing}. */
export function controlPointToWorld(controlPoint, spatial, profile = PLAYER_ARM_PROFILE) {
  const p = vector3(controlPoint, "controlPoint");
  const local = controlPointToActorLocal(p, profile.controlFrame.pitch);
  const c = Math.cos(spatial.facing), s = Math.sin(spatial.facing);
  // right=(c,0,s), backward=(-s,0,c)
  return { x: spatial.x + c * local.x - s * local.z, y: local.y, z: spatial.z + s * local.x + c * local.z };
}
export function worldPointToControl(worldPoint, spatial, profile = PLAYER_ARM_PROFILE) {
  const w = vector3(worldPoint, "worldPoint");
  const c = Math.cos(spatial.facing), s = Math.sin(spatial.facing);
  const dx = w.x - spatial.x, dz = w.z - spatial.z;
  const lx = c * dx + s * dz, lz = -s * dx + c * dz, ly = w.y - profile.controlFrame.cameraHeight;
  const pitch = profile.controlFrame.pitch, cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { x: lx, y: ly * cp - lz * sp, z: ly * sp + lz * cp };
}
function actorLocalToControl(point, profile) {
  const pitch = profile.controlFrame.pitch, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ly = point.y - profile.controlFrame.cameraHeight;
  return { x: point.x, y: ly * cp - point.z * sp, z: ly * sp + point.z * cp };
}
function isReachable(hand, control, profile) {
  const actorTarget = controlPointToActorLocal(control, profile.controlFrame.pitch);
  const { shoulder } = driveShoulder(hand, actorTarget, profile);
  return length(subtract(actorTarget, shoulder)) <= profile.upperLength + profile.forearmLength - MIN_REACH_MARGIN;
}
/**
 * The glove point the arm can actually reach for this control target (what the IK will solve).
 * 伸不到時保持拳的高度與左右位置、只縮短前後距離（拳路的「瞄準點」不變，只是打不到那麼遠）；
 * 連最近的深度都伸不到時，才沿肩膀連線收回。
 */
export function reachableControlTarget(hand, controlTarget, profile = PLAYER_ARM_PROFILE) {
  const target = vector3(controlTarget, "controlTarget");
  if (isReachable(hand, target, profile)) return { x: target.x, y: target.y, z: target.z };
  const near = { x: target.x, y: target.y, z: Math.max(target.z, -0.45) };
  if (target.z < near.z && isReachable(hand, near, profile)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (isReachable(hand, { x: target.x, y: target.y, z: near.z + (target.z - near.z) * mid }, profile)) lo = mid; else hi = mid;
    }
    return { x: target.x, y: target.y, z: near.z + (target.z - near.z) * lo };
  }
  const actorTarget = controlPointToActorLocal(target, profile.controlFrame.pitch);
  const { shoulder } = driveShoulder(hand, actorTarget, profile);
  const offset = subtract(actorTarget, shoulder);
  const maximumReach = profile.upperLength + profile.forearmLength - MIN_REACH_MARGIN;
  return actorLocalToControl(add(shoulder, scale(offset, maximumReach / length(offset))), profile);
}
/** Shoulder position in the control frame after torso drive (for collision helpers and rig). */
export function controlShoulderFor(hand, controlTarget, profile = PLAYER_ARM_PROFILE) {
  const target = vector3(controlTarget, "controlTarget");
  const pitch = profile.controlFrame.pitch;
  const { shoulder } = driveShoulder(hand, controlPointToActorLocal(target, pitch), profile);
  const ly = shoulder.y - profile.controlFrame.cameraHeight, cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { x: shoulder.x, y: ly * cp - shoulder.z * sp, z: ly * sp + shoulder.z * cp };
}

/**
 * Convert authored static control-frame targets into actor-root-local targets,
 * then solve both arms. Output is ready for createResolvedPose().
 *
 * handTargets are the same authored 2.5D coordinates used by the existing
 * touch workspace; they are NOT sampled from the live camera or visual Rig.
 */
export function solvePlayerArmPose({ handTargets, profile = PLAYER_ARM_PROFILE } = {}) {
  const targets = record(handTargets, "handTargets", HANDS);
  if (!profile || profile.source !== "BODY_ANCHORED_SHOULDER_V1") {
    throw new TypeError("A supported player arm profile is required");
  }

  const joints = {};
  const gloves = {};
  const reachStatus = {};
  const identity = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

  for (const hand of HANDS) {
    const controlTarget = vector3(targets[hand], "handTargets." + hand);
    const actorTarget = controlPointToActorLocal(controlTarget, profile.controlFrame.pitch);
    const side = hand === "L" ? -1 : 1;
    // 肩膀固定在身體上；目標超過手臂舒適長度時，由肩腰前送（有上限）補足。
    const { shoulder } = driveShoulder(hand, actorTarget, profile);
    const result = solveTwoBoneIK({
      shoulder,
      target: actorTarget,
      upperLength: profile.upperLength,
      forearmLength: profile.forearmLength,
      pole: profile.elbowPoleByHand[hand]
    });
    const prefix = hand === "L" ? "left" : "right";
    const upperDirection = subtract(result.elbow, result.shoulder);
    const forearmDirection = subtract(result.wrist, result.elbow);
    const upperRotation = quaternionFromUnitVectors(profile.restSegmentDirections.upper, upperDirection);
    const forearmRotation = quaternionFromUnitVectors(profile.restSegmentDirections.forearm, forearmDirection);

    joints[prefix + "UpperArm"] = Object.freeze({
      position: result.shoulder,
      rotation: upperRotation
    });
    joints[prefix + "Forearm"] = Object.freeze({
      position: result.elbow,
      rotation: forearmRotation
    });
    joints[prefix + "Hand"] = Object.freeze({
      position: result.wrist,
      rotation: identity
    });
    gloves[hand] = result.wrist;
    reachStatus[hand] = Object.freeze({
      reachable: result.reachable,
      reason: result.reason,
      requestedDistance: result.requestedDistance,
      solvedDistance: result.solvedDistance,
      requestedTarget: result.requestedTarget,
      solvedTarget: result.wrist
    });
  }

  if (Object.keys(joints).length !== POSE_JOINT_GROUPS.length) {
    throw new Error("Player arm pose must resolve all six joint groups");
  }
  return Object.freeze({
    source: "SYS03_ACTOR_ROOT_LOCAL",
    jointLocalTransforms: Object.freeze(joints),
    gloveLocalPositions: Object.freeze(gloves),
    reachStatus: Object.freeze(reachStatus)
  });
}
