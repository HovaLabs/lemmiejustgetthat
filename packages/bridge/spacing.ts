import type { Change, Target } from '../protocol'
import { styles, type Editable } from './preview'
import { inspect } from './target'
import { axes, geometry } from './geometry'

const sides = ['top', 'right', 'bottom', 'left'] as const
const length = (css: CSSStyleDeclaration, key: string) => parseFloat(css.getPropertyValue(key)) || 0
const horizontal = (key: string) => /left|right|column/.test(key)

// Draw handles between neighbors that actually share a row or column. Ordering
// by painted bounds also covers reversed flex directions and explicitly placed grid cells.
function gaps(items: DOMRect[], across: boolean, show: (x: number, y: number) => void) {
  const start = across ? 'left' : 'top'
  const end = across ? 'right' : 'bottom'
  const near = across ? 'top' : 'left'
  const far = across ? 'bottom' : 'right'
  const ordered = items.toSorted((a, b) => a[start] - b[start])
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i]
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j]
      const low = Math.max(a[near], b[near])
      const high = Math.min(a[far], b[far])
      if (low + 8 > high) continue
      if (b[start] >= a[end] - 1) {
        const mid = (a[end] + b[start]) / 2
        const cross = (low + high) / 2
        show(across ? mid : cross, across ? cross : mid)
      }
      break
    }
  }
}

export function spacing(host: HTMLElement) {
  const root = host.shadowRoot!
  const sheet = document.createElement('style')
  sheet.textContent = `
    .space-grip {position:fixed; pointer-events:auto; touch-action:none; transform:translate(-50%,-50%);
      width:24px; height:12px; display:grid; place-items:center; cursor:ns-resize; user-select:none}
    .space-grip[data-x] {width:12px; height:24px; cursor:ew-resize}
    .space-grip::before {content:""; width:17px; height:3px; border-radius:9px; background:#e34887;
      box-shadow:0 0 0 1.25px white}
    .space-grip[data-x]::before {width:3px; height:17px}
    .space-grip:hover::before {background:#b5135c}
    .space-value {position:fixed; pointer-events:none; border-radius:99px; padding:3px 8px;
      background:#ab2059; color:white; white-space:nowrap; transform:translate(-50%,-100%); z-index:1}
  `
  const readout = document.createElement('output')
  readout.className = 'space-value'
  readout.hidden = true
  root.append(sheet, readout)
  const grips: HTMLElement[] = []
  let active = false

  function draw(node: Editable | null) {
    if (active) return
    let count = 0
    const frame = node instanceof HTMLElement && node.isConnected ? geometry(node) : null
    function grip(key: string, localX: number, localY: number, value: number) {
      if (!frame) return
      const offset = frame.matrix.transformPoint({x:localX,y:localY})
      const x = frame.center.x+offset.x, y = frame.center.y+offset.y
      if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) return
      let el = grips[count++]
      if (!el) {
        el = document.createElement('div')
        el.className = 'space-grip'
        grips.push(el)
        root.append(el)
      }
      el.dataset.handle = 'spacing-' + key
      el.toggleAttribute('data-x', horizontal(key))
      el.style.left = x + 'px'
      el.style.top = y + 'px'
      el.style.transform = 'translate(-50%,-50%) ' + frame.outline.transform
      el.title = key.replace('-', ' ') + ' · ' + Math.round(value) + ' px'
    }

    if (node && frame) {
      const css = getComputedStyle(node)
      const rect = new DOMRect(-frame.width/2,-frame.height/2,frame.width,frame.height)
      const layout = /flex|grid/.test(css.display)
      const container = layout || node.hasAttribute('data-visual-frame') ||
        node.matches('main,header,footer,section,aside,nav,article,form,div,figure,fieldset,li')
      if (container && rect.width >= 64 && rect.height >= 40) {
        for (const side of sides) {
          const key = 'padding-' + side
          const value = length(css, key)
          if (!layout && !value && !node.hasAttribute('data-visual-frame')) continue
          const inset = Math.max(8, length(css, 'border-' + side + '-width') + value / 2)
          const x = side === 'left' ? rect.left + inset : side === 'right' ? rect.right - inset : rect.left + rect.width / 2
          const y = side === 'top' ? rect.top + inset : side === 'bottom' ? rect.bottom - inset : rect.top + rect.height / 2
          grip(key, x, y, value)
        }
      }
      if (layout && node.childElementCount > 1) {
        const items: DOMRect[] = []
        const inverse = frame.matrix.inverse()
        for (const child of node.children) {
          const box = child.getBoundingClientRect()
          if (box.width && box.height && box.bottom > 0 && box.right > 0 &&
              box.top < innerHeight && box.left < innerWidth && !/absolute|fixed/.test(getComputedStyle(child).position)) {
            const {width,height,center} = geometry(child)
            const {x,y} = inverse.transformPoint({x:center.x-frame.center.x, y:center.y-frame.center.y})
            items.push(new DOMRect(x-width/2,y-height/2,width,height))
          }
        }
        const both = css.display.includes('grid') || css.flexWrap !== 'nowrap'
        const column = css.flexDirection.startsWith('column')
        if (both || !column) gaps(items, true, (x, y) => grip('column-gap', x, y, length(css, 'column-gap')))
        if (both || column) gaps(items, false, (x, y) => grip('row-gap', x, y, length(css, 'row-gap')))
      }
    }
    while (grips.length > count) grips.pop()!.remove()
  }

  function begin(node: Editable, handle: string, start: PointerEvent) {
    const target = inspect(node)
    const inverse = axes(node).inverse()
    const key = handle.slice('spacing-'.length)
    const previous = parseFloat(target.styles[key]) || 0
    const across = horizontal(key)
    const direction = /right|bottom/.test(key) ? -1 : 1
    const padding = key.startsWith('padding-')
    let operation: Change | undefined
    let release: (() => void) | undefined
    active = true
    return {
      id: start.pointerId,
      move(event: PointerEvent, _free: boolean) {
        if (event.pointerId !== start.pointerId) return
        const {x,y} = inverse.transformPoint({x:event.clientX-start.clientX,y:event.clientY-start.clientY})
        const delta = across ? x : y
        const value = Math.max(0, previous + Math.round(direction * delta))
        release?.()
        release = undefined
        operation = undefined
        if (value !== previous) {
          const patch: Record<string, string> = {[key]: value + 'px'}
          if (padding && (event.altKey || event.shiftKey)) {
            for (const side of sides) {
              if (event.shiftKey || horizontal(side) === across) patch['padding-' + side] = value + 'px'
            }
          }
          if (!padding && event.shiftKey) patch.gap = value + 'px'
          operation = {kind: 'style', styles: patch}
          release = styles(node, {...patch, transition:'none'})
        }
        readout.hidden = false
        readout.textContent = Math.round(value) + ' px'
        readout.style.left = Math.max(36, Math.min(innerWidth - 36, event.clientX)) + 'px'
        readout.style.top = (event.clientY > 44 ? event.clientY - 14 : event.clientY + 42) + 'px'
        for (const grip of grips) grip.style.opacity = '0'
      },
      finish(): {target: Target; operation: Change} | undefined {
        release?.()
        readout.hidden = true
        active = false
        for (const grip of grips) grip.style.removeProperty('opacity')
        return operation && {target, operation}
      }
    }
  }
  return {draw, begin}
}
