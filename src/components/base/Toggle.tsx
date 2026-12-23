import styles from './Toggle.module.css'

/** 通用开关：设置页与记忆面板共用，避免两处样式和状态表现不一致。 */
export const Toggle = ({
  checked,
  label,
  onChange,
  disabled,
}: {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
  disabled?: boolean
}) => (
  <label className={styles.switch}>
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
    <span />
  </label>
)
