export function createFramePacer(targetFps = 60) {
  if (!Number.isFinite(targetFps) || targetFps <= 0) {
    throw new RangeError("targetFps must be positive");
  }

  const targetIntervalMs = 1000 / targetFps;
  let lastTimestamp = null;
  let accumulatedMs = 0;

  function shouldRun(timestampMs) {
    if (!Number.isFinite(timestampMs)) return false;

    if (lastTimestamp === null) {
      lastTimestamp = timestampMs;
      return true;
    }

    if (timestampMs < lastTimestamp) {
      lastTimestamp = timestampMs;
      accumulatedMs = 0;
      return true;
    }

    accumulatedMs += timestampMs - lastTimestamp;
    lastTimestamp = timestampMs;

    const elapsedIntervals = Math.floor((accumulatedMs + 0.001) / targetIntervalMs);
    if (elapsedIntervals < 1) return false;
    accumulatedMs = Math.max(0, accumulatedMs - elapsedIntervals * targetIntervalMs);
    return true;
  }

  function reset() {
    lastTimestamp = null;
    accumulatedMs = 0;
  }

  return Object.freeze({ shouldRun, reset });
}

export function createGameLoop({
  clock,
  shouldPause,
  updateStep,
  renderFrame,
  updateMetrics,
  onFrameTimestamp = () => {}
}) {
  if (!clock || typeof clock.advance !== "function" || !Number.isFinite(clock.stepSeconds) || clock.stepSeconds <= 0) {
    throw new TypeError("A fixed-step clock is required");
  }
  for (const [name, callback] of Object.entries({ shouldPause, updateStep, renderFrame, updateMetrics, onFrameTimestamp })) {
    if (typeof callback !== "function") {
      throw new TypeError(name + " must be a function");
    }
  }

  let lastFrame = 0;

  function frame(now) {
    if (!lastFrame) lastFrame = now;
    const frameInterval = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    onFrameTimestamp(now);

    const stepResult = clock.advance(frameInterval, shouldPause());
    const firstSimTick = Number.isSafeInteger(clock.totalSteps)
      ? clock.totalSteps - stepResult.steps + 1
      : null;
    for (let i = 0; i < stepResult.steps; i += 1) {
      updateStep(clock.stepSeconds, firstSimTick === null ? undefined : firstSimTick + i);
    }

    const presentationDelta = Math.min(frameInterval, 0.05);
    renderFrame({ stepResult, presentationDelta, frameInterval, now });
    updateMetrics(now, frameInterval);
  }

  function resetFrameTimestamp() {
    lastFrame = 0;
    onFrameTimestamp(0);
  }

  return Object.freeze({ frame, resetFrameTimestamp });
}
