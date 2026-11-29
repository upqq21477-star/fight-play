import { createResolvedPosePair } from "../systems/sys-03-combat-motion/resolved-pose.js";

const HANDS = Object.freeze(["L", "R"]);
const POSE_SCHEMA = "fight.resolved-pose/v1";
const FRAME_SCHEMA = "fight.sys04-player-collision-frame/v1";
const RADII = Object.freeze({ upperArm: 0.072, forearm: 0.068, glove: 0.15 });

function blocker(proxy, radius, owner) {
  return Object.freeze({ start: proxy.start, end: proxy.end, radius, owner });
}

/** Build one SYS-04 frame. Only adjacent same-actor ticks may produce sweeps. */
export function createPlayerPoseCollisionFrame(previous, current) {
  if (!current || current.schema !== POSE_SCHEMA) {
    throw new TypeError("current must be a ResolvedPose v1 snapshot");
  }
  if (current.poseVersion !== current.actorId + ":" + current.simTick) {
    throw new TypeError("current poseVersion must match actorId and simTick");
  }
  const usablePrevious = previous &&
    previous.schema === POSE_SCHEMA &&
    previous.actorId === current.actorId &&
    previous.simTick + 1 === current.simTick
      ? previous
      : null;
  const posePair = createResolvedPosePair(usablePrevious, current);
  const gloveSweeps = {};
  const armBlockers = [];
  for (const hand of HANDS) {
    const proxies = current.collisionProxies[hand];
    gloveSweeps[hand] = posePair.sweeps
      ? posePair.sweeps[hand].glove
      : Object.freeze({ from: current.gloveWorld[hand], to: current.gloveWorld[hand] });
    armBlockers.push(
      blocker(proxies.upperArm, RADII.upperArm, hand + "_UPPER_ARM"),
      blocker(proxies.forearm, RADII.forearm, hand + "_FOREARM"),
      blocker(proxies.glove, RADII.glove, hand + "_FIST")
    );
  }
  const poseIdentity = Object.freeze({
    actorId: current.actorId, simTick: current.simTick, poseVersion: current.poseVersion
  });
  return Object.freeze({
    schema: FRAME_SCHEMA,
    actorId: current.actorId,
    simTick: current.simTick,
    poseVersion: current.poseVersion,
    poseIdentity,
    pose: current,
    posePair,
    hasTemporalSweep: posePair.sweeps !== null,
    gloveWorld: current.gloveWorld,
    gloveSweeps: Object.freeze(gloveSweeps),
    armBlockers: Object.freeze(armBlockers)
  });
}
