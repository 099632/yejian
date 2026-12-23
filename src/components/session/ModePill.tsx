import type { ReactNode } from 'react'
import clsx from 'clsx'
import styles from './ModePill.module.css'

/** 统一的胶囊按钮：模式选择、世界库、成品库都用它，避免大小/颜色不一致 */
export const ModePill = ({
  children,
  onClick,
  active,
  title,
}: {
  children: ReactNode
  onClick?: () => void
  active?: boolean
  title?: string
}) => (
  <button
    type="button"
    className={clsx(styles.pill, active && styles.active)}
    title={title}
    onClick={onClick}
  >
    {children}
  </button>
)
