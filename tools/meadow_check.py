"""Verify the archive at its production URL with offline request interception."""
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


project = Path(__file__).resolve().parents[1]
url = 'https://marginss.com/meadow'
csp = "default-src 'self'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"


def check(browser, root, width, height, size):
    page = browser.new_page(viewport=dict(width=width, height=height), offline=True,
                            has_touch=width < 500, reduced_motion='reduce')
    page.set_default_timeout(10000)
    errors = []
    seen = set()

    def serve(route):
        resource = urlsplit(route.request.url)
        path = 'meadow/index.html' if resource.path == '/meadow' else resource.path.lstrip('/')
        if (resource.netloc != 'marginss.com' or not path.startswith('meadow/') or
                '..' in path.split('/') or not (root / path).is_file()):
            errors.append(resource.path)
            return route.abort()
        seen.add(path)
        route.fulfill(path=root / path, headers={'Content-Security-Policy': csp})

    page.route('**/*', serve)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.goto(url)
    page.wait_for_selector('.hero.ready.inked')
    assert page.locator('link[rel=canonical]').get_attribute('href') == url
    assert {'meadow/home.css', 'meadow/clouds.webp', 'meadow/blades-v2.bin', 'meadow/geist.woff2'} <= seen
    assert page.locator('canvas.field').evaluate('el => el.width >= 300 && el.height > 0')
    assert page.locator('#footer').is_visible()
    button = page.locator('#reopen')
    button.tap() if width < 500 else button.click()
    assert page.locator('#projects h3').inner_text() == 'Night Ride'
    assert page.locator('.project-stage .visit').first.get_attribute('href') == 'https://marginss.com/nightride/'
    assert page.locator('.project-stage use').evaluate('el => el.getBBox().width > 0')
    assert 'meadow/previews/night-ride-songs.webp' in seen
    assert not any(path.endswith('.mp4') for path in seen)
    page.emulate_media(reduced_motion='no-preference')
    page.wait_for_function("() => document.querySelector('.project-art video')?.currentTime > 0")
    assert f'meadow/previews/night-ride-songs-{size}.mp4' in seen
    page.keyboard.press('Escape')
    page.wait_for_selector('#projects', state='hidden')
    assert button.is_visible() and not errors, errors
    page.close()
    print('OK Meadow', width, height, size)


if __name__ == '__main__':
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        if len(sys.argv) > 1:
            root = Path(sys.argv[1]).resolve()
        else:
            root = Path(temp)
            subprocess.run(['node', '--input-type=module', '-e',
                            "import {packageMeadow} from './tools/meadow.mjs'; packageMeadow(process.argv[1])",
                            temp], cwd=project, check=True, timeout=30)
        browser = pw.chromium.launch(args=['--disable-webgl'])
        check(browser, root, 1366, 768, 1600)
        check(browser, root, 390, 844, 960)
        browser.close()
