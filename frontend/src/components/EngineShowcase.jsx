import { Cpu, Film, Sparkles } from "lucide-react";

const CAPABILITIES = [
  {
    icon: Sparkles,
    title: "Real-ESRGAN x4plus",
    description:
      "Deep residual-in-residual dense network restoration that recovers sharp textures, edges, and fine details from compressed footage.",
    meta: "RRDBNet · FP16 CUDA Inference",
  },
  {
    icon: Film,
    title: "2× & 4× Frame Pipeline",
    description:
      "Extracts lossless PNG frames via FFmpeg, upscales frame-by-frame with configurable tiling, and encodes H.264 MP4 while preserving audio.",
    meta: "2× / 4× Scale · Audio Copy",
  },
  {
    icon: Cpu,
    title: "NVIDIA CUDA Acceleration",
    description:
      "Executes PyTorch tensor inference directly on your local NVIDIA GPU with real-time frame progress streaming to the studio UI.",
    meta: "Zero Cloud Uploads · Persistent Jobs",
  },
];

export default function EngineShowcase({ engineStatus, completedCount }) {
  return (
    <section id="engine" className="sv-section">
      <div className="sv-showcase-shell">
        <div className="sv-section-header">
          <div className="sv-badge font-cinematic">
            ADVANCED ARCHITECTURE
          </div>
          <h2 className="sv-section-title font-cinematic">
            Local AI{" "}
            <span className="sv-gradient-text">Restoration Engine</span>
          </h2>
          <p className="sv-section-subtitle">
            Powered by Real-ESRGAN x4plus, PyTorch CUDA, and FFmpeg for
            authentic, high-fidelity video upscaling.
          </p>
        </div>

        <div className="sv-feature-grid">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div key={cap.title} className="sv-feature-card">
                <div className="sv-feature-icon">
                  <Icon size={28} />
                </div>
                <h3 className="font-cinematic">{cap.title}</h3>
                <p>{cap.description}</p>
                <div className="sv-feature-meta">{cap.meta}</div>
              </div>
            );
          })}
        </div>

        <div className="sv-stats-bar">
          <div className="sv-stat-item">
            <strong>{engineStatus?.model || "x4plus"}</strong>
            <span>Active Model</span>
          </div>
          <div className="sv-stat-item">
            <strong>{engineStatus?.acceleration || "CUDA"}</strong>
            <span>{engineStatus?.gpu || "Local GPU"}</span>
          </div>
          <div className="sv-stat-item">
            <strong>{engineStatus?.ffmpeg === "installed" ? "Ready" : "Check"}</strong>
            <span>FFmpeg Encoder</span>
          </div>
          <div className="sv-stat-item">
            <strong>{completedCount}</strong>
            <span>Completed Jobs</span>
          </div>
        </div>
      </div>
    </section>
  );
}
