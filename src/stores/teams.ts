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
export type GroupSortBy = 'popular' | 'focus_hours' | 'newest'
export type LeaderboardPeriod = 'day' | 'week' | 'all'
export type GroupResourceModule =
  | 'plans'
  | 'detailed'
  | 'code'
  | 'learning'
  | 'flashcards'
  | 'tasks'
  | 'periodic'
  | 'workout'
  | 'activities'

export interface TeamMember {
  user_id: string
  role: TeamRole
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  joined_at: string
  is_focusing?: boolean
  focus_label?: string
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
  category: GroupCategory
  tags: string[]
  max_members: number
  member_count: number
  total_focus_seconds: number
  weekly_focus_goal_minutes: number
  pinned_announcement: string
  default_focus_room_id: string | null
  pending_requests_count: number
  live_focus_count: number
  created_at: string
  members: TeamMember[]
}

export interface DiscoverGroupEntry {
  id: string
  name: string
  description: string
  avatar_tone: AvatarTone
  avatar_url: string
  visibility: GroupVisibility
  join_policy: GroupJoinPolicy
  group_code: string | null
  category: GroupCategory
  tags: string[]
  max_members: number
  member_count: number
  total_focus_seconds: number
  weekly_focus_goal_minutes: number
  pinned_announcement: string
  is_member: boolean
  has_pending_request: boolean
  live_focus_count: number
  owner: {
    username: string | null
    display_name: string
    avatar_tone: AvatarTone
    avatar_url: string
  }
  created_at: string
}

export interface GroupLeaderboardEntry {
  user_id: string
  role: TeamRole
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  focus_seconds: number
  is_focusing: boolean
  focus_label: string
}

export interface GroupSharedProject {
  id: string
  name: string
  workspace_id: string
  created_at: string
  todo_count: number
  doing_count: number
  done_count: number
}

export interface GroupSharedResource {
  id: string
  team_id: string
  module: GroupResourceModule
  title: string
  description: string
  collection_id: string | null
  project_id: string | null
  access_mode: 'viewer' | 'editor'
  shared_by: string
  shared_by_username: string | null
  shared_by_name: string
  created_at: string
}

export interface GroupActivityEvent {
  id: string
  event_type:
    | 'group_created'
    | 'member_joined'
    | 'announcement_updated'
    | 'resource_shared'
    | 'project_linked'
    | 'focus_milestone'
    | 'focus_room_started'
    | 'goal_updated'
  actor_id: string | null
  actor_username: string | null
  actor_name: string
  payload: Record<string, unknown>
  created_at: string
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

export interface CommunityGroupDetail {
  id: string
  name: string
  description: string
  avatar_tone: AvatarTone
  avatar_url: string
  owner_id: string
  visibility: GroupVisibility
  join_policy: GroupJoinPolicy
  group_code: string | null
  category: GroupCategory
  tags: string[]
  max_members: number
  member_count: number
  total_focus_seconds: number
  weekly_focus_goal_minutes: number
  weekly_team_focus_seconds: number
  pinned_announcement: string
  default_focus_room_id: string | null
  my_role: TeamRole | null
  is_member: boolean
  has_pending_request: boolean
  pending_requests_count: number
  created_at: string
  members: TeamMember[]
  leaderboard: GroupLeaderboardEntry[]
  projects: GroupSharedProject[]
  shared_resources: GroupSharedResource[]
  activity_events: GroupActivityEvent[]
}

export interface CreateCommunityGroupInput {
  name: string
  description?: string
  avatarTone?: AvatarTone
  avatarUrl?: string
  visibility?: GroupVisibility
  joinPolicy?: GroupJoinPolicy
  category?: GroupCategory
  tags?: string[]
  maxMembers?: number
  weeklyFocusGoalMinutes?: number
  pinnedAnnouncement?: string
}

export interface UpdateCommunityGroupInput {
  name?: string
  description?: string
  avatarTone?: AvatarTone
  avatarUrl?: string
  visibility?: GroupVisibility
  joinPolicy?: GroupJoinPolicy
  category?: GroupCategory
  tags?: string[]
  maxMembers?: number
  weeklyFocusGoalMinutes?: number
  pinnedAnnouncement?: string
}

export interface ShareGroupResourceInput {
  teamId: string
  module: GroupResourceModule
  title: string
  description?: string
  collectionId?: string | null
  projectId?: string | null
  accessMode?: 'viewer' | 'editor'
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

const VALID_CATEGORIES = new Set<GroupCategory>([
  'general',
  'exam',
  'coding',
  'language',
  'academic',
  'business',
  'design',
])

const VALID_MODULES = new Set<GroupResourceModule>([
  'plans',
  'detailed',
  'code',
  'learning',
  'flashcards',
  'tasks',
  'periodic',
  'workout',
  'activities',
])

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
  'INVALID_FOCUS_DURATION',
  'INVALID_RESOURCE_TITLE',
  'INVALID_MODULE',
  'COLLECTION_ACCESS_DENIED',
  'PROJECT_ACCESS_DENIED',
  'ROOM_FULL',
]

function validCategory(raw: unknown): GroupCategory {
  return VALID_CATEGORIES.has(raw as GroupCategory) ? (raw as GroupCategory) : 'general'
}

function validVisibility(raw: unknown): GroupVisibility {
  return raw === 'public' || raw === 'unlisted' || raw === 'private' ? raw : 'private'
}

function validJoinPolicy(raw: unknown): GroupJoinPolicy {
  return raw === 'open' || raw === 'approval' || raw === 'invite_only' ? raw : 'invite_only'
}

function validRole(raw: unknown): TeamRole {
  return raw === 'owner' || raw === 'admin' || raw === 'member' || raw === 'guest' ? raw : 'member'
}

function validTags(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && item.length > 0) : []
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
    is_focusing: Boolean(m.is_focusing),
    focus_label: typeof m.focus_label === 'string' ? m.focus_label : '',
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

  // Community discovery & active group workspace state
  const discoverGroups = ref<DiscoverGroupEntry[]>([])
  const selectedGroupDetail = ref<CommunityGroupDetail | null>(null)
  const joinRequests = ref<GroupJoinRequest[]>([])
  const discoverQuery = ref('')
  const discoverCategory = ref<GroupCategory | 'all'>('all')
  const discoverSortBy = ref<GroupSortBy>('popular')
  const leaderboardPeriod = ref<LeaderboardPeriod>('week')
  const discoverBusy = ref(false)
  const detailBusy = ref(false)
  let detailGeneration = 0
  let joinRequestGeneration = 0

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
    if (!auth.user?.id) return
    busy.value = true
    error.value = ''
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_my_teams')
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
          category: validCategory(t.category),
          tags: validTags(t.tags),
          max_members: Number(t.max_members || 50),
          member_count: Number(t.member_count ?? members.length ?? 1),
          total_focus_seconds: Number(t.total_focus_seconds || 0),
          weekly_focus_goal_minutes: Number(t.weekly_focus_goal_minutes ?? 600),
          pinned_announcement: typeof t.pinned_announcement === 'string' ? t.pinned_announcement : '',
          default_focus_room_id: typeof t.default_focus_room_id === 'string' ? t.default_focus_room_id : null,
          pending_requests_count: Number(t.pending_requests_count || 0),
          live_focus_count: Number(t.live_focus_count || 0),
          created_at: String(t.created_at || ''),
          members,
        }
      })
      unavailable.value = false
      if (!selectedTeamId.value && teams.value.length) {
        selectedTeamId.value = teams.value[0]!.id
      }
    } catch (err) {
      error.value = extractCode(err)
      if (error.value === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
    } finally {
      busy.value = false
    }
  }

  async function loadDiscoverGroups(
    query: string = discoverQuery.value,
    category: GroupCategory | 'all' = discoverCategory.value,
    sortBy: GroupSortBy = discoverSortBy.value,
  ) {
    if (!auth.user?.id) return
    discoverQuery.value = query
    discoverCategory.value = category
    discoverSortBy.value = sortBy
    discoverBusy.value = true
    error.value = ''
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('discover_public_groups', {
        p_query: query,
        p_category: category,
        p_sort_by: sortBy,
        p_limit: 30,
      })
      discoverGroups.value = (Array.isArray(rows) ? rows : []).map((g) => {
        const ownerRaw = (g.owner as Record<string, unknown>) || {}
        return {
          id: String(g.id || ''),
          name: String(g.name || ''),
          description: String(g.description || ''),
          avatar_tone: validAvatarTone(g.avatar_tone),
          avatar_url: typeof g.avatar_url === 'string' ? g.avatar_url : '',
          visibility: validVisibility(g.visibility),
          join_policy: validJoinPolicy(g.join_policy),
          group_code: typeof g.group_code === 'string' ? g.group_code : null,
          category: validCategory(g.category),
          tags: validTags(g.tags),
          max_members: Number(g.max_members || 50),
          member_count: Number(g.member_count || 1),
          total_focus_seconds: Number(g.total_focus_seconds || 0),
          weekly_focus_goal_minutes: Number(g.weekly_focus_goal_minutes ?? 600),
          pinned_announcement: typeof g.pinned_announcement === 'string' ? g.pinned_announcement : '',
          is_member: Boolean(g.is_member),
          has_pending_request: Boolean(g.has_pending_request),
          live_focus_count: Number(g.live_focus_count || 0),
          owner: {
            username: typeof ownerRaw.username === 'string' ? ownerRaw.username : null,
            display_name: typeof ownerRaw.display_name === 'string' ? ownerRaw.display_name : '',
            avatar_tone: validAvatarTone(ownerRaw.avatar_tone),
            avatar_url: validAvatarUrl(ownerRaw.avatar_url),
          },
          created_at: String(g.created_at || ''),
        }
      })
      unavailable.value = false
    } catch (err) {
      error.value = extractCode(err)
      if (error.value === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
    } finally {
      discoverBusy.value = false
    }
  }

  async function loadGroupDetail(teamId: string, period: LeaderboardPeriod = leaderboardPeriod.value) {
    if (!auth.user?.id || !teamId) return
    const uid = auth.user.id
    const generation = ++detailGeneration
    const current = () => uid === auth.user?.id && generation === detailGeneration && selectedTeamId.value === teamId
    if (selectedGroupDetail.value?.id !== teamId) {
      selectedGroupDetail.value = null
      joinRequests.value = []
    }
    selectedTeamId.value = teamId
    leaderboardPeriod.value = period
    detailBusy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('get_community_group_detail', {
        p_team_id: teamId,
        p_leaderboard_period: period,
      })
      if (!current()) return
      if (!raw || raw.id !== teamId) {
        selectedGroupDetail.value = null
        return
      }
      const members = (Array.isArray(raw.members) ? raw.members : []).map((m) =>
        normalizeMember(m as Record<string, unknown>),
      )
      const leaderboard: GroupLeaderboardEntry[] = (Array.isArray(raw.leaderboard) ? raw.leaderboard : []).map(
        (entry: Record<string, unknown>) => ({
          user_id: String(entry.user_id || ''),
          role: validRole(entry.role),
          username: typeof entry.username === 'string' ? entry.username : null,
          display_name: typeof entry.display_name === 'string' ? entry.display_name : '',
          avatar_tone: validAvatarTone(entry.avatar_tone),
          avatar_url: validAvatarUrl(entry.avatar_url),
          focus_seconds: Number(entry.focus_seconds || 0),
          is_focusing: Boolean(entry.is_focusing),
          focus_label: typeof entry.focus_label === 'string' ? entry.focus_label : '',
        }),
      )
      const projects: GroupSharedProject[] = (Array.isArray(raw.projects) ? raw.projects : []).map(
        (p: Record<string, unknown>) => ({
          id: String(p.id || ''),
          name: String(p.name || ''),
          workspace_id: String(p.workspace_id || ''),
          created_at: String(p.created_at || ''),
          todo_count: Number(p.todo_count || 0),
          doing_count: Number(p.doing_count || 0),
          done_count: Number(p.done_count || 0),
        }),
      )
      const sharedResources: GroupSharedResource[] = (
        Array.isArray(raw.shared_resources) ? raw.shared_resources : []
      ).map((r: Record<string, unknown>) => ({
        id: String(r.id || ''),
        team_id: String(r.team_id || ''),
        module: VALID_MODULES.has(r.module as GroupResourceModule)
          ? (r.module as GroupResourceModule)
          : 'plans',
        title: String(r.title || ''),
        description: String(r.description || ''),
        collection_id: typeof r.collection_id === 'string' ? r.collection_id : null,
        project_id: typeof r.project_id === 'string' ? r.project_id : null,
        access_mode: r.access_mode === 'editor' ? 'editor' : 'viewer',
        shared_by: String(r.shared_by || ''),
        shared_by_username: typeof r.shared_by_username === 'string' ? r.shared_by_username : null,
        shared_by_name: typeof r.shared_by_name === 'string' ? r.shared_by_name : '',
        created_at: String(r.created_at || ''),
      }))
      const activityEvents: GroupActivityEvent[] = (
        Array.isArray(raw.activity_events) ? raw.activity_events : []
      ).map((ev: Record<string, unknown>) => ({
        id: String(ev.id || ''),
        event_type: (String(ev.event_type || 'group_created') as GroupActivityEvent['event_type']),
        actor_id: typeof ev.actor_id === 'string' ? ev.actor_id : null,
        actor_username: typeof ev.actor_username === 'string' ? ev.actor_username : null,
        actor_name: typeof ev.actor_name === 'string' ? ev.actor_name : '',
        payload: (ev.payload as Record<string, unknown>) || {},
        created_at: String(ev.created_at || ''),
      }))

      selectedGroupDetail.value = {
        id: String(raw.id),
        name: String(raw.name || ''),
        description: String(raw.description || ''),
        avatar_tone: validAvatarTone(raw.avatar_tone),
        avatar_url: typeof raw.avatar_url === 'string' ? raw.avatar_url : '',
        owner_id: String(raw.owner_id || ''),
        visibility: validVisibility(raw.visibility),
        join_policy: validJoinPolicy(raw.join_policy),
        group_code: typeof raw.group_code === 'string' ? raw.group_code : null,
        category: validCategory(raw.category),
        tags: validTags(raw.tags),
        max_members: Number(raw.max_members || 50),
        member_count: Number(raw.member_count ?? members.length ?? 1),
        total_focus_seconds: Number(raw.total_focus_seconds || 0),
        weekly_focus_goal_minutes: Number(raw.weekly_focus_goal_minutes ?? 600),
        weekly_team_focus_seconds: Number(raw.weekly_team_focus_seconds || 0),
        pinned_announcement: typeof raw.pinned_announcement === 'string' ? raw.pinned_announcement : '',
        default_focus_room_id: typeof raw.default_focus_room_id === 'string' ? raw.default_focus_room_id : null,
        my_role: typeof raw.my_role === 'string' ? validRole(raw.my_role) : null,
        is_member: Boolean(raw.is_member),
        has_pending_request: Boolean(raw.has_pending_request),
        pending_requests_count: Number(raw.pending_requests_count || 0),
        created_at: String(raw.created_at || ''),
        members,
        leaderboard,
        projects,
        shared_resources: sharedResources,
        activity_events: activityEvents,
      }
      unavailable.value = false
      if (selectedGroupDetail.value.my_role === 'owner' || selectedGroupDetail.value.my_role === 'admin') {
        await loadJoinRequests(teamId)
      } else {
        joinRequestGeneration++
        joinRequests.value = []
      }
      if (current()) unavailable.value = false
    } catch (err) {
      if (!current()) return
      error.value = extractCode(err)
      selectedGroupDetail.value = null
      joinRequests.value = []
      if (error.value === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (current()) detailBusy.value = false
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

  async function createCommunityGroup(input: CreateCommunityGroupInput) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ id: string; group_code?: string }>('create_community_group', {
        p_name: input.name,
        p_description: input.description ?? '',
        p_avatar_tone: input.avatarTone ?? 'indigo',
        p_visibility: input.visibility ?? 'public',
        p_join_policy: input.joinPolicy ?? 'open',
        p_category: input.category ?? 'general',
        p_tags: input.tags ?? [],
        p_max_members: input.maxMembers ?? 50,
        p_weekly_focus_goal_minutes: input.weeklyFocusGoalMinutes ?? 600,
        p_pinned_announcement: input.pinnedAnnouncement ?? '',
        p_avatar_url: input.avatarUrl ?? '',
      })
      await Promise.all([loadTeams(), loadDiscoverGroups()])
      if (res?.id) {
        selectedTeamId.value = res.id
        await loadGroupDetail(res.id)
      }
      return { success: true, id: res?.id, groupCode: res?.group_code }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function updateGroupSettings(teamId: string, input: UpdateCommunityGroupInput) {
    const generation = detailGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('update_community_group_settings', {
        p_team_id: teamId,
        p_name: input.name ?? null,
        p_description: input.description ?? null,
        p_avatar_tone: input.avatarTone ?? null,
        p_visibility: input.visibility ?? null,
        p_join_policy: input.joinPolicy ?? null,
        p_category: input.category ?? null,
        p_tags: input.tags ?? null,
        p_max_members: input.maxMembers ?? null,
        p_weekly_focus_goal_minutes: input.weeklyFocusGoalMinutes ?? null,
        p_pinned_announcement: input.pinnedAnnouncement ?? null,
        p_avatar_url: input.avatarUrl ?? null,
      })
      await Promise.all([loadTeams(), loadDiscoverGroups(), generation === detailGeneration ? loadGroupDetail(teamId) : Promise.resolve()])
      return { success: true }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function joinOrRequestGroup(input: { teamId?: string; groupCode?: string; note?: string }) {
    const generation = detailGeneration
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
      await Promise.all([
        loadTeams(),
        loadDiscoverGroups(),
        res?.team_id && generation === detailGeneration ? loadGroupDetail(res.team_id) : Promise.resolve(),
      ])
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
      await Promise.all([loadTeams(), loadDiscoverGroups()])
      if (selectedGroupDetail.value?.id === teamId) {
        if (res?.archived) {
          selectedGroupDetail.value = null
          selectedTeamId.value = teams.value[0]?.id ?? null
        } else {
          await loadGroupDetail(teamId)
        }
      }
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
      discoverGroups.value = discoverGroups.value.filter((team) => team.id !== teamId)
      if (selectedTeamId.value === teamId) {
        selectedTeamId.value = teams.value[0]?.id ?? null
      }
      if (selectedGroupDetail.value?.id === teamId) {
        selectedGroupDetail.value = null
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
    const generation = detailGeneration
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ id: string; status: string; team_id: string }>('respond_group_join_request', {
        p_request_id: requestId,
        p_decision: decision,
      })
      const targetTeamId = res?.team_id || selectedGroupDetail.value?.id
      await Promise.all([
        loadTeams(),
        loadDiscoverGroups(),
        targetTeamId && generation === detailGeneration ? loadGroupDetail(targetTeamId) : Promise.resolve(),
      ])
      return { success: true }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function shareResourceToGroup(input: ShareGroupResourceInput) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<Record<string, unknown>>('share_resource_to_group', {
        p_team_id: input.teamId,
        p_module: input.module,
        p_title: input.title,
        p_description: input.description ?? '',
        p_collection_id: input.collectionId ?? null,
        p_project_id: input.projectId ?? null,
        p_access_mode: input.accessMode ?? 'viewer',
      })
      if (selectedGroupDetail.value?.id === input.teamId) {
        await loadGroupDetail(input.teamId)
      }
      return { success: true, id: String(res?.id || '') }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function removeSharedResource(resourceId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('remove_group_shared_resource', { p_resource_id: resourceId })
      if (selectedGroupDetail.value?.id) {
        await loadGroupDetail(selectedGroupDetail.value.id)
      }
      return { success: true }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function openGroupFocusRoom(teamId: string) {
    busy.value = true
    error.value = ''
    try {
      const room = await callRpc<Record<string, unknown>>('open_or_create_group_focus_room', {
        p_team_id: teamId,
      })
      if (selectedGroupDetail.value?.id === teamId) {
        await loadGroupDetail(teamId)
      }
      return { success: true, room }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function setLiveFocusStatus(isFocusing: boolean, label = '', durationMinutes = 25) {
    if (!auth.user?.id || unavailable.value) return
    try {
      await callRpc('set_live_focus_status', {
        p_is_focusing: isFocusing,
        p_focus_label: label,
        p_duration_minutes: durationMinutes,
      })
    } catch (err) {
      if (extractCode(err) === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
    }
  }

  async function recordFocusSession(durationSeconds: number, label = '', source: 'pomodoro' | 'focus_room' = 'pomodoro') {
    if (!auth.user?.id || unavailable.value || durationSeconds < 60) return { success: false }
    try {
      await callRpc('record_community_focus_session', {
        p_duration_seconds: Math.round(durationSeconds),
        p_label: label,
        p_source: source,
      })
      if (selectedGroupDetail.value?.id) {
        await loadGroupDetail(selectedGroupDetail.value.id)
      }
      await Promise.all([loadTeams(), loadDiscoverGroups()])
      return { success: true }
    } catch (err) {
      const code = extractCode(err)
      if (code === 'TEAMS_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code }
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
      if (selectedGroupDetail.value?.id === teamId) {
        await loadGroupDetail(teamId)
      }
      return { success: true }
    } catch (err) {
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      busy.value = false
    }
  }

  function reset() {
    detailGeneration++
    joinRequestGeneration++
    detailBusy.value = false
    teams.value = []
    tasks.value = []
    assignedToMe.value = []
    discoverGroups.value = []
    selectedGroupDetail.value = null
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
    discoverGroups,
    selectedGroupDetail,
    joinRequests,
    discoverQuery,
    discoverCategory,
    discoverSortBy,
    leaderboardPeriod,
    discoverBusy,
    detailBusy,
    loadTeams,
    loadDiscoverGroups,
    loadGroupDetail,
    loadTasks,
    createTeam,
    createCommunityGroup,
    updateGroupSettings,
    joinOrRequestGroup,
    leaveGroup,
    deleteGroup,
    loadJoinRequests,
    respondJoinRequest,
    shareResourceToGroup,
    removeSharedResource,
    openGroupFocusRoom,
    setLiveFocusStatus,
    recordFocusSession,
    inviteMember,
    createTask,
    updateTask,
    removeMember,
    reset,
  }
})
