import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  CloudUpload,
  FileVideo,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { formatDuration, formatSize } from "../utils/formatters";
import {
  buildLiveVideoFilter,
  getModelShortLabel,
} from "../utils/enhancementSettings";
import EnhancementSettingsPanel from "./EnhancementSettingsPanel";
import LiveVideoFilterSvg from "./LiveVideoFilterSvg";

export default function UploadWorkspace({
  fileRef,
  previewVideoRef,
  file,
  preview,
  metadata,
  scale,
  onScaleChange,
  settings,
  onSettingsChange,
  onResetSettings,
  onEstimateSettings,
  livePreviewEnabled,
  onToggleLivePreview,
  estimating,
  dragging,
  onDraggingChange,
  onFileSelect,
  onMetadata,
  onRemoveFile,
  onProcess,
  onCancelJob,
  processing,
  backendOnline,
  engineStatus,
  job,
  error,
  outputResolution,
}) {
  const progress = job?.progress ?? 0;
  const aiReady = backendOnline && engineStatus?.aiEngine === "online";
  const isCancellable = job && ["uploaded", "queued", "processing"].includes(job.status);
  const videoFilterCss = buildLiveVideoFilter(settings, livePreviewEnabled);
  const hasLiveAdjustments =
    settings.model !== "realesrgan-x4plus" ||
    settings.saturation !== 0 ||
    settings.hue !== 0 ||
    settings.sharpen > 0 ||
    settings.unsharpen > 0 ||
    settings.revertCompression > 0 ||
    settings.recoverDetails !== 50 ||
    settings.reduceNoise > 0 ||
    settings.dehalo > 0 ||
    settings.antiAliasDeblur > 0 ||
    settings.addNoise > 0;

  const statusHeadline =
    job?.status === "completed"
      ? "Enhancement Completed"
      : job?.status === "failed"
        ? "Enhancement Failed"
        : job?.status === "cancelled"
          ? "Enhancement Cancelled"
          : job?.status === "queued"
            ? `Queued (Position #${job.queuePosition || 1})`
            : engineStatus?.acceleration === "CUDA"
              ? "Processing on CUDA GPU"
              : "Processing on CPU Fallback";

  return (
    <section id="upload" className="sv-section">
      <div className="sv-section-header">
        <div className="sv-badge font-cinematic">
          REAL-ESRGAN X4PLUS PIPELINE
        </div>
        <h2 className="sv-section-title font-cinematic">
          Upload &amp; Enhance to{" "}
          <span className="sv-gradient-text">2× / 4× Quality</span>
        </h2>
        <p className="sv-section-subtitle">
          Import your source footage, choose your upscaling factor, and process
          every frame locally with Real-ESRGAN and NVIDIA CUDA.
        </p>
      </div>

      <div className="sv-workspace-grid">
        {/* Left panel: Source upload & preview */}
        <div className="sv-card sv-panel">
          <div className="sv-panel-head">
            <div>
              <h3 className="font-cinematic">Source Footage</h3>
              <p>Drag and drop or select a video file up to 500 MB.</p>
            </div>
            <span className="sv-step-tag font-cinematic">01 / INPUT</span>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
            hidden
            onChange={(e) => onFileSelect(e.target.files?.[0])}
          />

          {!file ? (
            <div
              className={`sv-dropzone ${dragging ? "dragging" : ""}`}
              onClick={() => fileRef.current?.click()}
              onDragEnter={(e) => {
                e.preventDefault();
                onDraggingChange(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                onDraggingChange(true);
              }}
              onDragLeave={() => onDraggingChange(false)}
              onDrop={(e) => {
                e.preventDefault();
                onDraggingChange(false);
                onFileSelect(e.dataTransfer.files?.[0]);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileRef.current?.click();
                }
              }}
            >
              <div className="sv-drop-icon">
                <CloudUpload size={30} />
              </div>
              <h4 className="font-cinematic">Upload Your Video</h4>
              <p>
                Drop your video here or click to browse files from your computer.
              </p>
              <span className="sv-btn-primary sv-btn-sm">
                <Upload size={15} />
                Choose Video File
              </span>
              <div className="sv-format-chips">
                <span>MP4</span>
                <span>MOV</span>
                <span>WEBM</span>
                <span>MKV</span>
                <span>MAX 500 MB</span>
              </div>
            </div>
          ) : (
            <div>
              <LiveVideoFilterSvg
                settings={settings}
                enabled={livePreviewEnabled}
              />

              <div className="sv-video-box" style={{ position: "relative" }}>
                {livePreviewEnabled && hasLiveAdjustments && (
                  <div className="sv-pane-badge enhanced">
                    <Sparkles size={12} />
                    <span>Live Enhancement Preview</span>
                  </div>
                )}
                <video
                  ref={previewVideoRef}
                  src={preview}
                  controls
                  preload="metadata"
                  onLoadedMetadata={onMetadata}
                  style={{ filter: videoFilterCss }}
                />
              </div>

              <div className="sv-preview-toolbar">
                <span className="sv-preview-summary">
                  Sat {settings.saturation > 0 ? `+${settings.saturation}` : settings.saturation} · Hue{" "}
                  {settings.hue > 0 ? `+${settings.hue}°` : `${settings.hue}°`} · Sharp {settings.sharpen} · Unsharp{" "}
                  {settings.unsharpen} · Deblock {settings.revertCompression} · Detail {settings.recoverDetails}
                </span>
                <button
                  type="button"
                  className={`sv-toggle-pill ${livePreviewEnabled ? "active" : ""}`}
                  onClick={onToggleLivePreview}
                  aria-pressed={livePreviewEnabled}
                >
                  {livePreviewEnabled ? "Live Preview: ON" : "Live Preview: OFF"}
                </button>
              </div>

              <div className="sv-file-bar">
                <div className="sv-file-meta">
                  <div className="sv-file-icon">
                    <FileVideo size={18} />
                  </div>
                  <div className="sv-file-text">
                    <strong title={file.name}>{file.name}</strong>
                    <span>{formatSize(file.size)}</span>
                  </div>
                </div>

                <div className="sv-file-actions">
                  <button
                    type="button"
                    className="sv-btn-outline sv-btn-sm"
                    onClick={() => fileRef.current?.click()}
                    disabled={processing}
                  >
                    <Upload size={14} />
                    Replace
                  </button>
                  <button
                    type="button"
                    className="sv-icon-btn"
                    onClick={onRemoveFile}
                    disabled={processing}
                    aria-label="Remove video"
                    title="Remove video"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {metadata && (
                <div className="sv-meta-grid">
                  <div className="sv-meta-box">
                    <span>RESOLUTION</span>
                    <strong>
                      {metadata.width} × {metadata.height}
                    </strong>
                  </div>
                  <div className="sv-meta-box">
                    <span>DURATION</span>
                    <strong>{formatDuration(metadata.duration)}</strong>
                  </div>
                  <div className="sv-meta-box">
                    <span>FILE SIZE</span>
                    <strong>{formatSize(file.size)}</strong>
                  </div>
                  <div className="sv-meta-box">
                    <span>TARGET OUTPUT</span>
                    <strong style={{ color: "hsl(var(--primary))" }}>
                      {outputResolution}
                    </strong>
                  </div>
                </div>
              )}

              {job?.metadata && (
                <div className="sv-format-chips" style={{ justifyContent: "flex-start" }}>
                  <span>CODEC: {String(job.metadata.videoCodec || "h264").toUpperCase()}</span>
                  <span>FPS: {job.metadata.fps}</span>
                  <span>
                    AUDIO: {job.metadata.hasAudio ? String(job.metadata.audioCodec || "yes").toUpperCase() : "SILENT"}
                  </span>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="sv-alert-error" role="alert">
              <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Right panel: AI engine settings & live progress */}
        <div className="sv-card sv-panel">
          <div className="sv-panel-head">
            <div>
              <h3 className="font-cinematic">Enhancement Engine</h3>
              <p>Configure Real-ESRGAN upscaling and monitor live progress.</p>
            </div>
            <span className="sv-step-tag font-cinematic">02 / PROCESS</span>
          </div>

          <div className="sv-control-group">
            <div className="sv-control-label">
              <span>AI UPSCALING SCALE</span>
              <span>SELECT 2× OR 4×</span>
            </div>

            <div className="sv-scale-grid">
              {[
                { value: "2", title: "2× Upscale", desc: "Fast HD restoration" },
                { value: "4", title: "4× Upscale", desc: "Maximum detail recovery" },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`sv-scale-card ${scale === opt.value ? "active" : ""}`}
                  onClick={() => onScaleChange(opt.value)}
                  disabled={processing}
                  aria-pressed={scale === opt.value}
                >
                  <strong>{opt.title}</strong>
                  <span>{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <EnhancementSettingsPanel
            settings={settings}
            onSettingsChange={onSettingsChange}
            onResetSettings={onResetSettings}
            onEstimateSettings={onEstimateSettings}
            canEstimate={Boolean(file && metadata)}
            estimating={estimating}
            disabled={processing}
          />

          <div className="sv-control-group" style={{ display: "grid", gap: "0.65rem" }}>
            <div className="sv-control-label" style={{ marginBottom: "0.1rem" }}>
              <span>SYSTEM TELEMETRY</span>
              <span>LIVE STATUS</span>
            </div>

            <div className="sv-spec-row">
              <span>Model</span>
              <strong>
                {engineStatus?.model || "Real-ESRGAN x4plus"} · {getModelShortLabel(settings.model)}
              </strong>
            </div>
            <div className="sv-spec-row">
              <span>Acceleration</span>
              <strong>
                {engineStatus?.acceleration
                  ? `${engineStatus.acceleration} · ${engineStatus.gpu || "Local"}`
                  : engineStatus?.gpu || "Detecting hardware..."}
              </strong>
            </div>
            <div className="sv-spec-row">
              <span>FFmpeg Pipeline</span>
              <strong>
                {!backendOnline
                  ? "Waiting for backend"
                  : engineStatus?.ffmpeg === "installed"
                    ? "Ready (H.264 MP4)"
                    : "Missing"}
              </strong>
            </div>
          </div>

          <button
            type="button"
            className="sv-btn-primary font-cinematic"
            style={{ width: "100%" }}
            onClick={onProcess}
            disabled={processing || !backendOnline || !file || !metadata}
          >
            {processing ? (
              <>
                <span className="sv-spinner" />
                <span>
                  {job?.status === "queued"
                    ? `Queued (#${job.queuePosition || 1})...`
                    : "Enhancing Frames..."}
                </span>
              </>
            ) : !backendOnline ? (
              <span>Backend Offline</span>
            ) : !file ? (
              <span>Select a Video First</span>
            ) : !metadata ? (
              <span>Reading Video Metadata...</span>
            ) : (
              <>
                <Sparkles size={18} />
                <span>Enhance Video ({scale}×)</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>

          {!aiReady && backendOnline && (
            <p
              style={{
                margin: "0.75rem 0 0",
                fontSize: "0.8rem",
                color: "#fbbf24",
              }}
            >
              Backend connected, but AI engine reported unavailable status. Check
              model weights and FFmpeg setup.
            </p>
          )}

          {(processing || job) && (
            <div className="sv-progress-card">
              <div className="sv-progress-head">
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontWeight: 600 }}>
                  <Activity size={15} style={{ color: "hsl(var(--primary))" }} />
                  {statusHeadline}
                </span>
                <strong className="font-cinematic" style={{ color: "hsl(var(--primary))" }}>
                  {progress.toFixed(0)}%
                </strong>
              </div>

              <div className="sv-progress-track">
                <div
                  className="sv-progress-fill"
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: "0.75rem",
                  fontSize: "0.78rem",
                  color: "hsl(var(--muted-foreground))",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                }}
              >
                <span>
                  Frames: {job?.currentFrame ?? 0} /{" "}
                  {job?.totalFrames ? job.totalFrames : "Detecting..."}
                </span>

                {isCancellable ? (
                  <button
                    type="button"
                    className="sv-btn-outline sv-btn-sm"
                    onClick={() => onCancelJob(job.id)}
                  >
                    <Ban size={13} />
                    Cancel Job
                  </button>
                ) : (
                  <span>{job?.scale || scale}× Real-ESRGAN</span>
                )}
              </div>
            </div>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              marginTop: "1rem",
              fontSize: "0.78rem",
              color: "hsl(var(--muted-foreground))",
            }}
          >
            <ShieldCheck size={15} style={{ color: "hsl(var(--primary))", flexShrink: 0 }} />
            <span>All processing runs locally — no footage leaves your device.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
