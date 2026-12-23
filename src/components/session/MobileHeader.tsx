import type { ReactNode } from 'react'
import { IconDownloadOutline16, IconMenuOutline20 } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'
import { isInstalledApp } from '../../services/platform.js'
import styles from './MobileHeader.module.css'

/** 移动端顶栏：左侧菜单打开侧边栏；会话页右侧依次是笺外（会话设置）、上下文百分比 */
export const MobileHeader = ({
  title,
  identity,
  worldbook,
  mode,
  structure,
  context,
  onDoubleClick,
}: {
  title?: string
  /** 结构/对话切换（漫游、执笔） */
  structure?: ReactNode
  /** 角色/我的人设/作者注的合并入口 */
  identity?: ReactNode
  /** 世界书入口 chip */
  worldbook?: ReactNode
  /** 当前模式标记 */
  mode?: ReactNode
  /** 会话页右侧的上下文百分比；欢迎页不传 */
  context?: ReactNode
  /** 双击顶栏回到第一条消息 */
  onDoubleClick?: () => void
}) => {
  const t = useTranslate()
  return (
    <div className={styles.header} onDoubleClick={onDoubleClick}>
      <IconButton
        size="xl"
        tone="primary"
        className={styles.menu}
        icon={<IconMenuOutline20 />}
        aria-label={t('expandSiderbarButton')}
        onClick={openMobileSider}
      />
      {isInstalledApp() ? null : (
        <a className={styles.download} href="https://github.com/099632/yejian" target="_blank" rel="noopener noreferrer" aria-label={t('downloadApp')}>
          <IconDownloadOutline16 />
        </a>
      )}
      {title === undefined ? null : (
        <>
          <div className={styles.title}>{title}</div>
          {/* 右侧顺序：世界书最左，笺外（会话设置）倒数第二，上下文百分比最右；两者之间留出间距 */}
          <div className={styles.actions}>
            {worldbook}
            {mode}
            {structure}
            {identity}
            {context}
          </div>
        </>
      )}
    </div>
  )
}
