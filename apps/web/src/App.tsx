import type { ReactNode } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { ToastProvider } from '@kiot/ui'
import { Shell } from './layout/Shell'
import { MAIN_MENU, SETTINGS_MENU } from './lib/menu'
import { SessionProvider, useSession } from './lib/session'
import { ChooseBranchPage } from './pages/ChooseBranch'
import { LoginPage } from './pages/Login'
import { DashboardPage } from './features/reports/DashboardPage'
import { Forbidden, NotFoundPage, PlaceholderPage } from './pages/Simple'
import { AccountPage } from './features/platform/AccountPage'
import { AuditPage } from './features/platform/AuditPage'
import { BranchesPage } from './features/platform/BranchesPage'
import { NotificationsPage } from './features/platform/NotificationsPage'
import { PrintTemplatesPage } from './features/platform/PrintTemplatesPage'
import { RolesPage } from './features/platform/RolesPage'
import { SettingsPage } from './features/platform/SettingsPage'
import { UsersPage } from './features/platform/UsersPage'
import { DevicesPage, WarehousesPage } from './features/platform/WarehousesPage'
import { FEATURE_ROUTES } from './features/routes'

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
  '/settings/devices': <DevicesPage />,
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
