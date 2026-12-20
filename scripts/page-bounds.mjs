// Run inside the browser. A paragraph or list entry can span multiple pages,
// so check its individual fragments against their respective columns.
export function pageBounds() {
  const root = document.documentElement
  const main = document.querySelector('main')
  const area = main.getBoundingClientRect()
  const stride = area.width + parseFloat(getComputedStyle(main).columnGap)
  const issues = []
  if (root.scrollWidth > root.clientWidth || root.scrollHeight > innerHeight) issues.push('page overflow')
  if (main.scrollHeight > main.clientHeight + 1) issues.push('vertical overflow ' + (main.scrollHeight - main.clientHeight))
  for (const item of document.querySelectorAll('h1,h2,p,li,pre,figcaption,img,a,button,footer')) {
    if (item.matches('a[href^="#"]:not(:focus)')) continue
    const paged = main.contains(item) && !main.closest('.spread')
    for (const box of item.getClientRects()) {
      if (!box.width || !box.height) continue
      const bounds = paged ? area : { left: 0, width: innerWidth, top: 0, bottom: innerHeight }
      let x = box.left - bounds.left
      if (paged) {
        x += main.scrollLeft
        x -= Math.floor((x + 1) / stride) * stride
      }
      if (x < -1 || x + box.width > bounds.width + 1 ||
          box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) {
        issues.push('clipped ' + item.tagName + ' ' + item.id)
      }
    }
  }
  return issues
}
