import type { Target } from './protocol'

export type Transform = { angle:number; sx:number; sy:number }
const round = (value:number) => Number(value.toFixed(6))

// Individual CSS properties compose with the site's transform list. Keep
// position offsets separate so nudging and repeating a flip are lossless.
export function readTransform(rotate: string, scale: string): Transform {
  const angle = parseFloat(rotate?.split(' ').at(-1) ?? '') || 0
  const [sx = 1, sy = sx] = !scale || scale === 'none' ? [] : scale.split(' ').map(Number)
  return {angle, sx, sy}
}

export function transformOf(target: Target): Transform {
  const {rotate, scale, transform} = target.styles
  const state = readTransform(rotate, scale)
  // Original lines use translate(-50%, -50%) rotate(angle) as one list.
  if (target.isLine && transform && transform !== 'none') {
    const matrix = new DOMMatrixReadOnly(transform)
    state.angle += Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
  }
  return state
}

export function translateBy(value: string, dx: number, dy: number) {
  const [x = '0px', y = '0px', z] = !value || value === 'none' ? [] : value.split(/ (?![^(]*\))/)
  const add = (length: string, amount: number) => {
    if (!amount) return length
    if (/^-?[.\d]+px$/.test(length)) return round(parseFloat(length) + amount) + 'px'
    return `calc(${length} + ${round(amount)}px)`
  }
  return [add(x,dx), add(y,dy), z].filter(Boolean).join(' ')
}

export function transformStyle(target: Target, next: Partial<Transform>) {
  const {styles:s} = target
  const current = transformOf(target)
  const {angle,sx,sy} = {...current, ...next}
  const patch: Record<string,string> = {}
  if (s.display === 'inline' && target.tag !== 'img' && target.tag !== 'svg') patch.display = 'inline-block'
  if (next.angle !== undefined) patch.rotate = round(angle) + 'deg'
  if (next.sx !== undefined || next.sy !== undefined) patch.scale = round(sx) + ' ' + round(sy)
  if (target.isLine && s.transform && s.transform !== 'none') {
    // Move the centering translation outside rotation/scale so resizing a
    // transformed line still keeps its midpoint fixed.
    patch.transform = 'none'
    patch.rotate = round(angle) + 'deg'
    const [x='0px',y='0px'] = s.translate === 'none' ? [] : s.translate.split(/ (?![^(]*\))/)
    patch.translate = `calc(-50% + ${x}) calc(-50% + ${y})`
  } else if (!patch.display && s['transform-origin']) {
    // An authored transform can translate the center away from the CSS
    // origin. Compensate for that shift without overwriting the transform.
    const {width,height} = target.localSize ?? target.box
    const [ox,oy] = s['transform-origin'].split(' ').map(parseFloat)
    const base = new DOMMatrixReadOnly(s.transform === 'none' ? undefined : s.transform)
    const pivot = base.transformPoint({x:width/2-ox,y:height/2-oy})
    const at = (t:Transform) => new DOMMatrix().rotate(t.angle).scale(t.sx,t.sy).transformPoint(pivot)
    const a = at(current), b = at({angle,sx,sy})
    if (Math.abs(a.x-b.x) + Math.abs(a.y-b.y) > .01) {
      patch.translate = translateBy(s.translate, a.x-b.x, a.y-b.y)
    }
  }
  return patch
}

export function scaleGroup(target: Target, factor: number) {
  const {sx,sy} = transformOf(target)
  const ratio = Math.max(.01 / Math.max(.01,Math.abs(sx)), factor)
  return transformStyle(target,{sx:sx*ratio,sy:sy*ratio})
}

export function displayedSize(target: Target) {
  const {width,height} = target.localSize ?? target.box
  if (target.structure !== 'group') return {width,height}
  const {sx,sy} = transformOf(target)
  return {width:width*Math.abs(sx),height:height*Math.abs(sy)}
}
