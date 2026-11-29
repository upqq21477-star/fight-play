const HANDS = Object.freeze(["L", "R"]);
const TARGET_ZONES = Object.freeze(["HEAD", "TORSO", "ABDOMEN", "LIVER_LEFT", "LIVER_RIGHT"]);
const SCHEMA = "fight.strike-command-state/v1";
const TARGET_BOUNDS = Object.freeze({
  L: Object.freeze({ minX: -0.92, maxX: -0.12 }),
  R: Object.freeze({ minX: 0.12, maxX: 0.92 }),
  minY: -0.32,
  maxY: 0.58,
  minZ: -1.65,
  maxZ: -0.36
});

function record(value, label, allowedKeys) {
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
    if (allowedKeys && !allowedKeys.includes(key)) {
      throw new TypeError(label + " contains unsupported field " + key);
    }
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

function unit(value, label) {
  const result = finite(value, label);
  if (result < 0 || result > 1) throw new RangeError(label + " must be within [0, 1]");
  return result;
}

function readTarget(value, hand) {
  const target = record(value, "candidate.target", ["x", "y", "z"]);
  const x = finite(required(target, "x", "candidate.target"), "candidate.target.x");
  const y = finite(required(target, "y", "candidate.target"), "candidate.target.y");
  const z = finite(required(target, "z", "candidate.target"), "candidate.target.z");
  const bounds = TARGET_BOUNDS[hand];
  if (x < bounds.minX || x > bounds.maxX ||
      y < TARGET_BOUNDS.minY || y > TARGET_BOUNDS.maxY ||
      z < TARGET_BOUNDS.minZ || z > TARGET_BOUNDS.maxZ) {
    throw new RangeError("candidate.target is outside the existing hand-workspace bounds");
  }
  return Object.freeze({ x, y, z });
}

function readCandidate(value) {
  const source = record(value, "candidate", [
    "hand", "pointerId", "sampleTime", "displacement", "dx", "dy",
    "speed", "durationMs", "pathLength", "curvature", "aimAlignment",
    "reachIntent", "strikeQuality", "targetZone", "targetPose"
  ]);
  const hand = required(source, "hand", "candidate");
  if (!HANDS.includes(hand)) throw new TypeError("candidate.hand must be L or R");
  const pointerId = required(source, "pointerId", "candidate");
  if (!Number.isSafeInteger(pointerId) || pointerId < 0) {
    throw new TypeError("candidate.pointerId must be a non-negative safe integer");
  }
  const targetZone = required(source, "targetZone", "candidate");
  if (!TARGET_ZONES.includes(targetZone)) throw new TypeError("candidate.targetZone is unsupported");

  const candidate = {
    hand,
    pointerId,
    sampleTime: finite(required(source, "sampleTime", "candidate"), "candidate.sampleTime"),
    displacement: finite(required(source, "displacement", "candidate"), "candidate.displacement"),
    dx: finite(required(source, "dx", "candidate"), "candidate.dx"),
    dy: finite(required(source, "dy", "candidate"), "candidate.dy"),
    speed: finite(required(source, "speed", "candidate"), "candidate.speed"),
    durationMs: finite(required(source, "durationMs", "candidate"), "candidate.durationMs"),
    pathLength: finite(required(source, "pathLength", "candidate"), "candidate.pathLength"),
    curvature: finite(required(source, "curvature", "candidate"), "candidate.curvature"),
    aimAlignment: unit(required(source, "aimAlignment", "candidate"), "candidate.aimAlignment"),
    reachIntent: unit(required(source, "reachIntent", "candidate"), "candidate.reachIntent"),
    strikeQuality: unit(required(source, "strikeQuality", "candidate"), "candidate.strikeQuality"),
    targetZone,
    targetPose: readTarget(required(source, "targetPose", "candidate"), hand)
  };
  for (const key of ["displacement", "speed", "durationMs", "pathLength"]) {
    if (candidate[key] < 0) throw new RangeError("candidate." + key + " must not be negative");
  }
  if (candidate.durationMs <= 0 || candidate.curvature < 1) {
    throw new RangeError("candidate duration must be positive and curvature must be at least 1");
  }
  return Object.freeze(candidate);
}

function assertState(state) {
  const value = record(state, "state", [
    "schema", "simTick", "nextSequence", "pendingCandidates"
  ]);
  if (value.schema !== SCHEMA) throw new TypeError("state schema mismatch");
  if (!Number.isSafeInteger(value.simTick) || value.simTick < 0) {
    throw new TypeError("state simTick is invalid");
  }
  if (!Number.isSafeInteger(value.nextSequence) || value.nextSequence < 1) {
    throw new TypeError("state nextSequence is invalid");
  }
  if (!Array.isArray(value.pendingCandidates)) throw new TypeError("state pendingCandidates must be an array");
  return value;
}

export function createStrikeCommandState({ simTick = 0 } = {}) {
  if (!Number.isSafeInteger(simTick) || simTick < 0) {
    throw new RangeError("simTick must be a non-negative safe integer");
  }
  return Object.freeze({
    schema: SCHEMA,
    simTick,
    nextSequence: 1,
    pendingCandidates: Object.freeze([])
  });
}

/**
 * Queue a data-only candidate. It cannot commit an attack or mutate fighter state.
 * A newer candidate from the same hand/pointer replaces its unconsumed predecessor.
 */
export function enqueueStrikeCandidate(state, candidate) {
  const current = assertState(state);
  const value = readCandidate(candidate);
  const sequence = current.nextSequence;
  const pending = current.pendingCandidates.filter(item =>
    item.hand !== value.hand || item.pointerId !== value.pointerId
  );
  const entry = Object.freeze({ sequence, ...value });
  return Object.freeze({
    ...current,
    nextSequence: sequence + 1,
    pendingCandidates: Object.freeze([...pending, entry])
  });
}

/** Consume all pending candidates once, on the next consecutive fixed simulation tick. */
export function consumeStrikeCandidates(state, simTick) {
  const current = assertState(state);
  if (!Number.isSafeInteger(simTick) || simTick !== current.simTick + 1) {
    throw new RangeError("Strike command state must advance by exactly one simTick");
  }
  return Object.freeze({
    state: Object.freeze({
      ...current,
      simTick,
      pendingCandidates: Object.freeze([])
    }),
    candidates: Object.freeze([...current.pendingCandidates])
  });
}

/** Remove a pre-commit candidate when its pointer is cancelled or loses ownership. */
export function cancelStrikeCandidates(state, hand, pointerId) {
  const current = assertState(state);
  if (!HANDS.includes(hand)) throw new TypeError("hand must be L or R");
  if (!Number.isSafeInteger(pointerId) || pointerId < 0) {
    throw new TypeError("pointerId must be a non-negative safe integer");
  }
  const pendingCandidates = current.pendingCandidates.filter(item =>
    item.hand !== hand || item.pointerId !== pointerId
  );
  if (pendingCandidates.length === current.pendingCandidates.length) return current;
  return Object.freeze({ ...current, pendingCandidates: Object.freeze(pendingCandidates) });
}

/** Clear unconsumed candidates on pause, focus loss, reset or scene teardown. */
export function clearStrikeCandidates(state) {
  const current = assertState(state);
  if (current.pendingCandidates.length === 0) return current;
  return Object.freeze({ ...current, pendingCandidates: Object.freeze([]) });
}
