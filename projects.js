(() => {
  const home = document.querySelector('nav [href="#home"]')
  const projects = document.querySelector('#projects')
  const gallery = document.querySelector('#gallery')
  const nav = home.parentElement
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')

  // Both links keep their natural widths. Move one background behind them.
  function alignIndicator() {
    const link = nav.querySelector('[aria-current]')
    const box = link.getBoundingClientRect()
    nav.style.setProperty('--indicator-x', (box.left - nav.getBoundingClientRect().left) + 'px')
    nav.style.setProperty('--indicator-width', box.width + 'px')
    nav.classList.add('has-indicator')
  }
  function select(current) {
    if (current.hasAttribute('aria-current')) return
    nav.querySelector('[aria-current]').removeAttribute('aria-current')
    current.setAttribute('aria-current','location')
    alignIndicator()
  }

  // A second click can end the previous smooth scroll just as the next
  // one starts. Follow the newest click until scrolling has gone quiet.
  let settling
  function settleNavigation() {
    clearTimeout(settling)
    settling = setTimeout(() => {
      settling = null
      updateNavigation()
    }, 120)
  }
  nav.addEventListener('click', event => {
    const link = event.target.closest('a')
    if (!link || event.defaultPrevented || event.button || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey) return
    select(link)
    if (!reduce.matches) settleNavigation()
  })

  // Let native links handle history and focus. Also track manual scrolling when
  // a short gallery reaches the end of the document before it reaches the top.
  function updateNavigation() {
    if (settling) return settleNavigation()
    const range = document.documentElement.scrollHeight - innerHeight
    const inGallery = range <= 1 ? location.hash === '#gallery' :
      scrollY > 0 && (scrollY >= range - 1 || gallery.getBoundingClientRect().top <= Math.max(140, innerHeight * .42))
    select(inGallery ? projects : home)
  }
  window.addEventListener('scroll', updateNavigation, {passive:true})
  window.addEventListener('resize', updateNavigation)
  window.addEventListener('pageshow', updateNavigation)
  window.addEventListener('hashchange', updateNavigation)
  updateNavigation()
  alignIndicator()
  const observer = new ResizeObserver(alignIndicator)
  observer.observe(home)
  observer.observe(projects)

  for (const video of gallery.querySelectorAll('video')) {
    const preview = video.parentElement
    const title = preview.closest('.project').querySelector('h3').textContent
    let visible = false
    let manual = null

    function syncLabel() {
      preview.setAttribute('aria-label', (video.paused ? 'Play ' : 'Pause ') + title + ' preview')
    }
    function syncPlayback() {
      const auto = !reduce.matches && !navigator.connection?.saveData
      if (visible && !document.hidden && (manual ?? auto)) {
        if (video.paused) video.play().catch(syncLabel)
      } else {
        video.pause()
      }
    }
    preview.onclick = () => {
      manual = video.paused
      visible = true
      syncPlayback()
    }
    video.onplay = video.onpause = syncLabel
    reduce.addEventListener('change', () => {
      if (reduce.matches && manual) manual = null
      syncPlayback()
    })
    document.addEventListener('visibilitychange', syncPlayback)
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .25
      syncPlayback()
    }, {threshold:.25}).observe(preview)
  }
})()
