const HANDS = Object.freeze(["L", "R"]);
const COMMAND_TYPES = Object.freeze([
  "POINTER_BEGIN",
  "POINTER_MOVE",
  "POINTER_END",
  "POINTER_RETURN",
  "POINTER_CANCEL",
  "CLEAR"
]);
const TARGET_BOUNDS = Object.freeze({
  L: Object.freeze({ minX: -0.92, maxX: -0.12 }),
  R: Object.freeze({ minX: 0.12, maxX: 0.92 }),
  minY: -0.32,
  maxY: 0.58,
  minZ: -1.65,
  maxZ: -0.36
});
const SCHEMA = "fight.hand-target-state/v1";

function assertRecord(value, label, allowedKeys) {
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
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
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
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
    throw new TypeError(label + "." + key + " is required");
  }
  return descriptor.value;
}

function finite(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
  return value;
}

function readHand(hand, label = "hand") {
  if (!HANDS.includes(hand)) throw new TypeError(label + " must be L or R");
  return hand;
}

function readPointerId(pointerId) {
  if (!Number.isSafeInteger(pointerId) || pointerId < 0) {
    throw new TypeError("pointerId must be a non-negative safe integer");
  }
  return pointerId;
}

function readTarget(value, hand, label = "target") {
  const target = assertRecord(value, label, ["x", "y", "z"]);
  const x = finite(required(target, "x", label), label + ".x");
  const y = finite(required(target, "y", label), label + ".y");
  const z = finite(required(target, "z", label), label + ".z");
  const bounds = TARGET_BOUNDS[hand];
  if (x < bounds.minX || x > bounds.maxX ||
      y < TARGET_BOUNDS.minY || y > TARGET_BOUNDS.maxY ||
      z < TARGET_BOUNDS.minZ || z > TARGET_BOUNDS.maxZ) {
    throw new RangeError(label + " is outside the existing hand-workspace bounds");
  }
  return Object.freeze({ x, y, z });
}

function makeHand(target) {
  return Object.freeze({
    target,
    source: "BASE_GUARD",
    activePointerId: null,
    pointerStartTarget: null,
    pointerStartSource: null
  });
}

function assertState(state) {
  const value = assertRecord(state, "state", [
    "schema", "simTick", "revision", "nextSequence", "initialTargets", "hands", "pendingCommands"
  ]);
  if (value.schema !== SCHEMA) throw new TypeError("state schema mismatch");
  if (!Number.isSafeInteger(value.simTick) || value.simTick < 0) throw new TypeError("state simTick is invalid");
  if (!Number.isSafeInteger(value.revision) || value.revision < 0) throw new TypeError("state revision is invalid");
  if (!Number.isSafeInteger(value.nextSequence) || value.nextSequence < 1) throw new TypeError("state nextSequence is invalid");
  return value;
}

/**
 * Create the simulation-owned HandTarget state.
 * Initial targets are authored workspace coordinates, not render transforms.
 */
export function createHandTargetState({ initialTargets, simTick = 0 } = {}) {
  if (!Number.isSafeInteger(simTick) || simTick < 0) {
    throw new RangeError("simTick must be a non-negative safe integer");
  }
  const source = assertRecord(initialTargets, "initialTargets", HANDS);
  const targets = Object.freeze({
    L: readTarget(required(source, "L", "initialTargets"), "L", "initialTargets.L"),
    R: readTarget(required(source, "R", "initialTargets"), "R", "initialTargets.R")
  });
  return Object.freeze({
    schema: SCHEMA,
    simTick,
    revision: 0,
    nextSequence: 1,
    initialTargets: targets,
    hands: Object.freeze({
      L: makeHand(targets.L),
      R: makeHand(targets.R)
    }),
    pendingCommands: Object.freeze([])
  });
}

/**
 * Enqueue input intent as immutable data. It does not update simulation targets
 * or touch any presentation object; consumeHandTargetCommands applies it on a fixed tick.
 */
export function enqueueHandTargetCommand(state, command) {
  const current = assertState(state);
  const input = assertRecord(command, "command", [
    "type", "hand", "pointerId", "target", "reason"
  ]);
  const type = required(input, "type", "command");
  if (!COMMAND_TYPES.includes(type)) throw new TypeError("command type is unsupported");

  const sequence = current.nextSequence;
  const queued = { sequence, type };
  if (type !== "CLEAR") {
    queued.hand = readHand(required(input, "hand", "command"));
    queued.pointerId = readPointerId(required(input, "pointerId", "command"));
  } else if (Object.hasOwn(input, "hand") || Object.hasOwn(input, "pointerId") ||
             Object.hasOwn(input, "target")) {
    throw new TypeError("CLEAR does not accept hand, pointerId, or target");
  }

  if (type === "POINTER_MOVE") {
    queued.target = readTarget(required(input, "target", "command"), queued.hand);
  } else if (Object.hasOwn(input, "target")) {
    throw new TypeError("only POINTER_MOVE accepts a target");
  }

  if (type === "POINTER_CANCEL") {
    const reason = input.reason === undefined ? "CANCEL" : input.reason;
    if (!["CANCEL", "LOST_CAPTURE", "BLUR", "ORIENTATION", "RESET"].includes(reason)) {
      throw new TypeError("cancel reason is unsupported");
    }
    queued.reason = reason;
  } else if (Object.hasOwn(input, "reason")) {
    throw new TypeError("only POINTER_CANCEL accepts a reason");
  }

  const frozenCommand = Object.freeze(queued);
  return Object.freeze({
    ...current,
    nextSequence: sequence + 1,
    pendingCommands: Object.freeze([...current.pendingCommands, frozenCommand])
  });
}

function replaceHand(hands, hand, value) {
  return Object.freeze({ ...hands, [hand]: Object.freeze(value) });
}

/**
 * Apply all queued input commands at exactly one next simulation tick.
 * Invalid/stale commands are reported, never silently converted into another hand's input.
 */
export function consumeHandTargetCommands(state, simTick) {
  const current = assertState(state);
  if (!Number.isSafeInteger(simTick) || simTick !== current.simTick + 1) {
    throw new RangeError("HandTarget state must advance by exactly one simTick");
  }

  let hands = current.hands;
  let revision = current.revision;
  const appliedCommands = [];
  const rejectedCommands = [];

  for (const command of current.pendingCommands) {
    const { type, hand, pointerId } = command;
    if (type === "CLEAR") {
      hands = Object.freeze({
        L: makeHand(current.initialTargets.L),
        R: makeHand(current.initialTargets.R)
      });
      revision += 1;
      appliedCommands.push(command.sequence);
      continue;
    }

    const active = hands[hand];
    if (type === "POINTER_BEGIN") {
      const other = hands[hand === "L" ? "R" : "L"];
      if (active.activePointerId !== null) {
        rejectedCommands.push(Object.freeze({ sequence: command.sequence, reason: "HAND_POINTER_OCCUPIED" }));
        continue;
      }
      if (other.activePointerId === pointerId) {
        rejectedCommands.push(Object.freeze({ sequence: command.sequence, reason: "POINTER_ALREADY_OWNED" }));
        continue;
      }
      hands = replaceHand(hands, hand, {
        ...active,
        activePointerId: pointerId,
        pointerStartTarget: active.target,
        pointerStartSource: active.source
      });
    } else {
      if (active.activePointerId !== pointerId) {
        rejectedCommands.push(Object.freeze({
          sequence: command.sequence,
          reason: type === "POINTER_MOVE" ? "POINTER_NOT_OWNER" : "POINTER_NOT_ACTIVE"
        }));
        continue;
      }
      if (type === "POINTER_MOVE") {
        hands = replaceHand(hands, hand, {
          ...active,
          target: command.target,
          source: "HAND_POINTER"
        });
      } else if (type === "POINTER_END") {
        hands = replaceHand(hands, hand, {
          ...active,
          source: "HAND_POINTER_RELEASED",
          activePointerId: null,
          pointerStartTarget: null,
          pointerStartSource: null
        });
      } else if (type === "POINTER_CANCEL" || type === "POINTER_RETURN") {
        hands = replaceHand(hands, hand, {
          ...active,
          target: active.pointerStartTarget,
          source: active.pointerStartSource,
          activePointerId: null,
          pointerStartTarget: null,
          pointerStartSource: null
        });
      }
    }
    revision += 1;
    appliedCommands.push(command.sequence);
  }

  return Object.freeze({
    state: Object.freeze({
      ...current,
      simTick,
      revision,
      hands,
      pendingCommands: Object.freeze([])
    }),
    appliedCommands: Object.freeze(appliedCommands),
    rejectedCommands: Object.freeze(rejectedCommands)
  });
}
