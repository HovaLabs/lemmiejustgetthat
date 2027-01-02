import type { InsertContent, Target } from '../protocol'
import { control } from './bezier'
import { geometry } from './geometry'
import { repeatHandles } from './repeatHandles'
import { textPathHandles } from './textPathHandles'
import { textPathBounds, textPathOf } from './textPath'
import { isLine } from './insert'
import { lineFrame, lineTransform, segment, type Point } from './line'
import { shapeFrame, shapeOf, starGrip } from './shape'
import { isTextBox } from './target'

// Draw outside the application root. The shadow tree keeps site styles and editor
// handles independent, even on pages with broad element selectors and resets.
export function overlay() {
  const host = document.createElement('visual-edit-overlay')
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `
    <style>
      * { box-sizing:border-box; --accent:#5755eb; font:600 11px/1.4 system-ui, sans-serif }
      [hidden] { display:none!important }
      #box, #hover, #line, #ghost, .pin, .member { position:fixed; pointer-events:none; user-select:none }
      #ghost { outline:2px dashed var(--accent); background:#fff; opacity:.8 }
      #drawing { position:fixed; inset:0; pointer-events:auto; touch-action:none; cursor:crosshair; overflow:hidden }
      #stroke { position:absolute; pointer-events:none; border-radius:999px }
      #sample { height:100%; color:var(--accent); background-size:contain; background-repeat:no-repeat; font:500 20px/30px system-ui; overflow:hidden; white-space:nowrap }
      #bounds { position:absolute; left:50%; top:50%; translate:-50% -50%; outline:2px solid var(--accent) }
      #box[data-multi] #bounds, #bounds[hidden] { display:none }
      #box[data-line] #bounds { outline:none }
      .rotate { position:absolute; width:22px; height:22px; pointer-events:auto; touch-action:none;
        cursor:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24'%3E%3Cpath d='M5 11a7 7 0 1 1 4 8M2 7l3 5 5-3' fill='none' stroke='white' stroke-width='4'/%3E%3Cpath d='M5 11a7 7 0 1 1 4 8M2 7l3 5 5-3' fill='none' stroke='black' stroke-width='2'/%3E%3C/svg%3E") 12 12,grab }
      .rotate:active { cursor:grabbing }
      [data-handle^="rotate-n"] { bottom:calc(100% + 3px) }
      [data-handle^="rotate-s"] { top:calc(100% + 3px) }
      [data-handle^="rotate-"][data-handle$="w"] { right:calc(100% + 3px) }
      [data-handle^="rotate-"][data-handle$="e"] { left:calc(100% + 3px) }
      #box[data-multi] { outline:1px dashed var(--accent); outline-offset:4px }
      .member { outline:1.5px solid var(--accent) }
      #box[data-line] #bounds .handle, #box:not([data-line]) #points { display:none }
      #points .handle { cursor:move; z-index:2 }
      #points .active::after { background:var(--accent); border:1px solid white }
      #points .control { cursor:crosshair; z-index:1 }
      #points .control::after { border-radius:1px; width:7px; height:7px; background:#e8c5f8 }
      #points .arm { position:absolute; height:1px; background:var(--accent); box-shadow:0 0 0 .5px white; transform-origin:left center }
      #hover { outline:1px solid var(--accent); background:#5755eb0b }
      #hover[data-circle] { border-radius:50% }
      #line { background:#f05b3b; box-shadow:0 0 0 1px white }
      #label, .pin { background:var(--accent); color:white; border-radius:99px; padding:3px 9px; white-space:nowrap }
      #label { position:absolute; cursor:grab; pointer-events:auto; touch-action:none }
      #label:active { cursor:grabbing }
      .handle { position:absolute; left:0; top:0; pointer-events:auto; cursor:nwse-resize; touch-action:none; padding:7px; transform:translate(-50%,-50%) }
      .handle::after { content:'';display:block; width:8px;height:8px;background:white;outline:2px solid var(--accent);border-radius:50% }
      #star-angle { cursor:grab; z-index:2 }
      #star-angle::after { rotate:45deg; border-radius:1px; background:var(--accent); outline-color:white; box-shadow:0 0 0 3px var(--accent) }
      #star-angle:active { cursor:grabbing }
      #star-angle:is(:active,:hover)::before { content:attr(data-angle); position:absolute; left:100%; top:0;
        color:white; background:var(--accent); padding:3px 7px; border-radius:5px; pointer-events:none }
      #box:not([data-image]) :is(.n,.s), #box:not([data-image],[data-text]) :is(.w,.e) { display:none }
      .w,.e { top:50%; cursor:ew-resize }
      .n,.s { left:50%; cursor:ns-resize }
      .w::after,.e::after { width:6px; height:16px; border-radius:3px }
      .n::after,.s::after { width:16px; height:6px; border-radius:3px }
      .ne,.se,.e { left:100% }
      .sw,.se,.s { top:100% }
      .inset-left .w { left:8px }
      .inset-right .e { left:calc(100% - 8px) }
      .inset-top .n { top:8px }
      .inset-bottom .s { top:calc(100% - 8px) }
      .ne,.sw { cursor:nesw-resize }
      .pin { pointer-events:auto; cursor:pointer; border:2px solid white; border-radius:50% 50% 50% 0; padding:0; width:22px; height:22px }
      @media (pointer:coarse) {
        .handle { padding:12px }
        #label { padding:6px }
      }
      /* On a single line the side grips must leave both corners reachable. */
      #box[data-text] :is(.w,.e) { height:max(45%,100% - 24px); padding-block:0; display:grid; align-items:center }
      #box[data-text] :is(.w,.e)::after { height:min(16px,80%) }
    </style>
    <div id="hover" hidden></div>
    <div id="ghost" hidden><div id="sample"></div></div>
    <div id="box" hidden>
      <div id="members"></div>
      <div id="label" data-handle="move" title="Move · Hold Alt to duplicate"></div>
      <div id="points"></div>
      <div id="star-angle" class="handle" data-handle="star-angle" title="Drag to adjust the tip angle" hidden></div>
      <div id="bounds">
        ${['nw','ne','se','sw'].map(dir => `<div class="rotate" data-handle="rotate-${dir}" title="Rotate · Shift snaps to 15°"></div>`).join('')}
        ${['nw','ne','se','sw'].map(dir => `<div class="handle ${dir}" data-handle="${dir}" title="Resize · Shift unlocks aspect ratio"></div>`).join('')}
        ${['w','e','n','s'].map(dir => `<div class="handle edge ${dir}" data-handle="${dir}" title="Resize frame ${dir === 'w' || dir === 'e' ? 'width' : 'height'}"></div>`).join('')}
      </div>
    </div>
    <div id="line" hidden></div>
    <div id="pins"></div>
    <div id="drawing" hidden><div id="stroke" hidden></div></div>`
  document.documentElement.append(host)
  const box = root.querySelector<HTMLElement>('#box')!
  const repeat = repeatHandles(root)
  const lettering = textPathHandles(root)
  const members = root.querySelector<HTMLElement>('#members')!
  const bounds = root.querySelector<HTMLElement>('#bounds')!
  const hover = root.querySelector<HTMLElement>('#hover')!
  const ghost = root.querySelector<HTMLElement>('#ghost')!
  const sample = root.querySelector<HTMLElement>('#sample')!
  const drawing = root.querySelector<HTMLElement>('#drawing')!
  const stroke = root.querySelector<HTMLElement>('#stroke')!
  const points = root.querySelector<HTMLElement>('#points')!
  const starAngle = root.querySelector<HTMLElement>('#star-angle')!
  const grips = new Map<string, HTMLElement>()
  let activePoint = -1
  let pathId = ''
  let previous: Element | null = null
  const label = root.querySelector<HTMLElement>('#label')!
  const line = root.querySelector<HTMLElement>('#line')!
  const pins = root.querySelector<HTMLElement>('#pins')!
  const resizeHandles = root.querySelectorAll<HTMLElement>('#bounds .handle')
  const corners = root.querySelectorAll<HTMLElement>('#bounds .handle:not(.edge)')
  const sides = root.querySelectorAll<HTMLElement>('.w,.e')
  let notes = new Map<HTMLElement, Element>()

  function place(el: HTMLElement, { left, top, width, height }: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
    const style = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`
    if (el.dataset.rect !== style) {
      el.style.cssText = style
      el.dataset.rect = style
    }
    if (el.hidden) el.hidden = false
  }

  function outlineNode(outline: HTMLElement, node: Element) {
    const {center,outline:frame} = geometry(node)
    place(outline,{left:center.x-frame.width/2,top:center.y-frame.height/2,...frame})
    outline.style.transform = frame.transform
  }

  function drawMembers(selection: readonly Element[]) {
    // A curve can extend outside the original straight line's CSS frame.
    const rects = selection.map(node => {
      const path = isLine(node) && node.shadowRoot?.querySelector('[data-line-path]')
      if (!path) return node.getBoundingClientRect()
      const rect = path.getBoundingClientRect()
      const thickness = parseFloat(getComputedStyle(node).height)
      return new DOMRect(rect.left - thickness / 2, rect.top - thickness / 2,
        rect.width + thickness, rect.height + thickness)
    })
    while (members.childElementCount > rects.length) members.lastElementChild!.remove()
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    rects.forEach((rect, index) => {
      let outline = members.children[index] as HTMLElement
      if (!outline) {
        outline = document.createElement('div')
        outline.className = 'member'
        members.append(outline)
      }
      if (isLine(selection[index])) {
        place(outline,rect)
        outline.style.transform = ''
      } else outlineNode(outline,selection[index])
      left = Math.min(left, rect.left)
      top = Math.min(top, rect.top)
      right = Math.max(right, rect.right)
      bottom = Math.max(bottom, rect.bottom)
    })
    return new DOMRect(left, top, right - left, bottom - top)
  }

  function drawPoints(frame: Pick<ReturnType<typeof lineFrame>, 'points' | 'matrix'>, rect: DOMRect, closed = false) {
    const used = new Set<string>()
    // Reuse each handle so it keeps pointer capture throughout a drag.
    function grip(key: string, point: Point, classes: string, index: number, title?: string) {
      used.add(key)
      let el = grips.get(key)
      if (!el) {
        el = document.createElement('div')
        if (title) {
          el.dataset.handle = key
          el.title = title
        }
        grips.set(key, el)
        points.append(el)
      }
      el.dataset.point = String(index)
      el.className = classes
      el.style.left = point.x - rect.left + 'px'
      el.style.top = point.y - rect.top + 'px'
      return el
    }
    const last = frame.points.length - 1
    frame.points.forEach((point, i) => {
      const p = frame.matrix.transformPoint(point)
      const key = !closed && i === 0 ? 'start' : !closed && i === last ? 'end' : 'point-' + i
      grip(key, p, i === activePoint ? 'handle active' : 'handle', i, 'Drag to move · Click for curve handles')
      if (i !== activePoint) return
      for (const side of ['in', 'out'] as const) {
        if (!closed && (side === 'in' ? !i : i === last)) continue
        const c = frame.matrix.transformPoint(control(frame.points, i, side, closed))
        const {length, angle} = segment(p, c)
        const arm = grip('arm-' + side, p, 'arm', i)
        arm.style.width = length + 'px'
        arm.style.transform = 'rotate(' + angle + 'deg)'
        grip('control-' + i + '-' + side, c, 'handle control', i, 'Drag to curve · Alt to adjust one side')
      }
    })
    for (const [key, el] of grips) {
      if (used.has(key)) continue
      el.remove()
      grips.delete(key)
    }
  }

  return {
    host,
    beginRepeat: repeat.begin,
    beginTextPath: lettering.begin,
    editPath(node?: Element) { pathId = node?.id ?? ''; activePoint = -1 },
    editingPath(node: Element) { return !!pathId && pathId === node.id },
    get activePoint() { return activePoint },
    focusPoint(index = -1) { activePoint = index },
    sample(content: InsertContent | null) {
      ghost.hidden = true
      drawing.hidden = content?.kind !== 'line' && content?.kind !== 'frame' && content?.kind !== 'shape'
      stroke.hidden = true
      if (content?.kind === 'line') {
        stroke.style.backgroundColor = content.color
        stroke.style.height = content.thickness + 'px'
      }
      sample.textContent = content?.kind === 'text' ? content.text : ''
      sample.style.backgroundImage = content?.kind === 'image' ? 'url("' + content.src + '")' : ''
    },
    stroke(start: Point, end: Point) {
      const {x, y, length, angle} = segment(start, end)
      stroke.hidden = false
      stroke.style.left = x + 'px'
      stroke.style.top = y + 'px'
      stroke.style.width = length + 'px'
      stroke.style.transform = lineTransform(angle)
    },
    ghost(rect?: Target['box']) {
      if (rect) place(ghost, {...rect, left:rect.x, top:rect.y})
      else ghost.hidden = true
    },
    guide(anchor?: Element, after = false, horizontal = false) {
      if (!anchor) { line.hidden = true; return }
      const { top, left, right, bottom, width, height } = anchor.getBoundingClientRect()
      if (horizontal) place(line, { left: (after ? right : left) - 1, top, width: 3, height })
      else place(line, { top: (after ? bottom : top) - 1, left, width, height: 3 })
    },
    pin(items: { node: Element; text: string }[], select: (node: Element) => void) {
      notes.clear()
      pins.replaceChildren()
      for (const { node, text } of items) {
        const pin = document.createElement('button')
        pin.type = 'button'
        pin.className = 'pin'
        pin.title = text
        pin.setAttribute('aria-label', 'AI note ' + text)
        pin.textContent = String(notes.size + 1)
        pin.onclick = () => select(node)
        pins.append(pin)
        notes.set(pin, node)
      }
    },
    draw(selection: readonly Element[], hovered: Element | null, scale = 1) {
      const selected = selection.at(-1) ?? null
      const multi = selection.length > 1 && !!selected?.isConnected
      if (multi || !selected || selected.id !== pathId) pathId = ''
      if ((selected !== previous && !pathId) || multi) activePoint = -1
      previous = selected
      lettering.draw(selected?.isConnected && !multi ? selected : null,scale,hovered === selected)
      if (box.hasAttribute('data-multi') !== multi) {
        box.toggleAttribute('data-multi', multi)
        label.title = multi ? 'Move selection' : 'Move · Hold Alt to duplicate'
        if (!multi) members.replaceChildren()
      }
      if (selected?.isConnected) {
        const curved = !multi && textPathOf(selected)
        const rect = multi ? drawMembers(selection) : textPathBounds(selected) ?? selected.getBoundingClientRect()
        const textBox = !multi && isTextBox(selected)
        const frame = !multi && isLine(selected) ? lineFrame(selected) : null
        const editingPath = !!pathId && !!shapeOf(selected)
        box.toggleAttribute('data-line', !!frame || editingPath)
        if (frame) drawPoints(frame, rect)
        if (editingPath) drawPoints(shapeFrame(selected), rect, true)
        const shape = shapeOf(selected)
        starAngle.hidden = multi || editingPath || shape?.type !== 'star'
        if (!starAngle.hidden) {
          const grip = starGrip(selected)
          starAngle.style.left = grip.x - rect.left + 'px'
          starAngle.style.top = grip.y - rect.top + 'px'
          starAngle.dataset.angle = Number(shape!.tipAngle!.toFixed(2)) + '°'
        }
        const hasEdges = !multi && (selected instanceof HTMLImageElement || !!shapeOf(selected))
        box.toggleAttribute('data-image', hasEdges)
        const group = selected.hasAttribute('data-visual-group')
        if (box.hasAttribute('data-text') !== textBox || box.hasAttribute('data-group') !== group) {
          box.toggleAttribute('data-text', textBox)
          box.toggleAttribute('data-group', group)
          for (const grip of corners) grip.title = group ? 'Scale group' :
            textBox && grip.dataset.handle?.startsWith('s') ? 'Scale text' : 'Resize · Shift unlocks aspect ratio'
          for (const grip of sides) grip.title = textBox ? 'Resize text width' : 'Resize frame width'
        }
        if (hasEdges || textBox) {
          // Keep the grips inside the iframe on edge-aligned selections.
          box.classList.toggle('inset-left', rect.left < 8)
          box.classList.toggle('inset-right', rect.right > innerWidth - 8)
          box.classList.toggle('inset-top', rect.top < 8)
          box.classList.toggle('inset-bottom', rect.bottom > innerHeight - 8)
        }
        place(box, rect)
        // Transform the outline and handles around the measured center. Keep
        // the label and point editor in screen space, even on mirrored layers.
        bounds.hidden = multi || editingPath || !!curved
        let width = Math.round(rect.width), height = Math.round(rect.height)
        if (!bounds.hidden) {
          const {outline,matrix} = geometry(selected)
          bounds.style.width = outline.width + 'px'
          bounds.style.height = outline.height + 'px'
          if (bounds.dataset.orientation !== outline.transform) {
            bounds.dataset.orientation = bounds.style.transform = outline.transform
            for (const grip of resizeHandles) {
              const key = grip.dataset.handle!
              const x = key.includes('w') ? -1 : key.includes('e') ? 1 : 0
              const y = key.includes('n') ? -1 : key.includes('s') ? 1 : 0
              const v = matrix.transformPoint({x,y})
              const step = Math.round(Math.atan2(v.y,v.x)*4/Math.PI)
              grip.style.cursor = ['ew','nwse','ns','nesw'][(step+4)%4] + '-resize'
            }
          }
          width = Math.round(outline.width)
          height = Math.round(outline.height)
        }
        const name = curved ? 'Text on path' : selected.hasAttribute('data-visual-group') ? 'Group' :
          selected.hasAttribute('data-visual-frame') ? 'Frame' : shapeOf(selected)?.type ?? selected.localName
        const text = multi ? `⠿ ${selection.length} selected` : frame?.shape ? `⠿ Line  ${frame.points.length} points` :
          frame ? `⠿ Line  ${Math.round(frame.width)} px` : `⠿ ${name}  ${width} × ${height}`
        const rotation = multi ? 'none' : getComputedStyle(selected).rotate
        const caption = rotation === 'none' ? text : text + ' · ' + rotation.replace('deg','°')
        if (label.textContent !== caption) label.textContent = caption
        label.style.left = Math.max(-rect.left, Math.min(7, innerWidth - label.offsetWidth - rect.left)) + 'px'
        let y = rect.top > 30 ? rect.top - 29 : rect.bottom + 30 < innerHeight ? rect.bottom + 6 : 8
        if (curved && curved.type === 'circle') {
          const grip = root.querySelector('[data-handle="text-path-angle"]')!.getBoundingClientRect()
          const left = rect.left + parseFloat(label.style.left)
          if (left < grip.right && left + label.offsetWidth > grip.left &&
              y < grip.bottom && y + label.offsetHeight > grip.top) {
            y = grip.top > 34 ? grip.top - 30 : grip.bottom + 6
          }
        }
        label.style.top = (multi || curved ? Math.max(8, Math.min(y, innerHeight - 32)) : y) - rect.top + 'px'
      } else box.hidden = true
      repeat.draw(selected?.isConnected && !multi && !pathId ? selected : null,scale)
      if (hovered?.isConnected && !selection.includes(hovered) && !isLine(hovered)) {
        const path = textPathOf(hovered)
        hover.toggleAttribute('data-circle',path?.type === 'circle')
        if (path?.type === 'circle') {
          const {center,matrix} = geometry(hovered)
          const r = path.radius
          place(hover,{left:center.x-r,top:center.y-r,width:2*r,height:2*r})
          hover.style.transform = matrix.toString()
        } else if (!path) outlineNode(hover,hovered)
        else hover.hidden = true
      } else hover.hidden = true
      for (const [pin, node] of notes) {
        const rect = node.getBoundingClientRect()
        place(pin, { top: rect.top, left: rect.right - 22, width: 22, height: 22 })
      }
    }
  }
}
