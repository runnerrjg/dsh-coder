/**
 * Language catalog for the breadcrumb language picker.
 *
 * The list is the same Monaco language set `languageOf` can produce, so
 * switching a file keeps syntax highlighting rather than dropping to plain
 * text.
 */

/** Language ids offered by the picker, in menu order. */
export const EDITOR_LANGUAGES = [
  'plaintext',
  'markdown',
  'typescript',
  'javascript',
  'json',
  'html',
  'css',
  'scss',
  'less',
  'python',
  'rust',
  'go',
  'java',
  'c',
  'cpp',
  'csharp',
  'ruby',
  'php',
  'shell',
  'yaml',
  'ini',
  'sql',
  'swift',
  'kotlin',
  'dockerfile',
] as const

/** Display names for the ids above; Monaco's own ids stay lowercase. */
const LABELS: Readonly<Record<string, string>> = {
  plaintext: 'Plain Text',
  markdown: 'Markdown',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  less: 'Less',
  python: 'Python',
  rust: 'Rust',
  go: 'Go',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  ruby: 'Ruby',
  php: 'PHP',
  shell: 'Shell',
  yaml: 'YAML',
  ini: 'INI',
  sql: 'SQL',
  swift: 'Swift',
  kotlin: 'Kotlin',
  dockerfile: 'Dockerfile',
}

/**
 * Human label of one Monaco language id.
 * @param id - language id such as `markdown`.
 * @returns the product-facing name, falling back to a capitalised id.
 */
export function languageLabel(id: string): string {
  const known = LABELS[id]
  if (known !== undefined) return known
  const first = id.slice(0, 1)
  return first === '' ? 'Plain Text' : first.toUpperCase() + id.slice(1)
}
