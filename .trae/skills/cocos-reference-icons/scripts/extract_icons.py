#!/usr/bin/env python3
"""按 JSON 区域配置从参考截图提取透明图标。

依赖：Pillow、numpy、scipy。坐标均为原图像素，box 为 [x0, y0, x1, y1]，
其中 x1、y1 不包含在裁剪范围内。每次处理新参考图都必须重新核对坐标。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
SAFE_NAME = re.compile(r"^[A-Za-z0-9_-]+$")


def parse_color(value: str) -> tuple[int, int, int]:
    if not HEX_COLOR.match(value):
        raise ValueError(f"color 必须是 #RRGGBB，当前为 {value!r}")
    return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))


def load_config(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as f:
        cfg = json.load(f)
    regions = cfg.get("regions")
    if not isinstance(regions, dict) or not regions:
        raise ValueError("配置必须包含非空 regions 对象")
    for name, region in regions.items():
        if not SAFE_NAME.match(name):
            raise ValueError(f"图标名只能包含字母、数字、下划线和连字符：{name!r}")
        box = region.get("box")
        if not (isinstance(box, list) and len(box) == 4 and all(isinstance(v, int) for v in box)):
            raise ValueError(f"{name}.box 必须是四个整数")
        x0, y0, x1, y1 = box
        if x0 < 0 or y0 < 0 or x1 <= x0 or y1 <= y0:
            raise ValueError(f"{name}.box 无效：{box}")
        if region.get("select", "seeds") == "seeds":
            seeds = region.get("seeds")
            if not (isinstance(seeds, list) and seeds):
                raise ValueError(f"{name} 使用 seeds 选择时至少需要一个种子点")
    return cfg


def selected_mask(
    luminance: np.ndarray,
    region: dict,
    threshold: float,
) -> np.ndarray:
    hard = luminance > threshold
    labels, count = ndimage.label(hard)
    selected = np.zeros_like(hard)
    method = region.get("select", "seeds")

    if method == "all":
        min_area = int(region.get("minArea", 2))
        sizes = ndimage.sum(hard, labels, range(1, count + 1))
        for index, area in enumerate(sizes, 1):
            if area >= min_area:
                selected |= labels == index
        return selected

    if method != "seeds":
        raise ValueError(f"不支持的 select 方式：{method!r}")

    x0, y0, _, _ = region["box"]
    search_radius = int(region.get("seedRadius", 3))
    for seed in region["seeds"]:
        if not (isinstance(seed, list) and len(seed) == 2):
            raise ValueError(f"种子点必须是 [x, y]：{seed!r}")
        sx, sy = seed
        best_label = 0
        best_lum = -1.0
        for dy in range(-search_radius, search_radius + 1):
            for dx in range(-search_radius, search_radius + 1):
                xx = sx - x0 + dx
                yy = sy - y0 + dy
                if 0 <= xx < labels.shape[1] and 0 <= yy < labels.shape[0]:
                    label = int(labels[yy, xx])
                    if label > 0 and luminance[yy, xx] > best_lum:
                        best_lum = float(luminance[yy, xx])
                        best_label = label
        if best_label == 0:
            raise ValueError(
                f"种子点 [{sx}, {sy}] 附近没有高于阈值 {threshold} 的连通区域；"
                "请放大参考图后重新标点或调低 threshold"
            )
        selected |= labels == best_label
    return selected


def extract_one(
    source: Image.Image,
    name: str,
    region: dict,
    defaults: dict,
) -> Image.Image:
    x0, y0, x1, y1 = region["box"]
    if x1 > source.width or y1 > source.height:
        raise ValueError(f"{name}.box 超出参考图 {source.width}x{source.height}")

    rgb = np.asarray(source.crop((x0, y0, x1, y1)).convert("RGB"), dtype=np.float32)
    luminance = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    threshold = float(region.get("threshold", defaults.get("threshold", 92)))
    selected = selected_mask(luminance, region, threshold)

    dilation = int(region.get("dilation", defaults.get("dilation", 2)))
    allowed = ndimage.binary_dilation(selected, iterations=dilation)
    bg = float(region.get("bg", defaults.get("bg", 22)))
    fg = float(region.get("fg", defaults.get("fg", 242)))
    gamma = float(region.get("gamma", defaults.get("gamma", 0.85)))
    min_alpha = float(region.get("minAlpha", defaults.get("minAlpha", 0.055)))
    if fg <= bg:
        raise ValueError(f"{name} 的 fg 必须大于 bg")

    alpha = np.clip((luminance - bg) / (fg - bg), 0.0, 1.0)
    alpha = np.power(alpha, gamma)
    alpha[~allowed] = 0.0
    alpha[alpha < min_alpha] = 0.0

    color = parse_color(region.get("color", defaults.get("color", "#FFF4DA")))
    rgba = np.zeros((luminance.shape[0], luminance.shape[1], 4), dtype=np.uint8)
    rgba[:, :, :3] = color
    rgba[:, :, 3] = np.round(alpha * 255.0).astype(np.uint8)

    ys, xs = np.where(rgba[:, :, 3] > 0)
    if len(xs) == 0:
        raise ValueError(f"{name} 没有提取到可见像素")
    pad = int(region.get("padding", defaults.get("padding", 2)))
    cx0 = max(0, int(xs.min()) - pad)
    cx1 = min(rgba.shape[1], int(xs.max()) + pad + 1)
    cy0 = max(0, int(ys.min()) - pad)
    cy1 = min(rgba.shape[0], int(ys.max()) + pad + 1)
    crop = Image.fromarray(rgba[cy0:cy1, cx0:cx1], "RGBA")

    canvas_size = int(region.get("canvas", defaults.get("canvas", 96)))
    scale = float(region.get("scale", defaults.get("scale", 2.2)))
    max_sprite = canvas_size - 8
    fit_scale = min(scale, max_sprite / crop.width, max_sprite / crop.height)
    nw = max(1, round(crop.width * fit_scale))
    nh = max(1, round(crop.height * fit_scale))
    crop = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    canvas.alpha_composite(crop, ((canvas_size - nw) // 2, (canvas_size - nh) // 2))
    return canvas


def write_preview(icons: dict[str, Image.Image], path: Path) -> None:
    names = list(icons)
    columns = min(3, max(1, len(names)))
    rows = (len(names) + columns - 1) // columns
    cell_w, cell_h = 220, 240
    sheet = Image.new("RGB", (columns * cell_w, rows * cell_h), (16, 13, 11))
    draw = ImageDraw.Draw(sheet)
    for index, (name, icon) in enumerate(icons.items()):
        col, row = index % columns, index // columns
        x = col * cell_w + cell_w // 2
        y = row * cell_h + 105
        shown = icon.resize((160, 160), Image.Resampling.NEAREST)
        sheet.paste(shown, (x - 80, y - 80), shown)
        draw.text((col * cell_w + 16, row * cell_h + 205), name, fill=(255, 240, 210))
    sheet.save(path)


def main() -> int:
    parser = argparse.ArgumentParser(description="从参考截图提取 Cocos 透明图标")
    parser.add_argument("--image", required=True, type=Path, help="参考截图路径")
    parser.add_argument("--config", required=True, type=Path, help="区域配置 JSON")
    parser.add_argument("--out", required=True, type=Path, help="输出目录，建议先使用临时目录")
    parser.add_argument("--prefix", default="", help="输出文件名前缀，例如 stat_")
    parser.add_argument("--overwrite", action="store_true", help="允许覆盖已存在的 PNG")
    args = parser.parse_args()

    source = Image.open(args.image)
    cfg = load_config(args.config)
    args.out.mkdir(parents=True, exist_ok=True)
    icons: dict[str, Image.Image] = {}

    for name, region in cfg["regions"].items():
        icon = extract_one(source, name, region, cfg.get("defaults", {}))
        target = args.out / f"{args.prefix}{name}.png"
        if target.exists() and not args.overwrite:
            raise FileExistsError(f"输出已存在，确认可覆盖后加 --overwrite：{target}")
        icon.save(target)
        icons[name] = icon
        print(f"[ok] {target}")

    preview = args.out / "_preview.png"
    if preview.exists() and not args.overwrite:
        raise FileExistsError(f"预览已存在，确认可覆盖后加 --overwrite：{preview}")
    write_preview(icons, preview)
    print(f"[preview] {preview}")
    print("请先检查预览是否完整、是否带入数字或文字，再复制到 Cocos 资源目录。")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, FileExistsError, FileNotFoundError, json.JSONDecodeError) as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(2)
