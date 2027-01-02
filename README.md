<h1 align="center">
  <img src="docs/images/readme-logo.svg" alt="Lemmie Just Get That" width="380">
</h1>

<p align="center"><strong>You edit the page. Your agent edits the code.</strong></p>

<p align="center">
  <a href="#quick-start"><img src="docs/images/install.svg" alt="Install with npm run setup"></a>
  <a href="#quick-start"><img src="docs/images/node.svg" alt="Node.js 22.13 or newer"></a>
  <a href="#open-your-project"><img src="docs/images/agents.svg" alt="Works with Codex and Claude Code"></a>
  <a href="#license"><img src="docs/images/license.svg" alt="MIT License"></a>
</p>

**Lemmie Just Get That** is a local visual editor for new and existing websites. Move a button, rewrite a headline or resize an image right in your browser. Click **Apply to AI** and your coding agent updates the original components and checks the layout across screen sizes.

![Editor walkthrough showing image and text edits, a theme color token, a curved underline, named layers, Auto layout, mobile preview, notes and Apply to AI.](docs/images/editor-demo.gif)

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#try-the-demo">Try the demo</a> ·
  <a href="#follow-along-with-the-gif">Follow the GIF</a> ·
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

Open the **Editor** URL, including everything after `#`. The **App** URL shows the original website.

A demo launched from a terminal can save edits without an agent connected. To try the full handoff, ask your agent to open `examples/website` with the visual-edit skill. You can also try the [dog grooming page](examples/dog-landing-page) with `npm run visual-edit -- start --cwd examples/dog-landing-page`.

Stop the main demo with `npm run visual-edit -- stop --cwd examples/website`.

### Follow along with the GIF

1. **Edit the headline.** Drag a corner of the computer image to resize it. Double-click the blue word “website,” type “canvas,” and press Enter.
2. **Pick a color token.** Open the swatch beside **Text color** in Properties. Choose **Orange** to link the text to the site's `--orange` CSS variable. If the theme changes that token, the text follows. For a one-off color, use the custom picker or enter a CSS value.
3. **Select the FAQ rows.** Open **Layers** and search for `Details`. Under **Faq**, click the first **Details** layer and Shift-click the other two. Each contains a question and its answer.
4. **Create an Auto layout.** Click **Auto layout** or press **Shift+A** on the canvas. The three rows keep their widths inside a new column. You can also choose **Row** or **Grid** in Properties.
5. **Name the frame.** In **Layers**, double-click **Frame**, type `FAQ list` and press Enter. Search for that name to find the whole list again. Names and locks stay in the current editor tab and leave the page's HTML unchanged.
6. **Adjust spacing and order.** Drag a pink handle between rows to change the gap, or drag one at the edge to adjust padding. Click a question and press **↑** or **↓** to move it with its answer. Use **←** or **→** in a horizontal row.
7. **Check the result.** Switch to **Mobile** and choose **Preview** to open an answer. Return to **Edit** to pin a note, review **Changes** and click **Apply to AI** when ready.

## Editing tools

![The selected computer image has resize handles and a layer menu. In Properties, a note asks the agent to place the image below the headline on phones and keep the keyboard visible.](docs/images/editing-tools.png)

| What you want to do | How to do it |
| --- | --- |
| Edit copy or add content | Double-click text, or choose **Add text** or **Add image** in the bottom toolbar and click to place the new item. |
| Draw a line | Choose **Draw line** and drag across the page. Hold Shift to snap to 45° increments. Drag either endpoint to adjust the line, or set its length, thickness, color and opacity in **Properties**. |
| Shape a curve | Double-click anywhere on a line or curve to add a point. Drag a round dot to move it. Click any dot to reveal its square curve handles. Drag a handle to bend the line, or hold Option or Alt to adjust one side independently. |
| Resize text | Drag either bottom corner to scale the type. Drag the left or right handle to change the box width and rewrap the text at the same font size. |
| Select multiple elements | Drag on empty space to enclose elements or **Shift-click** to toggle them individually. Drag, nudge, change shared properties or delete the selection together. **Undo** reverses the whole action. Press **Esc** to clear the selection. |
| Measure and position | Hold **Option** or **Alt** and hover to see distances. Drag to reorder, or choose **Free move** for precise placement. Pink guides show alignment and equal spacing. Hold **Ctrl** to bypass snapping. |
| Arrange a selection | Select two or more elements to align edges or centers in **Properties**. Select at least three to distribute them horizontally or vertically. |
| Duplicate | Press **⌘D** or **Ctrl+D**, choose **Duplicate** in the context menu, or hold **Option** or **Alt** while dragging a copy into place. |
| Organize layers | Open **Layers** in the bottom toolbar to search, select, reorder, hide or lock elements. Drop a layer on a container to move it inside. Double-click a name to rename it. Names and locks stay in the editor tab. Right-click on the canvas to change stacking order. |
| Group elements | Press **⌘G** or **Ctrl+G** to move a selection as one unit. Add **Shift** to ungroup. Use **Layers** to select an individual child. |
| Make a frame | Press **F** and drag a rectangle, or click to place the default frame. Add elements to the frame on the canvas or move them inside via **Layers**. |
| Create a responsive layout | Press **Shift+A** to wrap the selection or turn a container into an Auto layout. Choose **Row**, **Column** or **Grid**, set alignment and wrapping, and drag the pink handles for padding and gaps. Open **Sizing & constraints** to set fixed, hug or fill sizing and minimum or maximum dimensions. |
| Pick a color | Open the swatch beside text, background, border or line color. Choose a theme color to follow the site's CSS variable, or pick a custom color, enter a CSS value and adjust opacity. |
| Replace an image | Right-click the image and choose **Replace image**, or use the same button in **Properties**. |
| Delete an element | Select it and press **Delete** or **Backspace**. Use **Undo** to bring it back. |
| Resize a photo | Drag a corner to scale the frame or an edge to change one dimension. The image keeps its proportions. Adjust **Crop X** and **Crop Y** or choose **Contain**. |
| Refine the design | Use **Properties** for typography, colors, borders, shadows, spacing and layout. Choose **Add note** to pin an instruction to a specific element. |
| Limit a change | Start with **This instance**, or request matching elements on the page or across the app. Choose **Mobile only**, **Tablet only** or **Desktop only** for a device-specific edit. |
| Review a draft | Open **Changes** to revisit an edit. **Undo all changes** restores the original page. Click **Redo** once to bring the whole draft back, even after a refresh. |

The preview follows your browser width. **Tablet** starts at 768px and **Desktop** at 1024px. A preset or custom width stays selected until you resize the window horizontally. Opening Properties or changing the window height keeps your chosen width.

<details>
<summary>Keyboard shortcuts and upload limits</summary>

- In Auto layout, use **← / →** in a row or **↑ / ↓** in a column to move selected items one place. Clicking text inside an item works too. For example, moving an FAQ question also moves its answer. Grids follow their auto-flow direction. Perpendicular arrows nudge by 1 px. Use **Free move** to nudge in any direction or hold **Shift** for 10 px steps.
- In Layers, use the arrow keys to navigate, Space to select, F2 to rename and Alt+Up or Alt+Down to reorder siblings.
- Drag a padding handle with Option or Alt to adjust opposite sides together or with Shift to adjust all sides. Shift-drag a gap to change both axes.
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
