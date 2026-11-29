/**
 * Best-effort mobile fullscreen + landscape request.
 * Must be invoked directly from a trusted user activation (for example Start click).
 * Unsupported or denied APIs are reported as data and never crash game startup.
 */
export async function requestLandscapeMode({ documentTarget, screenTarget } = {}) {
  const element = documentTarget && documentTarget.documentElement;
  const orientation = screenTarget && screenTarget.orientation;
  const supportsFullscreen = !!(element && typeof element.requestFullscreen === "function");
  const supportsOrientationLock = !!(orientation && typeof orientation.lock === "function");
  let fullscreenRequested = false;
  let fullscreenGranted = false;
  let orientationLockRequested = false;
  let orientationLocked = false;
  const errors = [];

  if (supportsFullscreen) {
    fullscreenRequested = true;
    try {
      await element.requestFullscreen.call(element);
      fullscreenGranted = true;
    } catch (error) {
      errors.push(Object.freeze({ api: "requestFullscreen", name: error?.name || "Error", message: error?.message || String(error) }));
    }
  }

  if (supportsOrientationLock) {
    orientationLockRequested = true;
    try {
      await orientation.lock.call(orientation, "landscape");
      orientationLocked = true;
    } catch (error) {
      errors.push(Object.freeze({ api: "screen.orientation.lock", name: error?.name || "Error", message: error?.message || String(error) }));
    }
  }

  const type = orientation && typeof orientation.type === "string" ? orientation.type : "unknown";
  const isLandscape = type.startsWith("landscape");
  return Object.freeze({
    supportsFullscreen,
    fullscreenRequested,
    fullscreenGranted,
    supportsOrientationLock,
    orientationLockRequested,
    orientationLocked,
    orientationType: type,
    isLandscape,
    errors: Object.freeze(errors)
  });
}
