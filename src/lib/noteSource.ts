import type { Editor } from '@tiptap/core'
import { DOMParser, DOMSerializer, type Node, type Schema } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TableMap } from '@tiptap/pm/tables'
import { skipTrailingNodeMeta } from '@tiptap/extensions'
import { defaultTreeAdapter, parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5'
import { safeNoteColor, safeNoteImageUrl, safeNoteLink, sanitizeNoteHtml, validNoteImageReference } from './noteContent'

type Element = DefaultTreeAdapterMap['element']
export type Format = 'html' | 'json'
export type SourceAction = 'append' | 'replace'
const tags = new Map<string,string[]>()
for (const tag of 'p h1 h2 h3 br strong b em i u s del strike blockquote hr pre span mark summary details tbody thead tfoot tr colgroup label'.split(' ')) tags.set(tag, [])
for (const [tag, names] of Object.entries({
  div:'data-type class', ul:'data-type', ol:'start type', li:'data-type data-checked',
  input:'type checked', mark:'data-color', code:'class', a:'href title target rel',
  img:'src data-note-image data-width data-align data-caption width height alt title', table:'', col:'',
  td:'colspan rowspan colwidth', th:'colspan rowspan colwidth',
})) tags.set(tag, names.split(' '))

function requireSafe(ok:unknown): asserts ok {
  if (!ok) throw Error('unsafe')
}
function validDimension(value:unknown) {
  return /^\d{1,5}$/.test(String(value)) && Number(value)>0
}
function safeStyle(tag:string, value:string, report:Set<string>, marks:Set<string>) {
  requireSafe(!/[\\@{}]|\/\*|url\s*\(|expression|javascript:|behavior:|binding:/i.test(value))
  const kept:string[] = []
  for (const declaration of value.split(';')) {
    if (!declaration.trim()) continue
    const colon = declaration.indexOf(':')
    const name = declaration.slice(0,colon).trim().toLowerCase()
    const v = declaration.slice(colon+1).trim()
    if (name==='font-weight' && /^(bold|[6-9]00)$/i.test(v)) marks.add('strong')
    else if (name==='font-style' && v==='italic') marks.add('em')
    else if (/^text-decoration(-line)?$/.test(name) && /^(underline|line-through)( (underline|line-through))?$/.test(v)) {
      if (v.includes('underline')) marks.add('u')
      if (v.includes('line-through')) marks.add('s')
    } else if (['color','background-color'].includes(name) && safeNoteColor(v)
      || name==='text-align' && /^(left|center|right|justify|start|end)$/.test(v)
      || ['col','table'].includes(tag) && /^(min-)?width$/.test(name) && /^\d+px$/.test(v)) {
      kept.push(name+': '+v+';')
    } else report.add(tag+'[style.'+name+']')
  }
  return kept.join(' ')
}

function wrap(el:Element,tag:string,from=0,attrs:Element['attrs']=[]) {
  const wrapper=defaultTreeAdapter.createElement(tag,el.namespaceURI,attrs)
  const body=el.childNodes.splice(from)
  for (const child of body) defaultTreeAdapter.appendChild(wrapper,child)
  defaultTreeAdapter.appendChild(el,wrapper)
}

// Parse without a browser document. No resource loading or custom elements before validation.
function cleanFragment(html:string, report:Set<string>) {
  const root = parseFragment(html,{onParseError:()=>{throw Error('invalid')}})
  function visit(parent:Element | typeof root, depth:number) {
    requireSafe(depth<100)
    const children:typeof root.childNodes = []
    for (const el of parent.childNodes) {
      if (!('tagName' in el)) {
        if (el.nodeName==='#text') children.push(el)
        else report.add('<!-- -->')
        continue
      }
      const tag = el.tagName
      const marks = new Set<string>()
      requireSafe(el.namespaceURI==='http://www.w3.org/1999/xhtml' &&
        !/^(script|style|noscript|iframe|frame|object|embed|base|link|meta|template|form|button|textarea|select|audio|video|source|picture|xmp|plaintext|noembed|noframes|title|applet)$/.test(tag))
      const get = (name:string)=>el.attrs.find(a=>a.name===name)?.value
      if (tag==='input') {
        const item = 'tagName' in parent && parent.tagName==='label' ? parent.parentNode : parent
        requireSafe(get('type')==='checkbox' && item && 'tagName' in item && item.tagName==='li' &&
          item.attrs.some(a=>a.name==='data-type' && a.value==='taskItem'))
        const checked = item.attrs.find(a=>a.name==='data-checked')
        const state = String(get('checked')!==undefined)
        if (!checked) item.attrs.push({name:'data-checked',value:state})
        else if (checked.value!==state) report.add('input[checked] → li[data-checked]')
      }
      el.attrs = el.attrs.filter(attr=>{
        const {name,value} = attr
        requireSafe(!/^on|^(srcdoc|srcset|formaction|action|xmlns|is|ping|poster|xlink:href|background)$/i.test(name))
        if (name==='href') requireSafe(tag==='a' && safeNoteLink(value))
        if (name==='src') requireSafe(tag==='img' && safeNoteImageUrl(value))
        if (name==='data-note-image') requireSafe(validNoteImageReference(value))
        if (name==='style') {
          attr.value = safeStyle(tag,value,report,marks)
          return !!attr.value
        }
        if (tags.get(tag)?.includes(name)) {
          if (name==='class') {
            if (tag==='code' && /^language-[\w#+-]+$/.test(value) || tag==='div' && value==='tableWrapper') return true
          } else {
            if (name==='data-color' && value) requireSafe(safeNoteColor(value))
            if (name==='width'||name==='height') requireSafe(validDimension(value))
            if (name==='data-checked') requireSafe(/^(true|false)$/.test(value))
            return true
          }
        }
        report.add(tag+'['+name+']')
        return false
      })
      visit(el,depth+1)
      if (tag==='details') {
        const summary=el.childNodes.findIndex(n=>'tagName' in n && n.tagName==='summary')
        if (summary<0) throw Error('invalid')
        const blocks=el.childNodes.slice(summary+1).filter(n=>!('value' in n) || n.value.trim())
        const first=blocks[0]
        if (blocks.length!==1 || !first || !('tagName' in first) || first.tagName!=='div' ||
          !first.attrs.some(a=>a.name==='data-type' && a.value==='detailsContent')) {
          wrap(el,'div',summary+1,[{name:'data-type',value:'detailsContent'}])
        }
      }
      if (/^(p|h[123]|span|a|em|i|b|u|strong|s|summary|mark)$/.test(tag)) {
        if (tag!=='span' && tag!=='mark' && get('style')) {
          wrap(el,'span',0,[{name:'style',value:get('style')!}])
          el.attrs=el.attrs.filter(a=>a.name!=='style')
        }
        for (const name of marks) wrap(el,name)
      }
      if (tags.has(tag)) children.push(el)
      else {
        report.add('<'+tag+'>')
        children.push(...el.childNodes)
      }
    }
    parent.childNodes = children
  }
  visit(root,0)
  return serialize(root)
}

// ProseMirror ignores extra JSON keys. Inspect them before constructing any DOM specs.
function checkJSON(schema:Schema, input:unknown, report:Set<string>, mark=false, depth=0) {
  if (!input || typeof input!=='object' || Array.isArray(input) || depth>100) throw Error('invalid')
  const obj = input as Record<string,unknown>
  const type = obj.type
  const types = mark ? schema.marks : schema.nodes
  if (typeof type!=='string' || !Object.prototype.hasOwnProperty.call(types,type)) throw Error('invalid')
  for (const key of Object.keys(obj)) {
    if (['type','attrs'].includes(key)) continue
    if (!mark && key==='text' && type==='text' && typeof obj.text==='string') continue
    if (!mark && (key==='marks' || key==='content' && type!=='text') && Array.isArray(obj[key])) {
      for (const child of obj[key]) checkJSON(schema,child,report,key==='marks',depth+1)
    } else throw Error('invalid')
  }
  if (obj.attrs==null) return
  requireSafe(typeof obj.attrs==='object' && !Array.isArray(obj.attrs))
  for (const [name,v] of Object.entries(obj.attrs)) {
    requireSafe(!/^on|^(style|srcdoc|__proto__|constructor|prototype)$/i.test(name))
    if (!Object.prototype.hasOwnProperty.call(types[type].spec.attrs || {},name)) {
      report.add(type+'['+name+']')
      continue
    }
    if (v===null) continue
    if (name==='colwidth') requireSafe(Array.isArray(v) && v.length<=100 && v.every(n=>Number.isInteger(n) && n>0 && n<=9999))
    else if (name==='checked') requireSafe(typeof v==='boolean')
    else if (['colspan','rowspan','displayWidth','start','level'].includes(name)) {
      requireSafe(typeof v==='number' && Number.isSafeInteger(v))
      if (name==='level') requireSafe(v>=1 && v<=3)
      if (name==='displayWidth') requireSafe(v>=25 && v<=100)
      if (name.endsWith('span')) requireSafe(v>=1 && v<=100)
    } else if (name==='width'||name==='height') requireSafe(['string','number'].includes(typeof v) && validDimension(v))
    else {
      requireSafe(typeof v==='string')
      if (name==='href') requireSafe(safeNoteLink(v))
      if (name==='src') requireSafe(safeNoteImageUrl(v))
      if (name==='storagePath') requireSafe(validNoteImageReference(v))
      if (name==='color'||name==='backgroundColor') requireSafe(safeNoteColor(v))
      if (name==='language') requireSafe(/^[\w#+-]+$/.test(v))
      if(name==='alignment') requireSafe(/^(left|center|right)$/.test(v))
      if (name==='align') requireSafe(/^(left|center|right|justify|start|end)$/.test(v))
    }
  }
}

function parseStored(schema:Schema,html:string) {
  const container = document.implementation.createHTMLDocument().createElement('div')
  container.innerHTML = sanitizeNoteHtml(html)
  const doc = DOMParser.fromSchema(schema).parse(container)
  doc.check()
  doc.descendants(node=>{
    if (node.type.name==='table' && TableMap.get(node).problems?.length) throw Error('invalid')
  })
  return doc
}
export function exportSource(doc:Node,format:Format) {
  if (format==='json') return JSON.stringify(doc.toJSON(),null,2)
  const out = document.implementation.createHTMLDocument().createElement('div')
  DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content,{document:out.ownerDocument},out)
  return out.innerHTML
}
export function inspectSource(schema:Schema, source:string, format:Format) {
  const report = new Set<string>()
  let doc:Node
  if (format==='json') {
    const json = JSON.parse(source)
    checkJSON(schema,json,report)
    if (json.type!=='doc') throw Error('invalid')
    doc = schema.nodeFromJSON(json)
    doc.check()
  } else doc = parseStored(schema,cleanFragment(source,report))
  const saved = parseStored(schema,exportSource(doc,'html'))
  const normalized = exportSource(saved,format)
  const changed = !saved.eq(doc) || (format==='html' && source.trim()!==normalized)
  if (!parseStored(schema,exportSource(saved,'html')).eq(saved)) throw Error('invalid')
  return {doc:saved,normalized,changed,report:[...report]}
}

export function applySource(editor:Editor,base:Node,doc:Node,action:SourceAction) {
  if (editor.isDestroyed || !editor.isEditable || !editor.state.doc.eq(base)) throw Error('stale')
  const tr = closeHistory(editor.state.tr)
  tr.replaceWith(action==='append'?base.content.size:0,base.content.size,doc.content)
  tr.doc.check()
  // closeHistory separates prior typing. A zero timestamp starts a fresh group on the next edit.
  editor.view.dispatch(tr.setMeta(skipTrailingNodeMeta,true).setTime(0))
}
