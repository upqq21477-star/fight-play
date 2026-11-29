import { wireSystems } from "./wire-systems.js";

export { bindBrowserLifecycle, bindPointerEvents } from "./browser-lifecycle.js";
export { createGameLoop, createFramePacer } from "./game-loop.js";

export async function bootstrap({ start, onError } = {}) {
  if (typeof start !== "function") {
    throw new TypeError("bootstrap requires a start callback");
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new TypeError("onError must be a function when provided");
  }

  try {
    return await start(wireSystems());
  } catch (error) {
    if (typeof onError !== "function") {
      throw error;
    }
    onError(error);
    return undefined;
  }
}
