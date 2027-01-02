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

**Lemmie Just Get That** is a local visual editor for new and existing websites. Compare fonts using your own headline, change a theme color or drag elements into a new layout. Check the result on a phone-sized canvas, then click **Apply to AI**. Your coding agent updates the original components and checks the layout across screen sizes.

![A captioned tour of the editor. Resize and replace a photo, compare project and installed fonts on the headline, pick a theme color, draw a curve, arrange layers and an FAQ layout, then preview on mobile and send a note with Apply to AI.](docs/images/editor-demo.gif)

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

The recording uses the [sample website](examples/website). To follow along, start in **Edit** mode. Use **Undo** to step back after trying a change.

1. **Swap the hero image.** Drag a corner of the computer to resize it. Right-click it, choose **Replace image** and pick [Pip](examples/dog-landing-page/pip.webp). Undo the swap, then drag a side handle to crop the computer.
2. **Compare fonts on the headline.** Double-click the blue word in the headline, type `canvas.` and press **Enter**. Drag a bottom corner to scale it. Open **Font family** to preview the word in the project's Bricolage font. Choose **Enable local fonts** and search for Georgia or another installed family. Click the sample you like.
3. **Style the page.** Open the **Text color** swatch and choose **Orange**. The field now shows the theme color's name. Select the “See how I work” button, set **Radius** to `12` and choose **Sizing & constraints → Width mode → Hug**.
4. **Draw an underline.** Choose **Draw line** and drag under the headline. Double-click the stroke to add a point and pull a square handle to bend it. In **Line color**, try `#244af0` at 85% opacity.
5. **Place and arrange content.** Draw a **Frame**, or use **Add image** to place the [logo](brand/lemmie.png). Try **Free move** and the right-click stacking controls. Choose **Add text**, type a label, then **Option-drag** or **Alt-drag** to copy it. With one label selected, Shift-click the other to align or group them.
6. **Build the FAQ layout.** In **Layers**, search for `Details`. Click the first **Details** row and Shift-click the other two. Use **Auto layout** to compare a grid, row and column. Leave the questions in a column. Double-click **Frame** in Layers to name it `FAQ list`. Lock and unlock it, then hide and show it.
7. **Adjust spacing and order.** Select the FAQ frame. Drag a pink handle between questions to change the gap. Shift-drag an edge handle to adjust all four padding values. Click a question and press **↓** to move it together with its answer.
8. **Check and send.** Switch to **Tablet**, then **Mobile**. In **Preview**, open an answer. Return to **Edit**, select the question, choose **Mobile only** and pin a note with **Add note**. Review **Changes**, try **Undo all changes** and **Redo**, then click **Apply to AI** when you're ready.

## Editing tools

In **Edit**, click an element to open **Properties**. Choose **Select parent** to move from a label to its button or from a heading to its section. Switch to **Preview** to follow links, open a menu or test the page with your draft applied.

[Selection](#select-and-move-elements) · [Text and fonts](#edit-text-and-fonts) · [Colors](#change-colors-and-appearance) · [Images and lines](#add-images-and-draw-lines) · [Shapes](#draw-shapes-and-closed-paths) · [Layout](#build-and-resize-layouts) · [Layers](#organize-layers) · [Screen sizes](#choose-where-changes-apply) · [History](#review-and-apply-a-draft)

![A selected image with resize handles, its right-click menu, a note for the agent and the Image fit control.](docs/images/editing-tools.png)

### Select and move elements

| Action | How |
| --- | --- |
| Select several items | **Shift-click** each item to add or remove it, or drag a rectangle from empty space around the items. Click one item to select it alone. **Esc** clears the canvas selection. |
| Move or reorder | Drag an item between its neighbors to reorder it, or into a compatible list or column to move it there. Choose **Free move** to position it independently. On a touchscreen, drag the selection label to move the item and swipe elsewhere to scroll. |
| Measure and snap | With an item selected, hold **Option** or **Alt** and hover over another item to see distances. Pink guides show alignment and equal spacing. Hold **Ctrl** while moving or resizing to bypass snapping. |
| Nudge | In **Free move**, press an arrow key for 1 px or **Shift+arrow** for 10 px. In **Select**, arrows along a layout's direction reorder items instead. |
| Align or distribute | Select two or more items and use **Align & distribute** to align their edges or centers. Select at least three to distribute them horizontally or vertically. |
| Rotate or flip | Drag just outside a corner to rotate around the center. Hold **Shift** to snap to 15° increments. Under **Transform**, enter an angle, flip horizontally or vertically, or reset the transforms. |
| Scale a group | Select a group and drag a corner. The opposite corner stays fixed as the contents and spacing scale together. You can also enter a percentage under **Transform**. |
| Duplicate | Right-click and choose **Duplicate**, press **⌘D** or **Ctrl+D**, or hold **Option** or **Alt** while dragging a copy into place. |
| Delete | Press **Delete** or **Backspace** with the canvas focused. For multiple items, you can also choose **Delete selection**. **Undo** brings them back together. |

### Edit text and fonts

- **Rewrite copy.** Double-click the words or select them and press **Enter**. Use **Shift+Enter** for a new line, **Enter** to finish or **Esc** to cancel. In the **Copy** field, click away or press **⌘Enter** or **Ctrl+Enter** to save. If a heading contains a link or separately styled words, select the specific text you want to change.
- **Format part of a sentence.** Double-click to edit, then highlight words within a text block, including across styled words and links. The floating toolbar lets you set weight or color, underline, strike through, edit a link or clear formatting. Use **⌘B** for bold, **⌘U** for underline and **⌘K** for a link. On Windows and Linux use **Ctrl** in place of **⌘**. Finish with **Enter** or click away. Switch to **Preview** to follow a link.
- **Add a text box.** Choose **Add text**, click where it belongs and type over the placeholder. On new or existing text boxes, drag either bottom corner to scale the type. Drag a side handle to rewrap the words at the same font size.
- **Style text.** Under **Typography**, set text color, family, size, weight, line height, tracking and alignment. Shift-click several text boxes to change their family or size together. **Mixed** means the selected boxes use different values.
- **Preview font size.** Type a size or use the up and down arrows to see changes immediately on the canvas. Press **Enter** or leave the field to save one undoable change. **Esc** restores each selected item's original size.

Open **Font family** to compare the selected words in each typeface. Search by family name, then click a row or use **↑ / ↓** and **Enter**. The page changes only when you choose a font. **Esc** closes the picker.

| Font source | What to expect |
| --- | --- |
| **Project** | Fonts marked **Project** appear first. They include web fonts registered by the page and WOFF2, WOFF, TTF and OTF files in the project directory. The scan skips dependencies, common build outputs, hidden folders and symlinks. Choosing an unused file tells the agent which asset to register. |
| **Installed** | Click **Enable local fonts** and grant browser access. If the browser lacks that feature, use **Scan installed fonts** on macOS or Linux. Linux requires Fontconfig. Browser privacy settings can limit the fonts you see. The editor keeps the list in memory and applies your choice by name. Visitors without it get the previous fonts as fallbacks. Installed files stay on your computer. |
| **Generic or custom** | Pick a generic family such as `system-ui` or `serif`, or enter a CSS stack such as `"Avenir Next", Arial, sans-serif` in **Custom font family** and click **Apply font**. These options and project fonts remain available if you decline local access. |

#### Put text on a circle or a drawn path

Select a text block, or use **Add text** and finish typing. Open **Text on a path** in Properties.

- **Circle text** centers the words at the top of a circle. Hover over the center or rim to highlight the circle, then drag anywhere inside or along the edge to move it. Drag the diamond to change the angle. Hold **Shift** to snap in 15° steps. Drag the round handle to change the radius.
- **Draw text path** lets you drag a freehand curve anywhere on the canvas. You can also click a line or shape you drew to copy its outline. The lettering has its own editable curve, so you can move or remove the original drawing. Press **Esc** to cancel drawing.
- Drag the points on a drawn path to reshape it. Hover over a point to reveal its square Bézier handles. Hold **Alt** or **Option** to adjust one side independently. **Start (%)** moves the first letter along the path.
- **Orientation** reverses the reading direction. **Baseline (px)** moves the letters perpendicular to the curve. **Fit to path** spreads short text along the full available length. Longer text contracts to fit.

Double-click the letters to edit them on a straight line. Press **Enter** to return to the curve or **Esc** to cancel the text change. **Remove text path** straightens the text and keeps the current words and formatting.

### Change colors and appearance

Click the swatch beside **Text color**, **Background**, **Border color** or **Line color**. Search by name, CSS variable or hex value. The palette includes theme colors and colors sampled from the page.

- Choose a named CSS variable to keep the color linked to the site's theme. Properties shows the linked name. For example, selecting **Orange** in the demo follows `--orange` when the theme changes.
- For a fixed color, type a CSS value into the property field or choose **Transparent**. Under **Custom color**, use the color picker or enter a value, set the color opacity and click **Apply color**.
- Under **Appearance**, adjust corner radius, border width and style, or enter a CSS box shadow such as `0 4px 12px rgb(0 0 0 / 15%)`. **Opacity** fades the whole element, including its children. You can change opacity across a selection.

### Add images and draw lines

Choose **Add image**, pick a PNG, JPEG, GIF, WebP or AVIF up to 5 MB and click to place it. To swap an existing image, choose **Replace image** from its right-click menu or **Properties**.

| Action | How |
| --- | --- |
| Resize and crop | Drag a corner to scale proportionally. Drag an edge to change one dimension or **Shift-drag** a corner to change both independently. Choose **Crop to fill** and adjust **Crop X** and **Crop Y** to position the subject. |
| Fit an image | **Contain** shows the entire image. **Original size** preserves its natural dimensions. **Scale down** shrinks it only when needed. **Stretch** fills the frame and can change the proportions. |
| Draw a stroke | Choose **Draw line** and drag. Hold **Shift** to snap to 45° increments. Move either endpoint or set length, thickness, color and opacity under **Stroke**. |
| Bend a line | Double-click the stroke to add a point. Drag a round point to move it. Click a point to reveal square handles, then drag a handle to bend the curve. Hold **Option** or **Alt** to adjust one side independently. |

While placing a new item, press **Enter** to place it at the center of the viewport or **Esc** to cancel. New text boxes, images and lines move freely.

### Draw shapes and closed paths

Choose **Shapes** next to **Draw line**.

| Tool | How to draw |
| --- | --- |
| Rectangle | Drag to set both dimensions. Hold **Shift** for a square. In Properties, set **Corner radius** to round the corners. |
| Circle | Drag out a circle, then pull a side handle to make an ellipse. |
| Polygon | Drag out a regular polygon. Set **Sides** from 3 to 100. |
| Star | Drag out a five-point star. Drag the diamond toward the center for thinner points or outward for chunkier ones. Set **Points** from 3 to 100 and **Tip angle (°)** for precise control. |
| Pen | Click for straight segments or drag as you place a point to set its curve. With at least three points, click the first point or press **Enter** to close the shape. **Esc** cancels an unfinished path. |

Use **Fill and stroke** to set each paint, stroke width and opacity. The crossed circle removes a paint and **+** restores it. You can select a transparent shape through **Layers**.

Double-click a shape to edit its points. Drag a round point to move it or a square handle to bend the curve. Hold **Option** or **Alt** to move a handle independently. Double-click an edge to add a point, including along the closing segment. Select a point and press **Delete** to remove it. A closed path needs at least three points. Editing points turns a preset shape into a custom path. Press **Esc** to leave point editing.

#### Repeat a shape around a circle

Select any shape or closed path and click **Create repeat** in Properties. The original stays at the top of the circle. Click any copy to select the original. Changes to its points, size, fill and stroke update every copy. The whole repeat occupies one layer.

- **Instances** counts the original and all copies, from 2 to 100. The default is six, spaced evenly.
- **Radius (px)** controls the distance from the circle’s center to each shape’s center. Drag the round handle opposite the original. Hold **Shift** to snap to 10 px.
- **Spacing (°)** sets the clockwise step between neighbors. Drag the square handle, or hold **Shift** while dragging to snap to 15°. Try seven instances at 30° for a semicircle. Click **Even spacing** to fill the circle again.
- **Orientation** turns each copy to **Follow circle** or keeps it aligned with the original using **Keep upright**.

Use **Screen sizes** to give a smaller screen its own radius or count. **Remove repeat** keeps the original shape and all its edits.

### Build and resize layouts

1. **Start with a container.** Choose **Frame** or press **F**, then drag a rectangle or click for the default size. Add content inside it or drag existing layers into it. To arrange existing items, select them and click **Auto layout** or press **Shift+A**. This wraps the selection in a layout frame. On a single container, it arranges the existing children.
2. **Choose the flow.** In **Auto layout**, pick **Row**, **Column** or **Grid**. Use the nine alignment positions, turn on **Wrap** for rows or columns, or set the number of grid columns. Set **Gap** for uniform spacing or adjust **Row gap** and **Column gap** separately on grids and wrapped layouts.
3. **Set spacing.** Drag the pink handles between items for gaps and along the edges for padding. Hold **Shift** to change both gap axes or all four padding sides. Hold **Option** or **Alt** on a padding handle for opposite sides. For exact values, expand **Spacing** for margins and padding. Flex and grid containers show padding under **Auto layout**.
4. **Reorder children.** In **Select**, press **← / →** in a row or **↑ / ↓** in a column to move one place. Grids follow their flow direction. Selecting a label inside a card moves the whole layout item. The perpendicular arrows nudge by 1 px.
5. **Control sizing.** Drag resize handles or enter **Width** and **Height** under **Layout**. Open **Sizing & constraints** to choose **Auto** for browser sizing, **Fixed** to keep a dimension, **Hug** to fit content or **Fill** to use available space. Set minimum and maximum dimensions or choose **Reset limits**.

### Organize layers

- **Find an element.** Open **Layers** and search by name, HTML tag or available component name. Results keep their parent branches visible. Use the arrow keys to navigate and **Space** to toggle a selection.
- **Move a layer.** Drop it above or below another row to reorder it, or on the middle of a container row to move it inside. **Option/Alt + ↑ / ↓** reorders siblings. To change which item overlaps another, right-click on the canvas or press **Shift+F10** and choose **Send to front** or **Send to back**.
- **Group items.** Select at least two and choose **Group** or press **⌘G** or **Ctrl+G**. Drag the group as a unit. Select a child in Layers or hold **⌘** or **Ctrl** while clicking it on the canvas. To release a group or a layout frame created around a selection, choose **Ungroup** or add **Shift** to the shortcut.
- **Name, lock or hide.** Double-click a layer name or press **F2** to rename it. Lock a layer to protect it and its children from edits. Names and locks stay in the editor tab. Hiding or showing a layer records a change in the draft.

### Choose where changes apply

The phone icon changes the preview width. To limit an edit to phones, choose **Mobile only** in Properties before you edit.

- **Check a width.** Choose **Mobile** (390 px), **Tablet** (768 px) or **Desktop** (1440 px), or enter a width from 240 to 3840 px. Toggle **Fit** and **Actual** to inspect the page at 100%. A horizontal browser resize returns the preview to the browser width.
- **Limit an edit.** Before changing a property, use **Screen sizes**. **Adapt automatically** is the default. Choose **Mobile only** below 768 px, **Tablet only** from 768 to 1023 px or **Desktop only** from 1024 px up.
- **Update repeated elements.** Under **Apply changes to**, keep **This instance** or choose **This page** or **All instances**. The canvas previews one instance. The agent updates matches on that page or across the app. A new selection resets both scope and screen sizes.

### Review and apply a draft

- **Leave instructions.** Choose **Add note** on a selected element, write the request and click **Pin note**. With nothing selected, open **Properties → Add page note** for a page-wide request.
- **Review individual changes.** Open **Changes** to see each edit's route, viewport and scope. Click an entry to revisit it. Choose **Remove change** to drop an edit or **Restore element** to reverse a deletion. Use **Reset element** in Properties to clear an existing element's edits.
- **Undo and redo.** Use **⌘Z** or **Ctrl+Z** to undo and add **Shift** to redo. A multi-item action takes one undo step. **Undo all changes** restores the original preview and lets you redo the whole draft after a refresh. **Discard all changes** clears both undo and redo history.
- **Apply the draft.** Wait for **Saved locally** before closing the tab. When ready, click **Apply to AI** to send the draft to your coding agent. [How Apply to AI works](#how-apply-to-ai-works) explains the source update and layout checks.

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
