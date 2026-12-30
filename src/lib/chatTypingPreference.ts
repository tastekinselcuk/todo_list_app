import { computed, reactive } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { readStorage, writeStorage } from '@/lib/storage'
const known = reactive(new Map<string,boolean>())
const key = (account:string) => 'chat-typing-share:'+account
/** Privacy is opt-in per signed-in user and browser, never shared across accounts. */
export function useChatTypingPreference(){
  const auth=useAuthStore()
  const enabled=computed({
    get(){const id=auth.user?.id;if(!id)return false;return known.get(id)??(readStorage(key(id))==='true')},
    set(value:boolean){const id=auth.user?.id;if(!id)return;known.set(id,value===true);writeStorage(key(id),String(value===true))}
  })
  return {enabled}
}
