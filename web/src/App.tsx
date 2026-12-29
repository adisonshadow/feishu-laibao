import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from '@/auth';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { AppShell } from '@/components/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { GroupsPage } from '@/pages/GroupsPage';
import { GroupDetailPage } from '@/pages/GroupDetailPage';
import { TasksPage } from '@/pages/TasksPage';
import { ArchivesPage } from '@/pages/ArchivesPage';
import { ConversationsPage } from '@/pages/ConversationsPage';
import { AutomationPage } from '@/pages/AutomationPage';
import { ConfigEntryRedirect, ConfigSectionPage } from '@/pages/ConfigPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

export default function App() {
  return (
    <AppErrorBoundary>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="groups" element={<GroupsPage />} />
          <Route path="groups/:id" element={<GroupDetailPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="archives" element={<ArchivesPage />} />
          <Route path="conversations" element={<ConversationsPage />} />
          <Route path="automation" element={<AutomationPage />} />
          <Route path="config" element={<ConfigEntryRedirect />} />
          <Route path="config/:section" element={<ConfigSectionPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="/404" element={<Navigate to="/not-found" replace />} />
      </Routes>
    </AppErrorBoundary>
  );
}
