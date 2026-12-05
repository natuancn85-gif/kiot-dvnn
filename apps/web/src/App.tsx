import { lazy, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { ToastProvider } from '@kiot/ui'
import { Shell } from './layout/Shell'
import { MAIN_MENU, SETTINGS_MENU } from './lib/menu'
import { SessionProvider, useSession } from './lib/session'
import { ChooseBranchPage } from './pages/ChooseBranch'
import { LoginPage } from './pages/Login'
import { DashboardPage } from './features/reports/DashboardPage'
import { Forbidden, NotFoundPage, PlaceholderPage } from './pages/Simple'
import { FEATURE_ROUTES } from './features/routes'

const AccountPage = lazy(() =>
  import('./features/platform/AccountPage').then((m) => ({ default: m.AccountPage })),
)
const AuditPage = lazy(() => import('./features/platform/AuditPage').then((m) => ({ default: m.AuditPage })))
const BranchesPage = lazy(() =>
  import('./features/platform/BranchesPage').then((m) => ({ default: m.BranchesPage })),
)
const AlertsPage = lazy(() =>
  import('./features/platform/AlertsPage').then((m) => ({ default: m.AlertsPage })),
)
const NotificationsPage = lazy(() =>
  import('./features/platform/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
)
const PrintTemplatesPage = lazy(() =>
  import('./features/platform/PrintTemplatesPage').then((m) => ({ default: m.PrintTemplatesPage })),
)
const RolesPage = lazy(() => import('./features/platform/RolesPage').then((m) => ({ default: m.RolesPage })))
const SettingsPage = lazy(() =>
  import('./features/platform/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const UsersPage = lazy(() => import('./features/platform/UsersPage').then((m) => ({ default: m.UsersPage })))
const WarehousesPage = lazy(() =>
  import('./features/platform/WarehousesPage').then((m) => ({ default: m.WarehousesPage })),
)

/** Chặn trang khi không có quyền ở chi nhánh đang chọn. */
function Guard({ perm, children }: { perm?: string; children: ReactNode }) {
  const s = useSession()
  return !perm || s.can(perm) ? <>{children}</> : <Forbidden />
}

const PAGES: Record<string, ReactNode> = {
  '/settings/store': <SettingsPage />,
  '/settings/users': <UsersPage />,
  '/settings/roles': <RolesPage />,
  '/settings/branches': <BranchesPage />,
  '/settings/warehouses': <WarehousesPage />,
  '/settings/print-templates': <PrintTemplatesPage />,
  '/settings/audit-logs': <AuditPage />,
  ...FEATURE_ROUTES,
}

const menuItems = [...MAIN_MENU.flatMap((g) => g.items ?? []), ...SETTINGS_MENU]

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/choose-branch', element: <ChooseBranchPage /> },
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'alerts', element: <AlertsPage /> },
      { path: 'account', element: <AccountPage /> },
      ...menuItems.map((m) => ({
        path: m.to.slice(1),
        element: <Guard perm={m.perm}>{PAGES[m.to] ?? <PlaceholderPage title={m.label} />}</Guard>,
      })),
      ...Object.entries(FEATURE_ROUTES)
        .filter(([p]) => !menuItems.some((m) => m.to === p))
        .map(([p, el]) => ({ path: p.slice(1), element: el })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

export function App() {
  return (
    <ToastProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </ToastProvider>
  )
}
