import type { Target } from '../protocol'
import { pathLength } from './line'
import { isLine } from './insert'

export function route() {
  return location.pathname + location.search + location.hash
}

// Keep references anchored to the unedited page even when earlier edits rearrange siblings.
let paths = new WeakMap<Element, string>()
export function resetPaths() {
  paths = new WeakMap()
}

export function selector(node: Element): string {
  const known = paths.get(node)
  if (known) return known

  let path: string
  const id = node.id && '#' + CSS.escape(node.id)
  if (id && document.querySelectorAll(id).length === 1) {
    path = id
  } else if (node.parentElement) {
    const siblings = node.parentElement.children
    const index = Array.prototype.indexOf.call(siblings, node) + 1
    path = selector(node.parentElement) + ' > ' + node.localName + ':nth-child(' + index + ')'
  } else {
    path = node.localName
  }
  paths.set(node, path)
  return path
}

export function rememberOrder(container: Element) {
  for (const child of container.children) selector(child)
}

// Direct text nodes are safe to replace without flattening child links or inline styling.
export function textNode(node: Element): Text | null {
  if (!(node instanceof HTMLElement) || node.matches('input, textarea, select, option, script, style, pre:has(code)')) {
    return null
  }
  const children = [...node.childNodes].filter((child): child is Text =>
    child instanceof Text && (child.data.trim().length > 0 || node.childNodes.length === 1))
  return children.length === 1 ? children[0] : null
}

// Headings and paragraphs may contain several runs of formatted text. Keep
// structural containers on the regular box handles even if they contain copy.
export function isTextBox(node: Element) {
  if (!(node instanceof HTMLElement)) return false
  if (node.matches('p,h1,h2,h3,h4,h5,h6,blockquote,figcaption,span,em,strong,small,label')) {
    return !!node.textContent || !!textNode(node)
  }
  return !node.matches('article,section,header,footer,main,aside,nav,form,button') && !!textNode(node)
}

const styleKeys = [
  'display', 'position', 'z-index', 'color', 'background-color', 'opacity', 'font-family', 'font-size',
  'font-weight', 'line-height', 'letter-spacing', 'text-align', 'width', 'height', 'gap',
  'row-gap', 'column-gap', 'margin', 'padding', 'border', 'border-width', 'border-color',
  'border-style', 'border-radius', 'object-fit', 'object-position', 'box-shadow', 'translate',
  'transform', 'max-width', 'min-width', 'max-height', 'min-height', 'box-sizing', 'flex', 'order', 'grid-area', 'align-self',
  'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-content', 'justify-items',
  'grid-template-columns', 'grid-template-rows', 'flex-grow', 'flex-shrink', 'flex-basis',
  ...['margin', 'padding'].flatMap(key => ['top','right','bottom','left'].map(side => key + '-' + side))
]
const layoutKeys = [
  'display', 'position', 'isolation', 'gap', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items',
  'grid-template-columns', 'grid-template-rows', 'padding', 'width', 'height'
]
const attributes = ['id', 'class', 'alt', 'title', 'role', 'aria-label', 'data-testid', 'data-test', 'src', 'href']

function css(node: Element, keys: string[]) {
  const styles = getComputedStyle(node)
  return Object.fromEntries(keys.map(key => [key, styles.getPropertyValue(key).slice(0, 512)]))
}

function describe(node: Element) {
  const attrs: Record<string, string> = {}
  for (const name of attributes) {
    const value = node.getAttribute(name)
    if (!value || /^data:|^blob:/i.test(value)) continue
    attrs[name] = (name === 'src' || name === 'href' ? value.split(/[?#]/)[0] : value).slice(0, 512)
  }
  return attrs
}

// Best-effort developer hints. Avoid serializing props, state, or framework objects.
export function sourceHint(node: Element) {
  const hints = new Set<string>()
  for (let cursor: Element | null = node; cursor; cursor = cursor.parentElement) {
    for (const name of ['data-source', 'data-file', 'data-component', 'data-v-inspector', 'data-astro-source-file']) {
      const hint = cursor.getAttribute(name)
      if (hint) hints.add(hint)
    }
    if (hints.size) break
  }
  type Component = { __file?: string; __name?: string; name?: string; displayName?: string }
  type Fiber = { type?: Component; return?: Fiber; _debugSource?: { fileName: string; lineNumber: number } }
  const instance = node as Element & { __vueParentComponent?: { type?: Component } }
  const vue = instance.__vueParentComponent?.type
  const vueSource = vue?.__file || vue?.__name || vue?.name
  if (vueSource) hints.add(vueSource)

  const key = Object.keys(node).find(k => k.startsWith('__reactFiber$'))
  let fiber = key ? (node as unknown as Record<string, Fiber>)[key] as Fiber | undefined : undefined
  for (let i = 0; fiber && i < 16 && hints.size < 5; i++, fiber = fiber.return) {
    const source = fiber._debugSource
    if (source?.fileName) hints.add(source.fileName + ':' + source.lineNumber)
    const name = fiber.type?.displayName || fiber.type?.name
    if (name) hints.add(name)
  }
  return [...hints].join(' ← ').slice(0, 512) || undefined
}

export function inspect(node: Element): Target {
  const { x, y, width, height } = node.getBoundingClientRect()
  const parent = node.parentElement
  const text = textNode(node)
  const sizing = node.computedStyleMap?.()
  const neighbors = [node.previousElementSibling, node.nextElementSibling].filter((item): item is Element => !!item)
  return {
    selector: selector(node), tag: node.localName, route: route(),
    text: text ? text.data : ((node as HTMLElement).innerText || '').trim().slice(0, 180),
    canEditText: !!text,
    isTextBox: isTextBox(node),
    structure: node.hasAttribute('data-visual-group') ? 'group' : node.hasAttribute('data-visual-frame') ? 'frame' : undefined,
    isLine: isLine(node) || undefined,
    sizing: node instanceof HTMLElement ? {
      width:sizing?.get('width')?.toString() ?? node.style.width,
      height:sizing?.get('height')?.toString() ?? node.style.height
    } : undefined,
    pathLength: pathLength(node),
    attributes: describe(node),
    box: { x, y, width, height },
    styles: css(node, styleKeys),
    parent: parent && selector(parent) || undefined,
    parentLayout: parent ? css(parent, layoutKeys) : undefined,
    siblings: neighbors.map(sibling => selector(sibling)),
    source: sourceHint(node),
  }
}
