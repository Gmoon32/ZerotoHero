/**
 * Browser stub for node:fs / node:path / node:os when bundled for UI web build.
 * FileSetStore stays in the Node sidecar; renderer code never calls filesystem APIs.
 */
export const existsSync = () => false
export const mkdirSync = () => {}
export const readFileSync = () => ''
export const writeFileSync = () => {}
export const renameSync = () => {}
export const unlinkSync = () => {}
export const readdirSync = () => []
export const statSync = () => ({ isDirectory: () => false, isFile: () => false } as unknown as ReturnType<typeof import('node:fs').statSync>)
export const join = (...parts: string[]) => parts.join('/')
export const dirname = (p: string) => p.split('/').slice(0, -1).join('/') || '.'
export const resolve = (...parts: string[]) => parts.join('/')
export const basename = (p: string) => p.split('/').pop() ?? ''
export const extname = (p: string) => {
  const b = p.split('/').pop() ?? ''
  const idx = b.lastIndexOf('.')
  return idx >= 0 ? b.slice(idx) : ''
}
export const homedir = () => '/tmp'
export const tmpdir = () => '/tmp'
export const platform = () => 'web'
export const arch = () => 'x64'
export const release = () => ''
export const type = () => 'Browser'
export default {}
