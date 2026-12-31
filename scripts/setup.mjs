import { homedir } from 'node:os'
import { resolve, dirname, join } from 'node:path'
import { lstat, mkdir, readlink, symlink, unlink } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  client: { type: 'string', default: 'both' },
  remove: { type: 'boolean' },
  home: { type: 'string', default: homedir() }
} })
if (!['both','codex','claude'].includes(values.client)) throw Error('Choose --client codex, claude or both')
const repo = resolve(import.meta.dirname, '..')
const skill = join(repo, '.agents/skills/visual-edit')
const links = [
  ['.local/bin/visual-edit', join(repo, 'packages/cli/index.mjs')],
  ...(values.client !== 'claude' ? [['.agents/skills/visual-edit', skill]] : []),
  ...(values.client !== 'codex' ? [['.claude/skills/visual-edit', skill]] : [])
].map(([path,target]) => ({ path: resolve(values.home,path), target }))
// Preflight every destination before touching any of them. Never displace an existing installation.
for (const link of links) {
  const {path,target} = link
  const info = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e })
  link.exists = !!info
  if (info && (!info.isSymbolicLink() || resolve(dirname(path), await readlink(path)) !== target)) {
    throw Error('An unrelated file already exists at ' + path + '. It was left untouched.')
  }
}
for (const {path,target,exists} of links) {
  if (values.remove) {
    if (exists) await unlink(path)
  } else if (!exists) {
    await mkdir(dirname(path), {recursive:true})
    await symlink(target, path, target === skill ? 'dir' : 'file')
  }
  console.log(values.remove ? 'Unlinked' : 'Linked', path)
}
if (!values.remove) console.log('Start a new agent session to discover visual-edit. Keep this checkout in place.')
