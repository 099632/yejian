import { useEffect, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import styles from './Splash.module.css'

/** 开屏动画：跟随浅色/深色主题用浅蓝/深蓝柔和渐变，避免纯白刺眼，随后淡出到聊天界面 */
export const Splash = () => {
  const preference = useSettings((state) => state.themePreference)
  const [systemDark, setSystemDark] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    setSystemDark(media.matches)
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const fade = window.setTimeout(() => setLeaving(true), 700)
    const hide = window.setTimeout(() => setGone(true), 1350)
    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(hide)
    }
  }, [])

  if (gone) {
    return null
  }
  const dark = preference === 'dark' || (preference === 'system' && systemDark)
  const className = [styles.splash, dark ? styles.dark : styles.light, leaving ? styles.leaving : '']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={className} aria-hidden="true">
      <img className={styles.logo} src="./icon.svg" alt="" />
      <div className={styles.name}>夜笺</div>
      <div className={styles.tagline}>夜里，也有人说说话</div>
    </div>
  )
}
