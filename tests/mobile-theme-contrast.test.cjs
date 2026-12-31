const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const exportsObject={}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/themePalettes.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject})
test('native theme tokens retain palette identity and meet text contrast on standard surfaces',()=>{
 const {themePalettes,nativePaletteColors,mobileContrastRatio}=exportsObject
 for(const palette of themePalettes)for(const mode of ['light','dark']){
  const source=palette.colors[mode],adapted=nativePaletteColors(mode,palette.id)
  assert.equal(adapted.background,source.background);assert.equal(adapted.card,source.card)
  for(const surface of ['background','card','muted'])for(const token of ['primary','muted-foreground','destructive']){
   assert.ok(mobileContrastRatio(adapted[token],adapted[surface])>=4.5,`${palette.id} ${mode} ${token}/${surface}`)
  }
  assert.ok(mobileContrastRatio(adapted.primary,adapted['primary-foreground'])>=4.5)
  assert.ok(mobileContrastRatio(adapted.destructive,adapted['destructive-foreground'])>=4.5)
 }
})
