import argparse
import gc
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
import types
import uuid
from fractions import Fraction
from pathlib import Path

import cv2
import numpy as np


BASE_DIR = Path(__file__).resolve().parent.parent
REALESRGAN_DIR = BASE_DIR / "Real-ESRGAN"
MODEL_PATH = REALESRGAN_DIR / "weights" / "RealESRGAN_x4plus.pth"

ENHANCEMENT_MODELS = {
    "realesrgan-x4plus": "Real-ESRGAN x4plus — Fine-Tune/Enhance",
    "realesrgan-x4plus-detail": "Real-ESRGAN x4plus — Recover High Detail",
    "realesrgan-x4plus-restoration": "Real-ESRGAN x4plus — Compressed Restoration",
    "realesrgan-x4plus-cinema": "Real-ESRGAN x4plus — Clean Cinema",
}

DEFAULT_SETTINGS = {
    "model": "realesrgan-x4plus",
    "saturation": 0,
    "hue": 0,
    "sharpen": 20,
    "unsharpen": 0,
    "revertCompression": 35,
    "recoverDetails": 55,
    "reduceNoise": 15,
    "dehalo": 20,
    "antiAliasDeblur": 30,
    "addNoise": 0,
}

SLIDER_BOUNDS = {
    "saturation": (-100, 100),
    "hue": (-180, 180),
    "sharpen": (0, 100),
    "unsharpen": (0, 100),
    "revertCompression": (0, 100),
    "recoverDetails": (0, 100),
    "reduceNoise": (0, 100),
    "dehalo": (0, 100),
    "antiAliasDeblur": (0, 100),
    "addNoise": (0, 100),
}

_AI_DEPS = None


def load_ai_dependencies():
    global _AI_DEPS
    if _AI_DEPS is not None:
        return _AI_DEPS

    import torch
    import torchvision.transforms.functional as tv_functional

    # basicsr 1.4.2 imports torchvision.transforms.functional_tensor, which was removed in newer torchvision
    if "torchvision.transforms.functional_tensor" not in sys.modules:
        shim = types.ModuleType("torchvision.transforms.functional_tensor")
        shim.rgb_to_grayscale = tv_functional.rgb_to_grayscale
        sys.modules["torchvision.transforms.functional_tensor"] = shim

    if str(REALESRGAN_DIR) not in sys.path:
        sys.path.insert(0, str(REALESRGAN_DIR))

    from basicsr.archs.rrdbnet_arch import RRDBNet
    from realesrgan import RealESRGANer

    _AI_DEPS = (torch, RRDBNet, RealESRGANer)
    return _AI_DEPS


def resolve_ffmpeg():
    env_path = os.environ.get("FFMPEG_PATH")
    if env_path and Path(env_path).is_file():
        return env_path

    which_path = shutil.which("ffmpeg")
    if which_path:
        return which_path

    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def resolve_ffprobe():
    env_path = os.environ.get("FFPROBE_PATH")
    if env_path and Path(env_path).is_file():
        return env_path

    return shutil.which("ffprobe")


FFMPEG = resolve_ffmpeg()
FFPROBE = resolve_ffprobe()


def run_command(command, allow_nonzero=False):
    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    if result.returncode != 0 and not allow_nonzero:
        raise RuntimeError(result.stderr[-5000:] or f"Command failed with code {result.returncode}")

    return result


def parse_fps_string(fps_str):
    if not fps_str or fps_str in ("0/0", "N/A"):
        return None
    try:
        val = float(Fraction(str(fps_str)))
        if 1.0 <= val <= 240.0:
            return val
    except Exception:
        pass
    return None


def has_moov_atom(mp4_path):
    """Walk top-level ISO BMFF boxes to verify ftyp and moov atoms exist."""
    found_ftyp = False
    found_moov = False
    file_size = mp4_path.stat().st_size

    with open(mp4_path, "rb") as fh:
        offset = 0
        while offset + 8 <= file_size:
            fh.seek(offset)
            header = fh.read(8)
            if len(header) < 8:
                break
            box_size, box_type = struct.unpack(">I4s", header)
            box_name = box_type.decode("ascii", errors="replace")

            if box_size == 1:
                ext = fh.read(8)
                if len(ext) < 8:
                    break
                box_size = struct.unpack(">Q", ext)[0]
            elif box_size == 0:
                box_size = file_size - offset

            if box_size < 8:
                break

            if box_name == "ftyp":
                found_ftyp = True
            elif box_name == "moov":
                found_moov = True

            if found_ftyp and found_moov:
                return True

            offset += box_size

    return found_ftyp and found_moov


def probe_with_ffmpeg(input_path):
    if not FFMPEG:
        return {}

    result = run_command(
        [FFMPEG, "-hide_banner", "-i", str(input_path)],
        allow_nonzero=True,
    )
    text = result.stderr or ""

    duration = 0.0
    dur_match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if dur_match:
        h, m, s = dur_match.groups()
        duration = int(h) * 3600 + int(m) * 60 + float(s)

    video_match = re.search(
        r"Stream\s+#\d+:\d+[^\n]*?Video:\s*([^\s(,]+).*?,\s*(\d+)x(\d+)",
        text,
    )
    fps_match = re.search(r"(\d+(?:\.\d+)?)\s+fps", text)
    audio_match = re.search(
        r"Stream\s+#\d+:\d+[^\n]*?Audio:\s*([^\s(,]+)",
        text,
    )

    return {
        "duration": duration,
        "videoCodec": video_match.group(1) if video_match else None,
        "width": int(video_match.group(2)) if video_match else 0,
        "height": int(video_match.group(3)) if video_match else 0,
        "fpsValue": float(fps_match.group(1)) if fps_match else None,
        "hasAudio": bool(audio_match),
        "audioCodec": audio_match.group(1) if audio_match else None,
    }


def get_video_info(input_path):
    input_path = Path(input_path).resolve()
    if not input_path.is_file() or input_path.stat().st_size == 0:
        raise RuntimeError(f"Video file is missing or empty: {input_path.name}")

    info = {
        "width": 0,
        "height": 0,
        "fps": "30",
        "fpsValue": 30.0,
        "duration": 0.0,
        "videoCodec": "unknown",
        "hasAudio": False,
        "audioCodec": None,
        "frameCount": 0,
    }

    if FFPROBE:
        result = run_command([
            FFPROBE,
            "-v", "error",
            "-show_entries",
            "stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,nb_frames",
            "-show_entries", "format=duration",
            "-of", "json",
            str(input_path),
        ])

        data = json.loads(result.stdout)
        streams = data.get("streams") or []
        video_streams = [s for s in streams if s.get("codec_type") == "video"]
        audio_streams = [s for s in streams if s.get("codec_type") == "audio"]

        if not video_streams:
            raise RuntimeError(f"No video stream found in: {input_path.name}")

        vs = video_streams[0]
        raw_fps = vs.get("avg_frame_rate", "0/0")
        fps_val = parse_fps_string(raw_fps)
        if fps_val is None:
            raw_fps = vs.get("r_frame_rate", "30/1")
            fps_val = parse_fps_string(raw_fps) or 30.0
            raw_fps = f"{fps_val:.6g}"

        info["width"] = int(vs.get("width") or 0)
        info["height"] = int(vs.get("height") or 0)
        info["fps"] = raw_fps
        info["fpsValue"] = fps_val
        info["duration"] = float(data.get("format", {}).get("duration") or 0.0)
        info["videoCodec"] = vs.get("codec_name") or "unknown"
        info["frameCount"] = int(vs.get("nb_frames") or 0)

        if audio_streams:
            info["hasAudio"] = True
            info["audioCodec"] = audio_streams[0].get("codec_name") or "unknown"
    else:
        ff_info = probe_with_ffmpeg(input_path)
        info["width"] = ff_info.get("width") or 0
        info["height"] = ff_info.get("height") or 0
        info["duration"] = ff_info.get("duration") or 0.0
        info["videoCodec"] = ff_info.get("videoCodec") or "unknown"
        info["hasAudio"] = bool(ff_info.get("hasAudio"))
        info["audioCodec"] = ff_info.get("audioCodec")
        if ff_info.get("fpsValue") and 1.0 <= ff_info["fpsValue"] <= 240.0:
            info["fpsValue"] = ff_info["fpsValue"]
            info["fps"] = f"{ff_info['fpsValue']:.6g}"

    # Verify video decodability & fallback metadata via OpenCV
    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise RuntimeError(f"Corrupted or unsupported video file: {input_path.name}")

    try:
        cv_width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        cv_height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        cv_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        cv_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

        ok, first_frame = cap.read()
        if not ok or first_frame is None:
            raise RuntimeError(f"Video contains no decodable frames: {input_path.name}")

        if info["width"] <= 0:
            info["width"] = cv_width
        if info["height"] <= 0:
            info["height"] = cv_height
        if info["frameCount"] <= 0 and cv_frames > 0:
            info["frameCount"] = cv_frames
        if (info["fpsValue"] <= 0 or info["fpsValue"] > 240.0) and 1.0 <= cv_fps <= 240.0:
            info["fpsValue"] = cv_fps
            info["fps"] = f"{cv_fps:.6g}"
        if info["duration"] <= 0 and info["frameCount"] > 0 and info["fpsValue"] > 0:
            info["duration"] = info["frameCount"] / info["fpsValue"]
    finally:
        cap.release()

    if info["width"] <= 0 or info["height"] <= 0:
        raise RuntimeError(f"Invalid video dimensions in: {input_path.name}")

    return info


def count_frames(frame_dir):
    return len(list(frame_dir.glob("frame_*.png")))


def create_upscaler(tile_size, device="auto"):
    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model weights not found: {MODEL_PATH}")

    torch, RRDBNet, RealESRGANer = load_ai_dependencies()

    use_cuda = torch.cuda.is_available() and device != "cpu"
    if device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA GPU requested but not available.")

    model = RRDBNet(
        num_in_ch=3,
        num_out_ch=3,
        num_feat=64,
        num_block=23,
        num_grow_ch=32,
        scale=4,
    )

    upsampler = RealESRGANer(
        scale=4,
        model_path=str(MODEL_PATH),
        model=model,
        tile=tile_size,
        tile_pad=10,
        pre_pad=0,
        half=use_cuda,
        gpu_id=0 if use_cuda else None,
    )

    device_label = (
        f"CUDA ({torch.cuda.get_device_name(0)})"
        if use_cuda
        else "CPU (fallback)"
    )
    return upsampler, use_cuda, device_label


def is_oom_error(exc):
    msg = str(exc).lower()
    return "out of memory" in msg or "cuda error: out of memory" in msg


def clamp_slider(value, default=0, min_val=0, max_val=100):
    try:
        num = int(round(float(value)))
        return max(min_val, min(max_val, num))
    except Exception:
        return default


def normalize_settings(raw=None):
    src = raw or {}
    model_id = str(src.get("model") or DEFAULT_SETTINGS["model"]).strip()
    if model_id not in ENHANCEMENT_MODELS:
        model_id = DEFAULT_SETTINGS["model"]

    normalized = {"model": model_id}
    for key, (min_val, max_val) in SLIDER_BOUNDS.items():
        normalized[key] = clamp_slider(
            src.get(key), DEFAULT_SETTINGS[key], min_val, max_val
        )
    return normalized


def preprocess_frame(frame, settings):
    """Apply compression artifact cleanup, denoising, and halo suppression before AI upscaling."""
    out = frame
    model_id = settings["model"]

    # Effective strengths biased gently by chosen model profile
    revert_s = settings["revertCompression"] / 100.0
    noise_s = settings["reduceNoise"] / 100.0
    dehalo_s = settings["dehalo"] / 100.0

    if model_id == "realesrgan-x4plus-restoration":
        revert_s = min(1.0, revert_s + 0.12)
        noise_s = min(1.0, noise_s + 0.08)
    elif model_id == "realesrgan-x4plus-cinema":
        noise_s = min(1.0, noise_s + 0.08)

    if revert_s > 0.01:
        sigma_color = 10.0 + 36.0 * revert_s
        sigma_space = 2.5 + 4.5 * revert_s
        deblocked = cv2.bilateralFilter(out, d=5, sigmaColor=sigma_color, sigmaSpace=sigma_space)
        alpha = min(0.85, 0.85 * revert_s)
        out = cv2.addWeighted(out, 1.0 - alpha, deblocked, alpha, 0.0)

    if noise_s > 0.01:
        ycrcb = cv2.cvtColor(out, cv2.COLOR_BGR2YCrCb)
        y_ch, cr_ch, cb_ch = cv2.split(ycrcb)
        y_smooth = cv2.bilateralFilter(
            y_ch, d=5, sigmaColor=8.0 + 28.0 * noise_s, sigmaSpace=2.0 + 4.0 * noise_s
        )
        c_ksize = 5 if noise_s >= 0.45 else 3
        cr_smooth = cv2.GaussianBlur(cr_ch, (c_ksize, c_ksize), 0.6 + 1.4 * noise_s)
        cb_smooth = cv2.GaussianBlur(cb_ch, (c_ksize, c_ksize), 0.6 + 1.4 * noise_s)

        y_alpha = min(0.88, 0.88 * noise_s)
        c_alpha = min(0.95, 0.95 * noise_s)
        y_ch = cv2.addWeighted(y_ch, 1.0 - y_alpha, y_smooth, y_alpha, 0.0)
        cr_ch = cv2.addWeighted(cr_ch, 1.0 - c_alpha, cr_smooth, c_alpha, 0.0)
        cb_ch = cv2.addWeighted(cb_ch, 1.0 - c_alpha, cb_smooth, c_alpha, 0.0)
        out = cv2.cvtColor(cv2.merge([y_ch, cr_ch, cb_ch]), cv2.COLOR_YCrCb2BGR)

    if dehalo_s > 0.01:
        median = cv2.medianBlur(out, 3)
        out_f = out.astype(np.float32)
        med_f = median.astype(np.float32)
        ringing = out_f - med_f
        # Attenuate sharp local overshoot spikes characteristic of edge halos
        suppressed = med_f + np.tanh(ringing / 18.0) * 18.0
        alpha = min(0.85, 0.85 * dehalo_s)
        out = np.clip(out_f * (1.0 - alpha) + suppressed * alpha, 0.0, 255.0).astype(np.uint8)

    return out


def postprocess_frame(frame, settings, frame_index):
    """Apply detail recovery, anti-alias/deblur, sharpen/unsharpen, color adjustments, and grain."""
    model_id = settings["model"]
    recover_val = settings["recoverDetails"]
    deblur_s = settings["antiAliasDeblur"] / 100.0
    sharpen_s = settings["sharpen"] / 100.0
    unsharpen_s = settings["unsharpen"] / 100.0
    saturation_val = settings["saturation"]
    hue_val = settings["hue"]
    grain_s = settings["addNoise"] / 100.0

    if model_id == "realesrgan-x4plus-detail":
        recover_val = min(100, recover_val + 12)
        sharpen_s = min(1.0, sharpen_s + 0.08)
    elif model_id == "realesrgan-x4plus-cinema":
        recover_val = max(0, recover_val - 6)

    needs_float = (
        recover_val != 50
        or deblur_s > 0.01
        or sharpen_s > 0.01
        or unsharpen_s > 0.01
        or saturation_val != 0
        or hue_val != 0
        or grain_s > 0.01
    )
    if not needs_float:
        return frame

    img_f = frame.astype(np.float32)

    # Anti-alias / Deblur: smooth diagonal staircase steps while tightening soft blurred edges
    if deblur_s > 0.01:
        aa_smooth = cv2.bilateralFilter(frame, d=5, sigmaColor=10.0 + 14.0 * deblur_s, sigmaSpace=2.0).astype(np.float32)
        tight_blur = cv2.GaussianBlur(aa_smooth, (0, 0), 0.9)
        deblur_delta = np.clip(aa_smooth - tight_blur, -28.0, 28.0)
        img_f = img_f * (1.0 - 0.28 * deblur_s) + (aa_smooth + deblur_delta * (0.72 * deblur_s)) * (0.28 * deblur_s) + deblur_delta * (0.35 * deblur_s)

    # Recover Details: boost micro-contrast (>50) or gently soften synthetic over-detail (<50)
    if recover_val > 50:
        strength = (recover_val - 50) / 50.0
        base_blur = cv2.GaussianBlur(img_f, (0, 0), 1.35)
        detail = img_f - base_blur
        img_f = img_f + np.tanh(detail / 26.0) * 26.0 * (0.68 * strength)
    elif recover_val < 50:
        softness = (50 - recover_val) / 50.0
        soft_base = cv2.GaussianBlur(img_f, (0, 0), 0.85)
        img_f = img_f * (1.0 - 0.35 * softness) + soft_base * (0.35 * softness)

    # Sharpen: halo-clamped unsharp mask
    if sharpen_s > 0.01:
        sigma = 0.9 + 0.7 * sharpen_s
        blur = cv2.GaussianBlur(img_f, (0, 0), sigma)
        sharp_delta = np.clip(img_f - blur, -34.0, 34.0)
        img_f = img_f + sharp_delta * (1.1 * sharpen_s)

    # Unsharpen: edge softening / controlled Gaussian soften
    if unsharpen_s > 0.01:
        soft_sigma = 0.65 + 1.85 * unsharpen_s
        softened = cv2.GaussianBlur(img_f, (0, 0), soft_sigma)
        alpha = min(0.92, 0.92 * unsharpen_s)
        img_f = img_f * (1.0 - alpha) + softened * alpha

    # Saturation & Hue adjustment in HSV color space
    if saturation_val != 0 or hue_val != 0:
        bgr_u8 = np.clip(img_f, 0.0, 255.0).astype(np.uint8)
        hsv = cv2.cvtColor(bgr_u8, cv2.COLOR_BGR2HSV).astype(np.float32)
        if hue_val != 0:
            # OpenCV HSV hue range is [0, 180) representing [0, 360) degrees
            hsv[:, :, 0] = np.mod(hsv[:, :, 0] + (hue_val / 2.0), 180.0)
        if saturation_val != 0:
            sat_scale = max(0.0, (100.0 + saturation_val) / 100.0)
            hsv[:, :, 1] = np.clip(hsv[:, :, 1] * sat_scale, 0.0, 255.0)
        hsv_u8 = np.clip(hsv, 0.0, 255.0).astype(np.uint8)
        img_f = cv2.cvtColor(hsv_u8, cv2.COLOR_HSV2BGR).astype(np.float32)

    # Add Noise: deterministic per-frame luminance film grain to eliminate banding & waxy look
    if grain_s > 0.01:
        h, w = img_f.shape[:2]
        rng = np.random.default_rng(frame_index + 104729)
        sigma = grain_s * 7.5
        luma_grain = rng.normal(0.0, sigma, size=(h, w, 1)).astype(np.float32)
        chroma_grain = rng.normal(0.0, sigma * 0.18, size=(h, w, 3)).astype(np.float32)
        img_f = img_f + luma_grain + chroma_grain

    return np.clip(img_f, 0.0, 255.0).astype(np.uint8)


def validate_output_video(output_path, expected_width, expected_height, expected_frames, expect_audio):
    if not output_path.exists() or output_path.stat().st_size == 0:
        raise RuntimeError("Output video file was not created or is empty.")

    if not has_moov_atom(output_path):
        raise RuntimeError("Output MP4 is invalid (missing ftyp/moov atom).")

    if FFMPEG:
        run_command([
            FFMPEG,
            "-v", "error",
            "-i", str(output_path),
            "-f", "null",
            "-",
        ])

    out_info = get_video_info(output_path)
    if out_info["width"] != expected_width or out_info["height"] != expected_height:
        raise RuntimeError(
            f"Output resolution mismatch: expected {expected_width}x{expected_height}, "
            f"got {out_info['width']}x{out_info['height']}."
        )

    if out_info["frameCount"] > 0 and out_info["frameCount"] != expected_frames:
        raise RuntimeError(
            f"Output frame count mismatch: expected {expected_frames}, got {out_info['frameCount']}."
        )

    if expect_audio and not out_info["hasAudio"]:
        raise RuntimeError("Source video contained audio, but output MP4 has no audio stream.")
    if not expect_audio and out_info["hasAudio"]:
        raise RuntimeError("Unexpected audio stream created on silent source video.")

    return out_info


def process_video(
    input_path,
    output_path,
    tile_size=256,
    scale=4,
    device="auto",
    settings=None,
):
    if scale not in (2, 4):
        raise ValueError("Scale must be either 2 or 4.")

    active_settings = normalize_settings(settings)

    if not FFMPEG:
        raise RuntimeError("FFmpeg executable not found.")

    input_path = Path(input_path).resolve()
    output_path = Path(output_path).resolve()

    if not input_path.is_file():
        raise FileNotFoundError(f"Input video not found: {input_path}")

    if input_path == output_path:
        raise ValueError("Input and output paths must be different.")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.suffix.lower() != ".mp4":
        raise ValueError("This version supports MP4 output only.")

    env_job_dir = os.environ.get("VISIONENHANCE_JOB_DIR")
    job_dir = Path(env_job_dir) if env_job_dir else (BASE_DIR / "temp" / str(uuid.uuid4()))
    frame_dir = job_dir / "frames"
    enhanced_dir = job_dir / "enhanced"

    frame_dir.mkdir(parents=True, exist_ok=True)
    enhanced_dir.mkdir(parents=True, exist_ok=True)

    start_time = time.time()

    try:
        print("\n[1/5] Reading and validating video metadata...")
        info = get_video_info(input_path)

        print(f"Resolution: {info['width']}x{info['height']}")
        print(f"Codec: {info['videoCodec']}")
        print(f"Frame rate: {info['fps']}")
        print(f"Duration: {info['duration']:.2f} seconds")
        print(f"Audio: {info['audioCodec'] if info['hasAudio'] else 'None'}")

        print("\n[2/5] Initializing Real-ESRGAN...")
        torch, _, _ = load_ai_dependencies()
        current_tile = tile_size
        upsampler, using_cuda, device_label = create_upscaler(current_tile, device=device)

        print("Device:", device_label)
        print("Model:", ENHANCEMENT_MODELS[active_settings["model"]])
        print(f"Output scale: {scale}x")
        print("Tile size:", current_tile)
        print(
            "Enhancement parameters:",
            f"saturation={active_settings['saturation']}, "
            f"hue={active_settings['hue']}, "
            f"sharpen={active_settings['sharpen']}, "
            f"unsharpen={active_settings['unsharpen']}, "
            f"revertCompression={active_settings['revertCompression']}, "
            f"recoverDetails={active_settings['recoverDetails']}, "
            f"reduceNoise={active_settings['reduceNoise']}, "
            f"dehalo={active_settings['dehalo']}, "
            f"antiAliasDeblur={active_settings['antiAliasDeblur']}, "
            f"addNoise={active_settings['addNoise']}",
        )

        print("\n[3/5] Extracting video frames...")
        frame_pattern = str(frame_dir / "frame_%08d.png")

        run_command([
            FFMPEG,
            "-y",
            "-i", str(input_path),
            "-map", "0:v:0",
            "-fps_mode", "cfr",
            "-r", info["fps"],
            "-start_number", "0",
            frame_pattern,
        ])

        total_frames = count_frames(frame_dir)
        if total_frames == 0:
            raise RuntimeError("No frames were extracted from input video.")

        # Recompute effective CFR if container duration is known and differs significantly
        effective_fps = info["fps"]
        if info["duration"] > 0.2:
            measured_fps = total_frames / info["duration"]
            if abs(measured_fps - info["fpsValue"]) / max(info["fpsValue"], 1.0) > 0.15:
                effective_fps = f"{measured_fps:.6g}"

        print(f"Extracted {total_frames} frames (target FPS: {effective_fps}).")
        print("\n[4/5] Enhancing frames with AI...")

        frame_files = sorted(frame_dir.glob("frame_*.png"))
        if len(frame_files) != total_frames:
            raise RuntimeError("Frame extraction verification failed.")

        expected_w = info["width"] * scale
        expected_h = info["height"] * scale
        infer_start = time.time()

        for index, frame_path in enumerate(frame_files, start=1):
            image = cv2.imread(str(frame_path), cv2.IMREAD_COLOR)
            if image is None:
                raise RuntimeError(f"Could not read extracted frame: {frame_path.name}")

            conditioned_image = preprocess_frame(image, active_settings)
            enhanced_image = None
            while True:
                try:
                    enhanced_image, _ = upsampler.enhance(conditioned_image, outscale=scale)
                    break
                except RuntimeError as err:
                    if using_cuda and is_oom_error(err):
                        torch.cuda.empty_cache()
                        gc.collect()
                        if current_tile > 64:
                            current_tile = max(64, current_tile // 2)
                            print(f"\n[WARN] CUDA OOM detected; retrying with tile_size={current_tile}...")
                            del upsampler
                            torch.cuda.empty_cache()
                            upsampler, using_cuda, device_label = create_upscaler(
                                current_tile, device=device
                            )
                            continue
                        if device == "auto":
                            print("\n[WARN] CUDA OOM at minimum tile size; falling back to CPU...")
                            del upsampler
                            torch.cuda.empty_cache()
                            upsampler, using_cuda, device_label = create_upscaler(
                                128, device="cpu"
                            )
                            continue
                    raise

            enhanced_image = postprocess_frame(enhanced_image, active_settings, index)

            if enhanced_image is None or enhanced_image.shape[0] != expected_h or enhanced_image.shape[1] != expected_w:
                raise RuntimeError(
                    f"Enhanced frame {frame_path.name} has invalid dimensions."
                )

            output_frame = enhanced_dir / frame_path.name
            if not cv2.imwrite(str(output_frame), enhanced_image):
                raise RuntimeError(f"Could not save enhanced frame: {output_frame.name}")

            del image
            del conditioned_image
            del enhanced_image
            if using_cuda and index % 30 == 0:
                torch.cuda.empty_cache()

            elapsed = time.time() - infer_start
            proc_fps = index / elapsed if elapsed > 0 else 0
            remaining = (total_frames - index) / proc_fps if proc_fps > 0 else 0
            percent = index / total_frames * 100

            print(
                f"\rProgress: {percent:6.2f}% | "
                f"Frame {index}/{total_frames} | "
                f"Processing FPS: {proc_fps:.2f} | "
                f"ETA: {remaining:.1f}s",
                end="",
                flush=True,
            )

        if count_frames(enhanced_dir) != total_frames:
            raise RuntimeError("Enhanced frame count does not match source frame count.")

        print("\n\n[5/5] Reconstructing and validating enhanced MP4...")
        enhanced_pattern = str(enhanced_dir / "frame_%08d.png")

        ffmpeg_cmd = [
            FFMPEG,
            "-y",
            "-framerate", effective_fps,
            "-start_number", "0",
            "-i", enhanced_pattern,
        ]

        if info["hasAudio"]:
            ffmpeg_cmd.extend(["-i", str(input_path)])

        ffmpeg_cmd.extend([
            "-map", "0:v:0",
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "18",
            "-pix_fmt", "yuv420p",
        ])

        if info["hasAudio"]:
            audio_codec = (info["audioCodec"] or "").lower()
            if audio_codec in ("aac", "mp3"):
                ffmpeg_cmd.extend(["-map", "1:a:0", "-c:a", "copy", "-shortest"])
            else:
                ffmpeg_cmd.extend(["-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-shortest"])
        else:
            ffmpeg_cmd.append("-an")

        ffmpeg_cmd.extend(["-movflags", "+faststart", str(output_path)])
        run_command(ffmpeg_cmd)

        validated = validate_output_video(
            output_path,
            expected_w,
            expected_h,
            total_frames,
            info["hasAudio"],
        )

        elapsed = time.time() - start_time

        print("\n====================================")
        print("VIDEO ENHANCEMENT COMPLETED")
        print("====================================")
        print("Device:", device_label)
        print("Input:", input_path)
        print("Output:", output_path)
        print("Original resolution:", f"{info['width']}x{info['height']}")
        print("Enhanced resolution:", f"{validated['width']}x{validated['height']}")
        print("Scale:", f"{scale}x")
        print("Frames processed:", total_frames)
        print(f"Total time: {elapsed:.2f} seconds")
        print(f"Output size: {output_path.stat().st_size / 1e6:.2f} MB")
        print("Validation: moov atom & decode check passed")

    finally:
        if _AI_DEPS is not None:
            torch_mod = _AI_DEPS[0]
            if torch_mod.cuda.is_available():
                torch_mod.cuda.empty_cache()
        if job_dir.exists():
            shutil.rmtree(job_dir, ignore_errors=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Local AI video enhancement using Real-ESRGAN"
    )

    parser.add_argument(
        "-i", "--input",
        required=True,
        help="Input video path",
    )

    parser.add_argument(
        "-o", "--output",
        default="outputs/enhanced_video.mp4",
        help="Output MP4 path",
    )

    parser.add_argument(
        "-t", "--tile",
        type=int,
        default=256,
        help="AI inference tile size",
    )

    parser.add_argument(
        "-s", "--scale",
        type=int,
        choices=[2, 4],
        default=4,
        help="Output upscaling factor: 2 or 4",
    )

    parser.add_argument(
        "-d", "--device",
        choices=["auto", "cuda", "cpu"],
        default="auto",
        help="Inference device (auto, cuda, or cpu)",
    )

    parser.add_argument(
        "--probe",
        action="store_true",
        help="Probe video metadata as JSON and exit",
    )

    parser.add_argument(
        "--model",
        choices=list(ENHANCEMENT_MODELS.keys()),
        default=DEFAULT_SETTINGS["model"],
        help="AI enhancement model profile",
    )
    parser.add_argument(
        "--saturation",
        type=int,
        default=DEFAULT_SETTINGS["saturation"],
        help="Color saturation adjustment (-100 to 100)",
    )
    parser.add_argument(
        "--hue",
        type=int,
        default=DEFAULT_SETTINGS["hue"],
        help="Color hue rotation in degrees (-180 to 180)",
    )
    parser.add_argument(
        "--unsharpen",
        type=int,
        default=DEFAULT_SETTINGS["unsharpen"],
        help="Edge softening / unsharpen strength (0-100)",
    )
    parser.add_argument(
        "--revert-compression",
        type=int,
        default=DEFAULT_SETTINGS["revertCompression"],
        help="Compression artifact reduction (0-100)",
    )
    parser.add_argument(
        "--recover-details",
        type=int,
        default=DEFAULT_SETTINGS["recoverDetails"],
        help="Detail recovery strength (0-100)",
    )
    parser.add_argument(
        "--sharpen",
        type=int,
        default=DEFAULT_SETTINGS["sharpen"],
        help="Edge sharpening strength (0-100)",
    )
    parser.add_argument(
        "--reduce-noise",
        type=int,
        default=DEFAULT_SETTINGS["reduceNoise"],
        help="Denoising strength (0-100)",
    )
    parser.add_argument(
        "--dehalo",
        type=int,
        default=DEFAULT_SETTINGS["dehalo"],
        help="Edge halo/ringing suppression (0-100)",
    )
    parser.add_argument(
        "--anti-alias-deblur",
        type=int,
        default=DEFAULT_SETTINGS["antiAliasDeblur"],
        help="Anti-alias and deblur strength (0-100)",
    )
    parser.add_argument(
        "--add-noise",
        type=int,
        default=DEFAULT_SETTINGS["addNoise"],
        help="Film grain synthesis (0-100)",
    )

    args = parser.parse_args()

    try:
        if args.probe:
            metadata = get_video_info(args.input)
            print(json.dumps(metadata))
        else:
            cli_settings = {
                "model": args.model,
                "saturation": args.saturation,
                "hue": args.hue,
                "unsharpen": args.unsharpen,
                "revertCompression": args.revert_compression,
                "recoverDetails": args.recover_details,
                "sharpen": args.sharpen,
                "reduceNoise": args.reduce_noise,
                "dehalo": args.dehalo,
                "antiAliasDeblur": args.anti_alias_deblur,
                "addNoise": args.add_noise,
            }
            process_video(
                args.input,
                args.output,
                args.tile,
                args.scale,
                args.device,
                settings=cli_settings,
            )

    except Exception as error:
        print("\nVIDEO PROCESSING FAILED:", error, file=sys.stderr)
        sys.exit(1)
