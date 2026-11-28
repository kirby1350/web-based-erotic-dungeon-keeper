'use client'

import { Bug, DoorOpen, Flame, Layers, Lock, Settings, Sparkles, Swords, type LucideIcon } from 'lucide-react'
import { RACE_INFO } from '@/lib/types'
import { buyUpgrade, quickStarterSetup, roomModOnFloor, upgradeCost, WARDEN_ROLES, wardenBondedWith, wardenOnFloor, type IntruderFate, type KeeperSave, type UpgradeKey } from '@/lib/keeper'
import { playEssenceChime } from '@/lib/sound-fx'
import { FateActions } from '@/components/fate-actions'
import { StatePortrait } from '@/components/state-portrait'

interface KeepHallProps {
  keep: KeeperSave
  onKeep: (keep: KeeperSave) => void
  onEnter: () => void
  onResume: (id: string) => void
  onSettle: (id: string, fate: IntruderFate) => void
  onOpenTraps: () => void
  onOpenMonsters: () => void
  onOpenCollection: () => void
  onOpenArchive: () => void
  onOpenDungeon: () => void
  onOpenSettings: () => void
}

const UPGRADES: { key: UpgradeKey; label: string; max: number; hint: string; icon: LucideIcon }[] = [
  { key: 'trapSlots', label: '陷阱栏位', max: 6, hint: '同时启用的机关上限', icon: Swords },
  { key: 'monsterSlots', label: '魔物栏位', max: 4, hint: '同时驻守的眷属上限', icon: Bug },
  { key: 'depth', label: '地下城深度', max: 10, hint: '向下开拓的迷宫层数', icon: Layers },
  { key: 'monsterRank', label: '魔物强度', max: 5, hint: '眷属拘束与侵犯烈度', icon: Flame },
  { key: 'intruderSlots', label: '在狱格子', max: 3, hint: '可同时扣押的猎物数', icon: Lock },
]

export function KeepHall({ keep, onKeep, onEnter, onResume, onSettle, onOpenTraps, onOpenMonsters, onOpenCollection, onOpenArchive, onOpenDungeon, onOpenSettings }: KeepHallProps) {
  const placedTraps = keep.traps.filter((trap) => trap.placed).length
  const placedMonsters = keep.monsters.filter((monster) => monster.placed).length
  const full = keep.roster.length >= keep.progress.intruderSlots
  return (
    <div className="min-h-screen p-4 lg:p-8">
      <div className="max-w-5xl lg:max-w-6xl mx-auto space-y-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl lg:text-4xl font-bold gold-text tracking-widest">地下城城主</h1>
            <p className="text-sm text-muted-foreground mt-2 max-w-xl leading-relaxed">
              高傲的剑士、圣女与舰娘将踏入你的领地。以陷阱、魔物与亲手调教榨取淫髓，扩建深渊楼层与专属囚笼。
            </p>
          </div>
          <button type="button" onClick={onOpenSettings} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-secondary text-xs text-muted-foreground hover:text-foreground transition-colors">
            <Settings className="w-3.5 h-3.5" />设置
          </button>
        </header>

        <div className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start">
        <div className="space-y-6 min-w-0">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block max-w-xs flex-1">
            <span className="text-[11px] tracking-widest text-muted-foreground">深渊名号</span>
            <input
              value={keep.dungeonName}
              maxLength={24}
              onChange={(event) => onKeep({ ...keep, dungeonName: event.target.value })}
              className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
            />
          </label>
          <div className="rounded-xl border border-primary/45 bg-gradient-to-br from-amber-950/35 via-card to-card px-4 py-2 shadow-[0_0_16px_rgba(234,179,8,0.12)]">
            <p className="text-[11px] tracking-widest text-primary flex items-center gap-1"><Sparkles className="w-3 h-3" />淫髓</p>
            <p className="text-2xl font-bold tabular-nums gold-text">{keep.progress.essence}</p>
          </div>
        </div>

        <section className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {UPGRADES.map((item) => {
            const value = keep.progress[item.key]
            const cost = upgradeCost(keep.progress, item.key)
            const affordable = cost != null && keep.progress.essence >= cost
            const Icon = item.icon
            return (
              <button
                key={item.key}
                type="button"
                disabled={!affordable}
                onClick={() => {
                  const next = buyUpgrade(keep, item.key)
                  if (next !== keep) playEssenceChime()
                  onKeep(next)
                }}
                className={`rounded-xl border bg-card p-3 text-left transition-all ${
                  affordable
                    ? 'border-primary/55 shadow-[0_0_14px_rgba(234,179,8,0.14)] hover:border-primary hover:bg-primary/5'
                    : 'border-border disabled:opacity-65'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Icon className="w-3.5 h-3.5 text-primary/80" />{item.label}</span>
                  <span className="font-bold tabular-nums text-foreground">{value}/{item.max}</span>
                </div>
                <div className="mt-2 flex gap-0.5" aria-hidden>
                  {Array.from({ length: item.max }, (_, idx) => (
                    <span key={idx} className={`h-1.5 flex-1 rounded-full ${idx < value ? 'bg-primary' : 'bg-secondary'}`} />
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">{item.hint}</p>
                <p className={`text-[11px] mt-1.5 font-medium ${cost == null ? 'text-emerald-300/90' : affordable ? 'text-primary' : 'text-muted-foreground'}`}>
                  {cost == null ? '✦ 已满级' : affordable ? `✦ 消耗 ${cost} 淫髓升级` : `需 ${cost} 淫髓`}
                </p>
              </button>
            )
          })}
        </section>

        <div className="grid gap-3 lg:grid-cols-2">
        {keep.roster.map((entry) => (
          <section key={entry.id} className="dungeon-border rounded-xl bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-14 h-18 rounded-lg overflow-hidden border border-border bg-secondary flex-shrink-0">
                <StatePortrait character={entry.character} className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{entry.station} · {RACE_INFO[entry.character.race]?.label ?? entry.character.race}</p>
                <p className="font-bold gold-text text-lg truncate">{entry.character.name}</p>
                <p className="text-[11px] text-muted-foreground">快感 {entry.character.pleasure} · 欲望 {entry.character.desire ?? 0} · 第 {entry.character.floor ?? 1} 层</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => onResume(entry.id)} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-bold glow-btn">继续调教</button>
              <FateActions character={entry.character} onSettle={(fate) => onSettle(entry.id, fate)} />
            </div>
          </section>
        ))}

        <button
          type="button"
          onClick={onEnter}
          disabled={full}
          className="group relative w-full h-full overflow-hidden dungeon-border rounded-xl bg-gradient-to-br from-rose-950/35 via-card to-amber-950/20 p-6 text-left disabled:opacity-50 hover:border-primary/70 transition-all"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs tracking-widest text-primary inline-flex items-center gap-1.5">
              <DoorOpen className="w-4 h-4" />城门异动
            </p>
            <span className="rounded-full border border-primary/35 bg-primary/10 px-2.5 py-0.5 text-[10px] text-amber-200 tabular-nums">
              在狱 {keep.roster.length}/{keep.progress.intruderSlots}
            </span>
          </div>
          <p className="text-2xl font-bold gold-text mt-1.5 group-hover:translate-x-0.5 transition-transform">迎接入侵者</p>
          <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
            {full
              ? `在狱栏位已满（${keep.roster.length}/${keep.progress.intruderSlots}）。请先将狱中猎物收押、玩坏或放逐，或扩建在狱格子。`
              : `推开沉重石门，看看今天是哪位高傲猎物踏入了你的深渊领地。`}
          </p>
        </button>
        </div>

        <div className="dungeon-border rounded-xl bg-card p-4" data-testid="dungeon-card">
          <button type="button" onClick={onOpenDungeon} className="w-full text-left">
            <p className="text-xs tracking-widest text-primary">迷宫防线</p>
            <p className="text-lg font-bold mt-1">布置 · 工房 · 图鉴</p>
            <p className="text-sm text-muted-foreground mt-1">已布防陷阱 {placedTraps}/{keep.progress.trapSlots} · 驻守魔物 {placedMonsters}/{keep.progress.monsterSlots} · 库存共 {keep.traps.length + keep.monsters.length} 件 · 眷属阶位 Lv{keep.progress.monsterRank}/5</p>
          </button>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <button type="button" onClick={onOpenDungeon} className="px-3 py-1 rounded-md border border-border hover:border-primary/40 transition-colors">布置地城</button>
            <button type="button" onClick={onOpenTraps} className="px-3 py-1 rounded-md border border-border hover:border-primary/40 transition-colors">陷阱工房</button>
            <button type="button" onClick={onOpenMonsters} className="px-3 py-1 rounded-md border border-border hover:border-primary/40 transition-colors">魔物工房</button>
            {placedTraps + placedMonsters === 0 && (
              <button
                type="button"
                data-testid="quick-starter-setup"
                onClick={() => onKeep(quickStarterSetup(keep))}
                className="px-3 py-1 rounded-md border border-primary/50 bg-primary/10 text-primary font-bold hover:bg-primary/20 transition-colors"
              >
                一键布设首层连携防线（催情花园 + 触手看守）
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <button type="button" onClick={onOpenCollection} className="dungeon-border rounded-xl bg-card p-4 text-left hover:border-primary/50 transition-colors">
            <p className="text-xs text-muted-foreground">收藏室</p>
            <p className="text-lg font-bold mt-1">{keep.collection.length} 人</p>
            <p className="text-xs text-muted-foreground mt-2">安置已收押与玩坏的战利品。可更换专属囚笼隔栏观赏，或推门进去调教。</p>
          </button>
          <button type="button" onClick={onOpenArchive} className="dungeon-border rounded-xl bg-card p-4 text-left hover:border-primary/50 transition-colors">
            <p className="text-xs text-muted-foreground">档案册</p>
            <p className="text-lg font-bold mt-1">猎物名录</p>
            <p className="text-xs text-muted-foreground mt-2">查阅已落网猎物的调教履历、敏感死穴，以及尚未踏足此地的潜在目标。</p>
          </button>
        </div>
        </div>
        <DungeonOverview keep={keep} />
        </div>
      </div>
    </div>
  )
}

/** 桌面右栏：地下城总览——各层布置、栏位、在狱的人 */
function DungeonOverview({ keep }: { keep: KeeperSave }) {
  const floors = keep.floors.slice(0, keep.progress.depth)
  return (
    <aside className="dungeon-border rounded-xl bg-card p-4 space-y-4 lg:sticky lg:top-4" data-testid="dungeon-overview">
      <div>
        <p className="text-[11px] tracking-widest text-primary">地下城总览</p>
        <p className="text-lg font-bold gold-text mt-0.5 truncate">{keep.dungeonName || '无名淫狱'}</p>
        <p className="text-[11px] text-muted-foreground mt-1">淫髓 {keep.progress.essence} · 深度 {keep.progress.depth} · 魔物强度 {keep.progress.monsterRank}/5</p>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        {[
          ['陷阱', keep.traps.filter((t) => t.placed).length, keep.progress.trapSlots],
          ['魔物', keep.monsters.filter((m) => m.placed).length, keep.progress.monsterSlots],
          ['在狱', keep.roster.length, keep.progress.intruderSlots],
        ].map(([label, used, cap]) => (
          <div key={label} className="rounded-lg bg-secondary/60 py-1.5">
            <p className="text-sm font-bold tabular-nums">{used}/{cap}</p>
            <p className="text-[10px] text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <p className="text-[11px] tracking-widest text-muted-foreground">楼层布防图</p>
        <ol className="space-y-1">
          {floors.map((floor, i) => {
            const here = keep.roster.filter((r) => (r.character.floor ?? 1) === i + 1)
            const traps = floor.trapIds.map((id) => keep.traps.find((t) => t.id === id)?.name).filter(Boolean)
            const monsters = floor.monsterIds.map((id) => keep.monsters.find((m) => m.id === id)?.name).filter(Boolean)
            const warden = wardenOnFloor(keep, i + 1)
            const roomMod = roomModOnFloor(keep, i + 1)
            const activeChar = keep.roster.find((r) => r.id === keep.activeId)?.character ?? keep.roster[0]?.character
            const bonded = Boolean(wardenBondedWith(warden, activeChar))
            return (
              <li key={i} className="rounded-md border border-border px-2 py-1.5">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-primary tabular-nums">{i + 1}</span>
                  <span className="font-bold truncate">{floor.name}</span>
                  {roomMod && (
                    <span className="rounded border border-purple-400/40 bg-purple-500/15 px-1.5 py-0.2 text-[9px] text-purple-200 truncate" title={roomMod.summary}>
                      {roomMod.name}
                    </span>
                  )}
                  <span className="ml-auto flex -space-x-1">
                    {here.map((r) => <StatePortrait key={r.id} character={r.character} variant="avatar" className="w-5 h-5 rounded-full border border-background" />)}
                  </span>
                </div>
                {(traps.length > 0 || monsters.length > 0 || warden) ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {traps.map((n) => <span key={`t-${n}`} className="inline-flex items-center gap-0.5 text-[10px] text-amber-200/90"><Swords className="w-2.5 h-2.5" />{n}</span>)}
                    {monsters.map((n) => <span key={`m-${n}`} className="inline-flex items-center gap-0.5 text-[10px] text-rose-200/90"><Bug className="w-2.5 h-2.5" />{n}</span>)}
                    {warden && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-fuchsia-200 bg-fuchsia-500/10 border border-fuchsia-400/30 rounded-full px-1.5 py-0.2">
                        <StatePortrait character={warden.character} variant="avatar" className="w-3.5 h-3.5 rounded-full" />
                        <span>{WARDEN_ROLES[warden.wardenRole ?? 'livestock'].label}·{warden.name}</span>
                        {bonded && <span className="text-amber-300 font-bold">⚡宿命羁绊</span>}
                      </span>
                    )}
                  </div>
                ) : <p className="mt-0.5 text-[10px] text-muted-foreground/60">尚未设防</p>}
              </li>
            )
          })}
        </ol>
      </div>
      {keep.recentFeed && keep.recentFeed.length > 0 && (
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-[11px] tracking-widest text-muted-foreground">收藏室近况</p>
          <ul className="space-y-1 text-[11px] text-amber-100/80">
            {keep.recentFeed.slice(0, 4).map((line, idx) => <li key={idx} className="leading-snug">· {line}</li>)}
          </ul>
        </div>
      )}
    </aside>
  )
}
