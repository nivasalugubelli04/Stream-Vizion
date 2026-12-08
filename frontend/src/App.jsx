
import { useEffect, useRef, useState } from "react";
import {
  Activity, ArrowDownToLine, ArrowRight, Check,
  Clapperboard, CloudUpload, FileVideo, Film,
  History, Layers, Play, Settings2, ShieldCheck,
  SlidersHorizontal, Sparkles, Upload, X, Zap
} from "lucide-react";
import "./App.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";
const MAX_FILE_SIZE = 500 * 1024 * 1024;

function formatSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

function isPreviouslyEnhanced(filename) {
  const name = filename.replace(/\.[^.]+$/, "");
  return /(?:_enhanced(?:_[24]x)?|_[24]x_enhanced)(?:\s*\(\d+\))?$/i.test(name);
}

function App() {
  const fileRef = useRef(null);
  const previewRef = useRef("");
  const enhancedPreviewRef = useRef("");

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [metadata, setMetadata] = useState(null);
  const [completedResolution, setCompletedResolution] = useState(null);

  const [scale, setScale] = useState("4");
  const [activeTab, setActiveTab] = useState("Enhance");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  const [backendOnline, setBackendOnline] = useState(false);
  const [engineStatus, setEngineStatus] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [job, setJob] = useState(null);
  const [history, setHistory] = useState([]);

  const [enhancedPreview, setEnhancedPreview] = useState("");
  const [downloadUrl, setDownloadUrl] = useState("");

  // Backend health monitoring
  useEffect(() => {
    let active = true;

    async function checkBackend() {
      try {
        const response = await fetch(`${API}/api/status`);
        if (!response.ok) throw new Error("Backend unavailable");
        const statusData = await response.json();
        if (active) {
          setBackendOnline(true);
          setEngineStatus(statusData);
        }
      } catch {
        if (active) {
          setBackendOnline(false);
          setEngineStatus(null);
        }
      }
    }

    checkBackend();
    const interval = setInterval(checkBackend, 5000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Load persistent backend history when History is opened
  useEffect(() => {
    if (activeTab !== "History" || !backendOnline) return;

    let active = true;

    async function loadHistory() {
      try {
        const response = await fetch(`${API}/api/videos`);
        if (!response.ok) throw new Error("History unavailable");

        const data = await response.json();

        if (active && data.success) {
          setHistory(data.jobs || []);
        }
      } catch (err) {
        console.error("Could not load processing history:", err);
      }
    }

    loadHistory();
    const interval = setInterval(loadHistory, 3000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeTab, backendOnline]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current);
      }

      if (enhancedPreviewRef.current) {
        URL.revokeObjectURL(enhancedPreviewRef.current);
      }
    };
  }, []);

  function handleFile(selected) {
    if (!selected) return;

    setError("");

    const extension = selected.name.split(".").pop().toLowerCase();
    const allowed = ["mp4", "mov", "webm", "mkv"];

    if (!allowed.includes(extension)) {
      setError("Supported formats: MP4, MOV, WEBM and MKV.");
      return;
    }

    if (selected.size > MAX_FILE_SIZE) {
      setError("File exceeds the 500 MB upload limit.");
      return;
    }

    if (isPreviouslyEnhanced(selected.name)) {
      setError(
        "This filename indicates an enhanced output. Select your original source video to avoid accidental repeated enhancement."
      );
      return;
    }

    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = "";
    }

    if (enhancedPreviewRef.current) {
      URL.revokeObjectURL(enhancedPreviewRef.current);
      enhancedPreviewRef.current = "";
    }

    const url = URL.createObjectURL(selected);

    previewRef.current = url;

    setFile(selected);
    setPreview(url);
    setMetadata(null);
    setCompletedResolution(null);
    setJob(null);
    setEnhancedPreview("");
    setDownloadUrl("");

    // Permit selecting the same file again after removing it
    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }

  function handleMetadata(event) {
    const video = event.currentTarget;

    setMetadata({
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration
    });
  }

  function removeFile() {
    if (processing) return;

    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = "";
    }

    if (enhancedPreviewRef.current) {
      URL.revokeObjectURL(enhancedPreviewRef.current);
      enhancedPreviewRef.current = "";
    }

    setFile(null);
    setPreview("");
    setMetadata(null);
    setCompletedResolution(null);
    setJob(null);
    setEnhancedPreview("");
    setDownloadUrl("");
    setError("");

    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }

  function updateHistory(updatedJob, originalName) {
    setHistory(previous => {
      const entry = {
        ...updatedJob,
        originalName: originalName || updatedJob.originalName
      };

      const exists = previous.some(item => item.id === updatedJob.id);

      if (exists) {
        return previous.map(item =>
          item.id === updatedJob.id ? entry : item
        );
      }

      return [entry, ...previous];
    });
  }

  async function handleEnhancement() {
    if (!file) {
      fileRef.current?.click();
      return;
    }

    if (!metadata || !metadata.width || !metadata.height) {
      setError("Wait until the video preview has loaded its metadata.");
      return;
    }

    if (!backendOnline) {
      setError("Backend is offline. Start the VisionEnhance backend first.");
      return;
    }

    if (processing) return;

    setError("");
    setProcessing(true);
    setCompletedResolution(null);

    if (enhancedPreviewRef.current) {
      URL.revokeObjectURL(enhancedPreviewRef.current);
      enhancedPreviewRef.current = "";
    }

    setEnhancedPreview("");
    setDownloadUrl("");

    try {
      const formData = new FormData();
      formData.append("video", file);
      formData.append("scale", scale);

      const uploadResponse = await fetch(`${API}/api/videos/upload`, {
        method: "POST",
        body: formData
      });

      const uploadData = await uploadResponse.json();

      if (!uploadResponse.ok || !uploadData.success) {
        throw new Error(uploadData.message || "Video upload failed.");
      }

      let currentJob = uploadData.job;

      setJob(currentJob);
      updateHistory(currentJob, file.name);

      // Poll the actual backend job status
      while (true) {
        await new Promise(resolve => setTimeout(resolve, 1000));

        const statusResponse = await fetch(
          `${API}/api/videos/${currentJob.id}`
        );

        const statusData = await statusResponse.json();

        if (!statusResponse.ok || !statusData.success) {
          throw new Error(
            statusData.message || "Could not retrieve job status."
          );
        }

        currentJob = statusData.job;

        setJob(currentJob);
        updateHistory(currentJob, file.name);

        if (currentJob.status === "completed") break;

        if (currentJob.status === "failed") {
          throw new Error(currentJob.error || "AI enhancement failed.");
        }
      }

      // Download the completed backend output
      const resultUrl = `${API}/api/videos/${currentJob.id}/download`;
      const resultResponse = await fetch(resultUrl);

      if (!resultResponse.ok) {
        throw new Error("Enhanced video could not be downloaded.");
      }

      const blob = await resultResponse.blob();
      const objectUrl = URL.createObjectURL(blob);

      enhancedPreviewRef.current = objectUrl;

      setEnhancedPreview(objectUrl);
      setDownloadUrl(objectUrl);
      setJob(currentJob);

      // Calculate expected output dimensions from actual input metadata
      const actualScale = Number(currentJob.scale);

      setCompletedResolution({
        width: metadata.width * actualScale,
        height: metadata.height * actualScale
      });

    } catch (err) {
      setError(err.message || "An unexpected error occurred.");
    } finally {
      setProcessing(false);
    }
  }

  function downloadVideo() {
    if (!downloadUrl || !file) return;

    const link = document.createElement("a");

    link.href = downloadUrl;
    link.download =
      `${file.name.replace(/\.[^.]+$/, "")}_${job?.scale || scale}x_enhanced.mp4`;

    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const outputResolution = completedResolution
    ? `${completedResolution.width} × ${completedResolution.height}`
    : metadata
      ? `${metadata.width * Number(scale)} × ${metadata.height * Number(scale)}`
      : "Calculated after upload";

  const progress = job?.progress ?? 0;

  return (
    <div className="studio">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-symbol">
            <Clapperboard size={22} />
          </div>

          <div className="brand-copy">
            <h2>Vision<span>Enhance</span></h2>
            <p>VIDEO RESTORATION</p>
          </div>
        </div>

        <div className="nav-section">
          <span className="nav-heading">WORKSPACE</span>

          <button
            className={`nav-link ${activeTab === "Enhance" ? "selected" : ""}`}
            onClick={() => setActiveTab("Enhance")}
          >
            <SlidersHorizontal size={17} />
            <span>Enhancement</span>
            {activeTab === "Enhance" && <span className="nav-indicator" />}
          </button>

          <button
            className={`nav-link ${activeTab === "History" ? "selected" : ""}`}
            onClick={() => setActiveTab("History")}
          >
            <History size={17} />
            <span>Processing history</span>
          </button>

          <button
            className={`nav-link ${activeTab === "Library" ? "selected" : ""}`}
            onClick={() => setActiveTab("Library")}
          >
            <Layers size={17} />
            <span>Media library</span>
          </button>
        </div>

        <div className="sidebar-engine">
          <div className="engine-title">
            <Zap size={15} />
            PROCESSING ENGINE
          </div>

          <div className="engine-status">
            <span className={`status-dot ${backendOnline ? "online" : "offline"}`} />
            {backendOnline ? "Backend connected" : "Backend offline"}
          </div>

          <p>Local Real-ESRGAN engine</p>
        </div>

        <div className="sidebar-profile">
          <div className="profile-avatar">VE</div>
          <div className="profile-copy">
            <strong>Creator workspace</strong>
            <span>Local session</span>
          </div>
          <Settings2 size={17} />
        </div>

        <div className="sidebar-version">
          VISIONENHANCE STUDIO <span>v1.0</span>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Projects</span>
            <span className="slash">/</span>
            <strong>{activeTab}</strong>
          </div>

          <div className="topbar-right">
            <div className="connection-label">
              <span
                className={`status-dot ${
                  backendOnline && engineStatus?.aiEngine === "online"
                    ? "online"
                    : "offline"
                }`}
              />
              {!backendOnline
                ? "Connecting..."
                : engineStatus?.aiEngine === "online"
                  ? "AI engine online"
                  : "AI engine unavailable"}
            </div>

            <div className="topbar-divider" />
            <div className="profile-avatar top-avatar">VE</div>
          </div>
        </header>

        <div className="page-content">
          {activeTab === "Enhance" ? (
            <>
              <section className="page-intro">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-line" />
                    VIDEO PROCESSING / WORKSPACE 01
                  </div>

                  <h1>Restore your <span>footage.</span></h1>

                  <p>
                    Recover detail. Enhance resolution. Bring your original
                    video back to life.
                  </p>
                </div>

                <div className="intro-meta">
                  <Film size={17} />
                  <span>VIDEO RESTORATION STUDIO</span>
                </div>
              </section>

              <div className="section-title">
                <div>
                  <h2>Enhancement workspace</h2>
                  <p>Upload your source and process it with local AI.</p>
                </div>

                <div className="workflow">
                  <span className="workflow-active">01 SOURCE</span>
                  <span className="workflow-line" />
                  <span>02 PROCESS</span>
                  <span className="workflow-line" />
                  <span>03 EXPORT</span>
                </div>
              </div>

              <div className="editor-grid">
                <section className="workspace-panel source-panel">
                  <div className="panel-header">
                    <div>
                      <div className="panel-kicker">01 / INPUT</div>
                      <h3>Source footage</h3>
                      <p>Import the video you want to enhance.</p>
                    </div>

                    <span className="panel-number">01</span>
                  </div>

                  <input
                    ref={fileRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
                    hidden
                    onChange={event => handleFile(event.target.files?.[0])}
                  />

                  {!file ? (
                    <div
                      className={`upload-zone ${dragging ? "dragging" : ""}`}
                      onClick={() => fileRef.current?.click()}
                      onDragOver={event => {
                        event.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={event => {
                        event.preventDefault();
                        setDragging(false);
                        handleFile(event.dataTransfer.files?.[0]);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={event => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          fileRef.current?.click();
                        }
                      }}
                    >
                      <div className="upload-symbol">
                        <CloudUpload size={27} />
                      </div>

                      <h3>Import your footage</h3>

                      <p>
                        Drag and drop your video here, or <span>browse files</span>
                      </p>

                      <div className="format-list">
                        <span>MP4</span>
                        <span>MOV</span>
                        <span>WEBM</span>
                        <span>MKV</span>
                      </div>

                      <span className="upload-limit">
                        Maximum file size · 500 MB
                      </span>
                    </div>
                  ) : (
                    <div className="video-container">
                      <video
                        src={preview}
                        controls
                        onLoadedMetadata={handleMetadata}
                      />

                      <div className="video-file-row">
                        <div className="video-file-icon">
                          <FileVideo size={19} />
                        </div>

                        <div className="video-file-details">
                          <strong title={file.name}>{file.name}</strong>
                          <span>{formatSize(file.size)}</span>
                        </div>

                        <button
                          className="remove-button"
                          onClick={removeFile}
                          disabled={processing}
                          aria-label="Remove video"
                        >
                          <X size={17} />
                        </button>
                      </div>

                      <button
                        className="replace-button"
                        onClick={() => fileRef.current?.click()}
                        disabled={processing}
                      >
                        <Upload size={14} />
                        Replace footage
                      </button>
                    </div>
                  )}

                  {error && (
                    <div className="error-message">{error}</div>
                  )}

                  {file && metadata && (
                    <div className="metadata-grid">
                      <div>
                        <span>RESOLUTION</span>
                        <strong>
                          {metadata.width} × {metadata.height}
                        </strong>
                      </div>

                      <div>
                        <span>DURATION</span>
                        <strong>{formatDuration(metadata.duration)}</strong>
                      </div>

                      <div>
                        <span>FILE SIZE</span>
                        <strong>{formatSize(file.size)}</strong>
                      </div>
                    </div>
                  )}

                  <div className="source-footer">
                    <ShieldCheck size={15} />
                    <span>Video is processed locally on your machine.</span>
                  </div>
                </section>

                <section className="workspace-panel settings-panel">
                  <div className="panel-header">
                    <div>
                      <div className="panel-kicker">02 / CONFIGURATION</div>
                      <h3>AI engine settings</h3>
                      <p>Current active processing configuration.</p>
                    </div>

                    <span className="panel-number">02</span>
                  </div>

                  <div className="control-section">
                    <div className="control-heading">
                      <label>AI UPSCALING MODEL</label>
                      <span>ACTIVE MODEL</span>
                    </div>

                    <div className="resolution-result">
                      <span>MODEL</span>
                      <strong>Real-ESRGAN x4plus</strong>
                    </div>

                    <div style={{ marginTop: "18px" }}>
                      <div className="control-heading">
                        <label>OUTPUT UPSCALING</label>
                        <span>SELECT SCALE</span>
                      </div>

                      <div style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "10px",
                        marginTop: "12px"
                      }}>
                        {["2", "4"].map(option => (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              setScale(option);
                              setCompletedResolution(null);
                            }}
                            disabled={processing}
                            aria-pressed={scale === option}
                            style={{
                              padding: "14px",
                              borderRadius: "8px",
                              border: scale === option
                                ? "1px solid #d5ed83"
                                : "1px solid #41483d",
                              background: scale === option
                                ? "rgba(213,237,131,0.12)"
                                : "#252b24",
                              color: scale === option ? "#d5ed83" : "#cbd4bd",
                              cursor: processing ? "not-allowed" : "pointer",
                              fontWeight: 700,
                              fontSize: "14px"
                            }}
                          >
                            {option}×
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="resolution-result" style={{ marginTop: "15px" }}>
                      <span>OUTPUT RESOLUTION</span>
                      <strong>{outputResolution}</strong>
                    </div>
                  </div>

                  <div className="control-section">
                    <div className="control-heading">
                      <label>HARDWARE ACCELERATION</label>
                      <span>LOCAL GPU</span>
                    </div>

                    <div className="adjustment-row">
                      <div className="adjustment-icon">
                        <Activity size={17} />
                      </div>

                      <div className="adjustment-copy">
                        <strong>
                          {engineStatus?.acceleration === "CUDA"
                            ? "NVIDIA CUDA"
                            : "Hardware acceleration"}
                        </strong>
                        <span>
                          {engineStatus?.gpu || "Detecting local GPU..."}
                        </span>
                      </div>

                      <Check size={18} color="#a8c86f" />
                    </div>
                  </div>

                  <div className="settings-note">
                    <Sparkles size={15} />
                    <span>
                      Real AI enhancement is active. Additional restoration
                      controls are not yet implemented.
                    </span>
                  </div>
                </section>
              </div>

              <section className="workspace-panel output-panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">03 / DELIVERY</div>
                    <h3>Enhanced output</h3>
                    <p>
                      Monitor processing and preview your restored footage.
                    </p>
                  </div>

                  <span className="panel-number">03</span>
                </div>

                {processing || job ? (
                  <div className="output-workspace">
                    <div className="output-empty-icon">
                      {job?.status === "completed"
                        ? <Check size={22} />
                        : <Play size={22} />}
                    </div>

                    <h3>
                      {job?.status === "completed"
                        ? "Enhancement completed"
                        : job?.status === "failed"
                          ? "Enhancement failed"
                          : processing
                            ? "Enhancing your video..."
                            : "Ready to process"}
                    </h3>

                    <p>
                      {job?.status === "completed"
                        ? "Your enhanced video is ready."
                        : job?.status === "failed"
                          ? job.error || "Video processing failed."
                          : "Real-ESRGAN is processing your video frames."}
                    </p>

                    <div
                      style={{
                        width: "100%",
                        maxWidth: "440px",
                        marginTop: "18px"
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "10px",
                          color: "#cbd4bd",
                          marginBottom: "8px"
                        }}
                      >
                        <span>
                          {job?.status === "completed"
                            ? "Completed"
                            : "Processing progress"}
                        </span>

                        <strong>{progress}%</strong>
                      </div>

                      <div
                        style={{
                          width: "100%",
                          height: "8px",
                          borderRadius: "20px",
                          background: "#343c31",
                          overflow: "hidden"
                        }}
                      >
                        <div
                          style={{
                            width: `${progress}%`,
                            height: "100%",
                            background: "#d5ed83",
                            transition: "width .4s ease"
                          }}
                        />
                      </div>

                      <p style={{ marginTop: "9px" }}>
                        Frames: {job?.currentFrame ?? 0} / {job?.totalFrames || "Detecting"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="output-workspace">
                    <div className="output-empty-icon">
                      <Play size={22} />
                    </div>

                    <h3>Your output workspace is ready</h3>

                    <p>
                      Import a video and start AI enhancement to see the result here.
                    </p>

                    <div className="output-tags">
                      <span>MP4</span>
                      <span>H.264</span>
                      <span>{scale}× UPSCALE</span>
                      <span>REAL-ESRGAN</span>
                    </div>
                  </div>
                )}

                {enhancedPreview && (
                  <div className="comparison-section">
                    <h3 className="comparison-title">
                      Before / After Comparison
                    </h3>

                    <div className="comparison-grid">
                      <div className="comparison-card">
                        <div className="comparison-heading">
                          <strong>ORIGINAL</strong>
                          <span>SOURCE VIDEO</span>
                        </div>

                        <video
                          src={preview}
                          controls
                          preload="metadata"
                        />
                      </div>

                      <div className="comparison-card enhanced-card">
                        <div className="comparison-heading">
                          <strong>ENHANCED</strong>
                          <span>REAL-ESRGAN · {job?.scale || scale}×</span>
                        </div>

                        <video
                          src={enhancedPreview}
                          controls
                          preload="metadata"
                        />
                      </div>
                    </div>

                    <p className="comparison-caption">
                      Compare your original footage with the AI-enhanced
                      result. Each video has independent playback controls.
                    </p>
                  </div>
                )}

                <div className="output-bottom">
                  <div className="output-info">
                    <span className="output-info-label">
                      OUTPUT RESOLUTION
                    </span>

                    <strong>{outputResolution}</strong>

                    <span>
                      Real-ESRGAN · {job?.scale || scale}× · MP4
                    </span>
                  </div>

                  {enhancedPreview ? (
                    <button
                      className="process-button"
                      onClick={downloadVideo}
                    >
                      <ArrowDownToLine size={17} />
                      Download enhanced video
                    </button>
                  ) : (
                    <button
                      className="process-button"
                      onClick={handleEnhancement}
                      disabled={
                        processing ||
                        !backendOnline ||
                        !file ||
                        !metadata
                      }
                      style={{
                        opacity:
                          processing || !backendOnline || !file || !metadata
                            ? 0.6
                            : 1,
                        cursor:
                          processing || !backendOnline || !file || !metadata
                            ? "not-allowed"
                            : "pointer"
                      }}
                    >
                      <Sparkles size={17} />

                      {processing
                        ? "Processing..."
                        : !backendOnline
                          ? "Backend offline"
                          : !file
                            ? "Select video"
                            : !metadata
                              ? "Loading video..."
                              : "Process video"}

                      <ArrowRight size={17} />
                    </button>
                  )}
                </div>
              </section>

              <footer className="app-footer">
                <span>VISIONENHANCE STUDIO</span>
                <span>VIDEO RESTORATION WORKSPACE</span>
                <span>LOCAL DEVELOPMENT BUILD</span>
              </footer>
            </>
          ) : (
            <section className="secondary-page">
              <div className="eyebrow">
                <span className="eyebrow-line" />
                WORKSPACE / {activeTab.toUpperCase()}
              </div>

              <h1>
                {activeTab === "History"
                  ? "Processing history."
                  : "Your media library."}
              </h1>

              <p>
                {activeTab === "History"
                  ? "Your saved video enhancement jobs."
                  : "Your imported and enhanced media."}
              </p>

              {activeTab === "History" && history.length > 0 ? (
                <div
                  style={{
                    marginTop: "25px",
                    display: "grid",
                    gap: "12px"
                  }}
                >
                  {history.map(item => (
                    <div
                      key={item.id}
                      className="workspace-panel"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "15px",
                        flexWrap: "wrap"
                      }}
                    >
                      <div>
                        <strong>{item.originalName}</strong>

                        <p style={{ color: "#9ba396", fontSize: "10px" }}>
                          {item.status} · {item.progress}% · {item.scale}×
                        </p>
                      </div>

                      <span className="panel-number">
                        {item.status.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="secondary-empty">
                  {activeTab === "History"
                    ? <History size={30} />
                    : <Layers size={30} />}

                  <h3>No records yet</h3>

                  <p>
                    {activeTab === "History"
                      ? "Your processing jobs will appear here."
                      : "Your media library is ready for your first video."}
                  </p>

                  <button onClick={() => setActiveTab("Enhance")}>
                    Go to enhancement workspace
                    <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
