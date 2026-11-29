export const ARENA_BOUNDS = Object.freeze({
  minX: -2.7,
  maxX: 2.7,
  minZ: -2.7,
  maxZ: 2.35
});

function finite(value, label) {
  if (!Number.isFinite(value)) {
    throw new TypeError(label + " must be a finite number");
  }
  return value;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function actorFields(actor) {
  if (actor === "player") return ["x", "z", "facing"];
  if (actor === "enemy") return ["x", "z"];
  throw new TypeError("Unknown spatial actor: " + actor);
}

function snapshotActor(actor, source) {
  const value = {};
  for (const field of actorFields(actor)) value[field] = source[field];
  return Object.freeze(value);
}

export function createSpatialAuthority({ player, enemy, bounds = ARENA_BOUNDS } = {}) {
  if (!player || !enemy || typeof player !== "object" || typeof enemy !== "object") {
    throw new TypeError("Initial player and enemy spatial states are required");
  }
  const limits = Object.freeze({
    minX: finite(bounds.minX, "bounds.minX"),
    maxX: finite(bounds.maxX, "bounds.maxX"),
    minZ: finite(bounds.minZ, "bounds.minZ"),
    maxZ: finite(bounds.maxZ, "bounds.maxZ")
  });
  if (limits.minX > limits.maxX || limits.minZ > limits.maxZ) {
    throw new RangeError("Arena bounds are inverted");
  }

  const state = {
    player: {
      x: finite(player.x, "player.x"),
      z: finite(player.z, "player.z"),
      facing: finite(player.facing, "player.facing")
    },
    enemy: {
      x: finite(enemy.x, "enemy.x"),
      z: finite(enemy.z, "enemy.z")
    }
  };
  let presentationView = null;
  const attached = new WeakMap();

  function read(actor, field) {
    const currentView = presentationView && presentationView[actor];
    if (currentView && Object.prototype.hasOwnProperty.call(currentView, field)) {
      return currentView[field];
    }
    return state[actor][field];
  }

  function assertMutable() {
    if (presentationView) {
      throw new Error("Spatial authority is read-only during presentation");
    }
  }

  function getSnapshot() {
    return Object.freeze({
      player: snapshotActor("player", state.player),
      enemy: snapshotActor("enemy", state.enemy)
    });
  }

  function attach(entity, actor) {
    if (!entity || typeof entity !== "object") {
      throw new TypeError("A spatial entity object is required");
    }
    const fields = actorFields(actor);
    if (attached.has(entity)) {
      throw new Error("Spatial entity is already attached");
    }
    for (const field of fields) {
      const descriptor = Object.getOwnPropertyDescriptor(entity, field);
      if (descriptor && descriptor.configurable === false) {
        throw new TypeError("Cannot attach spatial field " + actor + "." + field);
      }
    }
    for (const field of fields) {
      Object.defineProperty(entity, field, {
        enumerable: true,
        configurable: false,
        get() {
          return read(actor, field);
        },
        set() {
          throw new TypeError("Spatial field " + actor + "." + field + " is read-only; use the SYS-02 authority API");
        }
      });
    }
    attached.set(entity, actor);
    return entity;
  }

  function setPosition(actor, position) {
    assertMutable();
    if (!position || typeof position !== "object") {
      throw new TypeError("A spatial position patch is required");
    }
    const fields = actorFields(actor);
    let changed = false;
    for (const field of fields) {
      if (Object.prototype.hasOwnProperty.call(position, field)) {
        state[actor][field] = finite(position[field], actor + "." + field);
        changed = true;
      }
    }
    if (!changed) throw new TypeError("The spatial position patch has no supported fields");
    return snapshotActor(actor, state[actor]);
  }

  function turnPlayer(turnInput, turnRate, deltaSeconds) {
    assertMutable();
    const turn = finite(turnInput, "turnInput");
    const rate = finite(turnRate, "turnRate");
    const delta = finite(deltaSeconds, "deltaSeconds");
    const nextFacing = state.player.facing + turn * rate * delta;
    state.player.facing = Math.atan2(Math.sin(nextFacing), Math.cos(nextFacing));
    return state.player.facing;
  }

  function movePlayerByLocalInput(inputX, inputY, speed, deltaSeconds) {
    assertMutable();
    let ix = finite(inputX, "inputX");
    let iy = finite(inputY, "inputY");
    const movementSpeed = finite(speed, "speed");
    const delta = finite(deltaSeconds, "deltaSeconds");
    const magnitude = Math.hypot(ix, iy);
    const moveMagnitude = Math.min(1, magnitude);
    if (magnitude > 1) {
      ix /= magnitude;
      iy /= magnitude;
    }

    const facing = state.player.facing;
    const rightX = Math.cos(facing);
    const rightZ = Math.sin(facing);
    const forwardX = Math.sin(facing);
    const forwardZ = -Math.cos(facing);
    state.player.x = clamp(
      state.player.x + (ix * rightX - iy * forwardX) * movementSpeed * delta,
      limits.minX,
      limits.maxX
    );
    state.player.z = clamp(
      state.player.z + (ix * rightZ - iy * forwardZ) * movementSpeed * delta,
      limits.minZ,
      limits.maxZ
    );
    return moveMagnitude;
  }

  function moveEnemyTowardsPlayer(speed, deltaSeconds) {
    assertMutable();
    const movementSpeed = finite(speed, "speed");
    const delta = finite(deltaSeconds, "deltaSeconds");
    const dx = state.player.x - state.enemy.x;
    const dz = state.player.z - state.enemy.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0) {
      state.enemy.x += (dx / distance) * movementSpeed * delta;
      state.enemy.z += (dz / distance) * movementSpeed * delta;
    }
    return distance;
  }

  function distanceTo(position) {
    if (!position || typeof position !== "object") {
      throw new TypeError("A target XZ position is required");
    }
    return Math.hypot(
      finite(position.x, "position.x") - read("player", "x"),
      finite(position.z, "position.z") - read("player", "z")
    );
  }

  function resolveBodySpacing(minDistance) {
    assertMutable();
    const minimum = finite(minDistance, "minDistance");
    if (minimum < 0) throw new RangeError("minDistance must not be negative");
    let dx = state.player.x - state.enemy.x;
    let dz = state.player.z - state.enemy.z;
    let distance = Math.hypot(dx, dz);
    if (distance >= minimum) return false;
    if (distance < 0.0001) {
      dx = 0;
      dz = 1;
      distance = 1;
    }
    state.player.x = clamp(
      state.enemy.x + (dx / distance) * minimum,
      limits.minX,
      limits.maxX
    );
    state.player.z = clamp(
      state.enemy.z + (dz / distance) * minimum,
      limits.minZ,
      limits.maxZ
    );
    return true;
  }

  function withPresentationView(pose, callback) {
    if (typeof callback !== "function") {
      throw new TypeError("A presentation callback is required");
    }
    if (!pose || !pose.player || !pose.enemy) {
      throw new TypeError("An interpolated player and enemy pose is required");
    }
    const nextView = {
      player: {
        x: finite(pose.player.x, "pose.player.x"),
        z: finite(pose.player.z, "pose.player.z"),
        facing: finite(pose.player.facing, "pose.player.facing")
      },
      enemy: {
        x: finite(pose.enemy.x, "pose.enemy.x"),
        z: finite(pose.enemy.z, "pose.enemy.z")
      }
    };
    const previousView = presentationView;
    presentationView = nextView;
    try {
      return callback();
    } finally {
      presentationView = previousView;
    }
  }

  return Object.freeze({
    attach,
    getSnapshot,
    setPosition,
    turnPlayer,
    movePlayerByLocalInput,
    moveEnemyTowardsPlayer,
    distanceTo,
    resolveBodySpacing,
    withPresentationView
  });
}
