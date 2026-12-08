const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const apiBudgetsSql = fs.readFileSync('supabase/migrations/202610230001_api_budgets.sql', 'utf8')
const identitySql = fs.readFileSync('supabase/migrations/202611210001_user_profiles_identity.sql', 'utf8')
const avatarForwardSql = fs.readFileSync('supabase/migrations/202611300003_profile_avatar_consistency.sql', 'utf8')
const avatarProjectionSql = fs.readFileSync('supabase/migrations/202612010002_profile_avatar_projections.sql', 'utf8')
const profileShowcaseSql = fs.readFileSync('supabase/migrations/202612040001_user_profile_showcase.sql', 'utf8')
const profileFocalPointSql = fs.readFileSync('supabase/migrations/202612040002_profile_photo_focal_points.sql', 'utf8')
const profileCoverSql = fs.readFileSync('supabase/migrations/202612050001_profile_cover_photo.sql', 'utf8')
const profileStarsCommentsSql = fs.readFileSync('supabase/migrations/202612080001_profile_stars_and_photo_comments.sql', 'utf8')
const profileByUsernameSql = fs.readFileSync('supabase/migrations/202612080002_public_profile_by_username.sql', 'utf8')
const requiredAutoUsernamesSql = fs.readFileSync('supabase/migrations/202612080003_required_auto_usernames.sql', 'utf8')
const profileExtendedAboutSql = fs.readFileSync('supabase/migrations/202612080004_profile_extended_about.sql', 'utf8')

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'
const CAROL = '33333333-3333-4333-8333-333333333333'

async function createDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb
    );
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.mfa', true), ''), 'true') = 'true';
    $$;
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Dev","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Builder","avatar_tone":"emerald"}'),
      ('${CAROL}', 'carol@example.test', '{"full_name":"Carol Private","avatar_tone":"rose"}');
  `)
  await db.exec(apiBudgetsSql)
  await db.exec(identitySql)
  await db.exec(avatarForwardSql)
  await db.exec(avatarProjectionSql)
  await db.exec(profileShowcaseSql)
  await db.exec(profileFocalPointSql)
  return db
}

async function asUser(db, uid, fn, mfa = true) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true); select set_config('request.jwt.claim.mfa', '${mfa}', true);`)
  return fn()
}

test('backfills existing users, claims handles atomically, enforces reserved list, cooldown, and 30-day history reservation', async () => {
  const db = await createDb()
  try {
    // 1. Backfill check
    await db.exec('begin')
    const aliceProfile = await asUser(db, ALICE, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(aliceProfile.display_name, 'Alice Dev')
    assert.equal(aliceProfile.avatar_tone, 'indigo')
    assert.equal(aliceProfile.avatar_url, '')
    assert.equal(aliceProfile.username, null)
    assert.equal(aliceProfile.discoverability, 'everyone')

    // 1b. Update profile photo (avatar_url) and reject invalid scheme
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () =>
        db.query("select public.update_my_profile('Alice Dev', 'indigo', 'Full-stack', 'javascript:alert(1)')"),
      ),
      /INVALID_AVATAR_URL/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const updatedAvatar = await asUser(db, ALICE, async () =>
      (
        await db.query(
          "select public.update_my_profile('Alice Dev', 'indigo', 'Full-stack', 'https://example.test/alice-avatar.webp') as profile",
        )
      ).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(updatedAvatar.avatar_url, 'https://example.test/alice-avatar.webp')
    assert.equal(updatedAvatar.bio, 'Full-stack')

    // 2. Reserved & invalid handles rejected
    await db.exec('begin')
    const reservedCheck = await asUser(db, ALICE, async () =>
      (await db.query("select public.check_username_availability('PomodoList') as res")).rows[0].res,
    )
    assert.equal(reservedCheck.available, false)
    assert.equal(reservedCheck.reason, 'RESERVED')

    const doubleDotCheck = await asUser(db, ALICE, async () =>
      (await db.query("select public.check_username_availability('alice..dev') as res")).rows[0].res,
    )
    assert.equal(doubleDotCheck.available, false)
    assert.equal(doubleDotCheck.reason, 'INVALID_FORMAT')
    await db.exec('commit')

    // 3. Alice claims @alicedev
    await db.exec('begin')
    const claimed = await asUser(db, ALICE, async () =>
      (await db.query("select public.claim_or_update_username('@AliceDev') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(claimed.username, 'alicedev')

    // 4. Bob cannot claim @alicedev
    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query("select public.claim_or_update_username('alicedev')")),
      /USERNAME_TAKEN/,
    )
    await db.exec('rollback')

    // 5. Alice changes @alicedev -> @alice.next (first change allowed, sets username_changed_at)
    await db.exec('begin')
    const renamed = await asUser(db, ALICE, async () =>
      (await db.query("select public.claim_or_update_username('alice.next') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(renamed.username, 'alice.next')
    assert.ok(renamed.username_changed_at)

    // 6. Alice cannot change again within 30-day cooldown
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.third')")),
      /USERNAME_COOLDOWN/,
    )
    await db.exec('rollback')

    // 7. Bob cannot hijack Alice's recently released @alicedev during 30-day reservation
    await db.exec('begin')
    const historyCheck = await asUser(db, BOB, async () =>
      (await db.query("select public.check_username_availability('alicedev') as res")).rows[0].res,
    )
    assert.equal(historyCheck.available, false)
    assert.equal(historyCheck.reason, 'RECENTLY_RESERVED')
    await assert.rejects(
      asUser(db, BOB, () => db.query("select public.claim_or_update_username('alicedev')")),
      /USERNAME_RECENTLY_RESERVED/,
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})

test('public profiles expose owned galleries and moderated member references without direct table access', async () => {
  const db = await createDb()
  try {
    const photoUrl = `https://project.supabase.co/storage/v1/object/public/profile-avatars/${ALICE}/gallery/alice.webp`

    await db.exec('begin')
    const photo = await asUser(db, ALICE, async () => (
      await db.query('select public.add_profile_photo($1, $2) as photo', [photoUrl, 'Çalışma masam'])
    ).rows[0].photo)
    await db.exec('commit')
    assert.equal(photo.url, photoUrl)
    assert.equal(photo.focal_x ?? 50, 50)

    await db.exec('begin')
    const positionedPhoto = await asUser(db, ALICE, async () => (
      await db.query('select public.update_profile_photo_focal_point($1, $2, $3) as photo', [photo.id, 28, 72])
    ).rows[0].photo)
    await db.exec('commit')
    assert.equal(positionedPhoto.focal_x, 28)
    assert.equal(positionedPhoto.focal_y, 72)

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query('select public.update_profile_photo_focal_point($1, $2, $3)', [photo.id, 50, 50])),
      /PROFILE_PHOTO_NOT_FOUND/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const reference = await asUser(db, BOB, async () => (
      await db.query('select public.save_profile_reference($1, $2) as reference', [ALICE, 'Alice ile odak odalarında çalışmak çok düzenli ve motive ediciydi.'])
    ).rows[0].reference)
    await db.exec('commit')
    assert.equal(reference.author_id, BOB)

    await db.exec('begin')
    const publicProfile = await asUser(db, BOB, async () => (
      await db.query('select public.get_public_profile($1) as profile', [ALICE])
    ).rows[0].profile)
    assert.equal(publicProfile.photos.length, 1)
    assert.equal(publicProfile.photos[0].focal_x, 28)
    assert.equal(publicProfile.photos[0].focal_y, 72)
    assert.equal(publicProfile.references.length, 1)
    assert.equal(publicProfile.references[0].author.display_name, 'Bob Builder')
    await assert.rejects(asUser(db, BOB, () => db.query('select * from public.profile_photos')), /permission denied/)
    await db.exec('rollback')

    await db.exec('begin')
    await asUser(db, ALICE, () => db.query('select public.delete_profile_reference($1)', [reference.id]))
    await db.exec('commit')

    await db.exec('begin')
    await asUser(db, ALICE, () => db.query('select public.block_user($1)', [BOB]))
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query('select public.get_public_profile($1)', [ALICE])),
      /PROFILE_NOT_AVAILABLE/,
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})

test('search_profiles respects discoverability, exact_only, nobody, wildcard escaping, bidirectional blocks, and RLS', async () => {
  const db = await createDb()
  try {
    // Claim handles for all three users
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('selcuk.dev')"))
    await db.exec('commit')

    await db.exec('begin')
    await asUser(db, BOB, () => db.query("select public.claim_or_update_username('selcuk.bob')"))
    await db.exec('commit')

    await db.exec('begin')
    await asUser(db, CAROL, () => db.query("select public.claim_or_update_username('selcuk_carol')"))
    await asUser(db, CAROL, () => db.query("select public.update_social_settings('exact_only', 'connections_only', false)"))
    await db.exec('commit')

    // Alice searches 'selcuk': sees Bob (everyone), does NOT see Carol (exact_only) or self; no email leaked
    await db.exec('begin')
    const prefixHits = await asUser(db, ALICE, async () =>
      (await db.query("select public.search_profiles('@selcuk', 8) as hits")).rows[0].hits,
    )
    assert.equal(prefixHits.length, 1)
    assert.equal(prefixHits[0].username, 'selcuk.bob')
    assert.equal('email' in prefixHits[0], false)

    // Exact match finds Carol (exact_only)
    const exactHits = await asUser(db, ALICE, async () =>
      (await db.query("select public.search_profiles('selcuk_carol', 8) as hits")).rows[0].hits,
    )
    assert.equal(exactHits.length, 1)
    assert.equal(exactHits[0].username, 'selcuk_carol')

    // Wildcard injection ('%%' or '__') returns empty
    const wildcardHits = await asUser(db, ALICE, async () =>
      (await db.query("select public.search_profiles('%%', 8) as hits")).rows[0].hits,
    )
    assert.equal(wildcardHits.length, 0)
    await db.exec('commit')

    // Carol sets discoverability = 'nobody' -> hidden even on exact match
    await db.exec('begin')
    await asUser(db, CAROL, () => db.query("select public.update_social_settings('nobody', 'nobody', false)"))
    await db.exec('commit')

    await db.exec('begin')
    const hiddenHits = await asUser(db, ALICE, async () =>
      (await db.query("select public.search_profiles('selcuk_carol', 8) as hits")).rows[0].hits,
    )
    assert.equal(hiddenHits.length, 0)
    await db.exec('commit')

    // Bob blocks Alice -> neither Alice nor Bob can find each other
    await db.exec('begin')
    await asUser(db, BOB, () => db.query(`select public.block_user('${ALICE}')`))
    await db.exec('commit')

    await db.exec('begin')
    const aliceSeesBob = await asUser(db, ALICE, async () =>
      (await db.query("select public.search_profiles('selcuk.bob', 8) as hits")).rows[0].hits,
    )
    assert.equal(aliceSeesBob.length, 0)
    await db.exec('commit')

    await db.exec('begin')
    const bobSeesAlice = await asUser(db, BOB, async () =>
      (await db.query("select public.search_profiles('selcuk.dev', 8) as hits")).rows[0].hits,
    )
    assert.equal(bobSeesAlice.length, 0)
    await db.exec('commit')

    // Direct RLS check: Alice cannot read Bob's profile or directly UPDATE public.profiles
    await db.exec('begin')
    const rlsRows = await asUser(db, ALICE, async () =>
      (await db.query('select id from public.profiles')).rows,
    )
    assert.deepEqual(rlsRows.map((r) => r.id), [ALICE])
    await assert.rejects(
      asUser(db, ALICE, () => db.query("update public.profiles set username = 'hacked'")),
      /permission denied/,
    )
    await db.exec('rollback')

    // Unverified MFA session is blocked
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query('select public.get_my_profile()'), false),
      /PROFILE_ACCESS_DENIED/,
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})

test('profile stars and photo comments enforce permissions, validation, and block isolation', async () => {
  const db = await createDb()
  try {
    await db.exec(profileCoverSql)
    await db.exec(profileStarsCommentsSql)

    // Cannot star self
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query('select public.toggle_profile_star($1)', [ALICE])),
      /SELF_STAR_NOT_ALLOWED/,
    )
    await db.exec('rollback')

    // Bob stars Alice -> count = 1, is_starred = true; toggles off -> count = 0
    await db.exec('begin')
    const starred = await asUser(db, BOB, async () =>
      (await db.query('select public.toggle_profile_star($1) as res', [ALICE])).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(starred.is_starred, true)
    assert.equal(starred.star_count, 1)

    await db.exec('begin')
    const profileSeenByBob = await asUser(db, BOB, async () =>
      (await db.query('select public.get_public_profile($1) as profile', [ALICE])).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(profileSeenByBob.is_starred, true)
    assert.equal(profileSeenByBob.star_count, 1)

    await db.exec('begin')
    const unstarred = await asUser(db, BOB, async () =>
      (await db.query('select public.toggle_profile_star($1) as res', [ALICE])).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(unstarred.is_starred, false)
    assert.equal(unstarred.star_count, 0)

    // Alice adds a photo; Bob & Carol comment; Carol cannot delete Bob's comment; Alice (photo owner) can
    const photoUrl = 'https://example.supabase.co/storage/v1/object/public/profile-avatars/11111111-1111-4111-8111-111111111111/gallery/1.webp'
    await db.exec('begin')
    const photo = await asUser(db, ALICE, async () =>
      (await db.query('select public.add_profile_photo($1, $2) as photo', [photoUrl, 'Galeri'])).rows[0].photo,
    )
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query('select public.add_profile_photo_comment($1, $2)', [photo.id, '   '])),
      /INVALID_PHOTO_COMMENT/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const bobComment = await asUser(db, BOB, async () =>
      (await db.query('select public.add_profile_photo_comment($1, $2) as comment', [photo.id, 'Harika bir kare!'])).rows[0].comment,
    )
    await db.exec('commit')
    assert.equal(bobComment.body, 'Harika bir kare!')
    assert.equal(bobComment.author.display_name, 'Bob Builder')

    await db.exec('begin')
    const comments = await asUser(db, CAROL, async () =>
      (await db.query('select public.list_profile_photo_comments($1) as rows', [photo.id])).rows[0].rows,
    )
    assert.equal(comments.length, 1)
    await assert.rejects(
      asUser(db, CAROL, () => db.query('select public.delete_profile_photo_comment($1)', [bobComment.id])),
      /PHOTO_COMMENT_NOT_FOUND/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    await asUser(db, ALICE, () => db.query('select public.delete_profile_photo_comment($1)', [bobComment.id]))
    await db.exec('commit')

    await db.exec('begin')
    const remaining = await asUser(db, BOB, async () =>
      (await db.query('select public.list_profile_photo_comments($1) as rows', [photo.id])).rows[0].rows,
    )
    await db.exec('commit')
    assert.equal(remaining.length, 0)
  } finally {
    await db.close()
  }
})

test('get_public_profile_by_username resolves @username handles safely and reserves route keywords', async () => {
  const db = await createDb()
  try {
    await db.exec(profileCoverSql)
    await db.exec(profileStarsCommentsSql)
    await db.exec(profileByUsernameSql)

    // Route keywords must be reserved against username claiming
    await db.exec('begin')
    const myprofileCheck = await asUser(db, ALICE, async () =>
      (await db.query("select public.check_username_availability('myprofile') as res")).rows[0].res,
    )
    const listsCheck = await asUser(db, ALICE, async () =>
      (await db.query("select public.check_username_availability('lists') as res")).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(myprofileCheck.available, false)
    assert.equal(myprofileCheck.reason, 'RESERVED')
    assert.equal(listsCheck.available, false)
    assert.equal(listsCheck.reason, 'RESERVED')

    // Alice claims a handle; Bob looks her up via '@Alice.Dev' (case + leading @ insensitive)
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.dev')"))
    await db.exec('commit')

    await db.exec('begin')
    const lookedUp = await asUser(db, BOB, async () =>
      (await db.query("select public.get_public_profile_by_username('@Alice.Dev') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(lookedUp.id, ALICE)
    assert.equal(lookedUp.username, 'alice.dev')
    assert.equal(lookedUp.is_owner, false)

    // Unknown or invalid username rejects cleanly with PROFILE_NOT_FOUND
    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query("select public.get_public_profile_by_username('nobody.here')")),
      /PROFILE_NOT_FOUND/,
    )
    await db.exec('rollback')

    // Respects bidirectional blocks via delegated get_public_profile
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query('select public.block_user($1)', [CAROL]))
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, CAROL, () => db.query("select public.get_public_profile_by_username('alice.dev')")),
      /PROFILE_NOT_AVAILABLE/,
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})

test('required auto-usernames backfill null handles, auto-assign on signup, enforce not-null, and allow free first customize', async () => {
  const db = await createDb()
  const DAVE = '44444444-4444-4444-8444-444444444444'
  const EVE = '55555555-5555-4555-8555-555555555555'
  const FRANK = '66666666-6666-4666-8666-666666666666'
  try {
    await db.exec(profileCoverSql)
    await db.exec(profileStarsCommentsSql)
    await db.exec(profileByUsernameSql)

    // Before 202612080003: Alice claims custom handle, Bob & Carol still have username = NULL
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.custom')"))
    await db.exec('commit')

    // Apply required auto-username migration
    await db.exec(requiredAutoUsernamesSql)

    // Backfill check: Alice retains custom handle with username_is_custom = true; Bob & Carol receive valid auto handles
    await db.exec('begin')
    const alice = await asUser(db, ALICE, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    const bob = await asUser(db, BOB, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    const carol = await asUser(db, CAROL, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    await db.exec('commit')

    assert.equal(alice.username, 'alice.custom')
    assert.equal(alice.username_is_custom, true)
    assert.match(bob.username, /^bobbuilder_\d{4}$/)
    assert.equal(bob.username_is_custom, false)
    assert.equal(bob.can_change_username_at, null)
    assert.match(carol.username, /^carolprivate_\d{4}$/)
    assert.equal(carol.username_is_custom, false)

    // New auth.users signups (including Turkish chars, duplicates, and empty display_name) auto-receive unique usernames immediately
    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${DAVE}', 'dave1@example.test', '{"full_name":"Çağrı Şen"}'),
        ('${EVE}', 'eve@example.test', '{"full_name":"Çağrı Şen"}'),
        ('${FRANK}', 'frank@example.test', '{}');
    `)

    await db.exec('begin')
    const dave = await asUser(db, DAVE, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    const eve = await asUser(db, EVE, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    const frank = await asUser(db, FRANK, async () =>
      (await db.query('select public.get_my_profile() as profile')).rows[0].profile,
    )
    await db.exec('commit')

    assert.match(dave.username, /^cagrisen_\d{4}$/)
    assert.match(eve.username, /^cagrisen_\d{4}$/)
    assert.notEqual(dave.username, eve.username)
    assert.match(frank.username, /^user_\d{6}$/)
    assert.equal(frank.username_is_custom, false)

    // Updating username to NULL or empty string is blocked at DB level
    await assert.rejects(
      db.query('update public.profiles set username = null where id = $1', [BOB]),
    )
    await assert.rejects(
      db.query("update public.profiles set username = '   ' where id = $1", [BOB]),
    )

    // Alice cannot steal Bob's auto-assigned handle
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query('select public.claim_or_update_username($1)', [bob.username])),
      /USERNAME_TAKEN/,
    )
    await db.exec('rollback')

    // Bob switches away from auto-assigned handle -> becomes custom without cooldown, and next edit activates 30-day cooldown
    await db.exec('begin')
    const bobFirstCustom = await asUser(db, BOB, async () =>
      (await db.query("select public.claim_or_update_username('bob.real') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(bobFirstCustom.username, 'bob.real')
    assert.equal(bobFirstCustom.username_is_custom, true)
    assert.equal(bobFirstCustom.username_changed_at, null)

    await db.exec('begin')
    const bobSecondCustom = await asUser(db, BOB, async () =>
      (await db.query("select public.claim_or_update_username('bob.final') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(bobSecondCustom.username, 'bob.final')
    assert.ok(bobSecondCustom.username_changed_at)

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query("select public.claim_or_update_username('bob.again')")),
      /USERNAME_COOLDOWN/,
    )
    await db.exec('rollback')

    // Apply extended about migration and verify save, validation, and public projection
    await db.exec(profileExtendedAboutSql)

    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () =>
        db.query("select public.update_my_profile('Alice Dev', 'indigo', 'Full-stack', null, null, null, null, $1)", ['a'.repeat(1201)]),
      ),
      /INVALID_ABOUT/,
    )
    await db.exec('rollback')

    const longAbout = 'Merhaba! Her gün düzenli Pomodoro bloklarıyla çalışıyorum.\n\nOdak odalarında birlikte üretmeyi ve öğrenmeyi seviyorum.'
    await db.exec('begin')
    const updatedWithAbout = await asUser(db, ALICE, async () =>
      (await db.query("select public.update_my_profile('Alice Dev', 'indigo', 'Full-stack', null, null, null, null, $1) as profile", [longAbout])).rows[0].profile,
    )
    const alicePublicByBob = await asUser(db, BOB, async () =>
      (await db.query("select public.get_public_profile_by_username('alice.custom') as profile")).rows[0].profile,
    )
    await db.exec('commit')
    assert.equal(updatedWithAbout.about, longAbout)
    assert.equal(alicePublicByBob.about, longAbout)
  } finally {
    await db.close()
  }
})
