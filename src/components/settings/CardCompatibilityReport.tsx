import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { useTranslate } from '../../i18n/index.js'
import type { CardCompatibility } from '../../services/plugins/compat.js'

const FEATURES = [
  ['characterBook', 'cardsCompatFeatureCharacterBook'],
  ['regex', 'cardsCompatFeatureRegex'],
  ['variables', 'cardsCompatFeatureVariables'],
  ['statusBar', 'cardsCompatFeatureStatusBar'],
  ['html', 'cardsCompatFeatureHtml'],
  ['tavernHelper', 'cardsCompatFeatureTavernHelper'],
] as const

/** 导入卡/点“卡体检”后展示：哪些能力有、哪些要开插件、哪些不支持。 */
export const CardCompatibilityReport = ({
  cardName,
  report,
  onClose,
  onEnable,
}: {
  cardName: string
  report: CardCompatibility
  onClose: () => void
  onEnable: () => void
}) => {
  const t = useTranslate()
  const levelKey =
    report.level === 'full'
      ? 'cardsCompatLevelFull'
      : report.level === 'partial'
        ? 'cardsCompatLevelPartial'
        : 'cardsCompatLevelUnsupported'

  const stateOf = (key: (typeof FEATURES)[number][0]) => {
    if (key === 'html' || key === 'tavernHelper') {
      return 'cardsCompatStateUnsupported'
    }
    return 'cardsCompatStateSupported'
  }

  return (
    <Modal
      title={t('cardsCompatTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="s" onClick={onClose}>
            {t('cardsCompatClose')}
          </Button>
          {report.plugins.length > 0 ? (
            <Button size="s" onClick={onEnable}>
              {t('cardsCompatEnable')}
            </Button>
          ) : null}
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ fontWeight: 600 }}>{cardName || t('cardsCompatUntitled')}</div>
        <div>{t(levelKey)}</div>
        {report.level === 'full' ? <div>{t('cardsCompatNone')}</div> : null}
        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
          {FEATURES.filter(([key]) => report.features[key]).map(([key, label]) => (
            <li key={key}>
              {t(label)}：{t(stateOf(key))}
            </li>
          ))}
        </ul>
        {report.plugins.length > 0 ? (
          <div style={{ opacity: 0.75, fontSize: 12 }}>{t('cardsCompatEnableHint')}</div>
        ) : null}
      </div>
    </Modal>
  )
}
