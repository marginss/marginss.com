// Show the profile and charts first. The project covers, clouds and grass sit
// below the fold, so they wait for the page to finish loading. Scrolling to
// them early, or a tall window, starts them right away.
(() => {
  const footer = document.querySelector('footer')
  const waiting = new Map()

  function start(element) {
    const load = waiting.get(element)
    if (!load) return
    waiting.delete(element)
    observer.unobserve(element)
    load()
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) start(entry.target)
  }, {rootMargin:'200px'})
  function later(element, load) {
    waiting.set(element, load)
    observer.observe(element)
  }

  for (const video of document.querySelectorAll('video[data-poster]')) {
    later(video, () => { video.poster = video.dataset.poster })
  }
  later(footer, () => {
    footer.classList.add('ready')
    // The website keeps the grass in its own file. The offline page carries it.
    const grass = document.querySelector('#grass')
    const script = document.createElement('script')
    if (grass.dataset.src) script.src = grass.dataset.src
    else script.textContent = grass.textContent
    document.body.append(script)
  })

  function rest() {
    // With data saver on, fetch each part only when it is about to be seen.
    if (navigator.connection?.saveData) return
    const idle = window.requestIdleCallback || (run => setTimeout(run, 200))
    idle(() => { for (const element of [...waiting.keys()]) start(element) }, {timeout:2000})
  }
  if (document.readyState === 'complete') rest()
  else window.addEventListener('load', rest, {once:true})
})()
