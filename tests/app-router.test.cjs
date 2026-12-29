const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(source, dependencies = {}, globals = {}) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require: (name) => dependencies[name] || require(name),
    console,
    ...globals,
  })
  return exports
}

const usernameLib = load(fs.readFileSync('src/lib/username.ts', 'utf8'))
const router = load(fs.readFileSync('src/lib/appRouter.ts', 'utf8'), { './username': usernameLib })

test('parseAppPath and buildAppPath cover all workspace modules, screens, and profile URLs symmetrically', () => {
  assert.equal(router.parseAppPath('/'), null)
  assert.equal(router.parseAppPath('/index.html'), null)
  assert.equal(router.parseAppPath('/unknown/route/here'), null)

  const roundTrips = [
    ['/plans', { view: 'workspace', module: 'plans', subView: 'timeless' }, '/plans'],
    ['/plans/daily', { view: 'workspace', module: 'plans', subView: 'daily' }, '/plans/daily'],
    ['/plans/weekly', { view: 'workspace', module: 'plans', subView: 'weekly' }, '/plans/weekly'],
    ['/notes', { view: 'workspace', module: 'detailed' }, '/notes'],
    ['/vault', { view: 'workspace', module: 'secure' }, '/vault'],
    ['/code', { view: 'workspace', module: 'code' }, '/code'],
    ['/tasks', { view: 'workspace', module: 'tasks', subView: 'calendar' }, '/tasks'],
    ['/calendar', { view: 'workspace', module: 'tasks', subView: 'calendar' }, '/tasks'],
    ['/tasks/list', { view: 'workspace', module: 'tasks', subView: 'list' }, '/tasks/list'],
    ['/tasks/board', { view: 'workspace', module: 'tasks', subView: 'board' }, '/tasks/board'],
    ['/routines', { view: 'workspace', module: 'periodic' }, '/routines'],
    ['/learning', { view: 'workspace', module: 'learning', subView: 'topics' }, '/learning'],
    ['/learning/mistakes', { view: 'workspace', module: 'learning', subView: 'mistakes' }, '/learning/mistakes'],
    ['/flashcards', { view: 'workspace', module: 'flashcards' }, '/flashcards'],
    ['/workout', { view: 'workspace', module: 'workout' }, '/workout'],
    ['/lists', { view: 'workspace', module: 'activities' }, '/lists'],
    ['/finance', { view: 'workspace', module: 'finance', subView: 'transaction' }, '/finance'],
    ['/finance/positions', { view: 'workspace', module: 'finance', subView: 'position' }, '/finance/positions'],
    ['/search', { view: 'workspace', module: 'plans', action: 'search' }, '/search'],
    ['/trash', { view: 'workspace', module: 'plans', action: 'trash' }, '/trash'],
    ['/community', { view: 'voice' }, '/voice-rooms'],
    ['/voice-rooms', { view: 'voice' }, '/voice-rooms'],
    ['/chat', { view: 'chat' }, '/chat'],
    ['/analytics', { view: 'analytics', section: 'activity' }, '/analytics'],
    ['/analytics/finance', { view: 'analytics', section: 'finance' }, '/analytics/finance'],
    ['/settings', { view: 'settings', section: 'appearance' }, '/settings'],
    ['/settings/security', { view: 'settings', section: 'security' }, '/settings/security'],
    ['/settings/workspaces', { view: 'settings', section: 'workspaces' }, '/settings/workspaces'],
    ['/myprofile', { view: 'profile', self: true }, '/myprofile'],
    ['/profile/', { view: 'profile', self: true }, '/myprofile'],
    ['/@Selcuk.Dev', { view: 'profile', username: 'selcuk.dev' }, '/@selcuk.dev'],
    ['/u/11111111-1111-4111-8111-111111111111', { view: 'profile', userId: '11111111-1111-4111-8111-111111111111' }, '/u/11111111-1111-4111-8111-111111111111'],
  ]

  for (const [input, expectedRoute, expectedPath] of roundTrips) {
    const parsed = router.parseAppPath(input)
    assert.deepEqual(JSON.parse(JSON.stringify(parsed)), expectedRoute, `parse mismatch for ${input}`)
    assert.equal(router.buildAppPath(parsed), expectedPath, `build mismatch for ${input}`)
  }

  assert.equal(router.parseAppPath('/@ab'), null)
  assert.equal(router.parseAppPath('/@bad..handle'), null)
  assert.equal(router.parseAppPath('/u/not-a-uuid'), null)
})

test('appRouteTitle and writeBrowserPath behave safely and preserve OAuth/invite hashes', () => {
  assert.equal(router.appRouteTitle({ view: 'profile', self: true }), 'Profilim · Pomodolist')
  assert.equal(router.appRouteTitle({ view: 'profile', username: 'zehrasarp' }), '@zehrasarp · Pomodolist')
  assert.equal(router.appRouteTitle({ view: 'profile', self: true }, 'Selçuk T'), 'Selçuk T · Pomodolist')
  assert.equal(router.appRouteTitle({ view: 'workspace', module: 'activities' }), 'Listelerim · Pomodolist')

  const calls = []
  const fakeWindow = {
    location: { pathname: '/plans', search: '', hash: '#invite=abc123' },
    history: {
      state: { k: 1 },
      pushState(_state, _title, url) {
        calls.push(['push', url])
        fakeWindow.location.pathname = url.split('#')[0]
      },
      replaceState(_state, _title, url) {
        calls.push(['replace', url])
        fakeWindow.location.pathname = url.split('#')[0]
      },
    },
  }
  const winRouter = load(fs.readFileSync('src/lib/appRouter.ts', 'utf8'), { './username': usernameLib }, { window: fakeWindow })
  winRouter.writeBrowserPath('/plans', 'push')
  assert.equal(calls.length, 0)

  winRouter.writeBrowserPath('/@tastekinselcuk', 'push')
  assert.deepEqual(calls, [['push', '/@tastekinselcuk#invite=abc123']])

  fakeWindow.location.hash = '#stale'
  winRouter.writeBrowserPath('/chat', 'replace')
  assert.deepEqual(calls[1], ['replace', '/chat'])
})
