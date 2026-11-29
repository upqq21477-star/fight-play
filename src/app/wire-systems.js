import { applyCombatOutcome, createResourceRequest, applyResourceRequest } from "../state/fighter-state.js";
import { resolveCombatOutcome, outcomeDeltas } from "../combat/combat-resolver.js";
import { attackDefinitions } from "../systems/sys-03-combat-motion/attack-definitions.js";
import { mapTouchDeltaToHandTarget } from "../systems/sys-03-combat-motion/hand-workspace.js";
import { createPresentationEvent } from "../presentation/presentation-event.js";
import { resolvePresentationQuality } from "../presentation/quality-policy.js";
import { FixedStepClock } from "../core/simulation/fixed-step-clock.js";
import { analyzeTrajectory, evaluateStrikeCommit, classifyBilateralIntent } from "../systems/sys-01-input/hand-intent.js";
import { deriveAimIntent, selectAimTarget } from "../systems/sys-01-input/aim-intent.js";
import { sweptSphereIntersectsCapsule, sweptSpheresIntersect } from "../combat/capsule-collision.js";
import { TARGET_ZONE_DEFINITIONS, computeZoneExposure, getTargetZoneDefinition, weakpointDamageMultiplier } from "../combat/target-zones.js";
import { createHandActionSlots, canStartHandAction, assignHandAction, releaseHandAction, getActiveHandActions } from "../systems/sys-03-combat-motion/hand-action-slots.js";
import { resolvePoseArbitration } from "../systems/sys-03-combat-motion/pose-resolver.js";
import { createAttackLifecycle, advanceAttackLifecycle, interruptAttackLifecycle, recordAttackLifecycleOutcome } from "../systems/sys-03-combat-motion/attack-lifecycle.js";
import { createResolvedPose, createResolvedPosePair } from "../systems/sys-03-combat-motion/resolved-pose.js";
import { PLAYER_ARM_PROFILE, PLAYER_BODY_RIG, solvePlayerArmPose, solveTwoBoneIK, computeBodyDrive, controlPointToWorld, worldPointToControl, controlShoulderFor, reachableControlTarget } from "../systems/sys-03-combat-motion/player-arm-kinematics.js";
import { bodyFromHeight, HUMAN_RATIOS } from "../systems/sys-03-combat-motion/human-proportions.js";
import { GLOVE_CONTACT, constrainPlayerGloves, pushOutAlongLine } from "../systems/sys-03-combat-motion/glove-contact-constraints.js";
import { createHandTargetState, enqueueHandTargetCommand, consumeHandTargetCommands } from "../systems/sys-03-combat-motion/hand-target-state.js";
import { resolvePlayerPosture } from "../systems/sys-03-combat-motion/resolve-player-posture.js";
import { createStrikeCommandState, enqueueStrikeCandidate, consumeStrikeCandidates, cancelStrikeCandidates, clearStrikeCandidates } from "../systems/sys-03-combat-motion/strike-command-state.js";
import { groupContactCandidates } from "../combat/contact-batch.js";
import { createPlayerPoseCollisionFrame } from "../combat/resolved-pose-collision.js";
import { createContactFact } from "../combat/contact-fact.js";
import { DEFENSE_DECISION_TYPES, resolveDefenseDecision } from "../systems/sys-05-defense-counter/defense-decision.js";
import { createBalanceState, applyBalanceImpulse, stepBalanceState, balancePresentation } from "../state/balance-state.js";
import { deriveHitReaction } from "../combat/hit-reaction.js";
import { FACE_REGIONS, createInjuryState, classifyFaceRegion, applyFaceInjury } from "../state/injury-state.js";
import { applyFatigueEffort, recoverFatigue, fatiguePerformance } from "../state/fatigue-model.js";
import { getTouchControlProfile } from "../systems/sys-01-input/touch-capability.js";
import { createGyroHeadState, pushGyroSample, recenterGyroHead, isCalibrated, readGyroHead, stillnessDeg, rotationFromReference, effectiveScreenAngle } from "../systems/sys-01-input/gyro-head.js";
import { ARENA_BOUNDS, createSpatialAuthority } from "../systems/sys-02-movement-space/spatial-authority.js";
import { captureRenderState, interpolateRenderState } from "../core/simulation/render-interpolation.js";
import { buildPlayerPosePresentationTransforms } from "../presentation/player-posture-presenter.js";

export function wireSystems() {
  return Object.freeze({
    input: Object.freeze({
      analyzeTrajectory,
      evaluateStrikeCommit,
      classifyBilateralIntent,
      deriveAimIntent,
      selectAimTarget,
      getTouchControlProfile,
      createGyroHeadState,
      pushGyroSample,
      recenterGyroHead,
      isCalibrated,
      readGyroHead,
      stillnessDeg,
      rotationFromReference,
      effectiveScreenAngle
    }),
    combatMotion: Object.freeze({
      attackDefinitions,
      mapTouchDeltaToHandTarget,
      createHandActionSlots,
      canStartHandAction,
      assignHandAction,
      releaseHandAction,
      getActiveHandActions,
      resolvePoseArbitration,
      createAttackLifecycle,
      advanceAttackLifecycle,
      interruptAttackLifecycle,
      recordAttackLifecycleOutcome,
      createResolvedPose,
      createResolvedPosePair,
      PLAYER_ARM_PROFILE,
      PLAYER_BODY_RIG,
      bodyFromHeight,
      HUMAN_RATIOS,
      computeBodyDrive,
      controlPointToWorld,
      worldPointToControl,
      controlShoulderFor,
      reachableControlTarget,
      GLOVE_CONTACT,
      constrainPlayerGloves,
      pushOutAlongLine,
      solvePlayerArmPose,
      solveTwoBoneIK,
      createHandTargetState,
      enqueueHandTargetCommand,
      consumeHandTargetCommands,
      resolvePlayerPosture,
      createStrikeCommandState,
      enqueueStrikeCandidate,
      consumeStrikeCandidates,
      cancelStrikeCandidates,
      clearStrikeCandidates
    }),
    hitDetection: Object.freeze({
      resolveCombatOutcome,
      outcomeDeltas,
      sweptSphereIntersectsCapsule,
      sweptSpheresIntersect,
      TARGET_ZONE_DEFINITIONS,
      computeZoneExposure,
      getTargetZoneDefinition,
      weakpointDamageMultiplier,
      groupContactCandidates,
      createPlayerPoseCollisionFrame,
      createContactFact
    }),
    defense: Object.freeze({
      DEFENSE_DECISION_TYPES,
      resolveDefenseDecision
    }),
    fighterState: Object.freeze({
      applyCombatOutcome,
      createResourceRequest,
      applyResourceRequest,
      createBalanceState,
      applyBalanceImpulse,
      stepBalanceState,
      balancePresentation,
      deriveHitReaction,
      FACE_REGIONS,
      createInjuryState,
      classifyFaceRegion,
      applyFaceInjury,
      applyFatigueEffort,
      recoverFatigue,
      fatiguePerformance
    }),
    presentation: Object.freeze({
      createPresentationEvent,
      resolvePresentationQuality,
      buildPlayerPosePresentationTransforms
    }),
    core: Object.freeze({
      FixedStepClock,
      captureRenderState,
      interpolateRenderState
    }),
    movementSpace: Object.freeze({
      ARENA_BOUNDS,
      createSpatialAuthority
    })
  });
}
