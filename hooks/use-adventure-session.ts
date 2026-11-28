'use client'

export const CHAT_TIMEOUT_MS = 180_000

import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppSettings, Character, GameSession } from '@/lib/types'
import { getKeep, getSession, saveGame, saveKeep } from '@/lib/storage'
import { chatStream } from '@/lib/dzmm'
import { buildStateRepairPrompt, buildSystemPrompt, dialogueTurnHint, withQualityPrefix } from '@/lib/prompts'
import { advancePhase, grantEssence, hydrateCharacterPreset, keeperPresence, keeperPromptContext, sceneChrome, settleFloorEnvironment, tickCollectionPassive, turnEssence } from '@/lib/keeper'
import { refundKeeperPower, settleKeeperPower, type KeeperPowerId } from '@/lib/keeper-powers'
import { playChainLatch, playClimaxBurst, playEssenceChime, playHeartPulse } from '@/lib/sound-fx'
import { extractFirstDialogue, speakDialogueLine } from '@/lib/tts-voice'
import { buildProgramResultContext, buildTurnContext, resolveTurnCharacter, type ProgramTurnResult } from '@/lib/adventure-context'
import { buildMemoryInput, emptyMemory, mergeMemoryResponse, MEMORY_SUMMARY_PROMPT } from '@/lib/adventure-memory'
import { newlyUnlockedDevTraits } from '@/lib/body-development'
import { compactHistoryMessages, inspectReply, stripPlanLeak, parseOptions, replaceStateMetadata, salvageStateMetadata } from '@/lib/chat-protocol'
import { checkReply, guardDisabled, pickBetter, retryNote, withRetryNote } from '@/lib/prose-guard'
import { partyPromptBlock, together } from '@/lib/party'
import { denseLength, denseBankOpts, denseStyleBlock, denseTurnNote, isNonContactTurn, isWithdrawTurn, rememberBankWords, repeatNote } from '@/lib/prose-bank'
import { applyTermCommands, backfillCorruptionFromTurns, dkShortTermsLine, dkTerms, tickTerms } from '@/lib/terms-dk'
import { termsChange } from '@/lib/terms'
import { toast } from 'sonner'
import { completeTurn, pendingMessages, PROMPT_VERSION, type PendingTurn } from '@/lib/turn-engine'

interface SessionOptions {
  character: Character
  settings: AppSettings
  onTurnCommit: (character: Character) => void
  onRequestImage: (scene: string) => void
  onBusyChange: (busy: boolean) => void
}

export function useAdventureSession({ character, settings, onTurnCommit, onRequestImage, onBusyChange }: SessionOptions) {
  const [session, setSession] = useState<GameSession>(() => getSession() ?? { messages: [], summary: '', memory: emptyMemory() })
  const sessionRef = useRef(session)
  const characterRef = useRef(character)
  characterRef.current = character
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadingStage, setLoadingStage] = useState<'generating' | 'polishing' | 'repairing' | null>(null)
  const [summarising, setSummarising] = useState(false)
  const [statsError, setStatsError] = useState('')
  const runningRef = useRef(false)
  const summaryRunningRef = useRef(false)
  const summaryAttemptRef = useRef('')
  const abortRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const publish = useCallback((next: GameSession) => {
    saveGame(characterRef.current, next)
    sessionRef.current = next
    if (mountedRef.current) setSession(next)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false; abortRef.current?.abort() }
  }, [])
  useEffect(() => { onBusyChange(loading || summarising || !!session.pendingTurn) }, [loading, summarising, session.pendingTurn, onBusyChange])

  const runTurn = useCallback(async (pending: PendingTurn) => {
    if (runningRef.current || summaryRunningRef.current) return
    runningRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    let turnTimedOut = false
    const turnTimer = setTimeout(() => { turnTimedOut = true; controller.abort() }, CHAT_TIMEOUT_MS)
    setLoading(true)
    setLoadingStage(pending.phase === 'repair' ? 'repairing' : 'generating')
    setStatsError('')
    let content = pending.phase === 'generating' ? '' : pending.draft
    let currentPending = pending
    let committed = false
    setDraft(content)
    const checkpoint = (phase: PendingTurn['phase'], value: string, repaired = currentPending.repaired) => {
      currentPending = { ...currentPending, phase, draft: value, repaired,
        originalReply: phase === 'generating' ? value : currentPending.originalReply ?? value }
      if (sessionRef.current.pendingTurn?.id !== pending.id) throw new Error('待完成回合已改变')
      publish({ ...sessionRef.current, pendingTurn: currentPending })
    }
    const assertActive = () => { if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError') }
    try {
      if (pending.phase === 'generating') {
        const savedDraft = pending.draft.trim()
        if (savedDraft && !inspectReply(pending.draft, resolveTurnCharacter(pending.before, pending.result), pending.result).errors.length) {
          content = pending.draft
        } else {
          await chatStream({ messages: pending.requestMessages, model: pending.model, grokApiKey: settings.grokApiKey, signal: controller.signal }, (delta) => {
            if (controller.signal.aborted) return
            content += delta
            if (mountedRef.current) setDraft(content)
          })
          assertActive()
          content = stripPlanLeak(content)
          checkpoint('generating', content)
        }
      }
      const current = resolveTurnCharacter(pending.before, pending.result)
      const guard = currentPending.guard
      if (guard && !guard.guarded && !guardDisabled()) {
        const spec = { dense: guard.dense, stepIndex: guard.stepIndex }
        const first = checkReply(content, spec)
        let next = { ...guard, guarded: true, retried: false, first: first.failures, failures: first.failures, firstClear: first.clear, clear: first.clear, extraMs: 0 }
        if (first.clear.length) {
          const started = Date.now()
          let retry = ''
          if (mountedRef.current) setLoadingStage('polishing')
          setDraft('')
          await chatStream({ messages: withRetryNote(pending.requestMessages, retryNote(first, spec)), model: pending.model, grokApiKey: settings.grokApiKey, signal: controller.signal }, (delta) => {
            if (controller.signal.aborted) return
            retry += delta
            if (mountedRef.current) setDraft(retry)
          })
          assertActive()
          retry = stripPlanLeak(retry)
          const second = checkReply(retry, spec)
          const usable = (text: string) => !inspectReply(text, current, pending.result).errors.length
          const kept = pickBetter({ text: content, check: first, usable: usable(content) }, { text: retry, check: second, usable: usable(retry) })
          content = kept.text
          next = { ...next, retried: true, failures: kept.check.failures, clear: kept.check.clear, extraMs: Date.now() - started }
        }
        currentPending = { ...currentPending, guard: next }
        checkpoint('generating', content)
      }
      let inspection = inspectReply(content, current, pending.result)
      if (inspection.errors.length) throw new Error(inspection.errors.join('；'))
      let repaired = !!pending.repaired || pending.phase === 'repair'
      if (inspection.metadataErrors.length) {
        checkpoint('repair', content)
        if (mountedRef.current) setLoadingStage('repairing')
        const prior = content
        let metadata = ''
        await chatStream({ model: pending.model, grokApiKey: settings.grokApiKey, signal: controller.signal, conversationId: crypto.randomUUID(), messages: [
          { role: 'system', content: [buildStateRepairPrompt(inspection.metadataErrors), buildTurnContext(current), buildProgramResultContext(pending.result)].join('\n\n') },
          { role: 'user', content: JSON.stringify({ narrative: inspection.narrative, errors: inspection.metadataErrors }) },
        ] }, (delta) => { if (!controller.signal.aborted) metadata += delta })
        assertActive()
        content = replaceStateMetadata(prior, metadata)
        inspection = inspectReply(content, current, pending.result)
        repaired = true
        if (inspection.metadataErrors.length && !inspection.errors.length) {
          const salvaged = salvageStateMetadata(metadata, current, prior)
          if (salvaged) {
            content = replaceStateMetadata(prior, salvaged)
            inspection = inspectReply(content, current, pending.result)
          }
        }
        if (inspection.metadataErrors.length || inspection.errors.length) {
          const detail = [...inspection.errors, ...inspection.metadataErrors].slice(0, 4).join('、')
          throw new Error(`状态数据修复未通过校验（${detail}），可重试修复`)
        }
      }
      assertActive()
      // A validated response can be saved again after storage recovery without another model call.
      checkpoint('ready', content, repaired)
      const completed = completeTurn(sessionRef.current, { ...pending, guard: currentPending.guard }, content, repaired)
      let powerNote = ''
      if (pending.powerId) {
        const settledPower = settleKeeperPower(
          pending.powerId,
          pending.before,
          completed.character,
          completed.session.memory ?? emptyMemory(),
          pending.id,
        )
        completed.character = settledPower.character
        completed.session = { ...completed.session, memory: settledPower.memory }
        powerNote = settledPower.note
      }
      const keepSnapshot = getKeep()
      let envExtraEssence = 0
      let envNotes: string[] = []
      if (sceneChrome(keeperPromptContext(keepSnapshot), completed.character.floor ?? 1).mode === 'explore') {
        const envSettled = settleFloorEnvironment(keepSnapshot, pending.before, completed.character, completed.character.floor ?? 1)
        completed.character = envSettled.character
        envExtraEssence = envSettled.extraEssence
        envNotes = envSettled.notes
      }
      completed.character = tickTerms(completed.character)
      if (together(completed.character) && completed.character.partner) completed.character = { ...completed.character, partner: tickTerms(completed.character.partner) }
      const changed = termsChange(dkTerms(pending.before), dkTerms(completed.character), completed.character.name)
      const unlockedTraits = newlyUnlockedDevTraits(pending.before.bodyDevelopment, completed.character.bodyDevelopment)
      const savedSession = settings.proseStyle === 'dense'
        ? { ...completed.session, recentBank: rememberBankWords(sessionRef.current.recentBank, content) }
        : completed.session
      // This single write commits story, character, audit record and removal of pending work.
      saveGame(completed.character, savedSession)
      let passiveInfo: { gained: number; notes: string[] } = { gained: 0, notes: [] }
      let totalEssenceGained = 0
      try {
        const live = advancePhase(getKeep(), getKeep().activeId, completed.character.encounter)
        let gain = turnEssence(live, pending.before.pleasure ?? 0, completed.character.pleasure ?? 0, completed.character.floor ?? 1, completed.character) + envExtraEssence
        // 双人一起时，同伴身上涨的快感也算淫髓
        if (together(pending.before) && pending.before.partner && completed.character.partner)
          gain += turnEssence(live, pending.before.partner.pleasure ?? 0, completed.character.partner.pleasure ?? 0, completed.character.floor ?? 1, completed.character.partner)
        const withTurnEssence = gain > 0 ? grantEssence(live, gain) : live
        const passive = tickCollectionPassive(withTurnEssence)
        passiveInfo = { gained: passive.gained, notes: passive.notes }
        totalEssenceGained = gain + passive.gained
        saveKeep(passive.save)
      } catch { /* 淫髓没记上时，这一回合的正文和身体仍然算数 */ }
      committed = true
      characterRef.current = completed.character
      sessionRef.current = savedSession
      if (mountedRef.current) {
        setSession(savedSession)
        setDraft('')
        setStatsError(completed.warnings.join('；'))
        onTurnCommit(completed.character)
        // Web Audio 合成音效与自动语音反馈
        const prevP = pending.before.pleasure ?? 0
        const nextP = completed.character.pleasure ?? 0
        if (nextP >= 95 && prevP < 95) playClimaxBurst(settings)
        else if ((nextP >= 80 && prevP < 80) || pending.powerId === 'crest_detonate') playHeartPulse(settings)
        else if ((completed.character.encounter && completed.character.encounter.name !== pending.before.encounter?.name) || pending.powerId === 'armor_shatter') playChainLatch(settings)
        else if (totalEssenceGained > 0) playEssenceChime(settings)

        if (powerNote) toast('👑 城主权能生效', { description: powerNote })
        for (const note of envNotes) {
          if (note.startsWith('⚡')) toast('宿命羁绊暴击', { description: note })
        }
        if (changed) toast(`她改口了`, { description: changed })
        for (const trait of unlockedTraits) {
          toast(`觉醒敏感体质：${trait.title}`, { description: trait.detail })
        }
        if (passiveInfo.gained > 0 && passiveInfo.notes[0]) {
          toast(`驻防与收藏室产出 +${passiveInfo.gained} 淫髓`, { description: passiveInfo.notes[0] })
        }
        if (settings.ttsAutoRead && !settings.soundMuted) {
          const firstQuote = extractFirstDialogue(inspection.narrative)
          if (firstQuote) void speakDialogueLine(firstQuote, completed.character.name, settings, undefined, completed.character.pleasure ?? 0)
        }
        try { onRequestImage(withQualityPrefix(inspection.scene)) } catch { setStatsError('回合已保存，插图请求失败') }
      }
    } catch (error) {
      if (!committed) {
        try { checkpoint(currentPending.phase, currentPending.phase === 'generating' ? content : currentPending.draft) } catch { /* the original pending request remains durable */ }
        if (mountedRef.current) setStatsError(controller.signal.aborted
          ? turnTimedOut ? '生成超过 180 秒已中断，本回合尚未结算。可以继续或放弃。' : '生成已停止，本回合尚未结算。可以继续或放弃。'
          : `本回合未结算：${error instanceof Error ? error.message : '请求或存档失败'}。可重试或放弃。`)
      }
    } finally {
      clearTimeout(turnTimer)
      runningRef.current = false
      if (mountedRef.current) { setLoading(false); setLoadingStage(null) }
    }
  }, [settings, onTurnCommit, onRequestImage, publish])

  const beginTurn = useCallback((input: string, result: ProgramTurnResult | null = null, powerId?: KeeperPowerId) => {
    if (runningRef.current || summaryRunningRef.current || sessionRef.current.pendingTurn) return
    const hydratedBefore = backfillCorruptionFromTurns(hydrateCharacterPreset(structuredClone(characterRef.current)), sessionRef.current.turns)
    const commanded = applyTermCommands(hydratedBefore, input)
    const before = commanded.character
    if (commanded.found) toast('她记住了新的叫法', { description: '可以在角色档案的「称呼」卡里撤销' })
    const duo = together(before) && before.partner ? before.partner : null
    const presence = keeperPresence(keeperPromptContext(getKeep()), input)
    const current = resolveTurnCharacter(before, result)
    const saved = sessionRef.current
    const dense = settings.proseStyle === 'dense'
    const bank = dense ? denseBankOpts(input, current, Date.now() % 100000, saved.recentBank ?? []) : null
    const nonContact = isNonContactTurn(input, result)
    const withdraw = isWithdrawTurn(input, result)
    const termsNote0 = `\n\n${dkShortTermsLine(current, presence)}\n${dialogueTurnHint(current, nonContact, withdraw)}`
    const span = bank ? denseLength(bank.stepIndex) : null
    const termsNote = termsNote0 + (duo
      ? `\n（${duo.name}也在场：她只占 1 到 2 个叙述段、至少 1 行台词，其余段落都写${current.name}。${span ? `两个人合计 ${span.min} 到 ${span.max} 字，不因为有两个人就写长；` : ''}台词行数也按整段合计。[DESC] 之后写 [PARTNER:{"name":"${duo.name}","hp":…,"pleasure":…,"desire":…}]。）`
      : '')
    const history = compactHistoryMessages(saved.messages)
    const pending: PendingTurn = { id: crypto.randomUUID(), input, startedAt: Date.now(), before,
      result: structuredClone(result), model: settings.chatModel, promptVersion: PROMPT_VERSION, phase: 'generating', draft: '',
      ...(powerId ? { powerId } : {}),
      guard: { dense, stepIndex: bank ? bank.stepIndex : null },
      requestMessages: [
        { role: 'system', content: buildSystemPrompt(current, saved.summary, settings.proseStyle, result, saved.memory ?? emptyMemory(), keeperPromptContext(getKeep(), saved.messages.filter((m) => m.role === 'assistant').slice(-2).map((m) => m.content)), nonContact) + (current.partner ? `\n\n${partyPromptBlock(current, presence)}` : '') + (bank ? `\n\n${denseStyleBlock(bank)}` : '') },
        ...history.map((message) => ({ role: message.role, content: message.content })),
        { role: 'user', content: (bank ? `${input}${denseTurnNote(bank.stepIndex)}${repeatNote(saved.messages.filter((m) => m.role === 'assistant').at(-1)?.content)}` : input) + termsNote },
      ],
    }
    try {
      publish({ ...saved, pendingTurn: pending })
      void runTurn(pending)
    } catch { setStatsError('无法保存待完成回合，请导出存档并检查浏览器存储空间；未发送请求') }
  }, [settings.chatModel, settings.proseStyle, publish, runTurn])

  const retryPending = useCallback(() => {
    if (sessionRef.current.pendingTurn) void runTurn(sessionRef.current.pendingTurn)
  }, [runTurn])
  const discardPending = useCallback(() => {
    if (runningRef.current || summaryRunningRef.current) return
    const droppedPower = sessionRef.current.pendingTurn?.powerId
    try {
      publish({ ...sessionRef.current, pendingTurn: null })
      if (droppedPower) saveKeep(refundKeeperPower(getKeep(), droppedPower))
      setDraft('')
      setStatsError('')
    } catch { setStatsError('未能保存放弃操作，请检查浏览器存储空间') }
  }, [publish])

  useEffect(() => {
    const saved = sessionRef.current
    if (runningRef.current || summaryRunningRef.current || saved.pendingTurn || saved.messages.filter((message) => message.role === 'assistant').length < 10) return
    const key = saved.messages.at(-1)?.turnId ?? ''
    if (summaryAttemptRef.current === key) return
    summaryAttemptRef.current = key
    summaryRunningRef.current = true
    setSummarising(true)
    const controller = new AbortController()
    abortRef.current = controller
    const source = saved.messages.slice(0, -4)
    let output = ''
    let timedOut = false
    const finish = () => {
      clearTimeout(timeout)
      controller.signal.removeEventListener('abort', onAbort)
      if (abortRef.current !== controller) return
      abortRef.current = null
      summaryRunningRef.current = false
      if (mountedRef.current) setSummarising(false)
    }
    const onAbort = () => {
      if (mountedRef.current) setStatsError(timedOut
        ? '摘要整理超时，已保留原始对话，可以继续游戏'
        : '已跳过摘要，原始对话已保留，可以继续游戏')
      finish()
    }
    const timeout = setTimeout(() => { timedOut = true; controller.abort() }, 60_000)
    controller.signal.addEventListener('abort', onAbort, { once: true })
    void chatStream({ model: settings.chatModel, grokApiKey: settings.grokApiKey, signal: controller.signal, messages: [
      { role: 'system', content: MEMORY_SUMMARY_PROMPT },
      { role: 'user', content: buildMemoryInput(saved.summary, saved.memory ?? emptyMemory(), source) },
    ] }, (delta) => { if (!controller.signal.aborted) output += delta }).then(() => {
      if (controller.signal.aborted || !mountedRef.current) return
      const result = mergeMemoryResponse(output, saved.memory ?? emptyMemory(), source)
      if (!result) { setStatsError('记忆整理未通过校验，已保留原始对话'); return }
      publish({ ...saved, ...result, messages: saved.messages.slice(source.length) })
    }).catch(() => { if (mountedRef.current && !controller.signal.aborted) setStatsError('记忆整理失败，已保留原始对话') }).finally(finish)
    return () => {
      if (summaryAttemptRef.current === key) summaryAttemptRef.current = ''
      controller.signal.removeEventListener('abort', onAbort)
      controller.abort()
      finish()
    }
  }, [session, settings.chatModel, settings.grokApiKey, publish])

  const rewindInternal = useCallback(() => {
    if (runningRef.current || summaryRunningRef.current || sessionRef.current.pendingTurn) return null
    const cur = sessionRef.current
    const lastTurn = cur.turns?.at(-1)
    if (!lastTurn || !cur.messages.some((m) => m.turnId === lastTurn.id)) return null
    const restoredChar: Character = {
      ...lastTurn.before,
      avatarUrl: characterRef.current.avatarUrl,
      ...(lastTurn.before.partner && characterRef.current.partner
        ? { partner: { ...lastTurn.before.partner, avatarUrl: characterRef.current.partner.avatarUrl } }
        : {}),
    }
    const prevSession: GameSession = {
      ...cur,
      messages: cur.messages.filter((m) => m.turnId !== lastTurn.id),
      turns: (cur.turns ?? []).slice(0, -1),
      pendingTurn: null,
    }
    saveGame(restoredChar, prevSession)
    characterRef.current = restoredChar
    sessionRef.current = prevSession
    if (mountedRef.current) {
      setSession(prevSession)
      setDraft('')
      setStatsError('')
      onTurnCommit(restoredChar)
    }
    return lastTurn
  }, [onTurnCommit])

  const undoLastTurn = useCallback((): string | null => {
    const popped = rewindInternal()
    if (!popped) return null
    return popped.result ? '' : popped.input
  }, [rewindInternal])

  const rerollLastTurn = useCallback(() => {
    const popped = rewindInternal()
    if (!popped) return
    beginTurn(popped.input, popped.result)
  }, [rewindInternal, beginTurn])

  const displayed = session.pendingTurn && loading ? { ...session, pendingTurn: { ...session.pendingTurn, draft } } : session
  const lastReply = [...session.messages].reverse().find((message) => message.role === 'assistant')
  const lastTurnId = session.turns?.at(-1)?.id
  const canRewind = !loading && !summarising && !session.pendingTurn && Boolean(lastTurnId && session.messages.some((m) => m.turnId === lastTurnId))
  return { messages: pendingMessages(displayed), summary: session.summary, memory: session.memory ?? emptyMemory(),
    loading, loadingStage, summarising, statsError, setStatsError, pending: session.pendingTurn, started: !!session.pendingTurn || session.messages.length > 0,
    latestOptions: session.pendingTurn ? [] : lastReply ? parseOptions(lastReply.content) : [],
    canRewind, undoLastTurn, rerollLastTurn,
    beginTurn, retryPending, discardPending, stop: () => abortRef.current?.abort() }
}
