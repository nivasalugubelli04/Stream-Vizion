
const express = require("express");
const router = express.Router();

const upload = require("../middleware/upload");

const {
  uploadVideo,
  getJobs,
  getJob,
  downloadVideo
} = require("../controllers/videoController");

// Persistent processing history
router.get("/", getJobs);

// Video upload
router.post("/upload", upload.single("video"), uploadVideo);

// Individual job status
router.get("/:jobId", getJob);

// Download enhanced video
router.get("/:jobId/download", downloadVideo);

module.exports = router;
