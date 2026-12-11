import { useEffect, useState } from "react";
import { Clapperboard, Menu, X } from "lucide-react";
import { scrollToSection } from "../utils/formatters";

const NAV_ITEMS = [
  { id: "upload", label: "Enhance" },
  { id: "preview", label: "Comparison" },
  { id: "history", label: "History" },
  { id: "engine", label: "AI Engine" },
];

export default function Navbar({
  backendOnline,
  engineStatus,
  hasComparison,
  onSelectLibraryTab,
}) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const aiReady = backendOnline && engineStatus?.aiEngine === "online";
  const statusClass = !backendOnline
    ? "offline"
    : aiReady
      ? "online"
      : "degraded";
  const statusLabel = !backendOnline
    ? "Backend Offline"
    : aiReady
      ? "CUDA Engine Online"
      : "Engine Unavailable";

  function handleNavClick(id) {
    setMobileOpen(false);
    if (id === "library") {
      onSelectLibraryTab?.();
      scrollToSection("history");
      return;
    }
    if (id === "preview" && !hasComparison) {
      scrollToSection("upload");
      return;
    }
    scrollToSection(id);
  }

  return (
    <header className={`sv-header ${scrolled ? "scrolled" : ""}`}>
      <div className="sv-container">
        <div className="sv-header-inner">
          <button
            type="button"
            className="sv-brand"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <span className="sv-brand-glow" aria-hidden="true" />
            <span className="sv-brand-icon">
              <Clapperboard size={20} />
            </span>
            <span className="sv-brand-title font-cinematic sv-gradient-text">
              VisionEnhance
            </span>
          </button>

          <nav className="sv-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="sv-nav-btn"
                onClick={() => handleNavClick(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className="sv-nav-btn"
              onClick={() => handleNavClick("library")}
            >
              Library
            </button>
          </nav>

          <div className="sv-header-actions">
            <div className="sv-status-pill" title={engineStatus?.gpu || statusLabel}>
              <span className={`sv-status-dot ${statusClass}`} />
              <span className="sv-status-text">{statusLabel}</span>
            </div>

            <button
              type="button"
              className="sv-mobile-toggle"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="sv-mobile-menu">
            <nav aria-label="Mobile navigation">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="sv-nav-btn"
                  onClick={() => handleNavClick(item.id)}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                className="sv-nav-btn"
                onClick={() => handleNavClick("library")}
              >
                Library
              </button>
            </nav>
          </div>
        )}
      </div>
    </header>
  );
}
