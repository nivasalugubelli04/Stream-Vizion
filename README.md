# VisionEnhance AI

Local AI-powered video upscaling and restoration studio built with React, Express, and Real-ESRGAN.

## Architecture

- **`frontend/`** — React + Vite web workspace (`http://localhost:5173`) for uploading videos, selecting `2x` / `4x` upscaling, monitoring frame-by-frame progress, comparing original vs. enhanced output, and viewing processing history.
- **`backend/`** — Express API (`http://localhost:5000`) handling video uploads (`multer`), job persistence (`backend/data/jobs.json`), system capability checks (`/api/status`), and spawning the Python AI engine.
- **`ai-engine/`** — Python + CUDA Real-ESRGAN (`RealESRGAN_x4plus`) video processing pipeline (`src/video_engine.py`) with FFmpeg/OpenCV frame extraction and H.264 MP4 reconstruction.

## Prerequisites

- **Node.js** 18+ (tested with v22)
- **Python** 3.11+ with an NVIDIA CUDA-capable GPU
- **FFmpeg** on `PATH` (or `imageio-ffmpeg` in the Python environment)
- **Model weights**: download `RealESRGAN_x4plus.pth` into `ai-engine/Real-ESRGAN/weights/RealESRGAN_x4plus.pth`

## Setup & Run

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
```powershell
cd backend
npm install
node server.js
```

### 3. Frontend (`frontend/`)
```powershell
cd frontend
npm install
npm run dev
```
