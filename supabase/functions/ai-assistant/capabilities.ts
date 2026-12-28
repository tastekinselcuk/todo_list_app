import type { ProposedAiAction } from './types.ts'

/** Operation-specific semantic/tool contract; never grants authority. */
type Field = { type: string; enum?: string[]; nullable?: boolean; items?: Field; properties?: Record<string, Field>; required?: string[]; maxLength?: number; minimum?: number; maximum?: number; format?: string }
export interface OperationContract {
  module: ProposedAiAction['module']; entity: string; operations: string[]; fields: Record<string, Field>;
  requiredOnCreate: string[]; requiredByOperation?: Record<string,string[]>; individualReview?: boolean; extended?: boolean;
  purpose: string
}
const str=(maxLength=160):Field=>({type:'string',maxLength})
const en=(...values:string[]):Field=>({type:'string',enum:values})
const number=(minimum:number,maximum:number,nullable=false):Field=>({type:'number',minimum,maximum,nullable})
const integer=(minimum:number,maximum:number,nullable=false):Field=>({...number(minimum,maximum,nullable),type:'integer'})
const uuid=(nullable=false):Field=>({type:'string',format:'uuid',nullable})
const date=(nullable=false):Field=>({type:'string',format:'date',nullable})
const dt=(nullable=false):Field=>({type:'string',format:'datetime',nullable})
const arr=(items:Field):Field=>({type:'array',items})
const obj=(properties:Record<string,Field>,required:string[]=[]):Field=>({type:'object',properties,required})
const bool:Field={type:'boolean'},color:Field={type:'string',format:'color'}
const title=str(),notes=str(200000),modes={write_mode:en('replace','append','prepend','insert_section'),section_heading:str(120)}
const card={front:str(10000),back:str(10000)}
const exercise={name:str(160),sets:integer(1,99),reps:str(80),notes:str(5000),restSeconds:integer(0,3600,true),weightKg:number(0,1000,true),isCompleted:bool,tempo:str(100),alternative:str(160)}
const child={child_id:str(160),child_version:integer(1,2147483647)}
const def=(module:OperationContract['module'],entity:string,operations:string[],fields:OperationContract['fields'],requiredOnCreate:string[],purpose:string,options:Partial<OperationContract>={}):OperationContract=>({module,entity,operations,fields,requiredOnCreate,purpose,...options})
export const ACTION_CONTRACTS:OperationContract[]=[
 def('plans','',['create','update','notes','append','prepend','insert_section','complete','toggle','delete'],{title,period:en('daily','weekly','monthly','yearly','timeless'),period_date:date(),notes,completed:bool,source:en('plans'),...modes},['title'],'Time-based goal or short timeless scratch note.'),
 def('quick','',['update','notes','append','prepend','insert_section','complete','toggle','delete'],{title,notes,completed:bool,...modes},[],'Existing legacy quick note; new quick notes use plans/create, timeless.'),
 def('detailed','note',['create','update','append','prepend','insert_section','complete','toggle','delete'],{title,description:notes,content:notes,completed:bool,priority:en('low','medium','high'),category_id:uuid(true),due_date:dt(true),target_format:en('html','plain'),...modes},['title'],'Rich document/report/long summary or reference note.'),
 def('detailed','category',['create','update'],{name:str(80),color,icon:str(80)},['name'],'Detailed note category.'),
 def('tasks','',['create','update','append','prepend','insert_section','complete','delete'],{title,description:notes,notes,status:en('todo','doing','done'),priority:en('none','low','medium','high'),due_on:date(true),estimate_minutes:integer(1,1440,true),project_id:uuid(true),checklist:arr(obj({id:str(100),title:str(180),done:bool},['id','title','done'])),...modes},['title'],'Actionable task; preserve all existing stable checklist IDs when editing.'),
 def('calendar','',['create','update','delete'],{title,task_id:uuid(true),starts_at:dt(),ends_at:dt(),timezone:str(100),subtask_ids:arr(str(100))},['starts_at','ends_at','timezone'],'Calendar time block with explicit interval; not merely a due date.',{individualReview:true}),
 def('periodic','',['create','update','notes','append','prepend','insert_section','toggle','delete'],{title,frequency:en('daily','weekly','monthly','yearly','custom'),category:en('work','health','habit','goal','other'),notes,days_of_week:arr(integer(0,6)),day_of_month:integer(1,31),month_of_year:integer(1,12),interval_days:integer(1,365),anchor_date:date(),completed_date:date(true),...modes},['title','frequency'],'Repeating non-financial habit.'),
 def('code','',['create','update','append','prepend','delete'],{title,language:str(80),code:notes,...modes},['title','code'],'Store code snippet (not run code).'),
 def('learning','',['create','update','subject.create','subject.update'],{title,color,topics:arr(str(160))},['title'],'Learning subject.'),
 def('learning','mistake',['mistake.create','mistake.update','mistake.archive'],{subject_id:uuid(),topic_id:str(160),prompt:notes,solution:notes,source:str(1000),reason:notes},['subject_id','topic_id','prompt'],'Mistake linked to existing topic and progress.'),
 def('learning','topic',['topic.add','topic.update','topic.archive','topic.restore'],{titles:arr(str(160)),title:str(160),...child},[],'Existing subject target; exact child ID/version for edits.',{extended:true,individualReview:true,requiredByOperation:{'topic.add':['titles'],'topic.update':['child_id','child_version','title'],'topic.archive':['child_id','child_version'],'topic.restore':['child_id','child_version']}}),
 def('flashcards','',['create','update'],{title,color,cards:arr(obj({id:str(100),...card},['front','back']))},['title','cards'],'Create complete study deck; edit individual cards via card operations.'),
 def('flashcards','card',['card.add','card.update','card.remove'],{...child,...card},[],'Existing deck must be read to obtain parent and child versions.',{extended:true,individualReview:true,requiredByOperation:{'card.add':['front','back'],'card.update':['child_id','child_version'],'card.remove':['child_id','child_version']}}),
 def('workout','',['create','update'],{title,day_of_week:str(20),exercises:arr(obj({id:str(100),...exercise},['name','sets','reps']))},['title','exercises'],'Create workout program; edits use individual exercise operations.',{individualReview:true}),
 def('workout','exercise',['exercise.add','exercise.update','exercise.remove'],{...child,...exercise},[],'Existing program must be read for parent and child versions.',{extended:true,individualReview:true,requiredByOperation:{'exercise.add':['name','sets','reps'],'exercise.update':['child_id','child_version'],'exercise.remove':['child_id','child_version']}}),
 def('activities','item',['create','update','notes','append','prepend','insert_section','item.add','item.notes','item.status'],{title:str(240),type:en('movie','series','book','place','custom'),subtitle:str(500),notes:str(10000),group_id:uuid(),status:en('want','done'),...modes},['title','type'],'Book, film, place or user list item; no fabricated provider data.',{requiredByOperation:{'item.status':['status']}}),
 def('activities','collection',['collection.create','collection.update','collection.archive','collection.restore'],{name:str(80),color},['name'],'Named list; archive instead of permanent deletion.',{extended:true,individualReview:true,requiredByOperation:{'collection.update':['name']}}),
 def('activities','category',['category.create'],{name:str(40),color,want_label:str(30),done_label:str(30)},['name'],'Custom activity category (no versioned update/delete).',{extended:true,individualReview:true}),
 def('finance','transaction',['create','update','delete'],{title,kind:en('income','expense'),category:str(60),category_id:uuid(true),amount:number(0.01,1e12),occurred_on:date()},['title','kind','amount','occurred_on'],'Actual income or expense.',{individualReview:true}),
 def('finance','position',['create','update','delete'],{title,kind:en('forex','crypto','stock','metal','other'),instrument:str(60),price_source:en('manual','frankfurter','coingecko','market'),quantity:number(0.00000001,1e9),buy_price:number(0.00000001,1e9),purchased_on:date(),manual_price:number(0,1e9,true)},['title','kind','price_source','quantity','buy_price','purchased_on'],'Investment record, not a trade.',{extended:true,individualReview:true}),
 def('finance','recurring',['create','update','pause','resume','delete'],{title,kind:en('income','expense'),amount:number(0.01,1e12),cadence:en('weekly','monthly','yearly'),starts_on:date(),timezone:str(100),category_id:uuid(true)},['title','kind','amount','cadence','starts_on','timezone'],'Recurring financial schedule; no historical backfill.',{extended:true,individualReview:true}),
 def('finance','budget',['budget.set'],{month:date(),amount:number(0,1e12,true),scope:en('month','forward')},[],'Set limit on existing category target; expected_version is budget_version. Forward replaces future limits.',{extended:true,individualReview:true,requiredByOperation:{'budget.set':['month','amount','scope']}}),
]
export const isCreate=(op:string)=>['create','item.add','subject.create','mistake.create','collection.create','category.create'].includes(op)
export function actionContract(action:Pick<ProposedAiAction,'module'|'entity'|'operation'>):OperationContract|undefined {
 const entity=action.entity||(action.module==='finance'?'transaction':action.module==='detailed'?'note':action.module==='activities'?'item':action.module==='learning'&&action.operation.startsWith('mistake.')?'mistake':'')
 return ACTION_CONTRACTS.find(c=>c.module===action.module&&c.entity===entity&&c.operations.includes(action.operation))
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function validDate(v:string){return /^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v}
function matches(f:Field,v:unknown):boolean {
 if(v===null)return !!f.nullable
 if(f.type==='string')return typeof v==='string'&&(!f.maxLength||v.length<=f.maxLength)&&(!f.enum||f.enum.includes(v))&&(!f.format||(f.format==='uuid'?UUID.test(v):f.format==='date'?validDate(v):f.format==='color'?/^#[0-9a-f]{6}$/i.test(v):validDate(v.slice(0,10))&&/T\d\d:\d\d/.test(v)&&/(Z|[+-]\d\d:\d\d)$/i.test(v)&&!Number.isNaN(Date.parse(v))))
 if(f.type==='boolean')return typeof v==='boolean'
 if(f.type==='number'||f.type==='integer')return typeof v==='number'&&Number.isFinite(v)&&(f.type!=='integer'||Number.isSafeInteger(v))&&(f.minimum===undefined||v>=f.minimum)&&(f.maximum===undefined||v<=f.maximum)
 if(f.type==='array')return Array.isArray(v)&&v.length<=100&&v.every(x=>f.items&&matches(f.items,x))
 return !!v&&typeof v==='object'&&!Array.isArray(v)&&validFields(f.properties||{},f.required||[],v as Record<string,unknown>)
}
function validFields(fields:Record<string,Field>,required:string[],payload:Record<string,unknown>){
 return required.every(k=>Object.prototype.hasOwnProperty.call(payload,k)&&payload[k]!=='' )&&Object.entries(payload).every(([k,v])=>Object.prototype.hasOwnProperty.call(fields,k)&&matches(fields[k],v))
}
export function validateActionContract(action:ProposedAiAction):boolean{
 const c=actionContract(action)
 if(!c||!action.payload||typeof action.payload!=='object'||Array.isArray(action.payload))return false
 const creates=isCreate(action.operation)
 if(action.target_id!==undefined&&!UUID.test(action.target_id))return false
 if(!creates&&(!action.target_id||!Number.isSafeInteger(action.expected_version)||Number(action.expected_version)<1))return false
 if(creates&&action.expected_version!==undefined)return false
 if(!validFields(c.fields,[...(creates?c.requiredOnCreate:[]),...(c.requiredByOperation?.[action.operation]||[])],action.payload))return false
 if(!creates&&!c.extended&&['flashcards','workout','learning'].includes(action.module)&&('cards' in action.payload||'exercises' in action.payload||'topics' in action.payload))return false
 if(action.operation.endsWith('.remove')||action.operation.endsWith('.archive')||action.operation.endsWith('.restore')||['delete','pause','resume'].includes(action.operation))if(Object.keys(action.payload).some(k=>!['child_id','child_version'].includes(k)))return false
 if(action.module==='periodic'&&!creates&&Object.keys(action.payload).some(k=>['days_of_week','day_of_month','month_of_year','interval_days','anchor_date'].includes(k)))return false
 if(action.module==='flashcards'&&!c.extended&&!creates&&!('title'in action.payload))return false
 if(action.module==='workout'&&creates&&(!Array.isArray(action.payload.exercises)||!action.payload.exercises.length))return false
 if(action.operation==='budget.set'&&String(action.payload.month).slice(-2)!=='01')return false
 if(action.operation==='card.update'&&!('front'in action.payload||'back'in action.payload))return false
 if(action.operation==='exercise.update'&&!Object.keys(action.payload).some(k=>k in exercise))return false
 return true
}
export function proposalPayloadSchema(){
 const properties:Record<string,unknown>={}
 const field=(f:Field):Record<string,unknown>=>({type:f.type,...(f.items?{items:field(f.items)}:{}),...(f.properties?{properties:Object.fromEntries(Object.entries(f.properties).map(([k,v])=>[k,field(v)]))}:{}),...(f.required?.length?{required:f.required}:{})})
 for(const c of ACTION_CONTRACTS)for(const [key,f]of Object.entries(c.fields))if(!(key in properties))properties[key]=field(f)
 return {type:'object',properties}
}
