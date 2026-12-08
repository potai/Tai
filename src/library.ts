// 免登入腳本庫。後端是已部署的 Apps Script，匿名可讀，CORS 為 *。
// 清單：GET BASE?limit=N ；內文：GET BASE?id=DOCID 。
// 不要加自訂 header（否則會 preflight）。Apps Script 會 302 到 googleusercontent，fetch 用預設的 redirect follow。
// 若手機上的 CORS 轉址失敗，改走 ?callback= JSONP。

const DEFAULT_SCRIPT_LIBRARY_BASE =
  'https://script.google.com/macros/s/AKfycbxl0zL_J2h0_u2jMRwcX96fO3QT8OTBSHq8boBQ-i1N4M3lMpchEmtHtJId4fWIQdkM/exec'

export const SCRIPT_LIBRARY_BASE =
  import.meta.env.VITE_SCRIPT_LIBRARY_URL?.trim() || DEFAULT_SCRIPT_LIBRARY_BASE

export interface LibraryDoc {
  id: string
  title: string
  /** 片名，清單裡的欄位就叫這個名字 */
  片名: string
  parentFolder: string
  path: string
  /** ISO 8601 */
  modified: string
}

export type LibraryPickResult = 'loaded' | 'cancelled' | { error: string }

const NETWORK_ERROR = '無法連線到腳本庫，請確認網路後再試。'
const FORMAT_ERROR = '腳本庫回傳的格式無法讀取，請稍後再試。'

function libraryUrl(params: Record<string, string>): string {
  const url = new URL(SCRIPT_LIBRARY_BASE)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return url.toString()
}

function clampLimit(limit: number): number {
  const requested = Number.isFinite(limit) ? Math.floor(limit) : 50
  return Math.min(50, Math.max(1, requested))
}

/** 台北時間，固定成 12/04 11:28 這種寫法 */
export function formatLibraryTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  const month = get('month')
  const day = get('day')
  const hour = get('hour')
  const minute = get('minute')
  if (!month || !day || !hour || !minute) return ''
  return `${month}/${day} ${hour}:${minute}`
}

function readableApiError(error: string | undefined, what: 'list' | 'doc'): string {
  const fallback = what === 'list' ? '無法取得腳本清單，請稍後再試。' : '無法讀取這份腳本，請稍後再試。'
  const text = error?.trim()
  if (!text) return fallback
  if (/converting from|not supported|application\/vnd/i.test(text)) {
    return '這份腳本暫時無法讀取，伺服器正在更新，請稍後再按一次。'
  }
  if (/[\u3400-\u9fff]/.test(text)) return text
  return `${fallback.replace(/。$/, '')}：${text}`
}

function asRecord(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(FORMAT_ERROR)
  return data as Record<string, unknown>
}

function assertOk(data: Record<string, unknown>, what: 'list' | 'doc'): void {
  if (data.ok === true) return
  const error = typeof data.error === 'string' ? data.error : undefined
  throw new Error(readableApiError(error, what))
}

function jsonp(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const callback = `taiJsonp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    let settled = false
    const script = document.createElement('script')
    const cleanup = () => {
      clearTimeout(timer)
      delete (globalThis as Record<string, unknown>)[callback]
      script.remove()
    }
    const finish = (err: Error | null, data?: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      if (err) reject(err)
      else resolve(data)
    }
    const timer = setTimeout(() => finish(new Error(NETWORK_ERROR)), 60_000)
    ;(globalThis as Record<string, unknown>)[callback] = (data: unknown) => finish(null, data)
    script.onerror = () => finish(new Error(NETWORK_ERROR))
    const join = url.includes('?') ? '&' : '?'
    script.src = `${url}${join}callback=${encodeURIComponent(callback)}`
    document.head.appendChild(script)
  })
}

/** 不加 header、不改 redirect，避免 preflight。網路或 CORS 失敗時改走 JSONP。 */
async function requestJson(url: string, what: 'list' | 'doc'): Promise<unknown> {
  try {
    const res = await fetch(url)
    if (!res.ok) {
      throw new Error(what === 'list' ? `無法取得腳本清單（${res.status}），請稍後再試。` : `無法讀取這份腳本（${res.status}），請稍後再試。`)
    }
    try {
      return await res.json()
    } catch {
      throw new Error(FORMAT_ERROR)
    }
  } catch (err) {
    if (!(err instanceof TypeError)) throw err
    if (typeof document === 'undefined') throw new Error(NETWORK_ERROR)
    try {
      return await jsonp(url)
    } catch (jsonpErr) {
      if (jsonpErr instanceof Error && jsonpErr.message) throw jsonpErr
      throw new Error(NETWORK_ERROR)
    }
  }
}

function asDoc(raw: unknown): LibraryDoc | null {
  if (!raw || typeof raw !== 'object') return null
  const doc = raw as Record<string, unknown>
  if (typeof doc.id !== 'string' || doc.id.trim() === '') return null
  return {
    id: doc.id,
    title: typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : '未命名腳本',
    片名: typeof doc['片名'] === 'string' ? doc['片名'].trim() : '',
    parentFolder: typeof doc.parentFolder === 'string' ? doc.parentFolder : '',
    path: typeof doc.path === 'string' ? doc.path : '',
    modified: typeof doc.modified === 'string' ? doc.modified : '',
  }
}

/** 最新的在前面。limit 最大 50。 */
export async function fetchLibraryDocs(limit = 50): Promise<LibraryDoc[]> {
  const data = asRecord(await requestJson(libraryUrl({ limit: String(clampLimit(limit)) }), 'list'))
  assertOk(data, 'list')
  if (!Array.isArray(data.docs)) throw new Error(FORMAT_ERROR)
  return data.docs.map(asDoc).filter((doc): doc is LibraryDoc => doc !== null)
}

/** 讀一份文件的純文字。ok:false 時丟出給人看的錯誤訊息。 */
export async function fetchLibraryText(id: string): Promise<{ title: string; text: string }> {
  const docId = id.trim()
  if (!docId) throw new Error('找不到這份腳本。')
  const data = asRecord(await requestJson(libraryUrl({ id: docId }), 'doc'))
  assertOk(data, 'doc')
  return {
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '未命名腳本',
    text: typeof data.text === 'string' ? data.text : '',
  }
}
