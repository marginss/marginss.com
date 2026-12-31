"""Exercise the hosted chart against deterministic API responses, with no server."""
from datetime import datetime
import json
from pathlib import Path

from playwright.sync_api import sync_playwright


root = Path(__file__).resolve().parents[1]
site = "https://portfolio.test/"
api = site + "api/tokens"
initial = {"from": "2026-01-01", "through": "2026-12-30", "days": {"2026-12-30": 5}}
styles = "\n".join((root / name).read_text() for name in ("style.css", "controls.css", "calendars.css"))
html = ((root / "page.html").read_text().replace("/*STYLES*/", styles)
        .replace("/*DATA*/", "window.snapshots=" + json.dumps({"commits": initial, "tokens": initial}))
        .replace("/*SCRIPTS*/", (root / "calendars.js").read_text()))
now = datetime.fromisoformat("2026-12-31T10:00:00+00:00")
captured = int(now.timestamp() * 1000)


def check(browser, width, theme):
    p = browser.new_page(viewport={"width": width, "height": 840}, color_scheme=theme,
                         timezone_id="America/Chicago", reduced_motion="reduce", has_touch=width < 500)
    p.set_default_timeout(5000)
    p.clock.install(time=now)
    errors = []
    requests = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    response = None

    def serve(route):
        if route.request.url == site:
            route.fulfill(content_type="text/html", body=html)
        elif route.request.url == api:
            requests.append(route.request.url)
            assert route.request.method == "GET" and not route.request.post_data
            assert not route.request.header_value("cookie") and not route.request.header_value("referer")
            if response is None:
                route.fulfill(status=503, body="Unavailable")
            else:
                route.fulfill(json=response)
        elif route.request.url.endswith(("/geist.woff2", "/github.svg", "/sparkle-fill.svg")):
            route.fulfill(path=root / "assets" / route.request.url.rsplit("/", 1)[1])
        else:
            route.abort()

    def update(snapshot, expected, state="fresh"):
        nonlocal response
        response = snapshot
        with p.expect_response(api):
            p.evaluate("window.dispatchEvent(new Event('online'))")
        p.wait_for_function("""([expected, state]) => {
            const chart = document.querySelector('.tokens')
            return chart.dataset.sync === state && chart.querySelector('strong').ariaLabel === expected
        }""", arg=[expected, state])

    p.route("**/*", serve)
    p.context.add_cookies([{"name": "sample", "value": "omit", "url": site}])
    with p.expect_response(api):
        p.goto(site)
    chart = p.locator(".tokens")
    summary = chart.locator(".cal-summary")
    assert summary.get_attribute("aria-label") == "5 AI tokens in 2026"
    assert "Snapshot" in summary.get_attribute("aria-description")
    fresh = {**initial, "through": "2026-12-31", "capturedAt": captured,
             "days": {"2026-12-31": 11000000003, "2026-01-01": 4},
             "commits": {"2026-12-30": 5, "2026-12-31": 2}}
    update(fresh, "11,000,000,007 AI tokens in 2026")
    assert p.locator(".commits strong").get_attribute("aria-label") == "7 contributions in 2026"
    # A day five times larger must look clearly different.
    update({**fresh, "capturedAt": captured + 500, "days": {"2026-12-28": 1000000000, "2026-12-29": 2500000000,
            "2026-12-30": 5000000000}}, "8,500,000,000 AI tokens in 2026")
    lights = chart.locator("[data-day]").evaluate_all("""cells => {
        const paint = document.createElement('canvas').getContext('2d', {willReadFrequently: true})
        return cells.slice(-5).map(cell => {
            paint.clearRect(0, 0, 1, 1)
            paint.fillStyle = getComputedStyle(cell.querySelector('i')).backgroundColor
            paint.fillRect(0, 0, 1, 1)
            const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
            return .2126 * r + .7152 * g + .0722 * b
        })
    }""")
    _, one, half, five, _ = lights
    assert min(abs(one - half), abs(half - five)) > 25, lights
    assert chart.locator(".cal-legend").inner_text().split() == ["0", "5B"]
    assert chart.locator("h2").evaluate("e => getComputedStyle(e, '::after').content") == "none"
    fresh["capturedAt"] += 700
    update(fresh, "11,000,000,007 AI tokens in 2026")
    summary.tap() if width < 500 else summary.hover()
    assert summary.evaluate("el => getComputedStyle(el, '::after').content.includes('11,000,000,007')")
    p.keyboard.press("Escape")
    assert summary.evaluate("el => getComputedStyle(el, '::after').content === 'none'")
    chart.locator(".cal-mode button").last.click()
    assert chart.locator(".cal-column").count() == 12
    day = chart.locator("[data-day]").last
    day.click()
    pinned = day.element_handle()
    fresh["capturedAt"] += 1000
    fresh["days"]["2026-12-31"] += 1
    expected = "11,000,000,008 AI tokens all time"
    update(fresh, expected)
    assert pinned.evaluate("el => el.matches(':focus.cal-pinned')")
    assert chart.locator(".cal-reading").inner_text() == "11,000,000,004"
    p.keyboard.press("ArrowLeft")
    selected = chart.locator(".cal-current").element_handle()
    fresh["capturedAt"] += 1000
    fresh["days"]["2026-12-30"] = 2
    fresh["days"]["2026-11-30"] = 6
    expected = "11,000,000,016 AI tokens all time"
    update(fresh, expected)
    assert selected.evaluate("el => el.matches(':focus.cal-current')")
    assert chart.locator(".cal-reading").inner_text() == "6"
    label = chart.locator(".cal-date").text_content()
    assert label == "Nov 2026", label
    update({**fresh, "capturedAt": captured + 3000, "days": {"2026-02-31": 99}}, expected, "stale")
    update(None, expected, "stale")
    assert "Last synced" in summary.get_attribute("aria-description")
    chart.locator(".cal-mode button").first.click()
    assert chart.locator("strong").get_attribute("aria-label") == "11,000,000,016 AI tokens in 2026"
    # The visible chart polls once per minute. A hidden tab waits for resume.
    response = {**fresh, "capturedAt": captured + 60000, "days": {"2026-12-31": 18}}
    with p.expect_response(api):
        p.clock.fast_forward(60000)
    p.wait_for_selector('.tokens[data-sync="fresh"] strong[aria-label="18 AI tokens in 2026"]')
    seen = len(requests)
    p.evaluate("Object.defineProperty(document,'hidden',{value:true,configurable:true})")
    p.clock.fast_forward(11 * 60000)
    assert len(requests) == seen
    with p.expect_response(api):
        p.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
    p.wait_for_selector('.tokens[data-sync="stale"] strong[aria-label="18 AI tokens in 2026"]')
    # Midnight in Berlin while the viewer's time zone is still on Dec 31.
    midnight = datetime.fromisoformat("2026-12-31T23:01:00+00:00")
    p.clock.set_fixed_time(midnight)
    update({"from": "2027-01-01", "through": "2027-01-01", "days": {"2027-01-01": 23},
            "capturedAt": int(midnight.timestamp() * 1000)}, "23 AI tokens in 2027")
    assert chart.locator("[data-day]").count() == 1
    # Commits keep the old year until GitHub's first sync of the new one.
    assert p.locator(".commits strong").get_attribute("aria-label") == "7 contributions in 2026"
    update({"from": "2027-01-01", "through": "2027-01-01", "days": {"2027-01-01": 24}, "commits": {},
            "past": {"tokens": {"2026-08": 100, "2026-12": 900}, "commits": {"2026-12": 82}},
            "capturedAt": int(midnight.timestamp() * 1000) + 1000}, "24 AI tokens in 2027")
    assert p.locator(".commits strong").get_attribute("aria-label") == "0 contributions in 2027"
    assert chart.locator(".cal-mode button").first.inner_text() == "2027"
    for name, total in (("tokens", "1,024 AI tokens"), ("commits", "82 contributions")):
        panel = p.locator("." + name)
        panel.locator(".cal-mode button").last.click()
        assert panel.locator("strong").get_attribute("aria-label") == total + " all time"
        assert panel.locator(".cal-months").inner_text().split()[-2:] == ["Dec", "2027"]
        panel.locator(".cal-mode button").first.click()
    # Several years of history mark each January instead of every month.
    long = {f"{y}-{m:02}": 1 for y in range(2024, 2027) for m in range(1, 13)}
    chart.locator(".cal-mode button").last.click()
    update({"from": "2027-01-01", "through": "2027-01-01", "days": {"2027-01-01": 24}, "commits": {},
            "past": {"tokens": long, "commits": {}},
            "capturedAt": int(midnight.timestamp() * 1000) + 2000}, "60 AI tokens all time")
    assert chart.locator(".cal-column").count() == 37
    assert chart.locator(".cal-months").inner_text().split() == ["2024", "2025", "2026", "2027"]
    assert chart.locator(".cal-months").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    assert not errors, errors
    print("OK", width, theme)
    p.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--disable-webgl"])
    for width, theme in [(1366, "light"), (320, "dark")]:
        check(browser, width, theme)
    browser.close()
