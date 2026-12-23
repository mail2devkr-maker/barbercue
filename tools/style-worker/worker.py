"""FastQue image computer: makes "try this hairstyle on me" pictures on this laptop.

It only ever calls OUT to the FastQue server (no open ports). It polls for a waiting job, changes the
hair on the customer's photo (hair found automatically, everything else stays the original pixels),
uploads the finished picture and forgets the photo. Run: python worker.py  (see README.md).
"""
import base64, io, os, shutil, subprocess, sys, tempfile, time, traceback
from pathlib import Path

import requests
from PIL import Image, ImageFilter, ImageOps

BASE = os.environ.get("FASTQUE_API", "https://barbercuebackend-production.up.railway.app/api/v1")
TOKEN_FILE = os.environ.get("FASTQUE_WORKER_TOKEN_FILE", r"C:\IRISH-growth\api-key.txt")  # same token as IRISH
ROOT = Path(os.environ.get("IMG_TEST_DIR", r"C:\img-test"))
SD_CLI = ROOT / "bin" / "sd-cli.exe"
CKPT = ROOT / "dl" / "sd-v1-5-inpainting.ckpt"
LORA_DIR = ROOT / "dl"
SEG_MODEL = ROOT / "dl" / "selfie_multiclass_256x256.tflite"
THREADS = os.environ.get("IMG_THREADS", "3")
POLL_SECONDS = 15
HAIR, FACE_SKIN = 1, 3  # classes of the MediaPipe selfie multiclass model

_segmenter = None


def segmenter():
    global _segmenter
    if _segmenter is None:
        import mediapipe as mp
        from mediapipe.tasks import python as mpp
        from mediapipe.tasks.python import vision
        opts = vision.ImageSegmenterOptions(
            base_options=mpp.BaseOptions(model_asset_path=str(SEG_MODEL)), output_category_mask=True)
        _segmenter = (mp, vision.ImageSegmenter.create_from_options(opts))
    return _segmenter


def classes(img: Image.Image):
    """Per-pixel class map at the photo's own size (uint8 values)."""
    import numpy as np
    mp, seg = segmenter()
    res = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(img.convert("RGB"))))
    return Image.fromarray(res.category_mask.numpy_view().squeeze().astype("uint8")).resize(img.size, Image.NEAREST)


def hair_mask(img: Image.Image):
    """(mask, crop box) or None when there is not enough hair to change."""
    import numpy as np
    cls = np.asarray(classes(img))
    hair, face = cls == HAIR, cls == FACE_SKIN
    if hair.sum() < 0.004 * hair.size or face.sum() < 0.004 * face.size:
        return None
    ys, xs = np.where(hair | face)
    side = int(max(xs.max() - xs.min(), ys.max() - ys.min()) * 1.7)
    side = max(256, min(side, min(img.size)))
    cx, cy = (xs.min() + xs.max()) // 2, (ys.min() + ys.max()) // 2 - side // 12
    x0 = int(min(max(cx - side // 2, 0), img.width - side))
    y0 = int(min(max(cy - side // 2, 0), img.height - side))
    box = (x0, y0, x0 + side, y0 + side)
    grow = max(3, (side // 60) | 1)
    mask = Image.fromarray((hair * 255).astype("uint8")).filter(ImageFilter.MaxFilter(grow * 2 + 1))
    keep = Image.fromarray((face * 255).astype("uint8")).filter(ImageFilter.MaxFilter(5))
    m = np.asarray(mask).astype(int) - np.asarray(keep).astype(int)
    mask = Image.fromarray((m.clip(0, 255)).astype("uint8")).filter(ImageFilter.GaussianBlur(max(2, side // 120)))
    return mask.crop(box), box, mask


def make_picture(photo: bytes, style: str, description: str | None) -> bytes:
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(photo))).convert("RGB")
    img.thumbnail((1600, 1600))
    found = hair_mask(img)
    if not found:
        raise RuntimeError("no hair found")
    crop_mask, box, _ = found
    work = Path(tempfile.mkdtemp(prefix="fqimg-"))
    try:
        head = img.crop(box)
        head.resize((512, 512), Image.LANCZOS).save(work / "head.png")
        crop_mask.resize((512, 512)).save(work / "mask.png")
        what = description.strip() if description else f"a {style}"
        prompt = f"photo of a person with {what}, realistic hair, natural light <lora:lcm-lora-sdv1-5:1>"
        cmd = [str(SD_CLI), "-m", str(CKPT), "--type", "f16", "--mmap", "--lora-model-dir", str(LORA_DIR),
               "-i", str(work / "head.png"), "--mask", str(work / "mask.png"), "-p", prompt,
               "-n", "cartoon, hat, deformed, text, watermark", "--sampling-method", "lcm", "--steps", "6",
               "--cfg-scale", "1.5", "--strength", "0.99", "-W", "512", "-H", "512", "-t", THREADS,
               "-o", str(work / "out.png")]
        flags = 0x00004000 | 0x08000000 if os.name == "nt" else 0  # below-normal priority, no console window
        subprocess.run(cmd, check=True, capture_output=True, timeout=900, creationflags=flags)
        new = Image.open(work / "out.png").convert("RGB").resize(head.size, Image.LANCZOS)
        out = img.copy()
        out.paste(Image.composite(new, head, crop_mask), box[:2])
        buf = io.BytesIO()
        out.save(buf, "JPEG", quality=92)
        return buf.getvalue()
    finally:
        shutil.rmtree(work, ignore_errors=True)


def token() -> str:
    return Path(TOKEN_FILE).read_text().strip()


def log(msg: str):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def main():
    head = lambda: {"Authorization": f"Bearer {token()}"}
    log("image worker started")
    while True:
        try:
            r = requests.post(f"{BASE}/style-advisor/worker/next", headers=head(), timeout=30)
            job = r.json().get("job") if r.status_code == 200 else None
            if r.status_code not in (200, 503):
                log(f"server said {r.status_code}")
            if not job:
                time.sleep(POLL_SECONDS)
                continue
            log(f"job {job['id'][:8]}: {job['styleName']}")
            started = time.time()
            try:
                jpeg = make_picture(base64.b64decode(job["photo"]), job["styleName"], job.get("description"))
                requests.post(f"{BASE}/style-advisor/worker/{job['id']}/done", headers=head(), timeout=120,
                              files={"image": ("look.jpg", jpeg, "image/jpeg")})
                log(f"job {job['id'][:8]} done in {time.time() - started:.0f}s")
            except Exception as err:  # the customer's free look is given back by the server
                log(f"job {job['id'][:8]} failed: {type(err).__name__}: {err}")
                requests.post(f"{BASE}/style-advisor/worker/{job['id']}/failed", headers=head(), json={}, timeout=30)
        except Exception:
            log("poll error: " + traceback.format_exc().splitlines()[-1])
            time.sleep(POLL_SECONDS * 2)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "once":  # test: python worker.py once photo.jpg "short fade haircut"
        Path("once-out.jpg").write_bytes(make_picture(Path(sys.argv[2]).read_bytes(), sys.argv[3], None))
        log("wrote once-out.jpg")
    else:
        main()
