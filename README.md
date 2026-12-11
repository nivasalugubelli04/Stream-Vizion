# VisionEnhance AI

Local AI-powered video upscaling and restoration platform built with React, Node.js/Express, Python, Real-ESRGAN x4plus, FFmpeg, and NVIDIA CUDA.

## Architecture

- **`frontend/`** — React + Vite interface (`http://localhost:5173`) featuring drag-and-drop upload, metadata detection, `2×` / `4×` Real-ESRGAN selection, live job progress & cancellation, HTTP Range-streamed side-by-side comparison, persistent history, and media library.
- **`backend/`** — Express 5 REST API (`http://localhost:5000`) with controlled job queue (`MAX_CONCURRENT_JOBS`), FFmpeg/OpenCV upload probing, HTTP Range video streaming (`/stream`), attachment downloads (`/download`), safe path validation, and graceful shutdown.
- **`ai-engine/`** — Python Real-ESRGAN x4plus (`RRDBNet`) video pipeline (`src/video_engine.py`) with lazy model loading, automatic CUDA OOM tile fallback & CPU fallback, FFmpeg frame/audio muxing, and ISO-BMFF `moov` atom + decode verification.

## Prerequisites

- **Node.js** 18+ (tested with v22)
- **Python** 3.11+ with an NVIDIA CUDA GPU (falls back to CPU when CUDA is unavailable unless `AI_DEVICE=cuda`)
- **FFmpeg** on `PATH` (or `imageio-ffmpeg` in the Python virtual environment)
- **Model weights**: `ai-engine/Real-ESRGAN/weights/RealESRGAN_x4plus.pth`

## Development Setup

### 1. AI Engine (`ai-engine/`)
```powershell
cd ai-engine
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
pip install -r Real-ESRGAN/requirements.txt imageio-ffmpeg
pip install -e Real-ESRGAN --no-deps
```

### 2. Backend (`backend/`)
Copy `backend/.env.example` to `backend/.env` as needed, then install and run:
```powershell
cd backend
npm install
npm start
```

### 3. Frontend (`frontend/`)
Copy `frontend/.env.example` to `frontend/.env` as needed, then install and run:
```powershell
cd frontend
npm install
npm run dev
```

## Production Deployment

1. **Build Frontend**:
   ```powershell
   cd frontend
   # Set VITE_API_URL to your deployed backend origin before building
   npm run build
   ```
   Serve `frontend/dist/` behind Nginx, Caddy, Vercel, or another static host.

2. **Run Backend in Production**:
   ```powershell
   cd backend
   $env:NODE_ENV="production"
   $env:PORT="5000"
   $env:CORS_ORIGIN="https://your-frontend-domain.com"
   $env:MAX_CONCURRENT_JOBS="1"
   $env:AI_DEVICE="auto"
   node server.js
   ```

3. **Health & Capability Endpoints**:
   - `GET /` — Backend heartbeat & uptime.
   - `GET /health` & `GET /api/status` — Reports real FFmpeg availability, model weights presence, queue depth, and CUDA vs CPU fallback status.
   - `POST /api/videos/upload` — Validates & probes video (`mp4`, `mov`, `webm`, `mkv`), prevents duplicate active submissions, and queues enhancement.
   - `POST /api/videos/:jobId/cancel` — Safely cancels queued or active jobs and cleans temporary artifacts.
   - `GET /api/videos/:jobId/stream` — HTTP `206` Range-enabled MP4 playback.
   - `GET /api/videos/:jobId/download` — MP4 attachment download.
