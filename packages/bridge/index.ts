import type { Change, Edit, FromBridge, InsertContent, Target, ToBridge } from '../protocol'
import { isDeleteShortcut } from '../shortcuts'
import { beginGesture, moveOffset } from './gesture'
import { insertEdit, insertLine, isLine, placement } from './insert'
import { addPoint, snapEnd, type Point } from './line'
import { overlay } from './overlay'
import { preview, type Editable } from './preview'
import { inspect, resetPaths, route, textNode } from './target'

const origin = (document.currentScript as HTMLScriptElement | null)?.dataset.editorOrigin
if (origin && window !== window.parent) connect(origin)

function connect(origin: string) {
  const post = (message: FromBridge) => parent.postMessage(message, origin)
  const warn = (message: string) => post({ type: 'warning', message })
  const ui = overlay()
  const draft = preview()
  let state: Extract<ToBridge, { type: 'sync' }> = {
    type: 'sync', edits: [], editing: false, free: false, scope: 'instance', device: 'adaptive'
  }
  let selection: Editable[] = []
  let hovered: Editable | null = null
  let placing: InsertContent | null = null
  let drawing: { id: number; start: Point } | undefined
  let pendingInsert: Target | null = null
  let gestures: ReturnType<typeof beginGesture>[] = []
  let clickOnly: Editable | null = null
  let inline: { editor: HTMLElement; finish: (cancel: boolean) => void } | undefined
  let page = route()
  let missingTimer: number | undefined
  let selectionTimer: number | undefined
  let staleReported = false
  let domChanged = false
  const observer = new MutationObserver(() => { domChanged = true })
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })

  function report() {
    clearTimeout(selectionTimer)
    if (inline) return
    selection = selection.filter(node => node.isConnected && !draft.isDeleted(node))
    const selected = selection.at(-1)
    post({ type: 'selection', target: selected ? inspect(selected) : null, others: selection.slice(0, -1).map(inspect) })
  }
  function choose(node: Element | null) {
    selection = node instanceof HTMLElement || node instanceof SVGElement ? [node] : []
    report()
    draw()
  }
  function commit(target: Target, change: Change) {
    commitMany([{target, operation: change}])
  }
  function commitMany(changes: {target: Target; operation: Change}[]) {
    const edits = changes.map(({target, operation: change}) => ({
      id: crypto.randomUUID(), viewport: { width: innerWidth, height: innerHeight },
      scope: state.scope, device: state.device, target, change,
    }))
    if (edits.length === 1) post({ type: 'edit', edit: edits[0] })
    else if (edits.length) post({ type: 'edits', edits })
  }

  function draw() {
    if (!state.editing) return
    ui.draw(selection, hovered)
  }

  function deleteSelection() {
    if (!state.editing || inline || placing || gestures.length) return
    checkPage()
    const nodes = selection.filter(node => node !== document.body && document.body.contains(node))
    commitMany(nodes.map(node => ({target: inspect(node), operation: {kind: 'delete'}})))
    hovered = null
    choose(null)
  }

  function setPlacement(content: InsertContent | null) {
    if (drawing && ui.host.hasPointerCapture(drawing.id)) ui.host.releasePointerCapture(drawing.id)
    drawing = undefined
    placing = content
    ui.sample(content)
  }
  function cancelPlacement() {
    if (placing) {
      setPlacement(null)
      post({type: 'cancel-place'})
    }
  }
  function finishPlacement(edit: Edit) {
    pendingInsert = edit.target
    setPlacement(null)
    post({type: 'edit', edit})
  }
  function placeAt(x: number, y: number) {
    if (!placing || !state.editing || drawing) return
    if (placing.kind === 'line') {
      const half = Math.min(80, innerWidth / 4)
      finishPlacement(insertLine(placing, {x:x - half, y}, {x:x + half, y}))
    } else finishPlacement(insertEdit(placing, placement(placing, x, y)))
  }

  function sync(force = false) {
    if (inline || gestures.length) return
    const result = draft.update(state.edits, force, state.editing)
    if (result) {
      observer.takeRecords()
      domChanged = false
      ui.pin(result.notes, choose)
      if (result.missing && !staleReported && !missingTimer) {
        missingTimer = window.setTimeout(() => {
          missingTimer = undefined
          if (draft.isStale()) {
            warn('Some draft elements are unavailable on this screen. Their edits are still saved.')
            staleReported = true
          }
        }, 750)
      }
      if (!result.missing) staleReported = false
      if (pendingInsert && state.edits.some(e => e.target.selector === pendingInsert?.selector)) {
        const node = draft.find(pendingInsert)
        pendingInsert = null
        if (state.editing && node) {
          choose(node)
          if (node instanceof HTMLParagraphElement) editCopy(node)
        }
      } else if (selection.length) {
        report()
      }
      if (hovered && draft.isDeleted(hovered)) hovered = null
    }
    draw()
  }

  // Track pushState navigation without patching the application's history methods.
  function checkPage() {
    const next = route()
    if (next === page) return
    endGesture(true)
    inline?.finish(true)
    cancelPlacement()
    pendingInsert = null
    page = next
    resetPaths()
    hovered = null
    choose(null)
    post({ type: 'ready', route: page })
    sync(true)
  }

  window.addEventListener('message', (event: MessageEvent<ToBridge>) => {
    if (event.source !== parent || event.origin !== origin || !event.data) return
    const message = event.data
    if (message.type === 'ping') {
      post({ type: 'ready', route: route() })
    } else if (message.type === 'place' && state.editing) {
      inline?.finish(false)
      endGesture(true)
      setPlacement(message.content)
      if (placing) {
        hovered = null
        choose(null)
      }
    } else if (message.type === 'place-center') {
      placeAt(innerWidth / 2, innerHeight / 2)
    } else if (message.type === 'flush') {
      // Post any pending edits before acknowledging Apply to the parent.
      inline?.finish(false)
      endGesture(false)
      post({ type: 'flushed' })
    } else if (message.type === 'sync') {
      checkPage()
      if (!message.editing && state.editing) {
        cancelPlacement()
        inline?.finish(false)
        endGesture(true)
        hovered = null
        choose(null)
      }
      state = message
      ui.host.style.setProperty('display', state.editing ? 'block' : 'none', 'important')
      sync()
    } else if (message.type === 'select') {
      const node = draft.find(message.target)
      if (!node) return warn('Open the page and screen state for this change to select it.')
      node.scrollIntoView({ block: 'center', inline: 'nearest' })
      choose(node)
    } else if (message.type === 'parent') {
      const parent = selection.at(-1)?.parentElement
      if (parent && parent !== document.body) choose(parent)
    } else if (message.type === 'deselect') {
      choose(null)
    } else if (message.type === 'delete') {
      deleteSelection()
    }
  })

  // Edit only the direct text run in a temporary inline span. Restore the same
  // Text object before posting the edit so existing listeners and bindings survive.
  function editCopy(node: Editable) {
    if (isLine(node)) return
    const run = textNode(node)
    if (!run) return warn('Select a single text run to edit copy, or leave an AI note.')
    const target = inspect(node)
    const text = run
    const editor = document.createElement('span')
    editor.contentEditable = 'plaintext-only'
    editor.style.cssText = 'all:inherit!important;display:inline!important;position:static!important;padding:0!important;margin:0!important;outline:none!important;white-space:pre-wrap!important;user-select:text!important;'
    editor.textContent = text.data
    text.replaceWith(editor)
    function finish(cancel = false) {
      if (inline?.editor !== editor) return
      inline = undefined
      // innerText picks up text-transform. Preserve the copy the user typed.
      editor.style.setProperty('text-transform', 'none', 'important')
      const value = editor.innerText
      editor.replaceWith(text)
      if (!cancel && target.text !== value && node.isConnected) commit(target, { kind: 'text', text: value })
      post({ type: 'typing', active: false })
      sync()
    }
    inline = { editor, finish }
    post({ type: 'typing', active: true })
    editor.addEventListener('blur', () => finish(), { once: true })
    editor.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(editor)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  }

  function endGesture(cancel: boolean) {
    if (!gestures.length) return
    const changes = gestures.flatMap(gesture => gesture.finish() ?? [])
    gestures = []
    if (!cancel && changes.length) commitMany(changes)
    else if (!cancel && clickOnly) {
      selection = [clickOnly]
      state = { ...state, scope: 'instance', device: 'adaptive' }
    }
    clickOnly = null
    sync()
    // Opening the inspector resizes the frame. Wait for a second click before
    // moving the page under the pointer or starting an inline edit.
    if (!cancel) selectionTimer = window.setTimeout(report, changes.length ? 0 : 280)
  }

  function insideEditor(event: Event) {
    return inline && event.target instanceof Node && inline.editor.contains(event.target)
  }
  function block(event: Event) {
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  function editable(event: Event) {
    const el = event.target
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || el === document.body ||
        el === document.documentElement || el === ui.host) return null
    return el instanceof SVGElement && el.ownerSVGElement || el
  }

  function openMenu(node: Editable, x: number, y: number) {
    clearTimeout(selectionTimer)
    endGesture(true)
    if (!selection.some(item => item === node || (selection.length > 1 && item.contains(node)))) {
      state = { ...state, scope: 'instance', device: 'adaptive' }
      selection = [node]
    }
    hovered = null
    draw()
    post({ type: 'contextmenu', target: inspect(selection.at(-1)!), others: selection.slice(0, -1).map(inspect), x, y })
  }

  window.addEventListener('contextmenu', event => {
    if (!state.editing || insideEditor(event)) return
    checkPage()
    if (placing) {
      block(event)
      cancelPlacement()
      return
    }
    const node = event.target === ui.host ? selection.at(-1) : editable(event)
    if (!node) return
    block(event)
    inline?.finish(false)
    openMenu(node, event.clientX, event.clientY)
  }, true)

  window.addEventListener('pointerdown', event => {
    if (!state.editing || event.button !== 0 || !event.isPrimary || insideEditor(event)) return
    checkPage()
    if (placing) {
      block(event)
      window.focus()
      if (placing.kind === 'line') {
        drawing = {id:event.pointerId, start:{x:event.clientX, y:event.clientY}}
        ui.host.setPointerCapture(event.pointerId)
      } else placeAt(event.clientX, event.clientY)
      return
    }
    inline?.finish(false)
    const fromOverlay = event.target === ui.host
    const handle = fromOverlay && (event.composedPath()[0] as HTMLElement).dataset.handle
    if (fromOverlay && !handle) return
    const node = fromOverlay ? selection.at(-1) : editable(event)
    block(event)
    // Suppressing the site's pointer event also cancels the browser's normal
    // focus transfer from the inspector. Keep canvas shortcuts on this frame.
    if (node && !document.hasFocus()) window.focus()
    clearTimeout(selectionTimer)
    if (!fromOverlay && event.shiftKey) {
      if (!node) return
      // Keep the most recently picked element when two targets are nested.
      // Moving both would translate the child twice.
      selection = selection.includes(node)
        ? selection.filter(item => item !== node)
        : [...selection.filter(item => !item.contains(node) && !node.contains(item)), node]
      state = { ...state, device: 'adaptive', scope: 'instance' }
      hovered = null
      report()
      draw()
      return
    }
    // A drag from any member moves the group. A click selects just that item.
    clickOnly = !fromOverlay && node && selection.length > 1 && event.pointerType !== 'touch' &&
      selection.some(item => item.contains(node)) ? node : null
    if (node && isLine(node) && !clickOnly && selection.length <= 1) {
      const index = (event.composedPath()[0] as HTMLElement).dataset.point
      ui.focusPoint(index === undefined ? -1 : Number(index))
      if (fromOverlay) draw()
    }
    if (!fromOverlay && !clickOnly) {
      if (selection.length !== 1 || selection[0] !== node) state = { ...state, device: 'adaptive', scope: 'instance' }
      selection = node ? [node] : []
      draw()
    }
    // On a touchscreen, allow ordinary page scrolling. Drag via the selection label.
    if (!node || (event.pointerType === 'touch' && !handle)) {
      report()
      return
    }
    gestures = selection.map(item => beginGesture(item, inspect(item), handle || 'move', event, ui.guide))
    const capture = handle ? event.composedPath()[0] as HTMLElement : node
    capture.setPointerCapture(event.pointerId)
  }, true)

  window.addEventListener('pointermove', event => {
    if (!state.editing || inline) return
    if (placing) {
      if (placing.kind === 'line') {
        block(event)
        if (drawing?.id === event.pointerId) ui.stroke(drawing.start, snapEnd(drawing.start, event, event.shiftKey))
      } else ui.ghost(placement(placing, event.clientX, event.clientY).box)
      return
    } else if (gestures.length) {
      for (const gesture of gestures) gesture.move(event, state.free || gestures.length > 1)
      block(event)
    } else if (event.target !== ui.host) {
      hovered = editable(event)
    }
    draw()
  }, true)
  window.addEventListener('pointerout', event => {
    if (event.relatedTarget == null) {
      ui.ghost()
      hovered = null
      draw()
    }
  }, true)
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, event => {
      if (drawing?.id === event.pointerId && placing?.kind === 'line') {
        block(event)
        if (type === 'pointercancel') return cancelPlacement()
        const {start} = drawing
        const end = snapEnd(start, event, event.shiftKey)
        if (Math.hypot(end.x - start.x, end.y - start.y) < 3) return setPlacement(placing)
        finishPlacement(insertLine(placing, start, end))
        return
      }
      if (gestures[0]?.id !== event.pointerId) return
      block(event)
      endGesture(type === 'pointercancel')
    }, true)
  }
  window.addEventListener('blur', () => {
    if (drawing) cancelPlacement()
    endGesture(true)
  })
  for (const type of ['click', 'auxclick', 'dblclick', 'dragstart', 'submit', 'mousedown', 'mouseup'] as const) {
    window.addEventListener(type, event => {
      if (!state.editing || event.target === ui.host || insideEditor(event)) return
      block(event)
      const selected = selection.length === 1 && selection[0]
      if (type === 'dblclick' && selected && event instanceof MouseEvent && !event.shiftKey) {
        report()
        if (isLine(selected)) {
          const split = addPoint(selected, event)
          if (split) {
            ui.focusPoint(split.index)
            commit(inspect(selected), split.change)
          }
        } else editCopy(selected)
      }
    }, true)
  }

  window.addEventListener('keydown', event => {
    if (!state.editing || event.isComposing) return
    if (placing && (event.key === 'Escape' || event.key === 'Enter')) {
      block(event)
      if (event.key === 'Escape') cancelPlacement()
      else placeAt(innerWidth / 2, innerHeight / 2)
      return
    }
    if (inline) {
      event.stopImmediatePropagation()
      if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault()
        inline.finish(event.key === 'Escape')
      }
      return
    }
    const selected = selection.at(-1)
    if (selected && isDeleteShortcut(event)) {
      block(event)
      deleteSelection()
    } else if (selected && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      block(event)
      const box = selected.getBoundingClientRect()
      openMenu(selected, box.left + box.width / 2, box.top + box.height / 2)
    } else if (event.key === 'Escape') {
      block(event)
      endGesture(true)
      choose(null)
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      block(event)
      post({ type: event.shiftKey ? 'redo' : 'undo' })
    } else if (selected && event.key === 'Enter') {
      block(event)
      if (selection.length === 1) editCopy(selected)
    } else if (selected && event.key.startsWith('Arrow')) {
      block(event)
      const amount = event.shiftKey ? 10 : 1
      const dx = event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0
      const dy = event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0
      commitMany(selection.map(node => {
        const target = inspect(node)
        return {target, operation: { kind: 'style', styles: moveOffset(node, target, dx, dy) }}
      }))
    }
  }, true)

  window.addEventListener('scroll', draw, true)
  window.addEventListener('resize', () => {
    sync()
    if (selection.length) report()
  })
  window.addEventListener('load', draw, true)
  window.addEventListener('popstate', checkPage)
  window.addEventListener('hashchange', checkPage)
  window.setInterval(() => {
    checkPage()
    if (selection.some(node => !node.isConnected)) {
      report()
      draw()
    }
    if (domChanged && state.edits.length && draft.isStale()) sync(true)
    if (selection.length || hovered || state.edits.length) draw()
  }, 250)
  post({ type: 'ready', route: page })
}
