import type { CanvasCommand, Change, Edit, FromBridge, InsertContent, Target, ToBridge } from '../protocol'
import { arrowShortcut, canvasShortcut, isDeleteShortcut } from '../shortcuts'
import { beginGesture, moveOffset, reorderByArrow } from './gesture'
import { insertEdit, insertFrame, insertLine, isLine, placement } from './insert'
import { addPoint, snapEnd, type Point } from './line'
import { addShapePoint, beginShapePoint, beginStarAngle, shapeOf, shapePoints } from './shape'
import { shapeDrawing } from './shapeDrawing'
import { drawTextPath } from './drawTextPath'
import { canCurveText, removeTextPath, textPathOf } from './textPath'
import { overlay } from './overlay'
import { preview, type Editable } from './preview'
import { inspect, resetPaths, route, selector } from './target'
import { startText } from './richText'
import { layerController } from './layerController'
import { colorBindings, themeColors } from './colors'
import { fontInfo, fontSample } from './fonts'
import { alignSelection, precision } from './precision'
import { spacing } from './spacing'
import { canContain, duplicateEdit, wrapEdit } from './structure'

const origin = (document.currentScript as HTMLScriptElement | null)?.dataset.editorOrigin
if (origin && window !== window.parent) connect(origin)

function connect(origin: string) {
  const post = (message: FromBridge) => parent.postMessage(message, origin)
  const warn = (message: string) => post({ type: 'warning', message })
  const ui = overlay()
  const vector = shapeDrawing(ui.host, finishPlacement, warn)
  const lettering = drawTextPath(ui.host,(node,path) => {
    post({type:'drawing-text-path',active:false})
    if (path && node.isConnected) commit(inspect(node),{kind:'text-path',path})
    draw()
  },warn)
  const draft = preview()
  let state: Extract<ToBridge, { type: 'sync' }> = {
    type: 'sync', edits: [], editing: false, free: false, scope: 'instance', device: 'adaptive'
  }
  let selection: Editable[] = []
  let hovered: Editable | null = null
  let placing: InsertContent | null = null
  let drawing: { id: number; start: Point } | undefined
  let pending: Target[] = []
  const pendingArrows: Edit[] = []
  let editNewText = false
  let marquee: {start: PointerEvent; node: Editable|null; initial: Editable[]; moved: boolean} | undefined
  let duplicate: {original: Editable[]; undo: (() => void)[]; start: PointerEvent; dx:number; dy:number} | undefined
  let gestures: ReturnType<typeof beginGesture>[] = []
  let clickOnly: Editable | null = null
  let inline: ReturnType<typeof startText>
  let page = route()
  let missingTimer: number | undefined
  let selectionTimer: number | undefined
  let staleReported = false
  let domChanged = false
  const layers = layerController(draft, post, commit, (node, shift) => {
    if (shift) toggle(node)
    else choose(node)
  }, node => { hovered = node; draw() }, () => { report(); draw() })
  layers.load()
  const tools = precision(ui.host, node => !layers.locked(node) && !node.closest('[data-visual-run],[data-visual-link],[data-visual-text-path]'))
  const space = spacing(ui.host)
  const observer = new MutationObserver(() => { domChanged = true })
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })

  function selectionInfo(selected: Editable) {
    return draft.readSelection(() => {
      const target = inspect(selected)
      const bindings = selection.length === 1 ? colorBindings(selected, target.styles) : undefined
      return {target, bindings, others: selection.slice(0, -1).map(inspect)}
    })
  }
  function report() {
    clearTimeout(selectionTimer)
    if (inline) return
    selection = selection.filter(node => node.isConnected && !draft.isDeleted(node) && !layers.locked(node) &&
      ![...draft.hidden].some(hidden => hidden.contains(node)))
    const selected = selection.at(-1)
    post({ type: 'selection', ...(selected ? selectionInfo(selected) : {target:null}) })
  }
  function choose(node: Element | null) {
    lettering.cancel()
    selection = node instanceof HTMLElement || node instanceof SVGElement ? [node] : []
    report()
    draw()
  }
  function toggle(node: Editable) {
    lettering.cancel()
    selection = selection.includes(node)
      ? selection.filter(item => item !== node)
      : [...selection.filter(item => !item.contains(node) && !node.contains(item)), node]
    state = { ...state, device: 'adaptive', scope: 'instance' }
    hovered = null
    report()
    draw()
  }
  function create(edits: Edit[]) {
    if (!edits.length) return
    pending = edits.map(edit => edit.target)
    editNewText = edits[0].change.kind === 'insert' && edits[0].change.content.kind === 'text'
    if (edits.length === 1) post({type:'edit',edit:edits[0]})
    else post({type:'edits',edits})
  }
  function command(action: CanvasCommand) {
    if (!state.editing || inline || placing || gestures.length || !selection.length) return
    const first = selection[0]
    if (action === 'duplicate') {
      if (!canDuplicate()) return
      create(selection.map(node => duplicateEdit(node,16,16)))
    } else if (action === 'ungroup') {
      const target = inspect(first)
      if (!state.edits.some(edit => edit.change.kind === 'wrap' && edit.target.selector === target.selector && edit.target.route === page)) {
        return warn('Select a group or Auto layout frame to ungroup.')
      }
      commit(target,{kind:'ungroup'})
      choose(null)
    } else if (action === 'auto-layout' && selection.length === 1 && canContain(first)) {
      commit(inspect(first), {kind:'style',styles:{
        display:'flex','flex-direction':'column',gap:'16px','align-items':'flex-start',height:'auto',
      }})
    } else if (action === 'group' || action === 'auto-layout') {
      if (action === 'group' && selection.length < 2) return warn('Select two or more items to group.')
      create([wrapEdit(selection, action === 'group')])
    } else commitMany(alignSelection(selection, action))
  }
  function canDuplicate() {
    if (!selection.some(node => node.matches('script,iframe,object,embed,style,link,meta,base'))) return true
    warn('This type of embedded element cannot be duplicated.')
    return false
  }
  function commit(target: Target, change: Change) {
    commitMany([{target, operation: change}])
  }
  function makeEdits(changes: {target: Target; operation: Change}[]) {
    return changes.map(({target, operation: change}) => ({
      id: crypto.randomUUID(), viewport: { width: innerWidth, height: innerHeight },
      scope: state.scope, device: state.device, target, change,
    }))
  }
  function commitMany(changes: {target: Target; operation: Change}[]) {
    const edits = makeEdits(changes)
    if (edits.length === 1) post({ type: 'edit', edit: edits[0] })
    else if (edits.length) post({ type: 'edits', edits })
  }

  function draw() {
    if (!state.editing) return
    const hide = !!inline || lettering.active
    ui.draw(hide ? [] : selection, hide ? null : hovered, state.scale)
    space.draw(selection.length === 1 && !marquee && !hide ? selection[0] : null)
  }

  function moveSelection({dx, dy, shift}: Extract<ToBridge, {type:'arrow'}>) {
    if (!state.editing || inline || placing || gestures.length || !selection.length) return
    const moves = !state.free && !shift ? reorderByArrow(selection, dx, dy, layers.locked) : undefined
    const step = shift ? 10 : 1
    const edits = makeEdits(moves ?? selection.map(node => {
      const target = inspect(node)
      return {target, operation: {kind:'style', styles:moveOffset(node, target, dx * step, dy * step)}}
    }))
    if (!edits.length) return
    // Key repeat can outrun the editor round trip. Measure the next step
    // from the new order even if the parent hasn't echoed this edit yet.
    pendingArrows.push(...edits)
    post({type:'edits', edits, fromArrow:true})
    state = {...state, edits:[...state.edits, ...edits]}
    sync()
  }

  function deleteSelection() {
    if (!state.editing || inline || placing || gestures.length) return
    checkPage()
    const nodes = selection.filter(node => node !== document.body && document.body.contains(node))
    if (nodes.length === 1 && ui.editingPath(nodes[0])) {
      const shape = shapeOf(nodes[0])!
      const points = shapePoints(shape)
      const index = ui.activePoint
      if (!points[index]) return warn('Select a point to delete it, or press Esc to exit point editing.')
      if (points.length <= 3) return warn('A closed path needs at least three points.')
      ui.focusPoint()
      return commit(inspect(nodes[0]), {kind:'shape-path', points:points.filter((_, i) => i !== index)})
    }
    commitMany(nodes.map(node => ({target: inspect(node), operation: {kind: 'delete'}})))
    hovered = null
    choose(null)
  }

  function setPlacement(content: InsertContent | null) {
    if (drawing && ui.host.hasPointerCapture(drawing.id)) ui.host.releasePointerCapture(drawing.id)
    drawing = undefined
    vector.clear()
    placing = content
    ui.sample(content)
  }
  function cancelPlacement() {
    lettering.cancel()
    if (placing) {
      setPlacement(null)
      post({type: 'cancel-place'})
    }
  }
  function finishPlacement(edit: Edit) {
    setPlacement(null)
    create([edit])
  }
  function placeAt(x: number, y: number) {
    if (!placing || !state.editing || drawing) return
    if (placing.kind === 'shape') {
      vector.enter(placing.shape, {x,y})
    } else if (placing.kind === 'frame') {
      finishPlacement(insertFrame({x,y},{x,y}))
    } else if (placing.kind === 'line') {
      const half = Math.min(80, innerWidth / 4)
      finishPlacement(insertLine(placing, {x:x - half, y}, {x:x + half, y}))
    } else finishPlacement(insertEdit(placing, placement(placing, x, y)))
  }

  function sync(force = false) {
    if (inline || gestures.length) return
    const current = selection.map(node => selector(node))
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
      if (pending.length && state.edits.some(e => e.target.selector === pending[0].selector)) {
        selection = pending.map(target => draft.find(target)).filter((node): node is Editable => !!node)
        pending = []
        if (state.editing) {
          report()
          if (editNewText && selection[0] instanceof HTMLParagraphElement) editCopy(selection[0])
        }
      } else if (selection.length) {
        // Clones are rebuilt from their source on each replay.
        selection = selection.map((node,i) => !node.isConnected && current[i].startsWith('#visual-edit-')
          ? document.querySelector<Editable>(current[i]) ?? node : node)
        report()
      }
      layers.update(!!state.showLayers)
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
    pending = []
    page = next
    resetPaths()
    layers.load()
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
    } else if (message.type === 'request-colors' && state.editing) {
      post({type:'theme-colors', colors:themeColors(selection.at(-1))})
    } else if (message.type === 'request-fonts' && state.editing) {
      post({type:'fonts', id:message.id, ...fontInfo(selection)})
    } else if (message.type === 'font-sample' && state.editing) {
      fontSample(message).then(image => post({type:'font-sample', id:message.id, image}))
    } else if (message.type === 'font-assets') {
      Promise.allSettled(message.files.map(draft.fonts.add)).then(results => {
        if (results.some(result => result.status === 'rejected')) warn('A project font could not be loaded.')
        if (selection.length) report()
        draw()
      })
    } else if (message.type === 'preview-font-size' && state.editing) {
      draft.previewFontSize(selection,message.size)
      draw()
    } else if (message.type === 'draw-text-path') {
      lettering.cancel()
      if (!message.active || !state.editing) return
      inline?.finish(false)
      endGesture(true)
      const node = selection[0]
      if (selection.length !== 1 || !canCurveText(node)) return warn('Select one text block first.')
      lettering.start(node)
      post({type:'drawing-text-path',active:true})
      draw()
    } else if (message.type === 'command') {
      lettering.cancel()
      command(message.action)
    } else if (message.type === 'arrow') {
      moveSelection(message)
    } else if (message.type === 'layer-action' && state.editing) {
      layers.action(message)
    } else if (message.type === 'place' && state.editing) {
      lettering.cancel()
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
      lettering.cancel()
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
      const treeChanged = state.showLayers !== message.showLayers
      // Keep only steps newer than the editor's acknowledgement. Undo can
      // remove an acknowledged move from the draft before we see it.
      if (!message.editing) pendingArrows.length = 0
      const through = pendingArrows.findIndex(edit => edit.id === message.lastArrow)
      if (through >= 0) pendingArrows.splice(0, through + 1)
      state = pendingArrows.length ? {...message, edits:[...message.edits, ...pendingArrows]} : message
      ui.host.style.setProperty('display', state.editing ? 'block' : 'none', 'important')
      sync()
      if (treeChanged) layers.update(!!state.showLayers)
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

  function editCopy(node: Editable, point?: MouseEvent) {
    if (isLine(node)) return
    // Edit the live inline runs on a straight baseline. The next sync puts
    // them back on the curve even when the user cancels.
    removeTextPath(node)
    inline = startText(node,ui.host,result => {
      inline = undefined
      if (result) commit(result.target,result.change)
      post({ type: 'typing', active: false })
      sync()
    },point)
    if (!inline) {
      sync()
      return warn('Select a text block to edit copy, or leave an AI note.')
    }
    draw()
    post({ type: 'typing', active: true })
  }

  function endGesture(cancel: boolean) {
    if (marquee) {
      selection = marquee.initial
      marquee = undefined
      draw()
    }
    tools.clear()
    if (!gestures.length) return
    const changes = gestures.flatMap(gesture => gesture.finish() ?? [])
    gestures = []
    if (duplicate) {
      const {original,undo,dx,dy} = duplicate
      duplicate = undefined
      while (undo.length) undo.pop()!()
      selection = original
      if (!cancel && changes.length) create(original.map(node => duplicateEdit(node,dx,dy)))
    } else if (!cancel && changes.length) commitMany(changes)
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
    return inline && (event.composedPath().includes(inline.bar) ||
      event.target instanceof Node && inline.editor.contains(event.target))
  }
  function block(event: Event) {
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  function editable(event: Event) {
    const el = event.target
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || el === document.body ||
        el === document.documentElement || el === ui.host) return null
    const owner = el.closest('[data-visual-text-path]') ?? el.closest('[data-visual-link]') ?? el.closest('[data-visual-run]')
    const item = owner?.parentElement || el instanceof SVGElement && el.ownerSVGElement || el
    const group = item.closest<HTMLElement>('[data-visual-group]')
    const node = group && !(event instanceof MouseEvent && (event.metaKey || event.ctrlKey)) ? group : item
    return layers.locked(node) ? null : node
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
    post({ type: 'contextmenu', ...selectionInfo(selection.at(-1)!), x, y })
  }

  window.addEventListener('contextmenu', event => {
    if (!state.editing || insideEditor(event)) return
    checkPage()
    if (placing || lettering.active) {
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
    if (lettering.active) {
      block(event)
      return lettering.down(event)
    }
    if (placing) {
      block(event)
      window.focus()
      if (placing.kind === 'shape' && vector.down(placing.shape, event, state.scale)) return
      if (placing.kind === 'line' || placing.kind === 'frame' || placing.kind === 'shape') {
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
    // A click on empty container space selects the container. Dragging there
    // starts a marquee. The selected container and its label remain draggable.
    if (!fromOverlay && event.pointerType !== 'touch' && (!node ||
        (!state.free && !event.altKey && canContain(node) && node.childElementCount &&
          !node.hasAttribute('data-visual-group') && textPathOf(node)?.type !== 'circle' && !selection.includes(node)))) {
      marquee = {start:event, node:node ?? null, initial:selection, moved:false}
      hovered = null
      window.focus()
      ui.host.setPointerCapture(event.pointerId)
      return
    }
    if (!fromOverlay && event.shiftKey) {
      if (node) toggle(node)
      return
    }
    // A drag from any member moves the group. A click selects just that item.
    clickOnly = !fromOverlay && node && selection.length > 1 && event.pointerType !== 'touch' &&
      selection.some(item => item.contains(node)) ? node : null
    if (node && (isLine(node) || ui.editingPath(node)) && !clickOnly && selection.length <= 1) {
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
    if (!node || (event.pointerType === 'touch' && !handle && textPathOf(node)?.type !== 'circle')) {
      report()
      return
    }
    if (handle && handle.startsWith('text-path-') && textPathOf(node)) {
      gestures = [ui.beginTextPath(node,inspect(node),handle,event)]
    } else if (handle === 'star-angle' && shapeOf(node)?.type === 'star') {
      gestures = [beginStarAngle(node, inspect(node), event)]
    } else if (handle && ui.editingPath(node) && /^(point|control)-/.test(handle)) {
      gestures = [beginShapePoint(node, inspect(node), handle, event)]
    } else if (handle && handle.startsWith('repeat-') && shapeOf(node)?.repeat) {
      gestures = [ui.beginRepeat(node,inspect(node),handle,event)]
    } else if (handle && handle.startsWith('spacing-')) {
      gestures = [space.begin(node,handle,event)]
    } else {
      if (event.altKey && (!handle || handle === 'move')) {
        if (!canDuplicate()) return report()
        const undo: (() => void)[] = []
        duplicate = {original:selection, undo, start:event, dx:0, dy:0}
        selection = selection.map(item => draft.dragCopy(item,undo))
      }
      tools.startDrag(selection,handle || 'move',event,state.scale)
      gestures = selection.map(item => beginGesture(item, inspect(item), handle || 'move', event, ui.guide))
    }
    const capture = handle ? event.composedPath()[0] as HTMLElement : node
    capture.setPointerCapture(event.pointerId)
  }, true)

  window.addEventListener('pointermove', event => {
    if (!state.editing || inline) return
    if (lettering.active) {
      block(event)
      return lettering.move(event)
    }
    if (placing) {
      if (placing.kind === 'shape') {
        block(event)
        vector.move(placing.shape, event, drawing?.start, state.scale)
      } else if (placing.kind === 'line' || placing.kind === 'frame') {
        block(event)
        if (drawing?.id === event.pointerId) {
          const {x,y} = drawing.start
          if (placing.kind === 'line') ui.stroke(drawing.start, snapEnd(drawing.start, event, event.shiftKey))
          else ui.ghost({x:Math.min(x,event.clientX),y:Math.min(y,event.clientY),
            width:Math.abs(x-event.clientX),height:Math.abs(y-event.clientY)})
        }
      } else ui.ghost(placement(placing, event.clientX, event.clientY).box)
      return
    } else if (marquee?.start.pointerId === event.pointerId) {
      block(event)
      const {start, initial} = marquee
      if (!marquee.moved && Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY) < 4) return
      if (!marquee.moved) tools.startMarquee(start)
      marquee.moved = true
      const hits = tools.marquee(event)
      selection = start.shiftKey ? [...initial.filter(n => !hits.some(h => h.contains(n) || n.contains(h))), ...hits] : hits
    } else if (gestures.length) {
      const free = !!duplicate || state.free || gestures.length > 1
      const delta = tools.snap(event, free)
      if (duplicate) {
        duplicate.dx = delta?.x ?? event.clientX - duplicate.start.clientX
        duplicate.dy = delta?.y ?? event.clientY - duplicate.start.clientY
      }
      for (const gesture of gestures) gesture.move(event, free, delta)
      block(event)
    } else if (event.target !== ui.host) {
      hovered = editable(event)
      tools.measure(selection,event.altKey ? hovered : null,state.scale)
    }
    draw()
  }, true)
  window.addEventListener('pointerout', event => {
    if (event.relatedTarget == null) {
      ui.ghost()
      tools.measure(selection,null)
      hovered = null
      draw()
    }
  }, true)
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, event => {
      if (lettering.active) {
        block(event)
        return type === 'pointercancel' ? lettering.cancel() : lettering.up(event)
      }
      if (marquee?.start.pointerId === event.pointerId) {
        block(event)
        if (type === 'pointercancel') return endGesture(true)
        const {moved,node,start} = marquee
        marquee = undefined
        tools.clear()
        if (moved) {
          state = {...state,device:'adaptive',scope:'instance'}
          report()
          draw()
        } else if (start.shiftKey) {
          if (node) toggle(node)
        } else choose(node)
        return
      }
      if (drawing?.id === event.pointerId && (placing?.kind === 'line' || placing?.kind === 'frame' || placing?.kind === 'shape')) {
        block(event)
        if (type === 'pointercancel') return cancelPlacement()
        const {start} = drawing
        if (placing.kind === 'shape') {
          drawing = undefined
          return vector.up(placing.shape, event, start, state.scale)
        }
        if (placing.kind === 'frame') return finishPlacement(insertFrame(start,{x:event.clientX,y:event.clientY}))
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
        if (shapeOf(selected)) {
          if (!ui.editingPath(selected)) {
            ui.editPath(selected)
            draw()
          } else {
            const split = addShapePoint(selected, event)
            if (split) {
              ui.focusPoint(split.index)
              commit(inspect(selected), split.change)
            }
          }
        } else if (isLine(selected)) {
          const split = addPoint(selected, event)
          if (split) {
            ui.focusPoint(split.index)
            commit(inspect(selected), split.change)
          }
        } else editCopy(selected,event)
      }
    }, true)
  }

  window.addEventListener('keyup', event => {
    if (event.key === 'Alt') tools.measure(selection,null)
  }, true)
  window.addEventListener('keydown', event => {
    if (!state.editing || event.isComposing) return
    if (lettering.active) {
      block(event)
      if (event.key === 'Escape') lettering.cancel()
      return
    }
    if (placing && (event.key === 'Escape' || event.key === 'Enter')) {
      block(event)
      if (event.key === 'Escape') cancelPlacement()
      else placeAt(innerWidth / 2, innerHeight / 2)
      return
    }
    if (inline) {
      if (event.composedPath().includes(inline.bar)) return
      event.stopImmediatePropagation()
      inline.keydown(event)
      return
    }
    const selected = selection.at(-1)
    const shortcut = canvasShortcut(event)
    const arrow = arrowShortcut(event)
    if (event.key === 'Alt') tools.measure(selection,hovered,state.scale)
    if (shortcut && (selected || shortcut === 'frame') && !placing) {
      block(event)
      if (shortcut === 'frame') post({type:'frame-tool'})
      else command(shortcut)
    } else if (selected && isDeleteShortcut(event)) {
      block(event)
      deleteSelection()
    } else if (selected && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      block(event)
      const box = selected.getBoundingClientRect()
      openMenu(selected, box.left + box.width / 2, box.top + box.height / 2)
    } else if (event.key === 'Escape') {
      block(event)
      endGesture(true)
      if (selected && ui.editingPath(selected)) {
        ui.editPath()
        return draw()
      }
      choose(null)
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      block(event)
      post({ type: event.shiftKey ? 'redo' : 'undo' })
    } else if (selected && event.key === 'Enter') {
      block(event)
      if (selection.length === 1 && shapeOf(selected)) {
        ui.editPath(ui.editingPath(selected) ? undefined : selected)
        draw()
      } else if (selection.length === 1) editCopy(selected)
    } else if (selected && arrow) {
      block(event)
      moveSelection(arrow)
    }
  }, true)

  window.addEventListener('scroll', draw, true)
  document.fonts.addEventListener('loadingdone', () => {
    if (state.edits.some(edit => edit.change.kind === 'text-path')) sync()
  })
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
    if (domChanged && !inline && !gestures.length && !marquee) {
      domChanged = false
      if (state.edits.length && draft.isStale()) sync(true)
      else if (state.showLayers) layers.update(true)
    }
    if (selection.length || hovered || state.edits.length) draw()
  }, 250)
  post({ type: 'ready', route: page })
}
