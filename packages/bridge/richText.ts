import type { Change, Target, TextRange, TextRun } from '../protocol'
import { validLink } from '../richText.mjs'
import { inspect } from './target'
import { directRun, format, renderRun, replaceCopy, segments, sourceLink, textBlock } from './textRuns'

type Selection = {start:number; end:number}
type Marks = Omit<TextRange,'start'|'end'>
type Result = {target:Target; change:Change}

// The toolbar lives beside the resize handles, outside the page's typography
// and CSS resets. No text, URLs or styles from the edited page enter this HTML.
function createToolbar(host: HTMLElement) {
  const bar = document.createElement('div')
  bar.id = 'format'
  bar.setAttribute('role','toolbar')
  bar.setAttribute('aria-label','Text formatting')
  bar.innerHTML = `<style>
    #format { position:fixed; z-index:5; display:flex; flex-wrap:wrap; align-items:center; gap:3px;
      pointer-events:auto; padding:4px; max-width:calc(100vw - 12px); background:white; color:#24232b;
      border:1px solid #dedde5; border-radius:10px; box-shadow:0 3px 16px #14132422; user-select:none }
    #format :is(button,input) { color:inherit; background:transparent; border:0; border-radius:6px;
      height:28px; min-width:28px; padding:0 6px; font:500 13px/1 system-ui,sans-serif }
    #format button { cursor:pointer }
    #format :is(button:hover,button[aria-pressed=true]) { color:#4944ca; background:#efefff }
    #format :focus-visible { outline:2px solid var(--accent) }
    #format input { background:#f4f4f7; user-select:text }
    #format input[type=number] { width:64px }
    #format input[type=color] { width:29px; padding:2px; cursor:pointer }
    #format [data-action=bold] { font-weight:800 }
    #format [data-action=underline] { text-decoration:underline }
    #format [data-action=strike] { text-decoration:line-through }
    #format form { width:100%; display:flex; gap:3px; flex-wrap:wrap }
    #format form input { flex:1; width:100px }
    #format output { width:100%; color:#a41e30; padding:3px }
    #format output:empty { display:none }
    @media (forced-colors:active) {
      #format, #format :is(button,input) { border:1px solid ButtonText }
      #format button[aria-pressed=true] { outline:2px solid Highlight }
    }
    </style>
    <button type="button" data-action="bold" aria-label="Bold" title="Bold (⌘/Ctrl+B)">B</button>
    <input type="number" aria-label="Font weight" title="Font weight" min="1" max="1000">
    <input type="color" aria-label="Text color" title="Text color">
    <button type="button" data-action="underline" aria-label="Underline" title="Underline (⌘/Ctrl+U)">U</button>
    <button type="button" data-action="strike" aria-label="Strikethrough" title="Strikethrough">S</button>
    <button type="button" data-action="link" aria-label="Link" title="Link (⌘/Ctrl+K)">Link</button>
    <button type="button" data-action="clear" aria-label="Clear formatting" title="Clear formatting">Clear</button>
    <form hidden>
      <input aria-label="Link URL" placeholder="https:// or /path" autocomplete="off">
      <button type="submit">Save</button>
      <button type="button" data-action="unlink">Remove link</button>
      <output role="alert"></output>
    </form>`
  host.shadowRoot!.append(bar)
  bar.hidden = true
  return bar
}

function readSelection(editor: HTMLElement): Selection | undefined {
  const selection = getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.commonAncestorContainer)) return
  const before = range.cloneRange()
  before.selectNodeContents(editor)
  before.setEnd(range.startContainer,range.startOffset)
  const start = before.toString().length
  return {start,end:start + range.toString().length}
}

function select(editor: HTMLElement, {start,end}: Selection) {
  const walker = document.createTreeWalker(editor,NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  range.selectNodeContents(editor)
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent!.length
    if (start >= offset && start <= offset + length) range.setStart(node,start-offset)
    if (end <= offset + length) {
      range.setEnd(node,Math.max(0,end-offset))
      break
    }
    offset += length
  }
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function hex(value:string) {
  const parts = value.match(/\d+/g)?.slice(0,3)
  return parts?.length === 3 ? '#' + parts.map(n => Number(n).toString(16).padStart(2,'0')).join('') : '#000000'
}

export function startText(node: Element, host: HTMLElement, done:(result?:Result) => void, point?: MouseEvent) {
  const block = textBlock(node,point)
  if (!block) return
  const {root,sources,active} = block
  const target = inspect(root)
  const direct = directRun(node)
  const copyTarget = direct && inspect(node)
  const initial:TextRun[] = sources.map(({text,ranges}) => ({before:text,text,ranges}))
  const defaults = sources.map(source => {
    const css = getComputedStyle(source.node.parentElement!)
    return {color:css.color, weight:css.fontWeight, decoration:css.textDecorationLine, link:sourceLink(source),
      font:css.font, letterSpacing:css.letterSpacing, fontStyle:css.fontStyle}
  })
  const editor = document.createElement('span')
  editor.style.cssText = 'all:unset!important;display:inline!important;outline:none!important;white-space:pre-wrap!important;user-select:text!important;cursor:text!important'
  // Start on the current run so typing immediately still replaces just that
  // copy. A click or keyboard navigation opens up the entire inline block.
  const parts = sources.map((_,i) => {
    const part = document.createElement('span')
    const style = defaults[i]
    part.style.cssText = 'all:unset!important;outline:none!important;white-space:pre-wrap!important;user-select:text!important'
    if (sources.length > 1) {
      part.style.setProperty('font',style.font,'important')
      part.style.setProperty('font-style',style.fontStyle,'important')
      part.style.setProperty('font-weight',style.weight,'important')
      part.style.setProperty('letter-spacing',style.letterSpacing,'important')
      part.style.setProperty('color',style.color,'important')
      part.style.setProperty('text-decoration-line',style.decoration,'important')
      // Structural line breaks remain in the page. Render stand-ins without
      // including them in the text offsets stored in the draft.
      for (let n = sources[i].breaks ?? 0; n > 0; n--) editor.append(document.createElement('br'))
      editor.append(part)
    }
    return sources.length > 1 ? part : editor
  })
  const children = [...editor.childNodes]
  let field = parts[active]
  field.contentEditable = 'plaintext-only'
  const original = sources.length === 1 ? [sources[0].node] : [...root.childNodes]
  if (sources.length === 1) sources[0].node.replaceWith(editor)
  else root.replaceChildren(editor)
  const bar = createToolbar(host)
  const weight = bar.querySelector<HTMLInputElement>('input[type=number]')!
  const color = bar.querySelector<HTMLInputElement>('input[type=color]')!
  const form = bar.querySelector('form')!
  const url = form.querySelector('input')!
  const error = form.querySelector('output')!
  const button = (name:string) => bar.querySelector<HTMLButtonElement>('[data-action="' + name + '"]')!
  const controller = new AbortController()
  const {signal} = controller
  let runs = initial
  const start = initial.slice(0,active).reduce((sum,run) => sum + run.text.length,0)
  let selected = {start,end:start + runs[active].text.length}
  let mark:Marks = {}
  let editing = true

  function position() {
    if (bar.hidden || !editing) return
    const range = getSelection()
    const rect = range?.rangeCount && editor.contains(range.getRangeAt(0).commonAncestorContainer)
      ? range.getRangeAt(0).getBoundingClientRect() : editor.getBoundingClientRect()
    const width = bar.offsetWidth, height = bar.offsetHeight
    const block = editor.getBoundingClientRect()
    // A toolbar above a selection on line two can cover line one. Keep it
    // outside short blocks and use the selection for long scrolling copy.
    const anchor = block.height < innerHeight / 2 ? block : rect
    bar.style.left = Math.max(6,Math.min(innerWidth-width-6,(rect.left+rect.right-width)/2)) + 'px'
    bar.style.top = Math.max(6,anchor.top >= height+16 ? anchor.top-height-10 :
      Math.min(innerHeight-height-6,anchor.bottom+10)) + 'px'
  }
  function refresh() {
    if (!editing || host.shadowRoot?.activeElement) return
    const current = readSelection(editor)
    if (current) selected = current
    bar.hidden = !current || current.start === current.end
    if (bar.hidden) return
    let pos = 0
    for (const [i,run] of runs.entries()) {
      const base = defaults[i]
      segments(run,(a,b,style) => {
        if (pos+a > selected.start || pos+b <= selected.start) return
        mark = {
          weight:style.weight ?? Number(base.weight),
          color:style.color ?? hex(base.color),
          underline:style.underline ?? base.decoration.includes('underline'),
          strike:style.strike ?? base.decoration.includes('line-through'),
          href:style.href === undefined ? base.link : style.href
        }
      })
      pos += run.text.length
    }
    weight.value = String(mark.weight)
    color.value = mark.color!
    for (const [key,enabled] of Object.entries({bold:mark.weight! >= 600,underline:mark.underline,
        strike:mark.strike,link:!!mark.href})) button(key).setAttribute('aria-pressed',String(enabled))
    position()
  }
  function paint() {
    if (parts.length > 1 && (children.some(child => child.parentNode !== editor) || editor.childNodes.length !== children.length)) {
      editor.replaceChildren(...children)
    }
    runs.forEach((run,i) => {
      parts[i].replaceChildren()
      renderRun(parts[i],run,true,defaults[i].link || undefined)
    })
    field.focus({preventScroll:true})
    select(editor,selected)
    refresh()
  }
  function expand() {
    if (field === editor) return
    field.removeAttribute('contenteditable')
    field = editor
    editor.contentEditable = 'plaintext-only'
    editor.focus({preventScroll:true})
    select(editor,selected)
  }
  function apply(patch:Marks|null) {
    if (selected.start === selected.end) return
    runs = format(runs,selected.start,selected.end,patch)
    form.hidden = true
    paint()
  }
  function action(key:string) {
    if (key === 'bold') apply({weight:mark.weight! >= 600 ? 400 : 700})
    if (key === 'underline') apply({underline:!mark.underline})
    if (key === 'strike') apply({strike:!mark.strike})
    if (key === 'clear') apply(null)
    if (key === 'unlink') apply({href:null})
    if (key === 'link') {
      form.hidden = false
      url.value = mark.href ?? ''
      error.textContent = ''
      position()
      url.focus({preventScroll:true})
      url.select()
    }
  }

  bar.addEventListener('pointerdown',event => {
    if (event.target instanceof HTMLElement && event.target.closest('button')) event.preventDefault()
  })
  bar.addEventListener('click',event => {
    const key = event.target instanceof HTMLElement && event.target.dataset.action
    if (key) action(key)
  })
  weight.addEventListener('change',() => {
    if (weight.value && weight.validity.valid) apply({weight:weight.valueAsNumber})
  })
  color.addEventListener('input',() => {
    runs = format(runs,selected.start,selected.end,{color:color.value})
    // Do not steal focus from the native color picker while dragging.
    runs.forEach((run,i) => {
      parts[i].replaceChildren()
      renderRun(parts[i],run,true,defaults[i].link || undefined)
    })
  })
  color.addEventListener('change',() => apply({color:color.value}))
  form.addEventListener('submit',event => {
    event.preventDefault()
    const href = url.value.trim()
    if (!validLink(href)) {
      error.textContent = 'Use a web address, relative path, email or phone link.'
      return
    }
    apply({href})
  })
  bar.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      form.hidden = true
      paint()
    } else if (event.key === 'Enter' && event.target === weight && weight.validity.valid && weight.value) {
      event.preventDefault()
      apply({weight:weight.valueAsNumber})
    }
    event.stopPropagation()
  })

  function finish(cancel:boolean) {
    if (!editing) return
    editing = false
    controller.abort()
    bar.remove()
    const connected = editor.isConnected
    editor.replaceWith(...original)
    if (cancel || !connected || JSON.stringify(runs) === JSON.stringify(initial)) return done()
    // Keep legacy plain-text changes when only one direct run changed.
    const changed = runs.map((r,i) => JSON.stringify(r) === JSON.stringify(initial[i]) ? -1 : i).filter(i => i >= 0)
    const i = changed[0]
    if (changed.length === 1 && copyTarget && sources[i].node === direct?.node &&
        !runs[i].ranges.length && !initial[i].ranges.length) {
      done({target:copyTarget,change:{kind:'text',text:runs[i].text}})
    } else done({target,change:{kind:'rich-text',runs}})
  }
  function checkFocus() {
    queueMicrotask(() => {
      if (editing && !editor.contains(document.activeElement) && !bar.contains(host.shadowRoot!.activeElement)) finish(false)
    })
  }
  editor.addEventListener('focusout',checkFocus)
  bar.addEventListener('focusout',checkFocus)
  editor.addEventListener('pointerdown',expand,true)
  editor.addEventListener('click',event => event.preventDefault())
  editor.addEventListener('input',event => {
    const offset = readSelection(editor)
    runs = replaceCopy(runs,editor.textContent ?? '',offset?.end)
    if (offset) selected = offset
    if (!(event as InputEvent).isComposing) paint()
  })
  document.addEventListener('selectionchange',refresh,{signal})
  window.addEventListener('scroll',position,{capture:true,signal})
  window.addEventListener('resize',position,{signal})

  function keydown(event:KeyboardEvent) {
    const key = event.key.toLowerCase()
    const mod = event.metaKey || event.ctrlKey
    const current = readSelection(editor)
    if (current) selected = current
    if (mod && ['b','u','k'].includes(key)) {
      event.preventDefault()
      refresh()
      if (selected.start !== selected.end) action(key === 'b' ? 'bold' : key === 'u' ? 'underline' : 'link')
    } else if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault()
      const text = runs.map(run => run.text).join('')
      const offset = selected.start+1
      runs = replaceCopy(runs,text.slice(0,selected.start)+'\n'+text.slice(selected.end),offset)
      selected = {start:offset,end:offset}
      paint()
    } else if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      finish(event.key === 'Escape')
    } else if (mod && key === 'a') {
      event.preventDefault()
      expand()
      selected = {start:0,end:runs.reduce((total,run) => total + run.text.length,0)}
      select(editor,selected)
      refresh()
    } else if (/^(Arrow|Home|End)/.test(event.key)) expand()
  }
  paint()
  return {editor,bar,finish,keydown}
}
