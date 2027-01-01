import type { Target } from './protocol'

// The toolbar and the preview must agree on which device overrides apply.
export function breakpoint(width: number) {
  return width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop'
}

// Pin both axes of the frame. Leaving one on auto would let the image's
// intrinsic aspect ratio change that dimension during a one-edge resize.
export function resizeBox(target: Target, width: number, height: number) {
  const css = target.styles
  const patch: Record<string, string> = {
    'box-sizing': 'border-box', width: width + 'px', height: height + 'px'
  }
  if (css.display === 'inline') patch.display = 'inline-block'
  if (target.parentLayout?.display.includes('flex')) patch.flex = '0 0 auto'
  if (width > target.box.width && css['max-width'] !== 'none') patch['max-width'] = 'none'
  if (target.tag === 'img') {
    // The default "fill" distorts the photo. Keep deliberate proportional
    // fits (including contain) and let the existing object-position apply.
    const fit = css['object-fit']
    patch['object-fit'] = !fit || fit === 'fill' ? 'cover' : fit
    if (height > target.box.height && css['max-height'] !== 'none') patch['max-height'] = 'none'
    if (width < target.box.width && parseFloat(css['min-width']) > 0) patch['min-width'] = '0'
    if (height < target.box.height && parseFloat(css['min-height']) > 0) patch['min-height'] = '0'
  }
  return patch
}

// Let copy reflow, even if a previous resize set an explicit height.
export function resizeTextBox(target: Target, width: number) {
  const patch = resizeBox(target, width, target.box.height)
  patch.height = 'auto'
  patch['min-width'] = '0'
  patch['overflow-wrap'] = 'anywhere'
  patch['text-wrap-mode'] = 'wrap'
  return patch
}
