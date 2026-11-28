// 角色声线人设智能映射 + 多阶段快感参考音选择 + 多后端台词朗读调度（本地 GPT-SoVITS v4 -> 在线女声 -> 浏览器本地无缝降级）
import type { AppSettings } from '@/lib/types'
import { getSettings } from '@/lib/storage'

export type VoicePersona = 'ara_onee' | 'sleepy_soft' | 'playful_genki' | 'shy_whisper' | 'cool_knight'
export type VoiceEmotionStage = 'pure' | 'shaken' | 'climax'

export interface VoiceProfile {
  persona: VoicePersona
  slug?: string
  label: string
  rate: number
  pitch: number
  voiceId: string
}

const VOICE_PROFILES: Record<VoicePersona, VoiceProfile> = {
  ara_onee: { persona: 'ara_onee', label: '温柔御姐', rate: 0.94, pitch: 0.96, voiceId: 'nova' },
  sleepy_soft: { persona: 'sleepy_soft', label: '慵懒低柔', rate: 0.86, pitch: 0.9, voiceId: 'shimmer' },
  playful_genki: { persona: 'playful_genki', label: '俏皮元气', rate: 1.04, pitch: 1.14, voiceId: 'alloy' },
  shy_whisper: { persona: 'shy_whisper', label: '轻细弱气', rate: 0.92, pitch: 1.08, voiceId: 'shimmer' },
  cool_knight: { persona: 'cool_knight', label: '凛然端庄', rate: 0.97, pitch: 0.95, voiceId: 'nova' },
}

const CHARACTER_VOICE_META: Record<string, { persona: VoicePersona; slug: string }> = {
  娜露梅亚: { persona: 'ara_onee', slug: 'narmaya' },
  嘉列翁: { persona: 'ara_onee', slug: 'galleon' },
  桑山千雪: { persona: 'ara_onee', slug: 'kuwayama-chiyuki' },
  三浦梓: { persona: 'ara_onee', slug: 'miura-azusa' },
  爱宕: { persona: 'ara_onee', slug: 'atago' },
  赤城: { persona: 'ara_onee', slug: 'akagi' },
  天城: { persona: 'ara_onee', slug: 'amagi' },
  光辉: { persona: 'ara_onee', slug: 'illustrious' },
  羽川莲见: { persona: 'ara_onee', slug: 'hanekawa-hasumi' },
  信浓: { persona: 'sleepy_soft', slug: 'shinano' },
  伊柯利普斯: { persona: 'sleepy_soft', slug: 'eclipse' },
  樫野: { persona: 'shy_whisper', slug: 'kashino' },
  鹭泽文香: { persona: 'shy_whisper', slug: 'sagisawa-fumika' },
  索米: { persona: 'shy_whisper', slug: 'suomi' },
  圣女塞莉娜: { persona: 'shy_whisper', slug: 'saint-selena' },
  能代: { persona: 'cool_knight', slug: 'noshiro' },
  一之濑志希: { persona: 'playful_genki', slug: 'ichinose-shiki' },
  柴郡: { persona: 'playful_genki', slug: 'cheshire' },
  新泽西: { persona: 'playful_genki', slug: 'new-jersey' },
  一之濑明日奈: { persona: 'playful_genki', slug: 'ichinose-asuna' },
  阿妮拉: { persona: 'playful_genki', slug: 'anila' },
  尤艾尔: { persona: 'playful_genki', slug: 'yuel' },
  大凤: { persona: 'playful_genki', slug: 'taihou' },
  露埃拉: { persona: 'cool_knight', slug: 'lueira' },
  贝尔法斯特: { persona: 'cool_knight', slug: 'belfast' },
  高雄: { persona: 'cool_knight', slug: 'takao' },
  卡塔莉娜: { persona: 'cool_knight', slug: 'katalina' },
  勇者艾莉西亚: { persona: 'cool_knight', slug: 'hero-alicia' },
  女骑士薇奥拉: { persona: 'cool_knight', slug: 'knight-viola' },
}

export function voiceProfileFor(characterName?: string): VoiceProfile {
  const meta = characterName ? CHARACTER_VOICE_META[characterName.trim()] : undefined
  const base = VOICE_PROFILES[meta?.persona ?? 'ara_onee']
  return meta ? { ...base, slug: meta.slug } : base
}

/** 按当前快感值映射参考音三档：矜持 (<40) / 羞耻喘息 (40..79) / 哭腔绝顶 (>=80)。 */
export function emotionStageForPleasure(pleasure = 0): VoiceEmotionStage {
  if (pleasure >= 80) return 'climax'
  if (pleasure >= 40) return 'shaken'
  return 'pure'
}

/** 清理引号与符号，保留自然停顿，避免语音引擎念出“红心”等符号名。 */
export function cleanDialogueForSpeech(raw: string): string {
  return raw
    .replace(/^[「“"']+|[」”"']+$/g, '')
    .replace(/[❤♥♡✦★☆♪♫]+/g, '，')
    .replace(/——+/g, '，')
    .replace(/(?:…|\.{2,})+/g, '，')
    .replace(/～+/g, '')
    .replace(/，{2,}/g, '，')
    .replace(/^，+|，+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractFirstDialogue(markdownText: string): string | null {
  const m = markdownText.match(/「([^」]{2,140})」|“([^”]{2,140})”/)
  if (!m) return null
  return m[0]
}

let activeAudio: HTMLAudioElement | null = null
let activeAbort: AbortController | null = null
let activeKey: string | null = null
let activeCleanup: (() => void) | null = null

export function stopActiveSpeech(): void {
  if (activeAbort) {
    activeAbort.abort()
    activeAbort = null
  }
  if (activeAudio) {
    try {
      activeAudio.pause()
      activeAudio.src = ''
    } catch {}
    activeAudio = null
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
    } catch {}
  }
  if (activeCleanup) {
    const fn = activeCleanup
    activeCleanup = null
    fn()
  }
  activeKey = null
}

function speakWithBrowserSynthesis(text: string, profile: VoiceProfile, onDone: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = 'zh-CN'
    utter.rate = profile.rate
    utter.pitch = profile.pitch
    const voices = synth.getVoices()
    const zhFemale =
      voices.find((v) => /zh[-_]?CN/i.test(v.lang) && /Xiaoxiao|Xiaoyi|Yunxi|Huihui|Yaoyao|Tingting|Meijia|Female/i.test(v.name)) ||
      voices.find((v) => /zh/i.test(v.lang))
    if (zhFemale) utter.voice = zhFemale
    utter.onend = onDone
    utter.onerror = onDone
    synth.speak(utter)
    return true
  } catch {
    return false
  }
}

export async function speakDialogueLine(
  rawQuote: string,
  characterName?: string,
  settingsArg?: AppSettings,
  onStateChange?: (playing: boolean) => void,
  pleasure = 0,
): Promise<void> {
  const cleaned = cleanDialogueForSpeech(rawQuote)
  if (!cleaned) return
  const key = `${characterName ?? ''}:${cleaned}`
  if (activeKey === key) {
    stopActiveSpeech()
    return
  }
  stopActiveSpeech()
  const settings = settingsArg ?? getSettings()
  const profile = voiceProfileFor(characterName)
  const stage = emotionStageForPleasure(pleasure)
  const mode = settings.ttsMode ?? 'sovits'
  activeKey = key
  onStateChange?.(true)

  let finished = false
  const done = () => {
    if (finished) return
    finished = true
    if (activeKey === key) activeKey = null
    activeCleanup = null
    onStateChange?.(false)
  }
  activeCleanup = () => {
    finished = true
    onStateChange?.(false)
  }

  if (mode === 'browser') {
    if (!speakWithBrowserSynthesis(cleaned, profile, done)) done()
    return
  }

  const controller = new AbortController()
  activeAbort = controller
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text: cleaned,
        mode,
        characterName,
        slug: profile.slug,
        persona: profile.persona,
        stage,
        pleasure,
        rate: profile.rate,
        pitch: profile.pitch,
        voice: settings.ttsVoice?.trim() || profile.voiceId,
        customVoice: settings.ttsVoice?.trim() || '',
        endpoint: settings.ttsEndpoint?.trim() || '',
        apiKey: settings.ttsApiKey?.trim() || '',
        voicesDir: settings.sovitsVoicesDir?.trim() || '',
      }),
    })
    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.startsWith('audio/')) {
      const blob = await res.blob()
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      activeAudio = audio
      audio.onended = () => {
        URL.revokeObjectURL(url)
        done()
      }
      audio.onerror = () => {
        URL.revokeObjectURL(url)
        if (!speakWithBrowserSynthesis(cleaned, profile, done)) done()
      }
      await audio.play()
      return
    }
  } catch {
    if (controller.signal.aborted) return
  }

  if (!speakWithBrowserSynthesis(cleaned, profile, done)) {
    done()
  }
}
