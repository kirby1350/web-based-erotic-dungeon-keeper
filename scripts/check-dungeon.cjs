// 地城：连携结算、放置、阶段、升级、旧档迁移、提示词
const assert = require('node:assert/strict')
const { createLoader } = require('./load-ts.cjs')
const load = createLoader()
const K = load('@/lib/keeper')
const T = load('@/lib/trap-craft')
const { PRESET_TRAPS } = load('@/lib/types')
const { buildSystemPrompt } = load('@/lib/prompts')

const preset = (id) => K.trapFromPreset(PRESET_TRAPS.find((t) => t.id === id))
const monster = (id, name, behavior) => ({ id, name, appearance: '', behavior, placed: false, source: 'custom' })

// --- 预设带类别、状态、习性 ---
const pollen = preset('pollen_garden')
assert.equal(pollen.category, '催情植物'); assert.equal(pollen.status, 'aphrodisiac'); assert.ok(pollen.habit.length > 4); assert.equal(pollen.level, 1)
assert.equal(T.TRAP_CATEGORIES.length, 17)
for (const t of PRESET_TRAPS) assert.ok(T.CATEGORY_SHEET[t.category], `sheet for ${t.category}`)

// --- 放置：点一件再点一层，每层上限，换层不用先取出 ---
let keep = K.emptyKeep()
keep.progress.trapSlots = 4; keep.progress.monsterSlots = 2; keep.progress.essence = 100
keep.traps = [pollen, preset('tentacle_pit'), preset('slime_swallow')]
keep.monsters = [monster('vine_beast', '触手藤兽', '用触手缠住她')]
keep = K.stuffDefense(keep, 1, 'trap', 'pollen_garden')
assert.deepEqual(keep.floors[1].trapIds, ['pollen_garden'])
keep = K.stuffDefense(keep, 1, 'trap', 'tentacle_pit')
const full = K.stuffDefense(keep, 1, 'trap', 'slime_swallow')
assert.equal(full, keep, 'per-floor trap cap 2')
keep = K.stuffDefense(keep, 2, 'trap', 'tentacle_pit')
assert.deepEqual(keep.floors[1].trapIds, ['pollen_garden']); assert.deepEqual(keep.floors[2].trapIds, ['tentacle_pit'])
keep = K.stuffDefense(keep, 1, 'monster', 'vine_beast')
keep = K.setGuard(keep, 1, 'vine_beast')
assert.equal(keep.floors[1].guardId, 'vine_beast')
const moved = K.stuffDefense(keep, 0, 'monster', 'vine_beast')
assert.equal(moved.floors[1].guardId, undefined, 'guard clears when the monster moves away')

// --- 连携真正进淫髓结算 ---
const combos = load('@/lib/synergy').floorSynergies(keep, 2)
assert.ok(combos.some((c) => c.id === 'aphro_tentacle'))
const bonus = K.floorBonus(keep, 2)
assert.ok(bonus.synergy >= 0.35 && bonus.synergy <= 0.6)
const plain = K.essenceFromPleasure(20, 60)
assert.equal(K.turnEssence(keep, 20, 60, 2), Math.round(plain * (1 + bonus.total)))
assert.ok(K.turnEssence(keep, 20, 60, 2) > K.turnEssence(keep, 20, 60, 3) || bonus.total === 0)
assert.equal(K.fateEssence(keep, 'kept', 2), Math.round(K.FATE_ESSENCE.kept * (1 + bonus.total)))
// 主题契合：把第 3 层改成触手巢
keep.floors[2] = { ...keep.floors[2], name: '触手巢穴', ambience: '墙上爬满湿滑的触手' }
assert.ok(K.floorThemed(keep, 3).length > 0, 'tentacle trap on tentacle floor is themed')
assert.equal(K.triggerChance(keep, 3), T.THEME_TRIGGER)

// --- 撞上 / 阶段 ---
let rolls = [0.1, 0.0]
const rolled = K.rollPlacedDefense(keep, 2, () => rolls.shift() ?? 0)
assert.ok(rolled && rolled.encounter.id)
keep.roster = [{ id: 'r1', station: '', character: { name: '芭尔莎', floor: 2 }, session: null, conversationId: 'c', brief: { opening: 'personal' } }]
keep.activeId = 'r1'
keep = K.recordSprung(keep, { id: 'pollen_garden', name: '催情花园', kind: 'trap' }, '芭尔莎', 2, 'r1')
assert.equal(keep.traps.find((t) => t.id === 'pollen_garden').hits, 1)
assert.equal(keep.history[0].intruder, '芭尔莎')
assert.equal(K.currentPhase(keep, 'r1', 'pollen_garden'), 0)
keep = K.advancePhase(keep, 'r1', { id: 'pollen_garden' })
assert.equal(K.currentPhase(keep, 'r1', 'pollen_garden'), 1)
for (let i = 0; i < 6; i++) keep = K.advancePhase(keep, 'r1', { id: 'pollen_garden' })
assert.equal(K.currentPhase(keep, 'r1', 'pollen_garden'), 4, 'phase caps at 余韵')
keep = K.advancePhase(keep, 'r1', null)
assert.equal(keep.phases.r1, undefined)

// --- 升级 ---
assert.ok(K.levelUpTrap(keep, 'pollen_garden') === keep, 'needs hits')
keep = { ...keep, traps: keep.traps.map((t) => t.id === 'pollen_garden' ? { ...t, hits: 3 } : t) }
const lv2 = K.levelUpTrap(keep, 'pollen_garden')
assert.equal(lv2.traps.find((t) => t.id === 'pollen_garden').level, 2)
assert.equal(lv2.progress.essence, keep.progress.essence - 8)
assert.equal(T.trapRestraint(lv2.traps.find((t) => t.id === 'pollen_garden')), 3)
const lv3trap = { ...lv2.traps.find((t) => t.id === 'pollen_garden'), level: 3 }
assert.equal(T.trapStatuses(lv3trap).length, 2)

// --- 旧档迁移 ---
const old = {
  traps: [
    { id: 'tentacle_pit', name: '触手深渊', mechanism: '触手缠绕四肢', prose: '', placed: true, source: 'preset' },
    { id: 'custom_a', name: '电流项圈', mechanism: '电极贴着乳头放电', prose: '', placed: true, source: 'custom' },
    { id: 'custom_b', name: '绳网', mechanism: '绳子缠住', prose: '', placed: true, source: 'custom' },
  ],
  monsters: [], floors: [{ name: 'A', ambience: 'a', trapIds: ['tentacle_pit', 'custom_a', 'custom_b'], monsterIds: [] }],
  progress: { trapSlots: 4 },
}
const migrated = K.normalizeKeep(old)
assert.equal(migrated.traps[0].category, '触手系')
assert.equal(migrated.traps[1].category, '电击系'); assert.equal(migrated.traps[1].status, 'aphrodisiac')
assert.equal(migrated.floors[0].trapIds.length, 2, 'overflow moved off floor 1')
assert.deepEqual(migrated.floors[1].trapIds, ['custom_b'])
assert.deepEqual(migrated.history, []); assert.deepEqual(migrated.phases, {})
assert.equal(migrated.traps[2].level, 1)

// --- 提示词：类别表、阶段、命中、接力、别重复 ---
const intr = { name: '芭尔莎', race: 'elf', floor: 2, hp: 100, maxHp: 100, pleasure: 30, desire: 20, measurements: {}, backstory: '', costumeDescription: '', otherDescription: '', sexual: '死穴是乳头，一碰就软', avatarUrl: null, bodyDevelopment: { breast: 2, clitoris: 0, urethra: 0, vagina: 1, anus: 0 }, statusEffects: [], encounter: { id: 'pollen_garden', name: '催情花园', kind: 'trap', summary: '', restraint: 2 } }
keep.roster[0].character = intr
keep = K.advancePhase(keep, 'r1', { id: 'pollen_garden' })
const ctx = K.keeperPromptContext(keep, ['亮度更亮，亮度调亮，炽白', '更亮了，亮度又跳'])
const sys = buildSystemPrompt(intr, '', 'standard', null, undefined, ctx)
assert.match(sys, /〔催情植物｜状态：媚药中毒｜Lv1〕/)
assert.match(sys, /【遭遇阶段】「催情花园」当前阶段 2\/5「锁定」/)
assert.match(sys, /乳（Lv2，她的死穴）/)
assert.match(sys, /精灵亲近草木/)
assert.match(sys, /【接力顺序】连携「[^」]*催情触手/)
assert.match(sys, /【别重复加码】最近两回合已经反复用过：调亮/)
assert.ok(T.weakParts({ sexual: '死穴是乳头，一碰就软', otherDescription: '' }).includes('breast'))
{
  const rep = '她的粉嫩鲜红的肉褶被照亮。粉嫩鲜红的肉褶一缩。「啊」黑丝袜在大腿根绷紧，粉嫩鲜红的肉褶又翻开，黑丝袜在大腿根湿透。'
  const ph = T.repeatedPhrases([rep, rep])
  assert.ok(ph.some((p) => p.includes('粉嫩鲜红的肉褶') || '粉嫩鲜红的肉褶'.includes(p)), ph.join(','))
  const line = T.antiRepeatLine([rep, rep])
  assert.match(line, /【别重复描写】/)
  assert.match(line, /【台词里的器官】/)
  assert.match(T.relayLine([{ name: 'A', kind: 'trap' }, { name: 'B', kind: 'trap' }], []), /即使城主只命令了其中一件/)
}

// --- 全角色死穴覆盖、癖好标签克制、种族特性覆写与姐妹羁绊联动 ---
{
  const { CHARACTER_PRESETS } = load('@/lib/types')
  const { RAID_PARTY } = load('@/lib/campaign')
  const { rollIntruder } = load('@/lib/intruder-roll')
  const { DK_TERMS } = load('@/lib/terms-canon')
  const { formParty } = load('@/lib/party')
  const allPresets = [...CHARACTER_PRESETS, ...RAID_PARTY]
  assert.equal(allPresets.length, 29)
  for (const p of allPresets) {
    const ch = K.characterFromPreset(p)
    assert.ok(T.weakParts(ch).length > 0, `${p.name} 缺少可识别死穴部位`)
    assert.ok(Array.isArray(ch.weakTags) && ch.weakTags.length > 0, `${p.name} 缺少 weakTags`)
  }
  // 26 名角色崩坏档自称互不重样
  const tier4Self = allPresets.map((p) => DK_TERMS[p.name].self[3])
  assert.equal(new Set(tier4Self).size, allPresets.length, '崩坏档自称存在重复模板')
  // 随机闯入者带冒险者职业与死穴部位
  for (let s = 0; s < 12; s++) {
    let k = s + 1
    const rolledPreset = rollIntruder([], () => { k = (k * 48271) % 2147483647; return (k - 1) / 2147483646 })
    const ch = K.characterFromPreset(rolledPreset)
    assert.ok(T.weakParts(ch).length > 0, `随机闯入者 ${rolledPreset.name} 缺少死穴`)
    assert.match(rolledPreset.backstory, /是一名/)
  }
  // 情境标签弱点（weakTags）计入命中预览
  const nj = K.characterFromPreset(CHARACTER_PRESETS.find((p) => p.name === '新泽西'))
  const bindHit = T.hitPreview(preset('suspension_bondage'), nj)
  assert.ok(bindHit.tagNote && bindHit.tagNote.includes('拘束压制'))
  assert.ok(bindHit.score >= 2)
  assert.match(T.hitLine('悬吊绳缚', bindHit), /癖好克制/)
  // 索米种族特性覆写：不再注入冷漠无羞耻的通用机械描述
  const suomi = K.characterFromPreset(CHARACTER_PRESETS.find((p) => p.name === '索米'))
  const suomiSys = buildSystemPrompt(suomi)
  assert.ok(suomiSys.includes('高拟真战术人形之躯'))
  assert.equal(suomiSys.includes('缺乏常人的羞耻阈值'), false)
  // 姐妹羁绊：同场结伴与收藏室在狱联动
  const takaoPreset = CHARACTER_PRESETS.find((p) => p.name === '高雄')
  const atagoPreset = CHARACTER_PRESETS.find((p) => p.name === '爱宕')
  assert.equal(K.pickCompanion(takaoPreset, [], () => 0.1).name, '爱宕')
  const duo = formParty(K.characterFromPreset(takaoPreset), K.characterFromPreset(atagoPreset))
  let bondSave = K.emptyKeep()
  bondSave.roster = [{ id: 'takao_1', station: '在狱里', character: duo, session: null, conversationId: 'c1', brief: { opening: 'personal' } }]
  bondSave.activeId = 'takao_1'
  const duoSys = buildSystemPrompt(duo, '', 'standard', null, undefined, K.keeperPromptContext(bondSave))
  assert.match(duoSys, /【羁绊同场·爱宕（亲妹妹）】/)
  const soloTakao = K.characterFromPreset(takaoPreset)
  bondSave.roster = [{ id: 'takao_1', station: '在狱里', character: soloTakao, session: null, conversationId: 'c1', brief: { opening: 'personal' } }]
  bondSave.collection = [{ id: 'atago_c', name: '爱宕', race: 'human', fate: 'kept', avatarUrl: null, pleasure: 60, desire: 70, character: K.characterFromPreset(atagoPreset), savedAt: 1, recall: '', memory: { version: 1, entries: [] } }]
  const captiveSys = buildSystemPrompt(soloTakao, '', 'standard', null, undefined, K.keeperPromptContext(bondSave))
  assert.match(captiveSys, /【羁绊在狱·爱宕（亲妹妹，已被留在收藏室）】/)

  // 空城一键布设首层连携防线
  const starter = K.quickStarterSetup(K.emptyKeep())
  assert.equal(starter.floors[0].trapIds.includes('pollen_garden'), true)
  assert.equal(starter.floors[0].monsterIds.includes('tentacle_warden'), true)
  assert.equal(starter.floors[0].guardId, 'tentacle_warden')
  assert.ok(load('@/lib/synergy').floorSynergies(starter, 1).some((c) => c.id === 'aphro_tentacle'))

  // 魔物喂养进化（植入变异器官）+ 魔物命中预览 + 变异连携
  let mSave = K.emptyKeep()
  mSave.progress.essence = 50
  mSave.monsters = [{ id: 'slime_1', name: '地底史莱姆', appearance: '半透明凝胶', behavior: '裹住双腿', placed: true, source: 'custom', level: 1, hits: 3 }]
  mSave.floors[0].monsterIds = ['slime_1']
  mSave = K.levelUpMonster(mSave, 'slime_1', 'milk_sucker')
  const evolved = mSave.monsters[0]
  assert.equal(evolved.level, 2)
  assert.deepEqual(evolved.mutations, ['milk_sucker'])
  assert.equal(mSave.progress.essence, 42)
  const kashino = K.characterFromPreset(CHARACTER_PRESETS.find((p) => p.name === '樫野'))
  assert.ok(T.monsterHitPreview(evolved, kashino).score >= 2)
  mSave.traps = [{ id: 'rope_1', name: '悬吊红绳', mechanism: '绳索捆紧手腕悬吊', prose: '', placed: true, source: 'custom', category: '绳缚系', status: 'restraint', level: 1, hits: 0 }]
  mSave.floors[0].trapIds = ['rope_1']
  assert.ok(load('@/lib/synergy').floorSynergies(mSave, 1).some((c) => c.id === 'bind_milk'), 'mutated monster milk_sucker activates bind_milk combo')

  // 收藏室活化：派驻楼层活体肉饵（+15% 淫髓 + 提示词注入）与后台挂机产髓
  let colSave = K.emptyKeep()
  colSave.collection = [
    { id: 'cap_1', name: '樫野', race: 'tauren', fate: 'kept', cage: 'ranch', avatarUrl: null, pleasure: 70, desire: 65, character: kashino, savedAt: 1, recall: '', memory: { version: 1, entries: [] } },
    { id: 'cap_2', name: '爱宕', race: 'human', fate: 'broken', cage: 'machine', avatarUrl: null, pleasure: 90, desire: 80, character: K.characterFromPreset(atagoPreset), savedAt: 2, recall: '', memory: { version: 1, entries: [] } },
  ]
  const passive1 = K.tickCollectionPassive(colSave)
  assert.equal(passive1.gained, 3, 'tauren in ranch yields 2 + machine yields 1')
  assert.equal(passive1.save.progress.essence, 3)
  assert.ok(passive1.save.recentFeed.length >= 2)
  colSave = K.setCaptiveLureFloor(passive1.save, 'cap_2', 1)
  assert.equal(K.lureOnFloor(colSave, 1)?.name, '爱宕')
  assert.equal(K.floorBonus(colSave, 1).lure, 0.15)
  colSave.roster = [{ id: 'r_takao', station: '在第1层', character: { ...soloTakao, floor: 1 }, session: null, conversationId: 'c2', brief: { opening: 'corridor' } }]
  colSave.activeId = 'r_takao'
  const lureSys = buildSystemPrompt(colSave.roster[0].character, '', 'standard', null, undefined, K.keeperPromptContext(colSave))
  assert.match(lureSys, /【本层活体肉饵·爱宕】/)

  // 敏感体质词条淫髓倍率加成
  const baseEss = K.turnEssence(K.emptyKeep(), 10, 40, 1)
  const traitEss = K.turnEssence(K.emptyKeep(), 10, 40, 1, { bodyDevelopment: { breast: 5, clitoris: 5, urethra: 3, vagina: 0, anus: 0 } })
  assert.ok(traitEss > baseEss)

  // 讨伐队刻纹诱饵放归：不判败北，反而涨恶名并留在待讨伐名单
  const C = load('@/lib/campaign')
  let camp = { ...C.emptyCampaign(), infamy: 100, raid: true }
  const baited = C.recordFate(camp, RAID_PARTY[0].name, 'defeated', { crestedBait: true })
  assert.equal(baited.status, 'ongoing')
  assert.equal(baited.infamy, 112)
  assert.equal(C.raidRemaining(baited).some((m) => m.name === RAID_PARTY[0].name), true)
  const plainRelease = C.recordFate(camp, RAID_PARTY[0].name, 'defeated')
  assert.equal(plainRelease.status, 'defeat')

  // --- 第四阶段：恶堕层主三职责、宿命羁绊暴击、双人生图联动、6 种专属房间改造 ---
  const { buildImagePrompt } = load('@/lib/prompts')
  const S = load('@/lib/status-view')
  let p4 = K.emptyKeep()
  p4.progress.essence = 200
  // 旧档 lureFloor 自动迁移为 wardenFloor + livestock
  const legacyLure = K.normalizeKeep({
    collection: [{ id: 'old_lure', name: '樫野', race: 'tauren', fate: 'kept', lureFloor: 2, character: kashino, savedAt: 1, recall: '', memory: { version: 1, entries: [] } }],
  })
  assert.equal(legacyLure.collection[0].wardenFloor, 2)
  assert.equal(legacyLure.collection[0].wardenRole, 'livestock')
  // livestock 泌乳体质产髓 +5/轮
  const livestockTick = K.tickCollectionPassive(legacyLure)
  assert.equal(livestockTick.gained, 5, 'lactating livestock warden yields +5 essence')

  // 拘束副官 enforcer：触发率提升 + 命中加成 +1 + 初次拘束保底 >= 2
  p4.collection = [
    { id: 'w_atago', name: '爱宕', race: 'human', fate: 'broken', avatarUrl: '/avatars/atago.png', pleasure: 92, desire: 88, character: K.characterFromPreset(atagoPreset), savedAt: 2, recall: '', memory: { version: 1, entries: [] } },
  ]
  p4.traps = [preset('pollen_garden')]
  p4 = K.stuffDefense(p4, 0, 'trap', 'pollen_garden')
  const baseTrig = K.triggerChance(p4, 1)
  p4 = K.setCaptiveWarden(p4, 'w_atago', 1, 'enforcer')
  assert.ok(K.triggerChance(p4, 1) > baseTrig, 'enforcer boosts trigger chance')
  assert.equal(K.wardenHitBonus(p4, 1), 1)
  const enfRoll = K.rollPlacedDefense(p4, 1, () => 0.05)
  assert.ok(enfRoll && enfRoll.encounter.restraint >= 2)

  // 切换为惑心助教 temptress + 高雄踏入爱宕驻防层触发 ⚡宿命羁绊暴击（欲望+8 + 羁绊欲+15/快+10）
  p4 = K.setCaptiveWarden(p4, 'w_atago', 1, 'temptress')
  const takaoBefore = { ...K.characterFromPreset(takaoPreset), floor: 1, pleasure: 12, desire: 15 }
  p4.roster = [{ id: 'r_takao_p4', station: '在第1层', character: takaoBefore, session: null, conversationId: 'cp4', brief: { opening: 'corridor' } }]
  p4.activeId = 'r_takao_p4'
  const p4Ctx = K.keeperPromptContext(p4)
  const p4Sys = buildSystemPrompt(takaoBefore, '', 'standard', null, undefined, p4Ctx)
  assert.match(p4Sys, /【本层恶堕层主·爱宕（惑心助教）】/)
  assert.match(p4Sys, /【⚡宿命羁绊暴击·爱宕（亲妹妹）】/)
  const env1 = K.settleFloorEnvironment(p4, takaoBefore, { ...takaoBefore, pleasure: 20, desire: 20 }, 1)
  assert.equal(env1.character.desire, 20 + 8 + 15, 'temptress +8 desire and bond shock +15 desire')
  assert.equal(env1.character.pleasure, 20 + 10, 'bond shock +10 pleasure')
  assert.ok(S.statusChanges(takaoBefore, env1.character).includes('目睹「爱宕」恶堕驻防'))
  assert.ok(S.activeDefenses(takaoBefore, p4).some((d) => d.kind === 'warden' && d.bonded === true))
  // 同一层第二回合不再重复触发一次性宿命冲击，但助教 +8 欲望持续生效
  const env2 = K.settleFloorEnvironment(p4, env1.character, { ...env1.character }, 1)
  assert.equal(env2.character.desire, env1.character.desire + 8)

  // 双人 CG 生图联动：当 [SCENE] 含 2girls 时拼接驻防层主特征并移除 multiple girls 负面词
  const duoImg = buildImagePrompt({
    scene: '2girls, whispering, restrained, heavy blush',
    character: takaoBefore,
    warden: p4Ctx.wardenAnchor,
    roomSceneTags: 'mirror room, reflections',
    family: 'illustrious',
  })
  assert.ok(duoImg.prompt.includes('2girls'))
  assert.ok(duoImg.prompt.includes('atago_(azur_lane)'))
  assert.ok(duoImg.prompt.includes('mirror room'))
  assert.equal(duoImg.negative.includes('multiple girls'), false)

  // 6 种专属房间改造扣费、存档迁移与回合数值结算
  assert.equal(Object.keys(K.ROOM_MODS).length, 6)
  const essenceBeforeMod = p4.progress.essence
  p4 = K.buyRoomMod(p4, 0, 'milking_pasture')
  assert.equal(p4.floors[0].roomMod, 'milking_pasture')
  assert.equal(p4.progress.essence, essenceBeforeMod - K.ROOM_MODS.milking_pasture.cost)
  assert.equal(K.normalizeKeep(p4).floors[0].roomMod, 'milking_pasture')
  const milkBefore = { ...kashino, floor: 1, bodyDevelopment: { breast: 3, clitoris: 0, urethra: 0, vagina: 0, anus: 0, exp: { breast: 10 } } }
  const milkAfter = { ...milkBefore, bodyDevelopment: { ...milkBefore.bodyDevelopment, exp: { breast: 50 } } }
  const milkSettled = K.settleFloorEnvironment(p4, milkBefore, milkAfter, 1)
  assert.equal(milkSettled.extraEssence, 4, 'milking_pasture grants +4 extra essence for lactating/breast>=3')
  assert.equal(milkSettled.character.bodyDevelopment.exp.breast, 70, 'breast exp +40 scaled by 1.5x -> +60 (10+60=70)')

  p4 = K.buyRoomMod(p4, 1, 'hypno_sanctum')
  const hypBefore = { ...takaoBefore, floor: 2, hp: 90, maxHp: 100, pleasure: 30, bodyDevelopment: { breast: 2, clitoris: 2, urethra: 0, vagina: 1, anus: 0 } }
  const hypAfter = { ...hypBefore, hp: 70, pleasure: 35 }
  const hypSettled = K.settleFloorEnvironment(p4, hypBefore, hypAfter, 2)
  assert.equal(hypSettled.character.hp, 80, 'hypno_sanctum halves 20 HP loss to 10')
  assert.equal(hypSettled.character.pleasure, 45, 'prevented 10 HP loss converts to +10 pleasure')
}
console.log('dungeon ok: placement, synergy settlement, theme, phases, level-up, migration, prompts')
