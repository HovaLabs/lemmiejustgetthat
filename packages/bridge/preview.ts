import type { Edit, LinePath, Target } from '../protocol'
import { breakpoint } from '../resize'
import { createLayer, isLayer } from './insert'
import { maxLineLength, renderStroke } from './line'
import { rememberOrder, route, textNode } from './target'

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
  const undo: (() => void)[] = []
  const nodes = new Map<string, Editable>()
  const missing = new Set<string>()
  const deleted = new Set<Editable>()
  const lines = new Map<Editable, {drawnAt: number; shape?: LinePath}>()
  let active: Edit[] = []
  let context = ''

  function reset() {
    while (undo.length) undo.pop()!()
    nodes.clear()
    missing.clear()
    deleted.clear()
    lines.clear()
  }

  function fitLines(editing: boolean) {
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
    isDeleted,
    find(target: Target) {
      const node = nodes.get(target.selector) || find(target.selector)
      return node && target.route === route() && matches(node, target) && !isDeleted(node) ? node : null
    },
    isStale() {
      return missing.size > 0 || [...nodes.values()].some(node => !node.isConnected)
    },
    update(edits: Edit[], force = false, editing = true) {
      const page = route()
      const device = breakpoint(innerWidth)
      const relevant = edits.filter(edit => edit.target.route === page)
      // Apply explicit overrides last, including when a later adaptive edit
      // was authored on a different screen size.
      const next = [...relevant.filter(edit => edit.device === 'adaptive'), ...relevant.filter(edit => edit.device === device)]
      if (!force && context === page + ':' + device && active.length === next.length &&
          next.every((edit, i) => active[i].id === edit.id && JSON.stringify(active[i].change) === JSON.stringify(edit.change))) {
        fitLines(editing)
        return
      }
      context = page + ':' + device
      active = next
      // Reuse the draft nodes so the current selection survives a replay.
      const previous = new Map(nodes)
      reset()

      const notes: { node: Element; text: string }[] = []
      for (const { target, change } of next) {
        const original = change.kind === 'insert' ? change.container : target
        const node = find(original.selector)
        if (node && matches(node, original)) nodes.set(original.selector, node)
        if (change.kind === 'move') {
          const anchor = find(change.anchor)
          if (anchor) nodes.set(change.anchor, anchor)
        }
      }
      const editedCopy = new Set<Editable>()
      for (const { target, change, id, viewport } of next) {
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
        } else if (change.kind === 'path' && lines.has(node)) {
          lines.get(node)!.shape = change
        } else if (change.kind === 'style') {
          undo.push(styles(node, change.styles))
        } else if (change.kind === 'layer' && node.parentElement) {
          undo.push(layer(node, change.direction))
        } else if (change.kind === 'image' && node instanceof HTMLImageElement) {
          undo.push(replaceImage(node, change.src))
        } else if (change.kind === 'text') {
          const text = textNode(node)
          if (!text || (text.data !== target.text && !editedCopy.has(node))) {
            missing.add(id)
            continue
          }
          const before = text.data
          text.data = change.text
          editedCopy.add(node)
          undo.push(() => { if (text.data === change.text) text.data = before })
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
          undo.push(() => {
            if (node.parentElement === destination && parent.isConnected) {
              parent.insertBefore(node, nextSibling?.parentNode === parent ? nextSibling : null)
            }
          })
        } else {
          missing.add(id)
        }
      }
      fitLines(editing)
      // Keep framework-owned nodes and their listeners intact. Apply last so
      // an earlier device-specific display override can't undo a deletion.
      for (const node of deleted) undo.push(styles(node, {display:'none'}))
      return { notes: notes.filter(({node}) => !isDeleted(node)), missing: missing.size }
    }
  }
}
