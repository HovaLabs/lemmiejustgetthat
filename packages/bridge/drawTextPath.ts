import type { PathPoint, TextPath } from '../protocol'
import { pathData } from './bezier'
import { geometry } from './geometry'
import { isLine } from './insert'
import { lineFrame, type Point } from './line'
import { shapeFrame, shapeOf } from './shape'

const maxPoints = 512
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y)

// Discard samples that stay within a small distance of a straight segment.
// An explicit stack handles long, tightly wound strokes without recursion.
function simplify(samples: Point[], tolerance: number) {
  const last = samples.length - 1
  const keep = new Set([0,last])
  const pending = [[0,last]]
  while (pending.length) {
    const [start,end] = pending.pop()!
    const a = samples[start], b = samples[end]
    const dx = b.x-a.x, dy = b.y-a.y
    const length2 = dx*dx + dy*dy
    let farthest = tolerance*tolerance, split = -1
    for (let i = start+1; i < end; i++) {
      const x = samples[i].x-a.x, y = samples[i].y-a.y
      const t = length2 ? Math.min(1,Math.max(0,(x*dx + y*dy)/length2)) : 0
      const gap = (x-t*dx)**2 + (y-t*dy)**2
      if (gap > farthest) {
        farthest = gap
        split = i
      }
    }
    if (split !== -1) {
      keep.add(split)
      pending.push([start,split], [split,end])
    }
  }
  return samples.filter((_,i) => keep.has(i))
}

function smooth(samples: Point[]): PathPoint[] {
  let tolerance = 1.5
  let points = simplify(samples, tolerance)
  while (points.length > maxPoints) points = simplify(samples, tolerance *= 1.5)
  // Average unit directions, then scale each handle by its own chord. A
  // tightly sampled turn should not inherit the reach of a long straight run.
  return points.map((p,i) => {
    const before = points[i-1] ?? p, after = points[i+1] ?? p
    const a = distance(before,p), b = distance(p,after)
    const divisor = a && b ? 6 : 3
    const x = ((p.x-before.x)/(a || 1) + (after.x-p.x)/(b || 1))/divisor
    const y = ((p.y-before.y)/(a || 1) + (after.y-p.y)/(b || 1))/divisor
    return {...p, in:a ? {x:-a*x,y:-a*y} : undefined, out:b ? {x:b*x,y:b*y} : undefined}
  })
}

// Control points are stored as offsets. Transform them as vectors, never
// translating them along with their anchors.
function project(points: PathPoint[], matrix: DOMMatrix) {
  const vector = (p?: Point) => p && ({x:matrix.a*p.x + matrix.c*p.y, y:matrix.b*p.x + matrix.d*p.y})
  return points.map(p => {
    const {x,y} = matrix.transformPoint(p)
    return {x,y,in:vector(p.in),out:vector(p.out)}
  })
}

function traceAt({x,y}: Point) {
  const node = document.elementsFromPoint(x,y).find(el => isLine(el) || shapeOf(el))
  if (!node) return
  const closed = !isLine(node)
  const frame = closed ? shapeFrame(node) : lineFrame(node)
  let matrix = frame.matrix
  if (shapeOf(node)?.repeat) {
    // A radial repeat has one source viewBox. Apply the clicked instance's
    // transform to that viewBox so a copy traces where it actually appears.
    const hit = node.shadowRoot!.elementsFromPoint(x,y).find(el => el.matches('[data-repeat-instance],[data-shape-hit]'))
    if (hit instanceof SVGUseElement) {
      const parent = DOMMatrix.fromMatrix(hit.ownerSVGElement!.getScreenCTM()!)
      matrix = DOMMatrix.fromMatrix(hit.getScreenCTM()!).multiply(parent.inverse()).multiply(matrix)
    }
  }
  return {points:project(frame.points, matrix), closed}
}

export function drawTextPath(host: HTMLElement, done: (node: HTMLElement, path: TextPath | null) => void,
  warn: (message:string) => void) {
  const plane = document.createElement('div')
  plane.id = 'text-path-drawing'
  plane.hidden = true
  plane.style.cssText = 'position:fixed;inset:0;z-index:10;pointer-events:auto;touch-action:none;cursor:crosshair'
  plane.innerHTML = `
    <svg width="100%" height="100%" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path stroke="white" stroke-width="5"/>
      <path data-text-path-guide stroke="var(--accent)" stroke-width="2.5"/>
    </svg>`
  const paths = plane.querySelectorAll('path')
  host.shadowRoot!.append(plane)
  let node: HTMLElement | undefined
  let drag: {id:number; samples:Point[]} | undefined

  function guide(points: PathPoint[] = [], closed = false) {
    const d = points.length ? pathData(points, closed) : ''
    for (const path of paths) path.setAttribute('d',d)
  }

  function release() {
    if (drag && plane.hasPointerCapture(drag.id)) plane.releasePointerCapture(drag.id)
    drag = undefined
    guide()
    plane.style.cursor = 'crosshair'
  }

  function finish(path: TextPath | null) {
    if (!node) return
    release()
    plane.hidden = true
    const target = node
    node = undefined
    done(target,path)
  }

  // A drag can lose its pointer when focus leaves the window. With no
  // pointer down, focus must still be able to reach the inspector controls.
  window.addEventListener('blur', () => {
    if (drag) finish(null)
  })

  function sample(event: PointerEvent, final = false) {
    const points = drag!.samples
    const p = {x:event.clientX, y:event.clientY}
    const step = distance(points.at(-1)!,p)
    if (points.length === 1 && step < 4) return
    if (step >= 2) points.push(p)
    else if (final) points[points.length-1] = p
    if (points.length > maxPoints*2) drag!.samples = smooth(points)
  }

  return {
    get active() { return !!node },
    start(target: HTMLElement) {
      if (node) finish(null)
      node = target
      plane.hidden = false
      window.focus()
    },
    cancel() { finish(null) },
    down(event: PointerEvent) {
      if (!node || drag || event.button !== 0 || !event.isPrimary) return
      window.focus()
      drag = {id:event.pointerId, samples:[{x:event.clientX,y:event.clientY}]}
      plane.setPointerCapture(event.pointerId)
    },
    move(event: PointerEvent) {
      if (!node || !event.isPrimary) return
      if (!drag) {
        const trace = traceAt(event)
        plane.style.cursor = trace ? 'pointer' : 'crosshair'
        guide(trace?.points,trace?.closed)
      } else if (event.pointerId === drag.id) {
        sample(event)
        if (drag.samples.length > 1) {
          plane.style.cursor = 'crosshair'
          guide(smooth(drag.samples))
        }
      }
    },
    up(event: PointerEvent) {
      if (!node || !drag || event.pointerId !== drag.id) return
      if (!node.isConnected) return finish(null)
      sample(event,true)
      const trace = drag.samples.length === 1 ? traceAt(event) : {points:smooth(drag.samples),closed:false}
      function retry(message: string) {
        release()
        warn(message)
      }
      if (!trace) return retry('Drag to draw a text path or click an existing line or shape.')
      if (trace.points.length > maxPoints) return retry('Choose a path with 512 points or fewer.')
      const {matrix,center} = geometry(node)
      const local = matrix.inverse().translate(-center.x,-center.y)
      const points = project(trace.points,local)
      if (!points.every(p => [p,p.in,p.out].every(v => !v || Math.max(Math.abs(v.x),Math.abs(v.y)) <= 1e6))) {
        return retry('Choose a path closer to the text or increase the text layer scale.')
      }
      finish({type:'path', points, closed:trace.closed, offset:0, reverse:false, baseline:0, fit:false})
    }
  }
}
