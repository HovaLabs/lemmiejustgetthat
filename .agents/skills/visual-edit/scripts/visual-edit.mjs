#!/usr/bin/env node
// Node resolves symlinks to the checkout, while the caller's working directory stays in the target app.
await import('../../../../packages/cli/index.mjs')
