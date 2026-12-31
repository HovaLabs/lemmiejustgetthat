import type { InsertContent } from '../../protocol'

export const imageTypes = 'image/png,image/jpeg,image/gif,image/webp,image/avif'
type Upload = Extract<InsertContent, {kind:'image'}>

// Decode before placing an image so a corrupt file can't produce a broken
// layer. The measured aspect ratio also determines the initial preview size.
export async function readImage(file: File | undefined, report: (message: string) => void): Promise<Upload | undefined> {
  if (!file) return
  if (!imageTypes.split(',').includes(file.type) || file.size > 5 * 1024 * 1024) {
    report('Choose a PNG, JPEG, GIF, WebP or AVIF up to 5 MB.')
    return
  }
  try {
    const src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(String(reader.result))
      reader.readAsDataURL(file)
    })
    const image = new Image()
    image.src = src
    await image.decode()
    return {kind: 'image', src, name: file.name, width: image.naturalWidth, height: image.naturalHeight}
  } catch {
    report('Could not read that image. Choose another file.')
  }
}
