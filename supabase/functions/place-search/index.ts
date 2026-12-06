import { placeSearchHandler } from './handler.ts'
import { verifiedUserHasRequiredAssurance } from '../_shared/authAssurance.ts'

const base=Deno.env.get('SUPABASE_URL')||'',anon=Deno.env.get('SUPABASE_ANON_KEY')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||''
async function adminJSON(path:string,body:unknown){
 const response=await fetch(new URL(path,base),{method:'POST',signal:AbortSignal.timeout(8000),headers:{apikey:service,Authorization:`Bearer ${service}`,'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!response.ok)throw Error('ADMIN_REQUEST_FAILED')
 return response.json()
}
Deno.serve(placeSearchHandler({
 async authenticate(token){const response=await fetch(new URL('/auth/v1/user',base),{headers:{apikey:anon,Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(8000)});if(response.status===401||response.status===403)return null;if(!response.ok)throw Error('AUTH_SERVICE_UNAVAILABLE');const user=await response.json();return verifiedUserHasRequiredAssurance(token,user)?user.id:null},
 async consumeBudget(uid,operation){return await adminJSON('/rest/v1/rpc/consume_edge_budget',{uid,operation})===true},
 apiKey:()=>Deno.env.get('GOOGLE_PLACES_API_KEY')||null,
 tomtomApiKey:()=>Deno.env.get('TOMTOM_API_KEY')||null,
 serpApiKey:()=>Deno.env.get('SERPAPI_API_KEY')||null,
 fetch,
}))
