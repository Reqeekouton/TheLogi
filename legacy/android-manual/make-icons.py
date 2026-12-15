#!/usr/bin/env python3
"""把 android/icon-src.webp 生成安卓各密度启动图标。改图只需换源文件重跑。"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'icon-src.webp')
SIZES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}

img = Image.open(SRC).convert('RGBA')
side = min(img.size)
img = img.crop(((img.width - side) // 2, (img.height - side) // 2,
                (img.width + side) // 2, (img.height + side) // 2))

for dpi, px in SIZES.items():
    d = os.path.join(ROOT, 'res', 'mipmap-' + dpi)
    os.makedirs(d, exist_ok=True)
    out = os.path.join(d, 'ic_launcher.png')
    img.resize((px, px), Image.LANCZOS).save(out, optimize=True)
    print('%-10s %3dpx  %s' % (dpi, px, os.path.relpath(out, ROOT)))
