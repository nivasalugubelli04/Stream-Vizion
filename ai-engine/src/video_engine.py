
import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import types
import uuid
from pathlib import Path

import cv2
import torch
import torchvision.transforms.functional as tv_functional

# basicsr 1.4.2 imports torchvision.transforms.functional_tensor, which was removed in newer torchvision
if "torchvision.transforms.functional_tensor" not in sys.modules:
    shim = types.ModuleType("torchvision.transforms.functional_tensor")
    shim.rgb_to_grayscale = tv_functional.rgb_to_grayscale
    sys.modules["torchvision.transforms.functional_tensor"] = shim

BASE_DIR = Path(__file__).resolve().parent.parent
REALESRGAN_DIR = BASE_DIR / "Real-ESRGAN"

if str(REALESRGAN_DIR) not in sys.path:
    sys.path.insert(0, str(REALESRGAN_DIR))

from basicsr.archs.rrdbnet_arch import RRDBNet
from realesrgan import RealESRGANer


MODEL_PATH = (
    REALESRGAN_DIR
    / "weights"
    / "RealESRGAN_x4plus.pth"
)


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
        return "ffmpeg"


def resolve_ffprobe():
    env_path = os.environ.get("FFPROBE_PATH")
    if env_path and Path(env_path).is_file():
        return env_path

    return shutil.which("ffprobe")


FFMPEG = resolve_ffmpeg()
FFPROBE = resolve_ffprobe()


def run_command(command):
    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    if result.returncode != 0:
        raise RuntimeError(result.stderr[-5000:])

    return result


def get_video_info(input_path):
    if FFPROBE:
        result = run_command([
            FFPROBE,
            "-v", "error",
            "-select_streams", "v:0",
            "-show_entries",
            "stream=width,height,avg_frame_rate,r_frame_rate",
            "-show_entries", "format=duration",
            "-of", "json",
            str(input_path),
        ])

        data = json.loads(result.stdout)
        streams = data.get("streams") or []
        if not streams:
            raise RuntimeError(f"No video stream found in: {input_path}")

        stream = streams[0]
        fps = stream.get("avg_frame_rate", "0/0")
        if fps in ("0/0", "N/A"):
            fps = stream.get("r_frame_rate", "30/1")

        duration = float(data.get("format", {}).get("duration") or 0)
        return {
            "width": int(stream["width"]),
            "height": int(stream["height"]),
            "fps": fps,
            "duration": duration,
        }

    # Fallback to OpenCV when ffprobe is unavailable
    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video: {input_path}")

    try:
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps_val = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        frame_count = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
        duration = frame_count / fps_val if fps_val > 0 else 0.0
    finally:
        cap.release()

    if width <= 0 or height <= 0:
        raise RuntimeError(f"Invalid video dimensions in: {input_path}")

    return {
        "width": width,
        "height": height,
        "fps": f"{fps_val:.6g}",
        "duration": duration,
    }


def count_frames(frame_dir):
    return len(list(frame_dir.glob("frame_*.png")))


def create_upscaler(tile_size):
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA GPU is not available.")

    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Model weights not found: {MODEL_PATH}"
        )

    model = RRDBNet(
        num_in_ch=3,
        num_out_ch=3,
        num_feat=64,
        num_block=23,
        num_grow_ch=32,
        scale=4,
    )

    return RealESRGANer(
        scale=4,
        model_path=str(MODEL_PATH),
        model=model,
        tile=tile_size,
        tile_pad=10,
        pre_pad=0,
        half=True,
        gpu_id=0,
    )


def process_video(
    input_path,
    output_path,
    tile_size=256,
    scale=4
):
    if scale not in (2, 4):
        raise ValueError("Scale must be either 2 or 4.")

    input_path = Path(input_path).resolve()
    output_path = Path(output_path).resolve()

    if not input_path.is_file():
        raise FileNotFoundError(
            f"Input video not found: {input_path}"
        )

    if input_path == output_path:
        raise ValueError(
            "Input and output paths must be different."
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)

    if output_path.suffix.lower() != ".mp4":
        raise ValueError(
            "This version supports MP4 output only."
        )

    job_dir = BASE_DIR / "temp" / str(uuid.uuid4())
    frame_dir = job_dir / "frames"
    enhanced_dir = job_dir / "enhanced"

    frame_dir.mkdir(parents=True, exist_ok=True)
    enhanced_dir.mkdir(parents=True, exist_ok=True)

    start_time = time.time()

    try:
        print("\n[1/5] Reading video metadata...")

        info = get_video_info(input_path)

        print(
            f"Resolution: {info['width']}x{info['height']}"
        )
        print(f"Frame rate: {info['fps']}")
        print(f"Duration: {info['duration']:.2f} seconds")

        print("\n[2/5] Initializing Real-ESRGAN on CUDA...")

        upsampler = create_upscaler(tile_size)

        print("GPU:", torch.cuda.get_device_name(0))
        print("Model: RealESRGAN_x4plus")
        print(f"Output scale: {scale}x")
        print("Tile size:", tile_size)

        print("\n[3/5] Extracting video frames...")

        frame_pattern = str(
            frame_dir / "frame_%08d.png"
        )

        run_command([
            FFMPEG,
            "-y",
            "-i", str(input_path),
            "-map", "0:v:0",
            "-fps_mode", "passthrough",
            "-start_number", "0",
            frame_pattern,
        ])

        total_frames = count_frames(frame_dir)

        if total_frames == 0:
            raise RuntimeError(
                "No frames were extracted."
            )

        print(f"Extracted {total_frames} frames.")

        print("\n[4/5] Enhancing frames with AI...")

        frame_files = sorted(
            frame_dir.glob("frame_*.png")
        )

        for index, frame_path in enumerate(
            frame_files,
            start=1
        ):
            image = cv2.imread(
                str(frame_path),
                cv2.IMREAD_COLOR
            )

            if image is None:
                raise RuntimeError(
                    f"Could not read frame: {frame_path.name}"
                )

            enhanced_image, _ = upsampler.enhance(
                image,
                outscale=scale,
            )

            output_frame = enhanced_dir / frame_path.name

            if not cv2.imwrite(
                str(output_frame),
                enhanced_image
            ):
                raise RuntimeError(
                    f"Could not save frame: {output_frame.name}"
                )

            elapsed = time.time() - start_time
            fps = index / elapsed if elapsed > 0 else 0

            remaining = (
                (total_frames - index) / fps
                if fps > 0 else 0
            )

            percent = index / total_frames * 100

            print(
                f"\rProgress: {percent:6.2f}% | "
                f"Frame {index}/{total_frames} | "
                f"Processing FPS: {fps:.2f} | "
                f"ETA: {remaining:.1f}s",
                end="",
                flush=True,
            )

        print("\n\n[5/5] Reconstructing enhanced video...")

        enhanced_pattern = str(
            enhanced_dir / "frame_%08d.png"
        )

        run_command([
            FFMPEG,
            "-y",
            "-framerate", info["fps"],
            "-start_number", "0",
            "-i", enhanced_pattern,
            "-i", str(input_path),
            "-map", "0:v:0",
            "-map", "1:a?",
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "18",
            "-pix_fmt", "yuv420p",
            "-c:a", "copy",
            "-movflags", "+faststart",
            str(output_path),
        ])

        if (
            not output_path.exists()
            or output_path.stat().st_size == 0
        ):
            raise RuntimeError(
                "Output video was not created."
            )

        elapsed = time.time() - start_time

        print("\n====================================")
        print("VIDEO ENHANCEMENT COMPLETED")
        print("====================================")

        print("Input:", input_path)
        print("Output:", output_path)

        print(
            "Original resolution:",
            f"{info['width']}x{info['height']}"
        )

        print(
            "Enhanced resolution:",
            f"{info['width'] * scale}x"
            f"{info['height'] * scale}"
        )

        print("Scale:", f"{scale}x")
        print("Frames processed:", total_frames)
        print(f"Total time: {elapsed:.2f} seconds")

        print(
            f"Output size: "
            f"{output_path.stat().st_size / 1e6:.2f} MB"
        )

    finally:
        if job_dir.exists():
            shutil.rmtree(
                job_dir,
                ignore_errors=True
            )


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

    args = parser.parse_args()

    try:
        process_video(
            args.input,
            args.output,
            args.tile,
            args.scale,
        )

    except Exception as error:
        print(
            "\nVIDEO PROCESSING FAILED:",
            error
        )
        sys.exit(1)
