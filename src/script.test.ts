import { describe, expect, it } from 'vitest'
import { inlineSegments, parseScript, visibleBlocks } from './script'

describe('parseScript', () => {
  it('parses speakers with full-width and half-width colons', () => {
    const { blocks, roles } = parseScript('阿明：你好\n小美: 嗨')
    expect(roles).toEqual(['阿明', '小美'])
    expect(blocks.map((b) => [b.speaker, b.text])).toEqual([
      ['阿明', '你好'],
      ['小美', '嗨'],
    ])
  })

  it('joins unprefixed lines to the previous speaker until a blank line', () => {
    const { blocks } = parseScript('阿明：第一句\n第二句\n\n旁白文字')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ kind: 'line', speaker: '阿明', text: '第一句\n第二句' })
    expect(blocks[1]).toMatchObject({ kind: 'note', speaker: null, text: '旁白文字' })
  })

  it('treats whole-line parentheses as stage cues', () => {
    const { blocks } = parseScript('（兩人坐定）\n阿明：開始')
    expect(blocks[0]).toMatchObject({ kind: 'cue', text: '（兩人坐定）' })
    expect(blocks[1]).toMatchObject({ kind: 'line', speaker: '阿明' })
  })

  it('does not mistake a sentence with a colon for a speaker', () => {
    const { blocks, roles } = parseScript('阿明：他跟我說，重點是：要自然')
    expect(roles).toEqual(['阿明'])
    expect(blocks[0].text).toBe('他跟我說，重點是：要自然')

    const narration = parseScript('他說，重點是：要自然')
    expect(narration.roles).toEqual([])
    expect(narration.blocks[0].kind).toBe('note')
  })
})

describe('visibleBlocks', () => {
  const { blocks } = parseScript('阿明：一\n小美：二\n（動作）\n阿明：三\n阿明：四')

  it('returns everything in dialogue mode', () => {
    expect(visibleBlocks(blocks, null)).toBe(blocks)
  })

  it('keeps only the chosen role and attaches the other speaker cue', () => {
    const out = visibleBlocks(blocks, '阿明', { showCue: true })
    expect(out.map((b) => b.text)).toEqual(['一', '三', '四'])
    expect(out[0].cueBefore).toBeUndefined()
    expect(out[1].cueBefore).toBe('小美：二')
    expect(out[2].cueBefore).toBeUndefined()
  })

  it('omits cues when disabled and truncates long cues', () => {
    expect(visibleBlocks(blocks, '阿明', { showCue: false })[1].cueBefore).toBeUndefined()
    const long = parseScript('小美：一二三四五六七八九十\n阿明：好')
    expect(visibleBlocks(long.blocks, '阿明', { showCue: true, cueLength: 4 })[0].cueBefore).toBe('小美：…七八九十')
  })
})

describe('inlineSegments', () => {
  it('splits emphasis and asides', () => {
    expect(inlineSegments('我**真的**覺得（笑）不錯')).toEqual([
      { type: 'text', text: '我' },
      { type: 'em', text: '真的' },
      { type: 'text', text: '覺得' },
      { type: 'aside', text: '（笑）' },
      { type: 'text', text: '不錯' },
    ])
  })
})

// 模擬從 Google 文件複製出來的「統一腳本格式」（Markdown 記號、製作資訊、分鏡表都在同一份文件）
const TEMPLATE_DOC = `# **測試短片**

# **A. 製作資訊**

影片名稱：測試短片

主題：禮貌

角色：同學A、同學B

# **D. 正式腳本**

## **第 1 場｜開場（約 30 秒）**

畫面：甲抱著書排隊；乙跑來。

小熊：借過借過，我很趕\\!

小兔：(皺眉)等一下，我的書掉了。

## **第 2 場｜收尾（約 20 秒）**

**兩人：同學們，我們下次見\\!**

# **E. 分鏡表**

| 鏡號 | 秒數 |
備註：這行不應該出現`

describe('template documents', () => {
  const { blocks, roles } = parseScript(TEMPLATE_DOC)

  it('reads only the script section and ignores metadata labels', () => {
    expect(roles).toEqual(['小熊', '小兔'])
    expect(blocks.map((b) => b.kind)).toEqual(['scene', 'cue', 'line', 'line', 'scene', 'line'])
    expect(blocks.some((b) => b.text.includes('這行不應該出現'))).toBe(false)
  })

  it('cleans markdown and treats 畫面 as a stage cue', () => {
    expect(blocks[0].text).toBe('第 1 場｜開場（約 30 秒）')
    expect(blocks[1]).toMatchObject({ kind: 'cue', speaker: null, text: '甲抱著書排隊；乙跑來。' })
    expect(blocks[2].text).toBe('借過借過，我很趕!')
  })

  it('marks 兩人 lines as ensemble and shows them in every single-role view', () => {
    expect(blocks[5]).toMatchObject({ speaker: '兩人', ensemble: true, text: '同學們，我們下次見!' })
    const bear = visibleBlocks(blocks, '小熊', { showCue: true })
    expect(bear.map((b) => b.kind)).toEqual(['scene', 'line', 'scene', 'line'])
    expect(bear[3].speaker).toBe('兩人')
    expect(bear[3].cueBefore).toBe('小兔：(皺眉)等一下，我的書掉了。')
  })

  it('still parses plain scripts without sections', () => {
    expect(parseScript('阿明：你好').roles).toEqual(['阿明'])
  })
})

describe('bold speaker names', () => {
  it('treats **name**: and **name:** the same as a plain name', () => {
    const { roles, blocks } = parseScript('**阿明**：哈囉\n**小美：**你好\n阿明：再見')
    expect(roles).toEqual(['阿明', '小美'])
    expect(blocks.map((b) => b.text)).toEqual(['哈囉', '你好', '再見'])
  })

  it('keeps emphasis inside the line', () => {
    expect(parseScript('阿明：這很**重要**').blocks[0].text).toBe('這很**重要**')
  })
})

describe('English and joined speaker names', () => {
  // 名字自成一行、台詞寫在下面幾行，是英文腳本常見的寫法
  const doc = `**Student A:**
\\[Name of B\\],
what holiday is coming soon?

**Student B:**
I know\\! It's Halloween\\!

**Student A & B:**
Happy Halloween\\!`

  it('recognises multi-word names with the line on the following rows', () => {
    const { roles, blocks } = parseScript(doc)
    expect(roles).toEqual(['Student A', 'Student B'])
    expect(blocks[0]).toMatchObject({ speaker: 'Student A', text: '[Name of B],\nwhat holiday is coming soon?' })
    expect(blocks[2]).toMatchObject({ speaker: 'Student A & B', ensemble: true, text: 'Happy Halloween!' })
    expect(visibleBlocks(blocks, 'Student B').map((b) => b.speaker)).toEqual(['Student B', 'Student A & B'])
  })

  it('does not treat ordinary English sentences as speakers', () => {
    expect(parseScript('Remember this: it works').roles).toEqual([])
    expect(parseScript('Ms Chen: Good morning').roles).toEqual(['Ms Chen'])
  })

  it('treats Both / A and B / 阿明、小美 as ensemble lines', () => {
    for (const label of ['Both', 'Tom and Amy', '阿明、小美']) {
      const { blocks, roles } = parseScript(`${label}: hi`)
      expect(blocks[0].ensemble).toBe(true)
      expect(roles).toEqual([])
    }
  })

  it('only treats 和 as a join when both sides are real roles', () => {
    const joined = parseScript('阿明：嗨\n小美：嗨\n阿明和小美：再見')
    expect(joined.roles).toEqual(['阿明', '小美'])
    expect(joined.blocks[2].ensemble).toBe(true)
    expect(parseScript('小和尚：阿彌陀佛').roles).toEqual(['小和尚'])
  })
})

describe('unified school scripts', () => {
  const doc = `# A. 製作資訊

影片名稱：三芝之星

角色：同學 A、學生主播

# D. 正式腳本

A段｜開場

【畫面】教室，兩人坐定

【字卡】三芝報報

【音效】

同學 A：老師早，我們是三芝之星。

學生主播：歡迎收看三芝報報。

A段 訪問

學生主播：今天的主題是禮貌。

I段｜結尾

同學 A：我們下次見。

# E. 分鏡表

備註：這行不應該出現`

  it('reads 同學 A as a speaker, including a full-width space and bold markup', () => {
    const { roles, blocks } = parseScript('同學 A：老師早\n學生主播：歡迎收看\n同學　A：再見')
    expect(roles).toEqual(['同學 A', '學生主播'])
    expect(blocks.map((b) => [b.speaker, b.text])).toEqual([
      ['同學 A', '老師早'],
      ['學生主播', '歡迎收看'],
      ['同學 A', '再見'],
    ])
    expect(parseScript('**同學 A**：哈囉').blocks[0]).toMatchObject({ speaker: '同學 A', text: '哈囉' })
  })

  it('treats lines starting with 【】 as dimmed stage directions, like （）', () => {
    const { blocks, roles } = parseScript('【畫面】兩人走進教室\n【字卡】禮貌\n【音效】\n（兩人揮手）\n同學 A：大家好【揮手】')
    expect(blocks.slice(0, 4).map((b) => [b.kind, b.text])).toEqual([
      ['cue', '【畫面】兩人走進教室'],
      ['cue', '【字卡】禮貌'],
      ['cue', '【音效】'],
      ['cue', '（兩人揮手）'],
    ])
    expect(roles).toEqual(['同學 A'])
    expect(blocks[4]).toMatchObject({ kind: 'line', speaker: '同學 A', text: '大家好【揮手】' })
    expect(inlineSegments(blocks[4].text)).toContainEqual({ type: 'aside', text: '【揮手】' })
    expect(parseScript('【畫面】同學 A：這整行是指示').roles).toEqual([])
  })

  it('keeps A–I section headings and ignores everything outside the script section', () => {
    const { blocks, roles } = parseScript(doc)
    expect(roles).toEqual(['同學 A', '學生主播'])
    expect(blocks.map((b) => [b.kind, b.speaker ?? '', b.text])).toEqual([
      ['scene', '', 'A段｜開場'],
      ['cue', '', '【畫面】教室，兩人坐定'],
      ['cue', '', '【字卡】三芝報報'],
      ['cue', '', '【音效】'],
      ['line', '同學 A', '老師早，我們是三芝之星。'],
      ['line', '學生主播', '歡迎收看三芝報報。'],
      ['scene', '', 'A段 訪問'],
      ['line', '學生主播', '今天的主題是禮貌。'],
      ['scene', '', 'I段｜結尾'],
      ['line', '同學 A', '我們下次見。'],
    ])
    expect(blocks.some((b) => b.text.includes('不應該出現') || b.text.includes('影片名稱'))).toBe(false)
  })

  it('accepts 「D段 正式腳本」 the same way as 「D. 正式腳本」', () => {
    const { roles, blocks } = parseScript('A段 製作資訊\n影片名稱：測試\nD段 正式腳本\n同學 A：嗨\nE段 分鏡表\n不該出現')
    expect(roles).toEqual(['同學 A'])
    expect(blocks.map((b) => b.text)).toEqual(['嗨'])
  })

  it('keeps 開場｜ and 第一部分｜ headings as scenes inside the script section', () => {
    const src = `A. 製作資訊
影片名稱：三芝之星
D. 正式腳本
開場｜舞台上的祕密練習（約 20 秒）
【畫面】視聽中心舞台
兩人：大家好，歡迎收看三芝報報！
同學 A：你在練習喔？
【字卡】三芝報報｜甄選開跑
第一部分｜怎麼報名？（約 40 秒）
同學 B：要怎麼報名？
E. 分鏡表
不該出現`
    const { blocks, roles } = parseScript(src)
    expect(roles).toEqual(['同學 A', '同學 B'])
    expect(blocks.map((b) => [b.kind, b.speaker, b.text])).toEqual([
      ['scene', null, '開場｜舞台上的祕密練習（約 20 秒）'],
      ['cue', null, '【畫面】視聽中心舞台'],
      ['line', '兩人', '大家好，歡迎收看三芝報報！'],
      ['line', '同學 A', '你在練習喔？'],
      ['cue', null, '【字卡】三芝報報｜甄選開跑'],
      ['scene', null, '第一部分｜怎麼報名？（約 40 秒）'],
      ['line', '同學 B', '要怎麼報名？'],
    ])
    expect(blocks[2].ensemble).toBe(true)
    expect(visibleBlocks(blocks, '同學 A').map((b) => b.kind)).toEqual(['scene', 'line', 'line', 'scene'])
    expect(blocks.some((b) => b.text.includes('不該出現') || b.text.includes('影片名稱'))).toBe(false)
  })
})
