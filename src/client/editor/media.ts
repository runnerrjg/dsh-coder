/**
 * Which paths the editor column paints as a picture.
 *
 * The list mirrors the Host's `mediaTypeOf` table. It lives here so a tab can
 * skip the text read — and the Monaco model that would show SVG source — before
 * asking for the bytes; the Host still refuses anything it cannot render, so a
 * mismatch shows an error instead of a broken `<img>`.
 */

/** Extensions rendered as a picture, matching the Host's media table. */
export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'bmp',
  'ico',
  'svg',
])

/**
 * Whether one path is an image the preview should paint.
 * @param path - workspace-relative or absolute path.
 * @returns true for a supported image extension.
 */
export function isImagePath(path: string): boolean {
  const name = path.toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 && IMAGE_EXTENSIONS.has(name.slice(dot + 1))
}
