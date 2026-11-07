import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ingestInbox, nextScanSince, pendingMessages, scanSince } from '../domain/ledger'
import type { AppState, InboxMessage } from '../domain/types'
import { clearOldExports } from '../native/files'
import { onReminderOpened, syncReminders } from '../native/reminders'
import { SmsInbox } from '../native/smsInbox'
import { localDb } from './localDb'
import { loadState, Writer, type Db } from './persist'
import { latestOnly } from './singleFlight'
import { openSqliteDb } from './sqliteDb'

const SCAN_PAGE = 2000
const FOREGROUND_SCAN_MS = 30_000

export type Screen =
  | 'onboard' | 'home' | 'review' | 'bulk' | 'activity' | 'add' | 'txn' | 'subs' | 'sub' | 'addSub'
  | 'debts' | 'debt' | 'addDebt' | 'insights' | 'settings' | 'export' | 'import'
export interface Route { screen: Screen; id?: string }

interface Store {
  state: AppState
  route: Route
  update(change: (s: AppState) => AppState, success?: string): boolean
  go(screen: Screen, id?: string): void
  back(): void
  tab(screen: Screen): void
  toast(message: string): void
  scan(): Promise<void>
}

const Context = createContext<Store | null>(null)
export const useStore = () => {
  const store = useContext(Context)
  if (!store) throw new Error('useStore must be inside AppStoreProvider')
  return store
}
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

export function AppStoreProvider({ children, render }: { children: ReactNode; render: (toast: string | null, saveError: string | null) => ReactNode }) {
  const [state, setState] = useState<AppState | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [stack, setStack] = useState<Route[]>([{ screen: 'home' }])
  const [toastText, setToastText] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const stateRef = useRef<AppState | null>(null)
  const writer = useRef<Writer | null>(null)
  const stackRef = useRef(stack)
  stackRef.current = stack
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const toast = useCallback((message: string) => {
    setToastText(message)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastText(null), 3000)
  }, [])

  const commit = useCallback((next: AppState) => {
    const prev = stateRef.current
    if (!prev || next === prev) return
    writer.current?.save(prev, next)
    stateRef.current = next
    setState(next)
    void syncReminders(next, Date.now()).catch((cause: unknown) => toast('Could not update reminders: ' + messageOf(cause)))
  }, [toast])

  const update = useCallback<Store['update']>((change, success) => {
    const current = stateRef.current
    if (!current) return false
    try {
      commit(change(current))
      if (success) toast(success)
      return true
    } catch (cause) {
      toast(messageOf(cause))
      return false
    }
  }, [commit, toast])

  const scan = useMemo(() => latestOnly(async () => {
    const current = stateRef.current
    if (!current?.settings.smsEnabled) return
    if ((await SmsInbox.checkPermissions()).sms !== 'granted') return
    const now = Date.now()
    const messages: InboxMessage[] = []
    // Oldest first in pages, so a very full inbox can't lose its older messages.
    let since = scanSince(current, now)
    for (;;) {
      const page = (await SmsInbox.read({ sinceMs: since, limit: SCAN_PAGE })).messages
      messages.push(...page)
      const last = page.at(-1)
      if (page.length < SCAN_PAGE || !last) break
      since = nextScanSince(since, last.date)
    }
    const latest = stateRef.current
    if (latest) commit(ingestInbox(latest, messages, now).state)
  }), [commit])

  const go = useCallback<Store['go']>((screen, id) => setStack((s) => [...s, { screen, id }]), [])
  const tab = useCallback<Store['tab']>((screen) => setStack([{ screen }]), [])
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : [{ screen: 'home' }])), [])

  const openReviewIfNeeded = useCallback(() => {
    const current = stateRef.current
    const top = stackRef.current.at(-1)?.screen
    if (current && pendingMessages(current).length > 0 && (top === 'home' || top === undefined)) setStack([{ screen: 'home' }, { screen: 'review' }])
  }, [])
  const scanAndAsk = useCallback(() => {
    scan().then(openReviewIfNeeded).catch((cause: unknown) => toast('Could not read messages: ' + messageOf(cause)))
  }, [scan, openReviewIfNeeded, toast])

  useEffect(() => {
    let active = true
    const start = async () => {
      const db: Db = Capacitor.isNativePlatform() ? await openSqliteDb() : localDb
      const loaded = await loadState(db, undefined, (cause) => setSaveError(messageOf(cause)))
      if (!active) return
      writer.current = new Writer(db, (cause) => setSaveError(messageOf(cause)))
      stateRef.current = loaded
      setState(loaded)
      void clearOldExports().catch((cause: unknown) => toast('Could not clear old exports: ' + messageOf(cause)))
      if (!loaded.settings.onboarded) setStack([{ screen: 'onboard' }])
      else scanAndAsk()
      void syncReminders(loaded, Date.now()).catch((cause: unknown) => toast('Could not update reminders: ' + messageOf(cause)))
    }
    start().catch((cause: unknown) => setFatal(messageOf(cause)))
    return () => {
      active = false
    }
  }, [scanAndAsk, toast])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    onReminderOpened((target) => {
      if (target === 'backup') setStack([{ screen: 'settings' }, { screen: 'export' }])
      if (target === 'debts' || target === 'subs') setStack([{ screen: target }])
    })
    const listeners = [
      NativeApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && stateRef.current?.settings.onboarded) scanAndAsk()
      }),
      NativeApp.addListener('backButton', () => {
        const stackNow = stackRef.current
        if (stackNow.length > 1) setStack(stackNow.slice(0, -1))
        else if (stackNow[0]?.screen !== 'home' && stackNow[0]?.screen !== 'onboard') setStack([{ screen: 'home' }])
        else void NativeApp.minimizeApp()
      }),
    ]
    return () => {
      for (const listener of listeners) void listener.then((l) => l.remove())
    }
  }, [scanAndAsk])

  // Catches payments made while the app stays open, without interrupting the current screen.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') scan().catch((cause: unknown) => toast('Could not read messages: ' + messageOf(cause)))
    }, FOREGROUND_SCAN_MS)
    return () => clearInterval(timer)
  }, [scan, toast])

  const route = stack.at(-1) ?? { screen: 'home' as const }
  const store = useMemo(
    () => (state ? { state, route, update, go, back, tab, toast, scan } : null),
    [state, route, update, go, back, tab, toast, scan],
  )

  if (fatal) {
    return (
      <main className="fatal" role="alert">
        <h1>Kaasu could not open your data</h1>
        <p>Nothing was changed. Restart the app. If this keeps happening, do not reinstall yet, because that would erase your data.</p>
        <pre>{fatal}</pre>
      </main>
    )
  }
  if (!store) return <div className="splash"><h2>Kaasu</h2><div className="sweep" /></div>
  return (
    <Context.Provider value={store}>
      {children}
      {render(toastText, saveError)}
    </Context.Provider>
  )
}
