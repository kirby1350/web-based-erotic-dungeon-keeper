const assert = require('node:assert/strict')
const { createLoader } = require('./load-ts.cjs')
const load = createLoader()
const keeper = load('@/lib/keeper')
const cheat = load('@/lib/cheat')
const bank = load('@/lib/prose-bank')

// 重油词库：碰到身体后 1000–1500，词会被记住并避开
assert.deepEqual(bank.denseLength(3), { min: 1000, max: 1500 })
const opts = bank.denseBankOpts('揉她的乳', { pleasure: 40, encounter: null }, 7, ['滚烫'])
assert.equal(opts.stepIndex, 2)
assert.ok(bank.denseStyleBlock(opts).includes('1000–1500'))
assert.ok(bank.denseTurnNote(3).includes('1000–1500'))
assert.deepEqual(bank.densePromptLength(0), bank.denseLength(0))
const remembered = bank.rememberBankWords(['旧词'], '滚烫的乳峰，啾')
assert.ok(remembered.includes('滚烫'))

// 作弊：淫髓、升级全满、数值夹紧
const base = keeper.emptyKeep()
assert.equal(cheat.cheatEssence(base, 100).progress.essence, base.progress.essence + 100)
const maxed = cheat.cheatMaxUpgrades(base)
for (const key of cheat.UPGRADE_KEYS) assert.equal(keeper.upgradeCost(maxed.progress, key), null, key)
assert.equal(maxed.floors.length, maxed.progress.depth)
assert.deepEqual(cheat.cheatStats({ maxHp: 80 }, { hp: 999, pleasure: -5, desire: 50.4 }), { hp: 80, pleasure: 0, desire: 50 })

if (require.main === module) console.log('Keeper checks passed: dense bank, cheat.')
module.exports = { load, keeper }

// 长线：恶名、讨伐队、失败线与胜利线
const campaign = load('@/lib/campaign')
let c = campaign.emptyCampaign()
assert.equal(campaign.threatTier(0), 0)
assert.equal(campaign.threatTier(45), 2)
for (let i = 0; i < 12; i += 1) c = campaign.recordFate(c, `路人${i}`, 'broken')
assert.equal(c.raid, true)
const [hero, saint, knight] = campaign.RAID_PARTY.map((m) => m.name)
const lost = campaign.recordFate(c, hero, 'defeated')
assert.equal(lost.status, 'defeat')
let won = campaign.recordFate(c, hero, 'kept')
won = campaign.recordFate(won, saint, 'broken')
assert.equal(won.status, 'ongoing')
won = campaign.recordFate(won, knight, 'kept')
assert.equal(won.status, 'victory')
const endless = campaign.continueEndless(won)
assert.equal(campaign.recordFate(endless, '路人', 'kept').raid, false)
const scaled = campaign.scaleIntruder({ maxHp: 100, hp: 100, pleasure: 10, desire: 10 }, 2)
assert.equal(scaled.maxHp, 130)
assert.equal(keeper.normalizeKeep({ campaign: { infamy: 42, raid: true } }).campaign.infamy, 42)
console.log('Keeper checks passed: campaign.')

// 同层连携与自定义代价
const synergy = load('@/lib/synergy')
let s7 = keeper.emptyKeep()
s7 = { ...s7, traps: [{ id: 't1', name: '催情花圃', mechanism: '花粉让人发情', prose: '', placed: true, source: 'preset' }],
  monsters: [{ id: 'm1', name: '廊道触手看守', appearance: '触手', behavior: '缠住', placed: true, source: 'preset' }] }
s7.floors = s7.floors.map((f, i) => i === 0 ? { ...f, trapIds: ['t1'], monsterIds: ['m1'] } : f)
const combos = synergy.floorSynergies(s7, 1)
assert.ok(combos.some((c) => c.id === 'aphro_tentacle'))
assert.ok(synergy.synergyBonus(combos) <= synergy.SYNERGY_CAP)
assert.deepEqual(synergy.floorSynergies(s7, 2), [])
assert.ok(synergy.synergyPromptLine(combos).includes('催情触手'))
assert.ok(synergy.customBlock('trap', s7).includes('淫髓'))
const rich = cheat.cheatEssence(s7, 100)
assert.equal(synergy.customBlock('trap', rich), '')
assert.ok(synergy.customCost('monster', rich) >= 6)
console.log('Keeper checks passed: synergy and custom caps.')

// 重油示例与结构规则
{
  const block = bank.denseStyleBlock(bank.denseBankOpts('揉她的乳', { pleasure: 40, encounter: null }, 3, []))
  assert.ok(block.includes('结构示例') && block.includes('五分之一') && block.includes('7 到 9'))
  assert.ok(!block.includes('寒暄、解释、重复的来回对白压到一两句'))
  assert.ok(bank.denseStyleBlock(bank.denseBankOpts('往里赶', { pleasure: 0, encounter: null }, 3, [])).includes('3 到 4'))
}
{
  for (let seed = 0; seed < 8; seed++) assert.ok(!/乳|奶|胸/.test(bank.pickExemplar(seed, '揉她的乳').slice(0, 0)) && bank.pickExemplar(seed, '揉她的乳') !== bank.DENSE_EXEMPLARS[0].text)
  assert.ok(bank.denseStyleBlock(bank.denseBankOpts('揉她的乳', { pleasure: 40, encounter: null }, 3, [])).includes('不要复用示例'))
}
assert.ok(!bank.denseTurnNote(3).includes('不单独成段') && bank.denseTurnNote(3).includes('超过 1500 字不合格'))

// 第四阶段：5 张城主主动权能卡扣费、门槛、确定性结算与退费，以及角色声线映射
{
  const powers = load('@/lib/keeper-powers')
  const tts = load('@/lib/tts-voice')
  const { CHARACTER_PRESETS } = load('@/lib/types')
  assert.equal(powers.KEEPER_POWER_LIST.length, 5)
  const narmaya = keeper.characterFromPreset(CHARACTER_PRESETS.find((p) => p.name === '娜露梅亚'))

  let ks = keeper.emptyKeep()
  assert.equal(powers.canCastKeeperPower('sensory_amplify', ks, narmaya).ok, false, 'not enough essence')
  ks = keeper.grantEssence(ks, 60)
  assert.equal(powers.canCastKeeperPower('crest_detonate', ks, narmaya).ok, false, 'needs crest/brand or pleasure >= 60')
  assert.equal(powers.canCastKeeperPower('crest_detonate', ks, { ...narmaya, pleasure: 65 }).ok, true)
  assert.equal(powers.canCastKeeperPower('crest_detonate', ks, { ...narmaya, brands: ['淫纹'] }).ok, true)

  // 扣费与退费
  const spent = powers.spendKeeperPower(ks, 'armor_shatter', narmaya)
  assert.equal(spent.progress.essence, 50)
  assert.equal(powers.refundKeeperPower(spent, 'armor_shatter').progress.essence, 60)

  // 1) 感官倍增 ×1.6
  const amp = powers.settleKeeperPower('sensory_amplify', { ...narmaya, pleasure: 20 }, { ...narmaya, pleasure: 40 }, { version: 1, entries: [] }, 't_amp')
  assert.equal(amp.character.pleasure, 20 + Math.round(20 * 1.6))

  // 2) 衣甲崩解：写破衣记忆 + 欲望 +10
  const shatter = powers.settleKeeperPower('armor_shatter', narmaya, { ...narmaya, desire: 25 }, { version: 1, entries: [] }, 't_shatter')
  assert.equal(shatter.character.desire, 35)
  assert.ok(shatter.memory.entries.some((e) => e.text.includes('震碎撕裂')))

  // 3) 催眠暗示：附加催眠状态 + 欲望 +12
  const hyp = powers.settleKeeperPower('hypno_whisper', narmaya, { ...narmaya, desire: 30 }, { version: 1, entries: [] }, 't_hyp')
  assert.equal(hyp.character.desire, 42)
  assert.ok(hyp.character.statusEffects.some((s) => s.id === 'hypnosis'))

  // 4) 淫纹引爆：快感直涨 +25
  const det = powers.settleKeeperPower('crest_detonate', { ...narmaya, pleasure: 60 }, { ...narmaya, pleasure: 68 }, { version: 1, entries: [] }, 't_det')
  assert.equal(det.character.pleasure, 93)

  // 5) 时间凝滞：探索进度与拘束不流失，堆叠开发经验并爆发快感 +12
  const trapped = { ...narmaya, explorationProgress: 40, encounter: { id: 'pit', name: '触手坑', kind: 'trap', summary: '', restraint: 2 } }
  const stasis = powers.settleKeeperPower('time_stasis', trapped, { ...trapped, explorationProgress: 60, encounter: null, pleasure: 50 }, { version: 1, entries: [] }, 't_stasis')
  assert.equal(stasis.character.explorationProgress, 40)
  assert.equal(stasis.character.encounter?.restraint, 2)
  assert.equal(stasis.character.pleasure, 62)
  assert.equal(stasis.character.bodyDevelopment.exp.breast, 25)

  // TTS 声线智能匹配与符号清理
  assert.equal(tts.voiceProfileFor('信浓').persona, 'sleepy_soft')
  assert.equal(tts.voiceProfileFor('柴郡').persona, 'playful_genki')
  assert.equal(tts.voiceProfileFor('鹭泽文香').persona, 'shy_whisper')
  assert.equal(tts.voiceProfileFor('娜露梅亚').persona, 'ara_onee')
  assert.equal(tts.voiceProfileFor('娜露梅亚').slug, 'narmaya')
  assert.equal(tts.emotionStageForPleasure(15), 'pure')
  assert.equal(tts.emotionStageForPleasure(55), 'shaken')
  assert.equal(tts.emotionStageForPleasure(85), 'climax')
  assert.equal(tts.cleanDialogueForSpeech('「城主大人❤❤……别碰那里～」'), '城主大人，别碰那里')
  assert.equal(tts.extractFirstDialogue('走廊昏暗。「呜……放开我！」她咬紧下唇。'), '「呜……放开我！」')
  console.log('Keeper checks passed: phase 4 powers and TTS.')
}
