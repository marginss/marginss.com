(() => {
  const root = document.documentElement
  const toggle = document.querySelector('#theme')
  function setTheme(mode) {
    if (root.dataset.theme !== mode) {
      root.classList.add('switching-theme')
      root.dataset.theme = mode
      // Commit the palette together before restoring hover transitions.
      getComputedStyle(toggle).color
      root.classList.remove('switching-theme')
    }
    const action = mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    toggle.setAttribute('aria-label',action)
    toggle.title = action
  }
  setTheme(root.dataset.theme)
  const themeIcon = toggle.querySelector('.theme-icon')
  let iconTransition
  toggle.onclick = () => {
    setTheme(root.dataset.theme === 'light' ? 'dark' : 'light')
    try { localStorage.setItem('marginss-theme',root.dataset.theme) } catch {}
    iconTransition?.cancel()
    if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      const start = root.dataset.theme === 'dark' ? -30 : 20
      iconTransition = themeIcon.animate([
        {transform:`rotate(${start}deg) scale(.8)`, opacity:.55},
        {transform:'rotate(0) scale(1)', opacity:1}
      ], {duration:220, easing:'cubic-bezier(.23,1,.32,1)'})
    }
  }
  systemTheme.onchange = event => {
    if (!readTheme()) setTheme(event.matches ? 'dark' : 'light')
  }
  // One label per row, even when keyboard focus and the pointer disagree.
  for (const row of document.querySelectorAll('.socials, .tech ul')) {
    let current
    function positionHint() {
      if (current?.matches('li')) {
        const bottom = current.getBoundingClientRect().bottom
        current.classList.toggle('hint-above', bottom + 26 > innerHeight)
      }
    }
    function select(item) {
      if (current === item) return
      current?.classList.remove('is-current')
      current = item
      positionHint()
      item?.classList.add('is-current')
    }
    for (const item of row.children) {
      if (item.matches('li')) item.dataset.hint = item.querySelector('img').alt
      function activate() {
        select(item)
        // Let the gesture finish on quick exits. Re-entry never stacks animations.
        if (item.matches('.social') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
          item.classList.add('playing')
      }
      item.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'touch') activate()
      })
      item.addEventListener('pointerleave', event => {
        if (event.pointerType !== 'touch' && current === item) select(row.querySelector(':focus-visible'))
      })
      item.addEventListener('focus', () => {
        if (item.matches(':focus-visible')) activate()
      })
      item.addEventListener('blur', () => {
        if (current === item) select()
      })
      item.addEventListener('click', event => {
        if (event.pointerType === 'touch' || matchMedia('(hover: none)').matches) {
          item.focus({preventScroll:true})
          activate()
        }
      })
      function settled(event) {
        if (event.target === item.firstElementChild) item.classList.remove('playing')
      }
      item.addEventListener('animationend', settled)
      item.addEventListener('animationcancel', settled)
    }
    if (row.matches('ul')) {
      window.addEventListener('scroll', positionHint, {passive:true})
      window.addEventListener('resize', positionHint)
    }
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') select()
    })
  }

  // Keep the original sky's tiny characters concentrated along the horizon.
  let seed=147
  function rand(){ seed=seed*16807%2147483647;return seed/2147483647 }
  const sky=document.querySelector('#specks')
  for(let i=0;i<145;i++){
    const star=document.createElement('i')
    star.textContent='·+⋆01#'[Math.floor(rand()*6)]
    const x=rand(), depth=Math.sin(Math.PI*x)
    star.style.cssText='left:'+x*99+'%;bottom:'+(35+rand()*(40-11*depth))+'%;--tw:'+rand()+';animation-delay:-'+rand()*9+'s'
    sky.append(star)
  }
})()
