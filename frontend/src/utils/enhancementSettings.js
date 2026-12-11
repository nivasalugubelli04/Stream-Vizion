export const ENHANCEMENT_MODEL_OPTIONS = [
  {
    value: "realesrgan-x4plus",
    label: "Real-ESRGAN x4plus — Fine-Tune/Enhance",
    shortLabel: "Fine-Tune / Enhance",
  },
  {
    value: "realesrgan-x4plus-detail",
    label: "Real-ESRGAN x4plus — Recover High Detail",
    shortLabel: "High Detail",
  },
  {
    value: "realesrgan-x4plus-restoration",
    label: "Real-ESRGAN x4plus — Compressed Restoration",
    shortLabel: "Restoration",
  },
  {
    value: "realesrgan-x4plus-cinema",
    label: "Real-ESRGAN x4plus — Clean Cinema",
    shortLabel: "Clean Cinema",
  },
];

export const DEFAULT_ENHANCEMENT_SETTINGS = {
  model: "realesrgan-x4plus",
  parameterMode: "manual",
  saturation: 0,
  hue: 0,
  sharpen: 20,
  unsharpen: 0,
  revertCompression: 35,
  recoverDetails: 55,
  reduceNoise: 15,
  dehalo: 20,
  antiAliasDeblur: 30,
  addNoise: 0,
};

export const VIDEO_ADJUSTMENT_SLIDERS = [
  {
    key: "saturation",
    label: "SATURATION",
    min: -100,
    max: 100,
    trackKind: "saturation",
    hint: "Adjusts color intensity from grayscale (-100) to vivid (+100)",
  },
  {
    key: "hue",
    label: "HUE",
    min: -180,
    max: 180,
    trackKind: "hue",
    hint: "Shifts the color spectrum angle (-180° to +180°)",
  },
  {
    key: "sharpen",
    label: "SHARPEN",
    min: 0,
    max: 100,
    hint: "Crispens edges and fine textures with halo control",
  },
  {
    key: "unsharpen",
    label: "UNSHARPEN",
    min: 0,
    max: 100,
    hint: "Softens sharp edges and micro-texture (Gaussian soften)",
  },
];

export const PRIMARY_SLIDERS = [
  {
    key: "revertCompression",
    label: "REVERT COMPRESSION",
    min: 0,
    max: 100,
    hint: "Reduces H.264/MP4 blockiness and quantization artifacts",
  },
  {
    key: "recoverDetails",
    label: "RECOVER DETAILS",
    min: 0,
    max: 100,
    hint: "Restores fine surface textures and micro-contrast",
  },
  {
    key: "reduceNoise",
    label: "REDUCE NOISE",
    min: 0,
    max: 100,
    hint: "Suppresses grain and chroma noise before upscaling",
  },
  {
    key: "dehalo",
    label: "DEHALO",
    min: 0,
    max: 100,
    hint: "Attenuates bright/dark ringing around high-contrast edges",
  },
  {
    key: "antiAliasDeblur",
    label: "ANTI-ALIAS/DEBLUR",
    min: 0,
    max: 100,
    hint: "Tightens soft blur and smooths jagged diagonal edges",
  },
];

export const GRAIN_SLIDER = {
  key: "addNoise",
  label: "ADD NOISE",
  min: 0,
  max: 100,
  hint: "Adds subtle organic film grain to prevent waxy smoothing",
};

export function clampSettingValue(value, fallback = 0, min = 0, max = 100) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function getModelShortLabel(modelId) {
  return (
    ENHANCEMENT_MODEL_OPTIONS.find((item) => item.value === modelId)
      ?.shortLabel || "Fine-Tune / Enhance"
  );
}

export function computeSharpenKernel(sharpenValue) {
  const weight = (clampSettingValue(sharpenValue, 0, 0, 100) / 100) * 0.45;
  const center = (1 + 4 * weight).toFixed(4);
  const edge = (-weight).toFixed(4);
  return `0 ${edge} 0 ${edge} ${center} ${edge} 0 ${edge} 0`;
}

export function buildLiveVideoFilter(settings, enabled = true) {
  if (!enabled || !settings) return "none";

  const hasModelEffect =
    settings.model && settings.model !== "realesrgan-x4plus";
  const isNeutral =
    !hasModelEffect &&
    settings.saturation === 0 &&
    settings.hue === 0 &&
    settings.sharpen === 0 &&
    settings.unsharpen === 0 &&
    settings.revertCompression === 0 &&
    settings.recoverDetails === 50 &&
    settings.reduceNoise === 0 &&
    settings.dehalo === 0 &&
    settings.antiAliasDeblur === 0 &&
    settings.addNoise === 0;

  return isNeutral ? "none" : "url(#sv-live-enhancement)";
}

/**
 * Compute parameters for every non-neutral stage of the <filter id="sv-live-enhancement">
 * SVG pipeline so all 10 sliders + model profile render live on the <video> element.
 */
export function buildSvgFilterStages(settings) {
  const s = settings || DEFAULT_ENHANCEMENT_SETTINGS;
  const modelId = s.model || DEFAULT_ENHANCEMENT_SETTINGS.model;

  let revertS = clampSettingValue(s.revertCompression, 0, 0, 100) / 100;
  let noiseS = clampSettingValue(s.reduceNoise, 0, 0, 100) / 100;
  const dehaloS = clampSettingValue(s.dehalo, 0, 0, 100) / 100;
  const deblurS = clampSettingValue(s.antiAliasDeblur, 0, 0, 100) / 100;
  let recoverVal = clampSettingValue(s.recoverDetails, 50, 0, 100);
  let sharpenS = clampSettingValue(s.sharpen, 0, 0, 100) / 100;
  const unsharpenS = clampSettingValue(s.unsharpen, 0, 0, 100) / 100;
  const satVal = clampSettingValue(s.saturation, 0, -100, 100);
  const hueVal = clampSettingValue(s.hue, 0, -180, 180);
  const grainS = clampSettingValue(s.addNoise, 0, 0, 100) / 100;

  if (modelId === "realesrgan-x4plus-restoration") {
    revertS = Math.min(1, revertS + 0.12);
    noiseS = Math.min(1, noiseS + 0.08);
  } else if (modelId === "realesrgan-x4plus-detail") {
    recoverVal = Math.min(100, recoverVal + 12);
    sharpenS = Math.min(1, sharpenS + 0.08);
  } else if (modelId === "realesrgan-x4plus-cinema") {
    noiseS = Math.min(1, noiseS + 0.08);
    recoverVal = Math.max(0, recoverVal - 6);
  }

  const preAlpha = Math.min(0.75, revertS * 0.42 + noiseS * 0.5);
  const preStd = Number((revertS * 0.9 + noiseS * 1.15).toFixed(3));

  const dehaloAlpha = Number((dehaloS * 0.65).toFixed(3));

  // Recover details: >50 adds DoG micro-contrast; <50 softens gently
  const detailDiff = (recoverVal - 50) / 50;
  const detailGain = Number((detailDiff * 0.72).toFixed(3));

  // Anti-alias / Deblur: tight high-pass deblurring
  const deblurGain = Number((deblurS * 0.95).toFixed(3));

  const sharpenPct = Math.round(sharpenS * 100);
  const unsharpenStd = Number((unsharpenS * 2.2).toFixed(3));
  const satRatio = Number(Math.max(0, (100 + satVal) / 100).toFixed(3));
  const grainAmp = Number((grainS * 0.24).toFixed(4));

  return {
    preActive: preAlpha > 0.01 && preStd > 0.02,
    preAlpha: Number(preAlpha.toFixed(3)),
    preKeep: Number((1 - preAlpha).toFixed(3)),
    preStd,

    dehaloActive: dehaloAlpha > 0.01,
    dehaloAlpha,
    dehaloKeep: Number((1 - dehaloAlpha).toFixed(3)),

    recoverActive: Math.abs(detailGain) > 0.01,
    detailKeep: Number((1 + detailGain).toFixed(3)),
    detailBlurWeight: Number((-detailGain).toFixed(3)),

    deblurActive: deblurGain > 0.01,
    deblurKeep: Number((1 + deblurGain).toFixed(3)),
    deblurBlurWeight: Number((-deblurGain).toFixed(3)),

    sharpenActive: sharpenPct > 0,
    sharpenKernel: computeSharpenKernel(sharpenPct),

    unsharpenActive: unsharpenStd > 0.01,
    unsharpenStd,

    satActive: satVal !== 0,
    satRatio,

    hueActive: hueVal !== 0,
    hueVal,

    grainActive: grainAmp > 0.002,
    grainAmp,
    grainOffset: Number((-0.5 * grainAmp).toFixed(4)),
  };
}

/**
 * Measure frame blockiness, noise, blur, and bitrate heuristics from the loaded
 * preview video frame to produce recommended enhancement parameters.
 */
export function estimateSettingsFromVideo(
  videoElement,
  metadata,
  file,
  currentSettings
) {
  const clamp = (val, min = 0, max = 100) =>
    Math.max(min, Math.min(max, Math.round(val)));

  const width = metadata?.width || videoElement?.videoWidth || 640;
  const height = metadata?.height || videoElement?.videoHeight || 360;
  const duration = Math.max(0.2, metadata?.duration || videoElement?.duration || 1);
  const bytesPerSecond = file?.size ? file.size / duration : 250000;
  const bitsPerPixel = (bytesPerSecond * 8) / Math.max(1, width * height * 24);

  let blockiness = Math.min(1.0, Math.max(0.1, 0.25 / Math.max(0.05, bitsPerPixel)));
  let softness = width < 960 ? 0.65 : 0.4;
  let noiseLevel = 0.2;
  let haloRisk = 0.25;

  if (videoElement && videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
    try {
      const sampleW = Math.min(320, videoElement.videoWidth);
      const sampleH = Math.max(
        64,
        Math.round((sampleW / videoElement.videoWidth) * videoElement.videoHeight)
      );
      const canvas = document.createElement("canvas");
      canvas.width = sampleW;
      canvas.height = sampleH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      if (ctx) {
        ctx.drawImage(videoElement, 0, 0, sampleW, sampleH);
        const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
        const luma = new Float32Array(sampleW * sampleH);
        for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
          luma[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }

        let lapSum = 0;
        let noiseSum = 0;
        let boundaryGrad = 0;
        let interiorGrad = 0;
        let boundaryCount = 0;
        let interiorCount = 0;
        let overshootCount = 0;
        let pixelCount = 0;

        for (let y = 1; y < sampleH - 1; y += 1) {
          for (let x = 1; x < sampleW - 1; x += 1) {
            const idx = y * sampleW + x;
            const center = luma[idx];
            const left = luma[idx - 1];
            const right = luma[idx + 1];
            const up = luma[idx - sampleW];
            const down = luma[idx + sampleW];

            const lap = Math.abs(4 * center - left - right - up - down);
            lapSum += lap;

            const hDiff = Math.abs(center - right);
            if (x % 8 === 0) {
              boundaryGrad += hDiff;
              boundaryCount += 1;
            } else {
              interiorGrad += hDiff;
              interiorCount += 1;
            }

            const smooth = (left + right + up + down) * 0.25;
            const diff = Math.abs(center - smooth);
            if (diff > 2 && diff < 14) {
              noiseSum += diff;
            }
            if (diff > 28) {
              overshootCount += 1;
            }
            pixelCount += 1;
          }
        }

        if (pixelCount > 0) {
          const avgLap = lapSum / pixelCount;
          const bAvg = boundaryCount > 0 ? boundaryGrad / boundaryCount : 0;
          const iAvg = interiorCount > 0 ? interiorGrad / interiorCount : 1;
          const blockRatio = bAvg / Math.max(0.8, iAvg);

          blockiness = Math.min(
            1.0,
            Math.max(0.15, (blockRatio - 0.85) * 0.85 + 0.12 / Math.max(0.05, bitsPerPixel))
          );
          softness = Math.min(1.0, Math.max(0.15, 1.0 - avgLap / 24.0));
          noiseLevel = Math.min(1.0, Math.max(0.08, noiseSum / pixelCount / 3.8));
          haloRisk = Math.min(1.0, Math.max(0.1, (overshootCount / pixelCount) * 8.0));
        }
      }
    } catch {
      // Fall back to metadata-based estimate when frame pixels cannot be read
    }
  }

  const revertCompression = clamp(18 + blockiness * 64, 10, 90);
  const reduceNoise = clamp(8 + noiseLevel * 58, 5, 80);
  const dehalo = clamp(12 + haloRisk * 50, 10, 75);
  const antiAliasDeblur = clamp(22 + softness * 68, 15, 95);
  const recoverDetails = clamp(45 + softness * 35 - noiseLevel * 12, 30, 90);
  const sharpen = clamp(12 + softness * 32 - haloRisk * 10, 8, 65);
  const addNoise = reduceNoise > 42 ? 6 : 0;

  return {
    settings: {
      model: currentSettings?.model || DEFAULT_ENHANCEMENT_SETTINGS.model,
      parameterMode: "auto",
      saturation: currentSettings?.saturation ?? 0,
      hue: currentSettings?.hue ?? 0,
      unsharpen: 0,
      revertCompression,
      recoverDetails,
      sharpen,
      reduceNoise,
      dehalo,
      antiAliasDeblur,
      addNoise,
    },
    summary: `Analyzed ${width}×${height} source · Compression ${revertCompression}%, Deblur ${antiAliasDeblur}%, Denoise ${reduceNoise}%`,
  };
}
