# Mapping a rendered target to source

Each edit includes a route, viewport, target description, change, scope and device. Use all available clues. Selectors locate a runtime node, not necessarily a source declaration.

For an insert and all later edits to its generated selector, trace the insertion's `change.container` to existing source. The added element exists only in the draft until you create it in the application.

1. Find the route's entry and layout. Match distinctive original text, attributes, image names, accessible labels, class names or a stable key. Cross-check the ancestry, neighboring nodes and layout. Inspect source hints in development builds where available. Confirm the candidate in the clean app before modifying it.
2. Follow the render path. In React/Next check JSX, mapped props, variants and server/client boundaries. In Vue, Svelte, Angular or Astro inspect the owning template, slots and scoped styles. In static/server HTML locate the originating partial or content file. Trace generated class names to utility declarations, CSS Modules, Sass, CSS-in-JS, variables or theme recipes. Do not edit compiled output or dependencies.
3. For repeated cards, shared headers or layouts, search other call sites. Scope defaults to **instance**. Use an existing variant, stable item identity, prop or scoped style. For **page** affect matching instances on this route. For **all** update the shared source and check representative consumers. If the change would unexpectedly affect another page, describe that impact before applying and ask for scope only when needed.
4. Preserve translations, loops, links, reactive state and CMS/API bindings. Edit local source content when identified. If an exact copy update requires an external system, report the needed change and obtain specific authorization before writing externally. Do not invent a hardcoded exception.
5. If the page changed during editing, compare the captured original value with current source. Reconcile other edits. If the match remains ambiguous, present the concrete candidates to the user and hold the questionable edit.
