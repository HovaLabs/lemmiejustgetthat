import type { ThemeColor } from '../protocol'

const transparent = 'rgba(0, 0, 0, 0)'
const invalid = /^(?:initial|inherit|unset|revert|revert-layer)$|(?:url|var|env|attr)\s*\(/i
const names = new Intl.Collator(undefined, {numeric:true})

function isColor(value: string) {
  return !!value && !invalid.test(value) && CSS.supports('color', value)
}

function tokenName(variable: string) {
  const name = variable.slice(2).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim()
  return name ? name[0].toUpperCase() + name.slice(1) : variable
}

// Read the active cascade, including inherited aliases and stylesheets whose
// CSS rules are cross-origin. The innermost definition wins for a given name.
function tokens(scope: Element) {
  const seen = new Set<string>()
  const entries: {variable: string; swatch: HTMLElement}[] = []
  const swatches = new Map<string, HTMLElement>()
  const probes = document.createElement('span')
  probes.hidden = true
  const context = getComputedStyle(scope)
  probes.style.color = context.color
  probes.style.colorScheme = context.colorScheme
  const shadow = probes.attachShadow({mode:'closed'})
  for (let node: Element | null = scope; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    for (const variable of style) {
      if (!variable.startsWith('--') || seen.has(variable) || !/^--[\p{L}\p{N}_-]+$/u.test(variable)) continue
      seen.add(variable)
      const value = style.getPropertyValue(variable).trim()
      if (!isColor(value)) continue
      let swatch = swatches.get(value)
      if (!swatch) {
        swatch = document.createElement('i')
        swatch.style.backgroundColor = value
        swatches.set(value, swatch)
        shadow.append(swatch)
      }
      entries.push({variable, swatch})
    }
  }
  if (!entries.length) return []

  // Let the browser resolve named colors, currentColor, light-dark() and
  // modern color spaces in a single style pass without touching site markup.
  const mount = document.querySelector('visual-edit-overlay')?.shadowRoot ?? document.documentElement
  mount.append(probes)
  try {
    return entries.map(({variable, swatch}) => ({
      variable, name:tokenName(variable), value:getComputedStyle(swatch).backgroundColor,
    })).filter(item => isColor(item.value)).sort((a,b) => names.compare(a.name, b.name))
  } finally {
    probes.remove()
  }
}

// A theme can also consist entirely of hard-coded CSS. Sample rendered
// properties, never raw declarations, selectors, text, images or URLs.
function usedColors(scope: Element, palette: ThemeColor[]) {
  const seen = new Set(palette.map(color => color.value))
  function add(name: string, value: string) {
    if (value === transparent || seen.has(value) || !isColor(value)) return
    seen.add(value)
    palette.push({name, value})
  }
  function read(node: Element) {
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') return
    const page = node === document.body || node === document.documentElement
    const role = page ? 'Page' : node.matches('h1,h2,h3,h4,h5,h6') ? 'Heading' :
      node.matches('button,[role=button]') ? 'Button' : node.matches('a') ? 'Link' :
      node.matches('section') ? 'Section' : node.matches('figcaption') ? 'Caption' : node.matches('em') ? 'Emphasis' : ''
    const label = (part: string) => role ? role + ' ' + part.toLowerCase() : part
    add(label('Background'), style.backgroundColor)
    if (node !== document.documentElement) add(label('Text'), style.color)
    for (const side of ['top','right','bottom','left']) {
      if (!['none','hidden'].includes(style.getPropertyValue('border-' + side + '-style'))) {
        add(label('Border'), style.getPropertyValue('border-' + side + '-color'))
      }
    }
    if (node instanceof SVGElement && !node.matches('svg,g,defs,symbol,mask,clipPath')) {
      add('Icon fill', style.fill)
      add('Icon stroke', style.stroke)
    }
  }

  // Bound this pass on long pages. The selection and all named theme
  // variables are always included regardless of the element's depth.
  read(document.documentElement)
  if (document.body) {
    read(document.body)
    if (scope !== document.body && scope !== document.documentElement) read(scope)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
    for (let i = 0; i < 384; i++) {
      const node = walker.nextNode() as Element | null
      if (!node) break
      if (node !== scope && !node.matches('script,style,noscript,link,template,visual-edit-overlay')) read(node)
    }
  }
}

export function themeColors(selected?: Element): ThemeColor[] {
  const scope = selected?.getRootNode() === document && !selected.closest('visual-edit-overlay')
    ? selected : document.body ?? document.documentElement
  const palette: ThemeColor[] = tokens(scope)
  usedColors(scope, palette)
  return palette
}
