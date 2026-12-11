import { buildSvgFilterStages } from "../utils/enhancementSettings";

export default function LiveVideoFilterSvg({ settings, enabled }) {
  if (!enabled) return null;

  const stages = buildSvgFilterStages(settings);
  const nodes = [];
  let current = "SourceGraphic";

  if (stages.preActive) {
    nodes.push(
      <feGaussianBlur
        key="pre-blur"
        in={current}
        stdDeviation={stages.preStd}
        edgeMode="duplicate"
        result="preBlur"
      />,
      <feComposite
        key="pre-mix"
        in="preBlur"
        in2={current}
        operator="arithmetic"
        k1={0}
        k2={stages.preAlpha}
        k3={stages.preKeep}
        k4={0}
        result="stagePre"
      />
    );
    current = "stagePre";
  }

  if (stages.dehaloActive) {
    nodes.push(
      <feMorphology
        key="dehalo-erode"
        in={current}
        operator="erode"
        radius="1"
        result="dehaloErode"
      />,
      <feMorphology
        key="dehalo-dilate"
        in={current}
        operator="dilate"
        radius="1"
        result="dehaloDilate"
      />,
      <feComposite
        key="dehalo-mid"
        in="dehaloErode"
        in2="dehaloDilate"
        operator="arithmetic"
        k1={0}
        k2={0.5}
        k3={0.5}
        k4={0}
        result="dehaloMid"
      />,
      <feComposite
        key="dehalo-mix"
        in="dehaloMid"
        in2={current}
        operator="arithmetic"
        k1={0}
        k2={stages.dehaloAlpha}
        k3={stages.dehaloKeep}
        k4={0}
        result="stageDehalo"
      />
    );
    current = "stageDehalo";
  }

  if (stages.deblurActive) {
    nodes.push(
      <feGaussianBlur
        key="deblur-base"
        in={current}
        stdDeviation="0.75"
        edgeMode="duplicate"
        result="deblurBase"
      />,
      <feComposite
        key="deblur-mix"
        in={current}
        in2="deblurBase"
        operator="arithmetic"
        k1={0}
        k2={stages.deblurKeep}
        k3={stages.deblurBlurWeight}
        k4={0}
        result="stageDeblur"
      />
    );
    current = "stageDeblur";
  }

  if (stages.recoverActive) {
    nodes.push(
      <feGaussianBlur
        key="recover-base"
        in={current}
        stdDeviation="1.75"
        edgeMode="duplicate"
        result="detailBase"
      />,
      <feComposite
        key="recover-mix"
        in={current}
        in2="detailBase"
        operator="arithmetic"
        k1={0}
        k2={stages.detailKeep}
        k3={stages.detailBlurWeight}
        k4={0}
        result="stageRecover"
      />
    );
    current = "stageRecover";
  }

  if (stages.sharpenActive) {
    nodes.push(
      <feConvolveMatrix
        key="sharpen"
        in={current}
        order="3"
        divisor="1"
        bias="0"
        edgeMode="duplicate"
        preserveAlpha="true"
        kernelMatrix={stages.sharpenKernel}
        result="stageSharpen"
      />
    );
    current = "stageSharpen";
  }

  if (stages.unsharpenActive) {
    nodes.push(
      <feGaussianBlur
        key="unsharpen"
        in={current}
        stdDeviation={stages.unsharpenStd}
        edgeMode="duplicate"
        result="stageUnsharpen"
      />
    );
    current = "stageUnsharpen";
  }

  if (stages.satActive) {
    nodes.push(
      <feColorMatrix
        key="sat"
        in={current}
        type="saturate"
        values={String(stages.satRatio)}
        result="stageSat"
      />
    );
    current = "stageSat";
  }

  if (stages.hueActive) {
    nodes.push(
      <feColorMatrix
        key="hue"
        in={current}
        type="hueRotate"
        values={String(stages.hueVal)}
        result="stageHue"
      />
    );
    current = "stageHue";
  }

  if (stages.grainActive) {
    nodes.push(
      <feTurbulence
        key="grain-noise"
        type="fractalNoise"
        baseFrequency="0.72"
        numOctaves="2"
        seed="7"
        result="rawGrain"
      />,
      <feColorMatrix
        key="grain-mono"
        in="rawGrain"
        type="matrix"
        values="0.333 0.333 0.333 0 0  0.333 0.333 0.333 0 0  0.333 0.333 0.333 0 0  0 0 0 0 1"
        result="monoGrain"
      />,
      <feComposite
        key="grain-mix"
        in={current}
        in2="monoGrain"
        operator="arithmetic"
        k1={0}
        k2={1}
        k3={stages.grainAmp}
        k4={stages.grainOffset}
        result="stageGrain"
      />
    );
  }

  if (nodes.length === 0) return null;

  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute", pointerEvents: "none" }}
      aria-hidden="true"
    >
      <defs>
        <filter
          id="sv-live-enhancement"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          {nodes}
        </filter>
      </defs>
    </svg>
  );
}
