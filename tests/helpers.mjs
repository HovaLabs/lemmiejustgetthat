import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve, join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'

export const exec = promisify(execFile)
export const root = resolve(import.meta.dirname,'..')
export async function isolated(t) {
  const home = await mkdtemp(join(tmpdir(),'visual-edit-test-'))
  return home
}
export async function session(t,cwd,home, launchEnv = {}) {
  async function cli(...args) {
    const {stdout} = await exec(process.execPath,[join(root,'packages/cli/index.mjs'),...args],{
      cwd, env:{...process.env, PASEO_CLI:undefined, PASEO_AGENT_ID:undefined, ...launchEnv, VISUAL_EDIT_HOME:home, NEXT_TELEMETRY_DISABLED:'1'},
      timeout:100000,maxBuffer:1024*1024*8
    })
    return JSON.parse(stdout)
  }
  const info = await cli('start','--json','--port','0')
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    await cli('stop')
    await rm(home,{recursive:true,force:true})
  })
  const page = await browser.newPage({viewport:{width:1440,height:960}})
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(info.editorUrl)
  const app = page.frameLocator('iframe[title="Website preview"]')
  await app.locator('visual-edit-overlay').waitFor({state:'attached'})
  return {info, cli, page, app, errors, button:name => page.getByRole('button',{name,exact:true})}
}
