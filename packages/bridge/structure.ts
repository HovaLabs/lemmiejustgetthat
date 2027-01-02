import type { Change, Edit, Target } from '../protocol'
import { transformOf, transformStyle } from '../transforms'
import { axes, borderSize } from './geometry'
import { copyFormatting } from './textRuns'
import { isLine, markLayer } from './insert'
import { createStroke, lineFrame, renderStroke } from './line'
import { renderShape, shapeOf } from './shape'
import { styles, type Editable } from './preview'
import { moveOffset } from './gesture'
import { inspect, rememberOrder } from './target'

type Wrap = Extract<Change, {kind:'wrap'}>
type Undo = () => void

function bounds(items: readonly Pick<Target,'box'>[]) {
  const x = Math.min(...items.map(t => t.box.x))
  const y = Math.min(...items.map(t => t.box.y))
  const right = Math.max(...items.map(t => t.box.x + t.box.width))
  const bottom = Math.max(...items.map(t => t.box.y + t.box.height))
  return {x, y, width:right-x, height:bottom-y}
}

function created(target: Target, change: Change): Edit {
  const id = crypto.randomUUID()
  const generated = 'visual-edit-' + id
  return {
    id, scope:'instance', device:'adaptive', viewport:{width:innerWidth, height:innerHeight},
    target:{...target, selector:'#' + generated, attributes:{id:generated}}, change
  }
}

export function duplicateEdit(node: Editable, dx: number, dy: number) {
  const source = inspect(node)
  const box = {...source.box, x:source.box.x + dx, y:source.box.y + dy}
  return created({...source, box}, {kind:'duplicate', source, dx, dy})
}

export function wrapEdit(nodes: Editable[], group: boolean) {
  const members = [...nodes].sort((a,b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1).map(inspect)
  const box = bounds(members)
  const row = members.length > 1 && members.every((t,i) => !i ||
    t.box.x >= members[i-1].box.x + members[i-1].box.width - 1)
  const spaces = members.slice(1).map(({box:b}, i) => {
    const a = members[i].box
    return row ? b.x - a.x - a.width : b.y - a.y - a.height
  })
  const gap = spaces.length ? Math.max(0, Math.min(...spaces)) : 16
  return created({
    tag:'div', selector:'', text:'', attributes:{}, route:members[0].route, styles:{}, box,
    canEditText:false, structure:group ? 'group' : 'frame'
  }, {kind:'wrap', layout:group ? 'group' : row ? 'row' : 'column', members, gap})
}

export function canContain(node: Element) {
  return node instanceof HTMLElement && node.matches('body,main,aside,header,footer,nav,section,article,div,li,figure,form,fieldset,dialog,details,blockquote,td,th,address')
}

// Use the source's rendered subtree, never serialized page markup supplied in a draft.
// The copy is a visual preview. Keep IDs unique, including references inside copied SVGs.
export function copyNode(source: Editable, id: string, dx: number, dy: number, undo: Undo[],
    exclude: (node: Element) => boolean = () => false, copiedNode?: (original: Element, copy: Element) => void) {
  const parent = source.parentElement!
  const box = source.getBoundingClientRect()
  const css = getComputedStyle(source)
  const look = Object.fromEntries(appearanceKeys.map(key => [key,css.getPropertyValue(key)]))
  const width = css.width === 'auto' ? box.width + 'px' : css.width
  const height = css.height === 'auto' ? box.height + 'px' : css.height
  const copy = source.cloneNode(true) as Editable
  copiedNode?.(source, copy)
  // Visibility edits are applied last during replay. Exclude those descendants
  // explicitly so copying a card cannot resurrect its hidden controls.
  const children = [...copy.querySelectorAll('*')]
  for (const [i, original] of [...source.querySelectorAll('*')].entries()) {
    copyFormatting(original,children[i])
    copiedNode?.(original,children[i])
    if (exclude(original) || original.hasAttribute('data-visual-spacer')) children[i].remove()
    else if (shapeOf(original)) {
      markLayer(children[i])
      renderShape(children[i], shapeOf(original)!)
    } else if (isLine(original) && children[i] instanceof HTMLElement) {
      const stroke = children[i] as HTMLElement
      markLayer(stroke,true)
      createStroke(stroke)
      renderStroke(stroke,lineFrame(original).shape)
    }
  }
  const ids = new Map<string,string>()
  for (const child of copy.querySelectorAll('script,iframe,object,embed,link,style,base,meta')) child.remove()
  const all = [copy, ...copy.querySelectorAll('*')]
  for (const [i, el] of all.entries()) {
    if (el.id) ids.set(el.id, id + (i ? '-' + i : ''))
  }
  for (const el of all) {
    for (const {name,value} of [...el.attributes]) {
      if (/^on/i.test(name) || name === 'autofocus' || name === 'form' || name === 'srcdoc') el.removeAttribute(name)
      else if (name === 'id') el.id = ids.get(value) || ''
      else if (['for','aria-labelledby','aria-describedby','aria-controls'].includes(name))
        el.setAttribute(name, value.split(' ').map(v => ids.get(v) || v).join(' '))
      else if (value.startsWith('#') && ids.has(value.slice(1))) el.setAttribute(name, '#' + ids.get(value.slice(1)))
      else if (value.includes('url(#')) el.setAttribute(name, value.replace(/url\(#([^)]+)\)/g, (s,key) => ids.has(key) ? 'url(#' + ids.get(key) + ')' : s))
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      el.removeAttribute('name')
      if (el instanceof HTMLInputElement && el.type === 'password') el.value = ''
    }
  }
  copy.id = id
  markLayer(copy, isLine(source))
  if (shapeOf(source)) renderShape(copy, shapeOf(source)!)
  if (isLine(source) && copy instanceof HTMLElement) {
    createStroke(copy)
    renderStroke(copy, lineFrame(source).shape)
  }
  rememberOrder(parent)
  if (getComputedStyle(parent).position === 'static') undo.push(styles(parent, {position:'relative'}))
  styles(copy, {position:'absolute', margin:'0', top:'0px', left:'0px', right:'auto', bottom:'auto',
    width, height, translate:'none', 'z-index':css.zIndex === 'auto' ? '1' : css.zIndex})
  parent.append(copy)
  undo.push(() => copy.remove())
  // Renaming an ID can detach a rule which supplied the original appearance.
  // Retain only lost declarations so the remaining cascade stays live.
  const copied = getComputedStyle(copy)
  styles(copy,Object.fromEntries(Object.entries(look).filter(([key,value]) =>
    value && copied.getPropertyValue(key) !== value)))
  const at = copy.getBoundingClientRect()
  const offset = axes(parent).inverse().transformPoint({x:box.left + dx - at.left,y:box.top + dy - at.top})
  styles(copy, {left:offset.x + 'px',top:offset.y + 'px'})
  return copy
}

const appearanceKeys = [
  'color','font-family','font-size','font-weight','font-style','line-height','letter-spacing','text-align',
  'text-decoration','text-transform','white-space','background-color','border-radius','box-shadow','object-fit',
  'padding','border','opacity','transform','rotate','scale','align-items','justify-content','flex-direction','gap'
]

function contentWidth(node: Element) {
  const css = getComputedStyle(node)
  return node.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
}

function layoutSize(node: Editable) {
  const box = node.getBoundingClientRect()
  // A transform changes painted bounds but not the size of the flex item.
  return {node, box, ...borderSize(node,box)}
}

export function measureChildren(container: Editable) {
  return [...container.children].filter((node): node is Editable =>
    (node instanceof HTMLElement || node instanceof SVGElement) && !node.hasAttribute('data-visual-spacer') &&
    !['absolute','fixed'].includes(getComputedStyle(node).position) && !!node.getClientRects().length
  ).map(layoutSize)
}

// Switching to flex-start can shrink block children to the width of their
// text. Keep fill widths fluid and leave already-correct CSS sizes alone.
export function preserveLayoutSizes(container: Editable, original: ReturnType<typeof layoutSize>[], undo: Undo[]) {
  const available = contentWidth(container)
  const changed = original.flatMap(({node,width}) => {
    if (!width) return []
    // On a narrow screen even a shrink-to-fit label can occupy the whole
    // line. Preserve its original fill behavior as the viewport grows.
    const fill = Math.abs(width - available) < 1
    const auto = (node.computedStyleMap?.().get('width')?.toString() ?? 'auto') === 'auto'
    if (!(fill && auto) && Math.abs(layoutSize(node).width - width) <= .5) return []
    return [{node, width:fill ? '100%' : width+'px'}]
  })
  for (const {node,width} of changed) {
    undo.push(styles(node, {'box-sizing':'border-box', width, 'max-width':'100%'}))
  }
  // Measure height after restoring widths so text can reflow and disclosures
  // can grow when opened. Only restore height lost at the original width.
  const shortened = original.flatMap(({node,width,height}) => {
    const current = layoutSize(node)
    if (Math.abs(current.width - width) >= 1 || current.height >= height - .5) return []
    const cssHeight = parseFloat(getComputedStyle(node).height)
    const inset = Number.isFinite(cssHeight) ? current.height - cssHeight : 0
    return [{node, height:height - inset}]
  })
  for (const {node,height} of shortened) {
    undo.push(styles(node, {'min-height':height+'px'}))
  }
}

function measure(node: Editable) {
  const css = getComputedStyle(node)
  const size = layoutSize(node)
  const look = Object.fromEntries(appearanceKeys.map(name => [name,css.getPropertyValue(name)]))
  const slot = {
    display:css.display === 'inline' ? 'inline-block' : 'block',
    width:size.width+'px', height:css.display === 'inline' && css.lineHeight !== 'normal' ? css.lineHeight : size.height+'px',
    'vertical-align':css.display === 'inline' ? 'top' : css.verticalAlign, margin:css.margin, flex:css.flex,
    'grid-area':css.gridArea, 'align-self':css.alignSelf, order:css.order
  }
  return {...size, parent:node.parentElement!, next:node.nextSibling, look, slot,
    inline:css.display === 'inline', floating:css.position === 'absolute' || css.position === 'fixed'}
}

// Groups can span several layout parents. Transparent, inert boxes reserve
// each original slot so changing the hierarchy doesn't reflow the rest of the page.
function reserve(item: ReturnType<typeof measure>, undo: Undo[]) {
  if (item.floating) return
  const spacer = document.createElement('span')
  spacer.setAttribute('data-visual-spacer','')
  spacer.setAttribute('aria-hidden','true')
  spacer.inert = true
  styles(spacer,{all:'initial', ...item.slot, visibility:'hidden', 'pointer-events':'none'})
  item.parent.insertBefore(spacer,item.node)
  undo.push(() => spacer.remove())
}

// Wrappers move the actual elements. Keep the precise parent, next sibling and inline
// declarations for each one so ungrouping and replay retain event handlers and bindings.
export function wrapNodes(nodes: Editable[], wrap: Wrap, id: string, undo: Undo[], previous?: Editable) {
  const first = nodes[0]
  let parent = first.parentElement
  while (parent && (!canContain(parent) || nodes.some(node => !parent!.contains(node)))) parent = parent.parentElement
  if (!parent || nodes.some(n => !n.parentElement || nodes.some(m => m !== n && m.contains(n)))) return
  const original = nodes.map(measure)
  const box = bounds(original)
  const group = wrap.layout === 'group'
  const floating = group || original.every(item => item.floating)
  const wrapper = previous instanceof HTMLDivElement ? previous : document.createElement('div')
  if (group) markLayer(wrapper)
  wrapper.id = id
  wrapper.setAttribute(group ? 'data-visual-group' : 'data-visual-frame', '')
  let anchor: Element = first
  while (anchor.parentElement && anchor.parentElement !== parent) anchor = anchor.parentElement
  rememberOrder(parent)
  for (const item of original) rememberOrder(item.parent)
  if (floating && getComputedStyle(parent).position === 'static') undo.push(styles(parent, {position:'relative'}))
  const fill = !floating && Math.abs(contentWidth(parent) - box.width) < 1
  const width = fill ? '100%' : Math.max(1, box.width) + 'px'
  // A full row of grid cells would otherwise collapse into the first track.
  const span = fill && getComputedStyle(parent).display.includes('grid')
  undo.push(styles(wrapper, {
    position:floating ? 'absolute' : 'relative', 'box-sizing':'border-box', width, 'max-width':'100%',
    ...(span ? {'grid-column':'1 / -1'} : {}),
    margin:'0', padding:'0', ...(floating ? {left:'0px',top:'0px'} : {}),
    ...(group ? {display:'block',height:box.height+'px','z-index':'1','pointer-events':'none',
      transform:'none', rotate:'none', scale:'none', translate:'none'} :
      {display:'flex','flex-direction':wrap.layout,'align-items':'flex-start',gap:wrap.gap+'px','flex-wrap':'wrap'})
  }))
  parent.insertBefore(wrapper, anchor)
  undo.push(() => wrapper.remove())
  // Restore in reverse document order, including siblings interleaved with text nodes.
  undo.push(() => {
    for (const {node, parent, next} of original.toReversed()) {
      if (node.parentElement === wrapper) parent.insertBefore(node, next?.parentNode === parent ? next : null)
    }
  })
  for (const item of original) {
    const {node,box:rect,look} = item
    if (group) reserve(item,undo)
    wrapper.append(node)
    const css = getComputedStyle(node)
    const inherited = Object.fromEntries(Object.entries(look).filter(([k,v]) => css.getPropertyValue(k) !== v))
    const transformed = look.transform !== 'none' || look.rotate !== 'none' || look.scale !== 'none'
    undo.push(styles(node, group ? {
      ...inherited,position:'absolute', margin:'0', inset:'auto', top:rect.top-box.y+'px', left:rect.left-box.x+'px',
      'pointer-events':isLine(node) || shapeOf(node) ? 'none' : 'auto', ...(item.inline && !transformed ? {'line-height':rect.height+'px'} : {}),
      width:item.width+'px', height:item.height+'px',
      'box-sizing':'border-box', translate:'none'
    } : {...inherited,position:'relative',inset:'auto',margin:'0',translate:'none','min-width':'0','max-width':'100%'}))
  }
  if (!group) preserveLayoutSizes(wrapper, original, undo)
  if (floating) {
    const at = wrapper.getBoundingClientRect()
    undo.push(styles(wrapper,{left:box.x-at.x+'px', top:box.y-at.y+'px'}))
    if (group) for (const {node,box:rect} of original) {
      const moved = node.getBoundingClientRect()
      if (Math.abs(rect.x-moved.x) + Math.abs(rect.y-moved.y) > .1)
        undo.push(styles(node, {translate:(rect.x-moved.x)+'px '+(rect.y-moved.y)+'px'}))
    }
  }
  return wrapper
}

// Ungroup is a reversible edit in its own right. Retain the wrapper and all
// children for undo, including children dropped into the group after creation.
export function releaseGroup(wrapper: Editable, restore: Undo[], undo: Undo[]) {
  const parent = wrapper.parentElement!
  const next = wrapper.nextSibling
  const children = [...wrapper.children].filter((n): n is Editable => n instanceof HTMLElement || n instanceof SVGElement)
  const positions = children.map(node => node.getBoundingClientRect())
  const group = wrapper.hasAttribute('data-visual-group')
  const parentTransform = transformOf(inspect(wrapper))
  const saved = [wrapper,...children].map(node => ({node, style:node.getAttribute('style')}))
  for (const step of restore.toReversed()) step()
  const anchor = next?.parentNode === parent ? next : null
  for (const node of children) if (node.parentElement === wrapper) parent.insertBefore(node,anchor)
  undo.push(() => {
    parent.insertBefore(wrapper,next?.parentNode === parent ? next : null)
    wrapper.append(...children)
    for (const {node,style} of saved) {
      if (style === null) node.removeAttribute('style')
      else node.setAttribute('style',style)
    }
  })
  if (!group) return
  const {angle,sx,sy} = parentTransform
  if (angle || sx !== 1 || sy !== 1) {
    // A reflected group reverses the direction of each child's rotation.
    // Apply all transforms before measuring the final position corrections.
    for (const node of children) {
      const target = inspect(node)
      const child = transformOf(target)
      undo.push(styles(node,transformStyle(target,{
        angle:angle + (sx*sy < 0 ? -child.angle : child.angle), sx:sx*child.sx, sy:sy*child.sy
      })))
    }
  }
  children.forEach((node,i) => {
    const target = inspect(node)
    const dx = positions[i].x - target.box.x, dy = positions[i].y - target.box.y
    if (Math.abs(dx) + Math.abs(dy) > .1) undo.push(styles(node,moveOffset(node,target,dx,dy)))
  })
}
