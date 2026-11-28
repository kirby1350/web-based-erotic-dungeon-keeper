'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { X, Settings, Key, Bot, Palette, RefreshCw, Loader2, Download, Upload, Volume2 } from 'lucide-react'
import { AppSettings, CHAT_MODELS, ChatModelInfo, DzmmModel, IMAGE_MODELS, IMAGE_STYLES, IMAGE_TAG_PRESETS, PROSE_STYLE_LABELS, TENSORART_MODELS, ImageStyle, ImageModel, ImageTagPreset, ProseStyle, TensorArtModel, ImageProvider, TtsMode } from '@/lib/types'
import { saveSettings, exportAll, importAll } from '@/lib/storage'
import { playEssenceChime } from '@/lib/sound-fx'
import { speakDialogueLine } from '@/lib/tts-voice'
import { cn } from '@/lib/utils'

const DZMM_GROUP = 'DZMM 模型（实时获取）'
const GROK_MODELS = CHAT_MODELS.filter((m) => m.provider === 'grok')
const STATIC_DEFAULT_MODELS = CHAT_MODELS.filter((m) => m.provider === 'default')

interface SettingsPanelProps {
  settings: AppSettings
  onSettingsChange: (settings: AppSettings) => void
  onClose: () => void
  canImport?: boolean
}

export function SettingsPanel({ settings, onSettingsChange, onClose, canImport = true }: SettingsPanelProps) {
  const [local, setLocal] = useState<AppSettings>({ ...settings })
  const [activeTab, setActiveTab] = useState<'chat' | 'image' | 'audio'>('chat')
  const [dzmmModels, setDzmmModels] = useState<DzmmModel[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const [sovitsStatus, setSovitsStatus] = useState<{ online: boolean; packs: string[] } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const checkSovits = useCallback(async (ep?: string, dir?: string) => {
    try {
      const qs = new URLSearchParams()
      if (ep) qs.set('endpoint', ep)
      if (dir) qs.set('voicesDir', dir)
      const r = await fetch(`/api/tts?${qs.toString()}`)
      if (r.ok) {
        const d = await r.json()
        setSovitsStatus({ online: Boolean(d.online), packs: Array.isArray(d.packs) ? d.packs : [] })
      }
    } catch {
      setSovitsStatus({ online: false, packs: [] })
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'audio') {
      void checkSovits(local.ttsEndpoint, local.sovitsVoicesDir)
    }
  }, [activeTab, local.ttsEndpoint, local.sovitsVoicesDir, checkSovits])

  const update = (patch: Partial<AppSettings>) => {
    setLocal((prev) => ({ ...prev, ...patch }))
  }

  const handleExport = () => {
    try {
      const blob = new Blob([exportAll()], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `dungeon-save-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('export failed:', e)
      alert('导出失败：' + String(e))
    }
  }

  const handleImportFile = async (file: File) => {
    if (!canImport) return
    try {
      const text = await file.text()
      importAll(text)
      alert('导入成功，将重新载入存档。')
      window.location.reload()
    } catch (e) {
      console.error('import failed:', e)
      alert('导入失败：文件无效或格式不正确。')
    }
  }

  const fetchModels = useCallback(async () => {
    setModelsLoading(true)
    setModelsError('')
    try {
      const res = await fetch('/api/models')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || '获取失败')
      const list: DzmmModel[] = Array.isArray(data?.data) ? data.data : []
      setDzmmModels(list)
    } catch (e) {
      setModelsError(String(e instanceof Error ? e.message : e))
    } finally {
      setModelsLoading(false)
    }
  }, [])

  // Load the live DZMM model list once when the panel opens
  useEffect(() => {
    fetchModels()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // If the saved model isn't offered by the live list, fall back to the first one
  useEffect(() => {
    if (dzmmModels.length === 0) return
    const validIds = new Set([...dzmmModels.map((m) => m.id), ...GROK_MODELS.map((m) => m.value)])
    if (!validIds.has(local.chatModel)) {
      setLocal((prev) => ({ ...prev, chatModel: dzmmModels[0].id }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dzmmModels])

  // Live DZMM models (fallback to the static list if the fetch failed), plus Grok
  const chatModels: ChatModelInfo[] = [
    ...(dzmmModels.length > 0
      ? dzmmModels.map((m) => ({
          value: m.id,
          label: m.context_window ? `${m.name || m.id} · ${Math.round(m.context_window / 1000)}K` : (m.name || m.id),
          group: DZMM_GROUP,
          provider: 'default' as const,
        }))
      : STATIC_DEFAULT_MODELS),
    ...GROK_MODELS,
  ]

  const handleSave = () => {
    saveSettings(local)
    onSettingsChange(local)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Panel */}
      <div className="relative w-full max-w-sm h-full md:h-auto md:max-h-[85vh] md:max-w-lg md:rounded-xl bg-card dungeon-border flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 gold-text" />
            <span className="font-bold tracking-wider text-sm gold-text">设置</span>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center hover:bg-secondary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border">
          {[
            { key: 'chat', label: '文字聊天', icon: Bot },
            { key: 'image', label: '图片生成', icon: Palette },
            { key: 'audio', label: '语音与音效', icon: Volume2 },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key as 'chat' | 'image' | 'audio')}
              className={cn(
                'flex-1 flex items-center justify-center gap-2 py-3 text-xs transition-colors',
                activeTab === key
                  ? 'text-primary border-b-2 border-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {activeTab === 'chat' ? (
            <>
              <p className="text-xs text-muted-foreground">DZMM 令牌由服务端环境变量 DZMM_API_TOKEN 配置。</p>

              {/* Grok API Key */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5" />
                  Grok API Key
                  <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-primary/10 text-primary border border-primary/30">xAI</span>
                </label>
                <input
                  type="password"
                  value={local.grokApiKey ?? ''}
                  onChange={(e) => update({ grokApiKey: e.target.value })}
                  placeholder="选择 Grok 模型时需要此 Key"
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors"
                />
                <p className="text-xs text-muted-foreground/60 mt-1">仅在选择 Grok 系列模型时使用</p>
              </div>

              {/* Chat Model */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    对话模型
                  </label>
                  <button
                    onClick={() => fetchModels()}
                    disabled={modelsLoading}
                    title="刷新模型列表"
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary disabled:opacity-40 transition-colors"
                  >
                    {modelsLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    刷新
                  </button>
                </div>
                {modelsError && (
                  <p className="text-[10px] text-destructive-foreground/80 mb-2">
                    模型列表获取失败（已回退到内置列表）：{modelsError}
                  </p>
                )}
                <div className="space-y-3">
                  {(() => {
                    const groups: Record<string, ChatModelInfo[]> = {}
                    chatModels.forEach((m) => {
                      if (!groups[m.group]) groups[m.group] = []
                      groups[m.group].push(m)
                    })
                    return Object.entries(groups).map(([groupName, models]) => (
                      <div key={groupName}>
                        <div className="text-[10px] text-muted-foreground/50 uppercase tracking-widest mb-1.5 px-1">{groupName}</div>
                        <div className="space-y-1">
                          {models.map((m) => (
                            <button
                              key={m.value}
                              onClick={() => update({ chatModel: m.value })}
                              className={cn(
                                'w-full text-left px-3 py-2 rounded-lg border text-xs transition-all',
                                local.chatModel === m.value
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                              )}
                            >
                              <div className="flex items-center justify-between">
                                <span>{m.label}</span>
                                {local.chatModel === m.value && <span className="text-primary text-xs">✓</span>}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  })()}
                </div>
              </div>

              {/* Prose style */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5" />
                  叙事文风
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(PROSE_STYLE_LABELS) as ProseStyle[]).map((key) => (
                    <button
                      key={key}
                      onClick={() => update({ proseStyle: key })}
                      title={PROSE_STYLE_LABELS[key].hint}
                      className={cn(
                        'px-3 py-2 rounded-lg border text-xs font-semibold transition-all',
                        (local.proseStyle ?? 'standard') === key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                      )}
                    >
                      {PROSE_STYLE_LABELS[key].label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground/60 mt-1">
                  {PROSE_STYLE_LABELS[local.proseStyle ?? 'standard'].hint}
                </p>
              </div>

              {/* Cheat mode */}
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
                <span>
                  <span className="font-semibold">作弊模式</span>
                  <span className="block text-muted-foreground/70">测试用：加淫髓、升级全满、指定闯入者、直接处置、改数值</span>
                </span>
                <input type="checkbox" aria-label="作弊模式" checked={local.cheatMode === true} onChange={(e) => update({ cheatMode: e.target.checked })} className="h-4 w-4 accent-fuchsia-400" />
              </label>
            </>
          ) : activeTab === 'audio' ? (
            <>
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs">
                <span>
                  <span className="font-semibold">全局静音</span>
                  <span className="block text-muted-foreground/70">一键关闭全部环境触发音效与自动台词朗读</span>
                </span>
                <input
                  type="checkbox"
                  aria-label="全局静音"
                  checked={local.soundMuted === true}
                  onChange={(e) => update({ soundMuted: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label className="text-muted-foreground">交互与触发音效音量（{Math.round((local.sfxVolume ?? 0.45) * 100)}%）</label>
                  <button
                    type="button"
                    onClick={() => playEssenceChime({ soundMuted: false, sfxVolume: local.sfxVolume ?? 0.45 })}
                    className="text-[11px] text-primary hover:underline"
                  >
                    试听音效
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={local.sfxVolume ?? 0.45}
                  onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
                  className="w-full accent-primary"
                />
                <p className="text-[11px] text-muted-foreground/65 mt-1">采用浏览器原生 Web Audio 实时合成（锁链、心跳、淫髓魔晶共鸣），零外部音频体积。</p>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs">
                <span>
                  <span className="font-semibold">新回合自动朗读首句台词</span>
                  <span className="block text-muted-foreground/70">角色回复完成后自动播报第一句「……」引号台词（每句台词旁亦可手动点击 🔊）</span>
                </span>
                <input
                  type="checkbox"
                  aria-label="自动朗读首句台词"
                  checked={local.ttsAutoRead === true}
                  onChange={(e) => update({ ttsAutoRead: e.target.checked })}
                  className="h-4 w-4 accent-pink-400"
                />
              </label>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-muted-foreground">台词语音合成模式（TTS）</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void speakDialogueLine('「站住……再往前一步，我可不会手下留情。」', '娜露梅亚', local, undefined, 10)}
                      className="text-[10px] text-amber-200 hover:underline"
                    >
                      试听·矜持
                    </button>
                    <button
                      type="button"
                      onClick={() => void speakDialogueLine('「呜……呼吸好奇怪……请不要再看那里了……」', '娜露梅亚', local, undefined, 55)}
                      className="text-[10px] text-pink-300 hover:underline"
                    >
                      试听·喘息
                    </button>
                    <button
                      type="button"
                      onClick={() => void speakDialogueLine('「咿啊啊……不行了……脑子要坏掉了……！」', '娜露梅亚', local, undefined, 90)}
                      className="text-[10px] text-fuchsia-300 hover:underline"
                    >
                      试听·绝顶
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {([
                    { key: 'sovits', label: '本地 GPT-SoVITS v4（48kHz 无审查 · 原生中文三档声线包）', hint: '调用本机 RTX 显卡 127.0.0.1:9880 零审查推理，按角色人设与快感自动切换 pure / shaken / climax 原生中文参考音；未启动时平滑回退' },
                    { key: 'edge', label: '免配置在线女声', hint: '无需本地服务或 Key，离线自动降级浏览器本地女声' },
                    { key: 'browser', label: '纯浏览器本地女声', hint: '完全离线，调用系统内置中文女声' },
                    { key: 'custom', label: '自定义外部云端 TTS（Fish Audio / 硅基流动 CosyVoice2 / OpenAI）', hint: '开箱支持 Fish Audio S2、硅基流动 CosyVoice2（自动注入喘息标签与人设声线）或任意 OpenAI 兼容接口' },
                  ] as { key: TtsMode; label: string; hint: string }[]).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => update({ ttsMode: item.key })}
                      className={cn(
                        'w-full text-left px-3 py-2 rounded-lg border text-xs transition-all',
                        (local.ttsMode ?? 'sovits') === item.key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/50',
                      )}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{item.label}</span>
                        {(local.ttsMode ?? 'sovits') === item.key && <span>✓</span>}
                      </div>
                      <p className="text-[10px] text-muted-foreground/75 mt-0.5 font-normal">{item.hint}</p>
                    </button>
                  ))}
                </div>
              </div>

              {(local.ttsMode ?? 'sovits') === 'sovits' && (
                <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={sovitsStatus?.online ? 'text-emerald-300 font-medium' : 'text-amber-200/85'}>
                      {sovitsStatus?.online
                        ? `🟢 GPT-SoVITS 服务在线 · 已识别 ${sovitsStatus.packs.length} 组声线包（${sovitsStatus.packs.slice(0, 5).join('、') || 'default'}）`
                        : `⚪ 未检测到本地 9880 端口（双击 F:\\GPT-SoVITS\\start-dungeon-tts.bat 启动；当前自动回退在线女声）`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void checkSovits(local.ttsEndpoint, local.sovitsVoicesDir)}
                      className="text-primary hover:underline flex-shrink-0 ml-2"
                    >
                      刷新检测
                    </button>
                  </div>
                  <input
                    value={local.ttsEndpoint ?? 'http://127.0.0.1:9880/tts'}
                    onChange={(e) => update({ ttsEndpoint: e.target.value })}
                    placeholder="本地 API 地址（默认 http://127.0.0.1:9880/tts）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                  />
                  <input
                    value={local.sovitsVoicesDir ?? 'F:\\GPT-SoVITS\\voices'}
                    onChange={(e) => update({ sovitsVoicesDir: e.target.value })}
                    placeholder="参考音频根目录（默认 F:\GPT-SoVITS\voices）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              )}

              {(local.ttsMode ?? 'sovits') === 'custom' && (
                <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                  <input
                    value={local.ttsEndpoint ?? ''}
                    onChange={(e) => update({ ttsEndpoint: e.target.value })}
                    placeholder="TTS API 地址（如 https://api.fish.audio/v1/tts 或 http://127.0.0.1:9880/tts）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="password"
                      value={local.ttsApiKey ?? ''}
                      onChange={(e) => update({ ttsApiKey: e.target.value })}
                      placeholder="API Key（可选）"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                    <input
                      value={local.ttsVoice ?? ''}
                      onChange={(e) => update({ ttsVoice: e.target.value })}
                      placeholder="音色 / Reference ID（可选）"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Image Provider Toggle */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 block">图片生成服务</label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { key: 'pixai', label: 'PixAI' },
                    { key: 'tensorart', label: 'TensorArt' },
                  ] as { key: ImageProvider; label: string }[]).map(({ key, label }) => (
                    <button
                      key={key}
                      onClick={() => update({ imageProvider: key })}
                      className={cn(
                        'px-3 py-2 rounded-lg border text-xs font-semibold transition-all',
                        (local.imageProvider ?? 'pixai') === key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {(local.imageProvider ?? 'pixai') === 'pixai' ? (
                <>
                  {/* PixAI API Key */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5" />
                      PixAI API Key
                    </label>
                    <input
                      type="password"
                      value={local.pixaiApiKey}
                      onChange={(e) => update({ pixaiApiKey: e.target.value })}
                      placeholder="留空则使用环境变量中的 Key"
                      className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors"
                    />
                  </div>

                  {/* PixAI Model */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 block">PixAI 模型</label>
                    <div className="space-y-2">
                      {(Object.keys(IMAGE_MODELS) as ImageModel[]).map((key) => (
                        <button
                          key={key}
                          onClick={() => update({ imageModel: key })}
                          className={cn(
                            'w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all',
                            local.imageModel === key
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <div>{IMAGE_MODELS[key].label}</div>
                              <div className="text-muted-foreground/60 text-[10px] mt-0.5">ID: {IMAGE_MODELS[key].modelId}</div>
                            </div>
                            {local.imageModel === key && <span className="text-primary">✓</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* TensorArt API Key */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5" />
                      TensorArt API Key
                    </label>
                    <input
                      type="password"
                      value={local.tensorartApiKey ?? ''}
                      onChange={(e) => update({ tensorartApiKey: e.target.value })}
                      placeholder="留空则使用环境变量中的 Key"
                      className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors"
                    />
                  </div>

                  {/* TensorArt Model */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-2 block">TensorArt 模型</label>
                    <div className="space-y-2">
                      {(Object.keys(TENSORART_MODELS) as TensorArtModel[]).map((key) => (
                        <button
                          key={key}
                          onClick={() => update({ tensorartModel: key })}
                          className={cn(
                            'w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-all',
                            (local.tensorartModel ?? 'wai_nsfw_v16') === key
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <div>{TENSORART_MODELS[key].label}</div>
                              <div className="text-muted-foreground/60 text-[10px] mt-0.5">ID: {TENSORART_MODELS[key].modelId}</div>
                            </div>
                            {(local.tensorartModel ?? 'wai_nsfw_v16') === key && <span className="text-primary">✓</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Image Style */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    画风风格（共 {Object.keys(IMAGE_STYLES).length} 种画师预设）
                  </span>
                  <span className="text-[11px] text-primary/80 truncate max-w-[180px]">
                    {IMAGE_STYLES[local.imageStyle]?.label}
                  </span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
                  {(Object.keys(IMAGE_STYLES) as ImageStyle[]).map((key) => (
                    <button
                      key={key}
                      onClick={() => update({ imageStyle: key })}
                      title={IMAGE_STYLES[key].tags || '使用模型默认风格'}
                      className={cn(
                        'w-full text-left px-2.5 py-2 rounded-lg border text-xs transition-all',
                        local.imageStyle === key
                          ? 'border-primary bg-primary/10 text-primary font-medium'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate">{IMAGE_STYLES[key].label}</span>
                        {local.imageStyle === key && <span className="text-primary shrink-0">✓</span>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Tag Preset Group */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5" />
                  预设标签组
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(IMAGE_TAG_PRESETS) as ImageTagPreset[]).map((key) => (
                    <button
                      key={key}
                      onClick={() => update({ imageTagPreset: key })}
                      title={IMAGE_TAG_PRESETS[key].tags}
                      className={cn(
                        'px-3 py-2 rounded-lg border text-xs font-semibold transition-all',
                        (local.imageTagPreset ?? 'none') === key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-secondary text-muted-foreground hover:border-primary/50'
                      )}
                    >
                      {IMAGE_TAG_PRESETS[key].label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground/60 mt-1">附加到每次生图的额外标签组</p>
              </div>

              {/* Custom Style Tags */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5" />
                  自定义风格 Tags
                </label>
                <textarea
                  value={local.imageStyleCustom ?? ''}
                  onChange={(e) => update({ imageStyleCustom: e.target.value })}
                  placeholder="输入额外的 danbooru 风格 tags，用英文逗号分隔（会追加到所选画风之后）"
                  rows={3}
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-primary transition-colors resize-none"
                />
                <p className="text-xs text-muted-foreground/60 mt-1">
                  示例：flat color, ink, 1990s anime style
                </p>
              </div>

              {/* Cloud Sync (S3 / Cloudflare R2) */}
              <details className="rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-foreground select-none">
                  防丢归档与云端同步（Cloudflare R2 / S3）
                </summary>
                <div className="mt-2.5 space-y-2 text-muted-foreground">
                  <p className="text-[11px] leading-relaxed">
                    本地运行时，生成的插图会自动永久落盘至 <code className="text-primary">public/generated-scenes/</code>（防止生图平台临时外链过期）。如需同时备份至云端，可在下方或 <code className="text-primary">.env</code> 中配置 S3 兼容存储（如 Cloudflare R2）：
                  </p>
                  <input
                    value={local.cloudEndpoint ?? ''}
                    onChange={(e) => update({ cloudEndpoint: e.target.value })}
                    placeholder="Endpoint（如 https://<account>.r2.cloudflarestorage.com）"
                    className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={local.cloudBucket ?? ''}
                      onChange={(e) => update({ cloudBucket: e.target.value })}
                      placeholder="Bucket 桶名称"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                    <input
                      value={local.cloudPublicUrl ?? ''}
                      onChange={(e) => update({ cloudPublicUrl: e.target.value })}
                      placeholder="公开访问域名（可选）"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="password"
                      value={local.cloudAccessKey ?? ''}
                      onChange={(e) => update({ cloudAccessKey: e.target.value })}
                      placeholder="Access Key ID（留空读 .env）"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                    <input
                      type="password"
                      value={local.cloudSecretKey ?? ''}
                      onChange={(e) => update({ cloudSecretKey: e.target.value })}
                      placeholder="Secret Access Key（留空读 .env）"
                      className="w-full bg-background border border-border rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              </details>
            </>
          )}
        </div>

        {/* Save + backup */}
        <div className="p-4 border-t border-border space-y-2">
          <p className="text-xs text-muted-foreground">导出存档不包含 API Key；导入时保留本机已配置的密钥。</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={handleExport}
              className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-secondary text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              导出存档
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={!canImport}
              title={!canImport ? '先完成或放弃当前回合，再导入存档' : undefined}
              className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-secondary text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all"
            >
              <Upload className="w-3.5 h-3.5" />
              导入存档
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleImportFile(file)
                e.target.value = ''
              }}
            />
          </div>
          <button
            onClick={handleSave}
            className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-bold tracking-wider glow-btn"
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  )
}
