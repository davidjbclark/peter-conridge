// The chapter stays in document order. Each overflow column is one page.
(() => {
  const reading = document.querySelector('main')
  const controls = document.querySelector('.turns')
  const neighbours = document.querySelector('.neighbours')
  const previous = document.querySelector('[rel="prev"]')
  const next = document.querySelector('[rel="next"], .opening a, .contents a') ||
    document.querySelector('.running a[href="/contents/"]')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let index = 0
  let count = 1
  let step = 0
  let bookmark

  function column(rect) {
    const left = reading.scrollLeft + rect.left - reading.getBoundingClientRect().left
    return Math.floor((left + 1) / step)
  }

  // Keep the first visible word or picture when the type or viewport changes.
  // A text node can span several pages, so locate its first character on this one.
  function pageStart() {
    const nodes = document.createTreeWalker(reading, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    const range = document.createRange()
    while (nodes.nextNode()) {
      const node = nodes.currentNode
      if (node instanceof HTMLImageElement) range.selectNode(node)
      else if (node.nodeType === Node.TEXT_NODE && node.data.trim()) range.selectNodeContents(node)
      else continue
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
      return range
    }
  }

  function show(page, animate = false) {
    index = Math.max(0, Math.min(page, count - 1))
    bookmark = index ? pageStart() : null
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

    function layout() {
      step = reading.getBoundingClientRect().width + parseFloat(getComputedStyle(reading).columnGap)
      count = 1 + Math.round((reading.scrollWidth - reading.clientWidth) / step)
      const target = bookmark?.getClientRects()[0]
      show(location.hash === '#last-page' ? count - 1 : target ? column(target) : 0)
    }
    layout()
    new ResizeObserver(layout).observe(reading)
    document.fonts.ready.then(() => {
      layout()
      if (location.hash === '#last-page') history.replaceState(history.state, '', location.pathname + location.search)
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
