import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { IconMenuOutline20 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'

/** 手机端在非聊天页面打开侧栏的入口；桌面端不渲染 */
export const SiderMenuButton = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  if (!isMobile) {
    return null
  }
  return (
    <IconButton
      size="xl"
      tone="primary"
      icon={<IconMenuOutline20 />}
      aria-label={t('expandSiderbarButton')}
      onClick={openMobileSider}
    />
  )
}
