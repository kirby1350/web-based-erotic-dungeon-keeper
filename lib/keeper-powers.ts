import type { AdventureMemory } from '@/lib/adventure-memory'
import { grantEssence, type KeeperSave } from '@/lib/keeper'
import { itemActive } from '@/lib/terms'
import { crestFromScene } from '@/lib/terms-dk'
import { BODY_PARTS } from '@/lib/status-view'
import { PRESET_STATUS_EFFECTS, type BodyPart, type Character } from '@/lib/types'

export type KeeperPowerId =
  | 'sensory_amplify'
  | 'armor_shatter'
  | 'hypno_whisper'
  | 'crest_detonate'
  | 'time_stasis'

export interface KeeperPowerSpec {
  id: KeeperPowerId
  name: string
  cost: number
  short: string
  description: string
  sceneTags: string
}

export const KEEPER_POWERS: Record<KeeperPowerId, KeeperPowerSpec> = {
  sensory_amplify: {
    id: 'sensory_amplify',
    name: '感官倍增',
    cost: 8,
    short: '快感增量 ×1.6',
    description: '消耗 8 淫髓，强行放大闯入者全身神经末梢敏感度，本回合快感增量 ×1.6。',
    sceneTags: 'trembling, heightened sensitivity, goosebumps, heavy blush',
  },
  armor_shatter: {
    id: 'armor_shatter',
    name: '衣甲崩解',
    cost: 10,
    short: '震碎外衣 · 欲望+10',
    description: '消耗 10 淫髓，深渊魔力瞬间震碎她身上的一层护甲或外衣，记入破衣处境并附加欲望 +10。',
    sceneTags: 'torn clothes, armor break, wardrobe malfunction, exposed breasts, embarrassed',
  },
  hypno_whisper: {
    id: 'hypno_whisper',
    name: '催眠暗示',
    cost: 12,
    short: '认知扭曲 · 欲望+12',
    description: '消耗 12 淫髓，降下催眠低语扭曲认知一回合（把魔物/触手错认成熟悉之人或温柔抚触），压低抵抗并附加催眠状态与欲望 +12。',
    sceneTags: 'hypnosis, empty eyes, pink glow, dazed, dreamy expression',
  },
  crest_detonate: {
    id: 'crest_detonate',
    name: '淫纹共鸣引爆',
    cost: 15,
    short: '快感直涨 +25（需淫纹或快感≥60）',
    description: '消耗 15 淫髓（需已刻淫纹/烙印或当前快感 ≥60），引爆体内淫纹魔力，快感额外直涨 +25 并强制漏出失态呻吟。',
    sceneTags: 'lewd crest, glowing纹, stomach纹, arched back, intense pleasure, crying with open mouth',
  },
  time_stasis: {
    id: 'time_stasis',
    name: '时间凝滞玩弄',
    cost: 18,
    short: '冻结行动 · 全接触经验+25 · 爆发+12快感',
    description: '消耗 18 淫髓，冻结本回合探索推进与脱困，在静止时间里肆意堆叠身体开发经验，解冻瞬间一次性爆发结算。',
    sceneTags: 'time stop, frozen in place, delayed reaction, sudden climax, sweat droplets',
  },
}

export const KEEPER_POWER_LIST: KeeperPowerSpec[] = [
  KEEPER_POWERS.sensory_amplify,
  KEEPER_POWERS.armor_shatter,
  KEEPER_POWERS.hypno_whisper,
  KEEPER_POWERS.crest_detonate,
  KEEPER_POWERS.time_stasis,
]

export function hasCrestOrBrand(character: Character): boolean {
  if ((character.brands ?? []).length > 0) return true
  if (itemActive(character.terms, character.turnCount ?? 0)) return true
  if (crestFromScene(character)) return true
  return (character.statusEffects ?? []).some((s) => s.id === 'lewd_brand' || /淫纹|烙印|契约/.test(s.title))
}

export function canCastKeeperPower(
  powerId: KeeperPowerId,
  save: Pick<KeeperSave, 'progress'>,
  character: Character,
): { ok: boolean; reason: string } {
  const spec = KEEPER_POWERS[powerId]
  if (!spec) return { ok: false, reason: '未知城主权能' }
  if ((save.progress?.essence ?? 0) < spec.cost) {
    return { ok: false, reason: `需要 ${spec.cost} 淫髓（当前 ${save.progress?.essence ?? 0}）` }
  }
  if (powerId === 'crest_detonate' && !hasCrestOrBrand(character) && (character.pleasure ?? 0) < 60) {
    return { ok: false, reason: '需已刻淫纹/烙印，或当前快感 ≥60' }
  }
  return { ok: true, reason: '' }
}

export function spendKeeperPower(save: KeeperSave, powerId: KeeperPowerId, character: Character): KeeperSave | null {
  const gate = canCastKeeperPower(powerId, save, character)
  if (!gate.ok) return null
  const cost = KEEPER_POWERS[powerId].cost
  return {
    ...save,
    progress: { ...save.progress, essence: Math.max(0, save.progress.essence - cost) },
  }
}

/** 构造城主释放主动权能时的指令文本（写入对话并指导 DM 叙事）。 */
export function buildKeeperPowerCommand(powerId: KeeperPowerId, character: Character, customTail = ''): string {
  const tail = customTail.trim() ? ` ${customTail.trim()}` : ''
  switch (powerId) {
    case 'sensory_amplify':
      return `【发动城主权能·感官倍增】城主打响指降下感官增幅魔咒，${character.name}全身皮肤与粘膜神经敏感度瞬间暴涨数倍，连空气摩擦与微弱触碰都化成灭顶酥麻！写出她因感官骤然放大而双腿打颤、惊叫破防的反应。${tail}`
    case 'armor_shatter':
      return `【发动城主权能·衣甲崩解】城主催动深渊魔力震碎${character.name}身上的护甲与外层衣料，布帛裂响散落，胸口与大片白腻肌肤骤然暴露在阴冷湿热的空气与视线之下！写出衣甲崩裂细节与她急忙遮掩却无处可藏的羞耻反应。${tail}`
    case 'hypno_whisper':
      return `【发动城主权能·催眠暗示】城主向${character.name}脑海注入甜腻催眠低语，扭曲她的感官认知一回合——让她眼神恍惚地把眼前的触碰、触手或机关错认成最信赖之人的温柔安抚，原本紧绷的抵抗瞬间软化迎合。${tail}`
    case 'crest_detonate':
      return `【发动城主权能·淫纹共鸣引爆】城主强行引爆${character.name}小腹与体内的淫纹魔力！粉紫色纹路隔着皮肉滚烫亮起，一股霸道电流直冲子宫与脑髓，将她的快感硬生生推向绝顶边缘，逼出完全失控的娇啼！${tail}`
    case 'time_stasis':
      return `【发动城主权能·时间凝滞玩弄】城主冻结${character.name}周身的时间流动——她连眨眼与挪步都无法做到，只能在时间静止中被反复玩弄胸乳、腿根与敏感死穴；当最后一秒时间恢复流动时，所有积攒的快感在同一瞬间如山洪般灌进脑海！${tail}`
  }
}

function addDevExp(dev: Character['bodyDevelopment'], part: BodyPart, bonusExp: number): Character['bodyDevelopment'] {
  const curLv = dev[part] ?? 0
  if (curLv >= 5 || bonusExp <= 0) return dev
  const curExp = dev.exp?.[part] ?? 0
  let total = curExp + bonusExp
  let lv = curLv
  while (lv < 5 && total >= 100) {
    total -= 100
    lv += 1
  }
  return {
    ...dev,
    [part]: lv,
    exp: { ...(dev.exp ?? {}), [part]: lv >= 5 ? 0 : total },
  }
}

/** 回合模型输出校验通过后，由程序权威叠加权能卡的确定性数值、状态与破衣记忆。 */
export function settleKeeperPower(
  powerId: KeeperPowerId,
  before: Character,
  after: Character,
  memory: AdventureMemory,
  turnId: string,
): { character: Character; memory: AdventureMemory; note: string } {
  let next: Character = { ...after, bodyDevelopment: { ...after.bodyDevelopment, exp: { ...(after.bodyDevelopment?.exp ?? {}) } } }
  let nextMemory = memory
  const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

  if (powerId === 'sensory_amplify') {
    const basePleasure = before.pleasure ?? 0
    const modelPleasure = after.pleasure ?? basePleasure
    const delta = Math.max(8, modelPleasure - basePleasure)
    next.pleasure = clamp100(basePleasure + Math.round(delta * 1.6))
    return { character: next, memory: nextMemory, note: '权能「感官倍增」：快感增量 ×1.6' }
  }

  if (powerId === 'armor_shatter') {
    next.desire = clamp100((after.desire ?? before.desire ?? 0) + 10)
    const entryId = `armor_shatter_${turnId}`
    if (!nextMemory.entries.some((e) => e.id === entryId)) {
      nextMemory = {
        ...nextMemory,
        entries: [
          ...nextMemory.entries,
          {
            id: entryId,
            category: 'situation',
            status: 'active',
            text: `${next.name}的外衣与护甲已被城主权能震碎撕裂，胸口半露衣衫不整`,
            evidence: '城主发动「衣甲崩解」',
            sourceTurnIds: [turnId],
          },
        ],
      }
    }
    return { character: next, memory: nextMemory, note: '权能「衣甲崩解」：衣甲震碎 · 欲望 +10' }
  }

  if (powerId === 'hypno_whisper') {
    next.desire = clamp100((after.desire ?? before.desire ?? 0) + 12)
    const hypnoPreset = PRESET_STATUS_EFFECTS.find((s) => s.id === 'hypnosis') ?? {
      id: 'hypnosis',
      title: '催眠恍惚',
      description: '认知被催眠低语扭曲，难以组织有效抵抗。',
    }
    if (!(next.statusEffects ?? []).some((s) => s.id === hypnoPreset.id)) {
      next.statusEffects = [...(next.statusEffects ?? []), hypnoPreset]
    }
    return { character: next, memory: nextMemory, note: '权能「催眠暗示」：陷入催眠 · 欲望 +12' }
  }

  if (powerId === 'crest_detonate') {
    next.pleasure = clamp100((after.pleasure ?? before.pleasure ?? 0) + 25)
    const brandPreset = PRESET_STATUS_EFFECTS.find((s) => s.id === 'lewd_brand')
    if (brandPreset && !(next.statusEffects ?? []).some((s) => s.id === brandPreset.id)) {
      next.statusEffects = [...(next.statusEffects ?? []), brandPreset]
    }
    return { character: next, memory: nextMemory, note: '权能「淫纹共鸣引爆」：快感爆发 +25' }
  }

  // time_stasis: freeze exploration progress & restraint loss, stack +25 exp on touched parts (or breast+clitoris+vagina), +12 burst pleasure
  next.explorationProgress = before.explorationProgress ?? 0
  if (before.encounter) {
    next.encounter = after.encounter
      ? { ...after.encounter, restraint: Math.max(before.encounter.restraint, after.encounter.restraint) }
      : { ...before.encounter }
  }
  let touchedAny = false
  for (const { key } of BODY_PARTS) {
    const beforeLv = before.bodyDevelopment?.[key] ?? 0
    const afterLv = next.bodyDevelopment?.[key] ?? 0
    const beforeExp = before.bodyDevelopment?.exp?.[key] ?? 0
    const afterExp = next.bodyDevelopment?.exp?.[key] ?? 0
    if (afterLv > beforeLv || afterExp > beforeExp) {
      touchedAny = true
      next.bodyDevelopment = addDevExp(next.bodyDevelopment, key, 25)
    }
  }
  if (!touchedAny) {
    for (const fallbackPart of ['breast', 'clitoris', 'vagina'] as BodyPart[]) {
      next.bodyDevelopment = addDevExp(next.bodyDevelopment, fallbackPart, 25)
    }
  }
  next.pleasure = clamp100((after.pleasure ?? before.pleasure ?? 0) + 12)
  return { character: next, memory: nextMemory, note: '权能「时间凝滞玩弄」：行动冻结 · 多部位开发暴涨' }
}

/** 若回合失败或被取消，退还已预扣的权能淫髓。 */
export function refundKeeperPower(save: KeeperSave, powerId: KeeperPowerId): KeeperSave {
  const spec = KEEPER_POWERS[powerId]
  return spec ? grantEssence(save, spec.cost) : save
}
