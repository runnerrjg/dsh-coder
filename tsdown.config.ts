/**
 * Build both halves of the plugin.
 *
 * - `lib/index.js` is the Cordis host plugin the inserted Loader row imports.
 * - `lib/client.js` is the browser bundle the dsh client module table serves
 *   at `/plugins/??dsh-coder/client.js`. It is a CommonJS closure factory, so
 *   only platform modules stay external; everything else is inlined.
 */
import { defineConfig } from 'tsdown'
import { PLATFORM_MODULES, inlineCssPlugin } from './scripts/shared.ts'

const platform = new Set(PLATFORM_MODULES)
const isPlatformModule = (specifier: string): boolean => platform.has(specifier)

const ID = 'dsh-coder'

export default defineConfig([
  {
    name: `${ID}/host`,
    entry: { index: 'src/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    dts: false,
    clean: false,
    sourcemap: true,
    deps: {
      neverBundle: ['node:fs/promises', 'node:path', 'node:crypto', 'node:url'],
    },
    outputOptions: { entryFileNames: 'index.js' },
  },
  {
    name: `${ID}/client`,
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: ['cjs'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    clean: false,
    sourcemap: true,
    minify: { compress: true, mangle: true },
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    },
    deps: {
      neverBundle: isPlatformModule,
      alwaysBundle: (specifier: string) => !isPlatformModule(specifier),
    },
    plugins: [inlineCssPlugin()],
    outputOptions: {
      entryFileNames: 'client.js',
      // The dsh loader serves exactly one artifact per package, so Monaco's
      // lazy language chunks must be inlined instead of split.
      inlineDynamicImports: true,
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: 'return module.exports; } });',
    },
  },
])
