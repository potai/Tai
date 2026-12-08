import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  formatSpeed,
  migrateSettings,
  readStoredSettings,
  SETTINGS_VERSION,
  SPEED_MAX,
  SPEED_MIN,
  stepSpeed,
  writeStoredSettings,
} from './settings'

describe('stepSpeed', () => {
  it('changes by about 10% so low speeds can be fine-tuned', () => {
    expect(stepSpeed(1, 1)).toBe(1.1)
    expect(stepSpeed(2, -1)).toBe(1.8)
    expect(stepSpeed(10, 1)).toBe(11)
  })

  it('always moves at least one tenth', () => {
    expect(stepSpeed(0.5, 1)).toBe(0.6)
    expect(stepSpeed(0.6, -1)).toBe(0.5)
  })

  it('stays within range and round-trips reasonably', () => {
    expect(stepSpeed(SPEED_MIN, -1)).toBe(SPEED_MIN)
    expect(stepSpeed(SPEED_MAX, 1)).toBe(SPEED_MAX)
    let s = 6
    for (let i = 0; i < 5; i++) s = stepSpeed(s, 1)
    for (let i = 0; i < 5; i++) s = stepSpeed(s, -1)
    expect(Math.abs(s - 6)).toBeLessThanOrEqual(0.2)
  })
})

describe('showCues default and migration', () => {
  it('hides stage directions and 字卡 in dialogue mode unless the user turns them on', () => {
    expect(DEFAULT_SETTINGS.showCues).toBe(false)
  })

  it('turns showCues off once for settings saved before the version bump', () => {
    const oldPhone = { fontSize: 52, speed: 8, showCues: true, mirrorX: true, colors: { '同學 A': '#fff' } }
    const migrated = migrateSettings(oldPhone)
    expect(migrated.showCues).toBe(false)
    expect(migrated.fontSize).toBe(52)
    expect(migrated.speed).toBe(8)
    expect(migrated.mirrorX).toBe(true)
    expect(migrated.colors).toEqual({ '同學 A': '#fff' })
    expect(readStoredSettings(JSON.stringify(oldPhone)).showCues).toBe(false)
  })

  it('keeps a choice made after the update', () => {
    const oldPhone = { showCues: true, fontSize: 44 }
    const migrated = migrateSettings(oldPhone)
    expect(migrated.showCues).toBe(false)

    const turnedOn = writeStoredSettings({ ...migrated, showCues: true })
    expect(JSON.parse(turnedOn).version).toBe(SETTINGS_VERSION)
    expect(readStoredSettings(turnedOn).showCues).toBe(true)
    expect(readStoredSettings(turnedOn).fontSize).toBe(44)

    const leftOff = writeStoredSettings(migrated)
    expect(readStoredSettings(leftOff).showCues).toBe(false)
  })

  it('does not migrate again when the stored version is current', () => {
    expect(migrateSettings({ version: SETTINGS_VERSION, showCues: true, margin: 12 }).showCues).toBe(true)
    expect(migrateSettings({ version: SETTINGS_VERSION, showCues: false }).showCues).toBe(false)
    expect(migrateSettings({ version: 1, showCues: true }).showCues).toBe(false)
  })

  it('falls back to the new default when nothing is stored or the value is broken', () => {
    expect(readStoredSettings(null).showCues).toBe(false)
    expect(readStoredSettings('').showCues).toBe(false)
    expect(readStoredSettings('not-json').showCues).toBe(false)
    expect(readStoredSettings('null').showCues).toBe(false)
  })
})

describe('formatSpeed', () => {
  it('hides the decimal for whole numbers', () => {
    expect(formatSpeed(6)).toBe('6')
    expect(formatSpeed(6.6)).toBe('6.6')
  })
})
