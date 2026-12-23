import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  FORMAT_PRESETS,
  formatPresetInstruction,
  getFormatPresetForSession,
  setFormatPresetForSession,
  type FormatPreset,
  type FormatPresetId,
} from '../../services/formatPresets.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './ClassicBeautifyPanels.module.css'

const GoodSample = ({ id }: { id: FormatPresetId }) => {
  if (id === 'letter') {
    return (
      <div className={styles.sampleLine}>
        <div>致 旅人：</div>
        <div>见字如面。窗外的雨还在下，我把灯留到了很晚。</div>
        <div>如果你明早还要赶路，记得带上门口的伞。</div>
        <div>—— 角色 · 23:15</div>
      </div>
    )
  }
  if (id === 'script') {
    return (
      <div className={styles.sampleLine}>
        <div>内景 · 旅店门厅 · 夜</div>
        <div>她收起伞，雨水顺着伞骨滴在石阶上。</div>
        <div className={styles.sampleName}>角色</div>
        <div>明早还要赶路吗？</div>
      </div>
    )
  }
  if (id === 'mindblock') {
    return (
      <div className={styles.sampleLine}>
        <div>「进来。」他没有抬头，把刀往桌上一搁。</div>
        <div className={styles.sampleName}>角色</div>
        <div>外面雨大。</div>
        <pre className={styles.raw}>{'```text\n我其实有点紧张，\n不敢抬头看他。\n```'}</pre>
      </div>
    )
  }
  if (id === 'minimal') {
    return (
      <div className={styles.sampleLine}>
        <div>她把伞靠在门边。</div>
        <div className={styles.sampleName}>角色</div>
        <div>明早还要赶路吗？</div>
      </div>
    )
  }
  return (
    <div className={styles.sampleLine}>
      <div>23:15</div>
      <div className={styles.sampleNarr}>她收起伞，回头看向门口。</div>
      <div className={styles.sampleName}>角色</div>
      <div>明早还要赶路吗？</div>
    </div>
  )
}

const BadSample = ({ id }: { id: FormatPresetId }) => (
  <pre className={styles.raw}>
    {id === 'letter'
      ? '致 旅人：\n见字如面。窗外的雨还在下……\n（落款和正文粘在一起）'
      : id === 'script'
        ? '内景·旅店门厅·夜 她收起伞。角色：明早还要赶路吗？\n（场景、动作、对白挤成一行）'
        : id === 'mindblock'
          ? '```text\n剧情地点：长乐宫·后院浴池\n(剧情和状态面板都被包进框里了)\n```\n（心理活动没有用代码块，或者框里塞了剧情）'
          : id === 'minimal'
            ? '（旁白写了三百字，人物一直没开口）\n她把伞靠在门边，想起许多年前……'
          : '> `她收起伞，回头看向门口。`\n角色\n|明早还要赶路吗？\n（模型漏了空行，反引号没有闭合）'}
  </pre>
)

export const ClassicFormatPresets = () => {
  const t = useTranslate()
  const sessionId = useChatStore((state) => state.activeId)
  const [preview, setPreview] = useState<FormatPreset | null>(null)
  const [current, setCurrent] = useState<FormatPresetId | null>(() =>
    getFormatPresetForSession(sessionId)
  )

  useEffect(() => {
    setCurrent(getFormatPresetForSession(sessionId))
  }, [sessionId])

  const apply = (preset: FormatPreset) => {
    if (!sessionId) {
      showToast(t('formatPresetNoSession'))
      return
    }
    setFormatPresetForSession(sessionId, preset.id)
    setCurrent(preset.id)
    showToast(t('formatPresetApplied'))
  }

  const clear = () => {
    if (!sessionId) {
      return
    }
    setFormatPresetForSession(sessionId, null)
    setCurrent(null)
    showToast(t('formatPresetCleared'))
  }

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t('formatPresetHint')}</p>
      {current ? (
        <div className={styles.packPreview}>
          <div>
            <b>{t('formatPresetActive')}</b>
            <span>{t(FORMAT_PRESETS.find((item) => item.id === current)?.name ?? 'formatPresetNarration')}</span>
          </div>
          <div className={styles.packActions}>
            <Button size="s" variant="outlined" onClick={clear}>
              {t('formatPresetClear')}
            </Button>
          </div>
        </div>
      ) : null}
      <div className={styles.presetList}>
        {FORMAT_PRESETS.map((preset) => (
          <div key={preset.id} className={styles.preset}>
            <div className={styles.presetTop}>
              <b>{t(preset.name)}</b>
              {current === preset.id ? <span>{t('formatPresetInUse')}</span> : null}
            </div>
            <p>{t(preset.desc)}</p>
            <div className={styles.presetActions}>
              <Button size="s" variant="outlined" onClick={() => setPreview(preset)}>
                {t('formatPresetPreview')}
              </Button>
              <Button size="s" onClick={() => apply(preset)} disabled={!sessionId}>
                {t('formatPresetApply')}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <p className={styles.note}>{t('formatPresetDisabledNote')}</p>
      {preview ? (
        <div className={styles.panel}>
          <div className={styles.backRow}>
            <Button size="s" variant="outlined" onClick={() => setPreview(null)}>
              {t('formatPresetBack')}
            </Button>
            <b>{t(preview.name)}</b>
          </div>
          <div className={styles.previewPair}>
            <div className={styles.pane}>
              <span className={styles.paneLabel}>{t('formatPresetGood')}</span>
              <GoodSample id={preview.id} />
            </div>
            <div className={styles.pane} data-warn="true">
              <span className={styles.paneLabel}>{t('formatPresetBad')}</span>
              <BadSample id={preview.id} />
            </div>
          </div>
          <p className={styles.note}>{t('formatPresetMockNote')}</p>
          <p className={styles.note}>{formatPresetInstruction(preview.id)}</p>
        </div>
      ) : null}
    </div>
  )
}
