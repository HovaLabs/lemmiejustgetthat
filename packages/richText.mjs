// The preview can receive a draft over postMessage before the server has
// validated it. Use the same allowlist in both places.
export function validLink(value) {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/.test(value)) return false
  try {
    const url = new URL(value, 'https://example.invalid/')
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)
  } catch {
    return false
  }
}

const keys = new Set(['start','end','weight','color','underline','strike','href'])
function offset(text, n) {
  return Number.isSafeInteger(n) && n >= 0 && n <= text.length &&
    !(n && /[\ud800-\udbff]/.test(text[n-1]) && /[\udc00-\udfff]/.test(text[n]))
}

export function validRuns(runs) {
  return Array.isArray(runs) && runs.length > 0 && runs.every(run => {
    if (typeof run?.before !== 'string' || typeof run.text !== 'string' || !Array.isArray(run.ranges)) return false
    let last = 0
    return run.ranges.every(range => {
      if (!range || !Object.keys(range).every(key => keys.has(key))) return false
      const {start, end, weight, color, underline, strike, href} = range
      if (!offset(run.text, start) || !offset(run.text, end) || start < last || start >= end) return false
      last = end
      return (weight === undefined || Number.isInteger(weight) && weight >= 1 && weight <= 1000) &&
        (color === undefined || typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) &&
        (underline === undefined || typeof underline === 'boolean') &&
        (strike === undefined || typeof strike === 'boolean') &&
        (href === undefined || href === null || validLink(href))
    })
  })
}
