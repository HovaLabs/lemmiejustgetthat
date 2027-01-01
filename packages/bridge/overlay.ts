import type { InsertContent, Target } from '../protocol'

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
      #box, #hover, #line, #ghost, .pin { position:fixed; pointer-events:none; user-select:none }
      #ghost { outline:2px dashed var(--accent); background:#fff; opacity:.8 }
      #sample { height:100%; color:var(--accent); background-size:contain; background-repeat:no-repeat; font:500 20px/30px system-ui; overflow:hidden; white-space:nowrap }
      #box { outline:2px solid var(--accent) }
      #hover { outline:1px solid var(--accent); background:#5755eb0b }
      #line { background:#f05b3b; box-shadow:0 0 0 1px white }
      #label, .pin { background:var(--accent); color:white; border-radius:99px; padding:3px 9px; white-space:nowrap }
      #label { position:absolute; cursor:grab; pointer-events:auto; touch-action:none }
      #label:active { cursor:grabbing }
      .handle { position:absolute; left:0; top:0; pointer-events:auto; cursor:nwse-resize; touch-action:none; padding:7px; transform:translate(-50%,-50%) }
      .handle::after { content:'';display:block; width:8px;height:8px;background:white;outline:2px solid var(--accent);border-radius:50% }
      #box:not([data-image]) .edge { display:none }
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
    </style>
    <div id="hover" hidden></div>
    <div id="ghost" hidden><div id="sample"></div></div>
    <div id="box" hidden>
      <div id="label" data-handle="move" title="Move · Hold Alt for free movement"></div>
      ${['nw','ne','se','sw'].map(dir => `<div class="handle ${dir}" data-handle="${dir}" title="Resize · Shift unlocks aspect ratio"></div>`).join('')}
      ${['w','e','n','s'].map(dir => `<div class="handle edge ${dir}" data-handle="${dir}" title="Resize frame ${dir === 'w' || dir === 'e' ? 'width' : 'height'}"></div>`).join('')}
    </div>
    <div id="line" hidden></div>
    <div id="pins"></div>`
  document.documentElement.append(host)
  const box = root.querySelector<HTMLElement>('#box')!
  const hover = root.querySelector<HTMLElement>('#hover')!
  const ghost = root.querySelector<HTMLElement>('#ghost')!
  const sample = root.querySelector<HTMLElement>('#sample')!
  const label = root.querySelector<HTMLElement>('#label')!
  const line = root.querySelector<HTMLElement>('#line')!
  const pins = root.querySelector<HTMLElement>('#pins')!
  let notes = new Map<HTMLElement, Element>()

  function place(el: HTMLElement, { left, top, width, height }: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
    const style = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`
    if (el.dataset.rect !== style) {
      el.style.cssText = style
      el.dataset.rect = style
    }
    if (el.hidden) el.hidden = false
  }

  return {
    host,
    sample(content: InsertContent | null) {
      ghost.hidden = true
      sample.textContent = content?.kind === 'text' ? content.text : ''
      sample.style.backgroundImage = content?.kind === 'image' ? 'url("' + content.src + '")' : ''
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
    draw(selected: Element | null, hovered: Element | null) {
      if (selected?.isConnected) {
        const rect = selected.getBoundingClientRect()
        box.toggleAttribute('data-image', selected instanceof HTMLImageElement)
        if (selected instanceof HTMLImageElement) {
          // Keep the grip inside the iframe on full-bleed and edge-aligned photos.
          box.classList.toggle('inset-left', rect.left < 8)
          box.classList.toggle('inset-right', rect.right > innerWidth - 8)
          box.classList.toggle('inset-top', rect.top < 8)
          box.classList.toggle('inset-bottom', rect.bottom > innerHeight - 8)
        }
        place(box, rect)
        const width = Math.round(rect.width)
        const height = Math.round(rect.height)
        const text = `⠿ ${selected.localName}  ${width} × ${height}`
        if (label.textContent !== text) label.textContent = text
        label.style.left = Math.max(-rect.left, Math.min(7, innerWidth - 126 - rect.left)) + 'px'
        label.style.top = rect.top > 30 ? '-29px' : rect.bottom + 30 < innerHeight ? rect.height + 6 + 'px' : 8 - rect.top + 'px'
      } else box.hidden = true
      if (hovered && hovered !== selected && hovered.isConnected) place(hover, hovered.getBoundingClientRect())
      else hover.hidden = true
      for (const [pin, node] of notes) {
        const rect = node.getBoundingClientRect()
        place(pin, { top: rect.top, left: rect.right - 22, width: 22, height: 22 })
      }
    }
  }
}
