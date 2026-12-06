const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const ts = require('typescript')

function loadPlaceSearchHandler() {
  const abs = path.resolve('supabase/functions/place-search/handler.ts')
  const source = fs.readFileSync(abs, 'utf8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(
    transpiled,
    {
      exports: mod.exports,
      module: mod,
      require,
      Response,
      Request,
      Headers,
      AbortSignal,
      URL,
      console,
    },
    { filename: abs },
  )
  return mod.exports
}

const { placeSearchHandler, parseGoogleMapsInput } = loadPlaceSearchHandler()

function makeDeps(overrides = {}) {
  return {
    async authenticate(token) {
      return token === 'valid-jwt' ? 'user-123' : null
    },
    async consumeBudget() {
      return true
    },
    apiKey() {
      return 'test-places-key'
    },
    async fetch() {
      return new Response(JSON.stringify({ places: [] }), { status: 200 })
    },
    ...overrides,
  }
}

test('parseGoogleMapsInput handles localized hosts, @lat,lon, !3d!4d, and malformed % encoding', () => {
  const trPlace = parseGoogleMapsInput(
    'https://www.google.com.tr/maps/place/Espressolab+Caddebostan/@40.9641,29.0631,17z',
  )
  assert.equal(trPlace.query, 'Espressolab Caddebostan')
  assert.equal(trPlace.lat, 40.9641)
  assert.equal(trPlace.lon, 29.0631)
  assert.ok(trPlace.url.includes('google.com.tr'))

  const bangCoords = parseGoogleMapsInput(
    'https://maps.google.com.tr/maps/place/Test+Cafe/data=!3d41.0082!4d28.9784',
  )
  assert.equal(bangCoords.query, 'Test Cafe')
  assert.equal(bangCoords.lat, 41.0082)
  assert.equal(bangCoords.lon, 28.9784)

  const malformed = parseGoogleMapsInput('https://www.google.com/maps/place/Cafe%E0%A4%A')
  assert.equal(malformed.query, 'Cafe%E0%A4%A')

  const nonGoogle = parseGoogleMapsInput('https://evil.example.com/maps/place/Fake')
  assert.equal(nonGoogle.url, null)
})

test('placeSearchHandler enforces auth, configuration check, and rate budget', async () => {
  const unauth = await placeSearchHandler(makeDeps())(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', query: 'kadikoy' }),
    }),
  )
  assert.equal(unauth.status, 401)

  const noKey = await placeSearchHandler(makeDeps({ apiKey: () => null, tomtomApiKey: () => null }))(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', query: 'kadikoy' }),
    }),
  )
  assert.equal(noKey.status, 503)
  assert.equal((await noKey.json()).error, 'PLACES_NOT_CONFIGURED')

  const limited = await placeSearchHandler(makeDeps({ consumeBudget: async () => false }))(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', query: 'kadikoy' }),
    }),
  )
  assert.equal(limited.status, 429)
  assert.equal((await limited.json()).error, 'RATE_LIMITED')
})

test('placeSearchHandler resolves short Maps links and forwards Google Places text search', async () => {
  const fetchCalls = []
  const handler = placeSearchHandler(
    makeDeps({
      async fetch(url, init) {
        fetchCalls.push({ url: String(url), init })
        if (String(url).startsWith('https://maps.app.goo.gl/')) {
          return {
            ok: true,
            status: 200,
            url: 'https://www.google.com/maps/place/Kronotrop+Moda/@40.9852,29.0281,17z',
          }
        }
        return new Response(
          JSON.stringify({
            places: [
              {
                id: 'ChIJ123456789',
                displayName: { text: 'Kronotrop Moda' },
                formattedAddress: 'Caferağa, Moda Cd., Kadıköy/İstanbul',
                location: { latitude: 40.9852, longitude: 29.0281 },
                primaryTypeDisplayName: { text: 'Kafe' },
                googleMapsUri: 'https://maps.google.com/?cid=123456',
              },
            ],
          }),
          { status: 200 },
        )
      },
    }),
  )

  const res = await handler(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', query: 'https://maps.app.goo.gl/abc123', language: 'en' }),
    }),
  )
  assert.equal(res.status, 200)
  const payload = await res.json()
  assert.equal(payload.places.length, 1)
  assert.equal(payload.places[0].id, 'ChIJ123456789')
  assert.equal(payload.places[0].title, 'Kronotrop Moda')
  assert.equal(payload.places[0].googleMapsUri, 'https://maps.google.com/?cid=123456')

  const placesBody = JSON.parse(fetchCalls[1].init.body)
  assert.equal(placesBody.textQuery, 'Kronotrop Moda')
  assert.equal(placesBody.languageCode, 'en')
  assert.equal(placesBody.locationBias.circle.center.latitude, 40.9852)
})

test('placeSearchHandler validates placeId and photo resource name for business photos', async () => {
  const badId = await placeSearchHandler(makeDeps())(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'photo', placeId: '../evil' }),
    }),
  )
  assert.equal(badId.status, 400)

  const unsafePhotoName = await placeSearchHandler(
    makeDeps({
      async fetch() {
        return new Response(
          JSON.stringify({ photos: [{ name: '../../admin/secret' }] }),
          { status: 200 },
        )
      },
    }),
  )(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'photo', placeId: 'ChIJ123456789' }),
    }),
  )
  assert.equal(unsafePhotoName.status, 200)
  assert.equal((await unsafePhotoName.json()).photo, null)

  const validPhoto = await placeSearchHandler(
    makeDeps({
      async fetch(url) {
        if (String(url).endsWith('/media?maxWidthPx=900&maxHeightPx=700&skipHttpRedirect=true')) {
          return new Response(
            JSON.stringify({ photoUri: 'https://lh3.googleusercontent.com/place-photo-1' }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            photos: [
              {
                name: 'places/ChIJ123456789/photos/AXCi2Q123',
                googleMapsUri: 'https://maps.google.com/maps/contrib/1',
                authorAttributions: [{ displayName: 'Ahmet Yılmaz', uri: 'https://maps.google.com/maps/contrib/1' }],
              },
            ],
          }),
          { status: 200 },
        )
      },
    }),
  )(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'photo', placeId: 'ChIJ123456789' }),
    }),
  )
  assert.equal(validPhoto.status, 200)
  const photoData = await validPhoto.json()
  assert.equal(photoData.photo.uri, 'https://lh3.googleusercontent.com/place-photo-1')
  assert.equal(photoData.photo.attributions[0].displayName, 'Ahmet Yılmaz')
})

test('placeSearchHandler uses TomTom as primary search provider with Maps URL location bias', async () => {
  const fetchCalls = []
  const handler = placeSearchHandler(
    makeDeps({
      tomtomApiKey: () => 'tomtom-free-key',
      apiKey: () => null,
      async fetch(url) {
        fetchCalls.push(String(url))
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'tt-poi-42',
                type: 'POI',
                poi: {
                  name: 'Tepe Restaurant Lounge',
                  categories: ['restaurant'],
                  url: 'www.tepelounge.example.com/menu',
                },
                address: {
                  freeformAddress: 'Kadıköy, İstanbul',
                },
                position: { lat: 40.9901, lon: 29.0292 },
              },
            ],
          }),
          { status: 200 },
        )
      },
    }),
  )

  const res = await handler(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'search',
        query: 'https://www.google.com.tr/maps/place/Tepe+Restaurant/@40.9901,29.0292,17z',
      }),
    }),
  )
  assert.equal(res.status, 200)
  const payload = await res.json()
  assert.equal(payload.provider, 'tomtom')
  assert.equal(payload.places.length, 1)
  assert.equal(payload.places[0].id, 'tt-poi-42')
  assert.equal(payload.places[0].source, 'tomtom')
  assert.equal(payload.places[0].website, 'https://www.tepelounge.example.com/menu')
  assert.ok(fetchCalls[0].startsWith('https://api.tomtom.com/search/2/search/Tepe%20Restaurant.json'))
  assert.ok(fetchCalls[0].includes('language=tr-TR'))
  assert.ok(fetchCalls[0].includes('lat=40.9901&lon=29.0292'))
})

test('placeSearchHandler extracts og:image safely, blocks SSRF targets, and matches Wikipedia geosearch', async () => {
  const ssrfFetched = []
  const ogRes = await placeSearchHandler(
    makeDeps({
      tomtomApiKey: () => 'tomtom-free-key',
      apiKey: () => null,
      async fetch(url) {
        ssrfFetched.push(String(url))
        return new Response(
          '<html><head><meta property="og:image" content="/assets/cover.jpg"></head></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        )
      },
    }),
  )(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'photo',
        source: 'tomtom',
        title: 'Tepe Lounge',
        website: 'https://tepelounge.example.com',
      }),
    }),
  )
  assert.equal(ogRes.status, 200)
  const ogData = await ogRes.json()
  assert.equal(ogData.photo.uri, 'https://tepelounge.example.com/assets/cover.jpg')
  assert.equal(ogData.photo.attributions[0].displayName, 'tepelounge.example.com')

  const ssrfTargets = [
    'http://127.0.0.1:8080/admin',
    'http://169.254.169.254/latest/meta-data',
    'http://localhost:8080/internal',
  ]
  for (const target of ssrfTargets) {
    let called = false
    const res = await placeSearchHandler(
      makeDeps({
        tomtomApiKey: () => 'tomtom-free-key',
        apiKey: () => null,
        async fetch() {
          called = true
          return new Response('', { status: 200 })
        },
      }),
    )(
      new Request('https://edge.local', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'photo', source: 'tomtom', title: 'SSRF Test', website: target }),
      }),
    )
    assert.equal(res.status, 200)
    assert.equal((await res.json()).photo, null)
    assert.equal(called, false)
  }

  const wikiRes = await placeSearchHandler(
    makeDeps({
      tomtomApiKey: () => 'tomtom-free-key',
      apiKey: () => null,
      async fetch(url) {
        if (String(url).includes('wikipedia.org/w/api.php')) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  1: {
                    title: 'Unrelated Mosque Nearby',
                    fullurl: 'https://tr.wikipedia.org/wiki/Unrelated',
                    thumbnail: { source: 'https://upload.wikimedia.org/unrelated.jpg' },
                  },
                  2: {
                    title: 'Galata Kulesi',
                    fullurl: 'https://tr.wikipedia.org/wiki/Galata_Kulesi',
                    thumbnail: { source: 'https://upload.wikimedia.org/galata.jpg' },
                  },
                },
              },
            }),
            { status: 200 },
          )
        }
        return new Response('', { status: 404 })
      },
    }),
  )(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'photo',
        source: 'tomtom',
        title: 'Galata Kulesi Müzesi',
        lat: 41.0256,
        lon: 28.9744,
      }),
    }),
  )
  assert.equal(wikiRes.status, 200)
  const wikiData = await wikiRes.json()
  assert.equal(wikiData.photo.uri, 'https://upload.wikimedia.org/galata.jpg')
  assert.equal(wikiData.photo.attributions[0].displayName, 'Wikipedia')
})

test('placeSearchHandler uses SerpApi only when allowSerpApi=true and upgrades Google Maps thumbnail', async () => {
  const serpCalls = []
  const handler = placeSearchHandler(
    makeDeps({
      tomtomApiKey: () => 'tomtom-free-key',
      serpApiKey: () => 'serp-test-key',
      apiKey: () => null,
      async fetch(url) {
        serpCalls.push(String(url))
        if (String(url).startsWith('https://serpapi.com/search.json')) {
          return new Response(
            JSON.stringify({
              local_results: [
                {
                  title: 'Beykoz Kahvecisi Kavacık',
                  place_id: 'ChIJ_beykoz_1',
                  thumbnail: 'https://lh5.googleusercontent.com/p/AF1QipTest=w80-h92-k-no',
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response('', { status: 404 })
      },
    }),
  )

  const mountRes = await handler(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'photo',
        source: 'tomtom',
        title: 'Beykoz Kahvecisi Kavacık',
        subtitle: 'Kavacık, Beykoz',
      }),
    }),
  )
  assert.equal(mountRes.status, 200)
  assert.equal((await mountRes.json()).photo, null)
  assert.equal(serpCalls.length, 0)

  const addRes = await handler(
    new Request('https://edge.local', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'photo',
        source: 'tomtom',
        title: 'Beykoz Kahvecisi Kavacık',
        subtitle: 'Kavacık, Beykoz',
        lat: 41.0947,
        lon: 29.0907,
        allowSerpApi: true,
      }),
    }),
  )
  assert.equal(addRes.status, 200)
  const data = await addRes.json()
  assert.equal(data.photo.uri, 'https://lh5.googleusercontent.com/p/AF1QipTest=w640-h480-k-no')
  assert.equal(data.photo.attributions[0].displayName, 'Google Maps')
  assert.ok(data.photo.googleMapsUri.includes('query_place_id=ChIJ_beykoz_1'))
  assert.equal(serpCalls.length, 1)
  assert.ok(serpCalls[0].includes('engine=google_maps'))
  assert.ok(serpCalls[0].includes('ll=@41.0947,29.0907,16z'))
})
