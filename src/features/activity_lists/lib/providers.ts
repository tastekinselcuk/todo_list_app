export type ActivityType = 'movie' | 'series' | 'place' | 'book' | 'custom'
export type ActivitySource = 'tmdb' | 'openlibrary' | 'photon' | 'google_places' | 'tomtom' | 'manual'

export interface PlacePhotoAttribution {
  displayName: string
  uri: string | null
}

export interface PlacePhoto {
  uri: string
  googleMapsUri: string | null
  attributions: PlacePhotoAttribution[]
}

export interface PlacePhotoRequest {
  cacheKey: string
  source?: string | null
  placeId?: string | null
  title?: string
  subtitle?: string | null
  website?: string | null
  mapUrl?: string | null
  lat?: number | null
  lon?: number | null
  language?: 'tr' | 'en'
  allowSerpApi?: boolean
}

export interface SearchResult {
  externalId: string
  externalSource: ActivitySource
  type: ActivityType
  title: string
  subtitle: string
  imageUrl: string | null
  meta: Record<string, unknown>
}

export function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null
  } catch {
    return null
  }
}

const isGoogleMapsHost = (host: string) =>
  host === 'maps.app.goo.gl' ||
  host === 'goo.gl' ||
  /^(?:www\.|maps\.|[a-z]{2}\.)?google\.[a-z.]+$/.test(host)

function safeDecodePlaceSegment(segment: string): string {
  try {
    return decodeURIComponent(segment.replace(/\+/g, ' '))
  } catch {
    return segment.replace(/\+/g, ' ')
  }
}

export function parseManualPlaceInput(raw: string): {
  title: string
  subtitle: string
  mapUrl: string | null
  lat: number | null
  lon: number | null
  isGoogleMapsUrl: boolean
} {
  const trimmed = raw.trim()
  const safeUrl = safeHttpsUrl(trimmed)
  if (!safeUrl) {
    return { title: trimmed, subtitle: '', mapUrl: null, lat: null, lon: null, isGoogleMapsUrl: false }
  }
  const parsedUrl = new URL(safeUrl)
  const host = parsedUrl.hostname.toLowerCase()
  const isGoogle = isGoogleMapsHost(host)
  const at = parsedUrl.href.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
  const bang = parsedUrl.href.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  const lat = at ? Number(at[1]) : bang ? Number(bang[1]) : null
  const lon = at ? Number(at[2]) : bang ? Number(bang[2]) : null
  const placeMatch = parsedUrl.pathname.match(/\/place\/([^/]+)/i)
  const extracted =
    parsedUrl.searchParams.get('query') ||
    parsedUrl.searchParams.get('q') ||
    (placeMatch?.[1] ? safeDecodePlaceSegment(placeMatch[1]) : '')
  const cleanTitle = extracted.trim()
  return {
    title: cleanTitle || (isGoogle ? '' : host),
    subtitle: cleanTitle ? host : '',
    mapUrl: safeUrl,
    lat: lat !== null && Number.isFinite(lat) ? lat : null,
    lon: lon !== null && Number.isFinite(lon) ? lon : null,
    isGoogleMapsUrl: isGoogle,
  }
}

export function placeMapUrl(item: {
  type: string
  title: string
  subtitle?: string | null
  external_id?: string | null
  external_source?: string | null
  meta?: Record<string, unknown> | null
}): string | null {
  if (item.type !== 'place') return null
  const meta = item.meta || {}
  const explicitGoogle = safeHttpsUrl(meta.googleMapsUri)
  if (explicitGoogle) return explicitGoogle
  const explicitMap = safeHttpsUrl(meta.mapUrl)
  if (explicitMap) return explicitMap
  if (item.external_source === 'google_places' && item.external_id) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.title || '')}&query_place_id=${encodeURIComponent(item.external_id)}`
  }
  const label = [item.title, item.subtitle].filter((v) => typeof v === 'string' && v.trim()).join(', ').trim()
  if (item.external_source === 'tomtom' && label) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`
  }
  const lat = typeof meta.lat === 'number' ? meta.lat : Number(meta.lat)
  const lon = typeof meta.lon === 'number' ? meta.lon : Number(meta.lon)
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
  }
  return label ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}` : null
}

export function itemExternalUrl(item: {
  type: string
  meta?: Record<string, unknown> | null
}): string | null {
  if (item.type !== 'custom') return null
  return safeHttpsUrl(item.meta?.linkUrl)
}

export function placeMapPreviewUrl(item: {
  type: string
  meta?: Record<string, unknown> | null
}): string | null {
  if (item.type !== 'place') return null
  const meta = item.meta || {}
  const lat = typeof meta.lat === 'number' ? meta.lat : Number(meta.lat)
  const lon = typeof meta.lon === 'number' ? meta.lon : Number(meta.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
    return null
  }
  const z = 16
  const n = 2 ** z
  const x = Math.floor(((lon + 180) / 360) * n)
  const latRad = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`
}

async function invokePlaceFunction<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T | null> {
  try {
    const mod = await import('@/lib/supabase')
    const supabase = mod?.supabase
    if (!supabase?.functions?.invoke) return null
    const { data, error } = await supabase.functions.invoke('place-search', { body })
    if (error || !data || (data as { error?: unknown }).error) return null
    return data as T
  } catch {
    return null
  }
}

const placePhotoCache = new Map<string, PlacePhoto | null>()
const placePhotoInFlight = new Map<string, Promise<PlacePhoto | null>>()

export function getCachedPlacePhoto(placeId: string): PlacePhoto | null | undefined {
  return placePhotoCache.get(placeId)
}

export async function fetchPlacePhoto(input: string | PlacePhotoRequest): Promise<PlacePhoto | null> {
  const isString = typeof input === 'string'
  const key = (isString ? input : input.cacheKey).trim()
  if (!key) return null
  const allowSerpApi = !isString && input.allowSerpApi === true
  if (placePhotoCache.has(key)) {
    const cached = placePhotoCache.get(key)
    if (cached !== null || !allowSerpApi) return cached ?? null
  }
  const existing = placePhotoInFlight.get(key)
  if (existing) return existing

  const requestBody: Record<string, unknown> = isString
    ? { action: 'photo', source: 'google_places', placeId: key }
    : {
        action: 'photo',
        source: input.source || undefined,
        placeId: input.placeId || undefined,
        title: input.title || undefined,
        subtitle: input.subtitle || undefined,
        website: input.website || undefined,
        mapUrl: input.mapUrl || undefined,
        lat: input.lat ?? undefined,
        lon: input.lon ?? undefined,
        language: input.language || 'tr',
        allowSerpApi: allowSerpApi || undefined,
      }

  const task = (async (): Promise<PlacePhoto | null> => {
    const data = await invokePlaceFunction<{ photo?: Record<string, unknown> | null }>(requestBody)
    const rawPhoto = data?.photo
    const uri = safeHttpsUrl(rawPhoto?.uri)
    if (!rawPhoto || !uri) {
      placePhotoCache.set(key, null)
      return null
    }
    const attributions: PlacePhotoAttribution[] = Array.isArray(rawPhoto.attributions)
      ? rawPhoto.attributions
          .map((a: Record<string, unknown>) => ({
            displayName: typeof a?.displayName === 'string' ? a.displayName.trim() : '',
            uri: safeHttpsUrl(a?.uri),
          }))
          .filter((a) => a.displayName.length > 0)
      : []
    const resolved: PlacePhoto = {
      uri,
      googleMapsUri: safeHttpsUrl(rawPhoto.googleMapsUri),
      attributions,
    }
    placePhotoCache.set(key, resolved)
    return resolved
  })().finally(() => {
    placePhotoInFlight.delete(key)
  })

  placePhotoInFlight.set(key, task)
  return task
}

const TMDB_BASE = 'https://api.themoviedb.org/3'
const TMDB_IMG = 'https://image.tmdb.org/t/p/w500'

function getTmdbKey(): string | null {
  const key = import.meta.env.VITE_TMDB_API_KEY
  return key && String(key).trim() ? String(key).trim() : null
}

async function searchTmdb(
  type: 'movie' | 'series',
  query: string,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const apiKey = getTmdbKey()
  if (!apiKey) {
    throw new Error('TMDB_KEY_MISSING')
  }

  const path = type === 'movie' ? 'search/movie' : 'search/tv'
  const url = `${TMDB_BASE}/${path}?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}&language=tr-TR&include_adult=false&page=1`

  const res = await fetch(url,{signal})
  if (!res.ok) throw new Error('TMDB_SEARCH_FAILED')
  const data = await res.json()
  const results = Array.isArray(data.results) ? data.results : []

  return results.slice(0, 12).map((item: Record<string, unknown>) => {
    const title =
      type === 'movie'
        ? String(item.title || item.original_title || 'Untitled')
        : String(item.name || item.original_name || 'Untitled')
    const date =
      type === 'movie'
        ? String(item.release_date || '')
        : String(item.first_air_date || '')
    const year = date.slice(0, 4)
    const poster = item.poster_path ? `${TMDB_IMG}${item.poster_path}` : null

    return {
      externalId: String(item.id),
      externalSource: 'tmdb' as const,
      type,
      title,
      subtitle: year || (type === 'movie' ? 'Film' : 'Dizi'),
      imageUrl: poster,
      meta: {
        voteAverage: item.vote_average,
        overview: item.overview,
        originalTitle:
          type === 'movie' ? item.original_title : item.original_name,
      },
    }
  })
}

async function searchBooks(query: string,signal?:AbortSignal): Promise<SearchResult[]> {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12&fields=key,title,author_name,first_publish_year,cover_i,edition_count`

  const res = await fetch(url,{signal})
  if (!res.ok) throw new Error('OPENLIBRARY_SEARCH_FAILED')
  const data = await res.json()
  const docs = Array.isArray(data.docs) ? data.docs : []

  return docs.map((doc: Record<string, unknown>) => {
    const authors = Array.isArray(doc.author_name)
      ? (doc.author_name as string[]).slice(0, 2).join(', ')
      : ''
    const year = doc.first_publish_year ? String(doc.first_publish_year) : ''
    const coverId = doc.cover_i
    const imageUrl = coverId
      ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
      : null
    const key = String(doc.key || '')

    return {
      externalId: key || String(doc.title),
      externalSource: 'openlibrary' as const,
      type: 'book' as const,
      title: String(doc.title || 'Untitled'),
      subtitle: [authors, year].filter(Boolean).join(' · ') || 'Kitap',
      imageUrl,
      meta: {
        authors: doc.author_name,
        firstPublishYear: doc.first_publish_year,
        editionCount: doc.edition_count,
      },
    }
  })
}

async function fetchWikipediaThumb(title: string,signal?:AbortSignal): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
    const res = await fetch(url,{signal})
    if (!res.ok) return null
    const data = await res.json()
    return data?.thumbnail?.source || data?.originalimage?.source || null
  } catch {
    return null
  }
}

function mapEdgePlace(
  place: Record<string, unknown>,
  resolvedUrl: string | null,
  defaultSource: 'tomtom' | 'google_places',
): SearchResult | null {
  const id = typeof place.id === 'string' ? place.id.trim() : ''
  const title = typeof place.title === 'string' ? place.title.trim() : ''
  if (!id || !title) return null
  const source =
    place.source === 'tomtom'
      ? 'tomtom'
      : place.source === 'google_places'
        ? 'google_places'
        : defaultSource
  const googleMapsUri = safeHttpsUrl(place.googleMapsUri)
  const fallbackUrl = safeHttpsUrl(resolvedUrl)
  return {
    externalId: id,
    externalSource: source,
    type: 'place',
    title,
    subtitle: typeof place.subtitle === 'string' ? place.subtitle.trim() : '',
    imageUrl: null,
    meta: {
      googleMapsUri,
      mapUrl: googleMapsUri || fallbackUrl || null,
      lat: typeof place.lat === 'number' && Number.isFinite(place.lat) ? place.lat : null,
      lon: typeof place.lon === 'number' && Number.isFinite(place.lon) ? place.lon : null,
      placeType: typeof place.placeType === 'string' ? place.placeType : null,
      website: safeHttpsUrl(place.website),
    },
  }
}

export async function resolvePlaceFromUrl(rawUrl: string, signal?: AbortSignal): Promise<SearchResult | null> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const data = await invokePlaceFunction<{ provider?: string; places?: Array<Record<string, unknown>>; resolvedUrl?: string | null }>({
    action: 'search',
    query: rawUrl.trim(),
  })
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const defaultSource = data?.provider === 'tomtom' ? 'tomtom' : 'google_places'
  const places = Array.isArray(data?.places) ? data.places : []
  const resolvedUrl = typeof data?.resolvedUrl === 'string' ? data.resolvedUrl : null
  for (const item of places) {
    const mapped = mapEdgePlace(item, resolvedUrl, defaultSource)
    if (mapped) return mapped
  }
  return null
}

async function searchPlacesWithPhoton(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  // Photon (Komoot) — browser-friendly geocoder fallback, no API key
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=10`

  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error('PHOTON_SEARCH_FAILED')
  const data = await res.json()
  const features = Array.isArray(data.features) ? data.features : []

  const mapped = await Promise.all(
    features.map(async (feature: Record<string, unknown>, index: number) => {
      const props = (feature.properties || {}) as Record<string, unknown>
      const name = String(props.name || props.street || props.city || 'Place')
      const parts = [props.city, props.state, props.country].filter(Boolean).map(String)
      const subtitle = parts.join(', ') || String(props.type || 'place')
      const osmId = props.osm_id != null ? String(props.osm_id) : `photon-${index}-${name}`
      const coords = Array.isArray((feature as { geometry?: { coordinates?: number[] } }).geometry?.coordinates)
        ? (feature as { geometry: { coordinates: number[] } }).geometry.coordinates
        : null
      const imageUrl = await fetchWikipediaThumb(name, signal)

      return {
        externalId: osmId,
        externalSource: 'photon' as const,
        type: 'place' as const,
        title: name,
        subtitle,
        imageUrl,
        meta: {
          lat: coords?.[1],
          lon: coords?.[0],
          osmType: props.osm_type,
          placeType: props.type,
          fullName: [name, ...parts].join(', '),
        },
      }
    }),
  )

  return mapped
}

async function searchPlaces(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const parsed = parseManualPlaceInput(query)
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  const data = await invokePlaceFunction<{ provider?: string; places?: Array<Record<string, unknown>>; resolvedUrl?: string | null }>({
    action: 'search',
    query,
  })
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  if (data && Array.isArray(data.places)) {
    const defaultSource = data.provider === 'tomtom' ? 'tomtom' : 'google_places'
    const resolvedUrl = typeof data.resolvedUrl === 'string' ? data.resolvedUrl : null
    const edgeResults = data.places
      .map((item) => mapEdgePlace(item, resolvedUrl, defaultSource))
      .filter((item): item is SearchResult => item !== null)
    if (edgeResults.length > 0) {
      return edgeResults
    }
  }

  const fallbackQuery = parsed.mapUrl ? parsed.title : query
  if (!fallbackQuery.trim()) return []
  return searchPlacesWithPhoton(fallbackQuery, signal)
}

export async function searchActivities(
  type: ActivityType,
  query: string,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const q = query.trim()
  if (!q) return []

  switch (type) {
    case 'movie':
      return searchTmdb('movie', q,signal)
    case 'series':
      return searchTmdb('series', q,signal)
    case 'book':
      return searchBooks(q,signal)
    case 'place':
      return searchPlaces(q,signal)
    default:
      return []
  }
}

export function isTmdbConfigured(): boolean {
  return Boolean(getTmdbKey())
}
