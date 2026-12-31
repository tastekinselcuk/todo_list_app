const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const source=path=>fs.readFileSync(path,'utf8')
test('mobile productivity keeps shared Plans and Detailed Notes calendar and list/grid actions',()=>{
 const plans=source('src/features/plans/components/Plans.vue'), notes=source('src/features/todos/components/TodoBoard.vue')
 for(const text of [plans,notes]){
  assert.match(text,/layout==='list'/);assert.match(text,/layout==='grid'/)
  assert.doesNotMatch(text,/layout==='compact'/)
 }
 assert.match(plans,/showHistory=!showHistory/)
 assert.match(plans,/@click\.stop="toggle\(plan\)"/)
})
test('native notes offer a drag-free reorder path using existing permission and move events',()=>{
 const card=source('src/features/todos/components/TodoCard.vue')
 assert.match(card,/mobileBuild && mobileReorderOpen && canWrite && !isOpen/)
 assert.match(card,/\$emit\('move', -1\)/);assert.match(card,/\$emit\('move', 1\)/)
 assert.match(card,/:checkable="canWrite && !saving && !disabled"/)
 assert.match(card,/@check-task="checkTask"/)
 const board=source('src/features/todos/components/TodoBoard.vue')
 assert.match(board,/@move="moveTodo\(todo.id, \$event\)"/)
})
test('mobile editor and controls styles are scoped to mobile, preserve source layout and reserve safe insets',()=>{
 const css=source('src/features/mobile/productivity.css')
 assert.match(css,/body:has\(\[data-mobile-app\]\) :is\(\.note-edit-form,\.work-editor\)/)
 assert.match(css,/height:100dvh/)
 assert.match(css,/env\(safe-area-inset-bottom/)
 assert.match(css,/min-height:44px/)
 assert.doesNotMatch(css,/grid-template-columns:repeat\(auto-fill/)
})
