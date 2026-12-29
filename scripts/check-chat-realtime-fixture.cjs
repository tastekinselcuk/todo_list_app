// Isolated Docker fixture only: all accounts, credentials and data are temporary.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { RealtimeClient } = require('@supabase/realtime-js')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const EVENT_WAIT_MS = 12_000

async function run(q) {
  assert.equal(q.rest, 'http://rest:3000')
  assert.equal(q.websocket, 'ws://realtime-dev.supabase-realtime:4000/socket')
  const clients = []
  const transportIds = new Set()
  const name = 'SYNTHETIC_STAGING_MESSAGE'
  const rpc = async (user, procedure, args, expected = true) => {
    const r = await fetch(q.rest + '/rpc/' + procedure, {
      method: 'POST', headers: { Authorization: 'Bearer ' + user.token, apikey: q.anon, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(15_000),
    })
    if (!expected) {
      assert.ok([400,401,403].includes(r.status), 'Expected scoped RPC denial')
      return
    }
    if (!r.ok) throw Error('STAGING_REALTIME_RPC_' + procedure + '_' + r.status)
    return await r.json()
  }
  async function client(user) {
    const rt = new RealtimeClient(q.websocket, { params: { apikey: q.anon }, timeout: EVENT_WAIT_MS })
    clients.push(rt)
    await rt.setAuth(user.token)
    return rt
  }
  async function subscribe(rt, topic, allowed = true) {
    const events = []
    const ch = rt.channel(topic, { config: { private: true, broadcast: { ack: true } } })
    ch.on('broadcast', { event: 'changed' }, msg => events.push(msg))
    const status = await new Promise(resolve => {
      const timer = setTimeout(() => resolve('TIMED_OUT'), EVENT_WAIT_MS)
      ch.subscribe(s => {
        if (['SUBSCRIBED','CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(s)) { clearTimeout(timer); resolve(s) }
      })
    })
    if (allowed) assert.equal(status, 'SUBSCRIBED', 'Recipient private socket must subscribe')
    else assert.equal(status, 'CHANNEL_ERROR', 'Non-recipient private socket must be rejected, not merely time out')
    return { ch, events }
  }
  async function observed(s) {
    const deadline = Date.now() + EVENT_WAIT_MS
    while (!s.events.length && Date.now() < deadline) await sleep(100)
    assert.ok(s.events.length, 'Expected isolated Realtime broadcast')
    for (const message of s.events) {
      assert.equal(message.event, 'changed')
      // Supabase can attach its own transport UUID. Verify that identifier against the isolated database in the parent runner.
      assert.ok(message.payload && typeof message.payload === 'object' && !Array.isArray(message.payload), 'Expected object payload')
      const fields = Object.keys(message.payload)
      assert.ok(fields.length === 0 || (fields.length === 1 && fields[0] === 'id' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(message.payload.id)), 'Payload contains application fields')
      if (message.payload.id) transportIds.add(message.payload.id)
    }
  }
  async function clear(...subs) { await sleep(1200); for (const s of subs) s.events.length = 0 }
  try {
    const { a,b,c } = q
    for (const [person, username] of [[a,'staging.sender'],[b,'staging.recipient'],[c,'staging.unrelated']])
      await rpc(person,'claim_or_update_username',{new_username:username})
    const ar=await client(a), br=await client(b), cr=await client(c)
    const aa=await subscribe(ar,'chat-user-v2:'+a.id)
    const bb=await subscribe(br,'chat-user-v2:'+b.id)
    const bs=await subscribe(br,'social-user-v2:'+b.id)
    const cc=await subscribe(cr,'chat-user-v2:'+c.id)
    await subscribe(cr,'chat-user-v2:'+b.id,false)
    const dm=await rpc(a,'open_or_create_dm_conversation',{p_target_user_id:b.id})
    await clear(aa,bb,bs,cc)
    const message=await rpc(a,'send_chat_message',{p_conversation_id:dm.id,p_body:name})
    await Promise.all([observed(aa),observed(bb),observed(bs)])
    assert.ok((await rpc(b,'list_chat_messages',{p_conversation_id:dm.id})).some(row=>row.id===message.id&&row.body===name))
    await rpc(c,'list_chat_messages',{p_conversation_id:dm.id},false)
    assert.ok((await rpc(b,'list_notifications',{p_limit:30})).some(n=>n.payload?.message_id===message.id&&n.payload.preview===name))
    await sleep(1000);assert.equal(cc.events.length,0,'Unrelated account received a private chat signal')
    // Verify authenticated status is server-owned and scoped to relationship.
    assert.equal(await rpc(a,'heartbeat_my_online_presence',{p_lease_id:randomUUID()}),true)
    assert.ok((await rpc(b,'visible_online_user_ids',{p_user_ids:[a.id]})).includes(a.id))
    assert.equal((await rpc(c,'visible_online_user_ids',{p_user_ids:[a.id]})).includes(a.id),false)
    // Full client disconnect and fresh private subscription; missed state from DB only.
    await br.removeAllChannels();br.disconnect()
    const missed=await rpc(a,'send_chat_message',{p_conversation_id:dm.id,p_body:'SYNTHETIC_MISSED'})
    const br2=await client(b), bb2=await subscribe(br2,'chat-user-v2:'+b.id)
    assert.ok((await rpc(b,'list_chat_messages',{p_conversation_id:dm.id})).some(row=>row.id===missed.id))
    await clear(bb2,cc)
    await rpc(a,'send_chat_message',{p_conversation_id:dm.id,p_body:'SYNTHETIC_RECONNECTED'})
    await observed(bb2);assert.equal(cc.events.length,0)
    // Group membership removed before subsequent sends; RPC access and future channel events cease.
    const group=await rpc(a,'create_team',{p_name:'Synthetic staging',p_description:'Temporary fixture',p_avatar_tone:'indigo'})
    const groupInvite=await rpc(a,'invite_user_to_team',{p_team_id:group.id,p_recipient_id:b.id,p_role:'member'})
    await rpc(b,'respond_social_invitation',{p_invitation_id:groupInvite.id,p_decision:'accept',p_target_workspace_id:null})
    const groupChat=await rpc(a,'open_or_create_team_conversation',{p_team_id:group.id})
    await clear(aa,bb2,cc)
    await rpc(a,'send_chat_message',{p_conversation_id:groupChat.id,p_body:'SYNTHETIC_GROUP'})
    await observed(bb2)
    await rpc(b,'leave_community_group',{p_team_id:group.id})
    await rpc(b,'list_chat_messages',{p_conversation_id:groupChat.id},false)
    await clear(aa,bb2,cc)
    await rpc(a,'send_chat_message',{p_conversation_id:groupChat.id,p_body:'SYNTHETIC_AFTER_LEAVE'})
    await observed(aa);await sleep(1500)
    assert.equal(bb2.events.length,0,'Former group participant received a future group signal')
    assert.equal(cc.events.length,0,'Unrelated account received a group signal')
    return {privateSignal:true,recipientOnly:true,reconnect:true,scopeRevoked:true,notification:true,presence:true,transportIds:[...transportIds]}
  } finally {
    for(const rt of clients){try{await rt.removeAllChannels()}catch{}rt.disconnect()}
  }
}

async function main() {
  let text=''
  for await(const chunk of process.stdin)text+=chunk
  try { console.log(JSON.stringify(await run(JSON.parse(text)))) }
  catch (e) {
    // No user IDs, secrets, server response bodies or message text in logs.
    console.error('STAGING_REALTIME_SMOKE_FAILED: '+String(e.message||'').replace(/eyJ[A-Za-z0-9_.-]+/g,'[token]').slice(0,180))
    process.exitCode=1
  }
}
if(require.main===module)void main()
module.exports={run}
