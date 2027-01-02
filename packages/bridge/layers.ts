import type { LayerNode } from '../protocol'
import type { Editable } from './preview'
import { isLine } from './insert'
import { shapeOf } from './shape'
import { canContain } from './structure'
import { selector, sourceHint } from './target'

type Metadata = {name?: string; hidden?: boolean; locked?: boolean}
const skip = 'script,style,noscript,link,meta,template,br,wbr,source,track,option,optgroup,datalist,input[type=hidden],[data-visual-spacer],[data-visual-run],[data-visual-link],visual-edit-overlay'
const labels: Record<string, string> = {
  div:'Container', ul:'List', ol:'Ordered list', li:'List item', nav:'Navigation', img:'Image', svg:'Icon',
  p:'Paragraph', a:'Link', em:'Emphasis', strong:'Bold', blockquote:'Quote', hr:'Divider', textarea:'Text area',
}

function label(node: Editable, tag: string, component?: string) {
  const accessible = node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title')
  if (accessible?.trim()) return accessible.trim().slice(0, 90)
  const repeat = shapeOf(node)?.repeat
  if (repeat) return tag[0].toUpperCase() + tag.slice(1) + ' × ' + repeat.count
  if (tag === 'frame' || tag === 'line' || tag === 'group' || shapeOf(node)) return tag[0].toUpperCase() + tag.slice(1)
  // Don't read form values or aggregate text from an entire subtree.
  if (!node.matches('textarea,select,input,iframe,object,canvas')) {
    for (const child of node.childNodes) {
      if (child instanceof HTMLElement && child.hasAttribute('data-visual-run') && child.textContent) return child.textContent.slice(0,90)
      if (child.nodeType !== Node.TEXT_NODE) continue
      const copy = child.nodeValue?.trim().replace(/\s+/g, ' ')
      if (copy) return copy.slice(0, 90)
    }
  }
  if (component && node.hasAttribute('data-component')) return component
  const identity = (!node.id.startsWith('visual-edit-') && node.id) ||
    [...node.classList].find(name => /^[a-z][a-z_-]{1,31}$/i.test(name) && !/^(wrap|flex|grid|block|relative|absolute)$/.test(name))
  if (identity) return (identity[0].toUpperCase() + identity.slice(1)).replace(/[-_]+/g, ' ').slice(0, 90)
  return component || labels[tag] || (/^h[1-6]$/.test(tag) ? 'Heading' : tag[0].toUpperCase() + tag.slice(1))
}

// Keep the hierarchy in document order. Send only labels and stable lookup keys,
// and keep live nodes here in the page for hover and selection.
export function readLayers(isDeleted: (node:Element) => boolean, meta: Map<string, Metadata>) {
  const layers: LayerNode[] = []
  const nodes = new Map<string, Editable>()
  function visit(root: Element, parent?: string, parentSource?: string) {
    for (const node of root.children) {
      if (!(node instanceof HTMLElement || node instanceof SVGElement) || node.matches(skip) ||
          node.hasAttribute('data-visual-text-path') || isDeleted(node)) continue
      const key = selector(node)
      const entry = meta.get(key)
      const tag = isLine(node) ? 'line' : node.hasAttribute('data-visual-frame') ? 'frame'
        : node.hasAttribute('data-visual-group') ? 'group' : shapeOf(node)?.type ?? node.localName
      // Framework hints can contain local file paths. Show only the component/file name.
      const hint = sourceHint(node)?.split(' ← ')[0].split(/[\\/]/).pop()?.split(/[?#:]/)[0].slice(0, 80)
      const source = hint === parentSource ? undefined : hint
      const name = typeof entry?.name === 'string' && entry.name.trim().slice(0, 100)
      nodes.set(key, node)
      layers.push({
        selector:key, parent, tag, source, name: name || label(node, tag, source),
        hidden: !!entry?.hidden, locked: !!entry?.locked, container: canContain(node),
      })
      if (node.childElementCount && !(node instanceof SVGElement) && !node.matches('select,textarea,iframe,object,canvas')) {
        visit(node, key, hint)
      }
    }
  }
  if (document.body) visit(document.body)
  return {layers, nodes}
}
