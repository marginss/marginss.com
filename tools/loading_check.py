"""Check that scenery below the fold waits for the visible page, then still appears."""
import mimetypes
from pathlib import Path

from playwright.sync_api import sync_playwright


dist = Path(__file__).resolve().parents[1] / "dist"
site = "https://portfolio.test/"
LATE = ("/grass", "/blades", "/clouds", "/ride-cover", "/meadow-cover", "/train-cover")


def check(browser, width, height, hold):
    p = browser.new_page(viewport={"width": width, "height": height}, reduced_motion="reduce")
    asked, errors = [], []
    p.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        path = route.request.url.removeprefix(site.rstrip("/")) or "/"
        asked.append(path)
        # A held image keeps the load event from firing, as a slow network would.
        if hold and "github-avatar" in path:
            return held.append(route)
        file = dist / ("index.html" if path == "/" else path.lstrip("/"))
        if file.is_file():
            route.fulfill(path=file, content_type=mimetypes.guess_type(file)[0] or "application/octet-stream")
        else:
            route.fulfill(status=404)

    held = []
    p.route("**/*", serve)
    late = lambda: [path for path in asked if any(name in path for name in LATE)]
    p.goto(site, wait_until="domcontentloaded")
    if hold == "scroll":
        # Reaching the grass early must not wait for the rest of the page.
        p.evaluate("scrollTo({top:document.body.scrollHeight, behavior:'instant'})")
    elif hold:
        p.wait_for_timeout(400)
        # Laptops already show the top of the covers. On phones they wait too.
        early = [path for path in late() if width < 500 or not path.endswith('.webp') or 'clouds' in path]
        assert not early, early
        held.pop().fulfill(path=dist / held_file())
    p.wait_for_function("document.querySelector('canvas').width > 300")
    if hold == "scroll":
        assert held, "The page finished loading before the check"
        held.pop().fulfill(path=dist / held_file())
    p.wait_for_function("[...document.querySelectorAll('video')].every(v => v.poster)")
    p.wait_for_function("getComputedStyle(document.querySelector('.clouds')).backgroundImage !== 'none'")
    p.wait_for_function("[...document.images].every(i => i.complete && i.naturalWidth)")
    for name in LATE:
        assert any(name in path for path in asked), name
    assert len(late()) == len(set(late())), late()
    assert not errors, errors
    p.close()
    print("OK loading", width, height, hold or "")


def held_file():
    return next((dist / "assets").glob("github-avatar.*")).relative_to(dist)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    # Common sizes, where the grass starts out of view.
    check(browser, 1440, 900, "load")
    check(browser, 390, 700, "load")
    check(browser, 1366, 600, "scroll")
    # A very tall window shows everything at once.
    check(browser, 1440, 2600, None)
    browser.close()
