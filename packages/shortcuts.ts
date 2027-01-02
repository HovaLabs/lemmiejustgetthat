import type { CanvasCommand } from './protocol'

export function arrowShortcut(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
  const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
  if (dx || dy) return {type:'arrow' as const, dx, dy, shift:event.shiftKey}
}

export function canvasShortcut(event: KeyboardEvent): CanvasCommand | 'frame' | undefined {
  if (event.isComposing || event.altKey || event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if (event.ctrlKey || event.metaKey) {
    if (key === 'g') return event.shiftKey ? 'ungroup' : 'group'
    if (key === 'd' && !event.shiftKey) return 'duplicate'
  } else if (key === 'a' && event.shiftKey) return 'auto-layout'
  else if (key === 'f' && !event.shiftKey) return 'frame'
}

// The editor and its preview iframe receive key events independently.
export function isDeleteShortcut(event: KeyboardEvent) {
  if (event.key !== 'Delete' && event.key !== 'Backspace') return false
  if (event.isComposing || event.repeat || event.defaultPrevented ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
  const target = event.target
  return !(target instanceof HTMLElement && (target.isContentEditable || target.matches('input,textarea,select')))
}
