// Mexerica: `bun scripts/e2e/engine-host-build.ts <outfile>`. The host of `nuphos agent` with the
// Desktop's built-in AI in it (engine-in-host.ts), which only a packaged Desktop has.
import { basename, dirname, resolve } from 'node:path'

const [outfile] = process.argv.slice(2)
const desktop = resolve(import.meta.dirname, '../../apps/desktop')
const built = await Bun.build({
  entrypoints: [resolve(desktop, 'electron/main/local-runtime/cli-host.ts')],
  target: 'node',
  format: 'esm',
  external: ['@napi-rs/keyring', 'unpdf'],
  outdir: dirname(outfile),
  naming: basename(outfile),
  plugins: [
    {
      name: 'engine-in-host',
      setup(build) {
        build.onResolve({ filter: /mexerica\/engine\/vps\.ts$/u }, () => ({
          path: resolve(import.meta.dirname, 'engine-in-host.ts'),
        }))
        build.onLoad({ filter: /src\/mexerica\/availability\.ts$/u }, async ({ path }) => ({
          contents: (await Bun.file(path).text()).replace(
            'MEXERICA_ENGINE_VPS_ENABLED = false',
            'MEXERICA_ENGINE_VPS_ENABLED = true',
          ),
          loader: 'ts',
        }))
      },
    },
  ],
})

if (!built.success) throw new AggregateError(built.logs, 'The host could not be built')
