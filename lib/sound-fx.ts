// 浏览器原生 Web Audio API 程序化音效合成引擎（零外部音频资源体积，SSR 安全）
import type { AppSettings } from '@/lib/types'
import { getSettings } from '@/lib/storage'

let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor()
    } catch {
      return null
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {})
  }
  return sharedCtx
}

function effectiveVolume(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): number {
  const s = settings ?? getSettings()
  if (s.soundMuted) return 0
  const v = typeof s.sfxVolume === 'number' && Number.isFinite(s.sfxVolume) ? s.sfxVolume : 0.45
  return Math.max(0, Math.min(1, v))
}

/** 机关/锁链触发声：撞入陷阱、拘束加深或震碎衣甲时的金属锁扣低鸣 */
export function playChainLatch(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    // Metallic click harmonic
    for (const [freq, delay] of [[920, 0], [680, 0.055]] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now + delay)
      osc.frequency.exponentialRampToValueAtTime(140, now + delay + 0.14)
      gain.gain.setValueAtTime(0.18 * vol, now + delay)
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + delay)
      osc.stop(now + delay + 0.17)
    }
  } catch {}
}

/** 魅惑心跳脉冲：快感突破 80 或发动「淫纹共鸣引爆」时的双拍低频心跳声 */
export function playHeartPulse(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const [startFreq, endFreq, offset, amp] of [
      [74, 38, 0, 0.28],
      [64, 34, 0.17, 0.22],
    ] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(startFreq, now + offset)
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + offset + 0.16)
      gain.gain.setValueAtTime(0.001, now + offset)
      gain.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + offset)
      osc.stop(now + offset + 0.24)
    }
  } catch {}
}

/** 淫髓入账 / 改造升级晶音：收获淫髓、建造特殊房间或魔物进化时的清脆魔晶共鸣 */
export function playEssenceChime(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    const notes = [587.33, 880, 1174.66] // D5 - A5 - D6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.055
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(0.13 * vol, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.36)
    })
  } catch {}
}

/** 绝顶瞬态共鸣：快感跨过 95 时的柔光高潮震颤声 */
export function playClimaxBurst(settings?: Pick<AppSettings, 'soundMuted' | 'sfxVolume'>): void {
  playHeartPulse(settings)
  const vol = effectiveVolume(settings)
  if (vol <= 0) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const freq of [523.25, 659.25, 783.99]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now)
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.42)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.04)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.47)
    }
  } catch {}
}
