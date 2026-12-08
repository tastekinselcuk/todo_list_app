const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('only the service role can charge voice room budgets, and creation has its own limit', async () => {
  const db = new PGlite()
  const user = '11111111-1111-4111-8111-111111111111'
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      insert into auth.users values ('${user}');
    `)
    const budgets = readFileSync('supabase/migrations/202610230001_api_budgets.sql', 'utf8')
    await db.exec(budgets.slice(0, budgets.indexOf('-- Register as a PostgREST')) + 'commit;')
    await db.exec(readFileSync('supabase/migrations/202611250001_voice_room_demo_budget.sql', 'utf8'))
    await db.exec(readFileSync('supabase/migrations/202612080005_voice_room_budget_tuning.sql', 'utf8'))

    const { rows: [privileges] } = await db.query(`select
      has_function_privilege('anon', 'public.consume_voice_room_budget(uuid, boolean)', 'execute') as anon,
      has_function_privilege('authenticated', 'public.consume_voice_room_budget(uuid, boolean)', 'execute') as authenticated,
      has_function_privilege('service_role', 'public.consume_voice_room_budget(uuid, boolean)', 'execute') as service`)
    assert.deepEqual(privileges, { anon: false, authenticated: false, service: true })

    await db.exec('set role service_role')
    async function consume(creating) {
      const { rows: [{ allowed }] } = await db.query(
        'select public.consume_voice_room_budget($1::uuid, $2::boolean) as allowed', [user, creating],
      )
      return allowed
    }
    for (let index = 0; index < 5; index++) assert.equal(await consume(true), true)
    assert.equal(await consume(true), false)
    assert.equal(await consume(false), true)
  } finally {
    await db.close()
  }
})
