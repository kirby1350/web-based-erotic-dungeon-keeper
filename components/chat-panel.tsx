'use client'

import { ReplyMarkdown } from '@/components/reply-markdown'
import { StatePortrait } from '@/components/state-portrait'
import { useState, useRef, useEffect, type MutableRefObject } from 'react'
import { Send, Loader2, BookOpen, Square, RotateCcw, RefreshCw, Wrench, Zap, Sparkles, ShieldAlert, Unlock, HeartCrack, Crown, ChevronDown, ChevronUp } from 'lucide-react'
import { Character, AppSettings, StatusEffect, Encounter, EXPLORE_GAIN, ENCOUNTER_CLEAR_GAIN, getFloorTheme } from '@/lib/types'
import { statusForTrap, type ProgramTurnResult } from '@/lib/adventure-context'
import { getKeep, saveKeep } from '@/lib/storage'
import { isCharacterEngaged, keeperPromptContext, recordSprung, rollPlacedDefense, roomModOnFloor, sceneChrome } from '@/lib/keeper'
import { KEEPER_POWER_LIST, buildKeeperPowerCommand, canCastKeeperPower, spendKeeperPower, type KeeperPowerId } from '@/lib/keeper-powers'
import { playChainLatch, playEssenceChime, playHeartPulse } from '@/lib/sound-fx'
import { buildOpeningUserPrompt, startScreenCopy } from '@/lib/prompts'
import { cn } from '@/lib/utils'
import { cleanContent } from '@/lib/chat-protocol'
import { MEMORY_CATEGORIES } from '@/lib/adventure-memory'
import { useAdventureSession } from '@/hooks/use-adventure-session'
import { InterrogationGenerator } from '@/components/trap-generator'
import { StatusPicker } from '@/components/status-picker'

function dispelChance(character: Character): number {
  const arousal = ((character.pleasure ?? 0) + (character.desire ?? 0)) / 2
  return Math.max(15, Math.min(90, Math.round(85 - arousal * 0.6 - (character.encounter ? 10 : 0))))
}

interface ChatPanelProps {
  character: Character
  settings: AppSettings
  onRequestImage: (scene: string) => void
  onCharacterUpdate: (updates: Partial<Character>) => void
  onTurnCommit: (character: Character) => void
  onBusyChange: (busy: boolean) => void
  exploreActionsRef?: MutableRefObject<{ explore: () => void; advanceFloor: () => void }>
}

export function ChatPanel({ character, settings, onRequestImage, onCharacterUpdate, onTurnCommit, onBusyChange, exploreActionsRef }: ChatPanelProps) {
  const { messages, summary, memory, summarising, loading, loadingStage, started, latestOptions, statsError, setStatsError,
    pending, canRewind, beginTurn, retryPending, discardPending, undoLastTurn, rerollLastTurn, stop } = useAdventureSession({ character, settings, onRequestImage, onTurnCommit, onBusyChange })
  const [input, setInput] = useState('')
  const [showToolMenu, setShowToolMenu] = useState(false)
  const [showPowers, setShowPowers] = useState(false)
  const [showInterrogation, setShowInterrogation] = useState(false)
  const keepNow = getKeep()
  const chrome = sceneChrome(keeperPromptContext(keepNow), character.floor ?? 1, isCharacterEngaged(character))
  const [showStatusPicker, setShowStatusPicker] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pendingResultRef = useRef<ProgramTurnResult | null>(null)
  const sendMessage = (text: string, isStart = false, powerId?: KeeperPowerId) => {
    if (loading || summarising || pending) return
    const result = pendingResultRef.current
    pendingResultRef.current = null
    beginTurn(isStart ? buildOpeningUserPrompt(character.name, keeperPromptContext(getKeep())) : text, result, powerId)
    setInput('')
  }
  const castPower = (powerId: KeeperPowerId) => {
    if (loading || summarising || pending) return
    const latestKeep = getKeep()
    const spent = spendKeeperPower(latestKeep, powerId, character)
    if (!spent) return
    saveKeep(spent)
    if (powerId === 'crest_detonate') playHeartPulse(settings)
    else if (powerId === 'armor_shatter') playChainLatch(settings)
    else playEssenceChime(settings)
    const cmd = buildKeeperPowerCommand(powerId, character, input)
    sendMessage(cmd, false, powerId)
  }
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages])

  useEffect(() => {
    if (!showToolMenu) return
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('[data-tool-menu]')) setShowToolMenu(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [showToolMenu])

  const startAdventure = async () => {
    await sendMessage('开始冒险', true)
  }

  // Escape button — each attempt lowers restraint by one. Reaching 0 ends the encounter.
  // The outcome is forced into STATS, so pleasure and desire cannot block the escape.
  const attemptEscape = () => {
    if (loading || summarising || pending || !character.encounter) return
    const enc = character.encounter
    const nursery = roomModOnFloor(getKeep(), character.floor ?? 1)?.id === 'tentacle_nursery'
    const clearGain = nursery ? Math.floor(ENCOUNTER_CLEAR_GAIN / 2) : ENCOUNTER_CLEAR_GAIN
    const newRestraint = enc.restraint - 1
    if (newRestraint <= 0) {
      pendingResultRef.current = { kind: 'escape', encounter: null, explorationProgress: Math.min(100, (character.explorationProgress ?? 0) + clearGain) }
      sendMessage(`城主让「${enc.name}」松开，${character.name}从这场遭遇里脱出来。`)
    } else {
      const weakened: Encounter = { ...enc, restraint: newRestraint }
      pendingResultRef.current = { kind: 'escape', encounter: weakened, explorationProgress: character.explorationProgress ?? 0 }
      sendMessage(`城主把「${enc.name}」的束缚放松一档，看${character.name}能挣到哪一步。`)
    }
  }

  // Surrender button — let the encounter ruin and discard her, then it ends.
  const acceptBroken = () => {
    if (loading || summarising || pending || !character.encounter) return
    sendMessage(`城主下令把${character.name}在「${character.encounter.name}」里玩到崩坏，然后丢在一旁。写这个过程，结束后让她脱离当前遭遇。`)
  }

  // Explore the current floor: a real DM turn narrating exploration (+ possible new
  // encounter), while advancing this floor's exploration progress toward 100%.
  const explore = () => {
    if (loading || summarising || pending || character.encounter) return
    const cur = character.explorationProgress ?? 0
    if (cur >= 100) return
    const keep = getKeep()
    const rolled = rollPlacedDefense(keep, character.floor ?? 1)
    const encounter = rolled?.encounter ?? null
    const statusEffect = rolled ? (rolled.statuses[0] ?? statusForTrap(encounter)) : null
    if (rolled) saveKeep(recordSprung(keep, rolled.encounter, character.name, character.floor ?? 1, keep.activeId))
    pendingResultRef.current = { kind: 'explore', explorationProgress: Math.min(100, cur + EXPLORE_GAIN), encounter, statusEffect, extraStatus: rolled?.statuses[1] ?? null }
    const theme = getFloorTheme(character.floorThemes, character.floor ?? 1)
    sendMessage(encounter
      ? `城主把${character.name}往「${theme.name}」更里面赶了一步。她撞上了「${encounter.name}」${statusEffect ? `，并陷入「${statusEffect.title}」。` : '。'}`
      : `城主把${character.name}往「${theme.name}」更里面赶了一步。这一步没有撞上已启用的布置。`)
  }

  // Descend to the next floor — only enabled once exploration hits 100% and no active
  // encounter. Floor progression is client-authoritative; the DM just narrates arrival.
  const advanceFloor = () => {
    if (loading || summarising || pending || character.encounter) return
    const curFloor = character.floor ?? 1
    if ((character.explorationProgress ?? 0) < 100 || curFloor >= getKeep().progress.depth) return
    const next = curFloor + 1
    const theme = getFloorTheme(character.floorThemes, next)
    pendingResultRef.current = { kind: 'advance', floor: next }
    sendMessage(`城主把${character.name}送进第 ${next} 层「${theme.name}」。`)
  }

  // expose explore/advance to the sibling ExploreControls (left nav on desktop, status row on mobile)
  useEffect(() => {
    if (exploreActionsRef) exploreActionsRef.current = { explore, advanceFloor }
  })

  // Dispel a status effect — client rolls the success chance (see dispelChance), then the
  // outcome is forced into the STATS parse via the turn result so the DM can neither ignore
  // a success nor drop a failed status. The DM only narrates the result.
  const attemptDispel = (effect: StatusEffect) => {
    if (loading || summarising || pending) return
    const chance = dispelChance(character)
    const success = Math.random() * 100 < chance
    if (success) {
      pendingResultRef.current = { kind: 'dispel', removed: true, effect }
      sendMessage(`城主试着解除${character.name}身上的「${effect.title}」。`)
    } else {
      pendingResultRef.current = { kind: 'dispel', removed: false, effect }
      sendMessage(`城主试着解除${character.name}身上的「${effect.title}」。`)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (input.trim()) sendMessage(input.trim())
    }
  }

  if (!started) {
    const arrival = startScreenCopy(keeperPromptContext(getKeep()))
    return (
      <div className="h-full flex flex-col items-center justify-center gap-6 p-8">
        <div className="text-center space-y-3">
          <p className="gold-text text-xl font-bold tracking-wider">{arrival.title}</p>
          <p className="text-muted-foreground text-sm leading-relaxed max-w-xs">
            {arrival.lines.map((line) => <span key={line}>{line}<br /></span>)}
          </p>
        </div>
        <button
          onClick={startAdventure}
          className={cn(
            'px-8 py-3 rounded-lg font-bold tracking-widest text-sm',
            chrome.mode === 'train' ? 'bg-rose-700 text-white hover:bg-rose-600' : 'bg-primary text-primary-foreground glow-btn',
          )}
        >
          {chrome.start}
        </button>
        {statsError && <p className="text-sm text-yellow-400" role="alert">{statsError}</p>}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <div className={cn('px-4 py-1.5 text-[11px] border-b', chrome.mode === 'train' ? 'border-rose-500/25 text-rose-200/85 bg-rose-950/40' : 'border-amber-500/20 text-amber-200/85 bg-amber-950/25')}>
        {chrome.tab} · {chrome.placeLabel} · {chrome.placeDetail}
      </div>
      {/* Interrogation generator. Corridor traps stay in the workshop. */}
      {showInterrogation && (
        <InterrogationGenerator
          character={character}
          settings={settings}
          place={chrome.mode === 'train' ? chrome.placeLabel : `地下城第 ${character.floor ?? 1} 层`}
          keep={getKeep()}
          memory={memory}
          recentMessages={messages}
          onConfirm={(text) => {
            setShowInterrogation(false)
            setInput(text)
            textareaRef.current?.focus()
          }}
          onExecute={(text) => {
            setShowInterrogation(false)
            sendMessage(text)
          }}
          onClose={() => setShowInterrogation(false)}
        />
      )}
      {/* Status Effect Picker Modal */}
      {showStatusPicker && (
        <StatusPicker
          character={character}
          onApply={(effects) => {
            if (loading || summarising || pending) return
            onCharacterUpdate({ statusEffects: effects })
            setShowStatusPicker(false)
          }}
          onClose={() => setShowStatusPicker(false)}
        />
      )}
      {/* Current encounter banner (locked into a trap/monster) */}
      {character.encounter && (
        <div className="px-4 py-2.5 border-b border-rose-500/40 bg-gradient-to-r from-rose-950/60 to-purple-950/40">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 flex-shrink-0 text-rose-400 animate-pulse" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] uppercase tracking-widest text-rose-400/70">
                  {character.encounter.kind === 'monster' ? '魔物缠缚中' : '机关拘束中'}
                </span>
                <span className="text-sm font-bold text-rose-200">{character.encounter.name}</span>
                <span className="text-[10px] text-rose-300/80 bg-rose-500/15 px-1.5 py-0.5 rounded-full">
                  束缚 Lv{character.encounter.restraint}
                </span>
              </div>
              {character.encounter.summary && (
                <p className="text-[11px] text-rose-100/70 leading-snug mt-0.5 truncate">
                  {character.encounter.summary}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={attemptEscape}
                disabled={loading || summarising || !!pending}
                title="把束缚放松一档，欣赏她徒劳挣扎或寸止空虚的反应"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 text-rose-200 text-xs font-bold hover:bg-rose-500/25 hover:border-rose-300 transition-all disabled:opacity-40"
              >
                <Unlock className="w-3.5 h-3.5" />
                松一档看她挣
              </button>
              <button
                onClick={acceptBroken}
                disabled={loading || summarising || !!pending}
                title="下令装置全力运转把她榨到崩坏脱力，随后解除当前遭遇"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-purple-400/40 bg-purple-500/15 text-purple-200 text-xs font-bold hover:bg-purple-500/25 hover:border-purple-300 transition-all disabled:opacity-40"
              >
                <HeartCrack className="w-3.5 h-3.5" />
                榨到崩坏
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active status effects — click a chip to attempt dispelling it in-fiction */}
      {character.statusEffects && character.statusEffects.length > 0 && (
        <div className="px-4 py-2 border-b border-yellow-500/20 bg-yellow-500/5 flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] tracking-widest text-yellow-400/60 mr-0.5">附着状态 · 点击可尝试驱散（成功率 {dispelChance(character)}%）</span>
          {character.statusEffects.map((e) => (
            <button
              key={e.id}
              onClick={() => attemptDispel(e)}
              disabled={loading || summarising || !!pending}
              title={`尝试解除：${e.description || e.title}`}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-yellow-500/30 bg-yellow-500/10 text-yellow-200 text-[11px] hover:bg-yellow-500/20 hover:border-yellow-400/50 disabled:opacity-40 transition-all"
            >
              {e.title}
              <Unlock className="w-2.5 h-2.5 opacity-60" />
            </button>
          ))}
        </div>
      )}

      {pending && (
        <div className="px-4 py-3 border-b border-amber-500/30 bg-amber-500/10 text-xs space-y-2" role="status">
          <p className="flex items-center gap-1.5">
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300 flex-shrink-0" />}
            <span>
              {loading
                ? loadingStage === 'polishing'
                  ? '正在润色细节描写（自动收束篇幅与句式）…'
                  : loadingStage === 'repairing'
                    ? '正文已完成，正在同步身体与状态数据…'
                    : '正在推演本回合剧情，身体与数值将在结算后同步更新…'
                : '上一回合尚未完成结算，刷新页面后仍可继续。'}
            </span>
          </p>
          {!loading && <div className="flex gap-3">
            <button onClick={retryPending} className="text-primary underline">{pending.phase === 'ready' ? '重试保存' : pending.phase === 'repair' ? '重试状态修复' : '继续生成'}</button>
            <button onClick={discardPending} className="text-muted-foreground underline">放弃本回合</button>
          </div>}
        </div>
      )}
      {memory.entries.length > 0 && (
        <details className="px-4 py-2 border-b border-border text-xs max-h-52 overflow-y-auto">
          <summary className="cursor-pointer text-primary">地下城记忆 · {memory.entries.filter((entry) => entry.status === 'active').length} 条进行中</summary>
          <ul className="mt-2 space-y-2">
            {memory.entries.map((entry) => <li key={entry.id}>
              <p>{MEMORY_CATEGORIES[entry.category]} · {entry.status === 'resolved' ? '已解决' : '进行中'}：{entry.text}</p>
              <details className="text-muted-foreground mt-1"><summary className="cursor-pointer">查看依据</summary>
                <p>{entry.evidence}</p><p className="break-all">来源回合：{entry.sourceTurnIds.join('、')}</p>
              </details>
            </li>)}
          </ul>
        </details>
      )}
      {/* Summary indicator */}
      {(summary || summarising) && (
        <div className="px-4 py-2 border-b border-border flex items-center gap-2 text-xs text-muted-foreground bg-secondary/30">
          <BookOpen className="w-3.5 h-3.5 flex-shrink-0 text-primary/60" />
          {summarising ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" />
              正在归纳故事摘要…
              <button type="button" onClick={stop} className="ml-2 underline hover:text-foreground">跳过摘要</button>
            </span>
          ) : (
            <span className="truncate">故事摘要已生成（{messages.length} 条近期对话保留中）</span>
          )}
        </div>
      )}

      {/* Stats parse warning */}
      {statsError && (
        <div className="px-4 py-2 border-b border-yellow-500/30 flex items-center justify-between gap-2 text-xs text-yellow-400 bg-yellow-500/10">
          <span className="flex items-center gap-1.5">
            <Square className="w-3 h-3 flex-shrink-0" />
            {statsError}
          </span>
          <button
            onClick={() => setStatsError('')}
            className="text-yellow-400/70 hover:text-yellow-300 px-1"
            title="忽略"
          >
            ✕
          </button>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={cn(
              'rounded-lg p-3 text-sm leading-relaxed',
              msg.role === 'user' ? 'message-user ml-8' : 'message-ai mr-4'
            )}
          >
            {msg.role === 'user' ? (
              <div>
                <span className="text-xs gold-text mb-1 block tracking-wider">城主</span>
                <p className="text-foreground">{msg.content}</p>
              </div>
            ) : (
              <div>
                <span className="text-xs text-muted-foreground mb-1.5 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center flex-shrink-0 overflow-hidden">
                    <StatePortrait character={character} variant="avatar" className="w-full h-full text-xs" />
                  </span>
                  <span className="font-semibold text-foreground/90">{character.name}</span>{msg.guard?.retried && (
                  <span className="ml-2 text-[10px] text-muted-foreground/60 tracking-normal" data-testid="guard-retried"
                    title={`第一版没过检查，已自动重写一次：${msg.guard.first.join('；')}${msg.guard.failures.length ? `\n保留较好的一版，仍有：${msg.guard.failures.join('；')}` : ''}`}>· 已自动重写</span>
                )}</span>
                <ReplyMarkdown text={cleanContent(msg.content)} characterName={character.name} pleasure={character.pleasure} settings={settings} />
                {i === messages.length - 1 && canRewind && !loading && !summarising && !pending && (
                  <div className="mt-2.5 pt-2 border-t border-border/50 flex items-center gap-3 text-[11px] text-muted-foreground">
                    <button
                      type="button"
                      data-testid="reroll-turn"
                      onClick={() => rerollLastTurn()}
                      title="丢弃本轮回复，按同一道命令重新推演一次"
                      className="inline-flex items-center gap-1 hover:text-primary transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />重写本轮
                    </button>
                    <button
                      type="button"
                      data-testid="undo-turn"
                      onClick={() => {
                        const wasFollowUp = messages.length > 2
                        const prev = undoLastTurn()
                        if (prev && wasFollowUp) {
                          setInput(prev)
                          textareaRef.current?.focus()
                        }
                      }}
                      title="回退到上一轮结算前的身体与数值状态，并把刚才的命令填回输入框"
                      className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />撤回重选
                    </button>
                  </div>
                )}
                {loading && i === messages.length - 1 && msg.content === '' && (
                  <div className="flex gap-1 mt-2">
                    <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:300ms]" />
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Action options */}
      {latestOptions.length > 0 && !loading && (
        <div className="px-3 pb-2 grid grid-cols-2 gap-2">
          {latestOptions.map((opt, i) => {
            const colors = [
              'border-blue-500/40 text-blue-200 hover:bg-blue-500/10',
              'border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/10',
              'border-pink-500/40 text-pink-200 hover:bg-pink-500/10',
              'border-red-500/40 text-red-200 hover:bg-red-500/10',
            ]
            const labels = chrome.optionLabels
            const cmdText = `${i + 1}. ${opt}`
            return (
              <div key={i} className="relative group">
                <button
                  type="button"
                  onClick={() => {
                    setInput(cmdText)
                    textareaRef.current?.focus()
                  }}
                  onDoubleClick={() => sendMessage(cmdText)}
                  title="单击填入输入框微调；双击或点右上角闪电直接下达命令"
                  className={cn(
                    'w-full h-full text-left pl-3 pr-9 py-2 rounded-lg border text-xs leading-snug transition-colors',
                    colors[i] ?? 'border-border text-muted-foreground hover:bg-secondary'
                  )}
                >
                  <span className="block text-[10px] opacity-65 mb-0.5 tracking-wider">{labels[i]}</span>
                  {opt}
                </button>
                <button
                  type="button"
                  disabled={summarising || !!pending}
                  onClick={() => sendMessage(cmdText)}
                  title={`直接下令：${opt}`}
                  aria-label={`直接执行选项${i + 1}`}
                  className="absolute top-1.5 right-1.5 rounded-md border border-white/15 bg-black/45 px-1.5 py-1 text-[10px] text-amber-300 opacity-75 hover:opacity-100 hover:border-amber-400/60 hover:bg-amber-500/20 transition-all disabled:opacity-30"
                >
                  <Zap className="w-3 h-3" />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Input + Collapsible Keeper Active Powers */}
      <div className="p-3 border-t border-border space-y-2">
        <div data-testid="keeper-powers-bar" className="rounded-lg border border-amber-500/25 bg-amber-950/15 px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setShowPowers((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] text-amber-200/90 hover:text-amber-100"
            aria-expanded={showPowers}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold tracking-wider">
              <Crown className="w-3.5 h-3.5 text-primary" />
              城主权能
              <span className="text-[10px] font-normal text-muted-foreground">（库存 {keepNow.progress.essence} 淫髓 · 瞬发控场）</span>
            </span>
            {showPowers ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
          {showPowers && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {KEEPER_POWER_LIST.map((pw) => {
                const gate = canCastKeeperPower(pw.id, keepNow, character)
                const disabled = loading || summarising || !!pending || !gate.ok
                return (
                  <button
                    key={pw.id}
                    type="button"
                    data-testid={`keeper-power-${pw.id}`}
                    disabled={disabled}
                    onClick={() => castPower(pw.id)}
                    title={gate.ok ? `${pw.description}（若下方输入框已写补充指令会一并附带）` : `${pw.description}\n不可释放：${gate.reason}`}
                    className={cn(
                      'rounded-md border px-2 py-1 text-left text-[11px] transition-all',
                      gate.ok
                        ? 'border-amber-400/50 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20 hover:border-amber-300'
                        : 'border-border bg-secondary/40 text-muted-foreground opacity-55 cursor-not-allowed',
                    )}
                  >
                    <span className="font-bold">{pw.name}</span>
                    <span className="ml-1 text-[10px] text-primary">-{pw.cost}髓</span>
                    <span className="block text-[9px] text-muted-foreground leading-tight">{pw.short}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="flex gap-2 items-end">
          {/* Tool button */}
          <div className="relative flex-shrink-0" data-tool-menu>
            <button
              onClick={() => setShowToolMenu((v) => !v)}
              title="工具"
              disabled={loading || summarising || !!pending}
              className={cn(
                'p-2.5 rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground hover:border-primary/50 disabled:opacity-40 transition-all',
                showToolMenu && 'border-primary/60 text-primary bg-primary/10'
              )}
            >
              <Wrench className="w-4 h-4" />
            </button>
            {showToolMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-44 bg-card border border-border rounded-lg shadow-lg overflow-hidden z-10">
                <button
                  onClick={() => {
                    setShowToolMenu(false)
                    setShowInterrogation(true)
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left hover:bg-secondary transition-colors"
                >
                  <Zap className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                  <span>{chrome.toolLabel}</span>
                </button>
                <button
                  onClick={() => {
                    setShowToolMenu(false)
                    setShowStatusPicker(true)
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left hover:bg-secondary transition-colors border-t border-border"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                  <span>异常状态管理</span>
                </button>
              </div>
            )}
          </div>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={chrome.placeholder}
            rows={2}
            disabled={loading || summarising || !!pending}
            className="flex-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary transition-colors resize-none disabled:opacity-50"
          />
          <div className="flex flex-col gap-1.5 flex-shrink-0">
            {loading ? (
              <button
                onClick={stop}
                title="停止生成"
                className="p-2.5 rounded-lg bg-red-600/80 text-white hover:bg-red-600 transition-all"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={() => input.trim() && sendMessage(input.trim())}
                disabled={summarising || !!pending || !input.trim()}
                className="p-2.5 rounded-lg bg-primary text-primary-foreground glow-btn disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
            {!loading && pending && (
              <button
                onClick={retryPending}
                disabled={summarising}
                title="继续待完成回合"
                className="p-2.5 rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground hover:border-primary/50 disabled:opacity-40 transition-all"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground mt-1 px-1">按 Enter 发送，Shift+Enter 换行</p>
      </div>
    </div>
  )
}
