const express = require("express");
const router = express.Router();

const upload = require("../middleware/upload");

const {
  uploadVideo,
  getJobs,
  getJob,
  cancelJob,
  streamVideo,
  downloadVideo,
} = require("../controllers/videoController");

// Persistent processing history
router.get("/", getJobs);

// Video upload & queue submission
router.post("/upload", upload.single("video"), uploadVideo);

// Individual job status
router.get("/:jobId", getJob);

// Cancel queued or running job
router.post("/:jobId/cancel", cancelJob);

// HTTP Range stream for preview playback
router.get("/:jobId/stream", streamVideo);

// Attachment download for enhanced MP4
router.get("/:jobId/download", downloadVideo);

module.exports = router;
