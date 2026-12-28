import type { AiTimeContext } from './types.ts'
const DAY=86400000
const dateValue=(s:unknown):number|null=>{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null
 const v=Date.parse(s+'T00:00:00Z')
 return Number.isFinite(v)&&new Date(v).toISOString().slice(0,10)===s?v:null
}
const iso=(n:number)=>new Date(n).toISOString().slice(0,10)
/** Calendar date bounds are half-open in authoritative user timezone. */
export function metricRange(args:Record<string,unknown>,time:AiTimeContext){
 const today=dateValue(time.local_date)
 if(today===null)return null
 const metric=String(args.metric||'')
 if(metric==='finance_monthly_comparison') {
   if(args.period!==undefined&&args.period!=='this_month')return null
   const d=new Date(today),from=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1),prev=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)
   return {period:'month_comparison',date_from:iso(prev),date_to:iso(today+DAY),current_month_start:iso(from),as_of:iso(today),timezone:time.timezone}
 }
 const period=typeof args.period==='string'?args.period:'last_n_days'
 let from:number,to=today+DAY
 const d=new Date(today),weekday=(d.getUTCDay()+6)%7
 if(period==='this_week')from=today-weekday*DAY
 else if(period==='last_week'){to=today-weekday*DAY;from=to-7*DAY}
 else if(period==='this_month')from=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)
 else if(period==='last_month'){to=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);from=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)}
 else if(period==='custom'){
   const a=dateValue(args.date_from),b=dateValue(args.date_to)
   if(a===null||b===null)return null
   from=a;to=b
 }else if(period==='last_n_days'){
   const days=args.days===undefined?21:Number(args.days)
   if(!Number.isSafeInteger(days)||days<1||days>365)return null
   from=today-(days-1)*DAY
 }else return null
 if(from>=to||to-from>365*DAY||to>today+DAY)return null
 return {period,date_from:iso(from),date_to:iso(to),as_of:iso(today),timezone:time.timezone,days:(to-from)/DAY}
}
