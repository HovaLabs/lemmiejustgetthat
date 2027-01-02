import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Theme} from '@astryxdesign/core/theme'
import {Button} from '@astryxdesign/core/Button'
import {ContextMenu} from '@astryxdesign/core/ContextMenu'
import {IconButton} from '@astryxdesign/core/IconButton'
import {HStack, VStack} from '@astryxdesign/core/Layout'
import {
  ArrowUpRight, BringToFront, CheckCheck, Eye, History as HistoryIcon, ImagePlus, ImageUp, SendToBack, Type,
  Copy, Frame, Group, Layers as LayersIcon, LayoutGrid, Ungroup, ListRestart, LoaderCircle, Monitor, MousePointer2, MousePointerClick, Move, PanelRight, Redo2, RotateCw,
  Slash, Smartphone, Sparkles, Tablet, Undo2, X, type LucideIcon,
} from 'lucide-react'
import type {CanvasCommand, ColorBindings, LayerNode, Change, Device, Edit, FromBridge, InsertContent, Scope, Target, ThemeColor, ToBridge} from '../../protocol'
import {breakpoint} from '../../resize'
import {arrowShortcut, canvasShortcut, isDeleteShortcut} from '../../shortcuts'
import type {Session, Status, Update} from '../../session'
import brandIcon from '../../../brand/lemmie.svg'
import brandLogo from '../../../brand/lemmie-just-get-that.svg'
import {Field, History, Inspector, MultiInspector, Note} from './Inspector'
import {Layers} from './Layers'
import {ShapeMenu} from './Shapes'
import {RequestColors, ThemeColors} from './ThemeColors'
import {createFontBridge, FontContext, fontChange, type FontChoice} from './fonts'
import {imageTypes, readImage} from './images'
import {request, useSession, withoutEdits} from './session'
import {lemmieTheme} from './themes/lemmie/lemmie'

const devices = {
  desktop: {icon:Monitor, label:'Desktop', width:1440},
  tablet: {icon:Tablet, label:'Tablet', width:768},
  mobile: {icon:Smartphone, label:'Mobile', width:390},
}
const minWidth = 240
const maxWidth = 3840
type DraftAction = 'apply' | 'undoAll'
const browserWidth = () => Math.max(minWidth, Math.min(maxWidth, window.innerWidth))
const sitePath = (url: string) => {
  const {pathname, search, hash} = new URL(url)
  return pathname + search + hash
}

function Tool({label, icon: Icon, click, selected, disabled, showLabel}: {
  label: string, icon: LucideIcon, click: () => void, selected?: boolean, disabled?: boolean, showLabel?: boolean
}) {
  return <button className="tool" aria-label={label} title={label} aria-pressed={selected} onClick={click} disabled={disabled}>
    <Icon size={17} aria-hidden="true"/>{showLabel && <b>{label}</b>}
  </button>
}

const progress: Partial<Record<Status, string>> = {
  sending: 'Sending…',
  queued: 'Sent to AI',
  applying: 'Applying…',
  verifying: 'Checking…',
}

function Handoff({state, reopen}: {state: Update, reopen: () => void}) {
  if (state.status !== 'pending' && state.status !== 'failed') return null
  if (state.status === 'pending' && state.direct && !state.message) return null
  const message = state.message || (state.status === 'failed' ? 'Your agent needs your attention.' :
    'No agent connected. Open Visual Edit from your coding agent to receive these saved changes.')
  return <section className="handoff" role="status">
    <p>{message}</p>
    <Button label="Return to editing" variant="ghost" size="sm" onClick={reopen}/>
  </section>
}

function groupSize(stack: Edit[]) {
  const group = stack.at(-1)?.group
  let size = 1
  while (group && stack.at(-size - 1)?.group === group) size++
  return size
}

function Editor({session}: {session: Session}) {
  const [notice, setNotice] = useState('')
  const notify = useCallback((message: string) => setNotice(message), [])
  const {state, draft, edits, locked, busy, saving, unsaved, online, version, update, submit, latest} = useSession(session, notify)
  const frame = useRef<HTMLIFrameElement>(null)
  const stage = useRef<HTMLElement>(null)
  const [area, setArea] = useState({width: window.innerWidth, height: window.innerHeight})
  const [width, setWidth] = useState(browserWidth)
  const [full, setFull] = useState(false)
  const [edit, setEdit] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [drawingTextPath, setDrawingTextPath] = useState(false)
  const [free, setFree] = useState(false)
  const [placement, setPlacing] = useState<InsertContent | null>(null)
  const placing = placement?.kind
  const drawing = placement?.kind === 'shape' ? placement.shape.type : undefined
  const fileRequest = useRef(0)
  const newlyPlaced = useRef('')
  const [panel, setPanel] = useState<'history' | 'inspector' | null>(null)
  const [showLayers, setShowLayers] = useState(false)
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width:65rem)').matches)
  const [layers, setLayers] = useState<LayerNode[]>([])
  const [colors, setColors] = useState<ThemeColor[]>([])
  const [bindings, setBindings] = useState<ColorBindings>({})
  const [targets, setTargets] = useState<Target[]>([])
  const target = targets.at(-1)
  const multi = targets.length > 1
  const [scope, setScope] = useState<Scope>('instance')
  const [deviceOnly, setDeviceOnly] = useState(false)
  const activeDevice = breakpoint(width)
  const device: Device = deviceOnly ? activeDevice : 'adaptive'
  const [route, setRoute] = useState(sitePath(session.previewUrl))
  const [connected, setConnected] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [typing, setTyping] = useState(false)
  const [lastArrow, setLastArrow] = useState<string>()
  const [fieldDirty, setFieldDirty] = useState(false)
  const flush = useRef<{timer: number; action: DraftAction} | null>(null)
  const [src, setSrc] = useState(session.previewUrl)
  const pendingFocus = useRef<Target | null>(null)
  const origin = new URL(session.previewUrl).origin
  const scale = full ? 1 : Math.min(1, area.width / width)
  const height = Math.max(180, Math.floor(area.height / scale))
  const editing = edit && !locked
  const post = useCallback((message: ToBridge) => frame.current?.contentWindow?.postMessage(message, origin), [origin])
  const requestColors = useCallback(() => post({type:'request-colors'}),[post])
  const previewFontSize = useCallback((size:number|null) => {
    setFieldDirty(size !== null)
    post({type:'preview-font-size',size})
  },[post])
  const fonts = useMemo(() => createFontBridge(post, notify), [post, notify])
  useEffect(() => { if (connected) fonts.replay(edits,route) }, [fonts,connected,edits,route])
  const sync = useCallback(() => post({type:'sync', edits, editing, scope, free, device, scale, lastArrow, showLayers:showLayers && editing}),
    [post, edits, editing, scope, free, device, scale, lastArrow, showLayers])
  const command = (action:CanvasCommand) => post({type:'command', action})
  const drawTextPath = () => post({type:'draw-text-path',active:!drawingTextPath})
  const toggleFrame = () => place(placing === 'frame' ? null : {kind:'frame',height:160})
  const showPanel = edit && !locked && !(compact && showLayers) && panel
  function togglePanel(name:'history'|'inspector') {
    if (compact) setShowLayers(false)
    setPanel(showPanel === name ? null : name)
  }
  const chooseWidth = (w: number) => {
    setWidth(w)
    setFull(false)
  }
  function setDevice(value: Device) {
    setDeviceOnly(value !== 'adaptive')
    if (value !== 'adaptive' && activeDevice !== value) chooseWidth(devices[value].width)
  }
  function add(...actions: Edit[]) {
    const edits = latest.current.edits
    if (!actions.length || actions.some(action => edits.some(edit => edit.id === action.id))) return
    if (actions.length > 1) {
      const group = crypto.randomUUID()
      actions = actions.map(edit => ({...edit, group}))
    }
    update({edits: [...edits, ...actions], redo: []})
  }
  function place(content: InsertContent | null) {
    fileRequest.current++
    setPlacing(content)
    if (content) {
      setFree(false)
      setPanel(null)
    }
    post({type:'place', content})
  }
  function chooseImage(action: 'insert' | 'replace') {
    if (placing) place(null)
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = imageTypes
    const request = ++fileRequest.current
    input.onchange = async () => {
      const image = await readImage(input.files?.[0], notify)
      if (!image || request !== fileRequest.current) return
      if (action === 'insert') place(image)
      else commit({kind:'image', src:image.src, name:image.name})
    }
    input.click()
  }
  const replaceImage = () => chooseImage('replace')
  function removeEdit(id: string) {
    const {edits} = latest.current
    update({edits: withoutEdits(edits, e => e.id === id), redo: []})
  }
  function commit(change: Change) {
    add(...targets.map(target => ({id: crypto.randomUUID(), target, viewport: {width, height}, scope, device, change})))
  }
  function chooseFont(choice:FontChoice) {
    add(...targets.flatMap(target => {
      const change = fontChange(choice,target,edits,activeDevice)
      return change ? [{id:crypto.randomUUID(), target, viewport:{width,height}, scope, device, change}] : []
    }))
  }
  function pageNote(text: string) {
    add({
      id: crypto.randomUUID(), viewport: {width, height}, scope: 'page', device: 'adaptive',
      target: {tag:'body', selector:'body', text:'', route, canEditText:false, attributes:{}, styles:{},
        box: {x:0, y:0, width, height}},
      change: {kind:'note', text},
    })
    notify('Page note added to changes.')
  }
  const retry = state.status === 'pending' && state.direct && !busy
  const activity = progress[state.status]
  function finishAction(action: DraftAction) {
    const {edits, redo} = latest.current
    if (!edits.length) return
    if (action === 'apply') return void submit('apply')
    // Keep earlier undos beneath this group in the existing redo stack.
    update({edits:[], redo:[...redo, ...edits.toReversed()], redoBatchSize:edits.length})
  }
  function runAction(action: DraftAction) {
    if (action === 'apply' && retry) return void submit('retry')
    if (flush.current !== null || locked) return
    if (placing || action === 'undoAll') place(null)
    if (!connected) return finishAction(action)
    // A click outside the frame may blur a live inline editor. Wait for the
    // matching message, which follows all edits from that frame in FIFO order.
    const timer = window.setTimeout(() => {
      flush.current = null
      notify('The page did not respond. Check the preview and try again.')
    }, 3000)
    flush.current = {timer, action}
    post({type:'flush'})
  }
  function undo() {
    const {edits, redo} = latest.current
    const size = groupSize(edits)
    if (edits.length) update({edits: edits.slice(0, -size), redo: [...redo, ...edits.slice(-size).reverse()]})
  }
  function redo() {
    const {edits, redo, redoBatchSize = groupSize(redo)} = latest.current
    if (redo.length) update({
      edits: [...edits, ...redo.slice(-redoBatchSize).reverse()],
      redo: redo.slice(0, -redoBatchSize)
    })
  }
  function visit(edit: Edit) {
    chooseWidth(edit.viewport.width)
    if (edit.target.selector === 'body') {
      if (route !== edit.target.route) navigate(edit.target.route)
      post({type:'deselect'})
    } else if (route === edit.target.route) post({type:'select', target: edit.target})
    else if (edit.target.route.startsWith('/')) {
      pendingFocus.current = edit.target
      navigate(edit.target.route)
    }
    setPanel('inspector')
  }
  function navigate(path: string) {
    place(null)
    const url = origin + path
    if (url === src) frame.current?.setAttribute('src', url)
    setSrc(url)
    setTargets([])
    setConnected(false)
    setBlocked(false)
  }
  useEffect(() => {
    // Only a horizontal window resize supersedes a manual preview width.
    // Opening Properties or the mobile keyboard should just change the fit.
    let previous = window.innerWidth
    function resize() {
      if (window.innerWidth === previous) return
      previous = window.innerWidth
      setCompact(window.matchMedia('(max-width:65rem)').matches)
      setWidth(browserWidth())
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  useEffect(() => {
    const obs = new ResizeObserver(([entry]) => setArea({
      width: Math.max(1, Math.floor(entry.contentRect.width)),
      height: Math.max(1, Math.floor(entry.contentRect.height)),
    }))
    obs.observe(stage.current!)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    if (version) {
      setPanel(null)
      navigate(route)
    }
  }, [version])
  useEffect(() => {
    if (connected) return
    const timeout = window.setTimeout(() => setBlocked(true), 6500)
    const ping = window.setInterval(() => post({type:'ping'}), 400)
    return () => { clearTimeout(timeout); clearInterval(ping) }
  }, [connected, post])
  useEffect(sync, [sync])
  useEffect(() => {
    fileRequest.current++
    setPlacing(null)
  }, [editing, connected, route])
  useEffect(() => {
    function receive({source, origin: sender, data}: MessageEvent<FromBridge>) {
      if (source !== frame.current?.contentWindow || sender !== origin || !data) return
      switch (data.type) {
        case 'fonts':
        case 'font-sample': fonts.receive(data); break
        case 'theme-colors': setColors(data.colors); break
        case 'layers': setLayers(data.layers); break
        case 'frame-tool': if (editing) toggleFrame(); break
        case 'ready':
          fonts.ready()
          fonts.replay(edits,data.route)
          setConnected(true)
          setBlocked(false)
          setRoute(data.route)
          sync()
          if (pendingFocus.current) {
            post({type:'select', target:pendingFocus.current})
            pendingFocus.current = null
          }
          break
        case 'contextmenu':
        case 'selection': {
          if (data.type === 'contextmenu') {
            if (!editing || !frame.current) break
            // Events don't bubble across the preview boundary. Open the menu
            // in the editor so it stays readable even at a small canvas scale.
            const iframe = frame.current
            const rect = iframe.getBoundingClientRect()
            iframe.dispatchEvent(new MouseEvent('contextmenu', {
              bubbles: true, cancelable: true, button: 2,
              clientX: rect.left + data.x * rect.width / iframe.offsetWidth,
              clientY: rect.top + data.y * rect.height / iframe.offsetHeight,
            }))
          }
          const next = data.target ? [...(data.others ?? []), data.target] : []
          if (next.length !== targets.length || next.some((item, i) =>
            item.selector !== targets[i].selector || item.route !== targets[i].route)) {
            if (data.type === 'selection' && data.target) {
              // Keep the phone keyboard and the new item visible together.
              const justAdded = newlyPlaced.current === data.target.selector
              if (!justAdded || !window.matchMedia('(max-width: 47rem)').matches) setPanel('inspector')
              newlyPlaced.current = ''
            }
            setScope('instance')
            setDeviceOnly(false)
          }
          setBindings(data.bindings ?? {})
          setTargets(next)
          break
        }
        case 'cancel-place': setPlacing(null); break
        case 'drawing-text-path': setDrawingTextPath(data.active); break
        // A blur generated by switching to Preview can arrive after the mode
        // changes. The bridge has already committed that edit.
        case 'edit':
          if (data.edit.change.kind === 'insert') {
            newlyPlaced.current = data.edit.target.selector
            setPlacing(null)
          }
          if (!locked) add(data.edit)
          break
        case 'edits':
          if (data.fromArrow) setLastArrow(data.edits.at(-1)?.id)
          if (!locked) add(...data.edits)
          break
        case 'typing': setTyping(data.active); break
        case 'flushed':
          if (flush.current !== null) {
            const {timer, action} = flush.current
            clearTimeout(timer)
            flush.current = null
            finishAction(action)
          }
          break
        case 'undo': undo(); break
        case 'redo': redo(); break
        case 'warning': notify(data.message); break
      }
    }
    function shortcut(e: KeyboardEvent) {
      if (menuOpen || e.defaultPrevented) return
      if (drawingTextPath) {
        if (e.key === 'Escape') drawTextPath()
        return
      }
      if (editing && target && !typing && !placing && isDeleteShortcut(e)) {
        e.preventDefault()
        post({type:'delete'})
        return
      }
      if ((e.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]')) return
      // Preserve arrow navigation in the layer tree, menus and form controls.
      const arrow = arrowShortcut(e)
      if (arrow && editing && target && !typing && !placing && (e.target === document.body ||
          (e.target instanceof HTMLButtonElement && e.target.matches('.toolbar button, .palette button')))) {
        e.preventDefault()
        post(arrow)
        return
      }
      const shortcut = canvasShortcut(e)
      if (shortcut && editing && !typing && !placing && (target || shortcut === 'frame')) {
        e.preventDefault()
        if (shortcut === 'frame') toggleFrame()
        else command(shortcut)
        return
      }
      if (e.key === 'Escape') {
        place(null)
        if (multi) post({type:'deselect'})
        setPanel(null)
      }
      if (placing && e.key === 'Enter' && (e.target === document.body ||
        (e.target as HTMLElement)?.matches('.palette [aria-pressed=true]'))) {
        e.preventDefault()
        post({type:'place-center'})
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('message', receive)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('keydown', shortcut)
    }
  })

  const count = edits.length
  const hasChanges = count > 0 || typing || fieldDirty
  const cleanUrl = new URL(session.targetUrl).origin + route
  return <section className="studio">
    <header className="toolbar">
      <picture className="brand">
        <source media="(max-width: 27rem)" srcSet={brandIcon}/>
        <img src={brandLogo} alt="Lemmie Just Get That"/>
      </picture>
      <nav className="toggle mode" aria-label="Mode">
        <Tool label="Edit" icon={MousePointer2} showLabel selected={edit} click={() => setEdit(true)}/>
        <Tool label="Preview" icon={Eye} showLabel selected={!edit} click={() => setEdit(false)}/>
      </nav>
      <HStack gap={1} hAlign="end" vAlign="center" className="actions">
        <Tool label="Undo" icon={Undo2} click={undo} disabled={!draft.edits.length || locked}/>
        <Tool label="Redo" icon={Redo2} click={redo} disabled={!draft.redo.length || locked}/>
        <Tool label="Undo all changes" icon={ListRestart} showLabel click={() => runAction('undoAll')} disabled={!hasChanges || locked}/>
        <Tool label="Changes" icon={HistoryIcon} selected={showPanel === 'history'}
          click={() => { setEdit(true); togglePanel('history') }} disabled={locked}/>
        <button className="apply" onClick={() => runAction('apply')} aria-live="polite"
          disabled={!hasChanges || (locked && !retry) || !online}>
          {activity ? <>{state.status === 'queued' ? <CheckCheck size={15}/> : <LoaderCircle className="spin" size={15}/>} {activity}</>
            : <><Sparkles size={15}/> Apply to AI {count > 0 && <b>{count}</b>}</>}
        </button>
      </HStack>
    </header>
    <section className="workbench">
      {editing && showLayers && <Layers {...{layers,targets,post}} close={() => setShowLayers(false)}/>}
      <section className="canvas">
        <header className="framebar">
          {placing || drawingTextPath ? <HStack gap={1} vAlign="center" className="placing">
            <strong role="status">{drawingTextPath ? 'Draw a text path' : drawing === 'path' ? 'Click or drag to add points' :
              drawing ? 'Drag to draw a ' + drawing : placing === 'line' ? 'Drag to draw a line' : placing === 'frame' ? 'Drag to draw a frame' : 'Click to place ' + placing}</strong>
            <Tool label="Cancel placement" icon={X} click={() => drawingTextPath ? drawTextPath() : place(null)}/>
          </HStack> : <HStack gap={1} vAlign="center" className="address">
            <Tool label="Refresh page" icon={RotateCw} click={() => navigate(route)}/>
            <a title={cleanUrl} href={cleanUrl} target="_blank" rel="noreferrer">
              <b>{new URL(session.targetUrl).host + route}</b><ArrowUpRight size={13}/>
            </a>
          </HStack>}
          <HStack gap={2} className="device" vAlign="center">
            <nav className="toggle" aria-label="Viewport">
              {Object.entries(devices).map(([key,preset]) => <Tool key={key} {...preset}
                selected={activeDevice === key} click={() => chooseWidth(preset.width)}/>)}
            </nav>
            <Field label="Viewport width" value={String(width)} save={v => chooseWidth(Math.round(+v))}
              type="number" min={minWidth} max={maxWidth} className="width"/>
            <small>px</small>
          </HStack>
          <HStack gap={2} vAlign="center" hAlign="end" className="view">
            {retry && !state.message && <Button label="Return to editing" variant="ghost" size="sm" onClick={() => submit('reopen')}/>}
            <small className="save" role="status">
              {online && !unsaved && !saving && <CheckCheck size={13}/>}
              {!online ? 'Disconnected' : unsaved ? 'Unsaved changes' : saving ? 'Saving…' : 'Saved locally'}
            </small>
            <button className="scale" aria-label={full ? 'Fit to window' : 'Zoom to 100%'} title={full ? 'Fit to window' : 'Zoom to 100%'}
              onClick={() => setFull(!full)}>{Math.round(scale * 100)}%<span> · {full ? 'Actual' : 'Fit'}</span></button>
          </HStack>
        </header>
        <section ref={stage} className="stage">
          <section className="artboard" style={{width: width * scale, height: height * scale}}>
            <ContextMenu label={!multi && target?.tag === 'img' ? 'Image actions' : 'Layer order'} isDisabled={!editing} onOpenChange={setMenuOpen}
              menuWidth="12rem" items={[
                {label:'Send to front', icon:<BringToFront size={16}/>, onClick:() => commit({kind:'layer',direction:'front'})},
                {label:'Send to back', icon:<SendToBack size={16}/>, onClick:() => commit({kind:'layer',direction:'back'})},
                {label:'Duplicate', icon:<Copy size={16}/>, onClick:() => command('duplicate')},
                ...(multi ? [{label:'Group', icon:<Group size={16}/>, onClick:() => command('group')}] : []),
                ...(target?.structure && !multi && edits.some(e => e.change.kind === 'wrap' && e.target.selector === target.selector)
                  ? [{label:'Ungroup', icon:<Ungroup size={16}/>, onClick:() => command('ungroup')}] : []),
                ...(multi || !target?.shape ? [{label:'Auto layout', icon:<LayoutGrid size={16}/>, onClick:() => command('auto-layout')}] : []),
                ...(!multi && target?.tag === 'img' ? [{label:'Replace image', icon:<ImageUp size={16}/>, onClick:replaceImage}] : []),
              ]}>
              <iframe title="Website preview" src={src} ref={frame}
                onLoad={() => { setConnected(false); setTyping(false); setDrawingTextPath(false); setTargets([]); post({type:'ping'}) }}
                style={{width, height, transform:'scale(' + scale + ')', pointerEvents:menuOpen ? 'none' : undefined}}/>
            </ContextMenu>
          </section>
        </section>
        <footer>
          <small className="hint">{!edit ? 'Interact with your website' :
            drawingTextPath ? 'Drag to draw or click a line or shape · Esc to cancel' :
            drawing === 'path' ? 'Click the first point or press Enter to close · Esc to cancel' :
            drawing === 'rectangle' ? 'Shift for a square · Esc to cancel' :
            placing === 'line' ? 'Shift to snap · Esc to cancel' :
            placing ? 'Enter to center · Esc to cancel' :
            draft.redoBatchSize ? 'All changes undone · Redo to restore them' :
            multi ? 'Shift-click to toggle · Drag to move together' :
            target?.textPath?.type === 'circle' ? 'Drag the diamond to rotate · Drag the dot to resize' :
            target?.textPath ? 'Drag points to reshape · Double-click letters to edit' :
            target?.shape ? 'Double-click to edit points · Drag outside a corner to rotate' :
            target?.structure === 'group' ? 'Drag corners to scale · Drag outside to rotate' :
            target?.isLine ? 'Double-click to add a point · Click a dot to curve' :
            target?.tag === 'img' ? 'Drag edges to resize the frame · Drag corners to scale' :
            target?.isTextBox ? 'Bottom corners scale text · Sides adjust width' :
            free ? 'Drag to position freely' : 'Double-click text to edit · Shift-click to select more'}</small>
          {editing && <nav className="palette" aria-label="Editing tools">
            <Tool label="Layers" icon={LayersIcon} selected={showLayers} click={() => setShowLayers(!showLayers)}/>
            <Tool label="Select" icon={MousePointer2} selected={!free && !placing} click={() => { place(null); setFree(false) }}/>
            <Tool label="Free move" icon={Move} selected={free} click={() => { place(null); setFree(true) }}/>
            <Tool label="Frame" icon={Frame} selected={placing === 'frame'} disabled={!connected} click={toggleFrame}/>
            <Tool label="Add text" icon={Type} showLabel selected={placing === 'text'} disabled={!connected}
              click={() => place(placing === 'text' ? null : {kind:'text', text:'Your text'})}/>
            <Tool label="Add image" icon={ImagePlus} showLabel selected={placing === 'image'} disabled={!connected}
              click={() => { if (placing === 'image') place(null); else chooseImage('insert') }}/>
            <Tool label="Draw line" icon={Slash} showLabel selected={placing === 'line'} disabled={!connected}
              click={() => place(placing === 'line' ? null : {kind:'line', angle:0, thickness:3, color:'#141513'})}/>
            <ShapeMenu active={drawing} disabled={!connected} choose={shape => place({kind:'shape',shape})}
              onOpenChange={setMenuOpen} confirm={() => post({type:'place-center'})}/>
            <Tool label="Properties" icon={PanelRight} selected={showPanel === 'inspector'}
              click={() => togglePanel('inspector')}/>
          </nav>}
          <small className="dimension">{width} × {height}</small>
        </footer>
        {blocked && !locked && <section role="alert" className="disconnected">Editing tools unavailable. Check the local server and the app’s browser security settings.
          <Note label="Add page note" save={pageNote}/>
          <Button label="Retry" size="sm" onClick={() => navigate(route)}/></section>}
        {locked && <Handoff state={state} reopen={() => submit('reopen')}/>}
      </section>
      {showPanel && <FontContext.Provider value={{bridge:fonts,choose:chooseFont}}>
        <RequestColors.Provider value={requestColors}><ThemeColors.Provider value={colors}>
        <aside className={panel === 'history' ? 'changes' : undefined}
        onInput={e => setFieldDirty(!(e.target as HTMLElement).closest('form'))}
        onBlur={() => setFieldDirty(false)}>
        <header>
          <h2>{panel === 'history' ? 'Changes (' + count + ')' : 'Properties'}</h2>
          <IconButton icon={<X size={15}/>} label="Close panel" size="sm" variant="ghost" onClick={() => setPanel(null)}/>
        </header>
        {panel === 'history' ? <History edits={edits} visit={visit}
          remove={removeEdit}
          discard={() => { if (confirm('Discard all draft changes?')) update({edits:[],redo:[]}) }}/>
          : multi ? <MultiInspector key={targets.map(t => t.selector).join('\n')} {...{targets, commit, command, device, setDevice, previewFontSize}}
            deselect={() => post({type:'deselect'})} remove={() => post({type:'delete'})}/>
          : target ? <Inspector key={target.route + target.selector} {...{target, bindings, commit, command, scope, setScope, device, setDevice, drawTextPath, drawingTextPath, previewFontSize}}
            replaceImage={replaceImage} edits={draft.edits} selectParent={() => post({type:'parent'})}
            reset={() => update({edits:withoutEdits(draft.edits, e => e.target.route === target.route &&
              e.target.selector === target.selector && e.change.kind !== 'wrap'), redo:[]})}/>
          : <section className="empty"><MousePointerClick size={24}/><p>Select an element on the page to edit it.</p>
            <Note label="Add page note" save={pageNote}/></section>}
      </aside></ThemeColors.Provider></RequestColors.Provider></FontContext.Provider>}
    </section>
    {notice && <button className="toast" role="status" onClick={() => setNotice('')}>{notice}<X size={14}/></button>}
  </section>
}

function App() {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  useEffect(() => {
    request<Session>('session').then(setSession).catch(err => setError(err.message))
  }, [])
  return <Theme theme={lemmieTheme} mode="light">
    {session ? <Editor session={session}/> :
      <VStack className="empty" gap={3}><p>{error || 'Opening your editor…'}</p>
        {error && <Button label="Reconnect" onClick={() => location.reload()}/>}
      </VStack>}
  </Theme>
}

createRoot(document.getElementById('app')!).render(<App/>)
