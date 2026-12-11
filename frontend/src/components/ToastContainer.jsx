import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="sv-toast-stack" role="region" aria-label="Notifications">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`sv-toast ${toast.type}`}
          role="status"
        >
          {toast.type === "error" ? (
            <AlertCircle size={18} style={{ color: "#f87171", flexShrink: 0, marginTop: 2 }} />
          ) : toast.type === "success" ? (
            <CheckCircle2 size={18} style={{ color: "#34d399", flexShrink: 0, marginTop: 2 }} />
          ) : (
            <Info size={18} style={{ color: "hsl(var(--primary))", flexShrink: 0, marginTop: 2 }} />
          )}

          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: "0.88rem" }}>
              {toast.title}
            </strong>
            {toast.description && (
              <p
                style={{
                  margin: "0.2rem 0 0",
                  fontSize: "0.8rem",
                  color: "hsl(var(--muted-foreground))",
                  lineHeight: 1.45,
                }}
              >
                {toast.description}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            style={{
              background: "transparent",
              border: 0,
              color: "hsl(var(--muted-foreground))",
              padding: 2,
            }}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
