import type { Change, Target } from '../protocol'
import { resizeBox, resizeTextBox } from '../resize'
import { isLayer, isLine } from './insert'
import { dragPoint, lineFrame, lineTransform, renderStroke, segment, snapEnd } from './line'
import { type Editable, styles } from './preview'
import { selector } from './target'
import type { overlay } from './overlay'

type Guide = ReturnType<typeof overlay>['guide']

export function moveOffset(node: Editable, target: Target, dx: number, dy: number) {
  // Non-replaced inline text ignores CSS translate.
  return target.isTextBox && target.styles.display === 'inline'
    ? inlineOffset(node, dx, dy) : offset(target, dx, dy)
}

function offset(target: Target, dx: number, dy: number) {
  const [x = '0px', y = '0px'] = target.styles.translate === 'none' ? [] : target.styles.translate.split(' ')
  const add = (value: string, pixels: number) => {
    if (!pixels) return value
    if (/^-?[.\d]+px$/.test(value)) return (parseFloat(value) + pixels) + 'px'
    return `calc(${value} + ${pixels}px)`
  }
  return { translate: add(x, dx) + ' ' + add(y, dy) }
}

function adjustLine(target: Target, frame: ReturnType<typeof lineFrame>, fromStart: boolean, dx: number, dy: number, snap: boolean) {
  const fixed = frame.matrix.transformPoint(frame.points[fromStart ? 1 : 0])
  const original = frame.matrix.transformPoint(frame.points[fromStart ? 0 : 1])
  const moved = snapEnd(fixed, {x:original.x + dx, y:original.y + dy}, snap)
  const {angle, length} = fromStart ? segment(moved, fixed) : segment(fixed, moved)
  return {
    width: Math.max(1, length) + 'px',
    transform: lineTransform(angle),
    ...offset(target, (moved.x - original.x) / 2, (moved.y - original.y) / 2)
  }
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
  const patch = resizeBox(target, w, h)
  if (target.tag !== 'img' && (left || top)) {
    Object.assign(patch, offset(target, left ? Math.round(width - w) : 0, top ? Math.round(height - h) : 0))
  }
  return patch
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

function snap(node: Editable, x: number, y: number, guide: Guide): Change | undefined {
  if (!node.parentElement || node.parentElement === document.documentElement) return
  const parent = dropContainer(node, node.parentElement, x, y)
  if (parent !== node.parentElement && !parent.children.length) {
    guide(parent)
    return {kind:'move', anchor:selector(parent), position:'inside'}
  }
  const siblings = [...parent.children].filter(el => el !== node && !isLayer(el) && !el.matches('script,style,link'))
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
  guide(closest, far, horizontal)
  return { kind: 'move', anchor: selector(closest), position: after ? 'after' : 'before' }
}

export function beginGesture(node: Editable, target: Target, handle: string, start: PointerEvent, guide: Guide) {
  let release: (() => void) | undefined
  let operation: Change | undefined
  let dragging = false
  const scaling = target.isTextBox && (handle === 'sw' || handle === 'se') && textSizing(node, target)
  const reflow = target.isTextBox && (handle === 'w' || handle === 'e')
  const frame = handle !== 'move' && isLine(node) ? lineFrame(node) : null
  const line = frame && !frame.shape && (handle === 'start' || handle === 'end') ? frame : null
  const [, index, side] = handle.split('-')

  return {
    id: start.pointerId,
    move(event: PointerEvent, free: boolean) {
      if (start.pointerId !== event.pointerId) return
      const dx = handle === 'n' || handle === 's' ? 0 : Math.round(event.clientX - start.clientX)
      const dy = handle === 'e' || handle === 'w' ? 0 : Math.round(event.clientY - start.clientY)
      if (!dragging && Math.hypot(dx, dy) < 5) return
      dragging = true
      release?.()
      release = undefined
      guide()
      const move = handle === 'move'
      if (!move && !dx && !dy) {
        if (line) renderStroke(node)
        operation = undefined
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
      const patch = move ? moveOffset(node, target, dx, dy)
        : line ? adjustLine(target, line, handle === 'start', dx, dy, event.shiftKey)
        : scaling ? scaleText(target, outward, dy, scaling)
        : reflow ? resizeTextBox(target, Math.max(8, target.box.width + outward))
        : resize(target, handle, dx, dy, event.shiftKey)
      const snapped = move && !free && !event.altKey && !isLayer(node)
        ? snap(node, event.clientX, event.clientY, guide) : undefined
      operation = snapped || { kind: 'style', styles: patch }
      release = styles(node, { ...patch, transition: 'none', ...(line ? {'max-width':'none'} : {}), ...(snapped ? { opacity: '0.6' } : {}) })
      if (line) renderStroke(node)
      if (!move && (node instanceof HTMLImageElement || scaling || reflow)) {
        // Centered and right-aligned layouts can move the frame as it grows.
        // Measure that reflow so the edge opposite the pointer stays put.
        const before = target.box
        const after = node.getBoundingClientRect()
        const x = before.x - after.x + (handle.includes('w') ? before.width - after.width : 0)
        const y = reflow ? 0 : before.y - after.y + (handle.includes('n') ? before.height - after.height : 0)
        if (Math.abs(x) > 0.02 || Math.abs(y) > 0.02) {
          // CSS translate doesn't apply to non-replaced inline elements.
          const shift = scaling === 'inline' ? inlineOffset(node, x, y) : offset(target, x, y)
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
