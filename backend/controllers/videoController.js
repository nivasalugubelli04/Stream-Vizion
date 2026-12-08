
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync, spawn } = require("child_process");

// ==========================================
// DIRECTORIES AND JOB STORAGE
// ==========================================

const jobs = new Map();

const ROOT_DIR = path.resolve(__dirname, "../..");
const AI_DIR = path.join(ROOT_DIR, "ai-engine");

function resolvePythonPath() {
  if (process.env.PYTHON_PATH && fs.existsSync(process.env.PYTHON_PATH)) {
    return process.env.PYTHON_PATH;
  }

  const candidates = [
    path.join(AI_DIR, ".venv", "Scripts", "python.exe"),
    path.join(AI_DIR, ".venv", "bin", "python")
  ];

  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

const ENGINE_PATH = path.join(
  AI_DIR,
  "src",
  "video_engine.py"
);

const MODEL_PATH = path.join(
  AI_DIR,
  "Real-ESRGAN",
  "weights",
  "RealESRGAN_x4plus.pth"
);

const UPLOAD_DIR = path.resolve(__dirname, "../uploads");
const OUTPUT_DIR = path.resolve(__dirname, "../processed");
const DATA_DIR = path.resolve(__dirname, "../data");
const JOBS_FILE = path.join(DATA_DIR, "jobs.json");

// Create directories
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

let cachedSystemInfo = null;
let lastSystemCheck = 0;

function detectSystemCapabilities() {
  const now = Date.now();
  if (cachedSystemInfo && now - lastSystemCheck < 30000) {
    return cachedSystemInfo;
  }

  const pythonPath = resolvePythonPath();
  const pythonReady = fs.existsSync(pythonPath);
  const engineReady = fs.existsSync(ENGINE_PATH);
  const modelReady = fs.existsSync(MODEL_PATH);

  let ffmpegAvailable = false;
  try {
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], {
      stdio: "ignore",
      windowsHide: true,
      timeout: 3000
    });
    ffmpegAvailable = true;
  } catch {
    if (pythonReady) {
      try {
        execFileSync(
          pythonPath,
          ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"],
          { stdio: "ignore", windowsHide: true, timeout: 4000 }
        );
        ffmpegAvailable = true;
      } catch {
        ffmpegAvailable = false;
      }
    }
  }

  let gpuName = null;
  try {
    const out = execFileSync(
      "nvidia-smi",
      ["--query-gpu=name", "--format=csv,noheader"],
      { encoding: "utf8", windowsHide: true, timeout: 3000 }
    );
    gpuName = out.trim().split(/\r?\n/)[0]?.trim() || null;
  } catch {
    gpuName = null;
  }

  let cudaReady = Boolean(gpuName);
  if (pythonReady) {
    try {
      const cudaOut = execFileSync(
        pythonPath,
        ["-c", "import torch; print('1' if torch.cuda.is_available() else '0')"],
        { encoding: "utf8", windowsHide: true, timeout: 5000 }
      );
      cudaReady = cudaOut.trim() === "1";
    } catch {
      cudaReady = false;
    }
  } else {
    cudaReady = false;
  }

  const aiReady = pythonReady && engineReady && modelReady && ffmpegAvailable && cudaReady;

  cachedSystemInfo = {
    server: "online",
    ffmpeg: ffmpegAvailable ? "installed" : "missing",
    aiEngine: aiReady ? "online" : "unavailable",
    model: modelReady ? "Real-ESRGAN x4plus" : "missing",
    acceleration: cudaReady ? "CUDA" : "unavailable",
    gpu: gpuName || "No NVIDIA GPU detected",
    pythonReady
  };
  lastSystemCheck = now;
  return cachedSystemInfo;
}

exports.getSystemStatus = () => detectSystemCapabilities();

// ==========================================
// PUBLIC JOB FORMAT
// ==========================================

function publicJob(job) {
  return {
    id: job.id,
    originalName: job.originalName,
    scale: job.scale,
    status: job.status,
    progress: job.progress,
    currentFrame: job.currentFrame,
    totalFrames: job.totalFrames,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    error: job.error || null
  };
}

// ==========================================
// PERSISTENT HISTORY SAVE
// ==========================================

function saveJobs() {
  try {
    const records = Array.from(jobs.values()).map((job) => ({
      id: job.id,
      originalName: job.originalName,
      inputPath: job.inputPath,
      outputPath: job.outputPath,
      scale: job.scale,
      status: job.status,
      progress: job.progress,
      currentFrame: job.currentFrame,
      totalFrames: job.totalFrames,
      error: job.error || null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt
    }));

    const json = JSON.stringify(records, null, 2);

    // Write to temporary file first
    const tempFile = JOBS_FILE + ".tmp";

    fs.writeFileSync(tempFile, json, "utf8");

    // Replace previous history file
    fs.renameSync(tempFile, JOBS_FILE);

    console.log(
      `[HISTORY] Saved ${records.length} job(s).`
    );

    console.log(
      `[HISTORY] File: ${JOBS_FILE}`
    );

    console.log(
      `[HISTORY] Size: ${fs.statSync(JOBS_FILE).size} bytes`
    );

  } catch (error) {
    console.error(
      "[HISTORY] Save failed:",
      error
    );
  }
}

// ==========================================
// LOAD PERSISTENT HISTORY
// ==========================================

function loadJobs() {
  try {
    if (!fs.existsSync(JOBS_FILE)) {
      console.log("[HISTORY] Creating new history database.");
      saveJobs();
      return;
    }

    const contents = fs.readFileSync(
      JOBS_FILE,
      "utf8"
    );

    const records = JSON.parse(contents);

    if (!Array.isArray(records)) {
      throw new Error("Invalid jobs.json format.");
    }

    for (const record of records) {
      if (record.inputPath && !fs.existsSync(record.inputPath)) {
        const localInput = path.join(UPLOAD_DIR, path.basename(record.inputPath));
        if (fs.existsSync(localInput)) {
          record.inputPath = localInput;
        }
      }

      if (record.outputPath && !fs.existsSync(record.outputPath)) {
        const localOutput = path.join(OUTPUT_DIR, path.basename(record.outputPath));
        if (fs.existsSync(localOutput)) {
          record.outputPath = localOutput;
        }
      }

      if (record.status === "processing") {
        record.status = "failed";

        record.error =
          "Backend restarted before processing completed.";

        record.updatedAt = new Date().toISOString();
      }

      jobs.set(record.id, {
        ...record,
        process: null
      });
    }

    // Save recovered statuses
    saveJobs();

    console.log(
      `[HISTORY] Restored ${jobs.size} job(s).`
    );

  } catch (error) {
    console.error(
      "[HISTORY] Load failed:",
      error
    );
  }
}

// Load history during initialization
loadJobs();

// ==========================================
// GET ALL JOBS
// ==========================================

exports.getJobs = (req, res) => {
  const history = Array.from(jobs.values())
    .sort(
      (a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt)
    )
    .map(publicJob);

  res.json({
    success: true,
    jobs: history
  });
};

// ==========================================
// UPLOAD AND PROCESS VIDEO
// ==========================================

exports.uploadVideo = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a video."
      });
    }

    const scale = String(req.body.scale || "4");

    if (!["2", "4"].includes(scale)) {
      return res.status(400).json({
        success: false,
        message: "Invalid scale. Choose 2x or 4x."
      });
    }

    const pythonPath = resolvePythonPath();

    if (!fs.existsSync(pythonPath)) {
      return res.status(500).json({
        success: false,
        message: "Python virtual environment not found."
      });
    }

    if (!fs.existsSync(ENGINE_PATH)) {
      return res.status(500).json({
        success: false,
        message: "AI video engine not found."
      });
    }

    const jobId = crypto.randomUUID();

    const outputPath = path.join(
      OUTPUT_DIR,
      `${jobId}_enhanced.mp4`
    );

    const now = new Date().toISOString();

    const job = {
      id: jobId,
      originalName: req.file.originalname,
      inputPath: req.file.path,
      outputPath,
      scale: Number(scale),
      status: "processing",
      progress: 0,
      currentFrame: 0,
      totalFrames: 0,
      error: null,
      createdAt: now,
      updatedAt: now,
      process: null
    };

    // Register and save immediately
    jobs.set(jobId, job);
    saveJobs();

    console.log(
      `[JOB] Starting ${scale}x enhancement: ${jobId}`
    );

    // ======================================
    // START PYTHON PROCESS
    // ======================================

    const pythonProcess = spawn(
      pythonPath,
      [
        "-u",
        ENGINE_PATH,
        "-i", req.file.path,
        "-o", outputPath,
        "-t", "256",
        "-s", scale
      ],
      {
        cwd: AI_DIR,
        windowsHide: true
      }
    );

    job.process = pythonProcess;

    // ======================================
    // PROCESS PROGRESS
    // ======================================

    let lastSavedAt = 0;

    pythonProcess.stdout.on("data", (data) => {
      const output = data.toString();

      console.log(`[AI ${jobId}] ${output.trim()}`);

      const matches = [
        ...output.matchAll(
          /Progress:\s*([\d.]+)%\s*\|\s*Frame\s+(\d+)\/(\d+)/g
        )
      ];

      if (matches.length > 0) {
        const latest = matches[matches.length - 1];
        job.progress = Number(latest[1]);
        job.currentFrame = Number(latest[2]);
        job.totalFrames = Number(latest[3]);
        job.updatedAt = new Date().toISOString();

        const now = Date.now();
        if (now - lastSavedAt >= 2000 || job.currentFrame === job.totalFrames) {
          lastSavedAt = now;
          saveJobs();
        }
      }
    });

    // ======================================
    // PROCESS ERRORS
    // ======================================

    pythonProcess.stderr.on("data", (data) => {
      const errorText = data.toString();

      console.error(`[AI ERROR ${jobId}] ${errorText}`);

      job.error = (job.error || "") + errorText;
      job.updatedAt = new Date().toISOString();
    });

    // ======================================
    // PROCESS START ERROR
    // ======================================

    pythonProcess.on("error", (error) => {
      job.status = "failed";
      job.error = error.message;
      job.updatedAt = new Date().toISOString();
      job.process = null;

      saveJobs();

      console.error(
        `[AI] Could not start Python: ${error.message}`
      );
    });

    // ======================================
    // PROCESS COMPLETION
    // ======================================

    pythonProcess.on("close", (code) => {
      job.updatedAt = new Date().toISOString();
      job.process = null;

      if (
        code === 0 &&
        fs.existsSync(outputPath)
      ) {
        job.status = "completed";
        job.progress = 100;

        console.log(
          `[AI] Enhancement completed: ${jobId}`
        );

      } else {
        job.status = "failed";

        job.error =
          job.error ||
          `AI process exited with code ${code}`;

        console.error(
          `[AI] Enhancement failed: ${jobId}`
        );
      }

      // Save final job status
      saveJobs();
    });

    // ======================================
    // RESPONSE
    // ======================================

    return res.status(202).json({
      success: true,
      message: `${scale}x video enhancement started.`,
      job: publicJob(job)
    });

  } catch (error) {
    console.error("[UPLOAD ERROR]", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Video upload failed."
    });
  }
};

// ==========================================
// GET INDIVIDUAL JOB
// ==========================================

exports.getJob = (req, res) => {
  const job = jobs.get(req.params.jobId);

  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found."
    });
  }

  return res.json({
    success: true,
    job: publicJob(job)
  });
};

// ==========================================
// DOWNLOAD ENHANCED VIDEO
// ==========================================

exports.downloadVideo = (req, res) => {
  const job = jobs.get(req.params.jobId);

  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found."
    });
  }

  if (job.status !== "completed") {
    return res.status(409).json({
      success: false,
      message: "Video enhancement is not completed yet."
    });
  }

  const fallbackPath = path.join(OUTPUT_DIR, `${job.id}_enhanced.mp4`);
  const resolvedOutputPath = fs.existsSync(job.outputPath)
    ? job.outputPath
    : fallbackPath;

  if (!fs.existsSync(resolvedOutputPath)) {
    return res.status(404).json({
      success: false,
      message: "Enhanced video file not found."
    });
  }

  return res.download(
    resolvedOutputPath,
    `${path.parse(job.originalName).name}_${job.scale}x_enhanced.mp4`
  );
};
