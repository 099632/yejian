import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { loadPack, loadSave } from '../../services/world/store.js'
import { forkSaveFromTurn } from '../../services/world/fork.js'
import { startBoundSession, useChatStore } from '../../services/chat/store.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { presentAtLocation, scheduleLocationOf } from '../../core/world/schedule.js'
import { ForkTree } from '../session/ForkTree.js'
import { showToast } from '../base/toastState.js'
import type {
  WorldCastMember,
  WorldLogEntry,
  WorldPack,
  WorldSave,
} from '../../core/world/types.js'
import type { Session } from '../../services/chat/types.js'
import styles from './WorldProgress.module.css'

type Block = {
  /** 拍数：从 1 开始 */
  index: number
  /** 这一块最后一条日志的位置（用来对上状态快照） */
  logEnd: number
  turn: number
  day: number
  slot: WorldLogEntry['slot']
  locationId: string
  action: string
  events: string[]
  narration: string[]
}

type Tab = 'beat' | 'cast' | 'map' | 'story'

const toBlocks = (log: WorldLogEntry[]): Block[] => {
  const blocks: Block[] = []
  let current: Block | null = null
  log.forEach((entry, index) => {
    if (entry.kind === 'player' || !current) {
      current = {
        index: blocks.length + 1,
        logEnd: index + 1,
        turn: entry.turn,
        day: entry.day,
        slot: entry.slot,
        locationId: entry.locationId,
        action: entry.kind === 'player' ? entry.text : '',
        events: [],
        narration: [],
      }
      blocks.push(current)
      if (entry.kind === 'player') {
        return
      }
    }
    current.logEnd = index + 1
    if (entry.kind === 'system') {
      current.events.push(entry.text)
    } else if (entry.kind === 'npc') {
      current.narration.push(entry.text)
    }
  })
  return blocks
}

const mainlineFlag = (hook: WorldPack['hooks'] extends (infer T)[] | undefined ? T : never) => {
  const effect = hook.effects.find((item) => item.op === 'flag' && item.key.startsWith('main.'))
  return effect?.key
}

/**
 * 漫游 · 进程视图：点右上角的书进来。
 * 四个页签：拍（每一拍一块）、人物、地图、剧情（主线进度 + 最近事件）。
 */
export const WorldProgress = ({
  session,
  onClose,
  onBackToChat,
}: {
  session: Session
  onClose: () => void
  onBackToChat: () => void
}) => {
  const t = useTranslate()
  const [save, setSave] = useState<WorldSave | null>(null)
  const [pack, setPack] = useState<WorldPack | null>(null)
  const [loading, setLoading] = useState(true)
  const [treeOpen, setTreeOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('beat')
  const [moving, setMoving] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const sessions = useChatStore((state) => state.sessions)

  useEffect(() => {
    if (!session.worldSaveId) {
      setLoading(false)
      return
    }
    const saveId = session.worldSaveId
    let alive = true
    setLoading(true)
    void (async () => {
      const loaded = await loadSave(saveId)
      if (!alive) {
        return
      }
      setSave(loaded ?? null)
      if (loaded) {
        const loadedPack = (await loadPack(loaded.packId)) ?? null
        if (alive) {
          setPack(loadedPack)
        }
      }
      if (alive) {
        setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [session.worldSaveId])

  const blocks = useMemo(() => toBlocks(save?.state.log ?? []), [save?.state.log])

  const slotLabels: Record<WorldLogEntry['slot'], string> = {
    morning: t('worldSlotMorning'),
    afternoon: t('worldSlotAfternoon'),
    evening: t('worldSlotEvening'),
    night: t('worldSlotNight'),
  }
  const placeName = (id: string) =>
    pack?.locations.find((location) => location.id === id)?.name ?? id

  const checkpoints = save?.state.checkpoints ?? []
  const canFork = checkpoints.length > 0

  /** 从这一拍开 IF 线：复制快照到新存档 + 新会话，原线保持不动 */
  const forkHere = async (block: Block) => {
    if (!session.worldSaveId) {
      return
    }
    const checkpoint = checkpoints.find((item) => item.logLength === block.logEnd)
    const result = checkpoint
      ? await forkSaveFromTurn(session.worldSaveId, checkpoint.logLength)
      : null
    if (!result) {
      showToast({ key: 'forkNoCheckpoint', type: 'error' })
      return
    }
    // 同一母线的 IF 线按顺序编号，标题不重复
    const siblings = sessions.filter((item) => item.forkedFrom === session.id)
    const title = `IF · ${save?.title ?? pack?.title ?? ''}${
      siblings.length > 0 ? ` (${siblings.length + 1})` : ''
    }`
    startBoundSession('world', {
      worldSaveId: result.id,
      title,
      forkedFrom: session.id,
      forkedFromTitle: session.title,
      forkPoint: checkpoint ? `turn:${checkpoint.turn}` : undefined,
    })
    showToast({ key: 'forkCreated' })
  }

  /** 地图页点地点直接移动：读进运行时 → 移动 → 重新读存档 */
  const moveTo = async (locationId: string) => {
    if (!session.worldSaveId || moving || locationId === save?.state.locationId) {
      return
    }
    setMoving(true)
    try {
      await useWorldStore.getState().openSave(session.worldSaveId)
      await useWorldStore.getState().moveTo(locationId)
      const next = await loadSave(session.worldSaveId)
      setSave(next ?? null)
    } finally {
      setMoving(false)
    }
  }

  const summarize = async () => {
    if (!session.worldSaveId || summarizing) {
      return
    }
    setSummarizing(true)
    try {
      await useWorldStore.getState().openSave(session.worldSaveId)
      await useWorldStore.getState().summarizeWorld()
      const next = await loadSave(session.worldSaveId)
      setSave(next ?? null)
    } finally {
      setSummarizing(false)
    }
  }

  if (loading) {
    return <div className={styles.empty}>{t('worldLoading')}</div>
  }

  const state = save?.state
  const members = (pack?.cast ?? []).filter((member) => member.enabled !== false)
  const presentIds = new Set(state && pack ? presentAtLocation(pack, state, state.locationId) : [])
  const currentLocation = pack?.locations.find((location) => location.id === state?.locationId)
  const roleLabel = (member: WorldCastMember) =>
    member.role === 'companion'
      ? t('worldRoleCompanion')
      : member.role === 'antagonist'
        ? t('worldRoleAntagonist')
        : member.role === 'resident'
          ? t('worldRoleResident')
          : t('worldRoleNpc')
  const memberPlace = (member: WorldCastMember) => {
    if (!state) {
      return member.home ?? ''
    }
    const scheduled = scheduleLocationOf(member, state.slot)
    return scheduled ?? member.home ?? ''
  }
  const memberActivity = (member: WorldCastMember) =>
    member.schedule?.find((entry) => entry.at === state?.slot)?.activity ?? ''
  const mainline = (pack?.hooks ?? []).filter((hook) => hook.id.startsWith('main-'))
  const mainlineRows = mainline.map((hook) => ({
    hook,
    done: Boolean(state?.flags[mainlineFlag(hook) ?? '']),
  }))
  const mainDone = mainlineRows.filter((row) => row.done).length
  const recentEvents = (state?.log ?? []).filter((entry) => entry.kind === 'system').slice(-12)

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'beat', label: t('worldTabBeats') },
    { id: 'cast', label: t('worldTabCast') },
    { id: 'map', label: t('worldTabLocations') },
    { id: 'story', label: t('worldTabStory') },
  ]

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <div>
          <div className={styles.title}>{t('progressTitle')}</div>
          <div className={styles.meta}>
            {save ? t('progressSummary', { days: save.state.day, turns: blocks.length }) : ''}
          </div>
        </div>
        <div className={styles.headerActions}>
          <Button size="s" variant="outlined" onClick={() => setTreeOpen(true)}>
            {t('forkTreeTitle')}
          </Button>
          <Button size="s" variant="outlined" onClick={onClose}>
            {t('progressBackToChat')}
          </Button>
        </div>
      </div>
      <div className={styles.tabs} role="tablist">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? styles.tabActive : styles.tab}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'beat' ? (
        blocks.length === 0 ? (
          <div className={styles.body}>
            <div className={styles.empty}>
              <p>{t('progressEmpty')}</p>
              <Button size="s" onClick={onBackToChat}>
                {t('progressBackToChat')}
              </Button>
            </div>
            <div className={styles.exampleLabel}>{t('progressEmptyHint')}</div>
            <div className={styles.dayGroup}>
              <div className={styles.dayHeader}>
                <span className={styles.dayBadge}>{t('progressSampleDay')}</span>
                <span className={styles.exampleTag}>{t('progressExampleTag')}</span>
              </div>
              <div className={styles.block}>
                <div className={styles.blockMeta}>
                  <span className={styles.turnBadge}>{t('progressTurn', { turn: 1 })}</span>
                  <span>{t('progressSampleTime')}</span>
                </div>
                <div className={styles.action}>
                  <span className={styles.actionLabel}>{t('progressYou')}</span>
                  {t('progressSampleAction')}
                </div>
                <div className={styles.event}>{t('progressSampleEvent')}</div>
                <p className={styles.narration}>{t('progressSampleNarration')}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className={styles.body}>
            {blocks.map((block, index) => {
              const isNewDay = index === 0 || blocks[index - 1].day !== block.day
              return (
                <div key={`${block.turn}-${block.index}`} className={styles.dayGroup}>
                  {isNewDay ? (
                    <div className={styles.dayHeader}>
                      <span className={styles.dayBadge}>
                        {t('progressDay', { day: block.day })}
                      </span>
                      <span className={styles.dayLine} />
                    </div>
                  ) : null}
                  <div className={styles.block}>
                    <div className={styles.blockMeta}>
                      <span className={styles.turnBadge}>
                        {t('progressTurn', { turn: block.index })}
                      </span>
                      <span>
                        {slotLabels[block.slot]}
                        {block.locationId ? ` · ${placeName(block.locationId)}` : ''}
                      </span>
                      {canFork ? (
                        <button
                          type="button"
                          className={styles.forkButton}
                          title={t('forkFromTurn')}
                          onClick={() => void forkHere(block)}
                        >
                          {t('forkShort')}
                        </button>
                      ) : null}
                    </div>
                    {block.action ? (
                      <div className={styles.action}>
                        <span className={styles.actionLabel}>{t('progressYou')}</span>
                        {block.action}
                      </div>
                    ) : null}
                    {block.events.map((event, eventIndex) => (
                      <div key={eventIndex} className={styles.event}>
                        {event}
                      </div>
                    ))}
                    {block.narration.map((text, narrationIndex) => (
                      <p key={narrationIndex} className={styles.narration}>
                        {text}
                      </p>
                    ))}
                  </div>
                </div>
              )
            })}
            <p className={styles.ruleHint}>{t('progressRuleHint')}</p>
          </div>
        )
      ) : null}

      {tab === 'cast' ? (
        <div className={styles.body}>
          <p className={styles.panelHint}>{t('worldCastHint')}</p>
          <div className={styles.castGrid}>
            {members.map((member) => {
              const place = memberPlace(member)
              const here =
                presentIds.has(member.id) || (state?.locationId && place === state.locationId)
              const affinity = state?.affinity?.[member.id]
              return (
                <div key={member.id} className={here ? styles.castHere : styles.castCard}>
                  <div className={styles.castTop}>
                    <span className={styles.castName}>{member.name}</span>
                    <span className={styles.roleTag}>{roleLabel(member)}</span>
                  </div>
                  <div className={styles.castMeta}>
                    {t('worldCastAt', { place: place ? placeName(place) : t('worldNobody') })}
                    {memberActivity(member) ? ` · ${memberActivity(member)}` : ''}
                  </div>
                  {here ? <div className={styles.castBadge}>{t('worldCastHere')}</div> : null}
                  <p className={styles.castText}>{member.persona.public}</p>
                  {pack?.rules.modules.affinity && typeof affinity === 'number' ? (
                    <div className={styles.affinity}>♥ {affinity}</div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {tab === 'map' ? (
        <div className={styles.body}>
          <p className={styles.panelHint}>{t('worldMapHint')}</p>
          {currentLocation ? (
            <div className={styles.mapHere}>
              {t('worldStructureHere')}：{currentLocation.name}
            </div>
          ) : null}
          <div className={styles.mapGrid}>
            {(pack?.locations ?? []).map((location) => {
              const people = state
                ? presentAtLocation(pack as WorldPack, state, location.id)
                    .map((id) => pack?.cast.find((member) => member.id === id)?.name)
                    .filter(Boolean)
                : []
              const here = state?.locationId === location.id
              return (
                <div key={location.id} className={here ? styles.mapHereCard : styles.mapCard}>
                  <div className={styles.castTop}>
                    <span className={styles.castName}>{location.name}</span>
                    {here ? (
                      <span className={styles.roleTag}>{t('worldStructureHere')}</span>
                    ) : null}
                  </div>
                  {location.description ? (
                    <p className={styles.castText}>{location.description}</p>
                  ) : null}
                  <div className={styles.castMeta}>
                    {t('worldPresent')}：{people.join('、') || t('worldNobody')}
                  </div>
                  {!here ? (
                    <Button
                      size="s"
                      variant="outlined"
                      disabled={moving}
                      onClick={() => void moveTo(location.id)}
                    >
                      {t('worldMapGo')}
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {tab === 'story' ? (
        <div className={styles.body}>
          <div className={styles.storySummary}>
            {t('worldStoryProgress', { done: mainDone, total: mainlineRows.length })}
          </div>
          <p className={styles.panelHint}>{t('worldStoryHint')}</p>
          <div className={styles.digestBox}>
            <div className={styles.digestHead}>
              <span>{t('worldDigest')}</span>
              <Button
                size="s"
                variant="outlined"
                disabled={summarizing}
                onClick={() => void summarize()}
              >
                {summarizing ? t('worldSummarizing') : t('worldSummarize')}
              </Button>
            </div>
            {state?.digest?.trim() ? (
              <p className={styles.digestText}>{state.digest}</p>
            ) : (
              <p className={styles.panelHint}>{t('worldDigestEmpty')}</p>
            )}
          </div>
          <div className={styles.storyList}>
            {mainlineRows.map(({ hook, done }, index) => (
              <div key={hook.id} className={done ? styles.storyDone : styles.storyRow}>
                <span className={styles.storyIndex}>{index + 1}</span>
                <span className={styles.storyText}>
                  <span className={styles.storyTitle}>{hook.title}</span>
                  <span className={styles.storyBrief}>{hook.narrative.brief}</span>
                </span>
                <span className={done ? styles.storyBadgeDone : styles.storyBadge}>
                  {done ? t('worldStoryDone') : t('worldStoryPending')}
                </span>
              </div>
            ))}
          </div>
          {recentEvents.length > 0 ? (
            <>
              <div className={styles.storySummary}>{t('worldStoryEvents')}</div>
              {recentEvents.map((event, index) => (
                <p key={`${event.turn}-${index}`} className={styles.storyEvent}>
                  {event.text}
                </p>
              ))}
            </>
          ) : null}
        </div>
      ) : null}

      {treeOpen ? <ForkTree session={session} onClose={() => setTreeOpen(false)} /> : null}
    </div>
  )
}
