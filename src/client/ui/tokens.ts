/**
 * Host design-token resolution for the canvas-based surfaces (Monaco, xterm).
 *
 * A custom property's value is the declared token chain, not a used color, so
 * reading `getPropertyValue('--dsw-alias-…')` yields `var(--dsw-static-…)` and
 * neither Monaco nor xterm can paint it. A hidden probe element applies the
 * token to a real property, and the browser then reports the used value.
 */

/** Probe element reused for every read; `null` means the document had no body. */
let probe: HTMLElement | null | undefined

/** The shared, invisible probe. */
function colorProbe(): HTMLElement | null {
  if (probe !== undefined) return probe
  if (typeof document === 'undefined' || document.body === null) {
    probe = null
    return probe
  }
  const element = document.createElement('span')
  element.setAttribute('data-dsh-coder-probe', '')
  element.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none'
  document.body.append(element)
  probe = element
  return probe
}

/**
 * Add the leading `#` a hex color needs, dropping a duplicate if present.
 * @param hex - six or eight hex digits, with or without `#`.
 * @returns uppercase `#RRGGBB` / `#RRGGBBAA`.
 */
function withHash(hex: string): string {
  return `#${hex.replace(/^#/, '').toUpperCase()}`
}

/**
 * Read one token's used color off a probe element.
 * @param element - probe carrying the token in its `color`.
 * @param name - host token, including its leading `--`.
 * @param fallback - color used when the token is unknown.
 * @returns a CSS color the canvas surfaces can parse.
 */
function readColor(element: HTMLElement, name: string, fallback: string): string {
  // The fallback sits inside `var()`, so it is parsed as CSS: a bare `161A20`
  // makes the whole declaration invalid and the probe then reports the
  // inherited color instead of the intended fallback.
  element.style.color = `var(${name}, ${withHash(fallback)})`
  const value = getComputedStyle(element).color
  return value === '' ? withHash(fallback) : value
}

/**
 * Resolve one color token to the used `rgb()`/`rgba()` value.
 * @param name - host token, including its leading `--`.
 * @param fallback - color used when the token is unknown.
 * @param scope - element to resolve against; the workbench repaints tokens on
 *   its own root, so canvas surfaces inside it must read from there rather than
 *   from the document.
 * @returns a CSS color the canvas surfaces can parse.
 */
export function resolveColor(name: string, fallback: string, scope?: Element | null): string {
  if (scope != null) {
    const element = document.createElement('span')
    element.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none'
    scope.append(element)
    try {
      return readColor(element, name, fallback)
    } finally {
      element.remove()
    }
  }
  const element = colorProbe()
  if (element === null) return withHash(fallback)
  return readColor(element, name, fallback)
}

/**
 * Resolve one font-family token to its used list.
 * @param name - host token, including its leading `--`.
 * @param fallback - family list used when the token is unknown.
 * @returns the resolved font-family list.
 */
export function resolveFontFamily(name: string, fallback: string): string {
  const element = colorProbe()
  if (element === null) return fallback
  element.style.fontFamily = `var(${name}, ${fallback})`
  const value = getComputedStyle(element).fontFamily
  return value === '' ? fallback : value
}

/**
 * Resolve one font-size token to the integer pixels canvas surfaces accept.
 * Monaco and xterm take numbers, not CSS lengths, so the probe reports the used
 * size and its `px` suffix is dropped.
 * @param name - host token, including its leading `--`.
 * @param fallback - size in px used when the token is unknown.
 * @returns the used size in px.
 */
export function resolveFontSize(name: string, fallback: number): number {
  const element = colorProbe()
  if (element === null) return fallback
  element.style.fontSize = `var(${name}, ${fallback}px)`
  const value = Number.parseFloat(getComputedStyle(element).fontSize)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

/** Expand one hex channel pair. */
function channel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
}

/**
 * Convert a used CSS color to Monaco's `#RRGGBB` / `#RRGGBBAA` form.
 *
 * The `#` is mandatory: Monaco reads theme colors through `Color.fromHex`,
 * which returns `Color.red` for anything it cannot parse. A bare `161A20`
 * therefore paints every themed surface bright red.
 * @param value - `rgb()`, `rgba()`, or hex color.
 * @param fallback - six-digit hex used when the value cannot be parsed.
 * @returns uppercase hex with its leading `#`.
 */
export function toMonacoColor(value: string, fallback: string): string {
  const trimmed = value.trim()
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed)
  if (hex !== null) {
    const digits = hex[1] as string
    if (digits.length === 3 || digits.length === 4) {
      return `#${digits.split('').map(char => char + char).join('').toUpperCase()}`
    }
    return `#${digits.toUpperCase()}`
  }
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(trimmed)
  if (match === null) return withHash(fallback)
  const alpha = match[4]
  const base = `${channel(Number(match[1]))}${channel(Number(match[2]))}${channel(Number(match[3]))}`
  if (alpha === undefined) return `#${base.toUpperCase()}`
  const value0 = alpha.endsWith('%') ? Number(alpha.slice(0, -1)) / 100 : Number(alpha)
  return `#${base}${channel(value0 * 255)}`.toUpperCase()
}

/**
 * Resolve a color token straight to Monaco's hex form.
 * @param name - host token, including its leading `--`.
 * @param fallback - six-digit hex fallback, with or without `#`.
 * @returns uppercase `#RRGGBB` / `#RRGGBBAA`.
 */
export function monacoColor(name: string, fallback: string): string {
  return toMonacoColor(resolveColor(name, fallback), fallback)
}
