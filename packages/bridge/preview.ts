import type { Edit, LinePath, Target, TextPath } from '../protocol'
import { breakpoint } from '../resize'
import { draftFonts } from './fonts'
import { createLayer, isLayer, isLine } from './insert'
import { copyNode, measureChildren, preserveLayoutSizes, releaseGroup, wrapNodes } from './structure'
import { maxLineLength, renderStroke } from './line'
import { asPath, renderShape, setShapeEditing, shapeOf } from './shape'
import { rememberOrder, route, selector } from './target'
import { directRun, replaceCopy, replayText } from './textRuns'
import { removeTextPath, renderTextPath, staleTextPath } from './textPath'

export type Editable = HTMLElement | SVGElement

export function styles(node: Editable, patch: Record<string, string>) {
  const before = node.getAttribute('style')
  const { style } = node
  const original = Object.keys(patch).map(name => [name, style.getPropertyValue(name), style.getPropertyPriority(name)])
  for (const [key, value] of Object.entries(patch)) {
    if (value) style.setProperty(key, value, 'important')
    else style.removeProperty(key)
  }
  const applied = node.getAttribute('style')
  return () => {
    if (applied === node.getAttribute('style')) {
      if (before === null) node.removeAttribute('style')
      else node.setAttribute('style', before)
    } else {
      // The application changed unrelated styles while the draft was visible.
      for (const [key, value, priority] of original) {
        if (style.getPropertyValue(key) === patch[key]) style.setProperty(key, value, priority)
      }
    }
  }
}

// Recompute on replay so removing an earlier edit or changing viewport can
// never strand a layer behind the parent's background or reorder its content.
function layer(node: Editable, direction: 'front' | 'back') {
  const parent = node.parentElement!
  const item = /flex|grid/.test(getComputedStyle(parent).display)
  const front = direction === 'front'
  let edge = 0
  for (const peer of parent.children) {
    if (peer === node) continue
    const css = getComputedStyle(peer)
    if (css.display === 'none' || (!item && css.position === 'static')) continue
    const z = Number(css.zIndex) || 0
    edge = front ? Math.max(edge, z) : Math.min(edge, z)
  }
  const patch: Record<string, string> = { 'z-index': String(edge + (front ? 1 : -1)) }
  if (!item && getComputedStyle(node).position === 'static') {
    patch.position = 'relative'
    patch.inset = 'auto'
  }
  const undoParent = !front && getComputedStyle(parent).isolation !== 'isolate'
    ? styles(parent, {isolation: 'isolate'}) : undefined
  const undoNode = styles(node, patch)
  return () => {
    undoNode()
    undoParent?.()
  }
}

function replaceImage(image: HTMLImageElement, src: string) {
  const sources = image.parentElement?.localName === 'picture' ? [...image.parentElement.querySelectorAll('source')] : []
  const original = image.getAttribute('src')
  const sets = [image, ...sources].map(node => [node, node.getAttribute('srcset')] as const)
  for (const [node] of sets) node.removeAttribute('srcset')
  image.src = src
  return () => {
    if (image.getAttribute('src') !== src) return
    if (original === null) image.removeAttribute('src')
    else image.setAttribute('src', original)
    for (const [node, set] of sets) {
      if (set !== null && !node.hasAttribute('srcset')) node.setAttribute('srcset', set)
    }
  }
}

function find(path: string) {
  try {
    const node = document.querySelector(path)
    return node instanceof HTMLElement || node instanceof SVGElement ? node : null
  } catch {
    return null
  }
}

function matches(node: Editable, target: Target) {
  if (node.localName !== target.tag) return false
  for (const name of ['id', 'data-testid', 'data-test', 'alt']) {
    if (target.attributes[name] && node.getAttribute(name) !== target.attributes[name]) return false
  }
  return true
}

// Resolve every selector before making any changes. A drag may change all later
// nth-child locations, including those of nodes in subsequent edits.
export function preview() {
  const fonts = draftFonts()
  const undo: (() => void)[] = []
  const nodes = new Map<string, Editable>()
  const missing = new Set<string>()
  const deleted = new Set<Editable>()
  const hidden = new Set<Editable>()
  const lines = new Map<Editable, {drawnAt: number; shape?: LinePath}>()
  const textPaths = new Map<HTMLElement,TextPath>()
  // Keep inspector input separate from the persisted edit list. The next
  // committed edit replaces this temporary style during normal replay.
  let fontPreview: {selection: Editable[]; size: number; restore: (() => void)[]} | undefined
  function clearFontPreview() {
    if (!fontPreview) return
    for (const restore of fontPreview.restore.reverse()) restore()
    fontPreview = undefined
  }
  function applyFontPreview(selection: Editable[], size: number) {
    const restore = selection.map(node => styles(node,{'font-size':size+'px',transition:'none'}))
    fontPreview = {selection, size, restore}
  }
  function inheritPaths(destination: Map<HTMLElement,TextPath>) {
    return (node: Element, copy: Element) => {
      const path = node instanceof HTMLElement && textPaths.get(node)
      if (path && copy instanceof HTMLElement) destination.set(copy,path)
    }
  }
  let active: Edit[] = []
  let context = ''

  function reset() {
    clearFontPreview()
    for (const node of textPaths.keys()) removeTextPath(node)
    textPaths.clear()
    while (undo.length) undo.pop()!()
    nodes.clear()
    missing.clear()
    deleted.clear()
    hidden.clear()
    lines.clear()
  }

  function updateVectors(editing: boolean) {
    // Project after typography and rich copy edits so markup stays editable
    // and no preview children participate in selector resolution or copying.
    for (const [node,path] of textPaths) if (node.isConnected && !isDeleted(node)) renderTextPath(node,path,editing)
    for (const node of nodes.values()) {
      if (shapeOf(node)) setShapeEditing(node, editing)
    }
    for (const [node, {drawnAt, shape}] of lines) {
      node.style.setProperty('max-width', innerWidth < drawnAt ? maxLineLength(node, shape) : 'none', 'important')
      renderStroke(node, shape, editing)
    }
  }

  function isDeleted(node: Element) {
    for (const root of deleted) if (root.contains(node)) return true
    return false
  }

  return {
    reset,
    fonts,
    isDeleted,
    hidden,
    // A resize or font load can refresh the inspector mid-typing. Measure
    // the responsive baseline so the preview never becomes its saved value.
    readSelection<T>(read: () => T) {
      if (!fontPreview) return read()
      const {selection, size} = fontPreview
      clearFontPreview()
      try { return read() }
      finally { applyFontPreview(selection, size) }
    },
    previewFontSize(selection: Editable[], size: number|null) {
      if (size === null && !fontPreview) return
      clearFontPreview()
      if (size !== null && Number.isFinite(size) && size >= 1) applyFontPreview(selection, size)
      // SVG captions mirror the styles of their HTML source runs.
      for (const [node,path] of textPaths) renderTextPath(node,path,true)
    },
    dragCopy(source: Editable, undo: (()=>void)[]) {
      // A DOM clone cannot include the projection's shadow tree. Copy the
      // source while it is straight and restore both curves before paint.
      const originals = [...textPaths].filter(([node]) => source.contains(node))
      const copied = new Map<HTMLElement,TextPath>()
      for (const [node] of originals) removeTextPath(node)
      const copy = copyNode(source,'visual-copy-' + crypto.randomUUID(),0,0,undo,undefined,inheritPaths(copied))
      for (const [node,path] of [...originals,...copied]) renderTextPath(node,path,true)
      return copy
    },
    find(target: Target) {
      const node = nodes.get(target.selector) || find(target.selector)
      return node && target.route === route() && matches(node, target) && !isDeleted(node) ? node : null
    },
    isStale() {
      return missing.size > 0 || [...nodes.values()].some(node => !node.isConnected) ||
        [...textPaths.keys()].some(staleTextPath)
    },
    update(edits: Edit[], force = false, editing = true) {
      if (!editing) clearFontPreview()
      const page = route()
      const device = breakpoint(innerWidth)
      const relevant = edits.filter(edit => edit.target.route === page)
      // Apply explicit overrides last, including when a later adaptive edit
      // was authored on a different screen size.
      const next = [...relevant.filter(edit => edit.device === 'adaptive'), ...relevant.filter(edit => edit.device === device)]
      if (!force && context === page + ':' + device && active.length === next.length &&
          next.every((edit, i) => active[i].id === edit.id && JSON.stringify(active[i].change) === JSON.stringify(edit.change))) {
        updateVectors(editing)
        return
      }
      const resizing = context !== page + ':' + device && !force ? fontPreview : undefined
      context = page + ':' + device
      active = next
      // Reuse the draft nodes so the current selection survives a replay.
      const previous = new Map(nodes)
      reset()
      fonts.sync(next)

      const notes: { node: Element; text: string }[] = []
      function resolve(target: Target) {
        const node = find(target.selector)
        if (node && matches(node, target)) nodes.set(target.selector, node)
      }
      for (const { target, change } of next) {
        if (change.kind === 'wrap') change.members.forEach(resolve)
        else resolve(change.kind === 'insert' ? change.container : change.kind === 'duplicate' ? change.source : target)
        if (change.kind === 'move') {
          const anchor = find(change.anchor)
          if (anchor) nodes.set(change.anchor, anchor)
        }
      }
      const editedCopy = new Set<Editable>()
      const groups = new Map<Element, (() => void)[]>()
      for (const { target, change, id, viewport } of next) {
        if (change.kind === 'duplicate' || change.kind === 'wrap') {
          if (find(target.selector)) { missing.add(id); continue }
          let created: Editable | undefined
          if (change.kind === 'duplicate') {
            const source = nodes.get(change.source.selector)
            if (source?.parentElement && source !== document.body && matches(source, change.source)) {
              created = copyNode(source, 'visual-edit-' + id, change.dx, change.dy, undo,
                node => isDeleted(node) || [...hidden].some(root => root.contains(node)), inheritPaths(textPaths))
              if (isLine(source)) lines.set(created, {...lines.get(source), drawnAt:viewport.width})
              if (created.childElementCount) {
                // Subsequent edits can address a descendant of a deep duplicate.
                for (const child of created.querySelectorAll('*')) {
                  if (child instanceof HTMLElement || child instanceof SVGElement) nodes.set(selector(child), child)
                }
              }
            }
          } else {
            const members = change.members.map(item => nodes.get(item.selector))
            if (members.every((n): n is Editable => !!n && n !== document.body && !!n.parentElement)) {
              const restore: (() => void)[] = []
              created = wrapNodes(members, change, 'visual-edit-' + id, restore, previous.get(target.selector))
              if (created) {
                groups.set(created, restore)
                undo.push(() => { while (restore.length) restore.pop()!() })
              }
            }
          }
          if (!created) { missing.add(id); continue }
          nodes.set(target.selector, created)
          editedCopy.add(created)
          continue
        }
        if (change.kind === 'insert') {
          const container = nodes.get(change.container.selector)
          if (!(container instanceof HTMLElement) || !matches(container, change.container) || find(target.selector)) {
            missing.add(id)
            continue
          }
          const prior = previous.get(target.selector)
          const node = prior && isLayer(prior) ? prior : createLayer(id, change, viewport.height)
          if (getComputedStyle(container).position === 'static') {
            undo.push(styles(container, {position:'relative'}))
          }
          container.append(node)
          if (change.content.kind === 'shape') renderShape(node, change.content.shape, editing)
          if (container.hasAttribute('data-visual-frame') && !isLine(node) && !shapeOf(node)) {
            undo.push(styles(node,{position:'relative',inset:'auto','min-width':'0'}))
          }
          if (change.content.kind === 'line') lines.set(node, {drawnAt:viewport.width})
          nodes.set(target.selector, node)
          editedCopy.add(node)
          undo.push(() => node.remove())
          continue
        }
        const node = nodes.get(target.selector)
        if (!node || !matches(node, target)) {
          missing.add(id)
          continue
        }
        if (change.kind === 'delete' && node !== document.body && document.body.contains(node)) {
          deleted.add(node)
        } else if (change.kind === 'visibility') {
          if (change.hidden) hidden.add(node)
          else hidden.delete(node)
        } else if (change.kind === 'ungroup' && groups.has(node)) {
          const restore = groups.get(node)!
          releaseGroup(node, restore, undo)
          nodes.delete(target.selector)
        } else if (change.kind === 'path' && lines.has(node)) {
          lines.get(node)!.shape = change
        } else if (change.kind === 'text-path' && node instanceof HTMLElement) {
          if (change.path) textPaths.set(node,change.path)
          else textPaths.delete(node)
        } else if (change.kind === 'repeat' && shapeOf(node)) {
          renderShape(node, {...shapeOf(node)!, repeat:change.repeat ?? undefined}, editing)
        } else if ((change.kind === 'shape' || change.kind === 'shape-path') && shapeOf(node)) {
          const current = shapeOf(node)!
          const shape = change.kind === 'shape-path' ? asPath(current,change.points) : {...current,...change.properties}
          renderShape(node, shape, editing)
        } else if (change.kind === 'style') {
          const children = change.styles.display === 'flex' && !/flex|grid/.test(getComputedStyle(node).display)
            ? measureChildren(node) : undefined
          if (node.hasAttribute('data-visual-group') && ['flex','grid'].includes(change.styles.display)) {
            undo.push(styles(node,{'pointer-events':'auto'}))
            node.removeAttribute('data-visual-group')
            node.setAttribute('data-visual-frame', '')
            undo.push(() => { node.removeAttribute('data-visual-frame'); node.setAttribute('data-visual-group','') })
            for (const child of node.children) {
              if (child instanceof HTMLElement || child instanceof SVGElement)
                undo.push(styles(child,{position:'relative',inset:'auto',margin:'0','max-width':'100%'}))
            }
          }
          undo.push(styles(node, change.styles))
          if (children) preserveLayoutSizes(node, children, undo)
        } else if (change.kind === 'layer' && node.parentElement) {
          undo.push(layer(node, change.direction))
        } else if (change.kind === 'image' && node instanceof HTMLImageElement) {
          undo.push(replaceImage(node, change.src))
        } else if (change.kind === 'rich-text') {
          for (const el of [node,...node.querySelectorAll('*')]) rememberOrder(el)
          if (replayText(node,change.runs,undo)) editedCopy.add(node)
          else missing.add(id)
        } else if (change.kind === 'text') {
          const run = directRun(node)
          if (!run || (run.text !== target.text && !editedCopy.has(node))) {
            missing.add(id)
            continue
          }
          const runs = replaceCopy([{before:run.text,text:run.text,ranges:run.ranges}], change.text)
          if (replayText(node,runs,undo,true)) editedCopy.add(node)
          else missing.add(id)
        } else if (change.kind === 'note') {
          notes.push({ node, text: change.text })
        } else if (change.kind === 'move') {
          const anchor = nodes.get(change.anchor)
          const parent = node.parentElement
          const destination = change.position === 'inside' ? anchor : anchor?.parentElement
          if (!anchor || !parent || !destination || node.contains(anchor)) {
            missing.add(id)
            continue
          }
          rememberOrder(parent)
          if (destination !== parent) rememberOrder(destination)
          const nextSibling = node.nextSibling
          const point = change.position === 'inside' ? null : change.position === 'after' ? anchor.nextSibling : anchor
          destination.insertBefore(node, point)
          if (destination !== parent && destination.hasAttribute('data-visual-frame') && !isLine(node) && !shapeOf(node)) {
            undo.push(styles(node,{position:'relative',inset:'auto',margin:'0',translate:'none','max-width':'100%'}))
          }
          undo.push(() => {
            if (node.parentElement === destination && parent.isConnected) {
              parent.insertBefore(node, nextSibling?.parentNode === parent ? nextSibling : null)
            }
          })
        } else {
          missing.add(id)
        }
      }
      updateVectors(editing)
      // Keep framework-owned nodes and their listeners intact. Apply last so
      // an earlier device-specific display override can't undo a deletion.
      for (const node of deleted) undo.push(styles(node, {display:'none'}))
      for (const node of hidden) undo.push(styles(node, {display:'none'}))
      if (resizing) this.previewFontSize(resizing.selection.filter(node => node.isConnected), resizing.size)
      return { notes: notes.filter(({node}) => !isDeleted(node)), missing: missing.size }
    }
  }
}
