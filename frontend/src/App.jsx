import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import "./App.css";
import ComparisonSection from "./components/ComparisonSection";
import Hero from "./components/Hero";
import Navbar from "./components/Navbar";
import ToastContainer from "./components/ToastContainer";
import UploadWorkspace from "./components/UploadWorkspace";
import {
  ALLOWED_EXTENSIONS,
  API_BASE,
  MAX_FILE_SIZE,
  isPreviouslyEnhanced,
  scrollToSection,
} from "./utils/formatters";
import {
  DEFAULT_ENHANCEMENT_SETTINGS,
  estimateSettingsFromVideo,
} from "./utils/enhancementSettings";

const HistoryLibrarySection = lazy(() =>
  import("./components/HistoryLibrarySection")
);
const EngineShowcase = lazy(() => import("./components/EngineShowcase"));

const CURRENT_YEAR = new Date().getFullYear();

export default function App() {
  const fileRef = useRef(null);
  const previewVideoRef = useRef(null);
  const objectUrlsRef = useRef(new Set());
  const activePollAbortRef = useRef(null);

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [metadata, setMetadata] = useState(null);
  const [scale, setScale] = useState("4");
  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_ENHANCEMENT_SETTINGS,
  }));
  const [livePreviewEnabled, setLivePreviewEnabled] = useState(true);
  const [estimating, setEstimating] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  const [backendOnline, setBackendOnline] = useState(false);
  const [engineStatus, setEngineStatus] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [job, setJob] = useState(null);
  const [history, setHistory] = useState([]);

  const [comparisonState, setComparisonState] = useState(null);
  const [archiveTab, setArchiveTab] = useState("history");
  const [sessionSources, setSessionSources] = useState([]);
  const [jobOriginals, setJobOriginals] = useState({});
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((type, title, description = "") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const registerUrl = useCallback((url) => {
    objectUrlsRef.current.add(url);
    return url;
  }, []);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      if (activePollAbortRef.current) {
        activePollAbortRef.current.abort();
      }
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  // Poll backend health & capabilities
  useEffect(() => {
    let active = true;

    async function checkBackend() {
      try {
        const res = await fetch(`${API_BASE}/api/status`);
        if (!res.ok) throw new Error("Backend unavailable");
        const data = await res.json();
        if (active) {
          setBackendOnline(true);
          setEngineStatus(data);
        }
      } catch {
        if (active) {
          setBackendOnline(false);
          setEngineStatus(null);
        }
      }
    }

    checkBackend();
    const timer = setInterval(checkBackend, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Load and refresh persistent backend job history
  useEffect(() => {
    if (!backendOnline) return undefined;
    let active = true;

    async function loadHistory() {
      try {
        const res = await fetch(`${API_BASE}/api/videos`);
        if (!res.ok) return;
        const data = await res.json();
        if (active && data.success) {
          setHistory(data.jobs || []);
        }
      } catch (err) {
        console.error("Failed to fetch processing history:", err);
      }
    }

    loadHistory();
    const timer = setInterval(loadHistory, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [backendOnline]);

  const handleFileSelect = useCallback(
    (selected) => {
      if (!selected) return;
      setError("");

      const extension = selected.name.split(".").pop()?.toLowerCase() || "";
      if (!ALLOWED_EXTENSIONS.includes(extension)) {
        const msg = "Supported formats: MP4, MOV, WEBM, and MKV.";
        setError(msg);
        addToast("error", "Unsupported video format", msg);
        return;
      }

      if (selected.size > MAX_FILE_SIZE) {
        const msg = "File exceeds the 500 MB upload limit.";
        setError(msg);
        addToast("error", "File too large", msg);
        return;
      }

      if (isPreviouslyEnhanced(selected.name)) {
        const msg =
          "This filename indicates an already enhanced output. Select your original source video instead.";
        setError(msg);
        addToast("error", "Already enhanced file", msg);
        return;
      }

      const existing = sessionSources.find(
        (item) => item.name === selected.name && item.size === selected.size
      );
      const url = existing
        ? existing.previewUrl
        : registerUrl(URL.createObjectURL(selected));

      setFile(selected);
      setPreview(url);
      setMetadata(null);
      setJob(null);
      setComparisonState(null);

      if (!existing) {
        setSessionSources((prev) => [
          {
            key: `src-${Date.now()}-${selected.name}`,
            name: selected.name,
            size: selected.size,
            file: selected,
            previewUrl: url,
            kindLabel: "SOURCE",
            subtitle: "Imported local clip",
          },
          ...prev,
        ]);
      }

      if (fileRef.current) {
        fileRef.current.value = "";
      }
    },
    [addToast, registerUrl, sessionSources]
  );

  const handleMetadata = useCallback((event) => {
    const video = event.currentTarget;
    setMetadata({
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
    });
  }, []);

  const handleRemoveFile = useCallback(() => {
    if (processing) return;
    setFile(null);
    setPreview("");
    setMetadata(null);
    setJob(null);
    setError("");
    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }, [processing]);

  const handleResetSettings = useCallback(() => {
    if (processing) return;
    setSettings({ ...DEFAULT_ENHANCEMENT_SETTINGS });
    addToast("info", "Parameters Reset", "Restored default enhancement values.");
  }, [addToast, processing]);

  const handleEstimateSettings = useCallback(() => {
    if (processing || !file || !metadata) return;
    setEstimating(true);
    try {
      const result = estimateSettingsFromVideo(
        previewVideoRef.current,
        metadata,
        file,
        settings
      );
      setSettings(result.settings);
      addToast("success", "Parameters Estimated", result.summary);
    } finally {
      setEstimating(false);
    }
  }, [addToast, file, metadata, processing, settings]);

  const upsertHistory = useCallback((updatedJob) => {
    setHistory((prev) => {
      const exists = prev.some((item) => item.id === updatedJob.id);
      if (exists) {
        return prev.map((item) =>
          item.id === updatedJob.id ? updatedJob : item
        );
      }
      return [updatedJob, ...prev];
    });
  }, []);

  const handleCancelJob = useCallback(
    async (jobId) => {
      if (!jobId) return;
      try {
        const res = await fetch(`${API_BASE}/api/videos/${jobId}/cancel`, {
          method: "POST",
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || "Could not cancel job.");
        }
        if (data.job) {
          upsertHistory(data.job);
          setJob((current) => (current?.id === jobId ? data.job : current));
        }
        if (activePollAbortRef.current) {
          activePollAbortRef.current.abort();
        }
        setProcessing(false);
        addToast("info", "Job Cancelled", "Processing was safely stopped.");
      } catch (err) {
        addToast("error", "Cancellation Failed", err.message);
      }
    },
    [addToast, upsertHistory]
  );

  async function handleEnhancement() {
    if (!file) {
      fileRef.current?.click();
      return;
    }

    if (!metadata || !metadata.width || !metadata.height) {
      setError("Wait until the video preview finishes loading metadata.");
      return;
    }

    if (!backendOnline) {
      const msg = "Backend is offline. Start the VisionEnhance backend first.";
      setError(msg);
      addToast("error", "Backend offline", msg);
      return;
    }

    if (processing) return;

    const settingsSnapshot = JSON.stringify(settings);
    const duplicate = history.find(
      (item) =>
        ["uploaded", "queued", "processing"].includes(item.status) &&
        item.originalName === file.name &&
        item.fileSize === file.size &&
        String(item.scale) === scale &&
        JSON.stringify(item.settings || DEFAULT_ENHANCEMENT_SETTINGS) ===
          settingsSnapshot
    );
    if (duplicate) {
      const msg =
        "This video is already queued or processing with the exact same settings.";
      setError(msg);
      addToast("error", "Duplicate Submission", msg);
      return;
    }

    setError("");
    setProcessing(true);
    setComparisonState(null);

    const activeSourcePreview = preview;
    const activeFileName = file.name;
    const activeWidth = metadata.width;
    const activeHeight = metadata.height;

    const controller = new AbortController();
    activePollAbortRef.current = controller;

    try {
      const formData = new FormData();
      formData.append("video", file);
      formData.append("scale", scale);
      formData.append("settings", settingsSnapshot);

      const uploadRes = await fetch(`${API_BASE}/api/videos/upload`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData.success) {
        throw new Error(uploadData.message || "Video upload failed.");
      }

      let currentJob = uploadData.job;
      setJob(currentJob);
      upsertHistory(currentJob);
      setJobOriginals((prev) => ({
        ...prev,
        [currentJob.id]: activeSourcePreview,
      }));

      addToast(
        "info",
        currentJob.status === "queued"
          ? `${scale}× Enhancement Queued`
          : `${scale}× Enhancement Started`,
        `Processing ${activeFileName} with Real-ESRGAN x4plus.`
      );

      while (!controller.signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (controller.signal.aborted) break;

        const statusRes = await fetch(
          `${API_BASE}/api/videos/${currentJob.id}`,
          { signal: controller.signal }
        );
        const statusData = await statusRes.json();

        if (!statusRes.ok || !statusData.success) {
          throw new Error(
            statusData.message || "Could not retrieve job status."
          );
        }

        currentJob = statusData.job;
        setJob(currentJob);
        upsertHistory(currentJob);

        if (currentJob.status === "completed") break;
        if (currentJob.status === "cancelled") {
          return;
        }
        if (currentJob.status === "failed") {
          throw new Error(currentJob.error || "AI enhancement failed.");
        }
      }

      if (controller.signal.aborted) return;

      const actualScale = Number(currentJob.scale);
      const streamUrl = `${API_BASE}${currentJob.streamUrl || `/api/videos/${currentJob.id}/stream`}`;
      const downloadUrl = `${API_BASE}${currentJob.downloadUrl || `/api/videos/${currentJob.id}/download`}`;

      setComparisonState({
        jobId: currentJob.id,
        originalPreview: activeSourcePreview,
        enhancedPreview: streamUrl,
        downloadUrl,
        fileName: activeFileName,
        scale: actualScale,
        settings: currentJob.settings || settings,
        resolution: `${activeWidth * actualScale} × ${activeHeight * actualScale}`,
      });

      addToast(
        "success",
        "Enhancement Completed",
        `${activeFileName} upscaled to ${activeWidth * actualScale}×${activeHeight * actualScale}.`
      );

      setTimeout(() => scrollToSection("preview"), 150);
    } catch (err) {
      if (err.name === "AbortError") return;
      const msg = err.message || "An unexpected error occurred.";
      setError(msg);
      addToast("error", "Processing Failed", msg);
    } finally {
      if (activePollAbortRef.current === controller) {
        activePollAbortRef.current = null;
      }
      setProcessing(false);
    }
  }

  function triggerDownload(url, downloadName) {
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const handleDownloadCurrent = useCallback(() => {
    if (!comparisonState?.downloadUrl) return;
    const baseName = comparisonState.fileName.replace(/\.[^.]+$/, "");
    const outName = `${baseName}_${comparisonState.scale}x_enhanced.mp4`;
    triggerDownload(comparisonState.downloadUrl, outName);
    addToast("success", "Download Started", outName);
  }, [addToast, comparisonState]);

  const handleDownloadJob = useCallback(
    (item) => {
      const baseName = item.originalName.replace(/\.[^.]+$/, "");
      const outName = `${baseName}_${item.scale}x_enhanced.mp4`;
      const url = `${API_BASE}/api/videos/${item.id}/download`;
      triggerDownload(url, outName);
      addToast("success", "Download Started", outName);
    },
    [addToast]
  );

  const handlePreviewJob = useCallback(
    (item) => {
      const streamUrl = `${API_BASE}${item.streamUrl || `/api/videos/${item.id}/stream`}`;
      const downloadUrl = `${API_BASE}${item.downloadUrl || `/api/videos/${item.id}/download`}`;
      const resLabel =
        item.metadata?.width && item.metadata?.height
          ? `${item.metadata.width * item.scale} × ${item.metadata.height * item.scale}`
          : `${item.scale}× Upscaled`;

      setComparisonState({
        jobId: item.id,
        originalPreview: jobOriginals[item.id] || "",
        enhancedPreview: streamUrl,
        downloadUrl,
        fileName: item.originalName,
        scale: item.scale,
        settings: item.settings || null,
        resolution: resLabel,
      });
      setTimeout(() => scrollToSection("preview"), 100);
    },
    [jobOriginals]
  );

  const handleSelectLibrarySource = useCallback(
    (selectedFile) => {
      if (!selectedFile || processing) return;
      handleFileSelect(selectedFile);
      scrollToSection("upload");
    },
    [handleFileSelect, processing]
  );

  const outputResolution = metadata
    ? `${metadata.width * Number(scale)} × ${metadata.height * Number(scale)}`
    : "Calculated on upload";

  const libraryItems = useMemo(() => {
    const enhancedAssets = history
      .filter((item) => item.status === "completed" && item.hasOutput !== false)
      .map((item) => ({
        key: `enh-${item.id}`,
        name: item.originalName,
        previewUrl: `${API_BASE}${item.streamUrl || `/api/videos/${item.id}/stream`}`,
        kindLabel: `${item.scale}× AI`,
        subtitle: `Completed · ${item.totalFrames || "?"} frames`,
        job: item,
      }));
    return [...sessionSources, ...enhancedAssets];
  }, [history, sessionSources]);

  const completedCount = useMemo(
    () => history.filter((item) => item.status === "completed").length,
    [history]
  );

  return (
    <div className="sv-app">
      <Navbar
        backendOnline={backendOnline}
        engineStatus={engineStatus}
        hasComparison={Boolean(comparisonState?.enhancedPreview)}
        onSelectLibraryTab={() => setArchiveTab("library")}
      />

      <Hero engineStatus={engineStatus} />

      <main className="sv-container sv-main">
        <UploadWorkspace
          fileRef={fileRef}
          previewVideoRef={previewVideoRef}
          file={file}
          preview={preview}
          metadata={metadata}
          scale={scale}
          onScaleChange={setScale}
          settings={settings}
          onSettingsChange={setSettings}
          onResetSettings={handleResetSettings}
          onEstimateSettings={handleEstimateSettings}
          livePreviewEnabled={livePreviewEnabled}
          onToggleLivePreview={() => setLivePreviewEnabled((prev) => !prev)}
          estimating={estimating}
          dragging={dragging}
          onDraggingChange={setDragging}
          onFileSelect={handleFileSelect}
          onMetadata={handleMetadata}
          onRemoveFile={handleRemoveFile}
          onProcess={handleEnhancement}
          onCancelJob={handleCancelJob}
          processing={processing}
          backendOnline={backendOnline}
          engineStatus={engineStatus}
          job={job}
          error={error}
          outputResolution={outputResolution}
        />

        <ComparisonSection
          originalPreview={comparisonState?.originalPreview}
          enhancedPreview={comparisonState?.enhancedPreview}
          enhancedLabel={comparisonState?.fileName || "Enhanced Output"}
          outputResolution={comparisonState?.resolution || outputResolution}
          scale={comparisonState?.scale || scale}
          settings={comparisonState?.settings}
          onDownload={handleDownloadCurrent}
        />

        <Suspense
          fallback={
            <div className="sv-card sv-panel" style={{ textAlign: "center" }}>
              Loading workspace archive...
            </div>
          }
        >
          <HistoryLibrarySection
            activeTab={archiveTab}
            onTabChange={setArchiveTab}
            history={history}
            libraryItems={libraryItems}
            backendOnline={backendOnline}
            onPreviewJob={handlePreviewJob}
            onDownloadJob={handleDownloadJob}
            onCancelJob={handleCancelJob}
            onSelectLibrarySource={handleSelectLibrarySource}
          />

          <EngineShowcase
            engineStatus={engineStatus}
            completedCount={completedCount}
          />
        </Suspense>
      </main>

      <footer className="sv-footer">
        <div className="sv-container">
          <p style={{ margin: 0 }}>
            &copy; {CURRENT_YEAR} VisionEnhance AI — Local Real-ESRGAN x4plus
            &amp; NVIDIA CUDA Video Restoration Studio.
          </p>
        </div>
      </footer>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
