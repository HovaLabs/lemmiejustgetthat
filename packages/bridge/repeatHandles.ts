import type { RadialRepeat, Target } from '../protocol'
import { geometry } from './geometry'
import { renderShape, shapeOf } from './shape'

const stepOf = (repeat:RadialRepeat) => repeat.spacing ?? 360/repeat.count
const clamp = (value:number, min:number, max:number) => Math.min(max,Math.max(min,value))

// Map local CSS pixels about the center of the ring to the preview viewport.
// In particular a stretched SVG viewBox must not stretch the circle.
function ringMatrix(node:Element, radius:number) {
  const {center,matrix} = geometry(node)
  matrix.e = center.x
  matrix.f = center.y
  return matrix.translate(0,radius)
}

export function repeatHandles(root: ShadowRoot) {
  const layer = document.createElement('div')
  layer.id = 'repeat-guide'
  layer.hidden = true
  layer.innerHTML = `
    <style>
      #repeat-guide {position:fixed; inset:0; overflow:hidden; pointer-events:none; user-select:none}
      #repeat-guide svg {width:100%; height:100%; fill:none; stroke:var(--accent)}
      .repeat-grip {position:absolute; width:24px; height:24px; transform:translate(-50%,-50%) scale(var(--size));
        pointer-events:auto; touch-action:none; cursor:grab; display:grid; place-items:center}
      .repeat-grip:active {cursor:grabbing}
      .repeat-grip::after {content:""; width:9px; height:9px; border:2px solid white;
        border-radius:50%; background:var(--accent); outline:1.5px solid var(--accent)}
      [data-handle="repeat-spacing"]::after {border-radius:2px; width:10px; height:10px}
      #repeat-guide output {position:absolute; border-radius:6px; color:white; background:var(--accent);
        padding:4px 8px; white-space:nowrap; transform:translate(-50%,-100%) scale(var(--size)); transform-origin:bottom}
    </style>
    <svg aria-hidden="true">
      <circle stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>
      <path/>
    </svg>
    <div class="repeat-grip" data-handle="repeat-radius" title="Drag to set radius · Shift snaps to 10 px"></div>
    <div class="repeat-grip" data-handle="repeat-spacing" title="Drag to set spacing · Shift snaps to 15°"></div>
    <output hidden></output>`
  root.querySelector('#box')!.before(layer)
  const circle = layer.querySelector('circle')!
  const guides = layer.querySelector('path')!
  const [size,angle] = layer.querySelectorAll<HTMLElement>('.repeat-grip')
  const readout = layer.querySelector('output')!

  function draw(node: Element | null, scale = 1) {
    const repeat = node && shapeOf(node)?.repeat
    layer.hidden = !repeat
    if (!repeat) return
    const {radius} = repeat
    const matrix = ringMatrix(node,radius)
    const unit = Math.min(2,1/scale)
    layer.style.setProperty('--size',String(unit))
    circle.setAttribute('r',String(radius))
    circle.setAttribute('transform',matrix.toString())
    circle.setAttribute('stroke-width',String(unit*1.5))
    const {e:x,f:y} = matrix
    const mark = 4*unit
    let d = `M ${x-mark} ${y} h ${2*mark} M ${x} ${y-mark} v ${2*mark}`

    // When two instances coincide, extend the handle along its radius
    // instead of covering the other grip or the master's resize controls.
    const avoid = [node.getBoundingClientRect(),root.querySelector('#label')!.getBoundingClientRect()]
    function place(grip:HTMLElement, degrees:number) {
      const radians = degrees*Math.PI/180
      const vx = Math.sin(radians), vy = -Math.cos(radians)
      const point = matrix.transformPoint({x:vx*radius,y:vy*radius})
      const dx = point.x-x, dy = point.y-y
      const distance = Math.hypot(dx,dy)
      const offset = 26*unit
      let px = point.x, py = point.y
      for (let i=0; i<12 && avoid.some(rect =>
        px > rect.left-offset && px < rect.right+offset && py > rect.top-offset && py < rect.bottom+offset); i++) {
        px += offset*dx/distance
        py += offset*dy/distance
      }
      if (px !== point.x || py !== point.y) d += ` M ${point.x} ${point.y} L ${px} ${py}`
      grip.style.left = px + 'px'
      grip.style.top = py + 'px'
      avoid.push(new DOMRect(px,py,0,0))
    }
    place(size,180)
    place(angle,stepOf(repeat))
    guides.setAttribute('d',d)
    guides.setAttribute('stroke-width',String(unit*1.5))
  }

  function begin(node: Element, target: Target, handle:string, start:PointerEvent) {
    const original = shapeOf(node)!
    const repeat = original.repeat!
    const inverse = ringMatrix(node,repeat.radius).inverse()
    const local = (p:PointerEvent) => inverse.transformPoint({x:p.clientX,y:p.clientY})
    const origin = local(start)
    const heading = (point:DOMPoint) => Math.atan2(point.x,-point.y)*180/Math.PI
    const radius = handle === 'repeat-radius'
    let pending:RadialRepeat | undefined
    return {
      id:start.pointerId,
      move(event:PointerEvent) {
        if (event.pointerId !== start.pointerId) return
        const point = local(event)
        const moved = Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY) >= 2
        const initial = radius ? repeat.radius : stepOf(repeat)
        // The master stays fixed at 12 o'clock, so the bottom grip moves
        // twice as far as the radius. Measure from pointer-down to avoid jumps.
        let value = initial
        if (moved && radius) {
          const step = event.shiftKey ? 10 : 1
          value = clamp(Math.round((initial+(point.y-origin.y)/2)/step)*step,1,10000)
        } else if (moved && Math.hypot(point.x,point.y) > .01) {
          const degrees = (initial + heading(point)-heading(origin) + 360) % 360
          const snapped = event.shiftKey ? Math.round(degrees/15)*15 : Math.round(degrees*10)/10
          value = clamp(snapped === 0 && initial > 180 ? 360 : snapped,.1,360)
        }
        pending = value === initial ? undefined : {...repeat,[radius ? 'radius' : 'spacing']:value}
        renderShape(node,pending ? {...original,repeat:pending} : original)
        readout.textContent = Number(value.toFixed(2)) + (radius ? ' px' : '°')
        readout.hidden = false
        readout.style.left = clamp(event.clientX,55,innerWidth-55)+'px'
        readout.style.top = (event.clientY > 60 ? event.clientY-18 : event.clientY+55)+'px'
      },
      finish() {
        readout.hidden = true
        if (!pending) return
        renderShape(node,original)
        return {target, operation:{kind:'repeat' as const,repeat:pending}}
      }
    }
  }
  return {draw,begin}
}
