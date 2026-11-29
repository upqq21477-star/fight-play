export function bindBrowserLifecycle({
  windowTarget,
  documentTarget,
  canvasTarget,
  onBlur,
  onOrientationChange,
  onResize,
  onVisibilityChange,
  onWebGLContextLost,
  onWebGLContextRestored
}) {
  const bindings = [
    [windowTarget, "blur", onBlur],
    [windowTarget, "orientationchange", onOrientationChange],
    [windowTarget, "resize", onResize],
    [documentTarget, "visibilitychange", onVisibilityChange],
    [canvasTarget, "webglcontextlost", onWebGLContextLost],
    [canvasTarget, "webglcontextrestored", onWebGLContextRestored]
  ];

  for (const [target, type, handler] of bindings) {
    if (!target || typeof target.addEventListener !== "function" || typeof target.removeEventListener !== "function") {
      throw new TypeError("A valid event target is required for " + type);
    }
    if (typeof handler !== "function") {
      throw new TypeError("A handler is required for " + type);
    }
  }

  const registered = [];
  try {
    for (const [target, type, handler] of bindings) {
      target.addEventListener(type, handler);
      registered.push([target, type, handler]);
    }
  } catch (error) {
    for (let i = registered.length - 1; i >= 0; i -= 1) {
      const [target, type, handler] = registered[i];
      target.removeEventListener(type, handler);
    }
    throw error;
  }

  let disposed = false;
  return function disposeBrowserLifecycle() {
    if (disposed) return;
    disposed = true;
    for (let i = registered.length - 1; i >= 0; i -= 1) {
      const [target, type, handler] = registered[i];
      target.removeEventListener(type, handler);
    }
  };
}


export function bindPointerEvents({
  windowTarget,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture
} = {}) {
  const bindings = [
    ["pointerdown", onPointerDown],
    ["pointermove", onPointerMove],
    ["pointerup", onPointerUp],
    ["pointercancel", onPointerCancel],
    ["lostpointercapture", onLostPointerCapture]
  ];

  if (!windowTarget || typeof windowTarget.addEventListener !== "function" || typeof windowTarget.removeEventListener !== "function") {
    throw new TypeError("A valid window event target is required for pointer events");
  }
  for (const [type, handler] of bindings) {
    if (typeof handler !== "function") {
      throw new TypeError("A handler is required for " + type);
    }
  }

  const registered = [];
  try {
    for (const [type, handler] of bindings) {
      windowTarget.addEventListener(type, handler, { passive: false });
      registered.push([type, handler]);
    }
  } catch (error) {
    for (let i = registered.length - 1; i >= 0; i -= 1) {
      const [type, handler] = registered[i];
      windowTarget.removeEventListener(type, handler);
    }
    throw error;
  }

  let disposed = false;
  return function disposePointerEvents() {
    if (disposed) return;
    disposed = true;
    for (let i = registered.length - 1; i >= 0; i -= 1) {
      const [type, handler] = registered[i];
      windowTarget.removeEventListener(type, handler);
    }
  };
}
