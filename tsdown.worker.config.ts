/**
 * Bundle the Monaco editor worker as a standalone IIFE artifact. The build
 * script inlines its text into `src/client/editor/worker.source.ts`, and the
 * client bundle turns it into a Blob URL at runtime so no extra route or
 * package asset handoff is needed.
 */
import { defineConfig } from 'tsdown'

export default defineConfig({
  name: 'dsh-coder/worker',
  entry: { 'editor.worker': 'src/client/editor/worker-entry.ts' },
  outDir: 'build',
  format: ['iife'],
  platform: 'browser',
  target: 'es2022',
  dts: false,
  clean: false,
  // The worker starts itself on import, so nothing may be tree-shaken away,
  // and the package default would otherwise externalize Monaco.
  treeshake: false,
  deps: { alwaysBundle: [/monaco-editor/] },
  minify: { compress: true, mangle: true },
  sourcemap: false,
  outputOptions: { entryFileNames: 'editor.worker.js' },
})
