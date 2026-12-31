"""Offline smoke tests for the standalone file. Requires Python Playwright."""
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).resolve().parents[1].joinpath("index.html").as_uri()
with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--disable-webgl"])
    for width, height in [(1440,900), (1366,768), (910,800), (768,950), (390,844), (320,640)]:
        errors = []
        p = browser.new_page(viewport={"width":width,"height":height}, has_touch=width<500, color_scheme="light", reduced_motion="reduce", offline=True)
        p.set_default_timeout(4000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("request", lambda r: errors.append(r.url[:70]) if r.url.startswith("http") else None)
        p.goto(url)
        p.wait_for_selector(".cal-days button")
        assert p.evaluate("document.body.scrollWidth <= innerWidth && [...document.images].every(i=>i.complete && i.naturalWidth)")
        theme_icon = p.locator("#theme .theme-icon")
        theme = p.locator('#theme')
        assert theme.get_attribute('aria-label') == 'Switch to dark mode'
        assert theme_icon.is_visible() and theme_icon.get_attribute('aria-hidden') == 'true'
        moon, sun = theme_icon.locator('.theme-moon'), theme_icon.locator('.theme-sun')
        assert moon.is_visible() and sun.is_hidden()
        theme_size = theme.bounding_box()
        icons = p.locator(".socials a")
        assert icons.evaluate_all("els => els.map(e => [e.ariaLabel, e.href, e.target])") == [
            ["GitHub", "https://github.com/marginss", "_blank"],
            ["X", "https://x.com/", "_blank"],
            ["Email", "mailto:me@marginss.com", ""],
        ]
        # Exercise the actual links offline without opening new tabs or a mail app.
        p.locator(".socials").evaluate("row => row.addEventListener('click', e => e.preventDefault())")
        def labels():
            return icons.evaluate_all("""els => els.filter(e =>
              getComputedStyle(e, '::after').visibility === 'visible'
            ).map(e => e.dataset.hint)""")
        if width >= 500:
            icons.first.click()
            icons.nth(1).hover()
            assert labels() == ["X"]
            icons.last.hover()
            assert labels() == ["Email"]
            assert icons.last.locator("svg").evaluate("e => getComputedStyle(e).transform === 'none'")
            p.mouse.move(0,0)
            assert labels() == []
            p.keyboard.press("Tab")
            assert labels() == ["X"]
            icons.last.hover()
            assert labels() == ["Email"]
            p.mouse.move(0,0)
            assert labels() == ["X"]
            if width == 1440:
                p.locator("h1").click()  # Leave keyboard focus before testing pointer-only motion.
                p.emulate_media(reduced_motion="no-preference")
                for i, name in enumerate(["GitHub", "X", "Email"]):
                    button = icons.nth(i)
                    bounds = button.bounding_box()
                    button.hover()
                    glyph = button.locator(':scope > :first-child')
                    assert glyph.evaluate("e => getComputedStyle(e).animationName") == ['cat-tilt','x-tick','send'][i]
                    assert glyph.evaluate("e => getComputedStyle(e).transform !== 'none'")
                    assert button.bounding_box() == bounds
                    assert labels() == [name]
                    p.wait_for_function("() => !document.querySelector('.socials .playing')")
                    assert glyph.evaluate("e => getComputedStyle(e).transform === 'none'")
                    assert button.evaluate("e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'")
                    assert button.bounding_box() == bounds
                assert icons.last.locator("svg path:not(.trail)").evaluate("e => getComputedStyle(e).transform === 'none'")
                p.mouse.move(0,0)
                assert labels() == []
                p.emulate_media(reduced_motion="reduce")
        else:
            icons.first.tap()
            assert labels() == ["GitHub"]
            icons.last.tap()
            assert labels() == ["Email"]
        # The gallery is always in the page flow and can be reached without navigation.
        home = p.locator('nav a[href="#home"]')
        projects = p.locator('nav a#projects[href="#gallery"]')
        # Selection starts on activation, even before native smooth scrolling.
        p.locator('nav').evaluate("""nav => {
            nav.addEventListener('click', event => {
                window.navChange = {
                    selected: nav.querySelector('[aria-current]') === event.target.closest('a'),
                    gliding: nav.getAnimations({subtree:true}).some(a =>
                        a.effect.pseudoElement === '::before' && a.transitionProperty === 'transform')
                }
            })
        }""")
        def check_indicator():
            assert p.locator('nav').evaluate("""nav => {
                const link = nav.querySelector('[aria-current]').getBoundingClientRect()
                const box = getComputedStyle(nav, '::before')
                const x = nav.getBoundingClientRect().left + new DOMMatrix(box.transform).m41
                return Math.abs(link.x - x) < 1 && Math.abs(link.width - parseFloat(box.width)) < 1
            }""")
        gallery = p.locator('#gallery')
        cards = gallery.locator('.project')
        assert not p.locator('dialog#gallery, #gallery input, .ride-controls, .play-ride').count()
        assert gallery.is_visible() and cards.count() >= 3
        assert gallery.evaluate("""el => el.getBoundingClientRect().top >=
            document.querySelector('.tech').getBoundingClientRect().bottom &&
            el.scrollWidth <= el.clientWidth""")
        columns = 3 if width >= 901 else 2 if width >= 620 else 1
        bounds = [card.bounding_box() for card in cards.all()]
        for i, card in enumerate(cards.all()):
            box = bounds[i]
            assert 0 <= box['x'] and box['x']+box['width'] <= width
            if i % columns:
                prev = bounds[i-1]
                assert box['y'] == prev['y'] and box['x'] >= prev['x']+prev['width']
            if i >= columns:
                above = bounds[i-columns]
                assert box['x'] == above['x'] and box['y'] >= above['y']+above['height']
            assert card.locator('.project-links h3 a[href]').inner_text().strip()
            assert card.locator('p').first.inner_text().strip()
            assert card.locator('a.source[href^="https://github.com/marginss/"]').count() == 1

        def return_home():
            home.tap() if width < 500 else home.click()
            p.wait_for_function("""() => scrollY < 1 &&
                document.querySelector('nav [href="#home"]').getAttribute('aria-current') === 'location'""")
            check_indicator()

        projects.tap() if width < 500 else projects.click()
        assert p.evaluate("window.navChange") == dict(selected=True, gliding=False)
        p.wait_for_function("""() => scrollY > 0 &&
            document.querySelector('#projects').getAttribute('aria-current') === 'location'""")
        check_indicator()
        assert gallery.locator('h2').first.evaluate("""el => {
            const r = el.getBoundingClientRect()
            const nav = document.querySelector('header').getBoundingClientRect()
            return r.top >= nav.bottom && r.top < nav.bottom + 100 && r.bottom < innerHeight
        }""")
        videos = gallery.locator('video')
        assert videos.count() >= 2
        assert videos.evaluate_all('vs => vs.every(v => v.paused && v.muted && v.loop && v.playsInline && !v.controls)')
        if width in (1440,390):
            # Return to the top, then exercise autoplay and looping after navigating back.
            return_home()
            p.emulate_media(reduced_motion="no-preference")
            projects.tap() if width < 500 else projects.click()
            assert p.evaluate("window.navChange") == dict(selected=True, gliding=True)
            video = gallery.locator('.ride-preview video')
            p.wait_for_function("() => document.querySelector('.ride-preview video').currentTime > .1")
            assert video.evaluate("v=>v.videoWidth===960 && v.videoHeight===600 && v.duration===16")
            video.evaluate("v=>{v.currentTime=v.duration-.25}")
            p.wait_for_function("""() => {
                const v = document.querySelector('.ride-preview video')
                return !v.paused && !v.seeking && v.currentTime > .05 && v.currentTime < 2
            }""")
            p.emulate_media(reduced_motion="reduce")
            p.wait_for_function("() => [...document.querySelectorAll('#gallery video')].every(v => v.paused)")
            # With reduced motion, silent previews remain manually playable.
            for selector in ('.ride-preview', '.meadow-preview', '.train-preview'):
                preview = gallery.locator(selector)
                preview.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
                preview.tap() if width < 500 else preview.click()
                p.wait_for_function("""selector => {
                    const v = document.querySelector(selector + ' video')
                    return !v.paused && v.currentTime > .1
                }""", arg=selector)
                preview.tap() if width < 500 else preview.click()
                assert preview.locator('video').evaluate("v=>v.paused")
            return_home()
            # Manual scrolling also updates the active nav link.
            gallery.evaluate("el => el.scrollIntoView({behavior:'instant'})")
            p.wait_for_function("() => document.querySelector('#projects').getAttribute('aria-current') === 'location'")
        return_home()
        theme.tap() if width < 500 else theme.click()
        assert theme.get_attribute('aria-label') == 'Switch to light mode'
        assert theme_icon.is_visible() and theme.bounding_box() == theme_size
        assert sun.is_visible() and moon.is_hidden()
        assert theme_icon.evaluate('icon => !icon.getAnimations().length')
        p.reload()
        assert p.locator("html").get_attribute("data-theme")=="dark"
        p.wait_for_selector(".cal-days button")
        if p.locator(".commits .cal-period").is_visible() and p.locator(".commits .cal-period button").first.is_enabled():
            p.locator(".commits .cal-period button").first.click()
            assert "Jan" in p.locator(".commits .cal-period").inner_text()
            p.locator(".commits .cal-period button").last.click()
        cell=p.locator(".commits [data-day]").last
        if width<500:
            cell.tap()
        else:
            for chart in ("tokens", "commits"):
                hovered=p.locator(f".{chart} [data-day]").last
                hovered.hover()
                assert hovered.evaluate("e=>e.classList.contains('cal-current')")
                assert p.locator(".cal-current").count()==1
                assert p.locator(f".{chart} .cal-reading").is_visible()
                assert p.locator(f".{chart} .cal-date").inner_text() in hovered.get_attribute("aria-label")
            p.mouse.move(0,0)
            assert p.locator(".cal-current").count()==0
            cell.click()
        assert p.locator(".cal-current").count()==1
        assert cell.evaluate("e=>e.classList.contains('cal-current')")
        assert p.locator(".commits .cal-reading").is_visible()
        p.keyboard.press("Escape")
        assert p.locator(".commits .cal-reading").is_hidden()
        cell.focus()
        if int(cell.get_attribute("data-day"))>=7:
            p.keyboard.press("ArrowLeft")
            assert p.locator(".cal-current").count()==1
            assert p.locator(".commits .cal-current:focus").count()==1
        stack=p.locator('.tech')
        items=stack.locator('li')
        for item in (items.first, items.last):
            if width<500:
                box=item.bounding_box()
                assert box['width']>=38 and box['height']>=44
                item.tap()
            else:
                item.hover()
            assert stack.locator('h2').inner_text()=='Tech stack'
            assert stack.locator('.is-current').count()==1
            assert item.get_attribute('data-hint')==item.locator('img').get_attribute('alt')
            assert item.evaluate("""e => {
                const hint = getComputedStyle(e, '::after')
                return hint.visibility === 'visible' && hint.backgroundColor === 'rgba(0, 0, 0, 0)'
                    && hint.boxShadow === 'none' && hint.borderStyle === 'none'
            }""")
            assert item.locator('img').evaluate("e => getComputedStyle(e).transform === 'none'")
            assert p.evaluate("document.body.scrollWidth <= innerWidth")
            assert stack.locator('h2').bounding_box()['height']<24
        if width>=500:
            p.mouse.move(0,0)
            items.first.focus()
            p.keyboard.press('Tab')
            assert stack.locator('.is-current').get_attribute('data-hint')=='HTML5'
            items.last.hover()
            p.mouse.move(0,0)
            assert stack.locator('.is-current').get_attribute('data-hint')=='HTML5'
            p.keyboard.press('Escape')
            assert stack.locator('.is-current').count()==0
            if width==1440:
                stack.locator('h2').click()
                p.emulate_media(reduced_motion="no-preference")
                items.last.hover()
                p.wait_for_function("""() => {
                  const logo = document.querySelector('.tech .is-current img')
                  return logo && new DOMMatrix(getComputedStyle(logo).transform).m42 === -3
                }""")
                p.mouse.move(0,0)
                assert stack.locator('.is-current').count()==0
                p.emulate_media(reduced_motion="reduce")
        p.locator("canvas").scroll_into_view_if_needed()
        p.wait_for_function("document.querySelector('canvas').width > 300")
        p.wait_for_timeout(150)
        assert p.evaluate("document.querySelector('canvas').getContext('2d').getImageData(10,document.querySelector('canvas').height-2,1,1).data[3]>0")
        assert not errors, errors
        print("OK", width, height)
        p.close()
    browser.close()
