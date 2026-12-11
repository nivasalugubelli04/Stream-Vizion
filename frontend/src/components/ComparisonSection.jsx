import { ArrowDownToLine, Film, Sparkles } from "lucide-react";
import { getModelShortLabel } from "../utils/enhancementSettings";

export default function ComparisonSection({
  originalPreview,
  enhancedPreview,
  enhancedLabel,
  outputResolution,
  scale,
  settings,
  onDownload,
}) {
  if (!enhancedPreview) return null;

  return (
    <section id="preview" className="sv-section sv-section-divider">
      <div className="sv-section-header">
        <div className="sv-badge font-cinematic">
          AI ENHANCEMENT OUTPUT
        </div>
        <h2 className="sv-section-title font-cinematic">
          Live Quality{" "}
          <span className="sv-gradient-text">Comparison &amp; Export</span>
        </h2>
        <p className="sv-section-subtitle">
          Compare your original source footage side-by-side with the Real-ESRGAN
          upscaled MP4 output before downloading.
        </p>
      </div>

      <div className="sv-card sv-comparison-card">
        <div
          className="sv-comparison-grid"
          style={
            !originalPreview
              ? { gridTemplateColumns: "1fr" }
              : undefined
          }
        >
          {originalPreview && (
            <div className="sv-compare-pane">
              <div className="sv-pane-badge">
                <Film size={13} />
                <span>Original Source</span>
              </div>
              <video src={originalPreview} controls preload="metadata" />
            </div>
          )}

          <div className="sv-compare-pane">
            <div className="sv-pane-badge enhanced">
              <Sparkles size={13} />
              <span>Enhanced · {scale}× Real-ESRGAN</span>
            </div>
            <video src={enhancedPreview} controls preload="metadata" />
          </div>
        </div>

        <div className="sv-export-bar">
          <div>
            <div
              style={{
                fontSize: "0.75rem",
                fontWeight: 700,
                letterSpacing: "0.06em",
                color: "hsl(var(--muted-foreground))",
              }}
            >
              EXPORT READY · {enhancedLabel}
            </div>
            <div
              className="font-cinematic"
              style={{ fontSize: "1.15rem", fontWeight: 700, marginTop: "0.2rem" }}
            >
              {outputResolution} · {scale}× H.264 MP4
            </div>
            {settings && (
              <div className="sv-format-chips" style={{ justifyContent: "flex-start", marginTop: "0.65rem" }}>
                <span>{getModelShortLabel(settings.model)}</span>
                {settings.saturation !== 0 && (
                  <span>SAT {settings.saturation > 0 ? `+${settings.saturation}` : settings.saturation}</span>
                )}
                {settings.hue !== 0 && (
                  <span>HUE {settings.hue > 0 ? `+${settings.hue}°` : `${settings.hue}°`}</span>
                )}
                <span>SHARP {settings.sharpen}</span>
                {settings.unsharpen > 0 && <span>UNSHARP {settings.unsharpen}</span>}
                <span>DEBLOCK {settings.revertCompression}</span>
                <span>DETAIL {settings.recoverDetails}</span>
                <span>DENOISE {settings.reduceNoise}</span>
                <span>DEHALO {settings.dehalo}</span>
                <span>DEBLUR {settings.antiAliasDeblur}</span>
                {settings.addNoise > 0 && <span>GRAIN {settings.addNoise}</span>}
              </div>
            )}
            {!originalPreview && (
              <p
                style={{
                  margin: "0.3rem 0 0",
                  fontSize: "0.78rem",
                  color: "hsl(var(--muted-foreground))",
                }}
              >
                Loaded from persistent job history (original browser blob is only
                available during the active upload session).
              </p>
            )}
          </div>

          <button
            type="button"
            className="sv-btn-primary font-cinematic"
            onClick={onDownload}
          >
            <ArrowDownToLine size={18} />
            <span>Download Enhanced MP4</span>
          </button>
        </div>
      </div>
    </section>
  );
}
