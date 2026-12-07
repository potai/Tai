import { useEffect, useRef, useState } from 'react'
import { fetchLibraryDocs, formatLibraryTime, type LibraryDoc, type LibraryPickResult } from './library'

interface Props {
  onClose: () => void
  onPick: (id: string) => Promise<LibraryPickResult>
}

export default function LibraryPicker({ onClose, onPick }: Props) {
  const [docs, setDocs] = useState<LibraryDoc[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [picking, setPicking] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ text: string; error: boolean } | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      alive.current = false
      document.body.style.overflow = prev
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    fetchLibraryDocs()
      .then((list) => {
        if (!cancelled) setDocs(list)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : '無法取得腳本清單，請稍後再試。')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = () => {
    setDocs(null)
    setError('')
    setBanner(null)
    setAttempt((n) => n + 1)
  }

  const pick = async (id: string) => {
    if (picking) return
    setPicking(id)
    setBanner(null)
    const result = await onPick(id)
    if (!alive.current) return
    setPicking(null)
    if (result === 'loaded') onClose()
    else if (result === 'cancelled') setBanner({ text: '已取消，保留目前的腳本', error: false })
    else setBanner({ text: result.error, error: true })
  }

  const loading = docs === null && error === ''

  return (
    <div className="library-sheet" role="dialog" aria-modal="true" aria-labelledby="library-title" aria-busy={loading || picking !== null}>
      <div className="library-head">
        <h2 id="library-title">最新腳本</h2>
        <button type="button" onClick={onClose}>
          關閉
        </button>
      </div>

      {loading && (
        <p className="library-loading">
          讀取中…
          <span>腳本庫有時要等幾秒鐘</span>
        </p>
      )}

      {error && (
        <div className="library-error">
          <p>{error}</p>
          <button type="button" className="primary" onClick={retry}>
            再試一次
          </button>
        </div>
      )}

      {banner && <p className={banner.error ? 'library-error' : 'library-banner'}>{banner.text}</p>}

      {picking && (
        <p className="library-loading">
          正在讀取腳本…
          <span>腳本庫有時要等幾秒鐘</span>
        </p>
      )}

      {docs && docs.length === 0 && <p className="muted">腳本庫裡目前沒有文件。</p>}

      {docs && docs.length > 0 && (
        <ul className="library-list">
          {docs.map((doc) => {
            const when = formatLibraryTime(doc.modified)
            const busy = picking === doc.id
            return (
              <li key={doc.id}>
                <button type="button" className="library-row" disabled={picking !== null} onClick={() => void pick(doc.id)}>
                  <span className="library-title">{doc.title}</span>
                  {doc.片名 && <span className="library-film">{doc.片名}</span>}
                  <span className="library-time">{busy ? (when ? `${when} · 讀取中…` : '讀取中…') : when}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
