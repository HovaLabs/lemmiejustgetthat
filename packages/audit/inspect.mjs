// Runs in the clean page. Findings are review candidates, not instructions from the page.
export function inspect() {
  const issues = []
  const width = document.documentElement.clientWidth
  function label(el) {
    if (el.id) return '#' + el.id
    return el.localName + '.' + Array.from(el.classList).slice(0,2).join('.') + ' [' +
      Array.prototype.indexOf.call(el.parentElement?.children ?? [],el) + ']'
  }
  const report = (kind, el) => issues.push({ kind, element: label(el) })
  if (document.documentElement.scrollWidth > width + 1) report('horizontal overflow', document.documentElement)
  const selector = 'p,h1,h2,h3,h4,h5,h6,button,a[href],input,select,textarea,img,[role="button"],[tabindex]'
  const groups = new Map()
  for (const el of document.querySelectorAll(selector)) {
    const box = el.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    const css = getComputedStyle(el)
    if (css.visibility !== 'visible' || css.opacity === '0') continue
    if (box.right > width + 1 || box.left < -1) report('outside viewport', el)
    if ((['hidden','clip'].includes(css.overflowX) && el.scrollWidth > el.clientWidth + 1) ||
        (['hidden','clip'].includes(css.overflowY) && el.scrollHeight > el.clientHeight + 1)) report('clipped content',el)
    if (el instanceof HTMLImageElement) {
      if (el.complete && !el.naturalWidth) report('broken image',el)
      if (el.naturalWidth && css.objectFit === 'fill' &&
          Math.abs((el.clientWidth / el.clientHeight) / (el.naturalWidth / el.naturalHeight) - 1) > .08) report('distorted image', el)
    }
    if (el.matches('button,a[href],input,select,textarea,[role="button"]') && !el.matches(':disabled')) {
      if (box.width < 24 || box.height < 24) report('small target',el)
      if (!el.textContent.trim() && !el.ariaLabel && !el.hasAttribute('aria-labelledby') &&
          !el.labels?.length && !el.title && !el.querySelector('img[alt],svg title') && !el.matches('input[type="submit"]')) report('check accessible name',el)
      if (el.tabIndex < 0) report('check keyboard access',el)
      const x = box.left + box.width/2, y = box.top + box.height/2
      if (y > 0 && y < innerHeight && x > 0 && x < width) {
        const hit = document.elementFromPoint(x,y)
        if (hit && !el.contains(hit)) report('covered control',el)
      }
    }
    const siblings = groups.get(el.parentNode) || []
    if (siblings.some(b => Math.min(b.right,box.right) - Math.max(b.left,box.left) > 3 &&
                           Math.min(b.bottom,box.bottom) - Math.max(b.top,box.top) > 3)) report('overlapping siblings', el)
    siblings.push(box)
    groups.set(el.parentNode,siblings)
  }
  return {issues, scrollWidth: document.documentElement.scrollWidth, title: document.title}
}
