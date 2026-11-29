const HANDS = Object.freeze(["L", "R"]);
const SCHEMA = "fight.resolved-pose/v1";
const JOINTS = Object.freeze({
  L: Object.freeze({ upper: "leftUpperArm", forearm: "leftForearm", hand: "leftHand" }),
  R: Object.freeze({ upper: "rightUpperArm", forearm: "rightForearm", hand: "rightHand" })
});
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const POSITION_EPSILON = 1e-6;

function record(value, label, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be a plain object");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(label + " must be a plain object");
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") throw new TypeError(label + " must not contain symbol keys");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value")) {
      throw new TypeError(label + "." + key + " must be a data property");
    }
    if (keys && !keys.includes(key)) throw new TypeError(label + " contains unsupported field " + key);
  }
  return value;
}

function required(value, key, label) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !Object.hasOwn(descriptor, "value")) {
    throw new TypeError(label + "." + key + " is required");
  }
  return descriptor.value;
}

function finite(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
  return value;
}

function vector3(value, label) {
  const source = record(value, label, ["x", "y", "z"]);
  return Object.freeze({
    x: finite(required(source, "x", label), label + ".x"),
    y: finite(required(source, "y", label), label + ".y"),
    z: finite(required(source, "z", label), label + ".z")
  });
}

function quaternion(value, label) {
  const source = record(value, label, ["x", "y", "z", "w"]);
  const x = finite(required(source, "x", label), label + ".x");
  const y = finite(required(source, "y", label), label + ".y");
  const z = finite(required(source, "z", label), label + ".z");
  const w = finite(required(source, "w", label), label + ".w");
  const magnitude = Math.hypot(x, y, z, w);
  if (magnitude < 1e-12) throw new RangeError(label + " must not be a zero quaternion");
  return Object.freeze({ x: x / magnitude, y: y / magnitude, z: z / magnitude, w: w / magnitude });
}

function subtract(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function quaternionInverse(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function quaternionMultiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}

function rotateVector(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx
  };
}

function localPosition(worldPosition, cameraPosition, inverseCameraRotation) {
  return rotateVector(inverseCameraRotation, subtract(worldPosition, cameraPosition));
}

function localRotation(worldRotation, inverseCameraRotation) {
  return quaternionMultiply(inverseCameraRotation, worldRotation);
}

function nearlySamePosition(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= POSITION_EPSILON;
}

function freezeTransform(position, rotation) {
  return Object.freeze({
    position: Object.freeze({ x: position.x, y: position.y, z: position.z }),
    rotation: Object.freeze({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w })
  });
}

/**
 * Convert one immutable current ResolvedPose into presentation-only camera-child Rig transforms.
 * SYS-08 is a read-only consumer: it reads the combat snapshot and camera transform,
 * and never writes back to SYS-03 or SYS-04.
 */
export function buildPlayerPosePresentationTransforms({
  resolvedPose,
  cameraWorldTransform
} = {}) {
  const pose = record(resolvedPose, "resolvedPose", [
    "schema", "actorId", "simTick", "poseVersion", "spatialSnapshot", "combatFrame",
    "jointTransforms", "ownerByJointGroup", "actionRefs", "gloveWorld",
    "collisionProxies", "constraintFlags"
  ]);
  if (pose.schema !== SCHEMA) throw new TypeError("resolvedPose schema is unsupported");
  for (const key of [
    "spatialSnapshot", "combatFrame", "jointTransforms", "ownerByJointGroup",
    "actionRefs", "gloveWorld", "collisionProxies", "constraintFlags"
  ]) required(pose, key, "resolvedPose");
  if (typeof pose.actorId !== "string" || !pose.actorId.trim()) {
    throw new TypeError("resolvedPose.actorId must be non-empty");
  }
  if (!Number.isSafeInteger(pose.simTick) || pose.simTick < 0) {
    throw new TypeError("resolvedPose.simTick must be a non-negative safe integer");
  }
  if (pose.poseVersion !== pose.actorId + ":" + pose.simTick) {
    throw new TypeError("resolvedPose.poseVersion must match actorId and simTick");
  }

  const camera = record(cameraWorldTransform, "cameraWorldTransform", ["position", "rotation"]);
  const cameraPosition = vector3(required(camera, "position", "cameraWorldTransform"), "cameraWorldTransform.position");
  const cameraRotation = quaternion(required(camera, "rotation", "cameraWorldTransform"), "cameraWorldTransform.rotation");
  const inverseCameraRotation = quaternionInverse(cameraRotation);
  const joints = record(required(pose, "jointTransforms", "resolvedPose"), "resolvedPose.jointTransforms");
  const gloves = record(required(pose, "gloveWorld", "resolvedPose"), "resolvedPose.gloveWorld");
  const hands = {};

  for (const hand of HANDS) {
    const keys = JOINTS[hand];
    const upper = record(required(joints, keys.upper, "resolvedPose.jointTransforms"), keys.upper, ["position", "rotation"]);
    const forearm = record(required(joints, keys.forearm, "resolvedPose.jointTransforms"), keys.forearm, ["position", "rotation"]);
    const wrist = record(required(joints, keys.hand, "resolvedPose.jointTransforms"), keys.hand, ["position", "rotation"]);
    const gloveWorld = vector3(required(gloves, hand, "resolvedPose.gloveWorld"), "resolvedPose.gloveWorld." + hand);
    const shoulderWorld = vector3(required(upper, "position", keys.upper), keys.upper + ".position");
    const elbowWorld = vector3(required(forearm, "position", keys.forearm), keys.forearm + ".position");
    const wristWorld = vector3(required(wrist, "position", keys.hand), keys.hand + ".position");
    const upperWorldRotation = quaternion(required(upper, "rotation", keys.upper), keys.upper + ".rotation");
    const forearmWorldRotation = quaternion(required(forearm, "rotation", keys.forearm), keys.forearm + ".rotation");
    const handWorldRotation = quaternion(required(wrist, "rotation", keys.hand), keys.hand + ".rotation");

    if (!nearlySamePosition(gloveWorld, wristWorld)) {
      throw new Error("ResolvedPose gloveWorld must match the wrist joint position for hand " + hand);
    }

    const groupPosition = localPosition(gloveWorld, cameraPosition, inverseCameraRotation);
    const shoulderLocal = localPosition(shoulderWorld, cameraPosition, inverseCameraRotation);
    const elbowLocal = localPosition(elbowWorld, cameraPosition, inverseCameraRotation);
    const wristLocal = localPosition(wristWorld, cameraPosition, inverseCameraRotation);

    const rootRotation = localRotation(upperWorldRotation, inverseCameraRotation);
    const forearmWorldLocalRotation = localRotation(forearmWorldRotation, inverseCameraRotation);
    const handWorldLocalRotation = localRotation(handWorldRotation, inverseCameraRotation);
    const inverseRootRotation = quaternionInverse(rootRotation);
    const inverseForearmWorldRotation = quaternionInverse(forearmWorldLocalRotation);

    const rootPosition = subtract(shoulderLocal, groupPosition);
    const forearmPosition = rotateVector(inverseRootRotation, subtract(elbowLocal, shoulderLocal));
    const handPosition = rotateVector(inverseForearmWorldRotation, subtract(wristLocal, elbowLocal));
    const forearmRotation = quaternionMultiply(inverseRootRotation, forearmWorldLocalRotation);
    const handRotation = quaternionMultiply(inverseForearmWorldRotation, handWorldLocalRotation);

    hands[hand] = Object.freeze({
      group: Object.freeze({
        position: Object.freeze(groupPosition),
        rotation: IDENTITY
      }),
      rootBone: freezeTransform(rootPosition, rootRotation),
      forearmBone: freezeTransform(forearmPosition, forearmRotation),
      handBone: freezeTransform(handPosition, handRotation)
    });
  }

  return Object.freeze({
    schema: "fight.player-pose-presentation/v1",
    actorId: pose.actorId,
    simTick: pose.simTick,
    poseVersion: typeof pose.poseVersion === "string" ? pose.poseVersion : pose.actorId + ":" + pose.simTick,
    hands: Object.freeze(hands)
  });
}
