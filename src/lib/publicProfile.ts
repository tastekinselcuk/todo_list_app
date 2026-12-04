export interface PublicProfileRequest {
  userId: string
}

export const PUBLIC_PROFILE_EVENT = 'app-open-public-profile'

export function openPublicProfile(userId: string) {
  if (!userId || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<PublicProfileRequest>(PUBLIC_PROFILE_EVENT, {
    detail: { userId },
  }))
}
