const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const postcss=require('postcss'),selectorParser=require('postcss-selector-parser')
const {parse,compileStyle}=require('@vue/compiler-sfc')
const fixture=':global([data-mobile-app] .work-task-main){display:grid;grid-template-columns:44px minmax(0,1fr)}'
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(path.join(dir,entry.name)):entry.name.endsWith('.vue')?[path.join(dir,entry.name)]:[])}
function mobileGlobal(selector){return selector.nodes.find(node=>node.type==='pseudo'&&node.value===':global'&&node.toString().includes('data-mobile-'))}
const bareScopes=new Set(['[data-mobile-app]','body:has([data-mobile-app])','html[data-mobile-build="true"]','html[data-mobile-active="false"] [data-mobile-app]'])
function emittedSelectors(css){
 const result=[]
 postcss.parse(css).walkRules(rule=>selectorParser(root=>root.each(s=>result.push(s.toString().trim()))).processSync(rule.selector))
 return result
}
test('Vue scoped CSS cannot drop the target element when wrapping the full selector',()=>{
 const full=compileStyle({source:fixture,id:'data-v-test',scoped:true})
 assert.equal(full.errors.length,0)
 assert.deepEqual(emittedSelectors(full.code),['[data-mobile-app] .work-task-main'])
 assert.match(full.code,/grid-template-columns:44px/)
 const fullBody=compileStyle({source:':global(body:has([data-mobile-app]) .finance-entry-form .entry-fields){display:grid}',id:'data-v-test',scoped:true})
 assert.deepEqual(emittedSelectors(fullBody.code),['body:has([data-mobile-app]) .finance-entry-form .entry-fields'])
 // A partial :global previously emitted a bare root selector, applying each
 // individual module's layout to the entire application after lazy loading.
 const broken=compileStyle({source:':global([data-mobile-app]) .work-task-main{display:grid}',id:'data-v-test',scoped:true})
 assert.notDeepEqual(emittedSelectors(broken.code),['[data-mobile-app] .work-task-main'])
})
test('every mobile-targeted scoped selector compiles to its intended component, not bare app/body/html',()=>{
 let checkedFiles=0,checkedGlobals=0
 for(const file of files('src')){
  const {descriptor}=parse(fs.readFileSync(file,'utf8'),{filename:file})
  for(const style of descriptor.styles){
   if(!style.scoped||!style.content.includes('data-mobile-')||!style.content.includes(':global'))continue
   const expected=[]
   postcss.parse(style.content).walkRules(rule=>{
    selectorParser(root=>root.each(selector=>{
      const global=mobileGlobal(selector)
      if(!global)return
      checkedGlobals++
      // Every mobile-mode targeting rule should wrap the ENTIRE selector.
      assert.equal(selector.nodes.filter(n=>n.type!=='comment').length,1, file+': '+selector)
      assert.equal(global.nodes.length,1,file+': '+selector)
      const target=global.nodes[0].toString().trim()
      assert.ok(!bareScopes.has(target),file+': '+target)
      assert.doesNotMatch(target,/:deep\(|:global\(/,file+': '+target)
      expected.push(target)
    })).processSync(rule.selector)
   })
   if(!expected.length)continue
   checkedFiles++
   const compiled=compileStyle({source:style.content,id:'data-v-check',filename:file,scoped:true})
   assert.deepEqual(compiled.errors,[],file)
   const emitted=emittedSelectors(compiled.code)
   for(const selector of emitted)assert.ok(!bareScopes.has(selector),file+' leaked '+selector)
   for(const selector of expected)assert.ok(emitted.includes(selector),file+' did not preserve '+selector)
  }
 }
 assert.ok(checkedFiles>=20,'must compile real module styles')
 assert.ok(checkedGlobals>=100,'must check actual mobile rule coverage')
})
