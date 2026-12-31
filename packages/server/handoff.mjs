import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

// Only the launcher can choose a conversation. The browser supplies neither
// the CLI nor the destination. Keep page text, notes and assets in the batch.
export function paseoSender({PASEO_CLI: cli, PASEO_AGENT_ID: agent} = process.env) {
  if (!cli || !isAbsolute(cli) || !agent || !/^[a-z0-9][a-z0-9_-]+$/i.test(agent)) return null
  return async (id, cwd) => {
    const prompt = [
      'Use the visual-edit skill to apply submitted batch ' + id + ' in the local project ' + JSON.stringify(cwd) + '.',
      'In that directory, claim it once with visual-edit wait --id ' + id + ' --timeout 10 before editing.',
      'If it is already claimed or no longer current, stop. Apply the edits, verify responsive layouts and report completion to the editor.'
    ].join(' ')
    const {stdout} = await run(cli, ['send', '--json', '--behavior', 'queue', '--no-wait', agent, prompt], {
      timeout: 15000, maxBuffer: 128 * 1024
    })
    const receipt = JSON.parse(stdout)
    const status = receipt.status ?? receipt.Status
    const recipient = receipt.agentId ?? receipt['AGENT ID'] ?? receipt.AgentId
    if (recipient !== agent || !['queued','sent'].includes(status)) throw Error('Unconfirmed agent delivery')
  }
}
