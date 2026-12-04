import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { useLenis } from './hooks/useLenis'
import AppLayout from './components/AppLayout'
import { HomeRedirect, RequireApproved, RequirePermission, RequireWorkspace } from './components/Guards'
import Login from './pages/Login'
import Pending from './pages/Pending'
import Overview from './pages/Overview'
import DataEntry from './pages/DataEntry'
import Import from './pages/Import'
import Reports from './pages/Reports'
import Quality from './pages/Quality'
import Users from './pages/admin/Users'
import Roles from './pages/admin/Roles'
import NotFound from './pages/NotFound'

export default function App() {
  useLenis()
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/pending" element={<Pending />} />

          <Route
            element={
              <RequireApproved>
                <AppLayout />
              </RequireApproved>
            }
          >
            <Route index element={<HomeRedirect />} />
            <Route path=":workspace">
              <Route index element={<RequireWorkspace><Overview /></RequireWorkspace>} />
              <Route path="overview" element={<RequireWorkspace><Overview /></RequireWorkspace>} />
              <Route path="entry" element={<RequireWorkspace need="edit"><DataEntry /></RequireWorkspace>} />
              <Route path="import" element={<RequireWorkspace need="import"><Import /></RequireWorkspace>} />
              <Route path="reports" element={<RequireWorkspace><Reports /></RequireWorkspace>} />
            </Route>
            <Route path="quality" element={<Quality />} />
            <Route path="admin/users" element={<RequirePermission perm="admin.manage"><Users /></RequirePermission>} />
            <Route path="admin/roles" element={<RequirePermission perm="admin.manage"><Roles /></RequirePermission>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
