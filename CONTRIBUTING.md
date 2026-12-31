# Contributing to Lemmie Just Get That

Found a bug? The most useful report is a short sequence of steps we can repeat in the [sample website](examples/website). Include what you expected, what happened, your browser and OS, and the preview width. For an app-specific problem, include the framework and a small example with fictional data.

Keep editor URLs private. The part after `#` grants access to the session. Remove local paths, private page content and credentials from screenshots and logs. Leave draft files, submitted batches and browser storage out of issues and pull requests.

## Run a local copy

Use Node.js 22.13 or newer and npm on macOS or Linux. Run these commands from the repository root. They leave your installed agent skills alone.

```sh
npm ci
npx playwright install chromium
npm run build
```

For an isolated demo, use a fresh terminal. These settings give the demo its own drafts and a free port, and prevent it from sending changes to a Paseo conversation.

```sh
export VISUAL_EDIT_HOME="$(mktemp -d)"
unset PASEO_CLI PASEO_AGENT_ID
npm run demo -- --port 0
```

Open the full **Editor** link. Change the headline, switch to Mobile and try Undo. Use **Preview** to check that the page still works. In the same terminal, stop the demo with `npm run visual-edit -- stop --cwd examples/website`. Rebuild and restart after changing the editor or bridge.

## Find the right place to make a change

| Area | Source |
| --- | --- |
| Toolbar, properties and history | [Editor](packages/editor/src) and its [UI conventions](packages/editor/AGENTS.md) |
| Selection, gestures and draft replay inside the page | [Bridge](packages/bridge) and [edit messages](packages/protocol.ts) |
| Project discovery, proxy, saved edits and delivery | [Server](packages/server) and [CLI](packages/cli) |
| Responsive checks and screenshots | [Audit](packages/audit) |
| Instructions shared by Codex and Claude Code | [Visual Edit skill](.agents/skills/visual-edit) |

## Test your change

`npm test` builds the project and runs the core suite. For a faster feedback loop, rebuild and run a focused test such as `node --test tests/bridge.test.mjs`. Add a regression test near the behavior you changed. Browser tests can use [the session helpers](tests/helpers.mjs) for isolated state and cleanup.

| If you changed | Additional checks |
| --- | --- |
| Editor UI | Run `npx astryx doctor --built dist/editor` and try the interaction at desktop and mobile widths. |
| Framework support or proxy behavior | Run `npm ci --prefix tests/fixtures/workspace` once, then `npm run test:frameworks` for the React, Vue and Next.js examples and production builds. |
| Skill discovery | Run `npm run test:clients` with both `codex` and `claude` on your PATH. |

## Open a pull request

Describe the user-visible change, link any related issue and list the checks you ran or skipped. For visual changes, include a screenshot or short recording with the preview width. Update the [README](README.md) if a command or interaction changed.
