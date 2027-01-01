import type { PathPoint } from '../protocol'
import type { Point } from './line'

const mix = (a: Point, b: Point, t: number) => ({x:a.x + (b.x - a.x) * t, y:a.y + (b.y - a.y) * t})
const delta = (a: Point, b: Point) => ({x:a.x - b.x, y:a.y - b.y})
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function control(points: PathPoint[], i: number, side: 'in' | 'out'): Point {
  const anchor = points[i]
  const offset = anchor[side]
  if (offset) return {x:anchor.x + offset.x, y:anchor.y + offset.y}
  const neighbor = points[i + (side === 'in' ? -1 : 1)]
  return neighbor ? mix(anchor, neighbor, 1 / 3) : anchor
}

export function pathData(points: PathPoint[]) {
  const xy = (p: Point) => p.x + ' ' + p.y
  let d = 'M ' + xy(points[0])
  for (let i = 1; i < points.length; i++) {
    d += ' C ' + xy(control(points, i - 1, 'out')) + ' ' + xy(control(points, i, 'in')) + ' ' + xy(points[i])
  }
  return d
}

// De Casteljau's construction gives the point and both subcurves' controls.
function subdivide(a: Point, b: Point, c: Point, d: Point, t: number) {
  const ab = mix(a, b, t)
  const bc = mix(b, c, t)
  const cd = mix(c, d, t)
  const left = mix(ab, bc, t)
  const right = mix(bc, cd, t)
  return {ab, left, point:mix(left, right, t), right, cd}
}

export function splitPath(points: PathPoint[], hit: Point): {points: PathPoint[]; index: number} | undefined {
  let best = Infinity
  let index = -1
  let split: ReturnType<typeof subdivide> | undefined
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = control(points, i, 'out')
    const c = control(points, i + 1, 'in'), d = points[i + 1]
    const at = (t: number) => subdivide(a, b, c, d, t)
    const error = (t: number) => distance(hit, at(t).point)
    // A looping cubic can pass close to the pointer more than once.
    // Refine every local minimum, including those near either endpoint.
    const steps = 32
    const samples = Array.from({length:steps + 1}, (_, j) => error(j / steps))
    for (let j = 0; j <= steps; j++) {
      if ((j > 0 && samples[j] > samples[j - 1]) || (j < steps && samples[j] > samples[j + 1])) continue
      let lo = Math.max(0, (j - 1) / steps)
      let hi = Math.min(1, (j + 1) / steps)
      for (let k = 0; k < 32; k++) {
        const third = (hi - lo) / 3
        if (error(lo + third) < error(hi - third)) hi -= third
        else lo += third
      }
      const candidate = at((lo + hi) / 2)
      const gap = distance(hit, candidate.point)
      if (gap < best) {
        best = gap
        index = i
        split = candidate
      }
    }
  }
  if (!split) return
  const {ab, left, point, right, cd} = split
  if (points.some(p => distance(p, point) < 2)) return
  const a = points[index], d = points[index + 1]
  const result = [
    ...points.slice(0, index),
    {...a, out:delta(ab, a)},
    {...point, in:delta(left, point), out:delta(right, point)},
    {...d, in:delta(cd, d)},
    ...points.slice(index + 2)
  ]
  return {points:result, index:index + 1}
}
