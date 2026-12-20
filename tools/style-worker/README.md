# FastQue image worker (laptop)

Makes "try this hairstyle on me" pictures for customers on a computer FastQue owns, instead of a paid
cloud service. It only calls OUT to the FastQue server; nothing listens on this computer.

Turn on: set `AI_IMAGE_PROVIDER=laptop` on the backend (Railway). Turn off: set it back (to `gemini`
or empty). While this worker is not running, the website shows that looks are paused.

Needs (all under `C:\img-test`): `bin\sd-cli.exe` (stable-diffusion.cpp), `dl\sd-v1-5-inpainting.ckpt`,
`dl\lcm-lora-sdv1-5.safetensors`, `dl\selfie_multiclass_256x256.tflite`, and a venv with
`mediapipe pillow requests`. The token is the same one IRISH uses (`C:\IRISH-growth\api-key.txt`, set on
the backend as `LOCAL_VISION_MODEL_TOKEN`).

Run: `C:\img-test\venv\Scripts\python worker.py`. One picture takes about 5 minutes; jobs run one at a time.
Test without the server: `python worker.py once photo.jpg "short neat fade haircut"` writes `once-out.jpg`.

Only hairstyles for now (no beard). Photos are held in memory on the server and in a temporary folder
here that is deleted after each picture.
