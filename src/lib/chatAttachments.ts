import { supabase } from '@/lib/supabase'
export const CHAT_ATTACHMENT_TYPES = ['image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain'] as const
export const CHAT_ATTACHMENT_MAX = 10 * 1024 * 1024
export interface ChatAttachment { id: string; message_id: string; file_name: string; mime_type: string; byte_size: number; created_at: string }
const bucket = () => supabase.storage.from('chat-attachments')
export function validateChatAttachment(file: Pick<File,'name'|'size'|'type'>) {
  if (!file.name.trim() || file.name.length > 120 || /[\u0000-\u001f\u007f/\\]/.test(file.name) || !CHAT_ATTACHMENT_TYPES.some(t=>t===file.type)) throw new Error('INVALID_ATTACHMENT')
  if (!file.size || file.size > CHAT_ATTACHMENT_MAX) throw new Error('INVALID_ATTACHMENT')
}
export async function listChatAttachments(conversationId: string, messageIds: string[] | null = null, before?: ChatAttachment): Promise<ChatAttachment[]> {
  const { data, error } = await supabase.rpc('list_chat_attachments', { p_conversation_id: conversationId, p_message_ids: messageIds, p_before: before?.created_at ?? null, p_before_id: before?.id ?? null })
  if (error) throw error
  return Array.isArray(data) ? data as ChatAttachment[] : []
}
export async function reserveChatAttachment(conversationId: string,file: File): Promise<string> {
  validateChatAttachment(file)
  const { data, error } = await supabase.rpc('reserve_chat_attachment',{p_conversation_id:conversationId,p_file_name:file.name,p_mime_type:file.type,p_byte_size:file.size})
  if(error || typeof data !== 'string') throw error ?? new Error('INVALID_ATTACHMENT')
  return data
}
export async function uploadChatAttachment(id: string,file: File) {
  const { error } = await bucket().upload(id,file,{ contentType:file.type,upsert:false,cacheControl:'0' })
  if(error) throw error
}
export async function sendChatAttachment(id: string) {
  const { error } = await supabase.rpc('finalize_chat_attachment',{p_attachment_id:id,p_caption:''})
  if(error) throw error
}
export async function cleanupChatAttachment(id: string) {
  const { error } = await bucket().remove([id])
  if (!error) await supabase.rpc('release_chat_attachment',{p_attachment_id:id})
}
export async function cleanupExpiredChatAttachments() {
  const { data,error } = await supabase.rpc('list_chat_attachment_cleanup')
  if(error || !Array.isArray(data)) return
  for(const id of data) if(typeof id==='string') await cleanupChatAttachment(id).catch(()=>{})
}
export async function downloadChatAttachment(attachment:ChatAttachment) {
  const { data,error } = await bucket().download(attachment.id)
  if(error || !data) throw error ?? new Error('ATTACHMENT_MISSING')
  return data
}
