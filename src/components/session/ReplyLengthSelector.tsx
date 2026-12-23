import { setSessionReplyMinChars } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { ReplyTargetPicker } from './ReplyTargetPicker.js'
import styles from './ReplyLengthSelector.module.css'

/** 本场目标字数：默认自然回应，可选「不限」/ 200 / 500 / 自定义 */
export const ReplyLengthSelector = ({ session }: { session: Session }) => {
  const value = session.replyMinChars
  return (
    <div className={styles.wrap}>
      <ReplyTargetPicker
        value={value}
        onChange={(next) => setSessionReplyMinChars(session.id, next)}
      />
    </div>
  )
}
