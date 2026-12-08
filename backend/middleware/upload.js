
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, "../uploads"));
  },

  filename: (req, file, cb) => {
    const id = crypto.randomUUID();
    const extension = path.extname(file.originalname).toLowerCase();

    cb(null, `${id}${extension}`);
  }
});

const allowedExtensions = [".mp4", ".mov", ".webm", ".mkv"];

const upload = multer({
  storage,

  limits: {
    fileSize: 500 * 1024 * 1024,
    files: 1
  },

  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();

    if (!allowedExtensions.includes(extension)) {
      const err = new Error("Unsupported video format.");
      err.status = 400;
      return cb(err);
    }

    if (!file.mimetype.startsWith("video/")) {
      const err = new Error("Invalid video MIME type.");
      err.status = 400;
      return cb(err);
    }

    cb(null, true);
  }
});

module.exports = upload;
