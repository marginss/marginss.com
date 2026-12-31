(() => {
  const root = document.querySelector('#activity')
  const { commits, tokens } = window.snapshots
  const online = location.protocol === 'https:' ||
    (location.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname))
  const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' })
  const updated = new Intl.DateTimeFormat('en-US', {
    timeZone:'Europe/Berlin', year:'numeric', month:'short', day:'numeric',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZoneName:'short'
  })
  const stamp = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' })
  const month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' })
  const number = new Intl.NumberFormat('en-US')
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 4 })
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>'
  let narrow, active, pinned
  function clear() {
    if (!active) return
    active.classList.remove('cal-current','cal-pinned')
    const panel = active.closest('.calendar')
    panel.classList.remove('inspecting')
    panel.querySelector('.cal-best').setAttribute('aria-pressed','false')
    pinned = active = null
  }

  // Each source owns its year. Calculate indices in UTC so local time and
  // daylight saving never shift a Berlin calendar date into a different cell.
  function seriesFor(source) {
    const year = Number(source.through.slice(0, 4))
    const day = 86400000
    const first = Date.UTC(year, 0, 1)
    const offset = new Date(first).getUTCDay()
    const monthStart = m => (Date.UTC(year, m, 1) - first) / day
    const weeks = (start, end) => Math.ceil((monthStart(end) + offset) / 7) - Math.floor((monthStart(start) + offset) / 7)
    const length = monthStart(12)
    const date = i => new Date(first + i * day)
    const values = Array.from({ length }, (_, i) => {
      const d = date(i).toISOString().slice(0, 10)
      return d < source.from || d > source.through ? null : source.days[d] ?? 0
    })
    const last = values.findLastIndex(n => n !== null)
    const lastMonth = date(Math.max(0,last)).getUTCMonth()
    // Color follows the amount, relative to the busiest day. The square root
    // keeps small days visible while 1B and 5B stay clearly apart.
    const max = Math.max(...values)
    const level = n => n ? Math.sqrt(n / max) : 0
    const label = i => stamp.format(date(i))
    return {year, monthStart, offset, weeks, date, values, last, lastMonth, level, label, all:monthsFor(source)}
  }

  // Every month on record, with at least a year of room on the axis.
  function monthsFor(source) {
    const index = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1
    const totals = new Map()
    for (const [key, n] of [...Object.entries(source.past ?? {}), ...Object.entries(source.days)]) {
      if (n) totals.set(index(key), (totals.get(index(key)) ?? 0) + n)
    }
    const end = index(source.through)
    const start = Math.min(end - 11, ...totals.keys())
    const values = Array.from({length:end - start + 1}, (_, i) => totals.get(start + i) ?? 0)
    const date = i => new Date(Date.UTC(Math.floor((start + i) / 12), (start + i) % 12, 1))
    return {start, date, values, last:values.length - 1, level:n => n ? 1 : 0,
      label:i => month.format(date(i)) + ' ' + date(i).getUTCFullYear()}
  }

  // Place a strength from 0 to 1 between two neighboring stops of the palette.
  function paint(el, strength) {
    const stop = strength ? Math.min(4, Math.floor(strength * 4) + 1) : 0
    if (el.dataset.level !== String(stop)) el.dataset.level = stop
    el.style.setProperty('--mix', stop ? ((strength * 4 - stop + 1) * 100).toFixed(1) + '%' : '0%')
  }

  function calendar(id, title, source, iconPath, attribution) {
    let data = seriesFor(source)
    const noun = id === 'tokens' ? 'AI tokens' : 'contributions'
    const format = id === 'tokens' ? compact : number
    const panel = document.createElement('section')
    panel.className = 'calendar ' + id
    panel.innerHTML = `
      <div class="cal-head">
        <h2><img class="cal-source" src="${iconPath}" alt="" title="${attribution}">${title}<span class="cal-date" aria-hidden="true"></span></h2>
        <strong aria-live="polite" aria-atomic="true"></strong>
        <span class="cal-reading" aria-hidden="true"></span>
        <div class="cal-mode" role="group" aria-label="${title} view">
          <button type="button"></button><button type="button">All time</button>
        </div>
      </div>
      <div class="cal-months"></div>
      <div class="cal-plot">
        <div class="cal-empty-note" hidden>No ${noun} recorded</div>
        <div class="cal-days" role="group" aria-label="${title} over time. Use arrow keys to explore."></div>
      </div>
      <div class="cal-foot">
        <div class="cal-period">
          <button type="button" class="control quiet square" aria-label="Earlier period">${icon('<path d="m15 18-6-6 6-6"/>')}</button>
          <span aria-live="polite"></span>
          <button type="button" class="control quiet square" aria-label="Later period">${icon('<path d="m9 6 6 6-6 6"/>')}</button>
        </div>
        <button type="button" class="cal-best control quiet"><span></span></button>
        <div class="cal-legend" aria-hidden="true"><span>0</span>${'<i></i>'.repeat(7)}<span></span></div>
      </div>`
    root.append(panel)
    const el = selector => panel.querySelector(selector)
    const grid = el('.cal-days')
    panel.querySelectorAll('.cal-legend i').forEach((mark, i, all) => paint(mark, i / (all.length - 1)))
    const axis = el('.cal-months')
    const reading = el('.cal-reading')
    const dayLabel = el('.cal-date')
    const total = el('strong')
    const live = online && id === 'tokens'
    const summary = live ? total.appendChild(document.createElement('button')) : total
    if (live) {
      summary.type = 'button'
      summary.className = 'cal-summary'
      // The exact count and update time are available by mouse, keyboard and touch.
      // Do not announce every background refresh while someone explores other data.
      total.removeAttribute('aria-live')
      summary.onpointerenter = e => { if (e.pointerType !== 'touch') summary.classList.add('show-detail') }
      summary.onfocus = () => { if (summary.matches(':focus-visible')) summary.classList.add('show-detail') }
      summary.onclick = () => {
        summary.focus({preventScroll:true})
        summary.classList.add('show-detail')
      }
      const hide = () => summary.classList.remove('show-detail')
      summary.onblur = summary.onpointerleave = hide
      document.addEventListener('keydown', e => { if (e.key === 'Escape') hide() })
    }
    const pager = el('.cal-period')
    const best = el('.cal-best')
    const [back, next] = pager.querySelectorAll('button')
    const [annual, overall] = panel.querySelectorAll('.cal-mode button')
    let everything = false, half = data.lastMonth >= 6 ? 6 : 0
    let lo, hi, cells, peak

    function freshness(failed = false) {
      if (!live) return
      const time = source.capturedAt
      const stale = failed || !time || Date.now() - time > 600000
      panel.dataset.sync = stale ? 'stale' : 'fresh'
      summary.setAttribute('aria-description', time ?
        (stale ? 'Last synced ' : 'Updated ') + updated.format(time) :
        'Snapshot through ' + stamp.format(new Date(source.through)))
    }
    freshness()

    function render(previous) {
      const refresh = !!previous
      const {year, monthStart, offset, weeks, lastMonth} = data
      const view = everything ? data.all : data
      const {date, values, last, level, label} = view
      const old = everything ? previous?.all : previous
      if (!refresh && active && panel.contains(active)) clear()
      panel.setAttribute('aria-label', title + (everything ? ' all time' : ' in ' + year))
      const m = narrow ? half : 0
      const end = m + (narrow ? 6 : 12)
      lo = everything ? 0 : monthStart(m)
      hi = everything ? last : monthStart(end) - 1
      const start = Math.floor((lo + offset) / 7)
      const columns = everything ? values.length : weeks(m, end)
      const sum = values.reduce((a, b) => a + (b || 0), 0)
      const max = Math.max(...values)
      peak = values.indexOf(max)
      const period = everything ? 'all time' : 'in ' + year
      const unit = id === 'commits' && sum === 1 ? 'contribution' : noun
      const accessible = number.format(sum) + ' ' + unit + ' ' + period
      if (total.getAttribute('aria-label') !== accessible) {
        total.setAttribute('aria-label', accessible)
        if (live) summary.setAttribute('aria-label', accessible)
        summary.innerHTML = `<span class="cal-count">${format.format(sum)}</span> <small>${period}</small>`
      }
      el('.cal-empty-note').hidden = !everything || !!max
      panel.classList.toggle('all-time', everything)
      annual.textContent = year
      annual.setAttribute('aria-pressed', !everything)
      overall.setAttribute('aria-pressed', everything)
      if (everything) panel.style.setProperty('--columns', columns)
      else panel.style.removeProperty('--columns')
      pager.hidden = !narrow || everything
      back.disabled = m === 0
      next.disabled = end > lastMonth
      const pageLabel = pager.querySelector('span')
      const range = month.format(data.date(monthStart(m))) + ' – ' + month.format(data.date(monthStart(end) - 1))
      if (pageLabel.textContent !== range) pageLabel.textContent = range
      back.setAttribute('aria-label', 'Earlier weeks')
      next.setAttribute('aria-label', 'Later weeks')
      best.setAttribute('aria-pressed', grid.contains(pinned) && +pinned.dataset.day === peak)
      best.hidden = !max || (narrow && !everything)
      best.querySelector('span').textContent = 'Peak ' + format.format(max) + ' · ' + (everything ? label(peak) : month.format(date(peak)) + ' ' + date(peak).getUTCDate())
      best.setAttribute('aria-label', 'Show peak, ' + label(peak))
      el('.cal-legend').hidden = everything || !max
      el('.cal-legend span:last-child').textContent = format.format(max)

      // Separate visual marks from full-size hit areas for scrubbing.
      const ticks = []
      if (!refresh && everything) {
        // Months read best for about a year. After that, mark each January.
        const crowded = columns > 18
        for (let i=0; i<columns; i++) {
          const january = date(i).getUTCMonth() === 0
          if (crowded && !january) continue
          const name = january && (crowded || i) ? date(i).getUTCFullYear() : month.format(date(i))
          ticks.push(`<span style="grid-column:${i + 1};justify-self:${crowded && i === columns - 1 ? 'end' : 'center'}">${name}</span>`)
        }
      } else if (!refresh) {
        for (let j=m; j<end; j++) {
          const i = monthStart(j)
          const col = Math.floor((i + offset) / 7) - start + 1
          ticks.push(`<span style="grid-column:${col}/span 3">${month.format(date(i))}</span>`)
        }
      }
      if (!refresh) {
        axis.innerHTML = ticks.join('')
        grid.innerHTML = '<div class="cal-column"></div>'.repeat(columns)
        cells = new Map()
      }
      // Update cells in place so a background sync cannot steal focus, release
      // a pinned day or interrupt an in-progress touch gesture.
      for (let i=lo; i<=hi; i++) {
        const n = values[i]
        if (n === null) continue
        let cell = cells.get(i)
        if (!cell) {
          const col = everything ? i : Math.floor((i+offset)/7)-start
          cell = document.createElement('button')
          cell.type = 'button'
          cell.dataset.day = i
          cell.tabIndex = -1
          cell.innerHTML = '<i aria-hidden="true"></i>'
          if (!everything) cell.style.gridRow = (i + offset) % 7 + 1
          grid.children[col].append(cell)
          cells.set(i, cell)
        }
        if (everything) cell.style.setProperty('--height', (max ? n/max*100 : 0) + '%')
        paint(cell, level(n))
        if (old?.values[i] === n) continue
        cell.setAttribute('aria-label', `${label(i)}, ${number.format(n)} ${id === 'commits' && n === 1 ? 'contribution' : noun}`)
        if (cell === active) reading.textContent = number.format(n)
      }
      if (!refresh || !grid.querySelector('[tabindex="0"]')) {
        const target = cells.get(peak) || cells.get(Math.min(last,hi))
        if (target) target.tabIndex = 0
      }
    }

    // Change the plot as a unit. The pointer always samples stationary cells.
    function change(direction = 0) {
      render()
      if (reduce.matches || panel.querySelector(':focus-visible')) return
      const plot = el('.cal-plot')
      plot.getAnimations().forEach(animation => animation.cancel())
      plot.animate([
        {opacity:.36, transform:`translateX(${direction * 8}px)`},
        {opacity:1, transform:'none'}
      ], {duration:180, easing:'cubic-bezier(.23,1,.32,1)'})
    }
    function choose(all) {
      if (everything === all) return
      everything = all
      change()
    }
    annual.onclick = () => choose(false)
    overall.onclick = () => choose(true)
    function page(step) {
      half = step > 0 ? 6 : 0
      change(step)
      const preferred = step > 0 ? next : back
      if (preferred.disabled) (step > 0 ? back : next).focus({preventScroll:true})
    }
    back.onclick = () => page(-1)
    next.onclick = () => page(1)
    best.onclick = () => {
      const cell = cells.get(peak)
      if (cell) select(cell)
    }

    function show(cell) {
      if (cell === active) return
      if (active && !grid.contains(active)) clear()
      active?.classList.remove('cal-current','cal-pinned')
      pinned = null
      best.setAttribute('aria-pressed','false')
      active = cell
      cell.classList.add('cal-current')
      const i = +cell.dataset.day
      const {values, label} = everything ? data.all : data
      reading.textContent = number.format(values[i])
      // The year in use is already named beside the title.
      dayLabel.textContent = everything ? label(i) : label(i).split(',')[0]
      panel.classList.add('inspecting')
    }
    function select(cell) {
      if (pinned === cell) return clear()
      show(cell)
      pinned = cell
      cell.classList.add('cal-pinned')
      best.setAttribute('aria-pressed', +cell.dataset.day === peak)
    }
    grid.onpointerleave = () => {
      if (!pinned && !dragging && grid.contains(active)) clear()
    }

    // Let the browser cancel for vertical panning. A horizontal drag follows the
    // finger immediately and pins the last inspected day on release.
    let origin, dragging = false
    grid.onpointerdown = e => {
      dragging = false
      if (e.pointerType !== 'touch' || !e.isPrimary || !e.target.matches('[data-day]')) return
      origin = {id:e.pointerId,x:e.clientX}
    }
    grid.onpointermove = e => {
      if (e.pointerType !== 'touch') {
        if (pinned) return
        if (e.target.matches('[data-day]')) show(e.target)
        else if (grid.contains(active)) clear()
        return
      }
      if (origin?.id !== e.pointerId || (!dragging && Math.abs(e.clientX-origin.x)<5)) return
      dragging = true
      const cell = document.elementFromPoint(e.clientX,e.clientY)
      if (cell?.matches('[data-day]') && grid.contains(cell) && cell !== active) {
        show(cell)
      }
    }
    grid.onpointerup = e => {
      if (origin?.id !== e.pointerId) return
      origin = null
      if (dragging && active && grid.contains(active)) select(active)
    }
    grid.onpointercancel = () => {
      origin = null
      if (dragging) clear()
      dragging = false
    }
    grid.onclick = e => {
      if (dragging && e.detail) return
      if (e.target.matches('[data-day]')) select(e.target)
    }
    grid.addEventListener('focusin', e => {
      const prev = grid.querySelector('[tabindex="0"]')
      if (prev) prev.tabIndex = -1
      e.target.tabIndex = 0
      if (e.target.matches(':focus-visible')) show(e.target)
    })
    grid.addEventListener('focusout', e => {
      if (pinned && e.relatedTarget === best) return
      if (grid.contains(active)) clear()
    })
    grid.onkeydown = e => {
      const {last, values} = everything ? data.all : data
      const i = +e.target.dataset.day
      const step = everything ? 1 : 7
      const dest = {ArrowUp:i-1, ArrowDown:i+1, ArrowLeft:i-step, ArrowRight:i+step,
        Home:0, End:last}[e.key]
      if (!Number.isInteger(dest)) return
      e.preventDefault()
      if (values[dest] == null) return
      if (dest < lo || dest > hi) {
        half = dest >= data.monthStart(6) ? 6 : 0
        render()
      }
      cells.get(dest)?.focus()
    }
    function update(snapshot) {
      if (!snapshot) return freshness(true)
      if (snapshot.through < source.through || snapshot.capturedAt <= (source.capturedAt || 0)) return freshness()
      const fresh = seriesFor(snapshot)
      const rollover = fresh.year !== data.year ||
        (everything && (fresh.all.start !== data.all.start || fresh.all.last !== data.all.last))
      // Don't redraw the axis underneath a visitor inspecting it.
      if (rollover && (panel.contains(active) || grid.contains(document.activeElement) || origin)) return freshness()
      source = snapshot
      freshness()
      const same = (a, b) => a.start === b.start && a.last === b.last && a.values.every((v,i) => b.values[i] === v)
      if (!rollover && same(fresh, data) && same(fresh.all, data.all)) return
      const latestHalf = rollover || (half === 0 && data.lastMonth < 6 &&
        fresh.lastMonth >= 6 && !panel.contains(active) && !panel.contains(document.activeElement))
      if (latestHalf) half = fresh.lastMonth >= 6 ? 6 : 0
      const previous = data
      data = fresh
      if (rollover) sizeCharts(root.getBoundingClientRect().width)
      render(rollover || (latestHalf && narrow) ? null : previous)
    }
    function weekCount(small) {
      return small ? Math.max(data.weeks(0, 6), data.weeks(6, 12)) : data.weeks(0, 12)
    }
    return {render, weekCount, update}
  }

  const commitChart = calendar('commits', 'Contributions', commits, 'assets/github.svg', 'Contributions on GitHub')
  const tokenChart = calendar('tokens', 'AI tokens', tokens, 'assets/sparkle-fill.svg', 'Processed tokens counted by T3 Code')
  const charts = [commitChart, tokenChart]
  document.addEventListener('keydown', e => { if (e.key === 'Escape') clear() })
  document.addEventListener('pointerdown', e => {
    if (!active || e.target === active) return
    const action = e.target.closest('.cal-best')
    if (pinned && action && pinned.closest('.calendar').contains(action)) return
    clear()
  })
  window.addEventListener('scroll',clear,{passive:true})
  function sizeCharts(width) {
    const small = width < 540
    // Reserve the same footprint when paging between halves or opening a month.
    const count = Math.max(...charts.map(chart => chart.weekCount(small)))
    const density = window.devicePixelRatio
    const gap = Math.max(1, Math.round(2 * density))
    const step = Math.floor((width * density + gap) / count)
    root.style.setProperty('--week-count', count)
    root.style.setProperty('--density', density)
    root.style.setProperty('--pixel-gap', gap + 'px')
    root.style.setProperty('--pixel-step', step + 'px')
    // The tech stack below ends flush with the last column of cells.
    document.documentElement.style.setProperty('--chart-width', (count * step - gap) / density + 'px')
    if (small === narrow) return
    narrow = small
    charts.forEach(chart => chart.render())
  }
  window.addEventListener('resize', () => {
    clear()
    sizeCharts(root.getBoundingClientRect().width)
  }, {passive:true})
  new ResizeObserver(([entry]) => sizeCharts(entry.contentRect.width)).observe(root)

  if (!online) return
  sizeCharts(root.getBoundingClientRect().width)
  function validSnapshot({from, through, days, capturedAt, commits = {}, past = {}}) {
    if (!Number.isSafeInteger(capturedAt) || capturedAt <= 0 ||
        through !== berlin.format(capturedAt) || from !== through.slice(0, 4) + '-01-01' ||
        [days, commits].some(x => !x || typeof x !== 'object' || Array.isArray(x))) return false
    for (const [m, count] of [past.tokens, past.commits].flatMap(x => Object.entries(x ?? {}))) {
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m) || m >= from.slice(0, 7) ||
          !Number.isSafeInteger(count) || count < 0) return false
    }
    return [days, commits].every(counts => {
      let sum = 0
      for (const [d, count] of Object.entries(counts)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < from || d > through ||
            new Date(d).toISOString().slice(0, 10) !== d ||
            !Number.isSafeInteger(count) || count < 0) return false
        sum += count
      }
      return Number.isSafeInteger(sum)
    })
  }
  let fetching = false
  async function refreshCounts() {
    if (document.hidden || fetching) return
    fetching = true
    try {
      const response = await fetch('/api/tokens', {
        mode:'same-origin', credentials:'omit', redirect:'error', cache:'no-store',
        referrerPolicy:'no-referrer', signal:AbortSignal.timeout(10000)
      })
      if (!response.ok) throw new Error('Unavailable')
      const snapshot = await response.json()
      if (!validSnapshot(snapshot)) throw new Error('Invalid snapshot')
      tokenChart.update({...snapshot, past:snapshot.past?.tokens})
      if (snapshot.commits) commitChart.update({...snapshot, days:snapshot.commits, past:snapshot.past?.commits})
    } catch {
      // Keep the embedded snapshot or the most recent good response on screen.
      tokenChart.update(null)
    } finally {
      fetching = false
    }
  }
  refreshCounts()
  setInterval(refreshCounts, 60000)
  document.addEventListener('visibilitychange', refreshCounts)
  window.addEventListener('online', refreshCounts)
  window.addEventListener('pageshow', event => { if (event.persisted) refreshCounts() })
})()
