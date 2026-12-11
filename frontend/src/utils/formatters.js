export const API_BASE =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

export const MAX_FILE_SIZE = 500 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = ["mp4", "mov", "webm", "mkv"];

export function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return "--";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

export function formatTimestamp(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function isPreviouslyEnhanced(filename) {
  const name = filename.replace(/\.[^.]+$/, "");
  return /(?:_enhanced(?:_[24]x)?|_[24]x_enhanced)(?:\s*\(\d+\))?$/i.test(name);
}

export function scrollToSection(id) {
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: "smooth" });
  }
}
