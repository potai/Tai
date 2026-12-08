import { useEffect, useState } from 'react'

export interface Settings {
  fontSize: number
  lineHeight: number
  /** 左右邊距，佔畫面寬度的百分比 */
  margin: number
  /** 捲動速度 0.5–30（可有一位小數） */
  speed: number
  mirrorX: boolean
  mirrorY: boolean
  /** 閱讀焦點線的位置，0 = 最上方，1 = 最下方 */
  focus: number
  /** null = 對話模式；否則只顯示該角色 */
  role: string | null
  /** 單一角色模式下，顯示對方最後一句當作提示 */
  showCue: boolean
  /** 對話模式下，在台詞前顯示角色名稱 */
  showNames: boolean
  /** 對話模式是否顯示舞台指示、字卡與旁白 */
  showCues: boolean
  /** 非焦點段落變暗 */
  dimInactive: boolean
  /** 開始捲動前的倒數秒數 */
  countdown: number
  /** 角色名稱 → 顏色 */
  colors: Record<string, string>
}

export const DEFAULT_SETTINGS: Settings = {
  fontSize: 40,
  lineHeight: 1.45,
  margin: 6,
  speed: 6,
  mirrorX: false,
  mirrorY: false,
  focus: 0.3,
  role: null,
  showCue: true,
  showNames: true,
  showCues: false,
  dimInactive: true,
  countdown: 3,
  colors: {},
}

export const ROLE_PALETTE = ['#FFD54A', '#5AD1FF', '#FF8A80', '#B9F6CA', '#E1BEE7', '#FFCC80']

export function roleColor(settings: Settings, roles: string[], role: string): string {
  return settings.colors[role] ?? ROLE_PALETTE[Math.max(0, roles.indexOf(role)) % ROLE_PALETTE.length]
}

export const SPEED_MIN = 0.5
export const SPEED_MAX = 30

/** 加速／減速一檔：每次約 10%，低速時也能細調；結果取到小數第一位 */
export function stepSpeed(speed: number, dir: 1 | -1): number {
  const scaled = dir === 1 ? speed * 1.1 : speed / 1.1
  let next = Math.round(scaled * 10) / 10
  if (next === speed) next = Math.round((speed + dir * 0.1) * 10) / 10
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, next))
}

/** 顯示用：整數不帶小數點 */
export function formatSpeed(speed: number): string {
  return Number.isInteger(speed) ? String(speed) : speed.toFixed(1)
}

/** 每秒捲動的像素，跟字級成正比，讓換字級後閱讀速度大致不變 */
export function speedToPxPerSec(speed: number, fontSize: number): number {
  return speed * 2.5 * (fontSize / 40)
}

/**
 * 存在 localStorage 裡的設定版本。
 * 第 2 版把對話模式的「顯示舞台指示與旁白」預設改成關閉。
 * 舊手機沒有 version（或版本較小）時，只遷移這一次，把 showCues 設成 false。
 * 遷移後會把 version 一起寫回去；使用者再打開開關，下次開啟會保留那個選擇。
 */
export const SETTINGS_VERSION = 2
const SETTINGS_KEY = 'tai.settings'

export function migrateSettings(saved: unknown): Settings {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    return { ...DEFAULT_SETTINGS, colors: {} }
  }
  const record = { ...(saved as Record<string, unknown>) }
  const version = typeof record.version === 'number' ? record.version : 0
  delete record.version
  const rest = record
  const savedColors =
    rest.colors && typeof rest.colors === 'object' && !Array.isArray(rest.colors)
      ? (rest.colors as Record<string, string>)
      : {}
  const next = { ...DEFAULT_SETTINGS, ...rest, colors: { ...savedColors } } as Settings
  if (version < SETTINGS_VERSION) next.showCues = false
  return next
}

/** 讀 tai.settings。沒有存過、或內容壞掉時用目前的預設。 */
export function readStoredSettings(raw: string | null): Settings {
  if (raw == null || raw === '') return { ...DEFAULT_SETTINGS, colors: {} }
  try {
    return migrateSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS, colors: {} }
  }
}

/** 寫回時帶上版本，這樣這次遷移不會在下次開啟時再跑一次。 */
export function writeStoredSettings(settings: Settings): string {
  return JSON.stringify({ ...settings, version: SETTINGS_VERSION })
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      return readStoredSettings(localStorage.getItem(SETTINGS_KEY))
    } catch {
      return readStoredSettings(null)
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, writeStoredSettings(settings))
    } catch {
      // 私密瀏覽等情況下無法儲存，忽略即可
    }
  }, [settings])
  return [settings, setSettings] as const
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    const parsed = JSON.parse(raw)
    return typeof fallback === 'object' && fallback !== null ? { ...fallback, ...parsed } : parsed
  } catch {
    return fallback
  }
}

export function usePersistentState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => load(key, fallback))
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // 私密瀏覽等情況下無法儲存，忽略即可
    }
  }, [key, value])
  return [value, setValue] as const
}
