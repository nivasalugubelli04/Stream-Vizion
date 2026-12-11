
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const multer = require("multer");

const {
  getSystemStatus,
  shutdownWorkers,
} = require("./controllers/videoController");
const videoRoutes = require("./routes/videoRoutes");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Ensure storage directories exist
const uploadDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

// CORS configuration
app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser / same-origin requests with no Origin header
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error("CORS origin not allowed.");
      err.status = 403;
      return callback(err);
    },
  })
);

app.use(express.json({ limit: "1mb" }));

// Health check endpoints
app.get("/", (req, res) => {
  res.json({
    success: true,
    name: "VisionEnhance AI",
    message: "Backend is running",
    version: "1.0.0",
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get("/health", async (req, res) => {
  const status = await getSystemStatus();
  res.status(status.server === "online" ? 200 : 503).json(status);
});

app.get("/api/status", async (req, res) => {
  res.json(await getSystemStatus());
});

// Video routes
app.use("/api/videos", videoRoutes);

// 404 fallback
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Endpoint not found.",
  });
});

// Global error handling (never leak internal stack traces or filesystem paths)
app.use((err, req, res, next) => {
  console.error("API Error:", err.message);

  if (req.readable && !req.readableEnded) {
    res.setHeader("Connection", "close");
  }

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "Video exceeds the maximum upload size limit."
          : err.message,
    });
  }

  const statusCode = err.status || 500;
  const safeMessage =
    statusCode >= 500 ? "Internal server error." : err.message || "Bad request.";

  return res.status(statusCode).json({
    success: false,
    message: safeMessage,
  });
});

const server = app.listen(PORT, () => {
  console.log("--------------------------------");
  console.log(" VisionEnhance AI Backend");
  console.log("--------------------------------");
  console.log(` Server: http://localhost:${PORT}`);
  console.log(` Environment: ${process.env.NODE_ENV || "development"}`);
  console.log(" Status: Running");
});

// Allow large video uploads while preventing hung sockets
server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS) || 10 * 60 * 1000;
server.headersTimeout = 65 * 1000;

server.on("error", (err) => {
  console.error(`Failed to start server on port ${PORT}:`, err.message);
  process.exit(1);
});

let shuttingDown = false;
function handleShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[SHUTDOWN] Received ${signal}. Closing server and workers...`);

  shutdownWorkers();
  server.close(() => {
    console.log("[SHUTDOWN] HTTP server closed cleanly.");
    process.exit(0);
  });

  setTimeout(() => process.exit(0), 5000).unref();
}

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));
