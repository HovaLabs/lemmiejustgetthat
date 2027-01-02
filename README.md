<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lemmie-just-get-that-dark.svg">
    <img src="brand/lemmie-just-get-that.svg" alt="Lemmie Just Get That" width="340">
  </picture>
</h1>

<p align="center"><strong>You edit the page. Your agent edits the code.</strong></p>

<p align="center">
  <a href="#quick-start"><img src="docs/images/install.svg" alt="Install with npm run setup"></a>
  <a href="#quick-start"><img src="docs/images/node.svg" alt="Node.js 22.13 or newer"></a>
  <a href="#open-your-project"><img src="docs/images/agents.svg" alt="Works with Codex and Claude Code"></a>
  <a href="#license"><img src="docs/images/license.svg" alt="MIT License"></a>
</p>

**Lemmie Just Get That** is a local visual editor for new and existing websites. Move a button, rewrite a headline or resize an image right in your browser. Click **Apply to AI** and your coding agent updates the original components and checks the layout across screen sizes.

![A user resizes a computer image, changes “website” to “canvas,” checks the mobile layout, draws a curved underline and clicks Apply to AI.](docs/images/editor-demo.gif)

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#try-the-demo">Try the demo</a> ·
  <a href="#editing-tools">Editing tools</a> ·
  <a href="#compatibility">Compatibility</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

## Quick start

Use **Node.js 22.13+** and **npm** on macOS or Linux. Install once in the editor checkout. Your own app keeps its existing dependencies and development setup.

```sh
git clone https://github.com/HovaLabs/lemmiejustgetthat.git
cd lemmiejustgetthat
npm ci
npm run setup
```

Setup builds the editor, installs Chromium for Playwright and links the `visual-edit` skill into Codex and Claude Code. Keep this checkout in place. If your shell can't find `visual-edit`, add `export PATH="$HOME/.local/bin:$PATH"` to your shell profile and open a new terminal.

### Open your project

Start a fresh **Codex** or **Claude Code** session in the project you want to edit. Ask for a specific route or a new page.

> Let me play around with the pricing page in apps/web.

> Build a landing page for a dog groomer and open the visual editor.

You can also invoke `$visual-edit` in Codex or `/visual-edit` in Claude Code. Open the full **Editor** link your agent gives you. Use **Edit** to make changes and **Preview** to follow links, open menus or try a different application state.

When you're ready, click **Apply to AI**. Keep the agent session open while it updates the source and checks the result. The editor refreshes when the agent finishes. The editor uses your existing coding agent and needs no separate AI API key.

<details>
<summary>Install for one agent, use a local checkout or remove the links</summary>

To install for one agent, replace `npm run setup` with `npm run setup -- --client codex` or `npm run setup -- --client claude`. The default creates links in `~/.agents/skills`, `~/.claude/skills` and `~/.local/bin`. Setup leaves unrelated files alone.

To run the demo without installing links, run `npm ci`, `npx playwright install chromium` and `npm run build` from this checkout.

To remove the links, run `node scripts/setup.mjs --remove` with the same client selection you used for setup. Your projects and saved drafts stay in place.

</details>

## Try the demo

From the editor checkout, run the [sample website](examples/website) locally.

```sh
npm run demo
```

Open the **Editor** URL, including everything after `#`. The **App** URL shows the original website. Double-click the blue word “website,” type “canvas,” then drag a corner of the computer image. Choose **Mobile** to see how the page wraps.

A demo launched from a terminal can save edits without an agent connected. To try the full handoff, ask your agent to open `examples/website` with the visual-edit skill. You can also try the [dog grooming page](examples/dog-landing-page) with `npm run visual-edit -- start --cwd examples/dog-landing-page`.

Stop the main demo with `npm run visual-edit -- stop --cwd examples/website`.

## Editing tools

![The selected computer image has resize handles and a layer menu. In Properties, a note asks the agent to place the image below the headline on phones and keep the keyboard visible.](docs/images/editing-tools.png)

| What you want to do | How to do it |
| --- | --- |
| Edit copy or add content | Double-click text, or choose **Add text** or **Add image** in the bottom toolbar and click to place the new item. |
| Draw a line | Choose **Draw line** and drag across the page. Hold Shift to snap to 45° increments. Drag either endpoint to adjust the line, or set its length, thickness, color and opacity in **Properties**. |
| Shape a curve | Double-click anywhere on a line or curve to add a point. Drag a round dot to move it. Click any dot to reveal its square curve handles. Drag a handle to bend the line, or hold Option or Alt to adjust one side independently. |
| Resize text | Drag either bottom corner to scale the type. Drag the left or right handle to change the box width and rewrap the text at the same font size. |
| Select multiple elements | **Shift-click** to add or remove items. Drag, nudge, change shared properties or delete the selection together. **Undo** reverses the whole action. Press **Esc** to clear the selection. |
| Move and layer elements | Drag to reorder. Hold Alt or Option to move freely. Right-click for **Send to front** or **Send to back**. |
| Replace an image | Right-click the image and choose **Replace image**, or use the same button in **Properties**. |
| Delete an element | Select it and press **Delete** or **Backspace**. Use **Undo** to bring it back. |
| Resize a photo | Drag a corner to scale the frame or an edge to change one dimension. The image keeps its proportions. Adjust **Crop X** and **Crop Y** or choose **Contain**. |
| Refine the design | Use **Properties** for typography, colors, borders, shadows, spacing and layout. Choose **Add note** to pin an instruction to a specific element. |
| Limit a change | Start with **This instance**, or request matching elements on the page or across the app. Choose **Mobile only**, **Tablet only** or **Desktop only** for a device-specific edit. |
| Review a draft | Open **Changes** to revisit an edit. **Undo all changes** restores the original page. Click **Redo** once to bring the whole draft back, even after a refresh. |

The preview follows your browser width. **Tablet** starts at 768px and **Desktop** at 1024px. A preset or custom width stays selected until you resize the window horizontally. Opening Properties or changing the window height keeps your chosen width.

<details>
<summary>Keyboard shortcuts and upload limits</summary>

- Use the arrow keys to nudge a selection. Hold Shift for larger steps.
- While placing an item, press Enter to center it or Escape to cancel. While editing text, press Enter to finish or Shift+Enter for a new line.
- New text boxes, images and lines move freely. Use **Properties** to style or remove them.
- Shift-drag an image corner to change both frame dimensions independently. **Add image** and **Replace image** accept PNG, JPEG, GIF, WebP and AVIF files up to 5 MB each.
- Press Shift+F10 with the canvas focused to open the selected element's context menu.

</details>

## Compatibility

The local proxy adds editing tools to the preview while the original app stays available at its own URL. The editor works with rendered HTML, so standard pages need no component tags or framework migration.

| Project | Coverage in this repository |
| --- | --- |
| HTML, CSS and JavaScript | [Static pages](tests/fixtures/static), navigation and both demos |
| React + Vite | [Dashboard](tests/fixtures/workspace/apps/react) with Tailwind CSS and interactive state |
| Next.js | [Pages Router app](tests/fixtures/workspace/apps/next) with a shared header and client navigation |
| Vue + Vite | [Vue app](tests/fixtures/workspace/apps/vue) with scoped CSS |
| Monorepos | [Multi-app workspace](tests/fixtures/workspace) with explicit selection via `--cwd` |
| Nuxt, SvelteKit, Angular, Astro and other DOM-based apps | Try the local URL workflow below. These frameworks don't have dedicated test fixtures here. |

Canvas content, closed shadow roots, cross-origin frames, origin-bound sign-in and restrictive security policies can limit direct editing. Pin a note to an accessible parent or use a page note. Keep the app's security controls in place.

### Connect to a running app

Run the CLI from your app's directory. Choose one start command and use the same working directory or `--cwd` for the rest of the session.

```sh
# Discover a dev, serve or start script, or a static index.html
visual-edit start

# Open a specific route in a monorepo
visual-edit start --cwd apps/web --route /pricing

# Connect to an existing local HTTP server
visual-edit start --url http://localhost:3000/pricing
```

Run `visual-edit status --json` to recover the private link and `visual-edit stop` to end a session. Stopping closes any dev server the editor launched. A server you started separately keeps running.

### How Apply to AI works

1. **Save the intent.** The editor records the route, element, viewport, changes, notes and uploaded assets in a local batch. The preview shows the selected instance, even when you've requested a wider change.
2. **Update the source.** The [skill](.agents/skills/visual-edit/SKILL.md) guides your agent to trace the original component, check shared uses, capture a baseline and apply the edits using your project's conventions.
3. **Check the result.** The agent compares screenshots and page measurements at 320, 390, 430, 768, 1024, 1440 and 1920px, plus edited widths and relevant breakpoints. It reviews overflow, clipping, overlap, image distortion and controls. Signed-in views, dialogs and dynamic states may need extra checks.

<details>
<summary>Delivery, recovery and audit commands</summary>

In Paseo, a connected editor queues the project directory and batch ID for the conversation that launched it. In standalone Codex or Claude Code, the agent runs `visual-edit wait` while you edit. If delivery fails, use **Apply to AI** again to retry the saved batch. If no agent is connected, reopen the project in your coding agent and ask it to pick up the saved submission. Use `visual-edit changes --id ID` to inspect a batch.

The agent claims each submission once, runs `visual-edit audit before --id ID` before editing, then runs `visual-edit verifying --id ID` and `visual-edit audit after --id ID`. The audit accepts `--widths 640,960`, repeated `--route /path` arguments and an authorized Playwright profile via `--storage-state`.

</details>

**Keep your editor link private.** The fragment grants access to the local session. Drafts, batches, uploads, logs and screenshots can contain private data. They live under `~/.local/state/visual-edit` or `VISUAL_EDIT_HOME`. Use trusted local HTTP apps and safe test data. Preview mode can submit real forms.

## Contributing

Found a bug or want to support another framework? The [contributor guide](CONTRIBUTING.md) covers isolated setup, the source layout, tests and what to include in a pull request.

## License

The code and documentation are available under the [MIT License](LICENSE). The demo fonts retain their [SIL Open Font License](examples/website/FONT-LICENSE.txt). See the [artwork notes](examples/ARTWORK.md) and [brand assets](brand/README.md) for the demo illustration and logo.
