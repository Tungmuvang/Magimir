# -*- coding: utf-8 -*-
"""
Tạo phụ đề .ass karaoke cho video "Anh Độ Mixi" (1204).
- Chữ đổi màu theo nhịp (karaoke fill từng ký tự, nảy nhẹ khi hát tới).
- Chữ nào ngân dài (đánh dấu held=True) sẽ uốn lượn dạng sóng từng ký tự.

CÁCH CHỈNH THỜI GIAN:
  1. Sửa mốc "start" (giây) của từng câu và thời lượng (giây) từng chữ trong LYRICS.
  2. Chạy:  python make_sub.py
     -> ra mixi_1204_16x9.ass (video ngang) và mixi_1204_9x16.ass (video dọc)
  OFFSET dùng để dời toàn bộ sub sớm/muộn hơn (giây, có thể âm).

Cần font "Baloo 2 ExtraBold" đã cài trên máy (kèm theo thư mục fonts/).
PIL (pip install pillow) là tuỳ chọn: có thì căn chữ chính xác hơn.
"""
import math, os

OFFSET = 0.0

# (start_giây, [(chữ, thời_lượng_giây, ngân_dài?), ...])
# Dấu cách được tự thêm trước mỗi chữ; tham số thứ 4 = "" để dính liền chữ trước (vd "Mi"+"xi").
LYRICS = [
    (0.50, [("Na", .45), ("na", .45), ("na", .45), ("na~", 1.60, True)]),
    (4.00, [("Anh", .40), ("Phùng", .45), ("Thanh", .45), ("Độ", 1.80, True)]),
    (7.20, [("Anh", .40), ("Độ", .45), ("Mi", .35), ("xi", 1.40, True, "")]),
    (10.0, [("Phùng", .40), ("Thanh", .40), ("Độ,", .55), ("anh", .35), ("Độ", .40),
            ("Mi", .35), ("xi", 1.20, True, "")]),
    (14.0, [("Cảm", .40), ("ơn", .40), ("anh,", .55), ("anh", .35), ("Độ", .40),
            ("Mi", .35), ("xi", 1.20, True, "")]),
    (18.0, [("Phùng", .40), ("Thanh", .40), ("Độ,", .55), ("anh", .35), ("Độ", .40),
            ("Mi", .35), ("xi", 1.20, True, "")]),
    (22.0, [("Yeah!", 1.00, True), ("Yeah!", 1.00, True), ("Anh", .35), ("Độ", .40),
            ("Mi", .35), ("xi!", .90, False, "")]),
    (27.0, [("Anh", .45), ("Độ", .55), ("Mi", .40), ("xi", 2.40, True, "")]),
]

FONT_NAME = "Baloo 2 ExtraBold"
HERE = os.path.dirname(os.path.abspath(__file__))
FONT_FILE = os.path.join(HERE, "fonts", "Baloo2-ExtraBold.ttf")
CELL_RATIO = 1.574          # (winAscent+winDescent)/unitsPerEm của Baloo 2

# Màu (ASS dùng &HBBGGRR)
WHITE = "&HFFFFFF&"
GOLD = "&H2BD3FF&"          # vàng #FFD32B
PINK = "&HB04CFF&"          # hồng #FF4CB0 (viền khi ngân)
OUTLINE = "&H3A1420&"       # tím than #20143A

# ---------- đo độ rộng ký tự ----------
_pil = None
try:
    from PIL import ImageFont
    if os.path.exists(FONT_FILE):
        _pil = FONT_FILE
except Exception:
    pass

def text_width(s, fs):
    em = fs / CELL_RATIO
    if _pil:
        f = ImageFont.truetype(_pil, 200)
        try:
            f.set_variation_by_name("ExtraBold")
        except Exception:
            pass
        return f.getlength(s) * em / 200
    # ước lượng khi không có PIL
    w = 0
    for c in s:
        if c == " ": w += .26
        elif c in "iIl!.,'": w += .27
        elif c in "mMwW": w += .85
        elif c.isupper(): w += .66
        else: w += .54
    return w * em

def ts(t):
    t = max(0, t)
    cs = int(round(t * 100))
    return "%d:%02d:%02d.%02d" % (cs // 360000, cs // 6000 % 60, cs // 100 % 60, cs % 100)

def ms(t):
    return int(round(t * 1000))

# ---------- dựng file ----------
def build(W, H, fs, y_base, out):
    events = []
    for start, words in LYRICS:
        start += OFFSET
        # tách chuỗi hiển thị thành ký tự kèm thời điểm hát
        chars = []  # (char, t_on, t_off, held, word_index)
        t = start
        for i, w in enumerate(words):
            txt, dur = w[0], w[1]
            held = len(w) > 2 and w[2]
            sep = w[3] if len(w) > 3 else (" " if i else "")
            for c in sep:
                chars.append((c, t, t, False, -1))
            n = len(txt)
            # chữ ngân: tô màu nhanh rồi ngân; chữ thường: tô đều theo thời lượng
            fill = min(dur, .35) if held else dur
            for k, c in enumerate(txt):
                a = t + fill * k / n
                b = t + fill * (k + 1) / n
                chars.append((c, a, b, held, i, t + dur))
            t += dur
        end_sing = t
        line_in = start - 0.35
        line_out = end_sing + 0.45

        full = "".join(c[0] for c in chars)
        total_w = text_width(full, fs)
        x = (W - total_w) / 2
        # nếu dòng quá rộng (video dọc) thì thu nhỏ
        scale = 1.0
        if total_w > W * 0.92:
            scale = W * 0.92 / total_w
            x = (W - total_w * scale) / 2
        f_s = fs * scale

        prefix = ""
        for idx, ch in enumerate(chars):
            c = ch[0]
            prefix_w = text_width(prefix, f_s)
            prefix += c
            if c == " ":
                continue
            cw = text_width(c, f_s)
            cx = x + prefix_w + cw / 2
            a, b, held = ch[1], ch[2], ch[3]
            word_end = ch[5] if len(ch) > 5 else b
            on = ms(a - line_in)
            off = ms(b - line_in)
            # xuất hiện: rơi nhẹ từ trên xuống + mờ dần, so le theo ký tự
            stagger = idx * 12
            base = (r"{\an5\fs%d\fad(0,180)\alpha&HFF&\t(%d,%d,\alpha&H00&)"
                    r"\1c%s\3c%s" % (round(f_s), stagger, stagger + 160, WHITE, OUTLINE))
            # karaoke: tô vàng + nảy
            kara = (r"\t(%d,%d,\1c%s\fscx118\fscy118)\t(%d,%d,\fscx100\fscy100)"
                    % (on, max(on + 1, off), GOLD, max(on + 1, off), max(on + 1, off) + 140))

            if not held:
                events.append((line_in, line_out,
                               "%s\\pos(%.1f,%.1f)%s}%s" % (base, cx, y_base, kara, c)))
                continue

            # ---- ký tự ngân dài: sóng uốn lượn ----
            amp = f_s * 0.16                 # biên độ sóng
            period = 0.62                    # giây mỗi chu kỳ
            phase_k = idx * 0.9              # lệch pha giữa các ký tự -> sóng chạy ngang
            w_start = a                      # bắt đầu lượn khi hát tới
            w_end = word_end + 0.25
            # đoạn trước khi lượn (đứng yên)
            events.append((line_in, w_start,
                           "%s\\pos(%.1f,%.1f)}%s" % (base, cx, y_base, c)))
            steps = max(2, int((w_end - w_start) / (period / 8)))
            seg = (w_end - w_start) / steps

            def y_at(tt):
                # biên độ tăng dần rồi giảm ở cuối cho mượt
                ramp = min(1, (tt - w_start) / 0.25) * min(1, (w_end - tt) / 0.3 + 0.0)
                return y_base - amp * ramp * math.sin(2 * math.pi * (tt - w_start) / period + phase_k)

            for s in range(steps):
                t0 = w_start + s * seg
                t1 = t0 + seg
                st = (r"{\an5\fs%d\1c%s\3c%s\move(%.1f,%.1f,%.1f,%.1f)"
                      % (round(f_s), GOLD, OUTLINE, cx, y_at(t0), cx, y_at(t1)))
                # nghiêng nhẹ theo sóng + viền hồng phát sáng khi ngân
                rot = -6 * math.cos(2 * math.pi * (t0 - w_start) / period + phase_k)
                glow = r"\3c%s\bord7\blur1.5" % PINK
                if s == 0:
                    st += r"\fscx112\fscy112\t(0,140,\fscx104\fscy104%s)\frz%.1f" % (glow, rot)
                else:
                    st += r"\fscx104\fscy104%s\frz%.1f" % (glow, rot)
                if s == steps - 1:
                    st += r"\t(0,%d,\fscx100\fscy100\frz0\3c%s\bord6\blur0.6)" % (ms(seg), OUTLINE)
                events.append((t0, t1, st + "}" + c))
            # sau khi lượn xong: đứng yên tới hết dòng
            events.append((w_end, line_out,
                           r"{\an5\fs%d\1c%s\3c%s\pos(%.1f,%.1f)\fad(0,180)}%s"
                           % (round(f_s), GOLD, OUTLINE, cx, y_base, c)))

    head = f"""[Script Info]
Title: Anh Do Mixi - 1204
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Kara,{FONT_NAME},{fs},&H00FFFFFF,&H00FFFFFF,&H003A1420,&H96000000,0,0,0,0,100,100,0,0,1,6,4,5,20,20,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    with open(out, "w", encoding="utf-8-sig") as f:
        f.write(head)
        for s, e, txt in events:
            if e - s < 0.005:
                continue
            f.write("Dialogue: 0,%s,%s,Kara,,0,0,0,,%s\n" % (ts(s), ts(e), txt))
    print("Đã tạo", out, "-", len(events), "dòng")

if __name__ == "__main__":
    build(1920, 1080, 140, 920, os.path.join(HERE, "mixi_1204_16x9.ass"))
    build(1080, 1920, 120, 1450, os.path.join(HERE, "mixi_1204_9x16.ass"))
