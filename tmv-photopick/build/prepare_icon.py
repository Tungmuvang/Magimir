"""Tạo icon app từ ảnh nguồn build/icon-source.webp (nền đen ngoài khung -> trong suốt)."""
import sys
from collections import deque
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
src = Image.open(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'build' / 'icon-source.webp').convert('RGB')
W, H = src.size
px = src.load()
# Flood fill từ 4 góc qua các điểm gần đen -> vùng nền bên ngoài khung viền vàng
bg = Image.new('L', (W, H), 0)
bp = bg.load()
q = deque([(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)])
while q:
    x, y = q.popleft()
    if x < 0 or y < 0 or x >= W or y >= H or bp[x, y]:
        continue
    r, g, b = px[x, y]
    if r + g + b > 90:  # chạm viền/ánh sáng của khung
        continue
    bp[x, y] = 255
    q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
alpha = bg.point(lambda v: 255 - v).filter(ImageFilter.GaussianBlur(1.2))
img = src.convert('RGBA')
img.putalpha(alpha)
img = img.crop(img.getbbox())
# đặt vào canvas vuông có lề ~4% như icon chuẩn
S = max(img.size)
pad = int(S * 0.04)
canvas = Image.new('RGBA', (S + 2 * pad, S + 2 * pad), (0, 0, 0, 0))
canvas.paste(img, (pad + (S - img.width) // 2, pad + (S - img.height) // 2), img)
canvas.resize((1024, 1024), Image.LANCZOS).save(ROOT / 'build' / 'icon.png')
canvas.resize((256, 256), Image.LANCZOS).save(ROOT / 'src' / 'renderer' / 'icon.png')
canvas.resize((64, 64), Image.LANCZOS).save(ROOT / 'src' / 'renderer' / 'drag.png')
print('ok', canvas.size)
