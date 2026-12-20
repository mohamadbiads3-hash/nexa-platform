# NEXA local image generator - runs on your own GPU, unlimited and offline.
# Usage: python imggen.py   (serves http://127.0.0.1:8010)
import base64, io, json, os, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from diffusers import AutoPipelineForText2Image

MODEL = os.environ.get("IMG_MODEL", "stabilityai/sdxl-turbo")
PORT = int(os.environ.get("IMG_PORT", "8010"))

print("loading " + MODEL + " ...", flush=True)
pipe = AutoPipelineForText2Image.from_pretrained(MODEL, torch_dtype=torch.float16, variant="fp16")
try:
    pipe.to("cuda")
    print("running on GPU (cuda)", flush=True)
except Exception as e:
    print("GPU memory tight, switching to CPU offload: " + str(e)[:120], flush=True)
    pipe.enable_model_cpu_offload()
    print("running with CPU offload", flush=True)
try:
    pipe.enable_attention_slicing()
except Exception:
    pass
pipe.set_progress_bar_config(disable=True)
print("ready", flush=True)

lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send(200, {"ok": True, "model": MODEL})

    def do_POST(self):
        if self.path != "/generate":
            return self._send(404, {"error": "not found"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            data = json.loads(self.rfile.read(length) or b"{}")
            prompt = str(data.get("prompt") or "").strip() or "a beautiful landscape"
            w = int(data.get("width") or 512)
            h = int(data.get("height") or 512)
            steps = int(data.get("steps") or 2)
            w = max(256, min(1024, w // 8 * 8))
            h = max(256, min(1024, h // 8 * 8))
            steps = max(1, min(8, steps))
            with lock:
                img = pipe(prompt=prompt, num_inference_steps=steps, guidance_scale=0.0, width=w, height=h).images[0]
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            self._send(200, {"image": "data:image/png;base64," + b64})
        except Exception as e:
            self._send(500, {"error": str(e)[:300]})


print("serving on http://127.0.0.1:" + str(PORT), flush=True)
ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
