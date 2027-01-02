import type { Change, Target } from '../protocol'
import { moveOffset, reorderAt } from './gesture'
import { axes } from './geometry'
import { isLayer, isLine } from './insert'
import type { Editable } from './preview'
import { inspect, isTextBox } from './target'

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'horizontal' | 'vertical'

function bounds(node: Element) {
  const path = isLine(node) && node.shadowRoot?.querySelector('[data-line-path]')
  if (!path) return node.getBoundingClientRect()
  const rect = path.getBoundingClientRect()
  const thickness = parseFloat(getComputedStyle(node).height)
  return new DOMRect(rect.left - thickness / 2, rect.top - thickness / 2, rect.width + thickness, rect.height + thickness)
}

function union(nodes: Editable[]) {
  const rects = nodes.map(bounds)
  const x = Math.min(...rects.map(r => r.left))
  const y = Math.min(...rects.map(r => r.top))
  return new DOMRect(x, y, Math.max(...rects.map(r => r.right)) - x, Math.max(...rects.map(r => r.bottom)) - y)
}

// Work in one dimension at a time so vertical and horizontal operations
// share the same spacing rules, including for differently sized elements.
function axis(rect: DOMRect, vertical: boolean) {
  const [start, end, near, far] = vertical
    ? [rect.top, rect.bottom, rect.left, rect.right]
    : [rect.left, rect.right, rect.top, rect.bottom]
  return {start, end, near, far, center:(start + end) / 2}
}
type Span = ReturnType<typeof axis>

export function alignSelection(nodes: Editable[], alignment: Alignment) {
  const changes: {target: Target; operation: Change}[] = []
  const distribute = alignment === 'horizontal' || alignment === 'vertical'
  if (nodes.length < (distribute ? 3 : 2)) return changes
  const vertical = ['top', 'middle', 'bottom', 'vertical'].includes(alignment)
  const items = nodes.map(node => ({node, ...axis(bounds(node), vertical)})).sort((a,b) => a.start - b.start)
  const first = items[0].start
  // When items overlap, the last item may end inside an earlier one.
  // Keep both outer items fixed during distribution.
  const last = distribute ? items.at(-1)!.end : Math.max(...items.map(item => item.end))
  const total = items.reduce((sum, item) => sum + item.end - item.start, 0)
  const gap = (last - first - total) / (items.length - 1)
  let next = first
  for (const item of items) {
    const offset = distribute ? next - item.start :
      alignment === 'left' || alignment === 'top' ? first - item.start :
      alignment === 'right' || alignment === 'bottom' ? last - item.end :
      (first + last) / 2 - item.center
    next += item.end - item.start + gap
    if (Math.abs(offset) < 0.01) continue
    const target = inspect(item.node)
    const styles = moveOffset(item.node, target, vertical ? 0 : offset, vertical ? offset : 0)
    changes.push({target, operation:{kind:'style', styles}})
  }
  return changes
}

function visible(node: Element): node is Editable {
  return (node instanceof HTMLElement || (node instanceof SVGElement && !node.ownerSVGElement)) &&
    !node.matches('script,style,link,br,template,option,source,[data-visual-spacer]') &&
    node.checkVisibility({visibilityProperty:true, opacityProperty:true})
}

function onScreen(box: DOMRect) {
  return box.width > 0 && box.height > 0 && box.right >= 0 && box.bottom >= 0 && box.left <= innerWidth && box.top <= innerHeight
}

// Neighbors are measured before the first mutation, so a live resize cannot
// drag its own snap target along with it. Include adjacent layout regions.
function neighbors(nodes: Editable[]) {
  const candidates = new Set<Element>()
  const parents = new Set(nodes.map(node => node.parentElement))
  for (const node of nodes) {
    let child: Element = node
    while (child.parentElement) {
      const parent: HTMLElement = child.parentElement
      for (const peer of parent.children) if (peer !== child) candidates.add(peer)
      if (parent === document.body) break
      child = parent
    }
    if (node.parentElement) candidates.add(node.parentElement)
  }
  const peers = {x: [] as Peer[], y: [] as Peer[]}
  for (const candidate of candidates) {
    if (nodes.some(node => node.contains(candidate)) || !visible(candidate)) continue
    const rect = bounds(candidate)
    if (!onScreen(rect)) continue
    const sibling = parents.has(candidate.parentElement)
    peers.x.push({...axis(rect, false), sibling})
    peers.y.push({...axis(rect, true), sibling})
  }
  return peers
}

type Mark = {from: number; to: number; at: number; gap?: boolean}
type Peer = Span & {sibling: boolean}

// The midpoint of the common strip puts the label *between* the two
// objects. For diagonal measurements, extend from the nearer corners.
function cross(a: Span, b: Span) {
  return (Math.max(a.near, b.near) + Math.min(a.far, b.far)) / 2
}

function snapAxis(box: Span, peers: Peer[], edge: 'start' | 'end' | 'move', tolerance: number) {
  let best: {offset: number; marks: Mark[]} | undefined
  function offer(offset: number, ...marks: Mark[]) {
    if (Math.abs(offset) > tolerance || (best && Math.abs(offset) >= Math.abs(best.offset))) return
    best = {offset, marks}
  }
  // A nearby column is a useful alignment reference, but its contents do
  // not belong to this row. Avoid measuring gaps across intervening items.
  let row = peers.filter(p => p.sibling && p.near < box.far && p.far > box.near)
  if (row.some(p => p.start < box.end && p.end > box.start)) row = []
  const [left, prior] = row.filter(p => p.end <= box.start).sort((a,b) => b.end - a.end)
  const [right, following] = row.filter(p => p.start >= box.end).sort((a,b) => a.start - b.start)
  if (edge === 'move' && left && right) {
    const d = (right.start - box.end - (box.start - left.end)) / 2
    offer(d, {gap:true, from:left.end, to:box.start + d, at:cross(left, box)},
      {gap:true, from:box.end + d, to:right.start, at:cross(box, right)})
  }
  if (edge !== 'end' && prior && prior.end < left.start) {
    const target = left.end + left.start - prior.end
    offer(target - box.start, {gap:true, from:prior.end, to:left.start, at:cross(prior, left)},
      {gap:true, from:left.end, to:target, at:cross(left, box)})
  }
  if (edge !== 'start' && following && right.end < following.start) {
    const target = right.start - (following.start - right.end)
    offer(target - box.end, {gap:true, from:target, to:right.start, at:cross(box, right)},
      {gap:true, from:right.end, to:following.start, at:cross(right, following)})
  }
  for (const p of peers) {
    const from = Math.min(p.near, box.near)
    const to = Math.max(p.far, box.far)
    for (const at of [p.start, p.end]) {
      if (edge !== 'end') offer(at - box.start, {from, to, at})
      if (edge !== 'start') offer(at - box.end, {from, to, at})
    }
    if (edge === 'move') offer(p.center - box.center, {from, to, at:p.center})
  }
  return best
}

export function precision(host: HTMLElement, eligible: (node: Editable) => boolean = () => true) {
  const root = host.shadowRoot!
  const sheet = document.createElement('style')
  sheet.textContent = `
    #precision { position:fixed; inset:0; overflow:hidden; pointer-events:none; user-select:none; --guide:#d41c75; color:var(--guide) }
    #precision * { position:absolute; pointer-events:none }
    #marquee { background:#5755eb1a; border:1px solid var(--accent) }
    .snap-guide,.measurement { background:currentColor }
    .measurement::before,.measurement::after { content:""; position:absolute; width:1px; height:7px; top:-3px; background:currentColor }
    .measurement::after { right:0 }
    .measurement.vertical::before,.measurement.vertical::after { width:7px; height:1px; left:-3px; top:0 }
    .measurement.vertical::after { top:auto; bottom:0 }
    .measurement b { background:var(--guide); color:white; padding:2px 5px; font-variant-numeric:tabular-nums;
      border-radius:5px; white-space:nowrap; left:50%; top:50%; transform:translate(-50%,-50%) scale(var(--guide-size,1)) }`
  const layer = document.createElement('div')
  layer.id = 'precision'
  layer.setAttribute('aria-hidden', 'true')
  root.append(sheet, layer)

  let marquee: {x:number; y:number; candidates:{node:Editable; rect:DOMRect}[]} | undefined
  let drag: {nodes:Editable[]; handle:string; start:PointerEvent; scale:number; box:DOMRect; peers?:ReturnType<typeof neighbors>} | undefined
  function clear() {
    marquee = drag = undefined
    layer.replaceChildren()
  }

  function mark(vertical: boolean, {from, to, at, gap}: Mark) {
    if (to <= from) return
    const line = document.createElement('div')
    line.className = (gap ? 'measurement' : 'snap-guide') + (vertical ? ' vertical' : '')
    line.style.cssText = vertical
      ? `left:${at}px;top:${from}px;height:${to - from}px;width:1px`
      : `top:${at}px;left:${from}px;width:${to - from}px;height:1px`
    if (gap) {
      const label = document.createElement('b')
      label.textContent = Math.round(to - from) + ' px'
      line.append(label)
    }
    layer.append(line)
  }

  return {
    clear,
    startMarquee(event: PointerEvent) {
      clear()
      const candidates = []
      for (const node of document.body.querySelectorAll('*')) {
        if (!visible(node) || !eligible(node)) continue
        const rect = bounds(node)
        if (onScreen(rect)) candidates.push({node, rect})
      }
      marquee = {x:event.clientX, y:event.clientY, candidates}
      const outline = document.createElement('div')
      outline.id = 'marquee'
      layer.append(outline)
    },
    marquee(event: PointerEvent) {
      const hits: Editable[] = []
      if (!marquee) return hits
      const left = Math.min(event.clientX, marquee.x), right = Math.max(event.clientX, marquee.x)
      const top = Math.min(event.clientY, marquee.y), bottom = Math.max(event.clientY, marquee.y)
      const outline = layer.firstElementChild as HTMLElement
      outline.style.cssText = `left:${left}px;top:${top}px;width:${right-left}px;height:${bottom-top}px`
      // DOM order puts parents first. Never move both a wrapper and its contents.
      for (const {node,rect} of marquee.candidates) {
        if (rect.left >= left && rect.top >= top && rect.right <= right && rect.bottom <= bottom &&
            node.isConnected && !hits.at(-1)?.contains(node)) hits.push(node)
      }
      return hits
    },
    measure(selection: Editable[], hovered: Editable | null | undefined, scale = 1) {
      if (drag || marquee) return
      layer.replaceChildren()
      if (!selection.length || !hovered || selection.includes(hovered)) return
      layer.style.setProperty('--guide-size', String(Math.min(2, 1 / scale)))
      const a = union(selection), b = bounds(hovered)
      const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      for (const vertical of [false, true]) {
        const first = axis(a, vertical), second = axis(b, vertical)
        const at = cross(first, second)
        if (overlap) {
          for (const key of ['start','end'] as const) {
            mark(vertical, {gap:true, at, from:Math.min(first[key], second[key]), to:Math.max(first[key], second[key])})
          }
        } else {
          mark(vertical, {gap:true, at, from:Math.min(first.end, second.end), to:Math.max(first.start, second.start)})
        }
      }
    },
    startDrag(nodes: Editable[], handle: string, start: PointerEvent, scale = 1) {
      clear()
      if (!nodes.length || (handle !== 'move' && !/^(n|s|e|w|ne|nw|se|sw)$/.test(handle))) return
      if (handle !== 'move' && (nodes[0].hasAttribute('data-visual-group') || !axes(nodes[0]).isIdentity)) return
      if ((handle === 'sw' || handle === 'se') && isTextBox(nodes[0])) return
      layer.style.setProperty('--guide-size', String(Math.min(2, 1 / scale)))
      drag = {nodes, handle, start, scale, box:union(nodes)}
    },
    snap(event: PointerEvent, free: boolean) {
      if (!drag || event.pointerId !== drag.start.pointerId) return
      layer.replaceChildren()
      if (event.ctrlKey) return
      const {nodes, handle, start, scale, box} = drag
      const move = handle === 'move'
      const dx = move || /[ew]/.test(handle) ? Math.round(event.clientX - start.clientX) : 0
      const dy = move || /[ns]/.test(handle) ? Math.round(event.clientY - start.clientY) : 0
      if (Math.hypot(dx,dy) < 5) return
      if (move && !free && !event.altKey && !isLayer(nodes[0]) && reorderAt(nodes[0], event.clientX, event.clientY)) return
      const peers = drag.peers ??= neighbors(nodes)
      const delta = {x:dx, y:dy}
      const corner = !move && handle.length === 2
      const ratio = corner && nodes[0] instanceof HTMLImageElement && !event.shiftKey
      const tolerance = Math.min(10, (move ? 5 : 2) / Math.max(scale, 0.1))
      for (const vertical of [false,true]) {
        const key = vertical ? 'y' : 'x'
        const edge = move ? 'move' : handle.includes(vertical ? 'n' : 'w') ? 'start' : 'end'
        if (!move && !delta[key]) continue
        if (ratio && vertical !== (Math.abs(dy) >= Math.abs(dx))) continue
        const moving = axis(box, vertical)
        if (edge !== 'end') moving.start += delta[key]
        if (edge !== 'start') moving.end += delta[key]
        if (move) moving.center += delta[key]
        if (move || handle.includes(vertical ? 'w' : 'n')) moving.near += vertical ? dx : dy
        if (move || handle.includes(vertical ? 'e' : 's')) moving.far += vertical ? dx : dy
        const match = snapAxis(moving, peers[key], edge, delta[key] ? tolerance : 0)
        if (!match || (!move && moving.end - moving.start + (edge === 'start' ? -1 : 1) * match.offset < 8)) continue
        delta[key] += match.offset
        for (const guide of match.marks) mark(guide.gap ? vertical : !vertical, guide)
      }
      return delta
    },
  }
}
