const PRIORITY = Object.freeze({
  FORCED_LOCK: 600,
  IMPACT: 500,
  COMMITTED_ATTACK: 400,
  DEFENSE: 300,
  HAND_TARGET: 200,
  BASE_GUARD: 100
});
export const POSE_JOINT_GROUPS = Object.freeze([
  "leftUpperArm", "leftForearm", "leftHand",
  "rightUpperArm", "rightForearm", "rightHand"
]);
export const POSE_INTENT_PRIORITY = PRIORITY;
const VALID_KINDS = new Set(Object.keys(PRIORITY));

function clonePlainData(value, path, stack = new WeakSet()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(path + " contains a non-finite number");
    return value;
  }
  if (typeof value !== "object") throw new TypeError(path + " must contain only plain JSON-like data");
  if (stack.has(value)) throw new TypeError(path + " must not contain circular references");
  stack.add(value);

  let clone;
  if (Array.isArray(value)) {
    clone = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        throw new TypeError(path + " must not contain sparse arrays");
      }
      clone.push(clonePlainData(value[index], path + "[" + index + "]", stack));
    }
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(path + " must not contain class instances or engine objects");
    }
    if (Reflect.ownKeys(value).some(key => typeof key === "symbol")) {
      throw new TypeError(path + " must not contain symbol keys");
    }
    clone = {};
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new TypeError(path + "." + key + " must be a data property");
      }
      clone[key] = clonePlainData(descriptor.value, path + "." + key, stack);
    }
  }
  stack.delete(value);
  return Object.freeze(clone);
}

function validateJointGroups(jointGroups) {
  if (!Array.isArray(jointGroups) || jointGroups.length === 0) {
    throw new TypeError("jointGroups must be a non-empty array");
  }
  const seen = new Set();
  for (const group of jointGroups) {
    if (!POSE_JOINT_GROUPS.includes(group)) throw new TypeError("Unknown pose joint group: " + String(group));
    if (seen.has(group)) throw new TypeError("jointGroups must not contain duplicates");
    seen.add(group);
  }
  return Object.freeze([...jointGroups]);
}

function validateIntent(source, groupSet, seenIntentIds) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("Each pose intent must be an object");
  }
  if (typeof source.intentId !== "string" || !source.intentId.trim()) {
    throw new TypeError("Each pose intent requires a non-empty intentId");
  }
  if (seenIntentIds.has(source.intentId)) throw new TypeError("Duplicate pose intentId: " + source.intentId);
  seenIntentIds.add(source.intentId);
  if (!VALID_KINDS.has(source.kind)) throw new TypeError("Unknown pose intent kind: " + String(source.kind));
  if (!Array.isArray(source.jointMask) || source.jointMask.length === 0) {
    throw new TypeError("Pose intent " + source.intentId + " requires a non-empty jointMask");
  }
  if (!source.poseByGroup || typeof source.poseByGroup !== "object" || Array.isArray(source.poseByGroup)) {
    throw new TypeError("Pose intent " + source.intentId + " requires poseByGroup data");
  }

  const mask = new Set();
  for (const group of source.jointMask) {
    if (!groupSet.has(group)) {
      throw new TypeError("Pose intent " + source.intentId + " masks an unknown or inactive group: " + String(group));
    }
    if (mask.has(group)) throw new TypeError("Pose intent " + source.intentId + " repeats joint group " + group);
    mask.add(group);
    if (!Object.prototype.hasOwnProperty.call(source.poseByGroup, group)) {
      throw new TypeError("Pose intent " + source.intentId + " has no pose for " + group);
    }
  }
  for (const group of Object.keys(source.poseByGroup)) {
    if (!mask.has(group)) throw new TypeError("Pose intent " + source.intentId + " supplies an unmasked pose for " + group);
  }

  const poseByGroup = {};
  for (const group of source.jointMask) {
    poseByGroup[group] = clonePlainData(source.poseByGroup[group], source.intentId + ".poseByGroup." + group);
  }
  return Object.freeze({
    intentId: source.intentId,
    kind: source.kind,
    priority: PRIORITY[source.kind],
    jointMask: Object.freeze([...source.jointMask]),
    poseByGroup: Object.freeze(poseByGroup)
  });
}

/** Select exactly one intent owner and target per configured joint group.
 * This pure-data stage does not solve IK or create the complete ResolvedPose.
 */
export function resolvePoseArbitration({
  actorId,
  simTick,
  intents,
  jointGroups = POSE_JOINT_GROUPS
} = {}) {
  if (typeof actorId !== "string" || !actorId.trim()) throw new TypeError("actorId must be a non-empty string");
  if (!Number.isSafeInteger(simTick) || simTick < 0) {
    throw new RangeError("simTick must be a non-negative safe integer");
  }
  if (!Array.isArray(intents)) throw new TypeError("intents must be an array");

  const groups = validateJointGroups(jointGroups);
  const groupSet = new Set(groups);
  const seenIntentIds = new Set();
  const candidatesByGroup = new Map(groups.map(group => [group, []]));

  for (const source of intents) {
    const intent = validateIntent(source, groupSet, seenIntentIds);
    for (const group of intent.jointMask) candidatesByGroup.get(group).push(intent);
  }

  const ownerByJointGroup = {};
  const jointTransforms = {};
  for (const group of groups) {
    const candidates = candidatesByGroup.get(group);
    if (candidates.length === 0) {
      throw new Error("No pose intent owns joint group " + group + " at simTick " + simTick);
    }
    let maxPriority = -Infinity;
    for (const candidate of candidates) maxPriority = Math.max(maxPriority, candidate.priority);
    const winners = candidates.filter(candidate => candidate.priority === maxPriority);
    if (winners.length !== 1) {
      throw new Error(
        "Pose arbitration conflict at " + group + ": " +
        winners.map(winner => winner.intentId).join(", ") +
        " share priority " + maxPriority
      );
    }
    const winner = winners[0];
    ownerByJointGroup[group] = Object.freeze({
      intentId: winner.intentId,
      kind: winner.kind,
      priority: winner.priority
    });
    jointTransforms[group] = winner.poseByGroup[group];
  }

  return Object.freeze({
    actorId,
    simTick,
    poseVersion: actorId + ":" + simTick,
    ownerByJointGroup: Object.freeze(ownerByJointGroup),
    jointTransforms: Object.freeze(jointTransforms)
  });
}
