/**
 * Shared build helpers for the dsh-coder client bundle.
 *
 * The dsh Web client loads a plugin bundle as one CommonJS closure factory:
 * `window.__ModuleLoader__.load({ id, factory: (require) => { ... } })`.
 * Only the platform modules listed below may stay `require` calls; everything
 * else (monaco, xterm, our own code) is inlined into the artifact.
 */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

/** Platform modules the dsh Web shell already seeds for every client bundle. */
export const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

/**
 * Turn every `*.css` import into a module that pushes its text onto a global
 * bucket. The client plugin installs the bucket as one `<style>` element on
 * first mount, which keeps Monaco's own stylesheets inside our artifact
 * instead of needing a stylesheet handoff from the host.
 * @returns The rolldown/rollup plugin.
 */
/** The plugin hooks this build needs, typed locally to avoid a bundler dep. */
interface CssPlugin {
  name: string
  resolveId(this: CssPluginContext, source: string, importer: string | undefined): Promise<string | null>
  load(this: CssPluginContext, id: string): Promise<string | null>
}

/** Hook context rolldown hands to a plugin. */
interface CssPluginContext {
  resolve(source: string, importer: string | undefined, options: { skipSelf: boolean }): Promise<{ id: string } | null>
  addWatchFile(file: string): void
}

export function inlineCssPlugin(): CssPlugin {
  const PREFIX = '\0dsh-coder-css:'
  return {
    name: 'dsh-coder-inline-css',
    async resolveId(source, importer) {
      if (!source.endsWith('.css') || source.startsWith(PREFIX)) return null
      const resolved = await this.resolve(source, importer, { skipSelf: true })
      if (resolved === null) return null
      // Encode so the virtual id does not end in `.css`, which would make the
      // bundler hand it to its own stylesheet pipeline.
      return PREFIX + Buffer.from(resolved.id).toString('base64url')
    },
    async load(id) {
      if (!id.startsWith(PREFIX)) return null
      const file = Buffer.from(id.slice(PREFIX.length), 'base64url').toString()
      this.addWatchFile(file)
      const text = await readFile(file, 'utf8')
      return [
        `const css = ${JSON.stringify(text)};`,
        `;(globalThis.__dshCoderCss || (globalThis.__dshCoderCss = [])).push(css);`,
        'export default css;',
      ].join('\n')
    },
  }
}

/** Filesystem path of a file URL, used by the build script. */
export function pathOf(url: string | URL): string {
  return fileURLToPath(url)
}
