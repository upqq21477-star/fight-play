const CONTACT_FACT_SCHEMA = "fight.sys04-contact-fact/v1";
const COLLISION_FRAME_SCHEMA = "fight.sys04-player-collision-frame/v1";
const POSE_SCHEMA = "fight.resolved-pose/v1";

const CONTACT_PROXY_OWNERS = new Set([
  "L_UPPER_ARM", "L_FOREARM", "L_FIST",
  "R_UPPER_ARM", "R_FOREARM", "R_FIST"
]);
const GEOMETRY_SOURCES = new Set([
  "ARM_CAPSULE_SWEEP",
  "FIST_SPHERE_SWEEP"
]);

function assertRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be a plain object");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(label + " must be a plain object");
  }
  return value;
}

function requiredString(record, key, label) {
  const value = record[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(label + "." + key + " must be a non-empty string");
  }
  return value;
}

function finite(record, key, label) {
  const value = record[key];
  if (!Number.isFinite(value)) throw new TypeError(label + "." + key + " must be finite");
  return value;
}

function readContactPosition(source) {
  const position = assertRecord(source, "contact.position");
  return Object.freeze({
    x: finite(position, "x", "contact.position"),
    y: finite(position, "y", "contact.position"),
    z: finite(position, "z", "contact.position")
  });
}

function readTargetCollisionFrame(source, targetId) {
  const frame = assertRecord(source, "targetCollisionFrame");
  if (frame.schema !== COLLISION_FRAME_SCHEMA) {
    throw new TypeError("targetCollisionFrame must use SYS-04 collision frame v1");
  }
  if (frame.actorId !== targetId) {
    throw new Error("targetCollisionFrame actorId does not match targetId");
  }
  if (!Number.isSafeInteger(frame.simTick) || frame.simTick < 0) {
    throw new RangeError("targetCollisionFrame simTick must be a non-negative safe integer");
  }
  const poseVersion = requiredString(frame, "poseVersion", "targetCollisionFrame");
  if (poseVersion !== targetId + ":" + frame.simTick) {
    throw new TypeError("targetCollisionFrame poseVersion does not match its identity");
  }
  const identity = assertRecord(frame.poseIdentity, "targetCollisionFrame.poseIdentity");
  if (identity.actorId !== targetId ||
      identity.simTick !== frame.simTick ||
      identity.poseVersion !== poseVersion) {
    throw new Error("targetCollisionFrame poseIdentity is inconsistent");
  }
  const pose = assertRecord(frame.pose, "targetCollisionFrame.pose");
  if (pose.schema !== POSE_SCHEMA ||
      pose.actorId !== targetId ||
      pose.simTick !== frame.simTick ||
      pose.poseVersion !== poseVersion) {
    throw new Error("targetCollisionFrame ResolvedPose is inconsistent");
  }
  return Object.freeze({
    actorId: targetId,
    simTick: frame.simTick,
    poseVersion,
    pose
  });
}

/**
 * Convert an already-intersecting SYS-04 arm/fist sweep result into an immutable
 * ContactFact. This adapter does not run geometry or choose a combat outcome.
 */
export function createContactFact({
  attackId,
  attackerId,
  targetId,
  contact,
  targetCollisionFrame,
  stepStartTime,
  stepSeconds
} = {}) {
  const id = { attackId, attackerId, targetId };
  const validAttackId = requiredString(id, "attackId", "input");
  const validAttackerId = requiredString(id, "attackerId", "input");
  const validTargetId = requiredString(id, "targetId", "input");
  const candidate = assertRecord(contact, "contact");
  const geometrySource = requiredString(candidate, "contactSource", "contact");
  if (!GEOMETRY_SOURCES.has(geometrySource)) {
    throw new TypeError("contact.contactSource is not a recognized SYS-04 sweep source");
  }
  const proxyOwner = requiredString(candidate, "owner", "contact");
  if (!CONTACT_PROXY_OWNERS.has(proxyOwner)) {
    throw new TypeError("contact.owner is not a recognized defender arm/fist proxy");
  }
  const contactFraction = finite(candidate, "contactFraction", "contact");
  if (contactFraction < 0 || contactFraction > 1) {
    throw new RangeError("contact.contactFraction must be between 0 and 1");
  }
  const start = finite({ value: stepStartTime }, "value", "stepStartTime");
  const duration = finite({ value: stepSeconds }, "value", "stepSeconds");
  if (duration <= 0) throw new RangeError("stepSeconds must be greater than zero");

  const frame = readTargetCollisionFrame(targetCollisionFrame, validTargetId);
  const contactPosition = readContactPosition(candidate.position);
  const distanceSq = candidate.distanceSq === undefined
    ? null
    : finite(candidate, "distanceSq", "contact");
  if (distanceSq !== null && distanceSq < 0) {
    throw new RangeError("contact.distanceSq must be non-negative");
  }
  const contactTime = start + contactFraction * duration;
  const contactId = validAttackId + ":" + validTargetId + ":" +
    frame.simTick + ":" + proxyOwner + ":" + Math.round(contactFraction * 1000000);

  return Object.freeze({
    schema: CONTACT_FACT_SCHEMA,
    contactId,
    attackId: validAttackId,
    attackerId: validAttackerId,
    targetId: validTargetId,
    proxyOwner,
    geometrySource,
    simTick: frame.simTick,
    poseVersion: frame.poseVersion,
    contactTime,
    contactFraction,
    contactPosition,
    distanceSq
  });
}
