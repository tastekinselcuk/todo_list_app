import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { validAvatarTone, validAvatarUrl, type AvatarTone } from '@/lib/accountProfile'

export type TeamRole = 'owner' | 'admin' | 'member' | 'guest'
export type TeamTaskStatus = 'todo' | 'doing' | 'done'
export type TeamTaskPriority = 'none' | 'low' | 'medium' | 'high'

export type GroupVisibility = 'public' | 'unlisted' | 'private'
export type GroupJoinPolicy = 'open' | 'approval' | 'invite_only'
export type GroupCategory = 'general' | 'exam' | 'coding' | 'language' | 'academic' | 'business' | 'design'
export interface TeamMember {
  user_id: string
  role: TeamRole
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  joined_at: string
}

export interface TeamEntry {
  id: string
  name: string
  description: string
  avatar_tone: AvatarTone
  avatar_url: string
  owner_id: string
  my_role: TeamRole
  visibility: GroupVisibility
  join_policy: GroupJoinPolicy
  group_code: string | null
  max_members: number
  member_count: number
  pending_requests_count: number
  created_at: string
  members: TeamMember[]
}

export interface GroupJoinRequest {
  id: string
  team_id: string
  user_id: string
  note: string
  status: 'pending' | 'approved' | 'declined'
  created_at: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
}

export interface TeamTaskEntry {
  id: string
  team_id: string
  team_name: string
  title: string
  description: string
  status: TeamTaskStatus
  priority: TeamTaskPriority
  due_on: string | null
  assignee_id: string | null
  assignee_username: string | null
  assignee_name: string
  assignee_tone: AvatarTone
  created_by: string
  version: number
  created_at: string
}

const KNOWN_TEAM_ERRORS = [
  'AUTH_REQUIRED',
  'RATE_LIMITED',
  'INVALID_TEAM_NAME',
  'INVALID_VISIBILITY',
  'INVALID_JOIN_POLICY',
  'INVALID_AVATAR_URL',
  'TEAM_NOT_FOUND',
  'TEAM_FULL',
  'INVITE_ONLY',
  'REQUEST_ALREADY_PENDING',
  'REQUEST_NOT_FOUND',
  'REQUEST_ALREADY_HANDLED',
  'TEAM_ADMIN_REQUIRED',
  'TEAM_OWNER_REQUIRED',
  'TEAM_ACCESS_DENIED',
  'CANNOT_REMOVE_OWNER',
  'MEMBER_NOT_FOUND',
]

function validVisibility(raw: unknown): GroupVisibility {
  return raw === 'public' || raw === 'unlisted' || raw === 'private' ? raw : 'private'
}

function validJoinPolicy(raw: unknown): GroupJoinPolicy {
  return raw === 'open' || raw === 'approval' || raw === 'invite_only' ? raw : 'invite_only'
}

function validRole(raw: unknown): TeamRole {
  return raw === 'owner' || raw === 'admin' || raw === 'member' || raw === 'guest' ? raw : 'member'
}

function normalizeMember(m: Record<string, unknown>): TeamMember {
  return {
    user_id: String(m.user_id || ''),
    role: validRole(m.role),
    username: typeof m.username === 'string' ? m.username : null,
    display_name: typeof m.display_name === 'string' ? m.display_name : '',
    avatar_tone: validAvatarTone(m.avatar_tone),
    avatar_url: validAvatarUrl(m.avatar_url),
    joined_at: String(m.joined_at || ''),
  }
}

export const useTeamsStore = defineStore('teams', () => {
  const auth = useAuthStore()
  const teams = ref<TeamEntry[]>([])
  const tasks = ref<TeamTaskEntry[]>([])
  const assignedToMe = ref<TeamTaskEntry[]>([])
  const selectedTeamId = ref<string | null>(null)
  const busy = ref(false)
  const unavailable = ref(false)
  const error = ref('')

  const joinRequests = ref<GroupJoinRequest[]>([])
  let joinRequestGeneration = 0
  let teamLoadGeneration = 0

  async function callRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (rpcError) throw rpcError
    return data as T
  }

  function extractCode(err: unknown): string {
    const raw = err as { code?: string; message?: string } | null
    const msg = String(raw?.message || '')
    if (raw?.code === 'PGRST202' || raw?.code === '42883' || msg.includes('Could not find the function')) {
      return 'TEAMS_SETUP_REQUIRED'
    }
    for (const code of KNOWN_TEAM_ERRORS) {
      if (msg.includes(code)) return code
    }
    return msg || 'SAVE_FAILED'
  }

  async function loadTeams() {
    const uid = auth.user?.id
    if (!uid) return
    const generation = ++teamLoadGeneration
    const current = () => uid === auth.user?.id && generation === teamLoadGeneration
    busy.value = true
    error.value = ''
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_my_teams')
      if (!current()) return
      teams.value = (Array.isArray(rows) ? rows : []).map((t) => {
        const members = (Array.isArray(t.members) ? t.members : []).map((m) =>
          normalizeMember(m as Record<string, unknown>),
        )
        return {
          id: String(t.id || ''),
          name: String(t.name || ''),
          description: String(t.description || ''),
          avatar_tone: validAvatarTone(t.avatar_tone),
          avatar_url: typeof t.avatar_url === 'string' ? t.avatar_url : '',
          owner_id: String(t.owner_id || ''),
          my_role: validRole(t.my_role),
          visibility: validVisibility(t.visibility),
          join_policy: validJoinPolicy(t.join_policy),
          group_code: typeof t.group_code === 'string' ? t.group_code : null,
          max_members: Number(t.max_members || 50),
          member_count: Number(t.member_count ?? members.length ?? 1),
          pending_requests_count: Number(t.pending_requests_count || 0),
          created_at: String(t.created_at || ''),
          members,
        }
      })
      unavailable.value = false
      if (!selectedTeamId.value && teams.value.length) {
        selectedTeamId.value = teams.value[0]!.id
      }
    } catch (err) {
      if (!current()) return
      error.value = extractCode(err)
      if (error.value === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (current()) busy.value = false
    }
  }

  async function loadTasks(teamId: string | null = selectedTeamId.value, onlyAssignedToMe = false) {
    if (!auth.user?.id || unavailable.value) return
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_team_tasks', {
        p_team_id: onlyAssignedToMe ? null : teamId,
        p_assigned_to_me: onlyAssignedToMe,
      })
      const normalized: TeamTaskEntry[] = (Array.isArray(rows) ? rows : []).map((r) => ({
        id: String(r.id || ''),
        team_id: String(r.team_id || ''),
        team_name: String(r.team_name || ''),
        title: String(r.title || ''),
        description: String(r.description || ''),
        status: (['todo', 'doing', 'done'].includes(String(r.status)) ? r.status : 'todo') as TeamTaskStatus,
        priority: (['none', 'low', 'medium', 'high'].includes(String(r.priority))
          ? r.priority
          : 'none') as TeamTaskPriority,
        due_on: typeof r.due_on === 'string' ? r.due_on : null,
        assignee_id: typeof r.assignee_id === 'string' ? r.assignee_id : null,
        assignee_username: typeof r.assignee_username === 'string' ? r.assignee_username : null,
        assignee_name: typeof r.assignee_name === 'string' ? r.assignee_name : '',
        assignee_tone: validAvatarTone(r.assignee_tone),
        created_by: String(r.created_by || ''),
        version: Number(r.version || 1),
        created_at: String(r.created_at || ''),
      }))
      if (onlyAssignedToMe) assignedToMe.value = normalized
      else tasks.value = normalized
    } catch (err) {
      error.value = extractCode(err)
    }
  }

  async function createTeam(name: string, description = '', avatarTone: AvatarTone = 'indigo') {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ id: string }>('create_team', {
        p_name: name,
        p_description: description,
        p_avatar_tone: avatarTone,
      })
      await loadTeams()
      if (res?.id) {
        selectedTeamId.value = res.id
        await loadTasks(res.id)
      }
      return { success: true, id: res?.id }
    } catch (err) {
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      busy.value = false
    }
  }

  async function renameGroup(teamId: string, name: string, description: string, avatarUrl?:string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('update_community_group_settings', {p_team_id:teamId,p_name:name,p_description:description,p_avatar_url:avatarUrl ?? null})
      await loadTeams()
      return {success:true}
    } catch (err) {
      error.value = extractCode(err)
      return {success:false,code:error.value}
    } finally {
      busy.value = false
    }
  }

  async function joinOrRequestGroup(input: { teamId?: string; groupCode?: string; note?: string }) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ status: 'joined' | 'pending' | 'already_member'; team_id: string }>(
        'join_or_request_group',
        {
          p_team_id: input.teamId ?? null,
          p_group_code: input.groupCode ?? null,
          p_note: input.note ?? '',
        },
      )
      await loadTeams()
      return { success: true, status: res?.status, teamId: res?.team_id }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function leaveGroup(teamId: string) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ left: boolean; archived: boolean }>('leave_community_group', {
        p_team_id: teamId,
      })
      await loadTeams()
      if (selectedTeamId.value === teamId) selectedTeamId.value = teams.value[0]?.id ?? null
      return { success: true, archived: Boolean(res?.archived) }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function deleteGroup(teamId: string) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ deleted: boolean; team_id: string; member_count: number }>(
        'delete_community_group',
        { p_team_id: teamId },
      )
      teams.value = teams.value.filter((team) => team.id !== teamId)
      if (selectedTeamId.value === teamId) {
        selectedTeamId.value = teams.value[0]?.id ?? null
      }
      joinRequests.value = []
      return { success: true, deleted: Boolean(res?.deleted) }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code, deleted: false }
    } finally {
      busy.value = false
    }
  }

  async function loadJoinRequests(teamId: string) {
    if (!auth.user?.id || unavailable.value) return
    const uid = auth.user.id
    const generation = ++joinRequestGeneration
    const current = () => auth.user?.id === uid && generation === joinRequestGeneration && selectedTeamId.value === teamId
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_group_join_requests', {
        p_team_id: teamId,
      })
      if (!current()) return
      joinRequests.value = (Array.isArray(rows) ? rows : []).filter(row => row.team_id === teamId).map((r) => ({
        id: String(r.id || ''),
        team_id: String(r.team_id || ''),
        user_id: String(r.user_id || ''),
        note: String(r.note || ''),
        status: (['pending', 'approved', 'declined'].includes(String(r.status))
          ? r.status
          : 'pending') as GroupJoinRequest['status'],
        created_at: String(r.created_at || ''),
        username: typeof r.username === 'string' ? r.username : null,
        display_name: typeof r.display_name === 'string' ? r.display_name : '',
        avatar_tone: validAvatarTone(r.avatar_tone),
        avatar_url: validAvatarUrl(r.avatar_url),
      }))
    } catch {
      if (current()) joinRequests.value = []
    }
  }

  async function respondJoinRequest(requestId: string, decision: 'approved' | 'declined') {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ id: string; status: string; team_id: string }>('respond_group_join_request', {
        p_request_id: requestId,
        p_decision: decision,
      })
      await loadTeams()
      if (res?.team_id === selectedTeamId.value) await loadJoinRequests(res.team_id)
      return { success: true }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function inviteMember(teamId: string, recipientId: string, role: 'admin' | 'member' = 'member') {
    busy.value = true
    error.value = ''
    try {
      await callRpc('invite_user_to_team', { p_team_id: teamId, p_recipient_id: recipientId, p_role: role })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function setChatGroupMemberRole(teamId:string,userId:string,role:string){
    try { await callRpc('set_chat_group_member_role',{p_team_id:teamId,p_target_user_id:userId,p_role:role}); return {success:true,code:''} }
    catch(err){return {success:false,code:extractCode(err)}}
  }
  async function listChatGroupInvitations(teamId:string){
    try {const rows=await callRpc<Array<{id:string;recipient_id:string;display_name:string;username:string|null;can_revoke:boolean}>>('list_chat_group_invitations',{p_team_id:teamId});return Array.isArray(rows)?rows:[]}
    catch{return []}
  }
  async function revokeChatGroupInvitation(teamId:string,inviteId:string){
    try{await callRpc('revoke_chat_group_invitation',{p_team_id:teamId,p_invitation_id:inviteId});return {success:true,code:''}}
    catch(err){return {success:false,code:extractCode(err)}}
  }
  async function createTask(teamId: string, title: string, assigneeId: string | null = null, priority: TeamTaskPriority = 'none') {
    busy.value = true
    error.value = ''
    try {
      await callRpc('create_team_task', {
        p_team_id: teamId,
        p_title: title,
        p_assignee_id: assigneeId,
        p_priority: priority,
      })
      await Promise.all([loadTasks(teamId), loadTasks(null, true)])
      return { success: true }
    } catch (err) {
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      busy.value = false
    }
  }

  async function updateTask(taskId: string, patch: { status?: TeamTaskStatus; assigneeId?: string | null; clearAssignee?: boolean }) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('update_team_task', {
        p_task_id: taskId,
        p_status: patch.status ?? null,
        p_assignee_id: patch.assigneeId ?? null,
        p_clear_assignee: Boolean(patch.clearAssignee),
      })
      await Promise.all([loadTasks(selectedTeamId.value), loadTasks(null, true)])
      return { success: true }
    } catch (err) {
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      busy.value = false
    }
  }

  async function removeMember(teamId: string, targetUserId: string) {
    busy.value = true
    try {
      await callRpc('remove_team_member', { p_team_id: teamId, p_target_user_id: targetUserId })
      await loadTeams()
      return { success: true }
    } catch (err) {
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      busy.value = false
    }
  }

  function reset() {
    teamLoadGeneration++
    busy.value = false
    joinRequestGeneration++
    teams.value = []
    tasks.value = []
    assignedToMe.value = []
    joinRequests.value = []
    selectedTeamId.value = null
    unavailable.value = false
    error.value = ''
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId || nextId !== prevId) reset()
    },
    { flush: 'sync' },
  )

  return {
    teams,
    tasks,
    assignedToMe,
    selectedTeamId,
    busy,
    unavailable,
    error,
    joinRequests,
    loadTeams,
    loadTasks,
    createTeam,
    renameGroup,
    joinOrRequestGroup,
    leaveGroup,
    deleteGroup,
    loadJoinRequests,
    respondJoinRequest,
    inviteMember,
    setChatGroupMemberRole,
    listChatGroupInvitations,
    revokeChatGroupInvitation,
    createTask,
    updateTask,
    removeMember,
    reset,
  }
})
