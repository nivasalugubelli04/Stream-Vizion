const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile, execFileSync, spawn } = require("child_process");

// ==========================================
// DIRECTORIES, CONFIG & JOB STORAGE
// ==========================================

const jobs = new Map();
const jobQueue = [];
const activeJobs = new Set();

const ROOT_DIR = path.resolve(__dirname, "../..");
const AI_DIR = path.join(ROOT_DIR, "ai-engine");
const ENGINE_PATH = path.join(AI_DIR, "src", "video_engine.py");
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

const MAX_CONCURRENT_JOBS = Math.max(
  1,
  Number(process.env.MAX_CONCURRENT_JOBS) || 1
);
const TILE_SIZE = Math.max(64, Number(process.env.AI_TILE_SIZE) || 256);
const AI_DEVICE = ["auto", "cuda", "cpu"].includes(process.env.AI_DEVICE)
  ? process.env.AI_DEVICE
  : "auto";
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_ENHANCEMENT_MODELS = new Set([
  "realesrgan-x4plus",
  "realesrgan-x4plus-detail",
  "realesrgan-x4plus-restoration",
  "realesrgan-x4plus-cinema",
]);

const DEFAULT_ENHANCEMENT_SETTINGS = {
  model: "realesrgan-x4plus",
  parameterMode: "manual",
  saturation: 0,
  hue: 0,
  sharpen: 20,
  unsharpen: 0,
  revertCompression: 35,
  recoverDetails: 55,
  reduceNoise: 15,
  dehalo: 20,
  antiAliasDeblur: 30,
  addNoise: 0,
};

const SLIDER_SPECS = {
  saturation: { min: -100, max: 100, flag: "--saturation" },
  hue: { min: -180, max: 180, flag: "--hue" },
  sharpen: { min: 0, max: 100, flag: "--sharpen" },
  unsharpen: { min: 0, max: 100, flag: "--unsharpen" },
  revertCompression: { min: 0, max: 100, flag: "--revert-compression" },
  recoverDetails: { min: 0, max: 100, flag: "--recover-details" },
  reduceNoise: { min: 0, max: 100, flag: "--reduce-noise" },
  dehalo: { min: 0, max: 100, flag: "--dehalo" },
  antiAliasDeblur: { min: 0, max: 100, flag: "--anti-alias-deblur" },
  addNoise: { min: 0, max: 100, flag: "--add-noise" },
};

function clampSliderValue(value, fallback, min = 0, max = 100) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeEnhancementSettings(rawSettings) {
  let source = rawSettings;
  if (typeof source === "string") {
    source = source.trim() ? JSON.parse(source) : {};
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    source = {};
  }

  const normalized = {
    model: ALLOWED_ENHANCEMENT_MODELS.has(source.model)
      ? source.model
      : DEFAULT_ENHANCEMENT_SETTINGS.model,
    parameterMode: ["auto", "manual"].includes(source.parameterMode)
      ? source.parameterMode
      : DEFAULT_ENHANCEMENT_SETTINGS.parameterMode,
  };

  for (const [key, spec] of Object.entries(SLIDER_SPECS)) {
    normalized[key] = clampSliderValue(
      source[key],
      DEFAULT_ENHANCEMENT_SETTINGS[key],
      spec.min,
      spec.max
    );
  }

  return normalized;
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function resolvePythonPath() {
  if (process.env.PYTHON_PATH && fs.existsSync(process.env.PYTHON_PATH)) {
    return process.env.PYTHON_PATH;
  }

  const candidates = [
    path.join(AI_DIR, ".venv", "Scripts", "python.exe"),
    path.join(AI_DIR, ".venv", "bin", "python"),
  ];

  return (
    candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0]
  );
}

function isValidJobId(jobId) {
  return typeof jobId === "string" && UUID_REGEX.test(jobId);
}

function isPathInside(baseDir, targetPath) {
  if (!targetPath) return false;
  const resolvedBase = path.resolve(baseDir) + path.sep;
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase);
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.warn("[CLEANUP] Could not delete file:", err.message);
  }
}

function safeRmDir(dirPath) {
  if (!dirPath) return;
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn("[CLEANUP] Could not delete dir:", err.message);
  }
}

function sanitizeError(rawError, fallback = "Video processing failed.") {
  if (!rawError) return fallback;
  const text = String(rawError)
    .replace(/[A-Za-z]:\\[^\s'"]+/g, "[path]")
    .replace(/\/(?:Users|home|var|tmp|opt|app)\/[^\s'"]+/g, "[path]")
    .trim();

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const lastMeaningful = lines[lines.length - 1] || fallback;
  return lastMeaningful.slice(0, 280);
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      return;
    } catch {
      // Fallback to child.kill below
    }
  }
  try {
    child.kill("SIGTERM");
  } catch {
    // Ignore if already exited
  }
}

// ==========================================
// SYSTEM CAPABILITIES PROBE
// ==========================================

let cachedSystemInfo = null;
let lastSystemCheck = 0;
let systemProbeInFlight = null;

function readGpuNameSync() {
  try {
    const out = execFileSync(
      "nvidia-smi",
      ["--query-gpu=name", "--format=csv,noheader"],
      { encoding: "utf8", windowsHide: true, timeout: 3000 }
    );
    return out.trim().split(/\r?\n/)[0]?.trim() || null;
  } catch {
    return null;
  }
}

function hasSystemFfmpegSync() {
  try {
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], {
      stdio: "ignore",
      windowsHide: true,
      timeout: 3000,
    });
    return true;
  } catch {
    return false;
  }
}

function refreshSystemCapabilities() {
  if (systemProbeInFlight) return systemProbeInFlight;

  const pythonPath = resolvePythonPath();
  const pythonReady = fs.existsSync(pythonPath);
  const engineReady = fs.existsSync(ENGINE_PATH);
  const modelReady = fs.existsSync(MODEL_PATH);
  const gpuName = readGpuNameSync();
  const systemFfmpeg = hasSystemFfmpegSync();

  if (!pythonReady) {
    cachedSystemInfo = {
      server: "online",
      ffmpeg: systemFfmpeg ? "installed" : "missing",
      aiEngine: "unavailable",
      model: modelReady ? "Real-ESRGAN x4plus" : "missing",
      acceleration: "unavailable",
      gpu: gpuName || "No NVIDIA GPU detected",
      pythonReady: false,
      maxConcurrentJobs: MAX_CONCURRENT_JOBS,
    };
    lastSystemCheck = Date.now();
    return Promise.resolve(cachedSystemInfo);
  }

  systemProbeInFlight = new Promise((resolve) => {
    execFile(
      pythonPath,
      [
        "-c",
        "import json, torch; " +
          "ffmpeg_ok = False\n" +
          "try:\n import imageio_ffmpeg; ffmpeg_ok = bool(imageio_ffmpeg.get_ffmpeg_exe())\n" +
          "except Exception:\n pass\n" +
          "print(json.dumps({'cuda': bool(torch.cuda.is_available()), 'ffmpeg': ffmpeg_ok}))",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 45000 },
      (err, stdout) => {
        let cudaReady = false;
        let pyFfmpeg = false;
        if (!err && stdout) {
          try {
            const parsed = JSON.parse(stdout.trim());
            cudaReady = Boolean(parsed.cuda);
            pyFfmpeg = Boolean(parsed.ffmpeg);
          } catch {
            // Keep false on parse failure
          }
        }

        const ffmpegAvailable = systemFfmpeg || pyFfmpeg;
        const canRunCpuFallback = AI_DEVICE !== "cuda";
        const aiReady =
          pythonReady &&
          engineReady &&
          modelReady &&
          ffmpegAvailable &&
          (cudaReady || canRunCpuFallback);

        cachedSystemInfo = {
          server: "online",
          ffmpeg: ffmpegAvailable ? "installed" : "missing",
          aiEngine: aiReady ? "online" : "unavailable",
          model: modelReady ? "Real-ESRGAN x4plus" : "missing",
          acceleration: cudaReady ? "CUDA" : "CPU fallback",
          gpu: cudaReady
            ? gpuName || "NVIDIA CUDA GPU"
            : gpuName
              ? `${gpuName} (CUDA unavailable — CPU fallback)`
              : "CPU fallback (No CUDA GPU)",
          pythonReady,
          maxConcurrentJobs: MAX_CONCURRENT_JOBS,
        };
        lastSystemCheck = Date.now();
        systemProbeInFlight = null;
        resolve(cachedSystemInfo);
      }
    );
  });

  return systemProbeInFlight;
}

refreshSystemCapabilities();

exports.getSystemStatus = async () => {
  const now = Date.now();
  let info;
  if (cachedSystemInfo) {
    if (now - lastSystemCheck >= 60000) {
      refreshSystemCapabilities();
    }
    info = cachedSystemInfo;
  } else {
    info = await refreshSystemCapabilities();
  }

  return {
    ...info,
    queueLength: jobQueue.length,
    activeJobs: activeJobs.size,
    uptimeSeconds: Math.floor(process.uptime()),
  };
};

// ==========================================
// PUBLIC JOB FORMAT
// ==========================================

function publicJob(job) {
  const queueIndex =
    job.status === "queued" ? jobQueue.indexOf(job.id) : -1;
  const outputPath = resolveJobOutputPath(job);
  const hasOutput =
    job.status === "completed" && Boolean(outputPath && fs.existsSync(outputPath));

  return {
    id: job.id,
    originalName: job.originalName,
    fileSize: job.fileSize || null,
    scale: job.scale,
    settings: job.settings || { ...DEFAULT_ENHANCEMENT_SETTINGS },
    metadata: job.metadata || null,
    status: job.status,
    progress: job.progress,
    currentFrame: job.currentFrame,
    totalFrames: job.totalFrames,
    queuePosition: queueIndex >= 0 ? queueIndex + 1 : null,
    uploadedAt: job.uploadedAt || job.createdAt,
    createdAt: job.createdAt,
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    updatedAt: job.updatedAt,
    error: job.error || null,
    hasOutput,
    downloadUrl: hasOutput ? `/api/videos/${job.id}/download` : null,
    streamUrl: hasOutput ? `/api/videos/${job.id}/stream` : null,
  };
}

function resolveJobOutputPath(job) {
  if (
    job.outputPath &&
    isPathInside(OUTPUT_DIR, job.outputPath) &&
    fs.existsSync(job.outputPath)
  ) {
    return job.outputPath;
  }
  const fallback = path.join(OUTPUT_DIR, `${job.id}_enhanced.mp4`);
  if (isPathInside(OUTPUT_DIR, fallback) && fs.existsSync(fallback)) {
    return fallback;
  }
  return null;
}

// ==========================================
// PERSISTENT HISTORY SAVE & LOAD
// ==========================================

function saveJobs() {
  try {
    const records = Array.from(jobs.values()).map((job) => ({
      id: job.id,
      originalName: job.originalName,
      fileSize: job.fileSize || null,
      inputPath: job.inputPath || null,
      outputPath: job.outputPath || null,
      scale: job.scale,
      settings: job.settings || { ...DEFAULT_ENHANCEMENT_SETTINGS },
      metadata: job.metadata || null,
      status: job.status,
      progress: job.progress,
      currentFrame: job.currentFrame,
      totalFrames: job.totalFrames,
      error: job.error || null,
      uploadedAt: job.uploadedAt || job.createdAt,
      createdAt: job.createdAt,
      startedAt: job.startedAt || null,
      completedAt: job.completedAt || null,
      updatedAt: job.updatedAt,
    }));

    const json = JSON.stringify(records, null, 2);
    const tempFile = JOBS_FILE + ".tmp";
    fs.writeFileSync(tempFile, json, "utf8");
    fs.renameSync(tempFile, JOBS_FILE);
  } catch (error) {
    console.error("[HISTORY] Save failed:", error);
  }
}

function loadJobs() {
  try {
    if (!fs.existsSync(JOBS_FILE)) {
      console.log("[HISTORY] Creating new history database.");
      saveJobs();
      return;
    }

    const contents = fs.readFileSync(JOBS_FILE, "utf8");
    const records = JSON.parse(contents);

    if (!Array.isArray(records)) {
      throw new Error("Invalid jobs.json format.");
    }

    for (const record of records) {
      if (record.inputPath && !fs.existsSync(record.inputPath)) {
        const localInput = path.join(
          UPLOAD_DIR,
          path.basename(record.inputPath)
        );
        if (fs.existsSync(localInput)) {
          record.inputPath = localInput;
        }
      }

      if (record.outputPath && !fs.existsSync(record.outputPath)) {
        const localOutput = path.join(
          OUTPUT_DIR,
          path.basename(record.outputPath)
        );
        if (fs.existsSync(localOutput)) {
          record.outputPath = localOutput;
        }
      }

      if (record.status === "processing" || record.status === "uploaded") {
        record.status = "failed";
        record.error = "Backend restarted before processing completed.";
        record.completedAt = new Date().toISOString();
        record.updatedAt = record.completedAt;
        safeUnlink(record.inputPath);
        safeRmDir(path.join(AI_DIR, "temp", record.id));
        record.inputPath = null;
      } else if (record.status === "queued") {
        if (record.inputPath && fs.existsSync(record.inputPath)) {
          jobQueue.push(record.id);
        } else {
          record.status = "failed";
          record.error = "Source video missing after backend restart.";
          record.completedAt = new Date().toISOString();
          record.updatedAt = record.completedAt;
        }
      }

      jobs.set(record.id, {
        ...record,
        process: null,
        cancelRequested: false,
      });
    }

    saveJobs();
    console.log(`[HISTORY] Restored ${jobs.size} job(s).`);
  } catch (error) {
    console.error("[HISTORY] Load failed:", error);
  }
}

loadJobs();

// ==========================================
// VIDEO PROBE & QUEUE WORKER
// ==========================================

function probeUploadedVideo(pythonPath, filePath) {
  return new Promise((resolve, reject) => {
    execFile(
      pythonPath,
      [ENGINE_PATH, "--probe", "-i", filePath],
      { cwd: AI_DIR, encoding: "utf8", windowsHide: true, timeout: 30000 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = sanitizeError(
            stderr || err.message,
            "Uploaded file is corrupted or not a valid video."
          );
          return reject(new Error(detail));
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          if (!parsed.width || !parsed.height) {
            return reject(new Error("Invalid video dimensions."));
          }
          resolve(parsed);
        } catch {
          reject(new Error("Could not read video stream metadata."));
        }
      }
    );
  });
}

function drainQueue() {
  while (activeJobs.size < MAX_CONCURRENT_JOBS && jobQueue.length > 0) {
    const nextJobId = jobQueue.shift();
    const job = jobs.get(nextJobId);
    if (!job || job.status !== "queued" || activeJobs.has(nextJobId)) {
      continue;
    }
    startJobWorker(job);
  }
}

function startJobWorker(job) {
  if (activeJobs.has(job.id)) return;

  const pythonPath = resolvePythonPath();
  if (!fs.existsSync(pythonPath) || !fs.existsSync(ENGINE_PATH)) {
    job.status = "failed";
    job.error = "AI engine runtime is unavailable.";
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    safeUnlink(job.inputPath);
    job.inputPath = null;
    saveJobs();
    return;
  }

  activeJobs.add(job.id);
  job.status = "processing";
  job.startedAt = new Date().toISOString();
  job.updatedAt = job.startedAt;
  job.totalFrames = job.metadata?.frameCount || job.totalFrames || 0;
  saveJobs();

  console.log(`[JOB] Starting ${job.scale}x enhancement: ${job.id}`);

  const tempJobDir = path.join(AI_DIR, "temp", job.id);
  const jobSettings = normalizeEnhancementSettings(job.settings);
  const settingsArgs = Object.entries(SLIDER_SPECS).map(
    ([key, spec]) => `${spec.flag}=${jobSettings[key]}`
  );

  const pythonProcess = spawn(
    pythonPath,
    [
      "-u",
      ENGINE_PATH,
      "-i",
      job.inputPath,
      "-o",
      job.outputPath,
      "-t",
      String(TILE_SIZE),
      "-s",
      String(job.scale),
      "-d",
      AI_DEVICE,
      "--model",
      jobSettings.model,
      ...settingsArgs,
    ],
    {
      cwd: AI_DIR,
      windowsHide: true,
      env: {
        ...process.env,
        VISIONENHANCE_JOB_DIR: tempJobDir,
      },
    }
  );

  job.process = pythonProcess;

  let lastSavedAt = 0;
  let stderrBuffer = "";

  pythonProcess.stdout.on("data", (data) => {
    if (job.cancelRequested) return;
    const output = data.toString();

    const matches = [
      ...output.matchAll(
        /Progress:\s*([\d.]+)%\s*\|\s*Frame\s+(\d+)\/(\d+)/g
      ),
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

  pythonProcess.stderr.on("data", (data) => {
    const errorText = data.toString();
    stderrBuffer += errorText;
    console.error(`[AI STDERR ${job.id}] ${errorText.trim()}`);
  });

  pythonProcess.on("error", (error) => {
    activeJobs.delete(job.id);
    job.process = null;
    job.status = job.cancelRequested ? "cancelled" : "failed";
    job.error = job.cancelRequested
      ? "Job cancelled by user."
      : sanitizeError(error.message, "Could not start AI worker.");
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    safeUnlink(job.inputPath);
    safeRmDir(tempJobDir);
    job.inputPath = null;
    saveJobs();
    drainQueue();
  });

  pythonProcess.on("close", (code) => {
    activeJobs.delete(job.id);
    job.process = null;
    const nowIso = new Date().toISOString();
    job.completedAt = nowIso;
    job.updatedAt = nowIso;

    if (job.cancelRequested) {
      job.status = "cancelled";
      job.error = "Job cancelled by user.";
      safeUnlink(job.outputPath);
      console.log(`[JOB] Cancelled: ${job.id}`);
    } else if (
      code === 0 &&
      fs.existsSync(job.outputPath) &&
      fs.statSync(job.outputPath).size > 0
    ) {
      job.status = "completed";
      job.progress = 100;
      job.error = null;
      console.log(`[JOB] Completed: ${job.id}`);
    } else {
      job.status = "failed";
      job.error = sanitizeError(
        stderrBuffer,
        `AI processing failed (exit code ${code}).`
      );
      safeUnlink(job.outputPath);
      console.error(`[JOB] Failed: ${job.id} - ${job.error}`);
    }

    safeUnlink(job.inputPath);
    safeRmDir(tempJobDir);
    job.inputPath = null;
    saveJobs();
    drainQueue();
  });
}

// Resume any queued jobs restored from disk
drainQueue();

// ==========================================
// CONTROLLERS
// ==========================================

exports.getJobs = (req, res) => {
  const history = Array.from(jobs.values())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(publicJob);

  res.json({
    success: true,
    jobs: history,
  });
};

exports.uploadVideo = async (req, res) => {
  const uploadedPath = req.file?.path;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a video.",
      });
    }

    const scale = String(req.body.scale || "4");
    if (!["2", "4"].includes(scale)) {
      safeUnlink(uploadedPath);
      return res.status(400).json({
        success: false,
        message: "Invalid scale. Choose 2x or 4x.",
      });
    }

    let settings;
    try {
      settings = normalizeEnhancementSettings(req.body.settings);
    } catch {
      safeUnlink(uploadedPath);
      return res.status(400).json({
        success: false,
        message: "Invalid enhancement settings payload.",
      });
    }

    const settingsKey = JSON.stringify(settings);

    // Prevent duplicate concurrent submission of identical file + scale + settings
    const duplicate = Array.from(jobs.values()).find(
      (existing) =>
        ["uploaded", "queued", "processing"].includes(existing.status) &&
        existing.originalName === req.file.originalname &&
        existing.fileSize === req.file.size &&
        String(existing.scale) === scale &&
        JSON.stringify(normalizeEnhancementSettings(existing.settings)) === settingsKey
    );

    if (duplicate) {
      safeUnlink(uploadedPath);
      return res.status(409).json({
        success: false,
        message: "This video is already queued or processing at the same scale.",
        job: publicJob(duplicate),
      });
    }

    const pythonPath = resolvePythonPath();
    if (!fs.existsSync(pythonPath) || !fs.existsSync(ENGINE_PATH)) {
      safeUnlink(uploadedPath);
      return res.status(500).json({
        success: false,
        message: "AI video engine is not configured on the server.",
      });
    }

    // Validate & inspect video stream before accepting into queue
    let metadata;
    try {
      metadata = await probeUploadedVideo(pythonPath, uploadedPath);
    } catch (probeError) {
      safeUnlink(uploadedPath);
      return res.status(400).json({
        success: false,
        message:
          probeError.message || "Uploaded file is corrupted or unreadable.",
      });
    }

    const jobId = crypto.randomUUID();
    const outputPath = path.join(OUTPUT_DIR, `${jobId}_enhanced.mp4`);
    const now = new Date().toISOString();

    const job = {
      id: jobId,
      originalName: path.basename(req.file.originalname),
      fileSize: req.file.size,
      inputPath: uploadedPath,
      outputPath,
      scale: Number(scale),
      settings,
      metadata,
      status: "uploaded",
      progress: 0,
      currentFrame: 0,
      totalFrames: metadata.frameCount || 0,
      error: null,
      uploadedAt: now,
      createdAt: now,
      startedAt: null,
      completedAt: null,
      updatedAt: now,
      process: null,
      cancelRequested: false,
    };

    jobs.set(jobId, job);
    job.status = "queued";
    job.updatedAt = new Date().toISOString();
    jobQueue.push(jobId);
    saveJobs();

    drainQueue();

    return res.status(202).json({
      success: true,
      message:
        job.status === "processing"
          ? `${scale}x video enhancement started.`
          : `${scale}x video enhancement queued.`,
      job: publicJob(job),
    });
  } catch (error) {
    safeUnlink(uploadedPath);
    console.error("[UPLOAD ERROR]", error);

    return res.status(500).json({
      success: false,
      message: sanitizeError(error.message, "Video upload failed."),
    });
  }
};

exports.getJob = (req, res) => {
  if (!isValidJobId(req.params.jobId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid job identifier.",
    });
  }

  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found.",
    });
  }

  return res.json({
    success: true,
    job: publicJob(job),
  });
};

exports.cancelJob = (req, res) => {
  if (!isValidJobId(req.params.jobId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid job identifier.",
    });
  }

  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found.",
    });
  }

  if (["completed", "failed", "cancelled"].includes(job.status)) {
    return res.status(409).json({
      success: false,
      message: `Cannot cancel a job that is already ${job.status}.`,
      job: publicJob(job),
    });
  }

  if (job.status === "queued" || job.status === "uploaded") {
    const idx = jobQueue.indexOf(job.id);
    if (idx !== -1) jobQueue.splice(idx, 1);

    job.status = "cancelled";
    job.error = "Job cancelled by user.";
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    safeUnlink(job.inputPath);
    job.inputPath = null;
    saveJobs();

    return res.json({
      success: true,
      message: "Queued job cancelled.",
      job: publicJob(job),
    });
  }

  // Actively processing job
  job.cancelRequested = true;
  job.status = "cancelled";
  job.error = "Job cancelled by user.";
  job.updatedAt = new Date().toISOString();
  saveJobs();

  if (job.process) {
    killProcessTree(job.process);
  }

  return res.json({
    success: true,
    message: "Cancellation requested for active job.",
    job: publicJob(job),
  });
};

exports.streamVideo = (req, res) => {
  if (!isValidJobId(req.params.jobId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid job identifier.",
    });
  }

  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found.",
    });
  }

  if (job.status !== "completed") {
    return res.status(409).json({
      success: false,
      message: "Video enhancement is not completed yet.",
    });
  }

  const resolvedPath = resolveJobOutputPath(job);
  if (!resolvedPath) {
    return res.status(404).json({
      success: false,
      message: "Enhanced video file not found.",
    });
  }

  const stat = fs.statSync(resolvedPath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      return res.status(416).setHeader("Content-Range", `bytes */${fileSize}`).end();
    }

    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;

    if (start >= fileSize || start > end) {
      return res.status(416).setHeader("Content-Range", `bytes */${fileSize}`).end();
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": "video/mp4",
    });

    const stream = fs.createReadStream(resolvedPath, { start, end });
    stream.on("error", () => res.destroy());
    return stream.pipe(res);
  }

  res.writeHead(200, {
    "Content-Length": fileSize,
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
  });

  const stream = fs.createReadStream(resolvedPath);
  stream.on("error", () => res.destroy());
  return stream.pipe(res);
};

exports.downloadVideo = (req, res) => {
  if (!isValidJobId(req.params.jobId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid job identifier.",
    });
  }

  const job = jobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      message: "Job not found.",
    });
  }

  if (job.status !== "completed") {
    return res.status(409).json({
      success: false,
      message: "Video enhancement is not completed yet.",
    });
  }

  const resolvedOutputPath = resolveJobOutputPath(job);
  if (!resolvedOutputPath) {
    return res.status(404).json({
      success: false,
      message: "Enhanced video file not found.",
    });
  }

  const safeBase = path
    .parse(job.originalName)
    .name.replace(/[^a-zA-Z0-9._-]/g, "_");

  return res.download(
    resolvedOutputPath,
    `${safeBase}_${job.scale}x_enhanced.mp4`
  );
};

exports.shutdownWorkers = () => {
  for (const job of jobs.values()) {
    if (job.status === "processing" && job.process) {
      job.status = "failed";
      job.error = "Backend shut down before processing completed.";
      job.completedAt = new Date().toISOString();
      job.updatedAt = job.completedAt;
      killProcessTree(job.process);
      job.process = null;
      safeUnlink(job.inputPath);
      safeRmDir(path.join(AI_DIR, "temp", job.id));
      job.inputPath = null;
    }
  }
  saveJobs();
};
