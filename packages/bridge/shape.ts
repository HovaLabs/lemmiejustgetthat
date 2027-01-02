import type { PathPoint, Shape, Target } from '../protocol'
import { starRadius, tipAngleForRadius } from '../star.mjs'
import { pathData, splitPath } from './bezier'
import { dragPoint, type Point } from './line'

// Keep geometry in the original SVG viewBox. CSS resize, rotation and reflection
// affect the host, so the same matrix maps every handle to or from the canvas.
const shapes = new WeakMap<Element, Shape>()
export const shapeOf = (node: Element) => shapes.get(node)

const k = 4 * (Math.SQRT2 - 1) / 3 // cubic control distance for a quarter circle

export function shapePoints(shape: Shape): PathPoint[] {
  const {width:w, height:h} = shape
  if (shape.type === 'path') return shape.points!
  if (shape.type === 'polygon' || shape.type === 'star') {
    const star = shape.type === 'star'
    const sides = star ? 2 * shape.starPoints! : shape.sides!
    const inner = star ? starRadius(shape.starPoints!, shape.tipAngle!) : 1
    return Array.from({length:sides}, (_, i) => {
      const angle = i * (2 * Math.PI / sides)
      const r = i % 2 ? inner : 1
      return {x:w / 2 * (1 + r*Math.sin(angle)), y:h / 2 * (1 - r*Math.cos(angle))}
    })
  }
  if (shape.type === 'circle') {
    const x = w / 2, y = h / 2
    return [
      {x, y:0, in:{x:-k*x,y:0}, out:{x:k*x,y:0}},
      {x:w, y, in:{x:0,y:-k*y}, out:{x:0,y:k*y}},
      {x, y:h, in:{x:k*x,y:0}, out:{x:-k*x,y:0}},
      {x:0, y, in:{x:0,y:k*y}, out:{x:0,y:-k*y}}
    ]
  }
  const r = Math.min(shape.radius ?? 0, w / 2, h / 2)
  if (!r) return [{x:0,y:0}, {x:w,y:0}, {x:w,y:h}, {x:0,y:h}]
  const d = r * k
  const corners: PathPoint[] = [
    {x:r,y:0, in:{x:-d,y:0}}, {x:w-r,y:0, out:{x:d,y:0}},
    {x:w,y:r, in:{x:0,y:-d}}, {x:w,y:h-r, out:{x:0,y:d}},
    {x:w-r,y:h, in:{x:d,y:0}}, {x:r,y:h, out:{x:-d,y:0}},
    {x:0,y:h-r, in:{x:0,y:d}}, {x:0,y:r, out:{x:0,y:-d}}
  ]
  // A pill has no straight segment between the adjacent arcs at either end.
  return corners.reduce<PathPoint[]>((points, p) => {
    const last = points.at(-1)
    if (last && last.x === p.x && last.y === p.y) last.out = p.out
    else points.push(p)
    return points
  }, [])
}

export function setShapeEditing(node: Element, editing: boolean) {
  const hit = node.shadowRoot!.querySelector('[data-shape-hit]')!
  hit.setAttribute('pointer-events', !editing ? 'none' : shapeOf(node)!.fill === 'none' ? 'stroke' : 'all')
}

// The outer SVG uses CSS pixels. Only the source's inner SVG maps path
// coordinates into the current box, so stretching the item keeps the ring round.
function renderInstances(svg: SVGSVGElement, repeat: Shape['repeat']) {
  const count = repeat?.count ?? 1
  while (svg.childElementCount > count) svg.lastElementChild!.remove()
  if (!repeat) return
  const step = repeat.spacing ?? 360 / count
  for (let i = 1; i < count; i++) {
    let copy = svg.children[i] as SVGUseElement | undefined
    if (!copy) {
      copy = document.createElementNS('http://www.w3.org/2000/svg','use')
      copy.setAttribute('href','#source')
      copy.dataset.repeatInstance = String(i)
      copy.style.transformOrigin = 'center'
      svg.append(copy)
    }
    const degrees = i * step
    const angle = degrees * Math.PI / 180
    const x = repeat.radius * Math.sin(angle)
    const y = repeat.radius * (1 - Math.cos(angle))
    copy.style.transform = `translate(${x}px, ${y}px) rotate(${repeat.rotate ? degrees : 0}deg)`
  }
}

export function renderShape(node: Element, shape: Shape, editing = true) {
  if (!node.shadowRoot) {
    node.setAttribute('aria-hidden', 'true')
    node.attachShadow({mode:'open'}).innerHTML = `
      <svg width="100%" height="100%" stroke-linejoin="round"
        style="position:absolute;inset:0;overflow:visible;pointer-events:none">
        <g id="source"><svg width="100%" height="100%" preserveAspectRatio="none" overflow="visible">
          <path data-shape-path vector-effect="non-scaling-stroke"/>
          <path data-shape-hit vector-effect="non-scaling-stroke" fill="transparent" stroke="transparent" cursor="move"/>
        </svg></g>
      </svg>`
  }
  shapes.set(node, shape)
  node.setAttribute('data-visual-shape', shape.type)
  const svg = node.shadowRoot!.querySelector<SVGSVGElement>('#source > svg')!
  svg.setAttribute('viewBox', '0 0 ' + shape.width + ' ' + shape.height)
  const path = svg.firstElementChild!
  const hit = path.nextElementSibling!
  const d = pathData(shapePoints(shape), true)
  path.setAttribute('d', d)
  path.setAttribute('fill', shape.fill)
  path.setAttribute('stroke', shape.stroke)
  path.setAttribute('stroke-width', String(shape.strokeWidth))
  hit.setAttribute('d', d)
  hit.setAttribute('stroke-width', String((shape.stroke === 'none' ? 0 : shape.strokeWidth) + 10))
  setShapeEditing(node, editing)
  renderInstances(svg.ownerSVGElement!, shape.repeat)
}

export function shapeFrame(node: Element) {
  const shape = shapeOf(node)!
  const matrix = DOMMatrix.fromMatrix(node.shadowRoot!.querySelector<SVGSVGElement>('#source > svg')!.getScreenCTM()!)
  return {matrix, points:shapePoints(shape), width:shape.width}
}

export function asPath(shape: Shape, points: PathPoint[]): Shape {
  const {radius, sides, starPoints, tipAngle, ...base} = shape
  return {...base, type:'path', points}
}

// Choose a valley near the diagonal to keep the grip away from edge handles,
// even on stars with many points. Follow the master SVG through any transforms.
export function starGrip(node: Element) {
  const {matrix,points} = shapeFrame(node)
  const index = 1 + 2 * Math.round((points.length / 8 - 1) / 2)
  return matrix.transformPoint(points[index])
}

export function beginStarAngle(node: Element, target: Target, start: PointerEvent) {
  const original = shapeOf(node)!
  const starPoints = original.starPoints!
  const radius = starRadius(starPoints, original.tipAngle!)
  const center = shapeFrame(node).matrix.transformPoint({x:original.width/2, y:original.height/2})
  const grip = starGrip(node)
  const x = (grip.x-center.x)/radius, y = (grip.y-center.y)/radius
  let tipAngle = original.tipAngle!
  return {
    id:start.pointerId,
    move(event: PointerEvent) {
      if (event.pointerId !== start.pointerId) return
      const dx = event.clientX-start.clientX, dy = event.clientY-start.clientY
      const delta = (dx*x + dy*y) / (x*x + y*y)
      if (!Number.isFinite(delta)) return
      const next = Math.hypot(dx,dy) < 2 ? original.tipAngle! : tipAngleForRadius(starPoints, radius+delta)
      if (tipAngle === next) return
      tipAngle = next
      renderShape(node, {...original,tipAngle})
    },
    finish() {
      if (tipAngle === original.tipAngle) return
      renderShape(node, original)
      return {target, operation:{kind:'shape' as const, properties:{starPoints, tipAngle}}}
    }
  }
}

export function addShapePoint(node: Element, pointer: Point) {
  const {matrix, points} = shapeFrame(node)
  const split = splitPath(points, matrix.inverse().transformPoint(pointer), true)
  if (!split) return
  const p = matrix.transformPoint(split.points[split.index])
  const shape = shapeOf(node)!
  // Double-clicking the filled interior should never pull a remote edge into edit.
  if (Math.hypot(p.x - pointer.x, p.y - pointer.y) > 8 + shape.strokeWidth / 2) return
  return {index:split.index, change:{kind:'shape-path' as const, points:split.points}}
}

export function beginShapePoint(node: Element, target: Target, handle: string, start: PointerEvent) {
  const frame = shapeFrame(node)
  const [, index, side] = handle.split('-')
  const original = shapeOf(node)!
  let operation: {kind:'shape-path'; points:PathPoint[]} | undefined
  return {
    id:start.pointerId,
    move(event: PointerEvent) {
      if (event.pointerId !== start.pointerId) return
      const dx = event.clientX - start.clientX, dy = event.clientY - start.clientY
      if (Math.hypot(dx, dy) < 2) {
        if (operation) renderShape(node, original)
        operation = undefined
        return
      }
      const result = dragPoint(frame, Number(index), side === 'in' || side === 'out' ? side : undefined,
        dx, dy, event.altKey, event.shiftKey, true)
      operation = {kind:'shape-path', points:result.points}
      renderShape(node, asPath(original, result.points))
    },
    finish() {
      if (!operation) return
      renderShape(node, original)
      return {target, operation}
    }
  }
}
