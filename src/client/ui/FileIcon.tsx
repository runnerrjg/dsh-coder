/**
 * File-type glyphs for the explorer, in the spirit of VS Code's icon themes:
 * one silhouette, color taken from the well-known language/asset family, plus
 * a few special file names that read at a glance.
 *
 * The palette is fixed rather than token-based on purpose — an icon theme is
 * product artwork, and these mid-saturation hues stay legible on both the
 * light and dark surfaces the host offers.
 */
import { Icon } from './Icon.tsx'

/** Folder glyph color, close to the reference explorer theme. */
const FOLDER_COLOR = '#dcb67a'

/** Names that override the extension map. */
const SPECIAL_NAMES: Record<string, string> = {
  'package.json': '#8dc149',
  'package-lock.json': '#8dc149',
  'pnpm-lock.yaml': '#8dc149',
  'yarn.lock': '#8dc149',
  'tsconfig.json': '#519aba',
  'readme.md': '#519aba',
  'changelog.md': '#519aba',
  dockerfile: '#458ee6',
  makefile: '#e37933',
  '.gitignore': '#f14c4c',
  '.gitattributes': '#f14c4c',
  license: '#d0bf69',
}

/** Language and asset families. */
const EXTENSION_COLORS: Record<string, string> = {
  ts: '#519aba', tsx: '#519aba', mts: '#519aba', cts: '#519aba',
  js: '#cbcb41', jsx: '#cbcb41', mjs: '#cbcb41', cjs: '#cbcb41',
  json: '#cbcb41', jsonc: '#cbcb41',
  md: '#519aba', mdx: '#519aba', txt: '#9aa0a6',
  css: '#519aba', scss: '#f55385', less: '#519aba',
  html: '#e37933', htm: '#e37933', vue: '#8dc149', svelte: '#e37933',
  py: '#519aba', go: '#00add8', rs: '#dea584', java: '#cc3e44', kt: '#a074c4',
  c: '#519aba', h: '#a074c4', cpp: '#519aba', cc: '#519aba', hpp: '#a074c4', cs: '#8dc149',
  rb: '#cc3e44', php: '#a074c4', swift: '#e37933',
  sh: '#89e051', bash: '#89e051', zsh: '#89e051', fish: '#89e051',
  yml: '#6c8ebf', yaml: '#6c8ebf', toml: '#9c6a3e', ini: '#9aa0a6',
  png: '#a074c4', jpg: '#a074c4', jpeg: '#a074c4', gif: '#a074c4', webp: '#a074c4', ico: '#a074c4',
  svg: '#ffb13b', lock: '#9aa0a6', sql: '#e37933', wasm: '#a074c4', pdf: '#f14c4c',
}

/** Color used when nothing more specific matches. */
const DEFAULT_COLOR = 'var(--dsw-alias-label-tertiary, #5a6373)'

/**
 * Resolve the glyph color of one file name.
 * @param name - basename of the file.
 * @returns a CSS color.
 */
export function fileColor(name: string): string {
  const lower = name.toLowerCase()
  const special = SPECIAL_NAMES[lower]
  if (special !== undefined) return special
  const dot = lower.lastIndexOf('.')
  if (dot < 0) return DEFAULT_COLOR
  return EXTENSION_COLORS[lower.slice(dot + 1)] ?? DEFAULT_COLOR
}

/** Props of one explorer glyph. */
export interface FileIconProps {
  /** Basename, used for the color lookup. */
  readonly name: string
  readonly kind: 'file' | 'directory'
  /** Directories swap to their open glyph when expanded. */
  readonly expanded?: boolean
  readonly size?: number
}

/**
 * Render the glyph of one tree row.
 * @param props - row identity and state.
 * @returns the inline icon.
 */
export function FileIcon({ name, kind, expanded = false, size = 16 }: FileIconProps) {
  if (kind === 'directory') {
    return <Icon name={expanded ? 'folder-open' : 'folder'} size={size} style={{ color: FOLDER_COLOR }} />
  }
  return <Icon name="file" size={size} style={{ color: fileColor(name) }} />
}
