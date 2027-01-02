import type { Edit, PathPoint, Shape } from '../protocol'
import { pathData } from './bezier'
import { insertShape } from './insert'
import { snapEnd, type Point } from './line'
import { shapePoints } from './shape'

function box(shape: Shape, start: Point, end: Point, square: boolean) {
  const dx = end.x-start.x, dy = end.y-start.y
  const click = Math.hypot(dx,dy) < 4
  let width = click ? shape.width : Math.max(4, Math.abs(dx))
  let height = click ? shape.height : Math.max(4, Math.abs(dy))
  if (square || shape.type !== 'rectangle') width = height = Math.max(width,height)
  const x = start.x - (click ? width/2 : dx < 0 ? width : 0)
  const y = start.y - (click ? height/2 : dy < 0 ? height : 0)
  return {shape:{...shape,width,height}, x,y}
}

// The pen keeps an unfinished path entirely inside the overlay. Only closing
// the path creates a real layer and an undo step.
export function shapeDrawing(host: HTMLElement, finish: (edit: Edit) => void, warn: (message:string) => void) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible'
  svg.innerHTML = `
    <path stroke-linejoin="round" fill-opacity=".75"/>
    <path stroke="var(--accent)" stroke-width="1.5" fill="none"/>
    <g fill="white" stroke="var(--accent)" stroke-width="2"></g>`
  host.shadowRoot!.querySelector('#drawing')!.append(svg)
  const [path, guides, dots] = svg.children
  const points: PathPoint[] = []

  function paint(shape: Shape, d: string) {
    path.setAttribute('d', d)
    path.setAttribute('fill', shape.fill)
    path.setAttribute('stroke', shape.stroke)
    path.setAttribute('stroke-width', String(shape.strokeWidth))
  }

  function close(shape: Shape) {
    if (points.length < 3) return warn('Place at least three points to close the path.')
    paint(shape, pathData(points, true))
    const {x,y,width,height} = (path as SVGPathElement).getBBox()
    if (width < 1 || height < 1) return warn('Add a point away from the line to give the shape an area.')
    const local = points.map(p => ({...p, x:p.x-x, y:p.y-y}))
    finish(insertShape({...shape, width, height, points:local}, {x,y}))
  }

  function nearStart(p: Point, scale: number) {
    return points.length >= 3 && Math.hypot(points[0].x-p.x, points[0].y-p.y) * scale <= 9
  }

  function drawPen(shape: Shape, event: PointerEvent, start: Point | undefined, scale: number) {
    const last = points.at(-1)
    if (!last) return
    const closing = !start && nearStart(event, scale)
    let guide = ''
    if (start) {
      // A snapped anchor can be far from the pointer. Only the distance
      // dragged since pointer-down should bend the segment.
      const cursor = snapEnd(start, event, event.shiftKey)
      const x = cursor.x - start.x, y = cursor.y - start.y
      if (Math.hypot(x,y) * scale > 3) {
        last.in = {x:-x,y:-y}
        last.out = {x,y}
        guide = 'M ' + (last.x-x) + ' ' + (last.y-y) + ' L ' + (last.x+x) + ' ' + (last.y+y)
      } else {
        delete last.in
        delete last.out
      }
    } else if (!closing) {
      guide = pathData([last, snapEnd(last, event, event.shiftKey)])
    }
    paint(shape, pathData(points, closing))
    guides.setAttribute('d', guide)
    dots.replaceChildren()
    function dot(p: Point, r: number) {
      const circle = document.createElementNS(ns, 'circle')
      circle.setAttribute('cx', String(p.x))
      circle.setAttribute('cy', String(p.y))
      circle.setAttribute('r', String(r / scale))
      dots.append(circle)
    }
    points.forEach((p,i) => dot(p, i === 0 && closing ? 7 : 4))
    if (start && last.in && last.out) {
      for (const offset of [last.in,last.out]) dot({x:last.x+offset.x, y:last.y+offset.y}, 3)
    }
  }

  return {
    clear() {
      points.length = 0
      path.removeAttribute('d')
      guides.removeAttribute('d')
      dots.replaceChildren()
    },
    enter(shape: Shape, at: Point) {
      if (shape.type === 'path') return close(shape)
      const rect = box(shape, at, at, false)
      finish(insertShape(rect.shape, rect))
    },
    down(shape: Shape, event: PointerEvent, scale = 1) {
      if (shape.type !== 'path') return
      if (nearStart(event, scale)) {
        close(shape)
        return true
      }
      const last = points.at(-1)
      const {x,y} = last ? snapEnd(last, event, event.shiftKey) : event
      if (last && Math.hypot(x-last.x, y-last.y)*scale < 2) return true
      points.push({x,y})
      drawPen(shape, event, event, scale)
    },
    move(shape: Shape, event: PointerEvent, start?: Point, scale = 1) {
      if (shape.type === 'path') drawPen(shape, event, start, scale)
      else if (start) {
        const rect = box(shape, start, event, event.shiftKey)
        const points = shapePoints(rect.shape).map(p => ({...p, x:p.x+rect.x, y:p.y+rect.y}))
        paint(shape, pathData(points, true))
      }
    },
    up(shape: Shape, event: PointerEvent, start: Point, scale = 1) {
      if (shape.type === 'path') return drawPen(shape, event, start, scale)
      const rect = box(shape, start, event, event.shiftKey)
      finish(insertShape(rect.shape, rect))
    }
  }
}
