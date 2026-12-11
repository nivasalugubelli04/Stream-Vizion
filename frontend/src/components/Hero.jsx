import { useEffect, useRef } from "react";
import { ArrowRight, Cpu, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { scrollToSection } from "../utils/formatters";

export default function Hero({ engineStatus }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let animId;
    let particles = [];

    const resize = () => {
      canvas.width = canvas.offsetWidth || window.innerWidth;
      canvas.height = canvas.offsetHeight || window.innerHeight;
    };

    const initParticles = () => {
      const count = Math.min(50, Math.floor(canvas.width / 30));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        size: Math.random() * 2 + 1,
        color: Math.random() > 0.5 ? "#ff4444" : "#ff6666",
      }));
    };

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const now = Date.now() * 0.001;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = canvas.width;
        if (p.x > canvas.width) p.x = 0;
        if (p.y < 0) p.y = canvas.height;
        if (p.y > canvas.height) p.y = 0;

        const alpha = 0.2 + Math.sin(now + p.x * 0.01) * 0.2;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      animId = requestAnimationFrame(draw);
    };

    const handleResize = () => {
      resize();
      initParticles();
    };

    resize();
    initParticles();
    draw();
    window.addEventListener("resize", handleResize);

    return () => {
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <section className="sv-hero">
      <canvas ref={canvasRef} className="sv-particle-canvas" aria-hidden="true" />
      <div className="sv-hero-orb sv-hero-orb-1" aria-hidden="true" />
      <div className="sv-hero-orb sv-hero-orb-2" aria-hidden="true" />
      <div className="sv-hero-orb sv-hero-orb-3" aria-hidden="true" />

      <div className="sv-container">
        <div className="sv-hero-content">
          <div className="sv-hero-breadcrumb font-cinematic">
            <span>HOME</span>
            <span>&gt;</span>
            <span className="accent">AI VIDEO RESTORATION</span>
          </div>

          <h1 className="sv-hero-title font-cinematic">
            <span className="sv-gradient-text">AI VIDEO RESTORATION</span>
          </h1>

          <p className="sv-hero-subtitle">
            Restore footage with Real-ESRGAN precision.
          </p>
          <p className="sv-hero-desc">
            Local NVIDIA CUDA upscaling, frame-accurate FFmpeg reconstruction,
            and side-by-side quality comparison — processed privately on your machine.
          </p>

          <div className="sv-hero-cta">
            <button
              type="button"
              className="sv-btn-primary font-cinematic"
              onClick={() => scrollToSection("upload")}
            >
              <Sparkles size={20} />
              <span>Start Enhancing</span>
              <ArrowRight size={20} />
            </button>

            <button
              type="button"
              className="sv-btn-outline"
              onClick={() => scrollToSection("history")}
            >
              <span>View History</span>
            </button>
          </div>

          <div className="sv-hero-pills">
            <div className="sv-pill-chip">
              <Cpu size={16} />
              <span>{engineStatus?.gpu || "NVIDIA CUDA GPU"}</span>
            </div>
            <div className="sv-pill-chip">
              <Zap size={16} />
              <span>{engineStatus?.model || "Real-ESRGAN x4plus"}</span>
            </div>
            <div className="sv-pill-chip">
              <ShieldCheck size={16} />
              <span>100% Local Processing</span>
            </div>
          </div>
        </div>
      </div>

      <div className="sv-scroll-indicator" aria-hidden="true">
        <span />
      </div>
    </section>
  );
}
