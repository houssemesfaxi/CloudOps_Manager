"""Exports aws-architecture.html to a PNG (report, slides) and an animated GIF.

Needs Google Chrome, and: pip install playwright pillow
"""
import io
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = (HERE / "aws-architecture.html").as_uri()
SIZE = {"width": 1200, "height": 930}
FRAME_MS = 80
SECONDS = 24  # 6 steps x 4 s, see STEPS and STEP_SECONDS in the page
WORKERS = 4


def still():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport=SIZE, device_scale_factor=2)
        page.goto(PAGE + "?still")
        page.locator("#stage").screenshot(path=HERE / "aws-architecture.png")
        browser.close()


def capture(indexes):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport=SIZE)
        page.goto(PAGE + "?export")
        assert page.evaluate("TOTAL") == SECONDS, "update SECONDS"
        shots = []
        for i in indexes:
            page.evaluate("t => renderAt(t)", i * FRAME_MS / 1000)
            shots.append(page.screenshot())
        browser.close()
        return shots


if __name__ == "__main__":
    count = SECONDS * 1000 // FRAME_MS
    size = -(-count // WORKERS)
    parts = [range(i, min(i + size, count)) for i in range(0, count, size)]
    with ProcessPoolExecutor(WORKERS) as pool:
        shots = [s for part in pool.map(capture, parts) for s in part]
    still()
    frames = [Image.open(io.BytesIO(s)).convert("RGB") for s in shots]

    # One palette for the whole animation, taken from every step: no flicker.
    samples = frames[25 :: count // 6]
    sheet = Image.new("RGB", (SIZE["width"], SIZE["height"] * len(samples)))
    for i, frame in enumerate(samples):
        sheet.paste(frame, (0, SIZE["height"] * i))
    palette = sheet.quantize(256, method=Image.Quantize.MAXCOVERAGE)
    frames = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    frames[0].save(HERE / "aws-architecture.gif", save_all=True, append_images=frames[1:],
                   duration=FRAME_MS, loop=0, optimize=False)
    print(f"{count} frames, {SECONDS} s")
