import type { Edit, InsertContent, Insertion } from '../protocol'
import { inspect } from './target'

const layers = new WeakSet<Element>()
export const isLayer = (node: Element) => layers.has(node)

// Anchor the new layer to a real layout region. Don't insert children into
// controls, headings, pictures, or other temporary additions.
export function placement(content: InsertContent, clientX: number, clientY: number) {
  const hit = document.elementFromPoint(clientX, clientY)
  const regions = 'section,article,figure,header,footer,main,aside,nav,div,li,dialog,form,fieldset'
  let region = hit?.closest<HTMLElement>(regions)
  while (region && (region.clientWidth < 80 || region.clientHeight < 32 ||
    region.closest('button,a,input,textarea,select,[contenteditable=true]'))) {
    region = region.parentElement?.closest<HTMLElement>(regions)
  }
  const container = region ?? document.body
  const rect = container.getBoundingClientRect()
  const left = rect.left + container.clientLeft
  const top = rect.top + container.clientTop
  const w = container.clientWidth || innerWidth
  const h = container === document.body ? Math.max(innerHeight, container.clientHeight) : container.clientHeight
  const photo = content.kind === 'image'
  const width = Math.min(w, innerWidth * .8, photo
    ? Math.min(320, content.width, Math.min(h, innerHeight * .55) * content.width / content.height)
    : 240)
  const height = photo ? width * content.height / content.width : 30
  const x = Math.max(0, Math.min(clientX - left - (photo ? width / 2 : 8), w - width, innerWidth - left - width))
  const y = Math.max(0, Math.min(clientY - top - height / 2, h - height, innerHeight - top - height))
  return {
    container, x: x / w, y: y / h,
    box: {x: left + x, y: top + y, width, height}
  }
}

export function insertEdit(content: InsertContent, point: ReturnType<typeof placement>): Edit {
  const id = crypto.randomUUID()
  const container = inspect(point.container)
  const {box, x, y} = point
  const {scrollLeft: left, scrollTop: top} = point.container
  const scroll = left || top ? {left, top} : undefined
  const copy = content.kind === 'text'
  return {
    id, scope: 'instance', device: 'adaptive', viewport: {width: innerWidth, height: innerHeight},
    target: {
      selector: '#visual-edit-' + id, tag: copy ? 'p' : 'img', route: container.route, box,
      text: copy ? content.text : '', canEditText: copy, attributes: {}, parent: container.selector,
      styles: {position: 'absolute', width: box.width + 'px'}
    },
    change: {kind: 'insert', content, container, x, y, scroll, width: box.width}
  }
}

export function createLayer(id: string, {content, container, x, y, scroll, width}: Insertion, viewportHeight: number) {
  const node = content.kind === 'image' ? new Image() : document.createElement('p')
  layers.add(node)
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
  if (content.kind === 'image' && node instanceof HTMLImageElement) {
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
