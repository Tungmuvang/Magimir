"""Vẽ icon TMV PhotoPick: mũ bucket vàng đội trên máy ảnh.

Chạy: python3 build/make_icon.py  (cần Pillow)
Tạo build/icon.png (1024px) và src/renderer/icon.png, src/renderer/drag.png.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

S = 2048  # vẽ ở 2x rồi thu nhỏ để khử răng cưa
HERE = os.path.dirname(os.path.abspath(__file__))


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def vgradient(size, top, bottom):
    w, h = size
    g = Image.new('RGBA', size)
    d = ImageDraw.Draw(g)
    for y in range(h):
        d.line([(0, y), (w, y)], fill=lerp(top, bottom, y / max(1, h - 1)))
    return g


def rounded_mask(size, box, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle(box, radius=r, fill=255)
    return m


def shape_mask(size, draw_fn):
    m = Image.new('L', size, 0)
    draw_fn(ImageDraw.Draw(m))
    return m


def paste_gradient(canvas, mask, top, bottom, bbox=None):
    g = vgradient(canvas.size, top, bottom) if bbox is None else None
    if bbox is not None:
        x0, y0, x1, y1 = bbox
        g = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
        g.paste(vgradient((x1 - x0, y1 - y0), top, bottom), (x0, y0))
    canvas.paste(g, (0, 0), mask)


def bezier(p0, p1, p2, n=60):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]
        pts.append((x, y))
    return pts


def k(v):
    return int(v * S / 1024)


def main():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

    # ---- Nền bo góc kiểu icon macOS ----
    bg_box = (k(64), k(64), k(960), k(960))
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((k(64), k(84), k(960), k(980)), radius=k(200), fill=(0, 0, 0, 120))
    img = Image.alpha_composite(img, shadow.filter(ImageFilter.GaussianBlur(k(18))))
    paste_gradient(img, rounded_mask((S, S), bg_box, k(200)), (38, 66, 104, 255), (14, 24, 40, 255), bbox=bg_box)
    # vầng sáng phía sau mũ
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((k(250), k(170), k(774), k(560)), fill=(255, 200, 60, 70))
    glow = glow.filter(ImageFilter.GaussianBlur(k(70)))
    glow.putalpha(Image.composite(glow.getchannel('A'), Image.new('L', (S, S), 0), rounded_mask((S, S), bg_box, k(200))))
    img = Image.alpha_composite(img, glow)

    d = ImageDraw.Draw(img)

    # ---- Máy ảnh ----
    body = (k(190), k(500), k(834), k(872))
    sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((body[0], body[1] + k(24), body[2], body[3] + k(24)), radius=k(80), fill=(0, 0, 0, 150))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(k(20))))
    paste_gradient(img, rounded_mask((S, S), body, k(80)), (70, 76, 88, 255), (34, 37, 44, 255), bbox=body)
    d = ImageDraw.Draw(img)
    # dải da nhám
    d.rounded_rectangle((k(190), k(650), k(834), k(800)), radius=k(10), fill=(28, 30, 35, 255))
    for x in range(k(200), k(830), k(14)):
        d.line([(x, k(654)), (x, k(796))], fill=(36, 39, 45, 255), width=k(3))
    # tay cầm bên phải
    d.rounded_rectangle((k(744), k(540), k(834), k(872)), radius=k(60), fill=(24, 26, 31, 255))
    # đèn nháy / cửa sổ ngắm
    d.rounded_rectangle((k(226), k(592), k(316), k(634)), radius=k(10), fill=(190, 205, 220, 255))
    d.rounded_rectangle((k(232), k(598), k(310), k(628)), radius=k(8), fill=(120, 140, 165, 255))
    # đèn đỏ
    d.ellipse((k(700), k(598), k(728), k(626)), fill=(235, 70, 60, 255))

    # ống kính
    cx, cy = k(512), k(718)
    for r, col in [(184, (18, 19, 22, 255)), (168, (88, 94, 106, 255)), (150, (30, 32, 37, 255)), (126, (60, 64, 72, 255)), (110, (12, 13, 16, 255))]:
        d.ellipse((cx - k(r), cy - k(r), cx + k(r), cy + k(r)), fill=col)
    # vạch trên vòng ống kính
    for i in range(36):
        a = i * math.tau / 36
        r0, r1 = k(152), k(166)
        d.line([(cx + r0 * math.cos(a), cy + r0 * math.sin(a)), (cx + r1 * math.cos(a), cy + r1 * math.sin(a))], fill=(50, 54, 62, 255), width=k(3))
    # mặt kính
    glass = (cx - k(96), cy - k(96), cx + k(96), cy + k(96))
    paste_gradient(img, shape_mask((S, S), lambda m: m.ellipse(glass, fill=255)), (40, 90, 160, 255), (10, 20, 45, 255), bbox=glass)
    d = ImageDraw.Draw(img)
    d.ellipse((cx - k(54), cy - k(54), cx + k(54), cy + k(54)), fill=(8, 14, 30, 255))
    # phản chiếu
    hl = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    hd.ellipse((cx - k(70), cy - k(78), cx - k(10), cy - k(30)), fill=(255, 255, 255, 170))
    hd.ellipse((cx + k(30), cy + k(30), cx + k(56), cy + k(56)), fill=(255, 255, 255, 90))
    img = Image.alpha_composite(img, hl.filter(ImageFilter.GaussianBlur(k(4))))
    d = ImageDraw.Draw(img)

    # ---- Mũ bucket vàng ----
    Y1, Y2, Y3 = (255, 214, 51, 255), (245, 184, 0, 255), (214, 150, 0, 255)
    # bóng đổ của vành mũ lên máy ảnh
    sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((k(180), k(520), k(844), k(640)), fill=(0, 0, 0, 150))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(k(16))))

    # vành mũ: hình bầu dục cong xuống
    # vành mũ bucket: dốc xuống từ chân thân mũ, mép dưới cong
    brim = [(k(312), k(452))] + bezier((k(312), k(452)), (k(230), k(500)), (k(160), k(574))) + \
        bezier((k(160), k(574)), (k(512), k(660)), (k(864), k(574))) + \
        bezier((k(864), k(574)), (k(794), k(500)), (k(712), k(452))) + \
        bezier((k(712), k(452)), (k(512), k(500)), (k(312), k(452)))
    bbox = (k(150), k(440), k(874), k(640))
    paste_gradient(img, shape_mask((S, S), lambda m: m.polygon(brim, fill=255)), Y2, Y3, bbox=bbox)
    d = ImageDraw.Draw(img)
    # đường chỉ may trên vành
    stitch = bezier((k(196), k(570)), (k(512), k(638)), (k(828), k(570)), n=40)
    for i in range(0, len(stitch) - 1, 2):
        d.line([stitch[i], stitch[i + 1]], fill=(170, 115, 0, 255), width=k(5))

    # thân mũ (crown)
    crown = bezier((k(312), k(470)), (k(330), k(270)), (k(372), k(246))) + \
        bezier((k(372), k(246)), (k(512), k(200)), (k(652), k(246))) + \
        bezier((k(652), k(246)), (k(694), k(270)), (k(712), k(470)))
    crown += bezier((k(712), k(470)), (k(512), k(516)), (k(312), k(470)))
    cb = (k(310), k(200), k(714), k(522))
    paste_gradient(img, shape_mask((S, S), lambda m: m.polygon(crown, fill=255)), Y1, Y2, bbox=cb)
    d = ImageDraw.Draw(img)
    # đường may đỉnh mũ
    d.line(bezier((k(372), k(262)), (k(512), k(300)), (k(652), k(262))), fill=(214, 160, 0, 255), width=k(6))
    # dải băng mũ
    band = bezier((k(326), k(400)), (k(512), k(440)), (k(698), k(400))) + bezier((k(704), k(468)), (k(512), k(512)), (k(320), k(468)))
    d.polygon(band, fill=(31, 52, 84, 255))
    # chữ TMV trên băng mũ
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', k(60))
    except OSError:
        font = ImageFont.load_default()
    txt = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(txt).text((k(512), k(452)), 'TMV', font=font, fill=(255, 214, 51, 255), anchor='mm')
    img = Image.alpha_composite(img, txt)
    # ánh sáng trên thân mũ
    hl = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(hl).ellipse((k(390), k(270), k(450), k(360)), fill=(255, 245, 200, 70))
    img = Image.alpha_composite(img, hl.filter(ImageFilter.GaussianBlur(k(18))))

    out = img.resize((1024, 1024), Image.LANCZOS)
    out.save(os.path.join(HERE, 'icon.png'))
    rdir = os.path.join(HERE, '..', 'src', 'renderer')
    out.resize((256, 256), Image.LANCZOS).save(os.path.join(rdir, 'icon.png'))
    out.resize((64, 64), Image.LANCZOS).save(os.path.join(rdir, 'drag.png'))


if __name__ == '__main__':
    main()
