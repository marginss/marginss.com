"""Calendar interaction checks using the generated offline file and its real snapshots."""
from base64 import b64decode
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).resolve().parents[1].joinpath("index.html").as_uri()


def check_heatmaps(page):
    """Compare visible day marks in device pixels, independently of their hit areas."""
    measurements = page.locator('.calendar').evaluate_all("""charts => charts.map(chart => {
        const grid = chart.querySelector('.cal-days').getBoundingClientRect()
        return [...chart.querySelectorAll('.cal-days i')].map(mark => {
            const r = mark.getBoundingClientRect()
            return [r.left-grid.left, r.top-grid.top, r.width, r.height].map(n => n*devicePixelRatio)
        })
    })""")
    sizes, gaps = set(), set()
    for cells in measurements:
        for _, _, w, h in cells:
            assert abs(w-round(w)) < .001 and abs(w-h) < .001 and w > 0, (w, h)
            sizes.add(round(w))
        for axis in (0, 1):
            starts = sorted({round(cell[axis], 3) for cell in cells})
            gaps.update(b-a-round(cells[0][2]) for a,b in zip(starts, starts[1:]))
    assert len(sizes) == len(gaps) == 1 and min(gaps) > 0, (sizes, gaps)


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--disable-webgl"])
    # At this fractional font size, leaving the animated strips in place shifted the 9 by 1px.
    p=browser.new_page(viewport=dict(width=1212,height=900),offline=True)
    p.goto(url)
    p.wait_for_selector(".tokens .cal-count")
    p.evaluate("document.fonts.ready")
    totals=p.locator(".cal-count").all()
    assert len(totals)==2
    normal=[total.screenshot(animations="disabled") for total in totals]
    p.emulate_media(reduced_motion="reduce")
    assert normal==[total.screenshot() for total in totals], "Totals differ with reduced motion"
    p.close()
    for width,height,theme in [(1440,900,"light"),(1366,768,"dark"),(390,844,"light"),(320,640,"dark")]:
        errors = []
        p=browser.new_page(viewport=dict(width=width,height=height),offline=True,
                           device_scale_factor={1366:1.25, 390:3}.get(width, 1),
                           has_touch=width<500,color_scheme=theme)
        p.set_default_timeout(4000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.goto(url)
        p.wait_for_selector(".cal-days button")
        check_heatmaps(p)
        if width>1000:
            # The gallery extends the page, while the initial desktop view still fits both charts.
            assert p.locator('#activity').evaluate("el => el.getBoundingClientRect().bottom <= innerHeight")
        for group,other in [('commits','tokens'),('tokens','commits')]:
            chart=p.locator('.'+group)
            chart.scroll_into_view_if_needed()
            # The self-contained page must embed each chart's heading icon.
            mark=chart.locator('.cal-source')
            asset='github.svg' if group=='commits' else 'sparkle-fill.svg'
            assert b64decode(mark.get_attribute('src').split(',',1)[1]) == (
                Path(__file__).resolve().parents[1] / 'assets' / asset).read_bytes()
            assert mark.evaluate('img => img.complete && img.naturalWidth > 0')
            p.emulate_media(reduced_motion="no-preference")
            day_motion = chart.locator('.cal-days [data-day]').nth(45)
            day_motion.hover()
            p.wait_for_function("""el => {
                const mark = el.querySelector('i')
                return getComputedStyle(mark).transform !== 'none'
            }""", arg=day_motion.element_handle())
            motion_transform = day_motion.locator('i').evaluate("e => getComputedStyle(e).transform")
            assert motion_transform != "none"
            p.mouse.move(0, 0)
            p.wait_for_function("""el => getComputedStyle(el.querySelector('i')).transform === 'none'""",
                                arg=day_motion.element_handle())
            day_motion.focus()
            assert day_motion.locator('i').evaluate("e => getComputedStyle(e).transform !== 'none'")
            p.emulate_media(reduced_motion="reduce")
            mode=chart.locator('.cal-mode button')
            year_total=chart.locator('strong').get_attribute('aria-label')
            chart.locator('[data-day]').last.focus()
            p.keyboard.press('ArrowLeft')
            assert chart.locator('.cal-date').is_visible()
            assert chart.locator('h2').evaluate('h => h.scrollWidth <= h.clientWidth')
            p.keyboard.press('Escape')
            if width>1000:
                chart.locator('.cal-best').click()
                assert chart.locator('.cal-pinned').count()==1
                assert chart.locator('.cal-best').get_attribute('aria-pressed')=='true'
                assert p.locator('.cal-current').count()==1
                chart.locator('.cal-best').click()
                assert not p.locator('.cal-current').count()
                assert chart.locator('.cal-best').get_attribute('aria-pressed')=='false'
            assert mode.first.inner_text().isdigit() and mode.last.inner_text()=='All time'
            assert not chart.locator('.cal-months button').count()
            mode.last.click()
            assert mode.last.get_attribute('aria-pressed')=='true'
            assert p.locator('.'+other+' .cal-mode button').first.get_attribute('aria-pressed')=='true'
            assert chart.locator('.cal-column').count()>=12
            assert chart.locator('.cal-period').is_hidden()
            assert chart.locator('strong').get_attribute('aria-label').endswith(' all time')
            assert chart.locator('.cal-months').evaluate("""el => [...el.children].every((e,i,all) => {
                const r=document.createRange(); r.selectNodeContents(e)
                const q=all[i+1] && document.createRange(); q?.selectNodeContents(all[i+1])
                return !q || r.getBoundingClientRect().right < q.getBoundingClientRect().left
            })"""), 'Month labels overlap'
            chart.locator('[data-day]').last.click()
            p.keyboard.press('ArrowLeft')
            assert chart.locator('.cal-current').get_attribute('data-day')==str(chart.locator('[data-day]').count()-2)
            p.keyboard.press('Escape')
            cells=chart.locator('[data-day]')
            if width<500:
                # A continuous touch gesture should select only its destination.
                client=p.context.new_cdp_session(p)
                def finger(action,cell=None):
                    touches=[]
                    if cell is not None:
                        r=cell.bounding_box()
                        touches.append(dict(x=r['x']+r['width']/2, y=r['y']+r['height']/2))
                    client.send('Input.dispatchTouchEvent',dict(type='touch'+action,touchPoints=touches))
                finger("Start",cells.nth(1))
                for i in range(2,10):
                    finger("Move", cells.nth(i))
                finger("End")
                p.wait_for_timeout(150)
                assert cells.nth(9).evaluate("e => e.classList.contains('cal-pinned')")
                assert p.locator('.cal-current').count()==1
                p.keyboard.press('Escape')
            mode.first.click()
            assert chart.locator('strong').get_attribute('aria-label')==year_total
            mode.last.click()
            assert mode.last.get_attribute('aria-pressed')=='true'
            mode.first.click()
            if width>1000:
                day=chart.locator('[data-day]').nth(45)
                base=chart.bounding_box()
                day.hover()
                p.wait_for_timeout(120)
                assert chart.bounding_box()==base
                assert chart.locator('.cal-reading').is_visible()
                assert chart.locator('.cal-date').inner_text() in day.get_attribute('aria-label')
                assert chart.locator('.cal-reading').inner_text() in day.get_attribute('aria-label')
                assert chart.locator('.cal-current').count()==1
                assert p.locator('.'+other+' .cal-current').count()==0
                day.click()
                assert chart.locator('.cal-pinned').count()==1
                mode.last.click()
                assert not chart.locator('.cal-current').count()
                assert chart.locator('strong').is_visible()
                mode.first.click()
        assert not errors,errors
        print("OK",width,theme)
        p.close()
    browser.close()
