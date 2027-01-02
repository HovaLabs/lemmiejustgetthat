import type { TextPath } from '../protocol'
import { pathData } from './bezier'
import { styles } from './preview'
import { inlineTextTags } from './textRuns'

const svg = 'http://www.w3.org/2000/svg'
const fontProperties = ['font-family','font-size','font-weight','font-style','font-stretch','font-variant',
  'font-feature-settings','font-variation-settings','text-transform','letter-spacing','word-spacing']
const active = new WeakMap<Element, ReturnType<typeof mount>>()
export const textPathOf = (node: Element) => active.get(node)?.path
export function textPathBounds(node: Element) {
  const current = active.get(node)
  if (!current) return
  const glyphs = current.text.getBoundingClientRect()
  if (current.path.type !== 'circle') return glyphs
  // Keep the selection label outside the whole draggable ring, even when
  // the text only occupies a few degrees of its circumference.
  const ring = current.hit.getBoundingClientRect()
  const x = Math.min(ring.left,glyphs.left), y = Math.min(ring.top,glyphs.top)
  return new DOMRect(x,y,Math.max(ring.right,glyphs.right)-x,Math.max(ring.bottom,glyphs.bottom)-y)
}
export function staleTextPath(node: HTMLElement) {
  const current = active.get(node)
  return !!current && (!current.text.isConnected || current.source !== node.textContent)
}

// Leave mixed layout containers, controls with icons and editable form fields
// alone. The original inline subtree remains the source of text and styling.
export function canCurveText(node: Element): node is HTMLElement {
  return node instanceof HTMLElement && !node.closest('[contenteditable],script,style,textarea,select,pre,svg') &&
    node.matches('p,h1,h2,h3,h4,h5,h6,blockquote,figcaption,div,li,label,button,' + inlineTextTags) &&
    !node.querySelector(':not(:is(br,' + inlineTextTags + '))') && !!node.textContent?.trim()
}

function curveData(path: TextPath) {
  if (path.type === 'circle') {
    // Put the seam opposite the caption. A centered text anchor then wraps
    // across noon without splitting the word at the angle control.
    const a = path.offset * Math.PI / 180
    const r = path.radius
    const x = -r*Math.sin(a), y = r*Math.cos(a)
    const arc = ' A ' + r + ' ' + r + ' 0 0 ' + Number(!path.reverse) + ' '
    return 'M ' + x + ' ' + y + arc + -x + ' ' + -y + arc + x + ' ' + y
  }
  let points = path.points
  if (path.reverse) {
    points = points.toReversed().map(p => ({x:p.x, y:p.y, in:p.out, out:p.in}))
    if (path.closed) points.unshift(points.pop()!)
  }
  const d = pathData(points,path.closed)
  // Continue through the seam when the start of a closed outline is shifted.
  return path.closed && path.offset ? d.slice(0,-2) + d.slice(d.indexOf(' C ')) : d
}

function layout(text: SVGTextElement, hit: SVGCircleElement, path: TextPath, editing: boolean) {
  const curve = text.previousElementSibling as SVGPathElement
  const run = text.firstElementChild!
  const circle = path.type === 'circle'
  hit.setAttribute('r', String(circle ? path.radius : 0))
  hit.style.pointerEvents = editing && circle ? 'all' : 'none'
  text.style.cursor = editing && circle ? 'move' : ''
  // Browsers decide whether a drag can scroll at the root SVG viewport.
  text.ownerSVGElement!.style.touchAction = editing && circle ? 'none' : ''
  const wrap = !circle && path.closed && !!path.offset
  curve.setAttribute('d',curveData(path))
  text.setAttribute('text-anchor',circle ? 'middle' : 'start')
  text.setAttribute('dy',String(-path.baseline))
  run.setAttribute('startOffset', (circle ? 50 : path.offset / (wrap ? 2 : 1)) + '%')
  text.removeAttribute('textLength')
  const length = curve.getTotalLength() / (wrap ? 2 : 1)
  const loop = circle || path.closed
  const available = length * (loop ? 1 : 1 - path.offset/100)
  const natural = text.getComputedTextLength()
  if (available > 0 && natural > 0 && (path.fit || natural > available)) {
    // Preserve the letterforms when adding room. A closed loop needs a
    // matching gap between the final glyph and the first one at the seam.
    const count = text.getNumberOfChars()
    const expand = natural < available && count > 1
    const gap = expand && loop ? (available-natural)/count : 0
    text.setAttribute('lengthAdjust',expand ? 'spacing' : 'spacingAndGlyphs')
    text.setAttribute('textLength',String(available-gap))
  }
}

function mount(node: HTMLElement, path: TextPath, editing: boolean) {
  const host = document.createElement('span')
  host.setAttribute('data-visual-text-path','')
  host.setAttribute('aria-hidden','true')
  host.style.cssText = 'all:initial!important;position:absolute!important;left:50%!important;top:50%!important;width:0!important;height:0!important;pointer-events:none!important;overflow:visible!important'
  const root = host.attachShadow({mode:'open'})
  // The transparent stroke also catches drags started just outside the rim.
  // Keep it behind the glyphs so links and inline editing still target them.
  root.innerHTML = `<svg width="1" height="1" style="position:absolute;overflow:visible;pointer-events:none;left:0;top:0">
    <circle data-text-circle-hit fill="transparent" stroke="transparent" stroke-width="14" style="cursor:move"/>
    <path data-text-curve id="curve" fill="none" stroke="none"/>
    <text lengthAdjust="spacingAndGlyphs" style="white-space:pre"><textPath href="#curve"/></text>
  </svg>`
  const text = root.querySelector('text')!
  const hit = root.querySelector('circle')!
  const run = text.firstElementChild!
  const undo: (() => void)[] = []
  const sources = new Map<SVGTSpanElement, HTMLElement>()
  function refresh() {
    // The source may have changed size within the same breakpoint, or a
    // web font may have finished loading since the caption was measured.
    for (const [span,parent] of sources) {
      const css = getComputedStyle(parent)
      for (const key of fontProperties) span.style.setProperty(key,css.getPropertyValue(key))
      span.style.fill = css.color
    }
    layout(text,hit,projection.path,projection.editing)
  }
  const projection = {path, text, hit, editing, refresh, source:node.textContent, remove() {
    host.remove()
    while (undo.length) undo.pop()!()
    active.delete(node)
  }}
  function visit(parent: HTMLElement, decoration = '') {
    const css = getComputedStyle(parent)
    const lines = css.textDecorationLine === 'none' ? decoration : css.textDecorationLine
    for (const child of parent.childNodes) {
      if (child instanceof HTMLBRElement) run.append(' ')
      else if (child instanceof HTMLElement && child.checkVisibility({visibilityProperty:true})) visit(child, lines)
      else if (child instanceof Text && child.data) {
        const span = document.createElementNS(svg,'tspan')
        span.textContent = child.data.replace(/[\n\r\t]+/g,' ')
        sources.set(span,parent)
        span.style.textDecorationLine = lines || 'none'
        const link = parent.closest('a')
        if (link && !node.closest('a')) {
          span.style.cursor = 'pointer'
          span.onclick = event => {
            if (projection.editing) return
            event.stopPropagation()
            link.click()
          }
        }
        run.append(span)
      }
    }
    const hide: Record<string,string> = {
      '-webkit-text-fill-color':'transparent', 'text-decoration-color':'transparent', 'text-shadow':'none',
      'pointer-events':'none'
    }
    if (parent === node && css.position === 'static') hide.position = 'relative'
    undo.push(styles(parent,hide))
  }
  visit(node)
  node.append(host)
  text.style.pointerEvents = 'visiblePainted'
  refresh()
  return projection
}

export function renderTextPath(node: HTMLElement, path: TextPath, editing: boolean) {
  const current = active.get(node)
  if (current) {
    current.editing = editing
    current.path = path
    current.refresh()
    return
  }
  if (canCurveText(node)) active.set(node,mount(node,path,editing))
}

export function previewTextPath(node: Element, path: TextPath) {
  const current = active.get(node)
  if (!current) return
  current.path = path
  layout(current.text,current.hit,path,current.editing)
}

export function removeTextPath(node: Element) {
  active.get(node)?.remove()
}
