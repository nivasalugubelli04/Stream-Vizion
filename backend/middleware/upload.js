const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

const UPLOAD_DIR = path.resolve(__dirname, "../uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_FILE_SIZE_MB = Number(process.env.MAX_UPLOAD_MB) || 500;
const allowedExtensions = new Set([".mp4", ".mov", ".webm", ".mkv"]);
const allowedMimePrefixes = ["video/"];
const allowedExactMimes = new Set([
  "application/x-matroska",
  "application/matroska",
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },

  filename: (req, file, cb) => {
    const id = crypto.randomUUID();
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, `${id}${extension}`);
  },
});

const upload = multer({
  storage,

  limits: {
    fileSize: MAX_FILE_SIZE_MB * 1024 * 1024,
    files: 1,
  },

  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();

    if (!allowedExtensions.has(extension)) {
      const err = new Error(
        "Unsupported video format. Allowed: MP4, MOV, WEBM, MKV."
      );
      err.status = 400;
      return cb(err);
    }

    const mime = (file.mimetype || "").toLowerCase();
    const validMime =
      allowedMimePrefixes.some((prefix) => mime.startsWith(prefix)) ||
      allowedExactMimes.has(mime);

    if (!validMime) {
      const err = new Error("Invalid video MIME type.");
      err.status = 400;
      return cb(err);
    }

    cb(null, true);
  },
});

module.exports = upload;
