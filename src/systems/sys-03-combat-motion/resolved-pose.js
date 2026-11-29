import { POSE_JOINT_GROUPS, POSE_INTENT_PRIORITY } from "./pose-resolver.js";

const HANDS = Object.freeze(["L", "R"]);
const SCHEMA = "fight.resolved-pose/v1";
const PAIR_SCHEMA = "fight.resolved-pose-pair/v1";

function assertRecord(value, label, allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be a plain object");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(label + " must be a plain object, not an engine object or class instance");
  }
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string")) {
    throw new TypeError(label + " must not contain symbol keys");
  }
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      throw new TypeError(label + "." + key + " must be a data property");
    }
    if (allowedKeys && !allowedKeys.includes(key)) {
      throw new TypeError(label + " contains unsupported field " + key);
    }
  }
  return value;
}

function required(record, key, label) {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
    throw new TypeError(label + "." + key + " is required");
  }
  return descriptor.value;
}

function finite(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
  return value;
}

function readVector3(source, label) {
  const value = assertRecord(source, label, ["x", "y", "z"]);
  return Object.freeze({
    x: finite(required(value, "x", label), label + ".x"),
    y: finite(required(value, "y", label), label + ".y"),
    z: finite(required(value, "z", label), label + ".z")
  });
}

function readQuaternion(source, label) {
  const value = assertRecord(source, label, ["x", "y", "z", "w"]);
  const x = finite(required(value, "x", label), label + ".x");
  const y = finite(required(value, "y", label), label + ".y");
  const z = finite(required(value, "z", label), label + ".z");
  const w = finite(required(value, "w", label), label + ".w");
  const length = Math.hypot(x, y, z, w);
  if (length < 1e-12) throw new RangeError(label + " must not be a zero quaternion");
  return Object.freeze({
    x: x / length,
    y: y / length,
    z: z / length,
    w: w / length
  });
}

function clonePlainData(value, label, ancestors = new WeakSet()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return finite(value, label);
  if (typeof value !== "object") throw new TypeError(label + " must contain only plain data");
  if (ancestors.has(value)) throw new TypeError(label + " must not contain circular references");
  ancestors.add(value);

  let clone;
  if (Array.isArray(value)) {
    clone = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        throw new TypeError(label + " must not contain sparse arrays");
      }
      clone.push(clonePlainData(value[index], label + "[" + index + "]", ancestors));
    }
  } else {
    assertRecord(value, label);
    clone = {};
    for (const key of Object.keys(value)) {
      clone[key] = clonePlainData(required(value, key, label), label + "." + key, ancestors);
    }
  }
  ancestors.delete(value);
  return Object.freeze(clone);
}

function cleanZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

function createCombatFrame(spatial) {
  const cosine = Math.cos(spatial.facing);
  const sine = Math.sin(spatial.facing);
  const origin = Object.freeze({ x: spatial.x, y: 0, z: spatial.z });
  const right = Object.freeze({ x: cleanZero(cosine), y: 0, z: cleanZero(sine) });
  const up = Object.freeze({ x: 0, y: 1, z: 0 });
  const forward = Object.freeze({ x: cleanZero(sine), y: 0, z: cleanZero(-cosine) });
  const backward = Object.freeze({ x: cleanZero(-sine), y: 0, z: cleanZero(cosine) });
  return Object.freeze({ origin, right, up, forward, backward, facing: spatial.facing });
}

function transformPosition(local, frame) {
  return Object.freeze({
    x: frame.origin.x + frame.right.x * local.x + frame.up.x * local.y + frame.backward.x * local.z,
    y: frame.origin.y + frame.right.y * local.x + frame.up.y * local.y + frame.backward.y * local.z,
    z: frame.origin.z + frame.right.z * local.x + frame.up.z * local.y + frame.backward.z * local.z
  });
}

function multiplyQuaternions(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}

function transformRotation(local, facing) {
  const halfYaw = -facing * 0.5;
  const facingRotation = {
    x: 0,
    y: Math.sin(halfYaw),
    z: 0,
    w: Math.cos(halfYaw)
  };
  const world = multiplyQuaternions(facingRotation, local);
  const length = Math.hypot(world.x, world.y, world.z, world.w);
  return Object.freeze({
    x: world.x / length,
    y: world.y / length,
    z: world.z / length,
    w: world.w / length
  });
}

function readSpatialSnapshot(source) {
  const value = assertRecord(source, "spatialSnapshot", ["x", "z", "facing"]);
  return Object.freeze({
    x: finite(required(value, "x", "spatialSnapshot"), "spatialSnapshot.x"),
    z: finite(required(value, "z", "spatialSnapshot"), "spatialSnapshot.z"),
    facing: finite(required(value, "facing", "spatialSnapshot"), "spatialSnapshot.facing")
  });
}

function readOwnerMap(source) {
  const value = assertRecord(source, "ownerByJointGroup", POSE_JOINT_GROUPS);
  const owners = {};
  for (const group of POSE_JOINT_GROUPS) {
    const owner = assertRecord(required(value, group, "ownerByJointGroup"),
      "ownerByJointGroup." + group, ["intentId", "kind", "priority"]);
    const intentId = required(owner, "intentId", "ownerByJointGroup." + group);
    const kind = required(owner, "kind", "ownerByJointGroup." + group);
    const priority = required(owner, "priority", "ownerByJointGroup." + group);
    if (typeof intentId !== "string" || !intentId.trim()) {
      throw new TypeError("ownerByJointGroup." + group + ".intentId must be non-empty");
    }
    if (!Object.prototype.hasOwnProperty.call(POSE_INTENT_PRIORITY, kind) ||
        priority !== POSE_INTENT_PRIORITY[kind]) {
      throw new TypeError("ownerByJointGroup." + group + " has an invalid kind/priority pair");
    }
    owners[group] = Object.freeze({ intentId, kind, priority });
  }
  return Object.freeze(owners);
}

function readJointLocalTransforms(source) {
  const value = assertRecord(source, "jointLocalTransforms", POSE_JOINT_GROUPS);
  const transforms = {};
  for (const group of POSE_JOINT_GROUPS) {
    const input = assertRecord(required(value, group, "jointLocalTransforms"),
      "jointLocalTransforms." + group, ["position", "rotation"]);
    transforms[group] = Object.freeze({
      position: readVector3(required(input, "position", "jointLocalTransforms." + group),
        "jointLocalTransforms." + group + ".position"),
      rotation: readQuaternion(required(input, "rotation", "jointLocalTransforms." + group),
        "jointLocalTransforms." + group + ".rotation")
    });
  }
  return Object.freeze(transforms);
}

function readGloveLocalPositions(source) {
  const value = assertRecord(source, "gloveLocalPositions", HANDS);
  return Object.freeze({
    L: readVector3(required(value, "L", "gloveLocalPositions"), "gloveLocalPositions.L"),
    R: readVector3(required(value, "R", "gloveLocalPositions"), "gloveLocalPositions.R")
  });
}

function readActionRefs(source) {
  const value = assertRecord(source, "actionRefs", HANDS);
  const refs = {};
  for (const hand of HANDS) {
    const item = required(value, hand, "actionRefs");
    if (item === null) {
      refs[hand] = null;
      continue;
    }
    const ref = assertRecord(item, "actionRefs." + hand, ["attackId", "phase"]);
    const attackId = required(ref, "attackId", "actionRefs." + hand);
    const phase = required(ref, "phase", "actionRefs." + hand);
    if (typeof attackId !== "string" || !attackId.trim()) {
      throw new TypeError("actionRefs." + hand + ".attackId must be non-empty");
    }
    if (typeof phase !== "string" || !phase.trim()) {
      throw new TypeError("actionRefs." + hand + ".phase must be non-empty");
    }
    refs[hand] = Object.freeze({ attackId, phase });
  }
  return Object.freeze(refs);
}

function makeProxy(start, end = start) {
  return Object.freeze({ start, end });
}

/**
 * Build one immutable combat snapshot.
 *
 * Input joint/glove positions must already be in actor-root local CombatFrame
 * coordinates. This module never reads Three.js, RenderCamera, or live player state.
 * Prototype SYS-02 root Y is fixed at zero.
 */
export function createResolvedPose({
  actorId,
  simTick,
  spatialSnapshot,
  jointLocalTransforms,
  ownerByJointGroup,
  actionRefs = { L: null, R: null },
  gloveLocalPositions,
  constraintFlags = {}
} = {}) {
  if (typeof actorId !== "string" || !actorId.trim()) {
    throw new TypeError("actorId must be a non-empty string");
  }
  if (!Number.isSafeInteger(simTick) || simTick < 0) {
    throw new RangeError("simTick must be a non-negative safe integer");
  }

  const spatial = readSpatialSnapshot(spatialSnapshot);
  const combatFrame = createCombatFrame(spatial);
  const localJoints = readJointLocalTransforms(jointLocalTransforms);
  const owners = readOwnerMap(ownerByJointGroup);
  const gloves = readGloveLocalPositions(gloveLocalPositions);
  const actions = readActionRefs(actionRefs);
  const constraints = clonePlainData(assertRecord(constraintFlags, "constraintFlags"), "constraintFlags");

  const jointTransforms = {};
  for (const group of POSE_JOINT_GROUPS) {
    const local = localJoints[group];
    jointTransforms[group] = Object.freeze({
      position: transformPosition(local.position, combatFrame),
      rotation: transformRotation(local.rotation, spatial.facing)
    });
  }
  Object.freeze(jointTransforms);

  const gloveWorld = Object.freeze({
    L: transformPosition(gloves.L, combatFrame),
    R: transformPosition(gloves.R, combatFrame)
  });

  const collisionProxies = {};
  for (const hand of HANDS) {
    const prefix = hand === "L" ? "left" : "right";
    const shoulder = jointTransforms[prefix + "UpperArm"].position;
    const elbow = jointTransforms[prefix + "Forearm"].position;
    const wrist = jointTransforms[prefix + "Hand"].position;
    collisionProxies[hand] = Object.freeze({
      upperArm: makeProxy(shoulder, elbow),
      forearm: makeProxy(elbow, wrist),
      glove: makeProxy(gloveWorld[hand])
    });
  }

  return Object.freeze({
    schema: SCHEMA,
    actorId,
    simTick,
    poseVersion: actorId + ":" + simTick,
    spatialSnapshot: spatial,
    combatFrame,
    jointTransforms,
    ownerByJointGroup: owners,
    actionRefs: actions,
    gloveWorld,
    collisionProxies: Object.freeze(collisionProxies),
    constraintFlags: constraints
  });
}

function assertResolvedPose(value, label) {
  if (!value || typeof value !== "object" || value.schema !== SCHEMA) {
    throw new TypeError(label + " must be a ResolvedPose v1 snapshot");
  }
  if (!Number.isSafeInteger(value.simTick) || value.simTick < 0 ||
      typeof value.actorId !== "string" || !value.actorId.trim()) {
    throw new TypeError(label + " has invalid identity fields");
  }
  return value;
}

function movingSegment(previous, current) {
  return Object.freeze({
    from: Object.freeze({ start: previous.start, end: previous.end }),
    to: Object.freeze({ start: current.start, end: current.end })
  });
}

/** Pair consecutive immutable poses for SYS-04 swept contact queries. */
export function createResolvedPosePair(previous, current) {
  const next = assertResolvedPose(current, "current");
  if (previous !== null) {
    const prior = assertResolvedPose(previous, "previous");
    if (prior.actorId !== next.actorId) {
      throw new Error("ResolvedPose pair actors must match");
    }
    if (next.simTick !== prior.simTick + 1) {
      throw new RangeError("ResolvedPose pair must contain consecutive simTicks");
    }
  }

  if (previous === null) {
    return Object.freeze({
      schema: PAIR_SCHEMA,
      actorId: next.actorId,
      simTick: next.simTick,
      previous: null,
      current: next,
      sweeps: null
    });
  }

  const sweeps = {};
  for (const hand of HANDS) {
    const before = previous.collisionProxies[hand];
    const after = next.collisionProxies[hand];
    sweeps[hand] = Object.freeze({
      glove: Object.freeze({
        from: previous.gloveWorld[hand],
        to: next.gloveWorld[hand]
      }),
      upperArm: movingSegment(before.upperArm, after.upperArm),
      forearm: movingSegment(before.forearm, after.forearm)
    });
  }

  return Object.freeze({
    schema: PAIR_SCHEMA,
    actorId: next.actorId,
    simTick: next.simTick,
    previous,
    current: next,
    sweeps: Object.freeze(sweeps)
  });
}
