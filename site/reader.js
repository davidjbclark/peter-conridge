// The chapter stays in document order. Each overflow column is one page.
(() => {
  const reading = document.querySelector('main')
  const controls = document.querySelector('.turns')
  const neighbours = document.querySelector('.neighbours')
  const previous = document.querySelector('[rel="prev"]')
  const next = document.querySelector('[rel="next"], .opening a, .contents a') ||
    document.querySelector('.running a[href="/contents/"]')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const section = reading.querySelector('article')?.id
  const key = 'meeting-of-the-waters:place'
  let index = 0
  let count = 1
  let step = 0
  let bookmark

  function savedPlace() {
    try {
      const place = JSON.parse(localStorage.getItem(key))
      if (typeof place?.section === 'string' &&
          /^(introduction|chapter-([1-9]|1[0-8])|references|illustrations)$/.test(place.section) &&
          Number.isSafeInteger(place.index) && place.index >= 0) return place
    } catch {
      // Storage may be unavailable, or the saved entry may be unreadable.
    }
  }

  function remember() {
    if (!section || document.hidden) return
    try {
      localStorage.setItem(key, JSON.stringify({ section, index, node: bookmark?.node, offset: bookmark?.offset }))
    } catch {
      // Page turns still work with storage disabled or full.
    }
  }

  const opening = document.querySelector('.opening a')
  if (opening) {
    const start = opening.getAttribute('href')
    const label = opening.firstChild
    const begin = label.textContent
    function updateCover() {
      const place = savedPlace()
      if (!place || (place.section === 'introduction' && place.index === 0)) {
        opening.setAttribute('href', start)
        label.textContent = begin
        return
      }
      const id = place.section
      opening.href = '/' + id.replace('chapter-', 'chapter/') + '/#continue'
      label.textContent = 'Continue · ' + id[0].toUpperCase() + id.slice(1).replace('-', ' ')
    }
    updateCover()
    window.addEventListener('pageshow', updateCover)
    window.addEventListener('storage', updateCover)
  }

  function column(rect) {
    const left = reading.scrollLeft + rect.left - reading.getBoundingClientRect().left
    return Math.floor((left + 1) / step)
  }

  // Keep the first visible word or picture when the type or viewport changes.
  // A text node can span several pages, so locate its first character on this one.
  function pageStart(saved) {
    const nodes = document.createTreeWalker(reading, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    const range = document.createRange()
    // Store a node number and character offset, never any of the book text.
    let number = -1
    while (nodes.nextNode()) {
      number++
      if (saved && number !== saved.node) continue
      const node = nodes.currentNode
      if (node instanceof HTMLImageElement) range.selectNode(node)
      else if (node.nodeType === Node.TEXT_NODE && node.data.trim()) range.selectNodeContents(node)
      else continue
      if (saved) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (!Number.isInteger(saved.offset) || saved.offset < 0 || saved.offset >= node.length) return
          range.setStart(node, saved.offset)
        }
        return { range, node: number, offset: range.startOffset }
      }
      const rects = range.getClientRects()
      if (!rects.length || column(rects[rects.length - 1]) < index) continue
      if (column(rects[0]) < index) {
        let low = 0
        let high = node.length - 1
        while (low < high) {
          const mid = Math.floor((low + high) / 2)
          range.setStart(node, mid)
          if (column(range.getClientRects()[0]) < index) low = mid + 1
          else high = mid
        }
        range.setStart(node, low)
      }
      return { range, node: number, offset: range.startOffset }
    }
  }

  function show(page, animate = false, anchor) {
    index = Math.max(0, Math.min(page, count - 1))
    bookmark = anchor ?? (index ? pageStart() : null)
    remember()
    reading.scrollTo({ left: Math.round(index * step), behavior: animate && !reduced.matches ? 'smooth' : 'instant' })
    const [back, forward] = controls.querySelectorAll('button span')
    back.textContent = index ? 'Previous' : previous?.textContent.replace('Previous · ', '') || 'Cover'
    forward.textContent = index < count - 1 ? 'Next' : next.textContent.trim().replace('Next · ', '')
    controls.querySelector('output').value = `${index + 1} of ${count}`
  }

  function turn(direction) {
    const page = index + direction
    if (page >= 0 && page < count) {
      show(page, true)
    } else if (direction > 0) {
      location.assign(next.href)
    } else if (previous) {
      location.assign(previous.href + '#last-page')
    } else if (controls) {
      location.assign('/')
    }
  }

  if (controls) {
    // The first photograph can now be several columns beyond the browser's
    // lazy-load threshold. Keep it ready while deferring the remaining plates.
    const first = reading.querySelector('img')
    if (first) first.loading = 'eager'
    if (neighbours) neighbours.hidden = true
    controls.hidden = false
    controls.querySelector('button:first-child').onclick = () => turn(-1)
    controls.querySelector('button:last-child').onclick = () => turn(1)

    // A fresh choice from Contents starts at the beginning. Reopening the
    // section directly, refreshing it or following Continue restores the page.
    const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload'
    if (section && (location.hash === '#continue' || (!location.hash && (!document.referrer || reload)))) {
      const place = savedPlace()
      if (place?.section === section) {
        index = place.index
        if (Number.isInteger(place.node)) bookmark = pageStart(place)
      }
    }
    document.addEventListener('visibilitychange', remember)
    window.addEventListener('pageshow', remember)

    function layout() {
      step = reading.getBoundingClientRect().width + parseFloat(getComputedStyle(reading).columnGap)
      // WebKit may run the first layout before the column styles apply.
      if (!Number.isFinite(step) || step <= 0) return
      count = 1 + Math.round((reading.scrollWidth - reading.clientWidth) / step)
      const target = bookmark?.range.getClientRects()[0]
      if (location.hash === '#last-page') show(count - 1)
      else show(target ? column(target) : index, false, bookmark)
    }
    layout()
    new ResizeObserver(layout).observe(reading)
    document.fonts.ready.then(() => {
      layout()
      if (location.hash === '#last-page' || location.hash === '#continue') {
        history.replaceState(history.state, '', location.pathname + location.search)
      }
    })

    // Tab navigation and fragment links can move directly to a later column.
    function reveal(element) {
      show(column(element.getClientRects()[0]))
    }
    reading.addEventListener('focusin', ({ target }) => {
      // A pointer click must finish on the same link where it started.
      if (target !== reading && target.matches(':focus-visible')) reveal(target)
    })
    window.addEventListener('hashchange', () => {
      const target = document.getElementById(location.hash.slice(1))
      if (target && reading.contains(target)) reveal(target)
    })
  }

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(event.key)) return
    event.preventDefault()
    turn(event.key === 'ArrowLeft' || event.key === 'PageUp' ? -1 : 1)
  })

  let start
  document.addEventListener('pointerdown', (event) => {
    start = event.isPrimary && event.pointerType !== 'mouse' ? event : null
  })
  document.addEventListener('pointercancel', () => { start = null })
  document.addEventListener('pointerup', (event) => {
    if (!start || start.pointerId !== event.pointerId) return
    const dx = event.clientX - start.clientX
    const dy = event.clientY - start.clientY
    start = null
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && window.getSelection().isCollapsed) {
      turn(dx < 0 ? 1 : -1)
    }
  })

  // Ignore the momentum events following a trackpad swipe.
  let distance = 0
  let idle
  document.addEventListener('wheel', (event) => {
    if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
    event.preventDefault()
    clearTimeout(idle)
    idle = setTimeout(() => { distance = 0 }, 180)
    if (Math.abs(distance) >= 40) return
    distance += event.deltaX
    if (Math.abs(distance) >= 40) turn(Math.sign(distance))
  }, { passive: false })
  document.documentElement.classList.add('paged')
})()
