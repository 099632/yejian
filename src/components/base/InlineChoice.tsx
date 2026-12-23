import { useState } from 'react'
import clsx from 'clsx'
import { IconCheckOutline16, IconChevronDownOutline14 } from './icons.js'
import styles from './InlineChoice.module.css'

export type InlineChoiceOption<T extends string> = {
  value: T
  label: string
  /** 一行解释，帮用户判断这个选项会改变什么 */
  description?: string
}

/**
 * 笺外里的「就地展开」选择器：点一行，选项在下面往下展开，选完立即保存。
 * 和 Select 的区别是它不使用浮层，不会在按钮旁边另开一个方块。
 */
export const InlineChoice = <T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string
  value: T
  options: InlineChoiceOption<T>[]
  onChange: (value: T) => void
  hint?: string
}) => {
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)

  return (
    <div className={styles.field}>
      <button
        type="button"
        className={clsx(styles.trigger, open && styles.triggerOpen)}
        aria-expanded={open}
        onClick={() => setOpen((next) => !next)}
      >
        <span className={styles.label}>{label}</span>
        <span className={styles.value}>{current?.label ?? '—'}</span>
        <span className={styles.chevron}>
          <IconChevronDownOutline14 />
        </span>
      </button>
      {open ? (
        <div className={styles.panel} role="radiogroup" aria-label={label}>
          {options.map((option) => {
            const active = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={clsx(styles.option, active && styles.optionActive)}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span className={styles.mark}>{active ? <IconCheckOutline16 /> : null}</span>
                <span className={styles.optionText}>
                  <span className={styles.optionLabel}>{option.label}</span>
                  {option.description ? (
                    <span className={styles.optionDescription}>{option.description}</span>
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  )
}
