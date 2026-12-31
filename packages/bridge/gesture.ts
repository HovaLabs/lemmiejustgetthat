import type { Change, Target } from '../protocol'
import { resizeBox } from '../resize'
import { isLayer } from './insert'
import { type Editable, styles } from './preview'
import { selector } from './target'
import type { overlay } from './overlay'

type Guide = ReturnType<typeof overlay>['guide']

export function offset(target: Target, dx: number, dy: number) {
  const [x = '0px', y = '0px'] = target.styles.translate === 'none' ? [] : target.styles.translate.split(' ')
  const add = (value: string, pixels: number) => {
    if (!pixels) return value
    if (/^-?[.\d]+px$/.test(value)) return (parseFloat(value) + pixels) + 'px'
    return `calc(${value} + ${pixels}px)`
  }
  return { translate: add(x, dx) + ' ' + add(y, dy) }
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
      if (!move && !dx && !dy) { operation = undefined; return }
      const patch = move ? offset(target, dx, dy) : resize(target, handle, dx, dy, event.shiftKey)
      const snapped = move && !free && !event.altKey && !isLayer(node)
        ? snap(node, event.clientX, event.clientY, guide) : undefined
      operation = snapped || { kind: 'style', styles: patch }
      release = styles(node, { ...patch, transition: 'none', ...(snapped ? { opacity: '0.6' } : {}) })
      if (!move && node instanceof HTMLImageElement) {
        // Centered and right-aligned layouts can move the frame as it grows.
        // Measure that reflow so the edge opposite the pointer stays put.
        const before = target.box
        const after = node.getBoundingClientRect()
        const x = before.x - after.x + (handle.includes('w') ? before.width - after.width : 0)
        const y = before.y - after.y + (handle.includes('n') ? before.height - after.height : 0)
        if (Math.abs(x) > 0.02 || Math.abs(y) > 0.02) {
          const shift = offset(target, x, y)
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
