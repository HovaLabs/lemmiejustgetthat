import { readTransform } from '../transforms'

// Use only the linear part for vectors. The painted border box supplies its
// center, including every CSS origin, translation, and scroll offset.
export function axes(node: Element | null) {
  const result = new DOMMatrix()
  for (let el = node; el; el = el.parentElement) {
    const css = getComputedStyle(el)
    if (css.rotate === 'none' && css.scale === 'none' && css.transform === 'none') continue
    const {angle,sx,sy} = readTransform(css.rotate,css.scale)
    const own = new DOMMatrix().rotate(angle).scale(sx,sy)
    if (css.transform !== 'none') own.multiplySelf(new DOMMatrixReadOnly(css.transform))
    result.preMultiplySelf(own)
  }
  if (!result.is2D || Math.abs(result.a*result.d-result.b*result.c) < 1e-9) return new DOMMatrix()
  result.e = result.f = 0
  return result
}

export function borderSize(node: Element, rect: DOMRect, matrix = axes(node)) {
  if (matrix.isIdentity) return {width:rect.width,height:rect.height}
  const css = getComputedStyle(node)
  function length(key: string) { return parseFloat(css.getPropertyValue(key)) || 0 }
  function inset(a:string,b:string) {
    return css.boxSizing === 'border-box' ? 0 : length('padding-'+a) + length('padding-'+b) +
      length('border-'+a+'-width') + length('border-'+b+'-width')
  }
  return {
    width:length('width') + inset('left','right') || rect.width,
    height:length('height') + inset('top','bottom') || rect.height
  }
}

export function geometry(node: Element) {
  const rect = node.getBoundingClientRect()
  const matrix = axes(node)
  const {width,height} = borderSize(node,rect,matrix)
  const center = {x:rect.x + rect.width/2, y:rect.y + rect.height/2}
  function anchor(handle: string) {
    const x = handle.includes('w') ? width/2 : handle.includes('e') ? -width/2 : 0
    const y = handle.includes('n') ? height/2 : handle.includes('s') ? -height/2 : 0
    const offset = matrix.transformPoint({x,y})
    return {x:center.x + offset.x, y:center.y + offset.y}
  }
  const {a,b,c,d} = matrix
  const x = Math.hypot(a,b), y = Math.hypot(c,d)
  const outline = {
    width:width*x, height:height*y,
    transform:`matrix(${a/x},${b/x},${c/y},${d/y},0,0)`
  }
  return {matrix,center,width,height,anchor,outline}
}
