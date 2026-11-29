import { POSE_INTENT_PRIORITY, resolvePoseArbitration } from "./pose-resolver.js";
import { PLAYER_ARM_PROFILE, solvePlayerArmPose } from "./player-arm-kinematics.js";
import { createResolvedPose } from "./resolved-pose.js";

const HANDS = ["L", "R"];
const GROUPS = { L: ["leftUpperArm", "leftForearm", "leftHand"], R: ["rightUpperArm", "rightForearm", "rightHand"] };
const KINDS = ["FORCED_LOCK", "IMPACT", "COMMITTED_ATTACK", "DEFENSE", "HAND_TARGET"];
const BASE_IDS = { L: "BASE_GUARD:L", R: "BASE_GUARD:R" };

function record(value, label, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(label + " must be a plain object");
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new TypeError(label + " must be a plain object");
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = typeof key === "string" && Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value")) throw new TypeError(label + " must contain data properties only");
    if (keys && !keys.includes(key)) throw new TypeError(label + " contains unsupported field " + key);
  }
  return value;
}
function required(source, key, label) {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  if (!descriptor || !Object.hasOwn(descriptor, "value")) throw new TypeError(label + "." + key + " is required");
  return descriptor.value;
}
function vector(value, label) {
  const v = record(value, label, ["x", "y", "z"]);
  for (const key of ["x", "y", "z"]) if (!Number.isFinite(required(v, key, label))) throw new TypeError(label + "." + key + " must be finite");
  return Object.freeze({ x: v.x, y: v.y, z: v.z });
}
function readBaseTargets(value) {
  const v = record(value, "baseHandTargets", HANDS);
  return Object.freeze({
    L: vector(required(v, "L", "baseHandTargets"), "baseHandTargets.L"),
    R: vector(required(v, "R", "baseHandTargets"), "baseHandTargets.R")
  });
}
function makeCandidate(intentId, kind, hand, target, base) {
  const solved = solvePlayerArmPose({ handTargets: { ...base, [hand]: target } });
  const poseByGroup = Object.fromEntries(GROUPS[hand].map(group => [group, solved.jointLocalTransforms[group]]));
  return Object.freeze({
    hand, solved,
    intent: Object.freeze({ intentId, kind, jointMask: GROUPS[hand], poseByGroup: Object.freeze(poseByGroup) })
  });
}

/**
 * Compose typed per-hand intents into one immutable ResolvedPose.
 * Each candidate owns its whole three-joint arm so the IK chain cannot split.
 * Intent lifetimes, attack interruption, rig presentation and collision remain
 * the responsibility of their respective runtime consumers.
 */
export function resolvePlayerPosture({
  actorId, simTick, spatialSnapshot,
  baseHandTargets = PLAYER_ARM_PROFILE.initialControlHandTargets,
  intents = [], actionRefs = { L: null, R: null }
} = {}) {
  if (typeof actorId !== "string" || !actorId.trim()) throw new TypeError("actorId must be a non-empty string");
  if (!Number.isSafeInteger(simTick) || simTick < 0) throw new RangeError("simTick must be a non-negative safe integer");
  if (!Array.isArray(intents)) throw new TypeError("intents must be an array");
  const base = readBaseTargets(baseHandTargets);
  const candidates = [];
  const byId = new Map();

  for (const hand of HANDS) {
    const item = makeCandidate(BASE_IDS[hand], "BASE_GUARD", hand, base[hand], base);
    candidates.push(item);
    byId.set(item.intent.intentId, item);
  }
  for (let index = 0; index < intents.length; index += 1) {
    const source = record(intents[index], "intents[" + index + "]", ["intentId", "kind", "hand", "target"]);
    const intentId = required(source, "intentId", "intents[" + index + "]");
    const kind = required(source, "kind", "intents[" + index + "]");
    const hand = required(source, "hand", "intents[" + index + "]");
    if (typeof intentId !== "string" || !intentId.trim()) throw new TypeError("intentId must be a non-empty string");
    if (!KINDS.includes(kind) || !Object.hasOwn(POSE_INTENT_PRIORITY, kind)) throw new TypeError("unsupported non-base pose intent kind");
    if (!HANDS.includes(hand)) throw new TypeError("hand must be L or R");
    if (byId.has(intentId)) throw new TypeError("Duplicate or reserved intentId: " + intentId);
    const target = vector(required(source, "target", "intents[" + index + "]"), "intents[" + index + "].target");
    const item = makeCandidate(intentId, kind, hand, target, base);
    candidates.push(item);
    byId.set(intentId, item);
  }

  const arbitration = resolvePoseArbitration({ actorId, simTick, intents: candidates.map(item => item.intent) });
  const gloveLocalPositions = {};
  const reachStatus = {};
  for (const hand of HANDS) {
    const groups = GROUPS[hand];
    const ownerId = arbitration.ownerByJointGroup[groups[0]].intentId;
    if (!groups.every(group => arbitration.ownerByJointGroup[group].intentId === ownerId)) {
      throw new Error("Arm joint ownership split violates two-bone IK chain for " + hand);
    }
    const winner = byId.get(ownerId);
    if (!winner || winner.hand !== hand) throw new Error("Resolved arm owner is missing or belongs to another hand: " + ownerId);
    gloveLocalPositions[hand] = winner.solved.gloveLocalPositions[hand];
    reachStatus[hand] = winner.solved.reachStatus[hand];
  }
  const limitedHands = HANDS.filter(hand => !reachStatus[hand].reachable);
  return createResolvedPose({
    actorId, simTick, spatialSnapshot,
    jointLocalTransforms: arbitration.jointTransforms,
    ownerByJointGroup: arbitration.ownerByJointGroup,
    actionRefs, gloveLocalPositions,
    constraintFlags: { reachLimited: limitedHands.length > 0, limitedHands, reachStatus }
  });
}
