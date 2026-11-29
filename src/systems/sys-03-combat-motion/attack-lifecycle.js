const PHASES = Object.freeze([
  "COMMITTED", "WINDUP", "ACTIVE", "RECOIL", "RECOVERY", "RELEASED"
]);
export const ATTACK_LIFECYCLE_PHASES = PHASES;

const OUTCOME_TYPES = new Set([
  "CLEAN_HIT", "GLANCING_HIT", "WHIFF", "BLOCKED", "PARRIED"
]);
const INTERRUPT_REASONS = new Set([
  "BLOCKED", "PARRIED", "IMPACT", "FORCED_LOCK"
]);

function finite(value, name) {
  if (!Number.isFinite(value)) throw new TypeError(name + " must be finite");
  return value;
}

function assertLifecycle(state) {
  if (!state || typeof state !== "object" || state.schema !== "fight.attack-lifecycle/v1") {
    throw new TypeError("A valid AttackLifecycle v1 state is required");
  }
}

function freezeState(state) {
  return Object.freeze({
    ...state,
    contactWindow: Object.freeze([...state.contactWindow]),
    terminalOutcome: state.terminalOutcome ? Object.freeze({ ...state.terminalOutcome }) : null
  });
}

export function createAttackLifecycle({
  attackId,
  committedAt,
  duration,
  contactWindow,
  recoveryExtra = 0,
  recoilDuration = 0.16
} = {}) {
  if (typeof attackId !== "string" || !attackId.trim()) {
    throw new TypeError("attackId must be a non-empty string");
  }
  finite(committedAt, "committedAt");
  finite(duration, "duration");
  finite(recoveryExtra, "recoveryExtra");
  finite(recoilDuration, "recoilDuration");
  if (duration <= 0) throw new RangeError("duration must be positive");
  if (recoveryExtra < 0) throw new RangeError("recoveryExtra must not be negative");
  if (recoilDuration <= 0) throw new RangeError("recoilDuration must be positive");
  if (!Array.isArray(contactWindow) || contactWindow.length !== 2) {
    throw new TypeError("contactWindow must contain [start, end]");
  }
  const [windowStart, windowEnd] = contactWindow;
  finite(windowStart, "contactWindow[0]");
  finite(windowEnd, "contactWindow[1]");
  if (windowStart < 0 || windowEnd > 1 || windowStart > windowEnd) {
    throw new RangeError("contactWindow must satisfy 0 <= start <= end <= 1");
  }

  return freezeState({
    schema: "fight.attack-lifecycle/v1",
    attackId,
    phase: "COMMITTED",
    committedAt,
    duration,
    contactWindow: [windowStart, windowEnd],
    recoveryExtra,
    recoilDuration,
    phaseStartedAt: committedAt,
    lastUpdatedAt: committedAt,
    recoveryStartedAt: null,
    releaseAt: null,
    recoilUntil: null,
    interrupted: false,
    interruptEventId: null,
    interruptReason: null,
    terminalOutcome: null
  });
}

/**
 * Advance the committed action using simulation time.
 * Pre-commit input cancellation is intentionally outside this module.
 */
export function advanceAttackLifecycle(state, now) {
  assertLifecycle(state);
  finite(now, "now");
  if (now < state.lastUpdatedAt) throw new RangeError("AttackLifecycle time must be monotonic");
  if (now === state.lastUpdatedAt || state.phase === "RELEASED") return state;

  if (state.phase === "RECOIL") {
    if (now < state.recoilUntil) {
      return freezeState({ ...state, lastUpdatedAt: now });
    }
    return freezeState({
      ...state,
      phase: "RECOVERY",
      phaseStartedAt: state.recoilUntil,
      recoveryStartedAt: state.recoilUntil,
      releaseAt: state.recoilUntil,
      lastUpdatedAt: now
    });
  }

  if (state.interrupted && state.phase === "RECOVERY") {
    if (now >= state.releaseAt) {
      return freezeState({
        ...state,
        phase: "RELEASED",
        phaseStartedAt: state.releaseAt,
        lastUpdatedAt: now
      });
    }
    return freezeState({ ...state, lastUpdatedAt: now });
  }

  const elapsed = Math.max(0, now - state.committedAt);
  const progress = elapsed / state.duration;
  const windowStartAt = state.committedAt + state.duration * state.contactWindow[0];
  const windowEndAt = state.committedAt + state.duration * state.contactWindow[1];
  let phase;
  let phaseStartedAt = state.phaseStartedAt;
  let recoveryStartedAt = state.recoveryStartedAt;
  let releaseAt = state.releaseAt;

  if (elapsed === 0) {
    phase = "COMMITTED";
    phaseStartedAt = state.committedAt;
  } else if (progress < state.contactWindow[0]) {
    phase = "WINDUP";
    phaseStartedAt = state.committedAt;
  } else if (progress <= state.contactWindow[1]) {
    phase = "ACTIVE";
    phaseStartedAt = windowStartAt;
  } else if (progress < 1) {
    phase = "RECOVERY";
    phaseStartedAt = windowEndAt;
  } else {
    phase = "RECOVERY";
    phaseStartedAt = windowEndAt;
    if (recoveryStartedAt === null) {
      recoveryStartedAt = now;
      releaseAt = recoveryStartedAt + state.recoveryExtra;
    }
    if (now >= releaseAt) {
      phase = "RELEASED";
      phaseStartedAt = releaseAt;
    }
  }

  return freezeState({
    ...state,
    phase,
    phaseStartedAt,
    recoveryStartedAt,
    releaseAt,
    lastUpdatedAt: now
  });
}

/**
 * Apply a correlated interruption to this attack only.
 * Duplicate event IDs are idempotent and do not extend the recoil timer.
 */
export function interruptAttackLifecycle(state, {
  attackId,
  eventId,
  reason,
  occurredAt,
  recoilDuration
} = {}) {
  assertLifecycle(state);
  if (attackId !== state.attackId) throw new Error("Interrupt attackId does not match lifecycle");
  if (typeof eventId !== "string" || !eventId.trim()) throw new TypeError("eventId must be a non-empty string");
  if (!INTERRUPT_REASONS.has(reason)) throw new TypeError("Unsupported interruption reason: " + String(reason));
  finite(occurredAt, "occurredAt");
  const duration = recoilDuration === undefined ? state.recoilDuration : finite(recoilDuration, "recoilDuration");
  if (duration <= 0) throw new RangeError("recoilDuration must be positive");
  if (state.interruptEventId === eventId) return state;
  if (state.interruptEventId !== null) throw new Error("AttackLifecycle already has an interruption event");
  if (state.phase === "RELEASED") throw new Error("A released attack cannot be interrupted");

  const advanced = advanceAttackLifecycle(state, occurredAt);
  if (advanced.phase === "RELEASED") throw new Error("A released attack cannot be interrupted");
  return freezeState({
    ...advanced,
    phase: "RECOIL",
    phaseStartedAt: occurredAt,
    lastUpdatedAt: occurredAt,
    recoilDuration: duration,
    recoilUntil: occurredAt + duration,
    interrupted: true,
    interruptEventId: eventId,
    interruptReason: reason
  });
}

/**
 * Record the one terminal SYS-04 outcome for this attack.
 * Clean/glancing/whiff outcomes do not end the action; blocked/parried outcomes recoil.
 */
export function recordAttackLifecycleOutcome(state, {
  attackId,
  outcomeId,
  type,
  occurredAt
} = {}) {
  assertLifecycle(state);
  if (attackId !== state.attackId) throw new Error("Outcome attackId does not match lifecycle");
  if (typeof outcomeId !== "string" || !outcomeId.trim()) {
    throw new TypeError("outcomeId must be a non-empty string");
  }
  if (!OUTCOME_TYPES.has(type)) throw new TypeError("Unsupported lifecycle outcome type: " + String(type));
  finite(occurredAt, "occurredAt");

  if (state.terminalOutcome) {
    if (state.terminalOutcome.outcomeId === outcomeId && state.terminalOutcome.type === type) return state;
    throw new Error("AttackLifecycle already has a terminal outcome");
  }

  const advanced = advanceAttackLifecycle(state, occurredAt);
  if (advanced.phase === "RELEASED") throw new Error("A released attack cannot receive an outcome");
  const withOutcome = freezeState({
    ...advanced,
    terminalOutcome: { outcomeId, type, occurredAt },
    lastUpdatedAt: occurredAt
  });

  if (type === "BLOCKED" || type === "PARRIED") {
    return interruptAttackLifecycle(withOutcome, {
      attackId,
      eventId: outcomeId,
      reason: type,
      occurredAt
    });
  }
  return withOutcome;
}
