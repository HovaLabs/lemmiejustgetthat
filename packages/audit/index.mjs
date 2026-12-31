import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { localUrl } from '../server/project.mjs'
import { inspect } from './inspect.mjs'

const {values: args, positionals: [phase]} = parseArgs({
  args:process.argv.slice(3), allowPositionals:true,
  options:{cwd:{type:'string'},id:{type:'string'},route:{type:'string',multiple:true},
    widths:{type:'string'}, 'storage-state':{type:'string'}}
})
if (!['before','after'].includes(phase)) throw Error('Usage: visual-edit audit before|after [--id ID] [--widths 640,960] [--route /path]')
const cwd = resolve(args.cwd ?? process.cwd())
const run = (...cmd) => JSON.parse(execFileSync(process.execPath,[join(import.meta.dirname,'../cli/index.mjs'), ...cmd],{cwd,encoding:'utf8',maxBuffer:32*1024*1024}))
const batch = run('changes', ...(args.id ? ['--id',args.id] : []))
const session = run('status','--json')
const target = localUrl(session.targetUrl)
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,20)
const dir = join(process.env.VISUAL_EDIT_HOME || join(homedir(),'.local/state/visual-edit'),'audits',hash(batch.cwd + '/' + batch.id))
await mkdir(dir, {recursive:true,mode:0o700})
const baselineFile = join(dir,'before.json')
const baseline = phase === 'after' ? JSON.parse(await readFile(baselineFile,'utf8').catch(() => {
  throw Error('Capture a baseline with audit before prior to editing source.')
})) : null
const widths = new Set([320,390,430,768,1024,1440,1920,...(baseline?.widths || []),
  ...batch.edits.map(e=>e.viewport.width), ...(args.widths?.split(',').map(Number) || [])])
const routes = new Set([...batch.edits.map(e=>e.target.route), ...(args.route || []), ...(baseline?.routes || [])])
for (const width of widths) if (!Number.isInteger(width) || width < 100 || width > 4096) throw Error('Invalid width: ' + width)
for (const route of routes) {
  if (typeof route !== 'string' || !route.startsWith('/') || new URL(route, target).origin !== target.origin) throw Error('Invalid route')
}
const report = { id:batch.id, widths:[...widths].sort((a,b)=>a-b), routes:[...routes], results:[] }
function changedPixels(before,after) {
  const a = PNG.sync.read(before), b = PNG.sync.read(after)
  const width = Math.min(a.width,b.width), height = Math.min(a.height,b.height)
  // A new overflow can change a full-page capture's dimensions. Compare by
  // coordinates and count areas outside the intersection as changed.
  let changed = a.width*a.height + b.width*b.height - 2*width*height
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const i = 4*(y*a.width+x), j = 4*(y*b.width+x)
    if (Math.abs(a.data[i]-b.data[j]) + Math.abs(a.data[i+1]-b.data[j+1]) + Math.abs(a.data[i+2]-b.data[j+2]) > 36) changed++
  }
  return changed
}
const browser = await chromium.launch()
try {
  const context = await browser.newContext({reducedMotion:'reduce',storageState:args['storage-state']})
  await context.route('**/*', route => {
    const req = route.request()
    if (req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame() &&
        new URL(req.url()).origin !== target.origin) return route.abort()
    return route.continue()
  })
  for (const route of routes) for (const width of report.widths) {
    const page = await context.newPage()
    const height = batch.edits.find(e => e.viewport.width === width && e.target.route === route)?.viewport.height || (width < 768 ? 844 : 900)
    const file = phase + '-' + hash(route) + '-' + width + '.png'
    const result = {route,width,height,file}
    report.results.push(result)
    try {
      await page.setViewportSize({width,height})
      const response = await page.goto(new URL(route,target).href,{waitUntil:'load',timeout:20000})
      if (!response?.ok()) throw Error('HTTP ' + response?.status())
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(200)
      Object.assign(result,await page.evaluate(inspect))
      if (page.url() !== new URL(route,target).href) result.issues.push({kind:'navigation redirected', element:'document'})
      const shot = await page.screenshot({path:join(dir,file),fullPage:true,animations:'disabled',timeout:15000})
      const old = baseline?.results.find(r => r.route === route && r.width === width)
      if (old && !old.error) {
        result.changedPixels = changedPixels(await readFile(join(dir,old.file)),shot)
        result.newIssues = result.issues.filter(issue => !old.issues.some(prev =>
          prev.element === issue.element && prev.kind === issue.kind))
      }
    } catch (error) {
      result.error = error.message.split('\n')[0]
      process.exitCode = 1
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
const path = join(dir,phase+'.json')
await writeFile(path,JSON.stringify(report,null,2),{mode:0o600})
console.log(JSON.stringify({path,results:report.results.map(({route,width,error,issues,newIssues,changedPixels}) =>
  ({route,width,error,issues:issues?.length,newIssues:newIssues?.length,changedPixels}))},null,2))
