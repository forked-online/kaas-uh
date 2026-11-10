export type Cycle = 'Monthly' | 'Yearly'
export type Direction = 'in' | 'out'
export type MessageStatus = 'pending' | 'logged' | 'ignored' | 'duplicate'

/** Amounts are integer paise. Dates are local YYYY-MM-DD strings. */
export interface Category {
  id: string
  name: string
  color: string
  kind: Direction
  budget: number
}

export interface Txn {
  id: string
  type: Direction
  amount: number
  categoryId: string
  payee: string
  note: string
  date: string
  source: 'sms' | 'manual'
  messageId?: string
  debtId?: string
  subscriptionId?: string
  subscriptionPrevNext?: string
  subscriptionPrevAmount?: number
  refundOf?: string | null
  cashKind?: 'withdrawal' | 'spend' | 'adjustment-in' | 'adjustment-out' | null
  /** Set on the user's share entry of a shared expense. Deleting the entry deletes the whole expense. */
  sharedExpenseId?: string | null
  settlementId?: string | null
}

export interface Subscription {
  id: string
  name: string
  amount: number
  cycle: Cycle
  next: string
  anchorDay: number
  categoryId: string
  match: string
  active: boolean
}

/** A payee the user said "not now" to, with the amount and cycle that pattern had at that time. */
export interface SubscriptionDismissal {
  id: string
  key: string
  name: string
  amount: number
  cycle: Cycle
  dismissedAt: string
}

export interface DebtEvent {
  kind: 'lent' | 'asked' | 'repaid'
  date: string
  amount?: number
  txnId?: string
}

/** Someone the user lends to. Never the user, who is always 'me'. */
export interface Person {
  id: string
  name: string
  phone: string | null
  archivedAt: string | null
}

/** Shared members for its events. The user is implicit and never a member. */
export interface Group {
  id: string
  name: string
  memberIds: string[]
  archivedAt: string | null
}

/** In a group or standalone (`groupId` null). Dates are YYYY-MM-DD and optional; `budget` is paise. */
export interface GroupEvent {
  id: string
  groupId: string | null
  name: string
  memberIds: string[]
  startDate: string | null
  endDate: string | null
  budget: number | null
  simplify: boolean
  archivedAt: string | null
}

/** `person` mirrors the linked person's name, so older code and matching keep working. */
export interface Debt {
  id: string
  person: string
  personId: string | null
  match: string
  note: string
  nextAsk: string
  events: DebtEvent[]
}

/** `who` is 'me' or a person id. `weight` is kept for the shares method, so an edit can start from it. */
export interface Share {
  who: string
  amount: number
  weight?: number
}

/**
 * One bill in an event, paid by one person ('me' or a person id). Shares sum exactly to `total`, and the payer may be
 * outside them. Only the user's share is an entry (`txnId`), and only when it is above zero.
 */
export interface SharedExpense {
  id: string
  eventId: string
  paidBy: string
  total: number
  date: string
  payee: string
  note: string
  method: 'equal' | 'exact' | 'shares'
  shares: Share[]
  txnId: string | null
  messageId: string | null
}

/** A recorded transfer. eventId scopes standalone or unsimplified event settlements inside a group. */
export interface Settlement {
  id: string
  groupId: string | null
  eventId: string | null
  from: string
  to: string
  amount: number
  date: string
  note: string
  txnId: string | null
  messageId: string | null
}

export interface Message {
  id: string
  nativeId: string
  from: string
  body: string
  receivedAt: number
  status: MessageStatus
  amount: number
  type: Direction
  ref: string | null
  account: string | null
  payee: string
}

export interface Bill {
  id: string
  nativeId: string
  sender: string
  amount: number
  dueDate: string | null
  account: string | null
  status: 'pending-confirm' | 'active' | 'paid' | 'dismissed'
  receivedAt: number
  updatedAt: number
}

export interface Settings {
  lastScanMs: number
  lastScanSkipped: number
  lastBackupDate: string | null
  onboarded: boolean
  smsEnabled: boolean
  /** Reading starts here. Null means no start point was chosen, so nothing may be read. */
  smsStartMs: number | null
  smsPaused: boolean
  /** Set by "Resume from now". Approved senders aren't read before this. */
  smsSkipBeforeMs: number | null
  /** Core sender names, see domain/senders.ts. */
  approvedSenders: string[]
  /** Names the user said no to, so they aren't asked about twice. */
  declinedSenders: string[]
  /** Names seen since the last answer. */
  pendingSenders: string[]
  /** Native ids of deleted messages, so a rescan can't bring them back. No text. */
  /** The last scan couldn't list every new sender, so a bank may be hidden. */
  sendersCutOff: boolean
  forgottenSmsIds: string[]
  scanLog: ScanLogEntry[]
  billTrustedSenders: string[]
  billDeclinedSenders: string[]
  /** The next "still using this?" review. Null asks once a payment has appeared. */
  subReviewAt: string | null
  /** Set when an update migrated the data, until the user dismisses it. */
  lastUpgrade: UpgradeReport | null
}

/** Counts only, so it never holds anything a message said. Collection names are known ones, or 'other'. */
export interface UpgradeReport {
  from: number
  to: number
  at: number
  changed: Record<string, number>
}

/** Counts only, so it can never hold skipped text or anything about senders that aren't approved. */
export interface ScanLogEntry {
  at: number
  read: number
  kept: number
  skipped: number
}

export interface AppState {
  bills: Bill[]
  payeeAliases: PayeeAlias[]
  txns: Txn[]
  subs: Subscription[]
  subDismissals: SubscriptionDismissal[]
  debts: Debt[]
  people: Person[]
  groups: Group[]
  events: GroupEvent[]
  sharedExpenses: SharedExpense[]
  settlements: Settlement[]
  messages: Message[]
  categories: Category[]
  rules: Record<string, string>
  settings: Settings
}

export interface PayeeAlias {
  id: string
  name: string
  alias: string
}

export interface InboxMessage {
  id: string
  address: string
  body: string
  date: number
}

export interface SenderCount {
  name: string
  count: number
}

export type Decision =
  | { kind: 'cash'; note: string }
  | { kind: 'expense' | 'income'; categoryId: string; note: string; remember: boolean }
  | { kind: 'subscription'; subscriptionId: string; note: string }
  | { kind: 'lent'; debtId: string | null; person: string; personId?: string | null; askOn: string; note: string }
  | { kind: 'repaid'; debtId: string; note: string }

export type Suggestion =
  | { kind: 'cash' }
  | { kind: 'expense' | 'income'; categoryId: string | null; fromRule: boolean }
  | { kind: 'subscription'; subscriptionId: string }
  | { kind: 'lent'; debtId: string }
  | { kind: 'repaid'; debtId: string }
