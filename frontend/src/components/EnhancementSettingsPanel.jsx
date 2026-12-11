import { useState } from "react";
import { RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  ENHANCEMENT_MODEL_OPTIONS,
  GRAIN_SLIDER,
  PRIMARY_SLIDERS,
  VIDEO_ADJUSTMENT_SLIDERS,
  clampSettingValue,
} from "../utils/enhancementSettings";

function SettingSliderRow({ slider, value, onChange, disabled }) {
  const inputId = `setting-${slider.key}`;
  const min = slider.min ?? 0;
  const max = slider.max ?? 100;
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const [editing, setEditing] = useState(false);
  const [localDraft, setLocalDraft] = useState("");
  const displayedValue = editing ? localDraft : String(value);

  const trackClass =
    slider.trackKind === "hue"
      ? "sv-range-input sv-range-hue"
      : slider.trackKind === "saturation"
        ? "sv-range-input sv-range-sat"
        : "sv-range-input";

  return (
    <div className="sv-slider-row">
      <div className="sv-slider-header">
        <label htmlFor={inputId} className="sv-slider-label" title={slider.hint}>
          {slider.label}
        </label>
      </div>

      <div className="sv-slider-control">
        <input
          id={inputId}
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(slider.key, Number(e.target.value), min, max)}
          className={trackClass}
          style={{ "--sv-range-pct": `${pct}%` }}
          aria-label={slider.label}
        />

        <input
          type="number"
          min={min}
          max={max}
          step={1}
          value={displayedValue}
          disabled={disabled}
          onFocus={() => {
            setLocalDraft(String(value));
            setEditing(true);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setLocalDraft(raw);
            if (raw === "" || raw === "-") return;
            const parsed = Number(raw);
            if (Number.isFinite(parsed)) {
              onChange(slider.key, clampSettingValue(parsed, value, min, max), min, max);
            }
          }}
          onBlur={() => setEditing(false)}
          className="sv-num-input"
          aria-label={`${slider.label} value`}
        />
      </div>
    </div>
  );
}

export default function EnhancementSettingsPanel({
  settings,
  onSettingsChange,
  onResetSettings,
  onEstimateSettings,
  canEstimate,
  estimating,
  disabled,
}) {
  const handleModelChange = (event) => {
    onSettingsChange({
      ...settings,
      model: event.target.value,
    });
  };

  const handleParameterModeChange = (event) => {
    const nextMode = event.target.value;
    if (nextMode === "auto") {
      onEstimateSettings();
      return;
    }
    onSettingsChange({
      ...settings,
      parameterMode: "manual",
    });
  };

  const handleSliderChange = (key, nextValue, min = 0, max = 100) => {
    onSettingsChange({
      ...settings,
      parameterMode: "manual",
      [key]: clampSettingValue(nextValue, settings[key], min, max),
    });
  };

  return (
    <div className="sv-control-group sv-settings-panel">
      <div className="sv-control-label" style={{ marginBottom: "0.85rem" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
          <SlidersHorizontal size={13} style={{ color: "hsl(var(--primary))" }} />
          ENHANCEMENT PARAMETERS
        </span>
        <button
          type="button"
          className="sv-reset-link"
          onClick={onResetSettings}
          disabled={disabled}
          title="Restore default enhancement parameters"
        >
          <RotateCcw size={12} />
          <span>Reset</span>
        </button>
      </div>

      <div className="sv-select-stack">
        <div className="sv-field-block">
          <label htmlFor="sv-ai-model-select" className="sv-field-title">
            AI MODEL
          </label>
          <select
            id="sv-ai-model-select"
            className="sv-select-input"
            value={settings.model}
            onChange={handleModelChange}
            disabled={disabled}
          >
            {ENHANCEMENT_MODEL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sv-field-block">
          <label htmlFor="sv-param-mode-select" className="sv-field-title">
            PARAMETERS
          </label>
          <select
            id="sv-param-mode-select"
            className="sv-select-input"
            value={settings.parameterMode}
            onChange={handleParameterModeChange}
            disabled={disabled}
          >
            <option value="manual">Manual</option>
            <option value="auto">Auto</option>
          </select>
        </div>

        <button
          type="button"
          className="sv-estimate-btn"
          onClick={onEstimateSettings}
          disabled={disabled || !canEstimate || estimating}
          title={
            canEstimate
              ? "Analyze loaded video frame to estimate optimal slider values"
              : "Upload and load a video preview first to run auto estimation"
          }
        >
          <Sparkles size={14} />
          <span>{estimating ? "Analyzing Frame..." : "Estimate"}</span>
        </button>
      </div>

      <div className="sv-adjustment-box">
        <div className="sv-adjustment-head">
          <span>VIDEO ADJUSTMENTS</span>
          <span className="sv-live-pill">LIVE PREVIEW</span>
        </div>

        <div className="sv-sliders-list">
          {VIDEO_ADJUSTMENT_SLIDERS.map((slider) => (
            <SettingSliderRow
              key={slider.key}
              slider={slider}
              value={settings[slider.key]}
              onChange={handleSliderChange}
              disabled={disabled}
            />
          ))}
        </div>
      </div>

      <div className="sv-adjustment-box">
        <div className="sv-adjustment-head">
          <span>AI RESTORATION &amp; DETAIL</span>
          <span className="sv-live-pill">LIVE + AI ENGINE</span>
        </div>

        <div className="sv-sliders-list">
          {PRIMARY_SLIDERS.map((slider) => (
            <SettingSliderRow
              key={slider.key}
              slider={slider}
              value={settings[slider.key]}
              onChange={handleSliderChange}
              disabled={disabled}
            />
          ))}
        </div>

        <div className="sv-dotted-divider" role="separator" />

        <div className="sv-sliders-list" style={{ marginTop: "0.85rem" }}>
          <SettingSliderRow
            slider={GRAIN_SLIDER}
            value={settings[GRAIN_SLIDER.key]}
            onChange={handleSliderChange}
            disabled={disabled}
          />
        </div>
      </div>
    </div>
  );
}
