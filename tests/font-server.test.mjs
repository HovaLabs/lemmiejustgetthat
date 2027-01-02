import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draft } from '../packages/server/state.mjs'
import { exec, root } from './helpers.mjs'

const demo = join(root, 'examples/website/brand.woff2')
const outfit = join(root, 'node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2')

test('authenticated font catalog includes unused assets and excludes private, generated and malformed files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'edit-fonts-'))
  const cwd = join(dir, 'site')
  const cli = (...args) => exec(process.execPath, [join(root, 'packages/cli/index.mjs'), ...args], {
    cwd, env:{...process.env, VISUAL_EDIT_HOME:join(dir, 'private'), PASEO_CLI:undefined, PASEO_AGENT_ID:undefined}
  })
  t.after(async () => {
    await cli('stop').catch(() => {})
    await rm(dir, {recursive:true, force:true})
  })
  await mkdir(join(cwd, 'app', 'fonts'), {recursive:true})
  await writeFile(join(cwd, 'index.html'), '<h1>Hello</h1>')
  await copyFile(demo, join(cwd, 'brand.woff2'))
  await copyFile(outfit, join(cwd, 'app/fonts/Unused type.WOFF2'))
  await copyFile(outfit, join(cwd, 'copy.woff2'))
  await writeFile(join(cwd, 'broken.ttf'), 'oops')
  await copyFile(demo, join(dir, 'outside.woff2'))
  await symlink(join(dir, 'outside.woff2'), join(cwd, 'link.woff2'))
  await symlink(dir, join(cwd, 'other'))
  for (const name of ['node_modules', 'dist', 'build', '.hidden', 'vendor']) {
    await mkdir(join(cwd, name))
    await copyFile(demo, join(cwd, name, 'brand.woff2'))
  }

  const {stdout} = await cli('start', '--port', '0', '--json')
  const {origin, hash} = new URL(JSON.parse(stdout).editorUrl)
  const api = (path, method = 'GET') => fetch(origin + '/api/' + path, {
    method, headers:{authorization:'Bearer ' + hash.slice(1)}
  })
  const asset = path => api('font?path=' + encodeURIComponent(path))
  for (const [path, method] of [['fonts','GET'], ['font?path=brand.woff2','GET'], ['local-fonts','POST']]) {
    assert.equal((await fetch(origin + '/api/' + path, {method})).status, 401)
  }
  // A restored draft requests font bytes before opening the picker.
  const response = await asset('app/fonts/Unused type.WOFF2')
  assert.equal(response.headers.get('content-type'), 'font/woff2')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(outfit))
  const catalog = await (await api('fonts')).json()
  const unused = {family:'Outfit', weight:'100 900', style:'normal'}
  assert.deepEqual(catalog, [
    {...unused, path:'app/fonts/Unused type.WOFF2'},
    {family:'Bricolage Grotesque 96pt ExtraBold', path:'brand.woff2', weight:'200 800', style:'normal'},
    {...unused, path:'copy.woff2'}
  ])
  for (const path of ['../outside.woff2', '/etc/hosts', 'broken.ttf', 'link.woff2', 'other/outside.woff2',
    '.hidden/brand.woff2', 'dist/brand.woff2', 'index.html', 'missing.otf']) {
    assert.equal((await asset(path)).status, 404, path)
  }
  await rm(join(cwd, 'brand.woff2'))
  await symlink(join(dir, 'outside.woff2'), join(cwd, 'brand.woff2'))
  await writeFile(join(cwd, 'copy.woff2'), 'invalidated')
  assert.equal((await asset('brand.woff2')).status, 404)
  assert.equal((await asset('copy.woff2')).status, 404)
  assert.deepEqual(await (await api('fonts')).json(), [catalog[0]])
  assert.equal((await api('local-fonts')).status, 405)
  const local = await api('local-fonts', 'POST')
  if (local.status === 503) assert.match((await local.json()).error, /installed fonts/)
  else {
    assert.equal(local.status, 200)
    const names = await local.json()
    assert.ok(names.every(name => typeof name === 'string' && name.trim()))
    assert.equal(names.length, new Set(names).size)
  }
})

test('font descriptors in drafts and redo cannot reference arbitrary files', () => {
  const file = {path:'fonts/Display.woff2', family:'Display', weight:'200 800', style:'normal'}
  const edit = {
    id:'test', target:{route:'/', selector:'h1'}, scope:'instance', device:'adaptive', viewport:{width:800,height:600},
    change:{kind:'style', styles:{'font-family':'Display'}, fontFiles:[file]}
  }
  assert.deepEqual(draft({edits:[edit]}).edits, [edit])
  for (const patch of [{path:'../outside.ttf'}, {path:'/etc/private.otf'}, {path:'photo.jpg'}, {weight:'900 100'},
    {weight:'invalid'}, {style:'fake'}, {family:''}, {path:'node_modules/test.ttf'}]) {
    const invalid = {...edit, change:{...edit.change, fontFiles:[{...file, ...patch}]}}
    assert.throws(() => draft({edits:[], redo:[invalid]}), /Invalid project font/)
  }
})
