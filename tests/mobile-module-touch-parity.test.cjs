const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const {parse,compileTemplate,compileStyle}=require('@vue/compiler-sfc')
const base='src/features'
function source(path){return fs.readFileSync(base+'/'+path,'utf8')}
const components=['activity_lists/components/ActivityLists.vue','activity_lists/components/ActivityCard.vue','activity_lists/components/ActivityCollectionEditor.vue','code_snippets/components/CodeSnippets.vue','code_snippets/components/CodeSnippetItem.vue','code_snippets/components/CodeSnippetEditor.vue','code_snippets/components/SnippetCodeInput.vue','PeriodicTasks/components/PeriodicTaskForm.vue','PeriodicTasks/components/PeriodicTaskItem.vue','PeriodicTasks/components/PeriodicTasks.vue']
test('mobile parity Vue templates compile and existing controls remain wired to their actions',()=>{
 for(const filename of components){
  const {descriptor,errors}=parse(source(filename));assert.equal(errors.length,0,filename)
  const compiled=compileTemplate({source:descriptor.template.content,filename,id:'test',scoped:descriptor.styles.some(s=>s.scoped)})
  assert.equal(compiled.errors.length,0,filename)
  for(const style of descriptor.styles){const result=compileStyle({source:style.content,filename,id:'data-v-test',scoped:style.scoped});assert.equal(result.errors.length,0,filename)}
 }
 const activity=source(components[0]);for(const action of ['addManual','runSearch','createCategory','editCollection','removeItem','organizeItem','toggleItem'])assert.ok(activity.includes(action),action)
 const routine=source(components[7]);for(const action of ['setFrequency','toggleDay','setDelivery','submit'])assert.ok(routine.includes(action),action)
 const editor=source(components[5]);for(const action of ["$emit('copy')","$emit('edit')","$emit('cancel')","emit('save')"])assert.ok(editor.includes(action),action)
})
test('mobile CSS is isolated; important actions remain visible and have adequate touch targets',()=>{
 for(const path of components.filter(p=>!p.endsWith('SnippetCodeInput.vue')))assert.match(source(path),/\[data-mobile-app\]/,path)
 assert.match(source(components[1]),/activity-mobile-notes.*display:block/)
 assert.match(source(components[0]),/activity-cover-remove.*opacity:1/)
 assert.match(source(components[4]),/snippet-mobile-actions.*opacity:1/)
 assert.match(source(components[8]),/routine-mobile-actions.*opacity:1/)
 assert.match(source(components[7]),/routine-mobile-week button.*min-width:44px;min-height:44px/)
})
test('touch code entry preserves raw model text and disables correction without altering desktop editor',()=>{
 const input=source(components[6])
 assert.match(input,/<textarea v-if="mobile"/)
 for(const attribute of ['spellcheck="false"','autocorrect="off"','autocapitalize="off"','wrap="soft"'])assert.ok(input.includes(attribute),attribute)
 assert.match(input,/emit\('update:modelValue', \(\$event.target as HTMLTextAreaElement\).value\)/)
 assert.match(input,/<Codemirror v-else/)
 assert.match(source(components[5]),/white-space:pre-wrap/)
})
