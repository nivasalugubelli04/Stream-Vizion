import {
  ArrowDownToLine,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  FileVideo,
  History,
  Layers,
  XCircle,
} from "lucide-react";
import {
  formatSize,
  formatTimestamp,
  scrollToSection,
} from "../utils/formatters";
import { getModelShortLabel } from "../utils/enhancementSettings";

export default function HistoryLibrarySection({
  activeTab,
  onTabChange,
  history,
  libraryItems,
  backendOnline,
  onPreviewJob,
  onDownloadJob,
  onCancelJob,
  onSelectLibrarySource,
}) {
  return (
    <section id="history" className="sv-section sv-section-divider">
      <div className="sv-section-header">
        <div className="sv-badge font-cinematic">
          WORKSPACE ARCHIVE
        </div>
        <h2 className="sv-section-title font-cinematic">
          Processing History &amp;{" "}
          <span className="sv-gradient-text">Media Library</span>
        </h2>
        <p className="sv-section-subtitle">
          Persistent enhancement jobs stored by the backend and media assets from
          your workspace.
        </p>
      </div>

      <div style={{ display: "flex", justifyContent: "center" }}>
        <div className="sv-tab-switch" role="tablist" aria-label="Workspace archive tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            className={`sv-tab-btn ${activeTab === "history" ? "active" : ""}`}
            onClick={() => onTabChange("history")}
          >
            <History size={16} />
            <span>Processing History ({history.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "library"}
            className={`sv-tab-btn ${activeTab === "library" ? "active" : ""}`}
            onClick={() => onTabChange("library")}
          >
            <Layers size={16} />
            <span>Media Library ({libraryItems.length})</span>
          </button>
        </div>
      </div>

      {activeTab === "history" ? (
        history.length > 0 ? (
          <div className="sv-history-list">
            {history.map((item) => {
              const isRunning = ["uploaded", "queued", "processing"].includes(
                item.status
              );
              return (
                <div key={item.id} className="sv-history-item">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", minWidth: 0 }}>
                    <div className="sv-file-icon">
                      <FileVideo size={18} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <strong
                        style={{
                          display: "block",
                          fontSize: "0.95rem",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={item.originalName}
                      >
                        {item.originalName}
                      </strong>
                      <span
                        style={{
                          display: "block",
                          fontSize: "0.8rem",
                          color: "hsl(var(--muted-foreground))",
                          marginTop: "0.2rem",
                        }}
                      >
                        {item.scale}× Upscale · {item.progress ?? 0}%
                        {item.totalFrames
                          ? ` (${item.currentFrame ?? 0}/${item.totalFrames} frames)`
                          : ""}
                        {item.settings?.model
                          ? ` · ${getModelShortLabel(item.settings.model)}`
                          : ""}
                        {item.status === "queued" && item.queuePosition
                          ? ` · Queue #${item.queuePosition}`
                          : ""}
                        {item.createdAt ? ` · ${formatTimestamp(item.createdAt)}` : ""}
                      </span>
                      {(item.status === "failed" || item.status === "cancelled") &&
                        item.error && (
                          <span
                            style={{
                              display: "block",
                              fontSize: "0.78rem",
                              color: item.status === "cancelled" ? "#cbd5e1" : "#fca5a5",
                              marginTop: "0.25rem",
                            }}
                          >
                            {item.error}
                          </span>
                        )}
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
                    <span className={`sv-status-badge ${item.status}`}>
                      {item.status === "completed" ? (
                        <CheckCircle2 size={13} />
                      ) : item.status === "failed" ? (
                        <XCircle size={13} />
                      ) : item.status === "cancelled" ? (
                        <Ban size={13} />
                      ) : (
                        <Clock size={13} />
                      )}
                      {item.status}
                    </span>

                    {isRunning && (
                      <button
                        type="button"
                        className="sv-btn-outline sv-btn-sm"
                        onClick={() => onCancelJob(item.id)}
                      >
                        <Ban size={14} />
                        Cancel
                      </button>
                    )}

                    {item.status === "completed" && item.hasOutput !== false && (
                      <>
                        <button
                          type="button"
                          className="sv-btn-outline sv-btn-sm"
                          onClick={() => onPreviewJob(item)}
                        >
                          <Eye size={14} />
                          Preview
                        </button>
                        <button
                          type="button"
                          className="sv-btn-primary sv-btn-sm"
                          onClick={() => onDownloadJob(item)}
                        >
                          <ArrowDownToLine size={14} />
                          Download
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="sv-empty-box">
            <History size={34} style={{ color: "hsl(var(--primary))", margin: "0 auto" }} />
            <h4 className="font-cinematic">No Processing Jobs Yet</h4>
            <p>
              {backendOnline
                ? "Upload a video above and start a 2× or 4× Real-ESRGAN job to see live and saved history here."
                : "Connect to the backend server to load saved video enhancement jobs."}
            </p>
            <button
              type="button"
              className="sv-btn-primary sv-btn-sm"
              onClick={() => scrollToSection("upload")}
            >
              Go to Upload Workspace
              <ArrowRight size={15} />
            </button>
          </div>
        )
      ) : libraryItems.length > 0 ? (
        <div className="sv-library-grid">
          {libraryItems.map((asset) => (
            <div key={asset.key} className="sv-card sv-card-hover sv-library-card">
              <div className="sv-video-box" style={{ aspectRatio: "16 / 9" }}>
                <video
                  src={asset.previewUrl}
                  controls
                  preload="metadata"
                  style={{ width: "100%", height: "100%", maxHeight: "200px" }}
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <strong
                    style={{
                      fontSize: "0.92rem",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={asset.name}
                  >
                    {asset.name}
                  </strong>
                  <span className="sv-step-tag">{asset.kindLabel}</span>
                </div>
                <span
                  style={{
                    display: "block",
                    fontSize: "0.78rem",
                    color: "hsl(var(--muted-foreground))",
                    marginTop: "0.25rem",
                  }}
                >
                  {asset.subtitle}
                  {asset.size ? ` · ${formatSize(asset.size)}` : ""}
                </span>
              </div>

              <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto" }}>
                {asset.job ? (
                  <>
                    <button
                      type="button"
                      className="sv-btn-outline sv-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => onPreviewJob(asset.job)}
                    >
                      <Eye size={14} />
                      Compare
                    </button>
                    <button
                      type="button"
                      className="sv-btn-primary sv-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => onDownloadJob(asset.job)}
                    >
                      <ArrowDownToLine size={14} />
                      Download
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="sv-btn-outline sv-btn-sm"
                    style={{ width: "100%" }}
                    onClick={() => onSelectLibrarySource(asset.file)}
                  >
                    Load in Workspace
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="sv-empty-box">
          <Layers size={34} style={{ color: "hsl(var(--primary))", margin: "0 auto" }} />
          <h4 className="font-cinematic">Your Media Library is Empty</h4>
          <p>
            Imported source footage and completed Real-ESRGAN enhanced clips
            appear here for instant playback and export.
          </p>
          <button
            type="button"
            className="sv-btn-primary sv-btn-sm"
            onClick={() => scrollToSection("upload")}
          >
            Import First Video
            <ArrowRight size={15} />
          </button>
        </div>
      )}
    </section>
  );
}
