"""生成手机端启动图标：桌面端同款像素史蒂夫头像 + 青绿底。

用法（在 mobile 目录下）：
    python tools/gen_launcher_icons.py

输出：
    android/app/src/main/res/mipmap-*/ic_launcher.png          传统方形圆角图标
    android/app/src/main/res/mipmap-*/ic_launcher_round.png    传统圆形图标
    android/app/src/main/res/mipmap-*/ic_launcher_foreground.png  自适应图标前景
对应 XML（mipmap-anydpi-v26、drawable/ic_launcher_background）由仓库维护，不在此生成。
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT.parent / "steve-pet" / "assets" / "icons" / "steve-head-preview.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

BG_TOP = (56, 176, 162)     # #38B0A2
BG_BOTTOM = (34, 122, 112)  # #227A70

DENSITIES = {
    "mdpi": 1.0,
    "hdpi": 1.5,
    "xhdpi": 2.0,
    "xxhdpi": 3.0,
    "xxxhdpi": 4.0,
}


def load_head() -> Image.Image:
    im = Image.open(SRC).convert("RGBA")
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    return im


def gradient(size: int) -> Image.Image:
    bg = Image.new("RGBA", (size, size))
    px = bg.load()
    for y in range(size):
        t = y / max(1, size - 1)
        r = round(BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t)
        g = round(BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t)
        b = round(BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b, 255)
    return bg


def rounded_mask(size: int, radius_ratio: float) -> Image.Image:
    # 4x 超采样让圆角边缘平滑
    scale = 4
    big = Image.new("L", (size * scale, size * scale), 0)
    d = ImageDraw.Draw(big)
    d.rounded_rectangle(
        [0, 0, size * scale - 1, size * scale - 1],
        radius=round(size * scale * radius_ratio),
        fill=255,
    )
    return big.resize((size, size), Image.LANCZOS)


def circle_mask(size: int) -> Image.Image:
    scale = 4
    big = Image.new("L", (size * scale, size * scale), 0)
    d = ImageDraw.Draw(big)
    d.ellipse([0, 0, size * scale - 1, size * scale - 1], fill=255)
    return big.resize((size, size), Image.LANCZOS)


def paste_head(canvas: Image.Image, head: Image.Image, head_size: int, cy_ratio: float = 0.5) -> None:
    w = head_size
    h = round(head_size * head.height / head.width)
    resized = head.resize((w, h), Image.LANCZOS)
    x = (canvas.width - w) // 2
    y = round(canvas.height * cy_ratio - h / 2)
    # 像素头下方加一点柔和投影，避免贴在背景上发飘
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([x + 4, y + 8, x + w + 4, y + h + 8], radius=max(2, w // 14), fill=(10, 40, 36, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(max(1.5, w / 22)))
    canvas.alpha_composite(shadow)
    canvas.alpha_composite(resized, (x, y))


def main() -> None:
    head = load_head()
    for name, factor in DENSITIES.items():
        folder = RES / f"mipmap-{name}"
        folder.mkdir(parents=True, exist_ok=True)

        # 传统图标：48dp
        legacy = round(48 * factor)
        canvas = gradient(legacy)
        paste_head(canvas, head, round(legacy * 0.62), 0.5)
        icon = Image.new("RGBA", (legacy, legacy), (0, 0, 0, 0))
        icon.paste(canvas, (0, 0), rounded_mask(legacy, 0.225))
        icon.save(folder / "ic_launcher.png")

        round_icon = Image.new("RGBA", (legacy, legacy), (0, 0, 0, 0))
        round_icon.paste(canvas, (0, 0), circle_mask(legacy))
        round_icon.save(folder / "ic_launcher_round.png")

        # 自适应前景：108dp，中心安全区 66dp（约 61%）
        fg = round(108 * factor)
        fg_img = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
        paste_head(fg_img, head, round(fg * 0.52), 0.5)
        fg_img.save(folder / "ic_launcher_foreground.png")
        print(f"{name}: legacy={legacy} foreground={fg}")


if __name__ == "__main__":
    main()