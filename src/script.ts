// 腳本格式：
//   阿明：今天我們來聊聊提詞機。
//   小美: 好啊！（笑）
//   （兩人看向鏡頭）          ← 整行括號 = 舞台指示
//   【畫面】兩人看向鏡頭        ← 行首【畫面】【字卡】【音效】= 舞台指示
//   畫面：兩人看向鏡頭          ← 「畫面／音效／字卡…：」開頭 = 舞台指示
//   同學 A：台詞              ← 名字可以含空格（同學 A、Student A）
//   兩人：我們下次見！          ← 「兩人／全體…：」= 所有角色一起說
//   第 1 場｜開場              ← 場次標題
//   接續上一位的台詞            ← 沒有角色前綴、緊接在台詞下面 = 同一人繼續說
//
// 空行會結束目前這位角色的段落，之後沒有前綴的文字視為旁白。
// 如果文件裡有「D. 正式腳本」這類段落標題，只會讀取該段落，忽略製作資訊、分鏡表等其他段落。

export type BlockKind = 'line' | 'cue' | 'note' | 'scene'

export interface Block {
  id: number
  kind: BlockKind
  /** 說話的角色；舞台指示與旁白為 null */
  speaker: string | null
  text: string
  /** 所有角色一起說的台詞（例如「兩人：」） */
  ensemble?: boolean
}

export interface ParsedScript {
  blocks: Block[]
  /** 依出場順序排列的角色（不含「兩人」這類合說標籤） */
  roles: string[]
}

// 角色名稱：不含句中標點，避免把「他說：好」這類句子誤判成角色
const NAME_PART = '[^\\s:：，,。.!！?？「」『』()（）[\\]【】]+'
// 名字可以有空格（「同學 A」「Student A」「Ms Chen」），中間的空白含全形空格，最多四個字
const SPEAKER_RE = new RegExp(`^(${NAME_PART}(?:\\s+${NAME_PART}){0,3})\\s*[:：]\\s*(.*)$`)
const MAX_NAME_LENGTH = 24
const CUE_RE = /^[（(\[【].*[)）\]】]$/
const SCENE_RE = /^第\s*[0-9０-９一二三四五六七八九十百]+\s*[場幕集]/
// 「開場｜…」「第一部分｜怎麼報名？」這類腳本內的段落標題（直式分隔線，不是角色）
const PIPE_SCENE_RE = /^[^:：｜\n]{1,16}｜/
// 「A段」「A段｜開場」「B段 訪問」這類腳本裡的小段標題，不當成角色
const SEGMENT_RE = /^[A-I]\s*段(?:\s*[|｜:：.\-—～~].*|\s+.+)?$/
// 「A. 製作資訊」「D. 正式腳本」用點號；「D段 正式腳本」用「段」。兩種寫法各自成一組。
const DOTTED_SECTION_RE = /^[A-Z][.．、]\s*\S/
const DUAN_SECTION_RE = /^[A-I]\s*段\s+\S/
const SCRIPT_SECTION_RE = /腳本|劇本|台詞|對白/

const CUE_LABELS = new Set(['畫面', '場景', '鏡頭', '音效', '配樂', '音樂', '字卡', '字幕', '動作', '轉場', '備註', '道具', '燈光'])
const ENSEMBLE_LABELS = new Set([
  '兩人', '二人', '三人', '全體', '全部', '眾人', '大家', '所有人', '一起', '合', '齊聲',
  'both', 'all', 'everyone', 'together', 'all students',
])
// 「A & B」「A and B」「阿明、小美」這類多人合說
const JOINED_RE = /\s*(?:&|＆|、|\/|\band\b)\s*/
// 「阿明和小美」：「和」也可能是名字的一部分（例如「小和尚」），所以兩邊都必須是腳本裡出現過的角色才算
const CJK_JOINED_RE = /和|與|跟/

/** 標籤裡有空格時，每個字都要像名字（大寫開頭、數字、符號或中文），避免把英文句子誤判成角色 */
function looksLikeName(label: string): boolean {
  if (label.length > MAX_NAME_LENGTH) return false
  if (!/\s/.test(label)) return true
  return label.split(/\s+/).every((w) => /^[^a-z]/.test(w) || w === 'and')
}

/** 整行括號，或以【畫面】【字卡】【音效】這類標記開頭的行，都是舞台指示 */
function isStageDirection(line: string): boolean {
  return CUE_RE.test(line) || line.startsWith('【')
}

function isEnsemble(label: string): boolean {
  if (ENSEMBLE_LABELS.has(label.toLowerCase())) return true
  const parts = label.split(JOINED_RE)
  return parts.length >= 2 && parts.every((p) => p.trim() !== '')
}

/** 去掉從 Google 文件等來源複製時帶進來的 Markdown 記號 */
function cleanLine(raw: string): string {
  let s = raw.trim().replace(/^#{1,6}\s+/, '')
  s = s.replace(/\\([!\\*#_\-.()[\]])/g, '$1')
  const bold = /^\*\*(.+)\*\*$/.exec(s)
  if (bold && !bold[1].includes('**')) s = bold[1].trim()
  // 只把角色名稱設成粗體：「**阿明**：」或「**阿明：**」
  s = s.replace(/^\*\*([^*:：]{1,24})\*\*\s*([:：])/, '$1$2').replace(/^\*\*([^*:：]{1,24}[:：])\*\*/, '$1')
  return s
}

function sectionKind(line: string): 'dotted' | 'duan' | null {
  if (DOTTED_SECTION_RE.test(line)) return 'dotted'
  if (DUAN_SECTION_RE.test(line)) return 'duan'
  return null
}

/** 若有「D. 正式腳本」或「D段 正式腳本」段落，只保留該段落，直到下一個同樣寫法的大標 */
function scriptSection(lines: string[]): string[] {
  const start = lines.findIndex((l) => sectionKind(l) && SCRIPT_SECTION_RE.test(l))
  if (start === -1) return lines
  const kind = sectionKind(lines[start])
  const end = lines.findIndex((l, i) => i > start && sectionKind(l) === kind)
  return lines.slice(start + 1, end === -1 ? undefined : end)
}

export function parseScript(source: string): ParsedScript {
  const blocks: Block[] = []
  const roles: string[] = []
  let current: Block | null = null
  let id = 0

  const lines = scriptSection(source.replace(/\r\n?/g, '\n').split('\n').map(cleanLine))

  for (const line of lines) {
    if (line === '') {
      current = null
      continue
    }

    if (SCENE_RE.test(line) || SEGMENT_RE.test(line)) {
      blocks.push({ id: id++, kind: 'scene', speaker: null, text: line })
      current = null
      continue
    }

    if (isStageDirection(line)) {
      blocks.push({ id: id++, kind: 'cue', speaker: null, text: line })
      current = null
      continue
    }

    if (PIPE_SCENE_RE.test(line)) {
      blocks.push({ id: id++, kind: 'scene', speaker: null, text: line })
      current = null
      continue
    }

    const m = SPEAKER_RE.exec(line)
    if (m && looksLikeName(m[1])) {
      const label = m[1].replace(/\s+/g, ' ')
      const text = m[2]
      if (CUE_LABELS.has(label)) {
        blocks.push({ id: id++, kind: 'cue', speaker: null, text })
        current = null
        continue
      }
      const ensemble = isEnsemble(label)
      if (!ensemble && !roles.includes(label)) roles.push(label)
      current = { id: id++, kind: 'line', speaker: label, text, ...(ensemble && { ensemble }) }
      blocks.push(current)
      continue
    }

    if (current) {
      current.text = current.text ? `${current.text}\n${line}` : line
      continue
    }

    current = { id: id++, kind: 'note', speaker: null, text: line }
    blocks.push(current)
  }

  // 「阿明和小美」只有在阿明、小美都是角色時才算合說
  for (const label of [...roles]) {
    const parts = label.split(CJK_JOINED_RE)
    if (parts.length < 2 || !parts.every((p) => p !== label && roles.includes(p))) continue
    roles.splice(roles.indexOf(label), 1)
    for (const b of blocks) if (b.speaker === label) b.ensemble = true
  }

  return { blocks, roles }
}

export interface DisplayBlock extends Block {
  /** 單一角色模式下，前一位角色最後一句的結尾，用來提示「輪到你了」 */
  cueBefore?: string
}

/**
 * 依顯示模式過濾段落。
 * role 為 null = 對話模式（全部顯示）；否則只保留該角色與合說的台詞，以及場次標題。
 */
export function visibleBlocks(
  blocks: Block[],
  role: string | null,
  opts: { showCue: boolean; cueLength?: number } = { showCue: true },
): DisplayBlock[] {
  if (role === null) return blocks
  const cueLength = opts.cueLength ?? 16
  const out: DisplayBlock[] = []
  let lastOther: Block | null = null

  for (const b of blocks) {
    if (b.kind === 'scene') {
      out.push(b)
    } else if (b.kind === 'line' && (b.speaker === role || b.ensemble)) {
      const d: DisplayBlock = { ...b }
      if (opts.showCue && lastOther) {
        const flat = lastOther.text.replace(/\n/g, ' ')
        d.cueBefore = `${lastOther.speaker}：${flat.length > cueLength ? '…' + flat.slice(-cueLength) : flat}`
      }
      out.push(d)
      lastOther = null
    } else if (b.kind === 'line') {
      lastOther = b
    }
  }
  return out
}

export type Segment = { type: 'text' | 'em' | 'aside'; text: string }

/** 行內標記：**重音**、（動作／語氣） */
export function inlineSegments(text: string): Segment[] {
  const out: Segment[] = []
  const re = /\*\*(.+?)\*\*|([（(\[【][^）)\]】]*[）)\]】])/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) })
    out.push(m[1] !== undefined ? { type: 'em', text: m[1] } : { type: 'aside', text: m[2] })
    last = re.lastIndex
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

export const SAMPLE_SCRIPT = `（開場，兩人坐定）
阿明：哈囉大家好，歡迎來到我們的頻道！
小美：今天要跟大家聊一個很多人問過的主題——**提詞機**。
阿明：對，其實我們拍片一直都在用，
只是很少人發現。（笑）
小美：因為它就藏在鏡頭前面啊。
阿明：那我們先從原理開始講好了。
小美：好，簡單來說，就是一片斜放的半反射玻璃，
手機螢幕的字會反射到玻璃上。
阿明：而鏡頭在玻璃後面，所以我們看字的時候，眼神剛好對著鏡頭。
小美：所以大家以為我們都是背稿，其實不是！
阿明：（看向小美）欸，不要拆穿啦。
（兩人笑）
小美：好啦，那今天的影片就到這邊，記得按讚訂閱！
阿明：我們下次見，掰掰～`
