import { afterEach, describe, expect, it, vi } from 'vitest'
import { SCRIPT_LIBRARY_BASE, fetchLibraryDocs, fetchLibraryText, formatLibraryTime } from './library'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input
    void init
    return Response.json(body, { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('formatLibraryTime', () => {
  it('formats ISO timestamps as Taipei local month/day hour:minute', () => {
    expect(formatLibraryTime('2026-12-04T03:28:02.886Z')).toBe('12/04 11:28')
    expect(formatLibraryTime('2026-12-04T16:00:00.000Z')).toBe('12/05 00:00')
  })

  it('returns empty text for a bad timestamp', () => {
    expect(formatLibraryTime('not-a-date')).toBe('')
  })
})

describe('fetchLibraryDocs', () => {
  it('loads the newest-first list without custom headers', async () => {
    const fetchMock = stubFetch({
      ok: true,
      docs: [
        {
          id: 'doc-new',
          title: '宣導短片統一腳本',
          片名: '009_三芝之星甄選',
          parentFolder: '01_腳本',
          path: '三芝／009',
          modified: '2026-12-04T03:28:02.886Z',
        },
        {
          id: 'doc-old',
          title: '115-1宣導手稿',
          片名: '000_管理與共用',
          parentFolder: '共用素材',
          path: '三芝／000',
          modified: '2026-12-02T00:30:37.847Z',
        },
      ],
    })

    const docs = await fetchLibraryDocs()
    expect(docs.map((doc) => doc.id)).toEqual(['doc-new', 'doc-old'])
    expect(docs[0]).toMatchObject({ title: '宣導短片統一腳本', 片名: '009_三芝之星甄選' })
    expect(formatLibraryTime(docs[0].modified)).toBe('12/04 11:28')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url).startsWith(SCRIPT_LIBRARY_BASE)).toBe(true)
    expect(String(url)).toContain('limit=50')
    expect(String(url)).not.toContain('callback=')
    expect(init).toBeUndefined()
  })

  it('clamps the limit at 50 and skips rows without an id', async () => {
    const fetchMock = stubFetch({ ok: true, docs: [{ title: '沒有 id' }, { id: 'keep', title: '有 id' }] })
    const docs = await fetchLibraryDocs(999)
    expect(docs).toEqual([{ id: 'keep', title: '有 id', 片名: '', parentFolder: '', path: '', modified: '' }])
    expect(String(fetchMock.mock.calls[0][0])).toContain('limit=50')
  })

  it('turns ok:false and network failures into a readable list error', async () => {
    stubFetch({ ok: false, error: 'folder missing' })
    await expect(fetchLibraryDocs()).rejects.toThrow('無法取得腳本清單，請稍後再試：folder missing')

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, error: '找不到資料夾' })))
    await expect(fetchLibraryDocs()).rejects.toThrow('找不到資料夾')

    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(fetchLibraryDocs()).rejects.toThrow('無法連線到腳本庫')
  })
})

describe('fetchLibraryText', () => {
  it('loads plain text for a document id', async () => {
    const fetchMock = stubFetch({ ok: true, title: '統一腳本', text: '同學 A：老師早\n【畫面】教室' })
    await expect(fetchLibraryText('abc_123')).resolves.toEqual({
      title: '統一腳本',
      text: '同學 A：老師早\n【畫面】教室',
    })
    const url = String(fetchMock.mock.calls[0][0])
    expect(url.startsWith(SCRIPT_LIBRARY_BASE)).toBe(true)
    expect(url).toContain('id=abc_123')
    expect(fetchMock.mock.calls[0][1]).toBeUndefined()
  })

  it('explains a temporary export failure instead of showing the raw server error', async () => {
    stubFetch({ ok: false, error: 'Converting from application/vnd.google-apps.document to text/plain is not supported.' })
    await expect(fetchLibraryText('doc')).rejects.toThrow('這份腳本暫時無法讀取，伺服器正在更新，請稍後再按一次。')
  })

  it('reports HTTP and malformed responses without throwing a raw exception', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })))
    await expect(fetchLibraryText('doc')).rejects.toThrow('無法讀取這份腳本（503），請稍後再試。')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 200 })))
    await expect(fetchLibraryText('doc')).rejects.toThrow('腳本庫回傳的格式無法讀取')
  })
})
