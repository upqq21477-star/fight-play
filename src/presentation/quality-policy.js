const QUALITY_SETTINGS = Object.freeze({
  LOW: Object.freeze({ pixel: 3, dpr: 1.0, crowd: false, vfx: false }),
  MID: Object.freeze({ pixel: 2, dpr: 1.25, crowd: true, vfx: true }),
  HIGH: Object.freeze({ pixel: 1, dpr: 1.5, crowd: true, vfx: true })
});

const QUALITY_RANK = Object.freeze({ LOW: 0, MID: 1, HIGH: 2 });

export function resolvePresentationQuality({
  phase = "LIVE",
  requestedTier = "MID",
  requestedPixelScale = null
} = {}) {
  if (phase !== "LIVE" && phase !== "REPLAY") {
    throw new RangeError("phase must be LIVE or REPLAY");
  }

  const hasTier = Object.prototype.hasOwnProperty.call(QUALITY_SETTINGS, requestedTier);
  const safeRequestedTier = hasTier ? requestedTier : "MID";
  const tier = phase === "LIVE" && QUALITY_RANK[safeRequestedTier] > QUALITY_RANK.MID
    ? "MID"
    : safeRequestedTier;
  const settings = QUALITY_SETTINGS[tier];

  const parsedPixelScale = Number(requestedPixelScale);
  const hasValidPixelScale =
    requestedPixelScale !== null &&
    requestedPixelScale !== undefined &&
    Number.isInteger(parsedPixelScale) &&
    parsedPixelScale >= 1 &&
    parsedPixelScale <= 3;
  const requestedPixel = hasValidPixelScale ? parsedPixelScale : settings.pixel;
  const minimumPixelScale = phase === "LIVE" ? 2 : 1;
  const pixel = Math.max(minimumPixelScale, requestedPixel);

  return Object.freeze({
    phase,
    tier,
    pixel,
    dpr: settings.dpr,
    crowd: settings.crowd,
    vfx: settings.vfx
  });
}
