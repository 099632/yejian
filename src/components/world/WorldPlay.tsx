import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { ModeChip } from '../session/ModeChip.js'
import { KnowledgePanel } from '../knowledge/KnowledgePanel.js'
import { SiderMenuButton } from '../session/SiderMenuButton.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { worldClockLabel } from '../../core/world/state.js'
import { setWorldSettings, useSettings } from '../../services/settings.js'
import styles from './World.module.css'

/** 一局漫游：状态行 + 叙事记录 + 行动输入 */
export const WorldPlay = () => {
  const t = useTranslate()
  const world = useWorldStore((state) => state.world)
  const pack = useWorldStore((state) => state.pack)
  const draft = useWorldStore((state) => state.draft)
  const streaming = useWorldStore((state) => state.streaming)
  const error = useWorldStore((state) => state.error)
  const send = useWorldStore((state) => state.send)
  const stop = useWorldStore((state) => state.stop)
  const closeSave = useWorldStore((state) => state.closeSave)
  const worldSettings = useSettings((state) => state.world)
  const [input, setInput] = useState('')
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [world?.log.length, draft])

  if (!world) {
    return <div className={styles.empty}>{t('worldLoading')}</div>
  }

  const placeName = (id: string) => pack?.locations.find((location) => location.id === id)?.name
  const submit = () => {
    const text = input.trim()
    if (!text || streaming) {
      return
    }
    setInput('')
    void send(text)
  }

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <SiderMenuButton />
        <button type="button" className={styles.back} onClick={closeSave}>
          ←
        </button>
        <ModeChip />
        <div className={styles.title}>{pack?.title ?? ''}</div>
        <span className={styles.meta}>{worldClockLabel(world, placeName)}</span>
        <Button size="s" variant="outlined" onClick={() => setKnowledgeOpen(true)}>
          {t('knowledgePanelTitle')}
        </Button>
        <Button
          size="s"
          variant="outlined"
          onClick={() =>
            setWorldSettings({
              outputStyle: worldSettings.outputStyle === 'narrative' ? 'hybrid' : 'narrative',
            })
          }
        >
          {worldSettings.outputStyle === 'narrative'
            ? t('worldStyleNarrative')
            : t('worldStyleHybrid')}
        </Button>
      </div>
      <KnowledgePanel
        open={knowledgeOpen}
        scope={world.scope}
        onClose={() => setKnowledgeOpen(false)}
      />
      <div className={styles.body} ref={listRef}>
        <div className={styles.log}>
          {world.log.length === 0 ? <div className={styles.empty}>{t('worldOpening')}</div> : null}
          {world.log.map((entry, index) => (
            <div
              key={`${entry.turn}-${index}`}
              className={
                entry.kind === 'player'
                  ? styles.player
                  : entry.kind === 'system'
                    ? styles.system
                    : styles.narrator
              }
            >
              {entry.text}
            </div>
          ))}
          {draft ? <div className={styles.narrator}>{draft}</div> : null}
          {error ? <div className={styles.error}>{error}</div> : null}
        </div>
      </div>
      <div className={styles.inputBar}>
        <textarea
          className={styles.input}
          value={input}
          placeholder={t('worldActionPlaceholder')}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
        />
        {streaming ? (
          <Button size="m" variant="outlined" onClick={stop}>
            {t('worldStop')}
          </Button>
        ) : (
          <Button size="m" disabled={!input.trim()} onClick={submit}>
            {t('worldSend')}
          </Button>
        )}
      </div>
    </div>
  )
}
