// Session-local aggregate counts only. Never stores identifiers or payloads.
export type ChatQualityEvent = 'sendAccepted' | 'sendFailed' | 'retry' | 'disconnect' | 'reconnect' | 'syncSucceeded' | 'syncFailed'
const createCounts = (): Record<ChatQualityEvent,number> => ({sendAccepted:0,sendFailed:0,retry:0,disconnect:0,reconnect:0,syncSucceeded:0,syncFailed:0})
const emptyBuckets = () => [0,0,0,0,0]
const thresholds = [100,250,500,1000] as const
let counts = createCounts()
let sendBuckets = emptyBuckets()
let syncBuckets = emptyBuckets()
export function recordChatQuality(event:ChatQualityEvent,durationMs?:number) {
  if (!Object.prototype.hasOwnProperty.call(counts,event)) return
  counts[event] = Math.min(counts[event]+1,Number.MAX_SAFE_INTEGER)
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs<0) return
  const buckets = event==='sendAccepted' ? sendBuckets : event==='syncSucceeded' ? syncBuckets : null
  if (!buckets) return
  const idx=thresholds.findIndex(limit=>durationMs<=limit)
  const i=idx===-1?4:idx
  buckets[i]=Math.min(buckets[i]!+1,Number.MAX_SAFE_INTEGER)
}
export function resetChatQuality() {
  counts=createCounts(); sendBuckets=emptyBuckets(); syncBuckets=emptyBuckets()
}
export function getChatQualitySnapshot() {
  return {counts:{...counts},thresholds:[...thresholds],sendBuckets:[...sendBuckets],syncBuckets:[...syncBuckets]}
}
