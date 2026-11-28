/**
 * Monaco bootstrap for the workbench.
 *
 * The bundle runs outside Vite's module graph, so the editor worker arrives as
 * one generated string turned into a Blob URL, and every stylesheet Monaco and
 * this plugin import is collected by the build into a global bucket that is
 * installed once as a single `<style>` element.
 */
import * as monaco from 'monaco-editor'
import { monacoColor, resolveFontFamily } from '../ui/tokens.ts'
import workerSource from './worker.source.ts'

export { monaco }

/** Host element attribute carrying the installed stylesheet. */
const STYLE_ATTR = 'data-dsh-coder-style'

/** Whether the global worker hook and stylesheet bucket are installed. */
let bootstrapped = false

/** Install the collected stylesheets and the worker factory exactly once. */
export function bootstrap(): void {
  if (bootstrapped) return
  bootstrapped = true
  const bucket = (globalThis as { __dshCoderCss?: string[] }).__dshCoderCss
  if (document.querySelector(`style[${STYLE_ATTR}]`) === null) {
    const style = document.createElement('style')
    style.setAttribute(STYLE_ATTR, '')
    style.textContent = (bucket ?? []).join('\n')
    document.head.append(style)
  }
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const environment = {
    getWorker: () => new Worker(url, { name: 'dsh-coder-editor' }),
    getWorkerUrl: () => url,
  }
  ;(globalThis as { MonacoEnvironment?: unknown }).MonacoEnvironment = environment
  ;(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment = environment
}

/** Single workbench theme id; its colors are re-read from the host on every change. */
const THEME_ID = 'dsh-coder'

/**
 * Dark-mode surfaces: VS Code's Dark Modern palette. The workbench reads as an
 * editor window rather than a prose surface, and the host's blue-tinted layers
 * wash syntax colors out, so dark mode paints the editor ramp instead.
 */
const DARK_COLORS: monaco.editor.IColors = {
  'editor.background': '#1F1F1F',
  'editor.foreground': '#CCCCCC',
  'editorLineNumber.foreground': '#6E7681',
  'editorLineNumber.activeForeground': '#CCCCCC',
  'editor.selectionBackground': '#264F78',
  'editor.lineHighlightBorder': '#282828',
  'editorCursor.foreground': '#AEAFAD',
  'editorIndentGuide.background1': '#404040',
  'editorIndentGuide.activeBackground1': '#707070',
  'editorWhitespace.foreground': '#3B3B3B',
  'editorWidget.background': '#202020',
  'editorWidget.foreground': '#CCCCCC',
  'editorWidget.border': '#454545',
  'menu.background': '#1F1F1F',
  'menu.foreground': '#CCCCCC',
  'menu.border': '#454545',
  'menu.separatorBackground': '#454545',
  'menu.selectionBackground': '#04395E',
  'menu.selectionForeground': '#FFFFFF',
  'diffEditor.insertedTextBackground': '#9BB95533',
  'diffEditor.removedTextBackground': '#FF000033',
}

/**
 * Dark-mode syntax colors: Dark Modern inherits Dark+'s token families. The base
 * `vs-dark` rules already cover most scopes, so only the values that drifted
 * (comment green, variable blue) are pinned here.
 */
const DARK_RULES: monaco.editor.ITokenThemeRule[] = [
  { token: 'comment', foreground: '6A9955' },
  { token: 'keyword', foreground: '569CD6' },
  { token: 'string', foreground: 'CE9178' },
  { token: 'number', foreground: 'B5CEA8' },
  { token: 'type', foreground: '4EC9B0' },
  { token: 'variable', foreground: '9CDCFE' },
  { token: 'key', foreground: '9CDCFE' },
  { token: 'function', foreground: 'DCDCAA' },
]

/** Light-mode surfaces, from the host's palette. */
function lightColors(): monaco.editor.IColors {
  return {
    'editor.background': monacoColor('--dsw-alias-bg-layer-2', '161A20'),
    'editor.foreground': monacoColor('--dsw-alias-label-primary', 'E6E9EF'),
    'editorLineNumber.foreground': monacoColor('--dsw-alias-label-tertiary', '5A6373'),
    'editorLineNumber.activeForeground': monacoColor('--dsw-alias-label-secondary', '8A93A3'),
    'editor.selectionBackground': monacoColor('--dsw-alias-state-business-tertiary', '4D6BFE44'),
    'editor.lineHighlightBackground': monacoColor('--dsw-alias-interactive-bg-hover', 'FFFFFF08'),
    'editorCursor.foreground': monacoColor('--dsw-alias-state-business-primary', '4D6BFE'),
    'editorIndentGuide.background1': monacoColor('--dsw-alias-border-l2', 'FFFFFF12'),
    'editorWidget.background': monacoColor('--dsw-alias-bg-layer-3', '1E232B'),
    'editorWidget.foreground': monacoColor('--dsw-alias-label-primary', 'E6E9EF'),
    'editorWidget.border': monacoColor('--dsw-alias-border-l3', '262B33'),
    'menu.background': monacoColor('--dsw-alias-bg-layer-3', '1E232B'),
    'menu.foreground': monacoColor('--dsw-alias-label-primary', 'E6E9EF'),
    'menu.border': monacoColor('--dsw-alias-border-l3', '262B33'),
    'menu.separatorBackground': monacoColor('--dsw-alias-border-l2', '262B33'),
    'menu.selectionBackground': monacoColor('--dsw-alias-interactive-bg-hover', 'FFFFFF14'),
    'menu.selectionForeground': monacoColor('--dsw-alias-label-primary', 'E6E9EF'),
    'diffEditor.insertedTextBackground': monacoColor('--dsw-alias-code-diff-added', '3FB95022'),
    'diffEditor.removedTextBackground': monacoColor('--dsw-alias-code-diff-deleted', 'F8514922'),
  }
}

/** Light-mode syntax colors, from the same semantic families the product uses. */
function lightRules(): monaco.editor.ITokenThemeRule[] {
  return [
    { token: 'comment', foreground: monacoColor('--dsw-alias-label-tertiary', '6B7484'), fontStyle: 'italic' },
    { token: 'keyword', foreground: monacoColor('--dsw-alias-state-business-primary', '7C93FF') },
    { token: 'string', foreground: monacoColor('--dsw-alias-state-success-primary', '9ECE6A') },
    { token: 'number', foreground: monacoColor('--dsw-alias-state-warn-primary', 'F0883E') },
    { token: 'type', foreground: monacoColor('--dsw-alias-link', '7DCFFF') },
  ]
}

/**
 * Editor font list: VS Code's editor default. A code font the user configured
 * in the host still leads it — that is the family they chose for code — but
 * the built-in stack is the editor's own, not the conversation's prose stack.
 */
const EDITOR_FONT_FAMILY = `Menlo, Monaco, 'Courier New', monospace`

/** Editor font size in px, matching VS Code's editor default. */
const EDITOR_FONT_SIZE = 14

export function editorFontFamily(): string {
  return resolveFontFamily('--dsh-font-family-code', EDITOR_FONT_FAMILY)
}

/**
 * Editor font size, kept apart from the host's code-block size: the editor has
 * its own reading scale, the way VS Code's editor size differs from its chat.
 */
export function editorFontSize(): number {
  return EDITOR_FONT_SIZE
}

/** Line height that keeps the host's comfortable code rhythm at any size. */
function editorLineHeight(fontSize: number): number {
  return Math.ceil(fontSize * 1.5)
}

/** Live editors kept on the host's current code font while the page runs. */
const liveEditors = new Set<monaco.editor.IStandaloneCodeEditor>()
const liveDiffEditors = new Set<monaco.editor.IStandaloneDiffEditor>()

/** Font the live editors already carry, so unchanged settings cost nothing. */
let appliedFonts = ''

/** Re-apply the host's code font to every open editor. */
function applyFonts(): void {
  const fontFamily = editorFontFamily()
  const fontSize = editorFontSize()
  const signature = `${fontSize}|${fontFamily}`
  if (signature === appliedFonts) return
  appliedFonts = signature
  const lineHeight = editorLineHeight(fontSize)
  for (const editor of liveEditors) editor.updateOptions({ fontFamily, fontSize, lineHeight })
  for (const editor of liveDiffEditors) {
    const options = { fontFamily, fontSize, lineHeight }
    editor.getOriginalEditor().updateOptions(options)
    editor.getModifiedEditor().updateOptions(options)
  }
}

/** Palette the workbench theme was last built from, `null` before the first. */
let appliedDark: boolean | null = null

/**
 * Register the workbench theme from the host's current palette.
 * The host resolves tokens per light/dark, so one theme id covers both.
 */
export function applyTheme(): void {
  const dark = typeof document !== 'undefined' && document.body.getAttribute('data-ds-dark-theme') !== null
  appliedDark = dark
  monaco.editor.defineTheme(THEME_ID, {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: dark ? DARK_RULES : lightRules(),
    colors: dark ? DARK_COLORS : lightColors(),
  })
  monaco.editor.setTheme(THEME_ID)
}

/** Follow the host's light/dark switch and font settings while the page runs. */
let themeObserver: MutationObserver | null = null
function watchHostTheme(): void {
  if (themeObserver !== null || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
  themeObserver = new MutationObserver(() => {
    const dark = document.body.getAttribute('data-ds-dark-theme') !== null
    if (dark !== appliedDark) applyTheme()
    applyFonts()
  })
  // The theme boot script writes both the palette attribute and the font
  // variables on body, so the same observer keeps colors and type in step.
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] })
}

/** Create or replace one Monaco model for a path. */
export function modelFor(path: string, text: string, language: string): monaco.editor.ITextModel {
  const uri = monaco.Uri.file(path)
  const existing = monaco.editor.getModel(uri)
  if (existing !== null) {
    if (existing.getValue() !== text) existing.setValue(text)
    return existing
  }
  return monaco.editor.createModel(text, language, uri)
}

/**
 * Whether one model belongs to a workspace-relative path.
 * `Uri.file` normalises a relative path to `/relative/path`, so compare on the
 * path with its leading slashes stripped.
 */
export function isModelFor(model: monaco.editor.ITextModel | null, path: string): model is monaco.editor.ITextModel {
  return model !== null && modelPath(model) === path
}

/** Workspace-relative path of one model, without Monaco's leading slash. */
export function modelPath(model: monaco.editor.ITextModel | null): string | undefined {
  return model === null ? undefined : model.uri.path.replace(/^\/+/, '')
}

/**
 * Fetch a path's model without touching its text.
 * Switching tabs must keep unsaved edits, so only the loader writes text.
 */
export function ensureModel(path: string, text: string, language: string): monaco.editor.ITextModel {
  const uri = monaco.Uri.file(path)
  return monaco.editor.getModel(uri) ?? monaco.editor.createModel(text, language, uri)
}

/** Drop one model when its tab closes. */
export function disposeModel(path: string): void {
  monaco.editor.getModel(monaco.Uri.file(path))?.dispose()
}

/** Create the single editor instance the workbench reuses across tabs. */
export function createEditor(container: HTMLElement): monaco.editor.IStandaloneCodeEditor {
  bootstrap()
  watchHostTheme()
  applyTheme()
  const fontSize = editorFontSize()
  const editor = monaco.editor.create(container, {
    model: null,
    automaticLayout: true,
    theme: THEME_ID,
    fontSize,
    lineHeight: editorLineHeight(fontSize),
    fontFamily: editorFontFamily(),
    fontLigatures: false,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    smoothScrolling: true,
    renderLineHighlight: 'line',
    tabSize: 2,
    padding: { top: 8, bottom: 8 },
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    fixedOverflowWidgets: true,
    // Monaco hosts context menus in a shadow root on `document.body`, which the
    // standalone theme never reaches: its --vscode-* palette lives in a document
    // stylesheet, and the menu's own CSS is injected inside the shadow tree. The
    // panel then paints transparent and sits bare on top of the code. Keeping the
    // editor out of shadow DOM puts the menu in the light DOM, where both the
    // theme palette (via .monaco-component) and our stylesheet reach it.
    useShadowDOM: false,
  })
  liveEditors.add(editor)
  editor.onDidDispose(() => { liveEditors.delete(editor) })
  return editor
}

/**
 * Create a read-only diff view comparing the editor baseline with the disk.
 * @param container - element the diff editor fills.
 * @param inline - render the change in one column (agent-edit review) instead
 *   of two side-by-side panes (the explicit compare overlay).
 */
export function createDiffEditor(container: HTMLElement, inline = false): monaco.editor.IStandaloneDiffEditor {
  bootstrap()
  watchHostTheme()
  applyTheme()
  const fontSize = editorFontSize()
  const editor = monaco.editor.createDiffEditor(container, {
    automaticLayout: true,
    readOnly: true,
    // The review overlay runs inline: one column, deletions as inner view
    // zones, which is the shape a per-hunk accept action needs.
    renderSideBySide: !inline,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize,
    lineHeight: editorLineHeight(fontSize),
    fontFamily: editorFontFamily(),
    renderOverviewRuler: false,
    // Same reason as the editor above: the context menu needs the document-level
    // --vscode-* palette to paint its surface and outline.
    useShadowDOM: false,
  })
  liveDiffEditors.add(editor)
  editor.onDidDispose(() => { liveDiffEditors.delete(editor) })
  return editor
}
