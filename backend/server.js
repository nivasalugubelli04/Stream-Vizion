
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:5173";

// Create storage directories
const uploadDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Middleware
app.use(cors({
  origin: CORS_ORIGIN
}));

app.use(express.json());

// Health check
app.get("/", (req, res) => {
  res.json({
    success: true,
    name: "VisionEnhance AI",
    message: "Backend is running",
    version: "1.0.0"
  });
});

// API status
const { getSystemStatus } = require("./controllers/videoController");

app.get("/api/status", (req, res) => {
  res.json(getSystemStatus());
});

// Video routes
const videoRoutes = require("./routes/videoRoutes");

app.use("/api/videos", videoRoutes);

// Upload error handling
app.use((err, req, res, next) => {
  console.error("API Error:", err.message);

  if (err instanceof require("multer").MulterError) {
    return res.status(400).json({
      success: false,
      message: err.code === "LIMIT_FILE_SIZE"
        ? "Video exceeds the 500 MB limit."
        : err.message
    });
  }

  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Something went wrong."
  });
});

// Start server
const server = app.listen(PORT, () => {
  console.log("--------------------------------");
  console.log(" VisionEnhance AI Backend");
  console.log("--------------------------------");
  console.log(` Server: http://localhost:${PORT}`);
  console.log(" Status: Running");
});

server.on("error", (err) => {
  console.error(`Failed to start server on port ${PORT}:`, err.message);
  process.exit(1);
});
