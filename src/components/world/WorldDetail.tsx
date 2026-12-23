import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Toggle } from '../base/Toggle.js'
import type { WorldModuleId, WorldPack } from '../../core/world/types.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { WorldPackEditor } from './WorldPackEditor.js'
import { WorldMainlineDialog } from './WorldMainlineDialog.js'
import styles from './WorldDetail.module.css'

type Tab = 'cast' | 'locations' | 'activities' | 'hooks' | 'lore' | 'modules'

const TABS: {
  id: Tab
  label:
    | 'worldTabCast'
    | 'worldTabLocations'
    | 'worldTabActivities'
    | 'worldTabHooks'
    | 'worldTabLore'
    | 'worldTabModules'
}[] = [
  { id: 'cast', label: 'worldTabCast' },
  { id: 'locations', label: 'worldTabLocations' },
  { id: 'activities', label: 'worldTabActivities' },
  { id: 'hooks', label: 'worldTabHooks' },
  { id: 'lore', label: 'worldTabLore' },
  { id: 'modules', label: 'worldTabModules' },
]

/** 世界详情：按分类浏览世界包内容；模组开关可直接改并保存 */
export const WorldDetail = ({ pack, onBack }: { pack: WorldPack; onBack: () => void }) => {
  const t = useTranslate()
  const updatePack = useWorldStore((state) => state.updatePack)
  const [tab, setTab] = useState<Tab>('cast')
  const [query, setQuery] = useState('')
  const [editOpen, setEditOpen] = useState(false)
  const [mainlineOpen, setMainlineOpen] = useState(false)
  const modules = pack.rules.modules

  const toggleModule = (id: WorldModuleId) => {
    void updatePack(pack.id, {
      rules: { ...pack.rules, modules: { ...modules, [id]: !modules[id] } },
    })
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const lore = pack.lore ?? []
    if (!q) {
      return {
        cast: pack.cast,
        locations: pack.locations,
        hooks: pack.hooks ?? [],
        activities: pack.activities ?? [],
        lore,
      }
    }
    return {
      cast: pack.cast.filter((member) =>
        `${member.name} ${member.persona.public}`.toLowerCase().includes(q)
      ),
      locations: pack.locations.filter((location) =>
        `${location.name} ${location.description ?? ''}`.toLowerCase().includes(q)
      ),
      hooks: (pack.hooks ?? []).filter((hook) =>
        `${hook.title} ${hook.narrative.brief}`.toLowerCase().includes(q)
      ),
      activities: (pack.activities ?? []).filter((item) =>
        JSON.stringify(item).toLowerCase().includes(q)
      ),
      lore: lore.filter((entry) =>
        `${entry.title} ${entry.content} ${(entry.tags ?? []).join(' ')}`.toLowerCase().includes(q)
      ),
    }
  }, [pack, query])

  const activityLabel = (item: unknown) => {
    if (!item || typeof item !== 'object') {
      return String(item)
    }
    const record = item as Record<string, unknown>
    return String(record.title ?? record.name ?? record.id ?? '活动')
  }

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <Button size="s" variant="outlined" onClick={onBack}>
          ←
        </Button>
        <div className={styles.title}>{pack.title}</div>
        <input
          className={styles.search}
          value={query}
          placeholder={t('worldSearchPlaceholder')}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button size="s" variant="outlined" onClick={() => setEditOpen(true)}>
          {t('worldEdit')}
        </Button>
      </div>
      <div className={styles.tabs}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={clsx(styles.tab, tab === item.id && styles.tabActive)}
            onClick={() => setTab(item.id)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>
      <div className={styles.body} data-testid="world-detail-body">
        {tab === 'hooks' ? (
          <div style={{ marginBottom: 10 }}>
            <Button size="s" variant="outlined" onClick={() => setMainlineOpen(true)}>
              {t('worldAiMainline')}
            </Button>
          </div>
        ) : null}
        {tab === 'cast'
          ? filtered.cast.map((member) => (
              <div key={member.id} className={styles.card}>
                <div className={styles.cardTitle}>
                  {member.name}
                  <span className={styles.meta}>{member.role}</span>
                  <Toggle
                    label={t('worldCastEnabled')}
                    checked={member.enabled !== false}
                    onChange={(checked) =>
                      void updatePack(pack.id, {
                        cast: pack.cast.map((item) =>
                          item.id === member.id ? { ...item, enabled: checked } : item
                        ),
                      })
                    }
                  />
                </div>
                <p className={styles.text}>{member.persona.public}</p>
                <div className={styles.meta}>声音：{member.persona.speech}</div>
              </div>
            ))
          : null}
        {tab === 'locations'
          ? filtered.locations.map((location) => (
              <div key={location.id} className={styles.card}>
                <div className={styles.cardTitle}>{location.name}</div>
                {location.description ? (
                  <p className={styles.text}>{location.description}</p>
                ) : null}
              </div>
            ))
          : null}
        {tab === 'activities'
          ? filtered.activities.map((item, index) => (
              <div key={index} className={styles.card}>
                <div className={styles.cardTitle}>{activityLabel(item)}</div>
              </div>
            ))
          : null}
        {tab === 'hooks'
          ? filtered.hooks.map((hook) => (
              <div key={hook.id} className={styles.card}>
                <div className={styles.cardTitle}>
                  {hook.title}
                  <span className={styles.meta}>
                    {hook.once ? t('worldHookOnce') : ''} {hook.visibility ?? ''}
                  </span>
                </div>
                <p className={styles.text}>{hook.narrative.brief}</p>
                <div className={styles.meta}>
                  {hook.trigger.slot ? `${hook.trigger.slot} · ` : ''}
                  {hook.trigger.location ?? ''}
                  {hook.trigger.chance !== undefined
                    ? ` · ${Math.round(hook.trigger.chance * 100)}%`
                    : ''}
                </div>
              </div>
            ))
          : null}
        {tab === 'lore' ? (
          <>
            {pack.background?.trim() ? (
              <div className={styles.card}>
                <div className={styles.cardTitle}>{t('worldTabBackground')}</div>
                {pack.background
                  .split(/\n{2,}/)
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line, index) => (
                    <p key={index} className={styles.text}>
                      {line}
                    </p>
                  ))}
              </div>
            ) : null}
            {pack.rules.opening ? (
              <div className={styles.card}>
                <div className={styles.cardTitle}>{t('worldTabOpening')}</div>
                <p className={styles.text}>{pack.rules.opening}</p>
              </div>
            ) : null}
            {filtered.lore.map((entry) => (
              <div key={entry.id} className={styles.card}>
                <div className={styles.cardTitle}>
                  {entry.title}
                  {entry.tags?.length ? (
                    <span className={styles.meta}>{entry.tags.slice(0, 3).join(' · ')}</span>
                  ) : null}
                </div>
                {entry.content
                  .split(/\n{2,}/)
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line, index) => (
                    <p key={index} className={styles.text}>
                      {line}
                    </p>
                  ))}
              </div>
            ))}
            {pack.rules.taboos?.length ? (
              <div className={styles.card}>
                <div className={styles.cardTitle}>{t('worldTabTaboos')}</div>
                {pack.rules.taboos.map((taboo) => (
                  <p key={taboo} className={styles.text}>
                    · {taboo}
                  </p>
                ))}
              </div>
            ) : null}
            {filtered.lore.length === 0 && query.trim() ? (
              <div className={styles.empty}>{t('worldDetailEmpty')}</div>
            ) : null}
            <div className={styles.card}>
              <div className={styles.cardTitle}>{t('worldTabAbout')}</div>
              <p className={styles.text}>
                {t('worldAboutAuthor')}：{pack.author ?? '—'}
              </p>
              {pack.meta?.source ? (
                <p className={styles.text}>
                  {t('worldAboutSource')}：{pack.meta.source}
                </p>
              ) : null}
              {pack.meta?.license ? (
                <p className={styles.text}>
                  {t('worldAboutLicense')}：{pack.meta.license}
                </p>
              ) : null}
              {pack.meta?.tags?.length ? (
                <p className={styles.meta}>{pack.meta.tags.join(' · ')}</p>
              ) : null}
            </div>
          </>
        ) : null}
        {tab === 'modules' ? (
          <>
            {(['affinity', 'schedule', 'economy'] as WorldModuleId[]).map((id) => (
              <div key={id} className={styles.card}>
                <div className={styles.cardTitle}>
                  {t(
                    id === 'affinity'
                      ? 'worldModuleAffinity'
                      : id === 'schedule'
                        ? 'worldModuleSchedule'
                        : 'worldModuleEconomy'
                  )}
                  <Toggle label={id} checked={modules[id]} onChange={() => toggleModule(id)} />
                </div>
              </div>
            ))}
          </>
        ) : null}
        {tab !== 'modules' &&
        ((tab === 'cast' && filtered.cast.length === 0) ||
          (tab === 'locations' && filtered.locations.length === 0) ||
          (tab === 'hooks' && filtered.hooks.length === 0) ||
          (tab === 'activities' && filtered.activities.length === 0)) ? (
          <div className={styles.empty}>{t('worldDetailEmpty')}</div>
        ) : null}
      </div>
      <WorldPackEditor pack={pack} open={editOpen} onClose={() => setEditOpen(false)} />
      <WorldMainlineDialog pack={pack} open={mainlineOpen} onClose={() => setMainlineOpen(false)} />
    </div>
  )
}
