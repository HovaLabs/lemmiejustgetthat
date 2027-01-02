import type { ColorBindings, ThemeColor } from '../protocol'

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
function tokens(scope: Element, only?: Set<string>) {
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
    for (const variable of only ?? style) {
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
    if (only) break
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

function* styleRules(source: CSSStyleSheet | CSSGroupingRule): Generator<CSSStyleRule> {
  if (source instanceof CSSStyleSheet && (source.disabled ||
    (source.media?.mediaText && !matchMedia(source.media.mediaText).matches))) return
  let rules: CSSRuleList
  try { rules = source.cssRules } catch { return } // Cross-origin stylesheet.
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) yield rule
    else if (rule instanceof CSSImportRule && rule.styleSheet) yield* styleRules(rule.styleSheet)
    else if ('cssRules' in rule && !(rule instanceof CSSKeyframesRule)) {
      if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue
      if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue
      yield* styleRules(rule as CSSGroupingRule)
    }
  }
}

// Computed colors alone lose the distinction between an alias, its source
// and an unrelated literal. Read the declaration, then check its rendered
// value. Only text color inherits from the nearest styled ancestor.
export function colorBindings(node: HTMLElement | SVGElement, styles: Record<string,string>): ColorBindings {
  const declarations = new Map<string, {owner: Element; variables: string[]; important: boolean}>()
  function read(owner: Element, rule: CSSStyleDeclaration) {
    for (const prop of owner === node ? ['color','background-color','border-color'] : ['color']) {
      const key = rule.getPropertyValue(prop) ? prop : prop.replace('-color', '')
      const value = rule.getPropertyValue(key)
      if (!value || /^(inherit|unset|currentcolor)$/i.test(value)) continue
      const previous = declarations.get(prop)
      const important = rule.getPropertyPriority(key) === 'important'
      if (previous && owner !== previous.owner && owner.contains(previous.owner)) continue
      if (previous?.owner === owner && previous.important && !important) continue
      // Keep competing references until the browser's computed value can
      // rule out a later declaration with lower selector specificity.
      const variable = value.match(/(?:^|\s)var\(\s*(--[\p{L}\p{N}_-]+)\s*[,)]/u)?.[1]
      const variables = variable && previous?.owner === owner && previous.important === important
        ? previous.variables : []
      if (variable) variables.push(variable)
      declarations.set(prop, {owner, variables, important})
    }
  }
  for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) {
    for (const rule of styleRules(sheet)) {
      const {style} = rule
      if (!style.color && !style.backgroundColor && !style.background && !style.borderColor && !style.border) continue
      const selector = rule.selectorText
      let owner: Element | null
      try { owner = style.color ? node.closest(selector) : node.matches(selector) ? node : null }
      catch { continue } // Namespaced selectors can be valid only within their stylesheet.
      if (owner) read(owner, style)
    }
  }
  for (let owner: HTMLElement | SVGElement | null = node; owner; owner = owner.parentElement) read(owner, owner.style)

  const result: ColorBindings = {}
  // Resolve inherited text in the declaring element's scope. Its children
  // can redefine the same variable without changing their inherited color.
  for (const [prop, {owner, variables}] of declarations) {
    if (!variables.length) continue
    const colors = tokens(owner, new Set(variables))
    for (const variable of variables) {
      const token = colors.find(item => item.variable === variable && item.value === styles[prop])
      if (token) result[prop] = token
    }
  }
  return result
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
