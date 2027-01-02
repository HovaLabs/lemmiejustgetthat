import type { Target, TextPath } from '../protocol'
import { control, pathData } from './bezier'
import { geometry } from './geometry'
import { dragPoint, type Point } from './line'
import { previewTextPath, textPathOf } from './textPath'

// Text paths are in CSS pixels relative to the original text box center.
function frame(node:Element) {
  const {center,matrix,width} = geometry(node)
  matrix.e = center.x
  matrix.f = center.y
  return {matrix,width}
}

export function textPathHandles(root:ShadowRoot) {
  const layer = document.createElement('div')
  layer.id = 'text-path-guide'
  layer.hidden = true
  layer.innerHTML = `
    <style>
      #text-path-guide {position:fixed; inset:0; overflow:hidden; pointer-events:none; user-select:none}
      #text-path-guide svg {width:100%; height:100%; fill:none; stroke:var(--accent)}
      #text-path-guide .track {vector-effect:non-scaling-stroke; stroke-dasharray:4 3; opacity:.8}
      #text-path-guide circle.track {fill:var(--accent); fill-opacity:.035}
      #text-path-guide[data-hover] circle.track {fill-opacity:.085; opacity:1}
      .text-path-grip {position:absolute; width:20px; height:20px; transform:translate(-50%,-50%) scale(var(--size));
        pointer-events:auto; touch-action:none; cursor:grab; display:grid; place-items:center}
      .text-path-grip:active {cursor:grabbing}
      .text-path-grip::after {content:""; width:7px; height:7px; background:white; border-radius:50%; outline:1.5px solid var(--accent)}
      .text-path-grip:is(:hover,:active,[data-active])::after,
      .text-path-grip[data-handle="text-path-radius"]::after, .text-path-grip[data-handle="text-path-angle"]::after {
        background:var(--accent); border:1.5px solid white; width:9px; height:9px}
      .text-path-grip[data-handle="text-path-angle"]::after {rotate:45deg; border-radius:1px}
      .text-path-grip[data-control] {cursor:crosshair; z-index:2}
      .text-path-grip[data-control]::after {border-radius:1px}
      .text-path-grip[data-small]:not(:hover,[data-active]) {width:12px; height:12px}
      .text-path-grip[data-small]:not(:hover,[data-active])::after {width:3px; height:3px; opacity:.72}
      #text-path-guide output {position:absolute; border-radius:6px; color:white; background:var(--accent);
        padding:4px 8px; white-space:nowrap; transform:translate(-50%,-100%) scale(var(--size)); transform-origin:bottom}
    </style>
    <svg aria-hidden="true">
      <circle class="track"/><path class="track"/><path opacity=".8"/>
    </svg>
    <output hidden></output>`
  root.append(layer)
  const circle = layer.querySelector('circle')!
  const [curve,arms] = layer.querySelectorAll('path')
  const label = layer.querySelector('output')!
  const grips = new Map<string,HTMLElement>()
  let selected:Element|null = null
  let active = -1
  let zoom = 1

  layer.addEventListener('pointerover',event => {
    if (event.buttons || !(event.target instanceof HTMLElement)) return
    const key = event.target.dataset.handle
    if (!key?.startsWith('text-path-point-')) return
    const index = Number(key.split('-').at(-1))
    if (active === index) return
    active = index
    draw(selected,zoom)
  })

  function draw(node:Element|null, scale = 1, hovered = false) {
    const path = node && textPathOf(node)
    if (node !== selected || path?.type !== 'path') active = -1
    selected = node
    zoom = scale
    layer.hidden = !path
    if (!path) return
    layer.toggleAttribute('data-hover',hovered && path.type === 'circle')
    const {matrix} = frame(node)
    const unit = Math.min(2,1/scale)
    layer.style.setProperty('--size',String(unit))
    const used = new Set<string>()
    let lines = ''
    function line(a:Point,b:Point) { lines += ` M ${a.x} ${a.y} L ${b.x} ${b.y}` }

    // Reuse the captured element when a live preview changes its coordinates.
    function place(key:string, point:Point, title:string) {
      used.add(key)
      let el = grips.get(key)
      if (!el) {
        el = document.createElement('div')
        el.className = 'text-path-grip'
        el.dataset.handle = 'text-path-' + key
        el.title = title
        layer.append(el)
        grips.set(key,el)
      }
      el.style.left = point.x+'px'
      el.style.top = point.y+'px'
      return el
    }
    const track = path.type === 'circle' ? circle : curve
    circle.toggleAttribute('hidden',track !== circle)
    curve.toggleAttribute('hidden',track !== curve)
    track.setAttribute('transform',matrix.toString())
    track.setAttribute('stroke-width',String(1.3*unit))
    if (path.type === 'circle') {
      circle.setAttribute('r',String(path.radius))
      const center = {x:matrix.e,y:matrix.f}
      const r = path.radius, theta = path.offset*Math.PI/180
      const tick = matrix.transformPoint({x:r*Math.sin(theta),y:-r*Math.cos(theta)})
      const edge = matrix.transformPoint({x:r,y:0})
      // Keep the angle grip clear of the glyphs. Clip along the same ray
      // if a large circle crosses the viewport edge.
      function visible(point:Point, extra:number) {
        const dx = point.x-center.x, dy = point.y-center.y
        const pad = 12*unit
        const xLimit = dx ? ((dx > 0 ? innerWidth-pad : pad)-center.x)/dx : Infinity
        const yLimit = dy ? ((dy > 0 ? innerHeight-pad : pad)-center.y)/dy : Infinity
        const ratio = Math.max(0,Math.min(xLimit,yLimit,1+extra/Math.hypot(dx,dy)))
        return {x:center.x+ratio*dx,y:center.y+ratio*dy}
      }
      const font = parseFloat(getComputedStyle(node).fontSize)
      const reach = Math.hypot(tick.x-center.x,tick.y-center.y)/r
      const angle = visible(tick,Math.max(26*unit,(font+Math.abs(path.baseline))*reach+12*unit))
      const size = visible(edge,0)
      if (Math.hypot(angle.x-size.x,angle.y-size.y) < 22*unit) {
        angle.y += (angle.y > innerHeight/2 ? -1 : 1)*26*unit
      }
      line(tick,angle)
      line(edge,size)
      place('radius',size,'Drag to adjust radius')
      place('angle',angle,'Drag to rotate text · Shift snaps to 15°')
    } else {
      curve.setAttribute('d',pathData(path.points,path.closed))
      path.points.forEach((point,i) => {
        const anchor = matrix.transformPoint(point)
        const grip = place('point-'+i,anchor,'Drag to move · Click to show curve handles')
        grip.toggleAttribute('data-active',i === active)
        grip.toggleAttribute('data-small',path.points.length > 16 && i > 0 && i < path.points.length-1)
        if (i !== active) return
        for (const side of ['in','out'] as const) {
          if (!path.closed && (side === 'in' ? i === 0 : i === path.points.length-1)) continue
          const p = matrix.transformPoint(control(path.points,i,side,path.closed))
          const dx = p.x-anchor.x, dy = p.y-anchor.y
          const length = Math.hypot(dx,dy)
          // Keep short tangents reachable on a densely sampled stroke.
          const distance = Math.max(length,20*unit)
          const end = length > .01 ? {x:anchor.x+dx*distance/length,y:anchor.y+dy*distance/length}
            : {x:anchor.x+(side === 'in' ? -distance : distance),y:anchor.y}
          line(anchor,end)
          place('control-'+i+'-'+side,end,'Drag to bend · Alt adjusts one side').toggleAttribute('data-control',true)
        }
      })
    }
    arms.setAttribute('d',lines)
    arms.setAttribute('stroke-width',String(unit))
    for (const [key,grip] of grips) if (!used.has(key)) {
      grip.remove()
      grips.delete(key)
    }
  }

  function begin(node:Element,target:Target,handle:string,start:PointerEvent) {
    const original = textPathOf(node)!
    const {matrix,width} = frame(node)
    const inverse = matrix.inverse()
    const local = (event:PointerEvent) => inverse.transformPoint({x:event.clientX,y:event.clientY})
    const origin = local(start)
    const [kind,index,side] = handle.slice('text-path-'.length).split('-')
    if (original.type === 'path') active = Number(index)
    const heading = (p:Point) => Math.atan2(p.x,-p.y)*180/Math.PI
    let last = heading(origin), turn = 0
    let pending:TextPath|undefined
    return {
      id:start.pointerId,
      move(event:PointerEvent) {
        if (event.pointerId !== start.pointerId) return
        const dx = event.clientX-start.clientX, dy = event.clientY-start.clientY
        if (Math.hypot(dx,dy) < 2) {
          if (pending) previewTextPath(node,original)
          pending = undefined
          label.hidden = true
          last = heading(origin)
          turn = 0
          return
        }
        if (original.type === 'path') {
          const {points} = dragPoint({width,matrix,points:original.points},Number(index),
            side === 'in' || side === 'out' ? side : undefined,dx,dy,event.altKey,event.shiftKey,original.closed)
          pending = {...original,points}
        } else {
          const point = local(event)
          if (kind === 'radius') {
            const radius = Math.max(4,Math.min(5000,Math.round(original.radius+point.x-origin.x)))
            pending = radius === original.radius ? undefined : {...original,radius}
            label.textContent = radius + ' px'
          } else {
            if (Math.hypot(point.x,point.y) < .01) return
            const next = heading(point)
            turn += (next-last+540)%360-180
            last = next
            const angle = original.offset+turn
            const tenths = event.shiftKey ? Math.round(angle/15)*150 : Math.round(angle*10)
            const offset = (Math.abs(tenths) > 3600 ? tenths%3600 : tenths)/10
            pending = offset === original.offset ? undefined : {...original,offset}
            label.textContent = offset + '°'
          }
          label.hidden = false
          label.style.left = Math.max(50,Math.min(innerWidth-50,event.clientX))+'px'
          label.style.top = (event.clientY > 55 ? event.clientY-18 : event.clientY+50)+'px'
        }
        previewTextPath(node,pending ?? original)
      },
      finish() {
        label.hidden = true
        if (!pending) return
        previewTextPath(node,original)
        return {target,operation:{kind:'text-path' as const,path:pending}}
      }
    }
  }
  return {draw,begin}
}
