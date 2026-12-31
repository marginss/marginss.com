"""Check the chart selectors, navigation and project actions against their rendered backgrounds."""
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright


def luminance(rgb):
    def linear(channel):
        c = channel / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return sum(weight * linear(c) for weight, c in zip((.2126, .7152, .0722), rgb))


def label_contrast(image):
    # The median captures the actual surface behind the glyphs, including clouds.
    pixels = sorted(luminance(image.getpixel((x, y))) + .05
                    for y in range(image.height) for x in range(image.width))
    background = pixels[len(pixels)//2]
    return max(pixels[-1]/background, background/pixels[0]), background


def check_tabs(control, selected, context):
    buttons = control.locator('button')
    assert buttons.nth(selected).get_attribute('aria-pressed') == 'true', context
    assert buttons.nth(1-selected).get_attribute('aria-pressed') == 'false', context
    labels, rules = [], []
    for index in range(2):
        image = Image.open(BytesIO(buttons.nth(index).screenshot(animations="disabled"))).convert("RGB")
        middle, center = image.height//2, image.width//2
        text, _ = label_contrast(image.crop((8, middle-9, image.width-8, middle+9)))
        assert text >= 4.5, (context, index, "label", text)
        labels.append(text)
        # The rule sits below the word, clear of its descenders and of focus outlines.
        rule, _ = label_contrast(image.crop((center-12, middle+10, center+12, middle+19)))
        rules.append(rule)
    # Color alone must not carry the state. Only the selected word has a rule.
    assert rules[selected] >= 3, (context, "faint selection", rules)
    assert rules[1-selected] < 1.3, (context, "misplaced selection", rules)
    return min(labels), rules[selected]


def check_actions(page, width, theme):
    def check_label(control, minimum=4.5):
        im = Image.open(BytesIO(control.screenshot(animations="disabled"))).convert("RGB")
        ratio, _ = label_contrast(im)
        assert ratio >= minimum, (theme, width, control.get_attribute('aria-label') or control.inner_text(), ratio)
        return ratio

    page.emulate_media(reduced_motion="reduce")
    nav = page.locator('nav a')
    ratios = [check_label(link) for link in nav.all()]
    page.locator("#projects").click()
    page.wait_for_function("() => document.querySelector('#projects').getAttribute('aria-current') === 'location'")
    ratios.extend(check_label(link) for link in nav.all())
    cards = page.locator('#gallery .project')
    assert cards.count() >= 3
    for card in cards.all():
        card.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
        title = card.locator('.project-links h3 a')
        source = card.locator('a.source')
        assert title.is_visible() and source.is_visible()
        assert card.evaluate("el => el.scrollWidth <= el.clientWidth")
        ratios.append(check_label(card.locator('p').first))
        for action, minimum in ((title, 4.5), (source, 3)):
            ratios.append(check_label(action, minimum))
            if width > 500:
                action.hover()
                ratios.append(check_label(action, minimum))
    return min(ratios)


url = Path(__file__).resolve().parents[1].joinpath("index.html").as_uri()
with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--disable-webgl"])
    for theme in ("light", "dark"):
        for width, height in ((1366, 768), (320, 640)):
            p = browser.new_page(viewport=dict(width=width, height=height),
                                 color_scheme=theme, has_touch=width < 500, offline=True)
            p.set_default_timeout(5000)
            p.goto(url)
            p.wait_for_selector(".cal-count")
            p.evaluate("document.fonts.ready")
            assert p.locator("html").get_attribute("data-theme") == theme
            results = []
            for group in ("commits", "tokens"):
                control = p.locator(f".{group} .cal-mode")
                for index in (0, 1):
                    if index:
                        button = control.locator("button").last
                        button.tap() if width < 500 else button.click()
                    if width > 500:
                        control.locator("button").nth(1-index).hover()
                    results.append(check_tabs(control, index, (theme, width, group, index)))
            actions = check_actions(p, width, theme)
            print(theme, width, "minimum label %.1f, indicator %.1f, action %.1f" %
                  (min(t for t, _ in results), min(m for _, m in results), actions))
            p.close()
    browser.close()
