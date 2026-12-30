import { lazy, Suspense } from 'react';
import {
  BrowserRouter, Routes, Route, Navigate,
} from 'react-router-dom';
import AppShell from './components/layout/AppShell';
import RequireAuth from './components/auth/RequireAuth';
import AuthProvider from './store/AuthProvider';
import AppProvider from './store/AppProvider';
import { getRefreshToken } from './api/client';

// Pages are code-split so each route's JS loads on demand — the login screen
// no longer downloads the whole authenticated app up front.
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const VerifyPage = lazy(() => import('./pages/VerifyPage'));
const loadCalendar = () => import('./pages/CalendarPage');
const CalendarPage = lazy(loadCalendar);
// A returning user lands on the calendar, so fetch its code while the session restores.
if (getRefreshToken()) loadCalendar();
const ListsPage = lazy(() => import('./pages/ListsPage'));
const PagesPage = lazy(() => import('./pages/PagesPage'));
const PageEditor = lazy(() => import('./components/pages/PageEditor'));
const ItineraryPage = lazy(() => import('./pages/ItineraryPage'));
const ItineraryDetail = lazy(() => import('./components/itineraries/ItineraryDetail'));
const PollsPage = lazy(() => import('./pages/PollsPage'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const GroupsPage = lazy(() => import('./pages/GroupsPage'));
const GroupSettingsPage = lazy(() => import('./pages/GroupSettingsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const DemoPage = lazy(() => import('./pages/DemoPage'));

function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <BrowserRouter>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify" element={<VerifyPage />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route element={<RequireAuth />}>
                <Route element={<AppShell />}>
                  <Route index element={<CalendarPage />} />
                  <Route path="lists" element={<ListsPage />} />
                  <Route path="pages" element={<PagesPage />}>
                    <Route path=":pageId" element={<PageEditor />} />
                  </Route>
                  <Route path="itinerary" element={<ItineraryPage />}>
                    <Route path=":itineraryId" element={<ItineraryDetail />} />
                  </Route>
                  <Route path="polls" element={<PollsPage />} />
                  <Route path="chat" element={<ChatPage />} />
                  <Route path="groups" element={<GroupsPage />} />
                  <Route path="groups/:groupId/settings" element={<GroupSettingsPage />} />
                  <Route path="profile" element={<ProfilePage />} />
                </Route>
              </Route>
              {/* Any unmatched path (stale link, typo) lands on the app instead of a bare 404. */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AppProvider>
    </AuthProvider>
  );
}

export default App;
