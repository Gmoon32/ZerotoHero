import { build } from 'esbuild'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { assertHostClosed } from './assert-host-closed.mjs'
import { stagePath } from './stage-path.mjs'
const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const out = stagePath()
await assertHostClosed(out)
await mkdir(out, { recursive: true })
for (const name of ['sidecar', 'worker'])
  await build({
    entryPoints: [resolve(here, `src/${name}.ts`)],
    outfile: resolve(out, `${name}.cjs`),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['playwright', 'playwright-core'],
    target: 'node22',
  })
// Only remove the exact generated UI directory; preserve executable and sidecar.
const uiOutput = resolve(out, 'ui')
await rm(uiOutput, { recursive: true, force: true })
await cp(resolve(here, '../../packages/ui/dist'), uiOutput, {
  recursive: true,
})
await mkdir(resolve(out, 'runtime'), { recursive: true })
const runtimeTarget = resolve(out, 'runtime/node.exe')
const hashFile = async (file) => {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
// Windows locks node.exe while the app runs. Do not replace an identical runtime.
const identicalRuntime = await Promise.all([hashFile(process.execPath), hashFile(runtimeTarget)])
  .then(([source, destination]) => source === destination)
  .catch(() => false)
if (!identicalRuntime) await cp(process.execPath, runtimeTarget)
await cp(
  resolve(here, 'licenses/node-LICENSE.txt'),
  resolve(out, 'runtime/LICENSE.txt'),
)
await mkdir(resolve(out, 'licenses'), { recursive: true })
for (const name of ['LICENSE.txt', 'NOTICE.txt'])
  await cp(
    resolve(here, 'licenses', 'WebView2-' + name),
    resolve(out, 'licenses', 'WebView2-' + name),
  )
for (const name of ['bevietnampro-OFL.txt', 'lora-OFL.txt'])
  await cp(
    resolve(here, '../../packages/ui/src/assets/fonts', name),
    resolve(out, 'licenses', name),
  )
for (const name of ['playwright', 'playwright-core'])
  await cp(
    dirname(require.resolve(`${name}/package.json`)),
    resolve(out, `node_modules/${name}`),
    { recursive: true },
  )
await writeFile(
  resolve(out, 'runtime/NOTICE.txt'),
  'Node.js runtime: https://nodejs.org/en/about/previous-releases\nSee node_modules/playwright*/LICENSE and NOTICE for dependency licenses.\nWebView2 Evergreen Runtime is installed separately; no browser engine is bundled.\n',
)
console.log(`WebView2 resources prepared: ${out}`)
