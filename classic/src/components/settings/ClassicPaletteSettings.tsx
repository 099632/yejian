import { useSyncExternalStore } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  getClassicAppearance,
  setClassicAppearance,
  subscribeClassicAppearance,
  type SkinId,
} from '../../services/classicAppearance.js'
import styles from './ClassicBeautifyPanels.module.css'

type Skin = {
  id: SkinId
  name: TranslationKey
  light: { bg: string; side: string; bubble: string; brand: string }
  dark: { bg: string; side: string; bubble: string; brand: string }
}

const SKINS: Skin[] = [
  { id: 'original', name: 'skinOriginal', light: { bg: '#ffffff', side: '#f9fafb', bubble: '#edf3fe', brand: '#4d6bfe' }, dark: { bg: '#151517', side: '#1b1b1c', bubble: '#2c2c2e', brand: '#679efe' } },
  { id: 'paper', name: 'skinPaper', light: { bg: '#f7f1e5', side: '#f2ebdd', bubble: '#ead9bf', brand: '#a8763e' }, dark: { bg: '#221f1a', side: '#1b1814', bubble: '#3a3328', brand: '#d0a166' } },
  { id: 'sakura', name: 'skinSakura', light: { bg: '#fdf4f6', side: '#fbeef2', bubble: '#f7dce6', brand: '#c96f8d' }, dark: { bg: '#241a1f', side: '#1d1519', bubble: '#402b34', brand: '#e79ab3' } },
  { id: 'seasalt', name: 'skinSeasalt', light: { bg: '#f2f7f7', side: '#ecf4f3', bubble: '#d8ecea', brand: '#3f8f8a' }, dark: { bg: '#14201f', side: '#101a19', bubble: '#243b39', brand: '#6fc0b9' } },
  { id: 'mocha', name: 'skinMocha', light: { bg: '#f6f1ec', side: '#f1e9e1', bubble: '#e9d9c9', brand: '#8b5e3c' }, dark: { bg: '#201a16', side: '#191410', bubble: '#3a2d24', brand: '#c99a6b' } },
  { id: 'celadon', name: 'skinCeladon', light: { bg: '#f2f6f2', side: '#ecf2ed', bubble: '#d9e8dc', brand: '#5c8d72' }, dark: { bg: '#151f19', side: '#111915', bubble: '#253b2e', brand: '#83b79a' } },
  { id: 'amber', name: 'skinAmber', light: { bg: '#f9f4e8', side: '#f5eeda', bubble: '#f0e0bf', brand: '#b07a2a' }, dark: { bg: '#241f15', side: '#1b1710', bubble: '#40351f', brand: '#e0ad5c' } },
  { id: 'mist', name: 'skinMist', light: { bg: '#f1f4f8', side: '#eaf0f5', bubble: '#dbe6f3', brand: '#5b7fa6' }, dark: { bg: '#171d24', side: '#12171c', bubble: '#263444', brand: '#8fb4dd' } },
  { id: 'mono', name: 'skinMono', light: { bg: '#f5f5f4', side: '#efefed', bubble: '#e2e2df', brand: '#3d3d3a' }, dark: { bg: '#161616', side: '#111111', bubble: '#2b2b2a', brand: '#cfcfcb' } },
]

export const ClassicPaletteSettings = () => {
  const t = useTranslate()
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)
  return (
    <div className={styles.panel}>
      <p className={styles.hint}>
        {t('beautifyPaletteHint')}
      </p>
      <div className={styles.grid}>
        {SKINS.map((skin) => {
          const active = extra.skin === skin.id
          return (
            <button
              key={skin.id}
              type="button"
              className={styles.skin}
              data-active={active ? 'true' : undefined}
              aria-pressed={active}
              onClick={() => setClassicAppearance({ skin: skin.id })}
            >
              <span className={styles.skinHead}>
                <span>{t(skin.name)}</span>
                {active ? <em>{t('beautifyPaletteActive')}</em> : null}
              </span>
              <span className={styles.mini}>
                <span className={styles.miniSide} style={{ background: skin.light.side }} />
                <span className={styles.miniMain} style={{ background: skin.light.bg }}>
                  <span className={styles.miniUser} style={{ background: skin.light.bubble }} />
                  <span className={styles.miniAi} style={{ background: skin.light.brand }} />
                  <span className={styles.miniAi} style={{ background: skin.light.brand }} />
                </span>
              </span>
              <span className={styles.mini}>
                <span className={styles.miniSide} style={{ background: skin.dark.side }} />
                <span className={styles.miniMain} style={{ background: skin.dark.bg }}>
                  <span className={styles.miniUser} style={{ background: skin.dark.bubble }} />
                  <span className={styles.miniAi} style={{ background: skin.dark.brand }} />
                  <span className={styles.miniAi} style={{ background: skin.dark.brand }} />
                </span>
              </span>
              <span className={styles.swatches}>
                {[skin.light.bg, skin.light.bubble, skin.light.brand, skin.dark.bg, skin.dark.bubble, skin.dark.brand].map((color) => (
                  <i key={color} style={{ background: color }} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <p className={styles.note}>{t('beautifyPaletteNote')}</p>
    </div>
  )
}
