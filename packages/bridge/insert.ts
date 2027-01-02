import type { Edit, InsertContent, Insertion, Shape } from '../protocol'
import { createStroke, lineTransform, segment, type Point } from './line'
import { inspect } from './target'

const layers = new WeakSet<Element>()
const strokes = new WeakSet<Element>()
export function markLayer(node: Element, line = false) {
  layers.add(node)
  if (line) strokes.add(node)
}
export const isLayer = (node: Element) => layers.has(node)
export const isLine = (node: Element) => strokes.has(node)

// Anchor the new layer to a real layout region. Don't insert children into
// controls, headings, pictures, or other temporary additions.
function regionAt(clientX: number, clientY: number, end?: Point) {
  const hit = document.elementsFromPoint(clientX, clientY).find(el => el.localName !== 'visual-edit-overlay')
  const regions = 'section,article,figure,header,footer,main,aside,nav,div,li,dialog,form,fieldset'
  let region = hit?.closest<HTMLElement>(regions)
  while (region) {
    const bounds = region.getBoundingClientRect()
    if (region.clientWidth >= 80 && region.clientHeight >= 32 &&
        !region.closest('button,a,input,textarea,select,[contenteditable=true]') &&
        (!end || (end.x >= bounds.left && end.x <= bounds.right && end.y >= bounds.top && end.y <= bounds.bottom))) break
    region = region.parentElement?.closest<HTMLElement>(regions)
  }
  const container = region ?? document.body
  const rect = container.getBoundingClientRect()
  const left = rect.left + container.clientLeft
  const top = rect.top + container.clientTop
  const w = container.clientWidth || innerWidth
  const h = container === document.body ? Math.max(innerHeight, container.clientHeight) : container.clientHeight
  return {container, left, top, w, h}
}

export function placement(content: InsertContent, clientX: number, clientY: number) {
  const {container, left, top, w, h} = regionAt(clientX, clientY)
  const photo = content.kind === 'image'
  const width = Math.min(w, innerWidth * .8, photo
    ? Math.min(320, content.width, Math.min(h, innerHeight * .55) * content.width / content.height)
    : 240)
  const height = photo ? width * content.height / content.width : content.kind === 'frame' ? content.height : 30
  const x = Math.max(0, Math.min(clientX - left - (photo ? width / 2 : 8), w - width, innerWidth - left - width))
  const y = Math.max(0, Math.min(clientY - top - height / 2, h - height, innerHeight - top - height))
  return {
    container, x: x / w, y: y / h,
    box: {x: left + x, y: top + y, width, height}
  }
}

export function insertFrame(start: Point, end: Point) {
  const {container,left,top,w,h} = regionAt(start.x, start.y, end)
  const click = Math.hypot(end.x-start.x,end.y-start.y) < 4
  const width = Math.min(w, click ? 240 : Math.max(16, Math.abs(end.x-start.x)))
  const height = click ? 160 : Math.max(16, Math.abs(end.y-start.y))
  const x = Math.max(0,Math.min(w-width, Math.min(start.x,end.x)-left-(click ? width/2 : 0)))
  const y = Math.max(0,Math.min(h, Math.min(start.y,end.y)-top-(click ? height/2 : 0)))
  return insertEdit({kind:'frame',height}, {container,x:x/w,y:y/h,box:{x:left+x,y:top+y,width,height}})
}

export function insertLine(content: Extract<InsertContent, {kind:'line'}>, start: Point, end: Point) {
  const {container, left, top, w, h} = regionAt(start.x, start.y, end)
  const {x, y, angle, length} = segment(start, end)
  const width = Math.max(content.thickness, Math.abs(start.x - end.x))
  const height = Math.max(content.thickness, Math.abs(start.y - end.y))
  return insertEdit({...content, angle}, {
    container, x: Math.max(0, Math.min(1, (x - left) / w)), y: Math.max(0, Math.min(1, (y - top) / h)),
    box: {x:x - width / 2, y:y - height / 2, width, height}
  }, length)
}

export function insertShape(shape: Shape, {x, y}: Point) {
  const {width, height} = shape
  const {container, left, top, w, h} = regionAt(x, y, {x:x+width, y:y+height})
  return insertEdit({kind:'shape', shape}, {
    container, x:Math.max(0, Math.min(1, (x-left)/w)), y:Math.max(0, Math.min(1, (y-top)/h)),
    box:{x,y,width,height}
  })
}

export function insertEdit(content: InsertContent, point: ReturnType<typeof placement>, width = point.box.width): Edit {
  const id = crypto.randomUUID()
  const container = inspect(point.container)
  const {box, x, y} = point
  const {scrollLeft: left, scrollTop: top} = point.container
  const scroll = left || top ? {left, top} : undefined
  const copy = content.kind === 'text'
  return {
    id, scope: 'instance', device: 'adaptive', viewport: {width: innerWidth, height: innerHeight},
    target: {
      selector: '#visual-edit-' + id, tag: copy ? 'p' : content.kind === 'line' || content.kind === 'shape' ? 'span' : content.kind === 'frame' ? 'div' : 'img', route: container.route, box,
      text: copy ? content.text : '', canEditText: copy, attributes: {}, parent: container.selector,
      styles: {position: 'absolute', width: width + 'px'}
    },
    change: {kind: 'insert', content, container, x, y, scroll, width}
  }
}

export function createLayer(id: string, {content, container, x, y, scroll, width}: Insertion, viewportHeight: number) {
  const node = content.kind === 'image' ? new Image() : document.createElement(content.kind === 'line' || content.kind === 'shape' ? 'span' : content.kind === 'frame' ? 'div' : 'p')
  markLayer(node, content.kind === 'line')
  node.id = 'visual-edit-' + id
  // A blank or short document can have a zero-height body. A percentage of
  // that body would place every new layer at its top.
  const top = container.tag === 'body' && container.box.height < viewportHeight
    ? y * viewportHeight + 'px' : y * 100 + '%'
  // Inherit site typography and colors, without picking up rules such as
  // .hero img transforms or unrelated animations from the live page.
  node.style.cssText = 'all:revert!important;display:block!important;position:absolute!important;' +
    'margin:0!important;padding:0!important;box-sizing:border-box!important;z-index:1!important;' +
    'max-width:100%!important;width:' + width + 'px!important;' +
    'top:calc(' + top + ' + ' + (scroll?.top ?? 0) + 'px)!important;' +
    'left:calc(clamp(0px,' + x * 100 + '%,100% - ' + width + 'px) + ' + (scroll?.left ?? 0) + 'px)!important;'
  if (content.kind === 'frame') {
    node.setAttribute('data-visual-frame','')
    node.style.cssText += 'height:' + content.height + 'px!important;display:flex!important;flex-direction:column!important;' +
      'gap:16px!important;padding:16px!important;background:white!important;border:1px solid #dedfe3!important;'
  } else if (content.kind === 'shape') {
    node.style.setProperty('pointer-events', 'none', 'important')
    node.style.setProperty('aspect-ratio', content.shape.width + ' / ' + content.shape.height, 'important')
  } else if (content.kind === 'line') {
    node.setAttribute('aria-hidden', 'true')
    node.style.setProperty('left', 'calc(' + x * 100 + '% + ' + (scroll?.left ?? 0) + 'px)', 'important')
    node.style.setProperty('max-width', 'none', 'important')
    node.style.setProperty('height', content.thickness + 'px', 'important')
    node.style.setProperty('background-color', content.color, 'important')
    node.style.setProperty('border-radius', '999px', 'important')
    node.style.setProperty('transform', lineTransform(content.angle), 'important')
    createStroke(node)
  } else if (content.kind === 'image' && node instanceof HTMLImageElement) {
    node.alt = ''
    node.src = content.src
    node.style.setProperty('aspect-ratio', content.width + ' / ' + content.height, 'important')
    node.style.setProperty('object-fit', 'cover', 'important')
  } else if (content.kind === 'text') {
    node.append(document.createTextNode(content.text))
    node.style.setProperty('font-size', '20px', 'important')
    node.style.setProperty('line-height', '1.5', 'important')
    node.style.setProperty('overflow-wrap', 'anywhere', 'important')
    node.style.setProperty('white-space', 'pre-wrap', 'important')
    node.style.setProperty('min-height', '1.5em', 'important')
  }
  return node
}
