import type { LinePath, PathPoint } from '../protocol'
import { axes } from './geometry'
import { control, pathData, splitPath } from './bezier'

export type Point = { x: number; y: number }

export function snapEnd(start: Point, end: Point, snap: boolean) {
  if (!snap) return end
  const dx = end.x - start.x
  const dy = end.y - start.y
  const step = Math.PI / 4
  const angle = Math.round(Math.atan2(dy, dx) / step) * step
  const length = Math.hypot(dx, dy)
  return {x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length}
}

export function segment(start: Point, end: Point) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  return {
    x: (start.x + end.x) / 2, y: (start.y + end.y) / 2,
    length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI
  }
}

export const lineTransform = (angle: number) => 'translate(-50%, -50%) rotate(' + angle + 'deg)'

// Keep the line's existing CSS frame as the origin for both the SVG stroke
// and its controls. Only the stroke itself receives pointer events.
const shapes = new WeakMap<Element, LinePath>()

export function createStroke(node: HTMLElement) {
  node.style.setProperty('pointer-events', 'none', 'important')
  // The inspector stores the stroke color in background-color. Don't paint
  // a second, straight strip behind the SVG in this empty span.
  node.style.setProperty('background-clip', 'text', 'important')
  node.attachShadow({mode:'open'}).innerHTML = `
    <svg width="1" height="1" style="position:absolute;left:50%;top:50%;overflow:visible;pointer-events:none"
      fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path data-line-path/>
      <path data-line-hit stroke="transparent" cursor="move"/>
    </svg>`
}

function scaledPoints(shape: LinePath | undefined, width: number): PathPoint[] {
  if (!shape) return [{x:-width / 2, y:0}, {x:width / 2, y:0}]
  if (shape.width === width) return shape.points
  const scale = width / shape.width
  const resize = (p: Point) => ({x:p.x * scale, y:p.y * scale})
  return shape.points.map(p => ({...resize(p), in:p.in && resize(p.in), out:p.out && resize(p.out)}))
}

export function renderStroke(node: Element, shape?: LinePath, editing = true) {
  if (shape) shapes.set(node, shape)
  else shapes.delete(node)
  const css = getComputedStyle(node)
  const path = node.shadowRoot!.querySelector<SVGPathElement>('[data-line-path]')!
  const hit = path.nextElementSibling!
  const d = pathData(scaledPoints(shape, parseFloat(css.width)))
  path.setAttribute('d', d)
  path.setAttribute('stroke', css.backgroundColor)
  path.setAttribute('stroke-width', css.height)
  hit.setAttribute('d', d)
  hit.setAttribute('stroke-width', String(parseFloat(css.height) + 10))
  hit.setAttribute('pointer-events', editing ? 'stroke' : 'none')
}

export function lineFrame(node: Element) {
  const width = parseFloat(getComputedStyle(node).width)
  const matrix = DOMMatrix.fromMatrix(node.shadowRoot!.querySelector('svg')!.getScreenCTM()!)
  const shape = shapes.get(node)
  return {width, matrix, shape, points:scaledPoints(shape, width)}
}

export function pathLength(node: Element) {
  if (shapes.has(node)) return node.shadowRoot!.querySelector<SVGPathElement>('[data-line-path]')!.getTotalLength()
}

export function addPoint(node: Element, pointer: Point) {
  const {width, matrix, points} = lineFrame(node)
  const split = splitPath(points, matrix.inverse().transformPoint(pointer))
  if (split) return {index:split.index, change:{kind:'path' as const, width, points:split.points}}
}

export function dragPoint(frame: Pick<ReturnType<typeof lineFrame>, 'matrix' | 'width' | 'points'>,
  index: number, side: 'in' | 'out' | undefined, dx: number, dy: number,
  independent: boolean, snap: boolean, closed = false): LinePath {
  const {matrix, width, points} = frame
  const anchor = points[index]
  const origin = matrix.transformPoint(side ? control(points, index, side, closed) : anchor)
  const fixed = side ? anchor : points[index === 0 ? (closed ? points.length - 1 : 1) : index - 1]
  const next = snapEnd(matrix.transformPoint(fixed), {x:origin.x + dx, y:origin.y + dy}, snap)
  const {x, y} = matrix.inverse().transformPoint(next)
  const point = {...anchor}
  if (side) {
    const offset = {x:x - anchor.x, y:y - anchor.y}
    point[side] = offset
    // Preserve a smooth tangent while keeping the other handle's reach.
    // Option/Alt breaks the tangent for a sharp turn.
    if (!independent && (closed || (index > 0 && index < points.length - 1))) {
      const other = side === 'in' ? 'out' : 'in'
      const opposite = control(points, index, other, closed)
      const length = Math.hypot(offset.x, offset.y)
      if (length > 0) {
        const ratio = Math.hypot(opposite.x - anchor.x, opposite.y - anchor.y) / length
        point[other] = {x:-offset.x * ratio, y:-offset.y * ratio}
      }
    }
  } else {
    point.x = x
    point.y = y
  }
  return {kind:'path', width, points:points.map((p, i) => i === index ? point : p)}
}

// Constrain the horizontal projection on narrower screens. A nearly vertical
// stroke can be much longer than its container is wide.
export function maxLineLength(node: Element, shape?: LinePath) {
  const rect = node.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const css = getComputedStyle(node)
  const matrix = axes(node)
  const radius = parseFloat(css.height) / 2
  let limit = Infinity
  // A cubic stays inside the convex hull of its anchors and control points.
  // Project all four onto the screen's horizontal axis, including rotation.
  const points = scaledPoints(shape, 1)
  function constrain(p: Point) {
    const run = matrix.a * p.x + matrix.c * p.y
    if (Math.abs(run) < .0001) return
    const space = run > 0 ? innerWidth - x : x
    limit = Math.min(limit, (space - radius) / Math.abs(run))
  }
  points.forEach((p, i) => {
    constrain(p)
    if (p.in) constrain(control(points, i, 'in'))
    if (p.out) constrain(control(points, i, 'out'))
  })
  return Number.isFinite(limit) ? Math.max(1, limit) + 'px' : 'none'
}
