import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

const DEFAULT_SOVITS_ENDPOINT = 'http://127.0.0.1:9880/tts'
const DEFAULT_VOICES_DIR = 'F:\\GPT-SoVITS\\voices'

interface ResolvedRefAudio {
  wavPath: string
  promptText: string
  promptLang: 'zh' | 'ja' | 'en'
  source: string
}

function detectLang(text: string): 'zh' | 'ja' | 'en' {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh'
  return 'en'
}

/** 按优先级查找参考音频：<slug>/<stage>.wav -> <slug>/pure.wav -> <persona>/<stage>.wav -> <persona>/pure.wav -> default/<stage>.wav -> default/pure.wav */
function resolveSovitsReference(
  voicesDir: string,
  slug: string | undefined,
  persona: string,
  stage: 'pure' | 'shaken' | 'climax',
): ResolvedRefAudio | null {
  if (!voicesDir || !fs.existsSync(voicesDir)) return null
  const folders = [...(slug ? [slug] : []), persona, 'default']
  const stageFallbacks: ('pure' | 'shaken' | 'climax')[] =
    stage === 'climax' ? ['climax', 'shaken', 'pure'] : stage === 'shaken' ? ['shaken', 'pure'] : ['pure']

  for (const folder of folders) {
    const dir = path.join(voicesDir, folder)
    if (!fs.existsSync(dir)) continue
    let manifest: Record<string, { text?: string; lang?: 'zh' | 'ja' | 'en'; file?: string }> = {}
    const manifestPath = path.join(dir, 'manifest.json')
    if (fs.existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      } catch {}
    }
    for (const st of stageFallbacks) {
      const customFile = manifest[st]?.file ? path.join(dir, manifest[st].file!) : null
      const candidates = [
        ...(customFile ? [customFile] : []),
        path.join(dir, `${st}.wav`),
        path.join(dir, `${st}.mp3`),
        path.join(dir, `${st}.ogg`),
      ]
      const wavPath = candidates.find((p) => fs.existsSync(p))
      if (!wavPath) continue
      const txtPath = wavPath.replace(/\.[^.]+$/, '.txt')
      const promptText = (
        manifest[st]?.text ||
        (fs.existsSync(txtPath) ? fs.readFileSync(txtPath, 'utf8').trim() : '')
      ).trim()
      const promptLang = manifest[st]?.lang || (promptText ? detectLang(promptText) : 'zh')
      return { wavPath, promptText, promptLang, source: `${folder}/${st}` }
    }
  }
  return null
}

/** GET /api/tts：检测本地 GPT-SoVITS api_v2 服务在线状态与已放入的声线包数量 */
export async function GET(req: NextRequest) {
  const endpoint = (req.nextUrl.searchParams.get('endpoint') || process.env.SOVITS_API_ENDPOINT || DEFAULT_SOVITS_ENDPOINT).trim()
  const voicesDir = (req.nextUrl.searchParams.get('voicesDir') || process.env.SOVITS_VOICES_DIR || DEFAULT_VOICES_DIR).trim()
  let packs: string[] = []
  if (fs.existsSync(voicesDir)) {
    try {
      packs = fs.readdirSync(voicesDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.readdirSync(path.join(voicesDir, d.name)).some((f) => /\.(?:wav|mp3|ogg)$/i.test(f)))
        .map((d) => d.name)
    } catch {}
  }
  const baseOrigin = endpoint.replace(/\/tts\/?$/i, '')
  let online = false
  try {
    const probe = await fetch(`${baseOrigin}/docs`, { signal: AbortSignal.timeout(1500) })
    online = probe.ok
  } catch {}
  return NextResponse.json({ online, endpoint, voicesDir, packs })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 320) : ''
    if (!text) return NextResponse.json({ error: '缺少台词文本' }, { status: 400 })

    const mode: string = body?.mode || 'sovits'
    const voice: string = body?.voice || 'nova'
    const slug: string | undefined = typeof body?.slug === 'string' ? body.slug : undefined
    const persona: string = typeof body?.persona === 'string' ? body.persona : 'ara_onee'
    const stage: 'pure' | 'shaken' | 'climax' =
      body?.stage === 'climax' || body?.stage === 'shaken' ? body.stage : 'pure'
    const rate: number = typeof body?.rate === 'number' ? body.rate : 1.0

    // 1) 本地 GPT-SoVITS v4 (api_v2.py) 优先模式：按角色/声线 + 当前快感档位自动选择参考音
    if (mode === 'sovits') {
      const sovitsEndpoint = (body?.endpoint || process.env.SOVITS_API_ENDPOINT || DEFAULT_SOVITS_ENDPOINT).trim() || DEFAULT_SOVITS_ENDPOINT
      const voicesDir = (body?.voicesDir || process.env.SOVITS_VOICES_DIR || DEFAULT_VOICES_DIR).trim() || DEFAULT_VOICES_DIR
      const ref = resolveSovitsReference(voicesDir, slug, persona, stage)
      if (ref) {
        const temp = stage === 'climax' ? 0.95 : stage === 'shaken' ? 0.9 : 0.82
        const textLang = /[a-zA-Z]/.test(text) ? 'zh' : 'all_zh'
        const sovitsPayload: Record<string, unknown> = {
          text,
          text_lang: textLang,
          ref_audio_path: ref.wavPath,
          prompt_text: ref.promptText,
          prompt_lang: ref.promptLang,
          speed_factor: rate,
          temperature: temp,
          top_k: 8,
          top_p: 0.92,
          sample_steps: 32,
          text_split_method: 'cut2',
          media_type: 'wav',
          streaming_mode: false,
        }
        const upstream = await fetch(sovitsEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sovitsPayload),
          signal: AbortSignal.timeout(45_000),
        }).catch(() => null)

        if (upstream && upstream.ok && (upstream.headers.get('content-type') || '').includes('audio')) {
          const buf = await upstream.arrayBuffer()
          if (buf.byteLength > 256) {
            return new NextResponse(buf, {
              status: 200,
              headers: {
                'Content-Type': upstream.headers.get('content-type') || 'audio/wav',
                'X-Sovits-Voice': ref.source,
              },
            })
          }
        }
      }
      // 若本地 GPT-SoVITS 尚未启动或未放参考音，自动平滑回退到免配置在线女声 -> 浏览器女声
    }

    // 2) 自定义外部 TTS API（原生适配 Fish Audio S2 / SiliconFlow CosyVoice2 / OpenAI /v1/audio/speech）
    const customEndpoint: string = (body?.endpoint || process.env.TTS_API_ENDPOINT || '').trim()
    const customKey: string = (body?.apiKey || process.env.TTS_API_KEY || '').trim()
    if (mode === 'custom' && customEndpoint) {
      const isFish = /fish\.audio/i.test(customEndpoint)
      const isSilicon = /siliconflow\.(?:cn|com)/i.test(customEndpoint)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (customKey) headers.Authorization = `Bearer ${customKey}`

      const fishPrefix = stage === 'climax' ? '[gasping] [panting] ' : stage === 'shaken' ? '[sigh] [whisper] ' : ''
      const siliconPresetMap: Record<string, string> = {
        ara_onee: 'claire',
        sleepy_soft: 'anna',
        playful_genki: 'bella',
        shy_whisper: 'diana',
        cool_knight: 'claire',
      }
      const rawCustomVoice = typeof body?.customVoice === 'string' ? body.customVoice.trim() : ''
      const sfModel = rawCustomVoice.includes('/') && rawCustomVoice.includes(':')
        ? rawCustomVoice.split(':')[0]
        : 'FunAudioLLM/CosyVoice2-0.5B'
      const sfVoice = rawCustomVoice
        ? (rawCustomVoice.startsWith('speech:') || rawCustomVoice.includes(':') ? rawCustomVoice : `${sfModel}:${rawCustomVoice}`)
        : `${sfModel}:${siliconPresetMap[persona] || 'claire'}`
      const cosyPrefix = stage === 'climax' ? '[breath] ' : stage === 'shaken' ? '[sigh] ' : ''

      const payload = isFish
        ? {
            text: `${fishPrefix}${text}`,
            reference_id: rawCustomVoice || (voice !== 'nova' && voice !== 'shimmer' && voice !== 'alloy' ? voice : undefined),
            format: 'mp3',
            prosody: { speed: rate },
          }
        : isSilicon
          ? {
              model: sfModel,
              input: `${cosyPrefix}${text}`,
              voice: sfVoice,
              response_format: 'mp3',
              speed: rate,
              stream: false,
            }
          : /gpt-sovits|127\.0\.0\.1:9880|localhost:9880/i.test(customEndpoint)
            ? { text, text_lang: 'all_zh', speed_factor: rate }
            : { model: 'tts-1', input: text, voice: rawCustomVoice || voice, speed: rate, response_format: 'mp3' }

      let upstream = await fetch(customEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18_000),
      }).catch(() => null)
      // Fish Audio 免费账户未充值 API Credit 时默认模型返回 402，自动降级至免费模型 s2.1-pro-free 重试
      if (isFish && upstream && upstream.status === 402) {
        upstream = await fetch(customEndpoint, {
          method: 'POST',
          headers: { ...headers, model: 's2.1-pro-free' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(18_000),
        }).catch(() => null)
      }
      if (upstream && upstream.ok && (upstream.headers.get('content-type') || '').includes('audio')) {
        const buf = await upstream.arrayBuffer()
        if (buf.byteLength > 256) {
          return new NextResponse(buf, {
            status: 200,
            headers: { 'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg' },
          })
        }
      }
      return NextResponse.json({ fallback: true })
    }

    // 3) 免配置在线女声回退（若离线则立即返回 fallback: true 交由浏览器本地女声瞬时播报）
    const googleTtsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=zh-CN&q=${encodeURIComponent(text.slice(0, 180))}`
    const res = await fetch(googleTtsUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(3200),
    }).catch(() => null)

    if (res && res.ok && (res.headers.get('content-type') || '').includes('audio')) {
      const buf = await res.arrayBuffer()
      if (buf.byteLength > 256) {
        return new NextResponse(buf, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600' },
        })
      }
    }

    return NextResponse.json({ fallback: true })
  } catch {
    return NextResponse.json({ fallback: true })
  }
}
