export type PlaceSearchDeps = {
  authenticate(token:string):Promise<string|null>
  consumeBudget(uid:string,operation:'place-search'|'place-photo'):Promise<boolean>
  tomtomApiKey?:()=>string|null
  serpApiKey?:()=>string|null
  apiKey?:()=>string|null
  fetch:typeof fetch
}

const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
}
const USER_AGENT='PomodolistPlaceResolver/1.0 (+https://github.com/pomodolist)'
const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}})
const allowedGoogleHost=(host:string)=>host==='maps.app.goo.gl'||host==='goo.gl'||/^(?:www\.|maps\.|[a-z]{2}\.)?google\.[a-z.]+$/.test(host)

function safeDecodePlaceSegment(segment:string){
  try{return decodeURIComponent(segment.replace(/\+/g,' '))}catch{return segment.replace(/\+/g,' ')}
}

export function safePublicHttpUrl(raw:string,requireHttps=false):string|null{
  const value=typeof raw==='string'?raw.trim():''
  if(!value||value.length>2000)return null
  let url:URL
  try{url=new URL(value)}catch{return null}
  if(requireHttps&&url.protocol!=='https:')return null
  if(url.protocol!=='https:'&&url.protocol!=='http:')return null
  if(url.username||url.password)return null
  if(url.port&&url.port!=='80'&&url.port!=='443')return null
  const host=url.hostname.toLowerCase()
  if(!host||!host.includes('.'))return null
  if(host==='localhost'||host.endsWith('.local')||host.endsWith('.internal')||host.endsWith('.localhost'))return null
  if(host.startsWith('[')||host.endsWith(']')||host.includes(':'))return null
  if(/^\d+(?:\.\d+){1,3}$/.test(host))return null
  return url.href
}

function normalizeWebsiteUrl(raw:unknown):string|null{
  if(typeof raw!=='string')return null
  const trimmed=raw.trim()
  if(!trimmed)return null
  const withScheme=/^https?:\/\//i.test(trimmed)?trimmed:`https://${trimmed}`
  return safePublicHttpUrl(withScheme)
}

export function parseGoogleMapsInput(raw:string){
  const value=raw.trim();let url:URL|null=null
  try{url=new URL(value)}catch{return {query:value,url:null as string|null,lat:null as number|null,lon:null as number|null}}
  if(!allowedGoogleHost(url.hostname.toLowerCase()))return {query:value,url:null as string|null,lat:null as number|null,lon:null as number|null}
  const match=url.pathname.match(/\/place\/([^/]+)/i)
  const at=url.href.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
  const bang=url.href.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  const lat=at?Number(at[1]):bang?Number(bang[1]):null
  const lon=at?Number(at[2]):bang?Number(bang[2]):null
  const extracted=url.searchParams.get('query')||url.searchParams.get('q')||(match?.[1]?safeDecodePlaceSegment(match[1]):'')
  const query=extracted||(lat!==null&&lon!==null?`${lat},${lon}`:value)
  return {query,url:url.href,lat,lon}
}

async function resolveMapsInput(raw:string,fetcher:typeof fetch){
  const parsed=parseGoogleMapsInput(raw)
  if(!parsed.url||!['maps.app.goo.gl','goo.gl'].includes(new URL(parsed.url).hostname))return parsed
  try{
    const response=await fetcher(parsed.url,{redirect:'follow',signal:AbortSignal.timeout(6000)})
    return parseGoogleMapsInput(response.url||parsed.url)
  }catch{return parsed}
}

function normalizedPlace(place:any){
  const displayName=typeof place?.displayName?.text==='string'?place.displayName.text.trim():''
  const address=typeof place?.formattedAddress==='string'?place.formattedAddress.trim():''
  if(!place?.id||!displayName)return null
  return {
    id:String(place.id),
    source:'google_places',
    title:displayName,
    subtitle:address||String(place?.primaryTypeDisplayName?.text||''),
    googleMapsUri:typeof place.googleMapsUri==='string'?place.googleMapsUri:null,
    lat:Number.isFinite(place?.location?.latitude)?place.location.latitude:null,
    lon:Number.isFinite(place?.location?.longitude)?place.location.longitude:null,
    placeType:typeof place?.primaryTypeDisplayName?.text==='string'?place.primaryTypeDisplayName.text:null,
    website:null as string|null,
  }
}

function normalizedTomTomPlace(result:any,resolvedUrl:string|null){
  const id=typeof result?.id==='string'||typeof result?.id==='number'?String(result.id).trim():''
  const poiName=typeof result?.poi?.name==='string'?result.poi.name.trim():''
  const freeform=typeof result?.address?.freeformAddress==='string'?result.address.freeformAddress.trim():''
  const title=poiName||freeform
  if(!id||!title)return null
  const parts=[result?.address?.municipalitySubdivision,result?.address?.municipality,result?.address?.country]
    .filter((v:unknown):v is string=>typeof v==='string'&&v.trim().length>0)
    .map((v:string)=>v.trim())
  const category=Array.isArray(result?.poi?.categories)&&typeof result.poi.categories[0]==='string'
    ?result.poi.categories[0].trim()
    :null
  const subtitle=freeform&&freeform!==title?freeform:parts.join(', ')||category||''
  const lat=Number.isFinite(result?.position?.lat)?Number(result.position.lat):null
  const lon=Number.isFinite(result?.position?.lon)?Number(result.position.lon):null
  return {
    id,
    source:'tomtom',
    title,
    subtitle,
    googleMapsUri:resolvedUrl||null,
    lat,
    lon,
    placeType:category||(typeof result?.entityType==='string'?result.entityType:typeof result?.type==='string'?result.type:null),
    website:normalizeWebsiteUrl(result?.poi?.url),
  }
}

function extractMetaImageFromHtml(html:string):string|null{
  const head=html.slice(0,65536)
  const metaTags=head.match(/<meta\b[^>]*>/gi)||[]
  const targets=['og:image:secure_url','og:image','twitter:image']
  const attrs=new Map<string,string>()
  for(const tag of metaTags){
    const propMatch=tag.match(/\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    const contentMatch=tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
    const key=(propMatch?.[1]||propMatch?.[2]||propMatch?.[3]||'').trim().toLowerCase()
    const val=(contentMatch?.[1]||contentMatch?.[2]||contentMatch?.[3]||'').trim()
    if(key&&val&&targets.includes(key)&&!attrs.has(key))attrs.set(key,val)
  }
  for(const target of targets){
    const found=attrs.get(target)
    if(found)return found
  }
  return null
}

async function fetchWebsiteOgImage(websiteUrl:string|null,fetcher:typeof fetch){
  let currentUrl=websiteUrl?safePublicHttpUrl(websiteUrl):null
  if(!currentUrl)return null
  try{
    let response:Response|null=null
    let finalUrl=currentUrl
    for(let hop=0;hop<=2;hop++){
      const res=await fetcher(currentUrl,{redirect:'manual',signal:AbortSignal.timeout(5000),headers:{Accept:'text/html,application/xhtml+xml','User-Agent':USER_AGENT}})
      if(res.status>=300&&res.status<400){
        const loc=res.headers.get('location')
        if(!loc||hop===2)return null
        let nextRaw:string
        try{nextRaw=new URL(loc,currentUrl).href}catch{return null}
        const safeNext=safePublicHttpUrl(nextRaw)
        if(!safeNext)return null
        currentUrl=safeNext
        finalUrl=safeNext
        continue
      }
      response=res
      break
    }
    if(!response||!response.ok)return null
    const contentType=(response.headers.get('content-type')||'').toLowerCase()
    if(contentType&&!contentType.includes('text/html')&&!contentType.includes('application/xhtml+xml'))return null
    const html=(await response.text()).slice(0,65536)
    const candidate=extractMetaImageFromHtml(html)
    if(!candidate)return null
    let resolvedCandidate:string
    try{resolvedCandidate=new URL(candidate,finalUrl).href}catch{return null}
    const safeImage=safePublicHttpUrl(resolvedCandidate,true)
    if(!safeImage)return null
    const host=new URL(finalUrl).hostname.replace(/^www\./,'')
    return {uri:safeImage,googleMapsUri:null,attributions:[{displayName:host,uri:finalUrl}]}
  }catch{return null}
}

function tokenizeTitle(value:string):string[]{
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu,' ')
    .split(/\s+/)
    .filter((token)=>token.length>=3)
}

function titlesMatch(queryTitle:string,pageTitle:string):boolean{
  const a=queryTitle.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu,' ').replace(/\s+/g,' ').trim()
  const b=pageTitle.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu,' ').replace(/\s+/g,' ').trim()
  if(!a||!b)return false
  if(a.includes(b)||b.includes(a))return true
  const tokensA=new Set(tokenizeTitle(a))
  const tokensB=new Set(tokenizeTitle(b))
  if(!tokensA.size||!tokensB.size)return false
  let overlap=0
  for(const tok of tokensA)if(tokensB.has(tok))overlap++
  const minSize=Math.min(tokensA.size,tokensB.size)
  return overlap/minSize>=0.5
}

async function fetchWikipediaGeoPhoto(title:string,lat:number,lon:number,languageCode:'tr'|'en',fetcher:typeof fetch){
  const langs=languageCode==='en'?['en']:['tr','en']
  for(const lang of langs){
    try{
      const url=`https://${lang}.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=350&ggslimit=5&prop=pageimages|info&inprop=url&piprop=thumbnail&pithumbsize=700&format=json`
      const res=await fetcher(url,{signal:AbortSignal.timeout(5000),headers:{Accept:'application/json','User-Agent':USER_AGENT}})
      if(!res.ok)continue
      const data=await res.json()
      const pages=data?.query?.pages&&typeof data.query.pages==='object'?Object.values(data.query.pages) as any[]:[]
      for(const page of pages){
        const thumb=typeof page?.thumbnail?.source==='string'?safePublicHttpUrl(page.thumbnail.source,true):null
        const pageTitle=typeof page?.title==='string'?page.title:''
        if(!thumb||!titlesMatch(title,pageTitle))continue
        const pageUrl=typeof page?.fullurl==='string'?safePublicHttpUrl(page.fullurl,true):null
        return {uri:thumb,googleMapsUri:null,attributions:[{displayName:'Wikipedia',uri:pageUrl}]}
      }
    }catch{continue}
  }
  return null
}

function upgradeGoogleThumbnail(raw:unknown):string|null{
  if(typeof raw!=='string')return null
  const safe=safePublicHttpUrl(raw,true)
  if(!safe)return null
  try{
    const parsed=new URL(safe)
    if(/^lh\d+\.googleusercontent\.com$/i.test(parsed.hostname)){
      return parsed.href.replace(/=w\d+-h\d+(?:-[a-z0-9]+)*/i,'=w640-h480-k-no')
    }
    return safe
  }catch{return safe}
}

async function fetchSerpApiPlacePhoto(
  title:string,
  subtitle:string,
  lat:number|null,
  lon:number|null,
  languageCode:'tr'|'en',
  serpKey:string,
  fetcher:typeof fetch,
){
  const query=[title,subtitle].filter(Boolean).join(', ').trim()||title
  if(!query)return null
  try{
    let url=`https://serpapi.com/search.json?engine=google_maps&type=search&q=${encodeURIComponent(query)}&hl=${languageCode}&gl=tr&api_key=${encodeURIComponent(serpKey)}`
    if(lat!==null&&lon!==null&&Number.isFinite(lat)&&Number.isFinite(lon)){
      url+=`&ll=@${lat},${lon},16z`
    }
    const res=await fetcher(url,{signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}})
    if(!res.ok)return null
    const data=await res.json()
    const placeRes=data?.place_results&&typeof data.place_results==='object'?data.place_results:null
    const localList=Array.isArray(data?.local_results)?data.local_results:[]
    const candidate=(placeRes&&typeof placeRes.thumbnail==='string'?placeRes:null)||localList.find((r:any)=>typeof r?.thumbnail==='string')||null
    const thumb=upgradeGoogleThumbnail(candidate?.thumbnail)
    if(!thumb)return null
    const placeId=typeof candidate?.place_id==='string'?candidate.place_id.trim():''
    const googleMapsUri=placeId
      ?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(candidate?.title||title))}&query_place_id=${encodeURIComponent(placeId)}`
      :null
    return {uri:thumb,googleMapsUri,attributions:[{displayName:'Google Maps',uri:googleMapsUri}]}
  }catch{return null}
}

export function placeSearchHandler(deps:PlaceSearchDeps){return async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors})
  if(req.method!=='POST')return json(405,{error:'METHOD_NOT_ALLOWED'})
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'')
  let uid:string|null
  try{uid=token?await deps.authenticate(token):null}catch{return json(503,{error:'AUTH_SERVICE_UNAVAILABLE'})}
  if(!uid)return json(401,{error:'UNAUTHORIZED'})
  let body:any
  try{body=await req.json()}catch{return json(400,{error:'INVALID_INPUT'})}
  const tomtomKey=deps.tomtomApiKey?.()||null
  const serpKey=deps.serpApiKey?.()||null
  const googleKey=deps.apiKey?.()||null

  if(body?.action==='search'){
    if(!tomtomKey&&!googleKey)return json(503,{error:'PLACES_NOT_CONFIGURED'})
    const raw=typeof body.query==='string'?body.query.trim():''
    if(!raw||raw.length>500)return json(400,{error:'INVALID_INPUT'})
    try{if(!await deps.consumeBudget(uid,'place-search'))return json(429,{error:'RATE_LIMITED'})}catch{return json(503,{error:'BUDGET_UNAVAILABLE'})}
    const languageCode=body?.language==='en'?'en':'tr'
    const input=await resolveMapsInput(raw,deps.fetch)
    if(tomtomKey){
      try{
        const lang=languageCode==='en'?'en-US':'tr-TR'
        let endpoint=`https://api.tomtom.com/search/2/search/${encodeURIComponent(input.query)}.json?key=${encodeURIComponent(tomtomKey)}&limit=12&language=${lang}&typeahead=true&idxSet=POI,Geo,PAD,Addr,Str`
        if(input.lat!==null&&input.lon!==null)endpoint+=`&lat=${input.lat}&lon=${input.lon}&radius=5000`
        const response=await deps.fetch(endpoint,{signal:AbortSignal.timeout(10000)})
        if(!response.ok)return json(response.status===429?429:502,{error:response.status===429?'RATE_LIMITED':'PLACE_SEARCH_FAILED'})
        const data=await response.json()
        const places=(Array.isArray(data?.results)?data.results:[]).map((r:any)=>normalizedTomTomPlace(r,input.url)).filter(Boolean)
        return json(200,{provider:'tomtom',places,resolvedUrl:input.url})
      }catch{return json(502,{error:'PLACE_SEARCH_FAILED'})}
    }
    const payload:any={textQuery:input.query,languageCode,regionCode:'TR',maxResultCount:12,includePureServiceAreaBusinesses:true}
    if(input.lat!==null&&input.lon!==null)payload.locationBias={circle:{center:{latitude:input.lat,longitude:input.lon},radius:2500}}
    try{
      const response=await deps.fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json','X-Goog-Api-Key':googleKey!,'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName,places.googleMapsUri'},body:JSON.stringify(payload)})
      if(!response.ok)return json(response.status===429?429:502,{error:response.status===429?'RATE_LIMITED':'PLACE_SEARCH_FAILED'})
      const data=await response.json(),places=(Array.isArray(data?.places)?data.places:[]).map(normalizedPlace).filter(Boolean)
      return json(200,{provider:'google_places',places,resolvedUrl:input.url})
    }catch{return json(502,{error:'PLACE_SEARCH_FAILED'})}
  }

  if(body?.action==='photo'){
    const isGoogleMode=body.source==='google_places'||(!body.source&&!body.website&&!body.title&&typeof body.placeId==='string')
    if(isGoogleMode){
      if(!googleKey)return json(503,{error:'PLACES_NOT_CONFIGURED'})
      const placeId=typeof body.placeId==='string'?body.placeId.trim():''
      if(!/^[A-Za-z0-9_-]{5,300}$/.test(placeId))return json(400,{error:'INVALID_INPUT'})
      try{if(!await deps.consumeBudget(uid,'place-photo'))return json(429,{error:'RATE_LIMITED'})}catch{return json(503,{error:'BUDGET_UNAVAILABLE'})}
      try{
        const details=await deps.fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,{signal:AbortSignal.timeout(10000),headers:{'X-Goog-Api-Key':googleKey,'X-Goog-FieldMask':'photos'}})
        if(!details.ok)return json(502,{error:'PLACE_PHOTO_FAILED'})
        const first=(await details.json())?.photos?.[0]
        if(typeof first?.name!=='string'||!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(first.name))return json(200,{photo:null})
        const media=await deps.fetch(`https://places.googleapis.com/v1/${first.name}/media?maxWidthPx=900&maxHeightPx=700&skipHttpRedirect=true`,{signal:AbortSignal.timeout(10000),headers:{'X-Goog-Api-Key':googleKey}})
        if(!media.ok)return json(502,{error:'PLACE_PHOTO_FAILED'})
        const value=await media.json()
        const attributions=Array.isArray(first.authorAttributions)?first.authorAttributions.map((a:any)=>({displayName:String(a?.displayName||''),uri:typeof a?.uri==='string'?a.uri:null})).filter((a:any)=>a.displayName):[]
        return json(200,{photo:typeof value?.photoUri==='string'?{uri:value.photoUri,googleMapsUri:typeof first.googleMapsUri==='string'?first.googleMapsUri:null,attributions}:null})
      }catch{return json(502,{error:'PLACE_PHOTO_FAILED'})}
    }

    const website=normalizeWebsiteUrl(body.website)
    const mapUrl=typeof body.mapUrl==='string'?safePublicHttpUrl(body.mapUrl,true):null
    const title=typeof body.title==='string'?body.title.trim().slice(0,240):''
    const subtitle=typeof body.subtitle==='string'?body.subtitle.trim().slice(0,240):''
    const lat=typeof body.lat==='number'&&Number.isFinite(body.lat)?body.lat:null
    const lon=typeof body.lon==='number'&&Number.isFinite(body.lon)?body.lon:null
    const languageCode=body?.language==='en'?'en':'tr'
    const allowSerpApi=body.allowSerpApi===true
    if(!website&&!title&&!mapUrl)return json(400,{error:'INVALID_INPUT'})
    try{if(!await deps.consumeBudget(uid,'place-photo'))return json(429,{error:'RATE_LIMITED'})}catch{return json(503,{error:'BUDGET_UNAVAILABLE'})}

    let photo=allowSerpApi&&serpKey&&title
      ?await fetchSerpApiPlacePhoto(title,subtitle,lat,lon,languageCode,serpKey,deps.fetch)
      :null
    if(!photo&&mapUrl&&allowedGoogleHost(new URL(mapUrl).hostname.toLowerCase())){
      const resolved=await resolveMapsInput(mapUrl,deps.fetch)
      const targetMapUrl=resolved.url?safePublicHttpUrl(resolved.url,true):mapUrl
      if(targetMapUrl)photo=await fetchWebsiteOgImage(targetMapUrl,deps.fetch)
    }
    if(!photo&&website){
      photo=await fetchWebsiteOgImage(website,deps.fetch)
    }
    if(!photo&&title&&lat!==null&&lon!==null){
      photo=await fetchWikipediaGeoPhoto(title,lat,lon,languageCode,deps.fetch)
    }
    return json(200,{photo:photo||null})
  }

  return json(400,{error:'INVALID_INPUT'})
}}
