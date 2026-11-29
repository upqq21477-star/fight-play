const RESOLVED_POSE_SCHEMA = "fight.resolved-pose/v1";
const CONTACT_FACT_SCHEMA = "fight.sys04-contact-fact/v1";
const DEFENSE_DECISION_SCHEMA = "fight.sys05-defense-decision/v1";

export const DEFENSE_DECISION_TYPES = Object.freeze([
  "BLOCKED",
  "PARRIED",
  "EVADED",
  "COUNTER_ALLOWED",
  "NONE"
]);

const PROXY_TO_JOINT_GROUP = Object.freeze({
  L_UPPER_ARM: "leftUpperArm",
  L_FOREARM: "leftForearm",
  L_FIST: "leftHand",
  R_UPPER_ARM: "rightUpperArm",
  R_FOREARM: "rightForearm",
  R_FIST: "rightHand"
});

const NON_GUARD_PROXIES = new Set([
  "HEAD",
  "TORSO",
  "ABDOMEN",
  "LIVER_LEFT",
  "LIVER_RIGHT"
]);

const GUARD_OWNER_KINDS = new Set(["DEFENSE", "BASE_GUARD"]);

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

function finiteNumber(record, key, label) {
  const value = record[key];
  if (!Number.isFinite(value)) throw new TypeError(label + "." + key + " must be finite");
  return value;
}

function createNone(reason, contactFact = null) {
  const decision = {
    schema: DEFENSE_DECISION_SCHEMA,
    type: "NONE",
    reason
  };
  if (contactFact) {
    decision.decisionId = "DEF-" + contactFact.contactId;
    decision.contactId = contactFact.contactId;
    decision.attackId = contactFact.attackId;
    decision.attackerId = contactFact.attackerId;
    decision.defenderId = contactFact.targetId;
    decision.simTick = contactFact.simTick;
    decision.poseVersion = contactFact.poseVersion;
    decision.contactTime = contactFact.contactTime;
    decision.proxyOwner = contactFact.proxyOwner;
  }
  return Object.freeze(decision);
}

function readContactFact(source) {
  const contact = assertRecord(source, "contactFact");
  if (contact.schema !== CONTACT_FACT_SCHEMA) {
    throw new TypeError("contactFact must use SYS-04 ContactFact v1");
  }
  const contactId = requiredString(contact, "contactId", "contactFact");
  const attackId = requiredString(contact, "attackId", "contactFact");
  const attackerId = requiredString(contact, "attackerId", "contactFact");
  const targetId = requiredString(contact, "targetId", "contactFact");
  const proxyOwner = requiredString(contact, "proxyOwner", "contactFact");
  const simTick = contact.simTick;
  if (!Number.isSafeInteger(simTick) || simTick < 0) {
    throw new RangeError("contactFact.simTick must be a non-negative safe integer");
  }
  const poseVersion = requiredString(contact, "poseVersion", "contactFact");
  if (poseVersion !== targetId + ":" + simTick) {
    throw new TypeError("contactFact poseVersion must match targetId and simTick");
  }
  const contactTime = finiteNumber(contact, "contactTime", "contactFact");
  const contactFraction = finiteNumber(contact, "contactFraction", "contactFact");
  if (contactFraction < 0 || contactFraction > 1) {
    throw new RangeError("contactFact.contactFraction must be between 0 and 1");
  }
  if (!Object.prototype.hasOwnProperty.call(PROXY_TO_JOINT_GROUP, proxyOwner) &&
      !NON_GUARD_PROXIES.has(proxyOwner)) {
    throw new TypeError("contactFact.proxyOwner is not a recognized SYS-04 proxy owner");
  }
  return Object.freeze({
    contactId, attackId, attackerId, targetId, proxyOwner,
    simTick, poseVersion, contactTime, contactFraction
  });
}

function readDefenderPose(source, contact) {
  const pose = assertRecord(source, "defenderPose");
  if (pose.schema !== RESOLVED_POSE_SCHEMA) {
    throw new TypeError("defenderPose must be a ResolvedPose v1 snapshot");
  }
  if (pose.actorId !== contact.targetId) {
    throw new Error("defenderPose actorId does not match ContactFact targetId");
  }
  if (pose.simTick !== contact.simTick || pose.poseVersion !== contact.poseVersion) {
    throw new Error("defenderPose identity does not match ContactFact tick and poseVersion");
  }
  return pose;
}

function readParryWindow(source, defenderId) {
  if (source === null || source === undefined) return null;
  const window = assertRecord(source, "parryWindow");
  if (requiredString(window, "actorId", "parryWindow") !== defenderId) {
    throw new Error("parryWindow actorId does not match defender");
  }
  const startTime = finiteNumber(window, "startTime", "parryWindow");
  const endTime = finiteNumber(window, "endTime", "parryWindow");
  if (endTime < startTime) throw new RangeError("parryWindow endTime must not precede startTime");
  return Object.freeze({ actorId: defenderId, startTime, endTime });
}

/**
 * Resolve only defense backed by an actual SYS-04 contact and the matching
 * SYS-03 ResolvedPose owner. This function does not create collision facts,
 * infer evades from missing contact, authorize counter attacks, or write costs.
 */
export function resolveDefenseDecision({
  contactFact = null,
  defenderPose = null,
  parryWindow = null
} = {}) {
  if (contactFact === null) return createNone("NO_CONTACT");

  const contact = readContactFact(contactFact);
  const defender = readDefenderPose(defenderPose, contact);
  const jointGroup = PROXY_TO_JOINT_GROUP[contact.proxyOwner];
  if (!jointGroup) {
    return createNone("CONTACT_NOT_ON_DEFENDER_GUARD_PROXY", contact);
  }

  const owner = assertRecord(defender.ownerByJointGroup, "defenderPose.ownerByJointGroup")[jointGroup];
  if (!owner || typeof owner.intentId !== "string" || !owner.intentId.trim()) {
    throw new TypeError("ResolvedPose is missing the owner for " + jointGroup);
  }
  if (!GUARD_OWNER_KINDS.has(owner.kind)) {
    return createNone("CONTACTED_JOINT_WAS_NOT_OWNED_BY_DEFENSE", contact);
  }

  const timedParry = readParryWindow(parryWindow, defender.actorId);
  const type = timedParry &&
    contact.contactTime >= timedParry.startTime &&
    contact.contactTime <= timedParry.endTime
      ? "PARRIED"
      : "BLOCKED";

  return Object.freeze({
    schema: DEFENSE_DECISION_SCHEMA,
    decisionId: "DEF-" + contact.contactId,
    type,
    reason: type === "PARRIED" ? "TIMED_GUARD_CONTACT" : "GUARD_CONTACT",
    contactId: contact.contactId,
    attackId: contact.attackId,
    attackerId: contact.attackerId,
    defenderId: contact.targetId,
    simTick: contact.simTick,
    poseVersion: contact.poseVersion,
    contactTime: contact.contactTime,
    contactFraction: contact.contactFraction,
    proxyOwner: contact.proxyOwner,
    defenseIntentId: owner.intentId
  });
}
