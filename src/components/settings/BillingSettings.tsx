import { useEffect, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import * as db from '../../services/chat/db.js'
import { selectSession, useChatStore } from '../../services/chat/store.js'
import { addMessageUsage, emptyUsageTotals, fmtCost, fmtTokens, type UsageTotals } from '../../services/chat/usage.js'
import {
  loadUsageLedger,
  summarizeUsage,
  type UsageKind,
  type UsageLedgerEntry,
} from '../../services/chat/usageLedger.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { closeSettings } from './settingsDialogState.js'
import styles from './BillingSettings.module.css'

type BillingRow = {
  summary: SessionSummary
  messages: number
  totals: UsageTotals
}

/** 预估账单：汇总所有本机会话的回复用量，不产生模型调用。 */
const KIND_LABEL: Record<UsageKind, TranslationKey> = {
  chat: 'billingKindChat',
  memory: 'billingKindMemory',
  continuity: 'billingKindContinuity',
  profile: 'billingKindProfile',
  import: 'billingKindImport',
  other: 'billingKindOther',
}

type Period = 'today' | '7d' | 'all'

export const BillingSettings = () => {
  const t = useTranslate()
  const summaries = useChatStore((state) => state.sessions)
  const [rows, setRows] = useState<BillingRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [period, setPeriod] = useState<Period>('today')
  const [ledger, setLedger] = useState<UsageLedgerEntry[]>([])
  useEffect(() => {
    setLedger(loadUsageLedger())
  }, [refresh])
  const since =
    period === 'today'
      ? new Date().setHours(0, 0, 0, 0)
      : period === '7d'
        ? Date.now() - 7 * 24 * 3600_000
        : 0
  const breakdown = summarizeUsage(ledger, { since })
  const recent = breakdown.entries.slice(0, 12)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      const state = useChatStore.getState()
      const next: BillingRow[] = []
      for (const summary of summaries) {
        const session = state.sessionCache[summary.id] ?? (await db.loadSession(summary.id))
        if (!session) {
          continue
        }
        let totals = emptyUsageTotals()
        let messages = 0
        for (const message of session.messages) {
          if (message.role !== 'assistant' || !message.usage) {
            continue
          }
          messages += 1
          totals = addMessageUsage(totals, message)
        }
        next.push({ summary, messages, totals })
      }
      if (active) {
        setRows(next.sort((a, b) => b.totals.cost - a.totals.cost || b.summary.updatedAt - a.summary.updatedAt))
        setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [summaries, refresh])

  const total = rows.reduce(
    (sum, row) => ({
      tokens: sum.tokens + row.totals.total,
      cost: sum.cost + row.totals.cost,
      messages: sum.messages + row.messages,
    }),
    { tokens: 0, cost: 0, messages: 0 }
  )

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <div>
          <div className={styles.title}>{t('billingTitle')}</div>
          <p className={styles.hint}>{t('billingDescription')}</p>
        </div>
        <Button
          size="s"
          variant="outlined"
          disabled={loading}
          onClick={() => setRefresh((value) => value + 1)}
        >
          {loading ? t('billingLoading') : t('billingRefresh')}
        </Button>
      </div>

      <div className={styles.cards}>
        <div className={styles.card}>
          <span>{t('billingTotalCost')}</span>
          <strong>{fmtCost(total.cost)}</strong>
        </div>
        <div className={styles.card}>
          <span>{t('billingTotalTokens')}</span>
          <strong>{fmtTokens(total.tokens)}</strong>
        </div>
        <div className={styles.card}>
          <span>{t('billingSessions')}</span>
          <strong>{rows.length}</strong>
        </div>
      </div>

      <div className={styles.sectionTitle}>
        {t('billingBreakdownTitle')}
        <span className={styles.periodTabs}>
          {(['today', '7d', 'all'] as Period[]).map((item) => (
            <button
              key={item}
              type="button"
              className={item === period ? styles.periodTabActive : styles.periodTab}
              onClick={() => setPeriod(item)}
            >
              {t(item === 'today' ? 'billingPeriodToday' : item === '7d' ? 'billingPeriod7d' : 'billingPeriodAll')}
            </button>
          ))}
        </span>
      </div>
      {breakdown.byKind.length === 0 ? (
        <p className={styles.empty}>{t('billingEmpty')}</p>
      ) : (
        <div className={styles.list}>
          {breakdown.byKind.map((row) => (
            <div key={row.kind} className={styles.row}>
              <div className={styles.info}>
                <div className={styles.name}>{t(KIND_LABEL[row.kind])}</div>
                <div className={styles.meta}>
                  {t('billingCalls', { count: row.count })} · {fmtTokens(row.input + row.output)} tok
                  {row.cacheRead > 0 ? ` · ${t('billingCacheRead', { tokens: fmtTokens(row.cacheRead) })}` : ''}
                </div>
              </div>
              <div className={styles.cost}>{fmtCost(row.cost)}</div>
            </div>
          ))}
        </div>
      )}
      {recent.length > 0 ? (
        <>
          <div className={styles.sectionTitle}>{t('billingRecentTitle')}</div>
          <div className={styles.list}>
            {recent.map((entry) => (
              <div key={entry.id} className={styles.row}>
                <div className={styles.info}>
                  <div className={styles.name}>
                    {t(KIND_LABEL[entry.kind])} · {entry.sessionTitle || t('billingEntryNoSession')}
                  </div>
                  <div className={styles.meta}>
                    {new Date(entry.at).toLocaleString()} · {fmtTokens(entry.input + entry.output)} tok
                  </div>
                </div>
                <div className={styles.cost}>
                  {entry.cost === null ? t('billingCostUnknown') : fmtCost(entry.cost)}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <div className={styles.sectionTitle}>{t('billingPerSession')}</div>
      {loading ? (
        <p className={styles.empty}>{t('billingLoading')}</p>
      ) : rows.length === 0 ? (
        <p className={styles.empty}>{t('billingEmpty')}</p>
      ) : (
        <div className={styles.list}>
          {rows.map((row) => (
            <div key={row.summary.id} className={styles.row}>
              <div className={styles.info}>
                <div className={styles.name}>{row.summary.title || t('billingUntitled')}</div>
                <div className={styles.meta}>
                  {new Date(row.summary.updatedAt).toLocaleDateString()} · {t('billingMessages', {
                    count: row.messages,
                  })}{' '}
                  · {fmtTokens(row.totals.total)} tok
                </div>
              </div>
              <div className={styles.cost}>{fmtCost(row.totals.cost)}</div>
              <Button
                size="s"
                variant="outlined"
                onClick={() => {
                  selectSession(row.summary.id)
                  closeSettings()
                }}
              >
                {t('billingOpen')}
              </Button>
            </div>
          ))}
        </div>
      )}

      <p className={styles.note}>{t('billingNote')}</p>
    </div>
  )
}
