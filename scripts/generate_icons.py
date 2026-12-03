"""Generate exact 16x16, 48x48, and 128x128 RGBA PNG icons without external dependencies."""

from pathlib import Path
import struct
import zlib


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _encode_png(width: int, height: int, rgba_rows: list[bytes]) -> bytes:
    raw = b"".join(b"\x00" + row for row in rgba_rows)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(raw, level=9))
        + _png_chunk(b"IEND", b"")
    )


def _blend(dst: tuple[int, int, int, int], src: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    sa = src[3] / 255.0
    da = dst[3] / 255.0
    out_a = sa + da * (1.0 - sa)
    if out_a <= 0:
        return (0, 0, 0, 0)
    r = int(round((src[0] * sa + dst[0] * da * (1.0 - sa)) / out_a))
    g = int(round((src[1] * sa + dst[1] * da * (1.0 - sa)) / out_a))
    b = int(round((src[2] * sa + dst[2] * da * (1.0 - sa)) / out_a))
    return (r, g, b, int(round(out_a * 255)))


def _inside_rounded_rect(x: float, y: float, x0: float, y0: float, x1: float, y1: float, radius: float) -> bool:
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + radius), x1 - radius)
    cy = min(max(y, y0 + radius), y1 - radius)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= radius * radius


def render_icon(size: int) -> bytes:
    rows: list[bytes] = []
    margin = size * 0.06
    radius = size * 0.24
    cx = size / 2.0
    cy = size / 2.0

    # 2x2 supersampling for crisp edges
    samples = (-0.25, 0.25)

    for py in range(size):
        row = bytearray()
        for px in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in samples:
                for sx in samples:
                    x = px + 0.5 + sx
                    y = py + 0.5 + sy
                    pixel = (0, 0, 0, 0)

                    # Dark obsidian-crimson rounded background
                    if _inside_rounded_rect(x, y, margin, margin, size - margin, size - margin, radius):
                        t = y / size
                        bg_r = int(28 + (185 - 28) * (1.0 - t * 0.7))
                        bg_g = int(18 + (28 - 18) * (1.0 - t * 0.8))
                        bg_b = int(32 + (36 - 32) * (1.0 - t * 0.7))
                        pixel = (bg_r, bg_g, bg_b, 255)

                    # Inner foil pack silhouette (clean white/gold card pack with top seal)
                    pack_w = size * 0.44
                    pack_h = size * 0.58
                    px0, px1 = cx - pack_w / 2.0, cx + pack_w / 2.0
                    py0, py1 = cy - pack_h / 2.0, cy + pack_h / 2.0
                    if _inside_rounded_rect(x, y, px0, py0, px1, py1, size * 0.07):
                        pixel = _blend(pixel, (248, 250, 252, 245))
                        # Top tear band
                        if y < py0 + pack_h * 0.22:
                            pixel = _blend(pixel, (245, 158, 11, 255))

                    # Center crimson diamond emblem inside pack
                    dx = abs(x - cx) / (size * 0.14)
                    dy = abs(y - (cy + size * 0.05)) / (size * 0.16)
                    if dx + dy <= 1.0:
                        pixel = _blend(pixel, (220, 38, 38, 255))

                    for i in range(4):
                        acc[i] += pixel[i]

            row.extend(int(round(v / 4.0)) for v in acc)
        rows.append(bytes(row))

    return _encode_png(size, size, rows)


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    icons_dir = root / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)

    for size in (16, 48, 128):
        out = icons_dir / f"icon-{size}.png"
        out.write_bytes(render_icon(size))
        print(f"Created {out} ({size}x{size}, {out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
