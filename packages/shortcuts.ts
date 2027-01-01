// The editor and its preview iframe receive key events independently.
export function isDeleteShortcut(event: KeyboardEvent) {
  if (event.key !== 'Delete' && event.key !== 'Backspace') return false
  if (event.isComposing || event.repeat || event.defaultPrevented ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
  const target = event.target
  return !(target instanceof HTMLElement && (target.isContentEditable || target.matches('input,textarea,select')))
}
