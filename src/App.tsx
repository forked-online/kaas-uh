import { AppStoreProvider, useStore, type Screen } from './store/AppStore'
import { ExportScreen, ImportScreen, SettingsScreen } from './ui/dataScreens'
import { ActivityScreen, AddScreen, BulkScreen, HomeScreen, OnboardScreen, QuickAddScreen, ReviewScreen, TxnScreen } from './ui/moneyScreens'
import { SmsSetupScreen, SmsStoredScreen, TriageScreen } from './ui/smsScreens'
import { PayeeScreen } from './ui/payeeScreen'
import { BillsScreen } from './ui/billsScreen'
import { PeopleScreen, PersonScreen } from './ui/peopleScreens'
import { EventScreen, EventsScreen, GroupScreen } from './ui/eventScreens'
import { AddDebtScreen, AddSubScreen, CalendarScreen, DebtScreen, DebtsScreen, InsightsScreen, SubReviewScreen, SubScreen, SubsScreen } from './ui/trackScreens'

const SCREENS: Record<Screen, () => React.JSX.Element | null> = {
  onboard: OnboardScreen, home: HomeScreen, review: ReviewScreen, bulk: BulkScreen, activity: ActivityScreen, add: AddScreen, quickAdd: QuickAddScreen, txn: TxnScreen,
  subs: SubsScreen, sub: SubScreen, addSub: AddSubScreen, subReview: SubReviewScreen, debts: DebtsScreen, debt: DebtScreen, addDebt: AddDebtScreen,
  insights: InsightsScreen, calendar: CalendarScreen, settings: SettingsScreen, export: ExportScreen, import: ImportScreen,
  smsSetup: SmsSetupScreen, triage: TriageScreen, smsStored: SmsStoredScreen,
  payee: PayeeScreen, bills: BillsScreen, people: PeopleScreen, person: PersonScreen, events: EventsScreen, group: GroupScreen, event: EventScreen,
}

function Current() {
  const { route } = useStore()
  const Component = SCREENS[route.screen]
  return <Component key={route.screen + (route.id ?? '')} />
}

export function App() {
  return (
    <div className="phone">
      <AppStoreProvider
        render={(toast, saveError) => (
          <>
            {saveError && <div className="savefail" role="alert">Changes are not saving: {saveError}</div>}
            {toast && <div className="toast" role="status">{toast}</div>}
          </>
        )}
      >
        <Current />
      </AppStoreProvider>
    </div>
  )
}
