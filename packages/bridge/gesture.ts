import type { Change, Target } from '../protocol'
import { resizeBox, resizeTextBox } from '../resize'
import { scaleGroup, transformOf, transformStyle, translateBy } from '../transforms'
import { axes, geometry } from './geometry'
import { isLayer, isLine } from './insert'
import { dragPoint, lineFrame, renderStroke, segment, snapEnd } from './line'
import { type Editable, styles } from './preview'
import { inspect, selector } from './target'
import { textPathOf } from './textPath'
import type { overlay } from './overlay'

type Guide = ReturnType<typeof overlay>['guide']

export function moveOffset(node: Editable, target: Target, dx: number, dy: number) {
  const {x,y} = axes(node.parentElement).inverse().transformPoint({x:dx,y:dy})
  // Non-replaced inline text ignores CSS translate.
  return target.isTextBox && target.styles.display === 'inline'
    ? inlineOffset(node, x, y) : {translate:translateBy(target.styles.translate,x,y)}
}

// A click can land on content inside an item, such as the summary inside
// a details row. Resolve the row for ordering only, leaving selection intact.
function layoutItem(node: Editable): Editable | undefined {
  while (node.parentElement) {
    const parent = node.parentElement
    if (/flex|grid/.test(getComputedStyle(parent).display)) return node
    const {position} = getComputedStyle(node)
    if (position === 'absolute' || position === 'fixed' || parent.hasAttribute('data-visual-group')) return
    node = parent
  }
}

// An empty move list consumes an arrow at the edge of a layout. Undefined
// leaves the key available for a normal pixel nudge.
export function reorderByArrow(selection: Editable[], dx: number, dy: number, locked: (node: Element) => boolean) {
  const selected = new Set<Element>()
  let parent: HTMLElement | undefined
  for (const node of selection) {
    const item = layoutItem(node)
    if (!item?.parentElement || (parent && item.parentElement !== parent)) return
    parent = item.parentElement
    selected.add(item)
  }
  if (!parent) return
  const css = getComputedStyle(parent)
  const flex = css.display.includes('flex')
  let column = flex ? css.flexDirection.startsWith('column') : css.gridAutoFlow.includes('column')
  // A one-track grid wraps after every item, e.g. a card grid on mobile.
  if (!flex) {
    const tracks = column ? css.gridTemplateRows : css.gridTemplateColumns
    if (!tracks.replace(/\[.*?\]/g, '').trim().includes(' ')) column = !column
  }
  const vertical = css.writingMode !== 'horizontal-tb'
  const step = column !== vertical ? dy : dx
  if (!step) return
  const reversedAxis = column ? css.writingMode.endsWith('-rl') : css.direction === 'rtl'
  const reversed = reversedAxis !== (flex && css.flexDirection.endsWith('-reverse'))
  const forward = (step > 0) !== reversed

  const items: {node: Editable; order: number}[] = []
  for (const node of parent.children) {
    if (!(node instanceof HTMLElement || node instanceof SVGElement) || node.hasAttribute('data-visual-spacer')) continue
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.display === 'contents' || style.visibility !== 'visible' ||
        style.position === 'absolute' || style.position === 'fixed') {
      if (selected.has(node)) return
      continue
    }
    items.push({node, order: Number(style.order)})
  }
  items.sort((a, b) => a.order - b.order)
  // Start at the destination end. Each contiguous run crosses one neighbor,
  // keeping its internal order even when it was selected in reverse.
  if (forward) items.reverse()
  const moves: {target: Target; operation: Change}[] = []
  let anchor: typeof items[number] | undefined
  for (const item of items) {
    if (!selected.has(item.node)) {
      anchor = item
    } else if (anchor && !locked(anchor.node)) {
      const target = inspect(item.node)
      moves.push({target, operation: {kind:'move', anchor:selector(anchor.node), position:forward ? 'after' : 'before'}})
      if (anchor.order !== item.order) {
        moves.push({target, operation: {kind:'style', styles:{order:String(anchor.order)}}})
      }
    }
  }
  return moves
}

function adjustLine(target: Target, parent: DOMMatrix, frame: ReturnType<typeof lineFrame>, fromStart: boolean, dx: number, dy: number, snap: boolean) {
  const fixed = frame.matrix.transformPoint(frame.points[fromStart ? 1 : 0])
  const original = frame.matrix.transformPoint(frame.points[fromStart ? 0 : 1])
  const moved = snapEnd(fixed, {x:original.x + dx, y:original.y + dy}, snap)
  const a = parent.transformPoint(fixed), b = parent.transformPoint(moved)
  const {angle, length} = fromStart ? segment(b, a) : segment(a, b)
  const {sx} = transformOf(target)
  const patch = transformStyle(target, {angle:angle - (sx < 0 ? 180 : 0)})
  const delta = parent.transformPoint({x:(moved.x-original.x)/2, y:(moved.y-original.y)/2})
  patch.width = Math.max(1, length/Math.abs(sx)) + 'px'
  patch.translate = translateBy(patch.translate ?? target.styles.translate,delta.x,delta.y)
  return patch
}

function textSizing(node: Editable, target: Target) {
  // Keep a single inline run on its natural baseline. For boxes, distinguish
  // an explicit height (including a previous resize) from auto-sized copy.
  if (target.styles.display === 'inline' && node.getClientRects().length === 1) return 'inline'
  const height = node.computedStyleMap?.().get('height')?.toString() ?? node.style.height
  return height.endsWith('px') ? 'fixed' : 'auto'
}

function scaleText(target: Target, dx: number, dy: number, sizing: ReturnType<typeof textSizing>) {
  const {width, height} = target.box
  const font = parseFloat(target.styles['font-size']) || 1
  // Project the pointer onto the box diagonal, keeping a single scale factor
  // for width and type even when the pointer leaves that diagonal.
  const scale = 1 + (width * dx + height * dy) / Math.max(1, width ** 2 + height ** 2)
  const size = Math.max(1, Math.round(font * scale * 100) / 100)
  const scaled = (length: number) => Math.max(8, Math.round(length * size / font * 100) / 100)
  const patch: Record<string, string> = sizing === 'inline' ? {} : resizeBox(target, scaled(width), scaled(height))
  if (sizing === 'auto') patch.height = 'auto'
  patch['font-size'] = size + 'px'
  // Fixed or inherited pixel values need to follow the new type size too.
  for (const key of ['line-height', 'letter-spacing']) {
    const value = parseFloat(target.styles[key])
    if (Number.isFinite(value)) patch[key] = Number((value / font).toFixed(5)) + (key === 'letter-spacing' ? 'em' : '')
  }
  return patch
}

function resize(target: Target, handle: string, dx: number, dy: number, unlock: boolean) {
  const { width, height } = target.box
  const left = handle.includes('w')
  const top = handle.includes('n')
  const corner = handle.length === 2
  let w = dx ? Math.max(8, width + (left ? -dx : dx)) : width
  let h = dy ? Math.max(8, height + (top ? -dy : dy)) : height
  const preserveRatio = corner && !unlock && target.tag === 'img' && width > 0 && height > 0
  if (preserveRatio) {
    const ratio = Math.abs(dx) > Math.abs(dy) ? w / width : h / height
    w = width * ratio
    h = height * ratio
  }
  if (corner) {
    w = Math.round(w)
    h = Math.round(h)
  }
  return resizeBox(target, w, h)
}

// A card can cross between peer columns or lists. Restrict reparenting to
// compatible containers so dropping onto a card title never nests a card in it.
function dropContainer(node: Editable, parent: HTMLElement, x: number, y: number) {
  if (!parent.matches('ul,ol,section,article,div,aside,nav')) return parent
  const hit = document.elementFromPoint(x,y)
  if (!hit || parent.contains(hit)) return parent
  const peer = [...(parent.parentElement?.children ?? [])].find(el => el.contains(hit))
  if (!(peer instanceof HTMLElement) || peer.localName !== parent.localName) return parent
  if (!peer.matches('ul,ol') && !/flex|grid/.test(getComputedStyle(peer).display)) return parent
  if (peer.children.length && ![...peer.children].some(child => child.localName === node.localName)) return parent
  return peer
}

export function reorderAt(node: Editable, x: number, y: number, guide?: Guide): Change | undefined {
  // The ring extends beyond the flow box. Crossing a sibling while moving
  // the caption should translate it without changing the document order.
  if (!node.parentElement || node.parentElement === document.documentElement || textPathOf(node)?.type === 'circle') return
  const parent = dropContainer(node, node.parentElement, x, y)
  if (parent !== node.parentElement && !parent.children.length) {
    guide?.(parent)
    return {kind:'move', anchor:selector(parent), position:'inside'}
  }
  const siblings = [...parent.children].filter(el => el !== node && !isLayer(el) && !el.matches('script,style,link,[data-visual-spacer]'))
  let closest: Element | undefined
  let distance = 22
  for (const sibling of siblings) {
    const { top, bottom, left, right, width, height } = sibling.getBoundingClientRect()
    if (!width || !height) continue
    const d = Math.hypot(Math.max(0, left - x, x - right), Math.max(0, top - y, y - bottom))
    if (d < distance) {
      distance = d
      closest = sibling
    }
  }
  if (!closest) return
  const rect = closest.getBoundingClientRect()
  const { display, flexDirection, gridTemplateColumns, direction } = getComputedStyle(parent)
  const horizontal = display.includes('flex') ? flexDirection.startsWith('row')
    : display.includes('grid') ? gridTemplateColumns.split(' ').length > 1
    : getComputedStyle(closest).display.startsWith('inline')
  const reverse = (horizontal && direction === 'rtl') !== (display.includes('flex') && flexDirection.endsWith('-reverse'))
  const far = horizontal ? x >= rect.left + rect.width / 2 : y >= rect.top + rect.height / 2
  const after = far !== reverse
  guide?.(closest, far, horizontal)
  return { kind: 'move', anchor: selector(closest), position: after ? 'after' : 'before' }
}

export function beginGesture(node: Editable, target: Target, handle: string, start: PointerEvent, guide: Guide) {
  let release: (() => void) | undefined
  let operation: Change | undefined
  let dragging = false
  const scaling = target.isTextBox && (handle === 'sw' || handle === 'se') && textSizing(node, target)
  const reflow = target.isTextBox && (handle === 'w' || handle === 'e')
  const move = handle === 'move'
  const rotating = handle.startsWith('rotate-')
  const frame = !move && !rotating && isLine(node) ? lineFrame(node) : null
  const before = geometry(node)
  const local = target.localSize ? {...target,box:{...target.box,...target.localSize}} : target
  const inverse = before.matrix.inverse()
  const parent = axes(node.parentElement).inverse()
  const anchor = before.anchor(handle)
  const group = target.structure === 'group'
  const angleAt = (point: PointerEvent) => {
    const {x,y} = parent.transformPoint({x:point.clientX-before.center.x, y:point.clientY-before.center.y})
    return Math.atan2(y,x)*180/Math.PI
  }
  const initialAngle = angleAt(start)
  const line = frame && !frame.shape && (handle === 'start' || handle === 'end') ? frame : null
  const [, index, side] = handle.split('-')

  return {
    id: start.pointerId,
    move(event: PointerEvent, free: boolean, delta?: {x: number; y: number}) {
      if (start.pointerId !== event.pointerId) return
      const pointer = delta ?? {x:Math.round(event.clientX - start.clientX), y:Math.round(event.clientY - start.clientY)}
      if (!dragging && Math.hypot(pointer.x, pointer.y) < 5) return
      const localDelta = move || frame || rotating ? pointer : inverse.transformPoint(pointer)
      const dx = handle === 'n' || handle === 's' ? 0 : localDelta.x
      const dy = handle === 'e' || handle === 'w' ? 0 : localDelta.y
      dragging = true
      release?.()
      release = undefined
      guide()
      if (!dx && !dy) {
        if (line) renderStroke(node)
        operation = undefined
        return
      }
      if (rotating) {
        const current = transformOf(target).angle
        const change = (angleAt(event) - initialAngle + 540) % 360 - 180
        const angle = event.shiftKey ? Math.round((current + change)/15)*15 : Math.round((current + change)*100)/100
        if (Math.abs(angle-current) < .001) { operation = undefined; return }
        const patch = transformStyle(target,{angle})
        operation = {kind:'style',styles:patch}
        release = styles(node,{...patch,transition:'none'})
        return
      }
      if (frame && !line) {
        const i = handle === 'start' ? 0 : handle === 'end' ? frame.points.length - 1 : Number(index)
        operation = dragPoint(frame, i, side === 'in' || side === 'out' ? side : undefined, dx, dy, event.altKey, event.shiftKey)
        renderStroke(node, operation)
        release = () => renderStroke(node, frame.shape)
        return
      }
      const outward = handle.includes('w') ? -dx : dx
      const vertical = handle.includes('n') ? -dy : dy
      const {width,height} = local.box
      const patch = move ? moveOffset(node, target, dx, dy)
        : line ? adjustLine(target, parent, line, handle === 'start', dx, dy, event.shiftKey)
        : group ? scaleGroup(target, 1 + (outward*width + vertical*height) / Math.max(1,width**2 + height**2))
        : scaling ? scaleText(local, outward, dy, scaling)
        : reflow ? resizeTextBox(local, Math.max(8, width + outward))
        : resize(local, handle, dx, dy, event.shiftKey)
      const snapped = move && !free && !event.altKey && !isLayer(node)
        ? reorderAt(node, event.clientX, event.clientY, guide) : undefined
      operation = snapped || { kind: 'style', styles: patch }
      release = styles(node, { ...patch, transition: 'none', ...(line ? {'max-width':'none'} : {}), ...(snapped ? { opacity: '0.6' } : {}) })
      if (line) renderStroke(node)
      if (!move && !line) {
        // Reflow can move the frame. Keep the opposite corner stationary
        // in screen space and apply its correction in the parent's axes.
        const after = geometry(node).anchor(handle)
        const delta = parent.transformPoint({x:anchor.x-after.x, y:anchor.y-after.y})
        const x = delta.x, y = reflow && before.matrix.isIdentity ? 0 : delta.y
        if (Math.abs(x) > 0.02 || Math.abs(y) > 0.02) {
          // CSS translate doesn't apply to non-replaced inline elements.
          const shift = scaling === 'inline' ? inlineOffset(node, x, y)
            : {translate:translateBy(patch.translate ?? target.styles.translate,x,y)}
          Object.assign(patch, shift)
          const undoSize = release
          const undoShift = styles(node, shift)
          release = () => { undoShift(); undoSize() }
        }
      }
    },
    finish() {
      release?.()
      guide()
      if (operation?.kind === 'move' && operation.position !== 'inside') {
        const adjacent = operation.position === 'before' ? node.nextElementSibling : node.previousElementSibling
        if (adjacent && selector(adjacent) === operation.anchor) return
      }
      return operation && { operation, target }
    }
  }
}

function inlineOffset(node: Editable, x: number, y: number) {
  const css = getComputedStyle(node)
  const positioned = css.position !== 'static'
  const shift: Record<string, string> = {}
  if (!positioned) shift.position = 'relative'
  if (x) shift.left = (positioned ? parseFloat(css.left) || 0 : 0) + x + 'px'
  if (y) shift.top = (positioned ? parseFloat(css.top) || 0 : 0) + y + 'px'
  return shift
}
