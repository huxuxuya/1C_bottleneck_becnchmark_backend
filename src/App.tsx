import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { approveRun, fetchAuthMe, fetchRuns, rejectRun } from './api/client';
import { ApiDocsView } from './components/ApiDocsView';
import { CatalogView } from './components/CatalogView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type ActiveTab } from './components/Header';
import { ModerationView } from './components/ModerationView';
import { RunDetailModal } from './components/RunDetailModal';
import { auth, logOut, signInWithGoogle } from './firebase';
import type { BenchmarkRunCard } from './shared/types';

function AppShell() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('catalog');
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<BenchmarkRunCard | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const refreshPendingCount = useCallback(async (token: string) => {
    try {
      const data = await fetchRuns({ status: 'pending', limit: 200 }, token);
      setPendingCount(data.total);
    } catch {
      setPendingCount(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthNotice(null);

      if (!firebaseUser) {
        setIdToken(null);
        setIsAdmin(false);
        setPendingCount(null);
        setActiveTab((prev) => (prev === 'moderation' ? 'catalog' : prev));
        setAuthLoading(false);
        return;
      }

      try {
        const token = await firebaseUser.getIdToken();
        setIdToken(token);
        const me = await fetchAuthMe(token);
        setIsAdmin(me.isAdmin);
        if (me.isAdmin) {
          void refreshPendingCount(token);
        } else {
          setPendingCount(null);
          setActiveTab((prev) => (prev === 'moderation' ? 'catalog' : prev));
          setAuthNotice(
            `Вы вошли как ${firebaseUser.email}. Этот аккаунт не входит в список администраторов (ADMIN_EMAILS) — доступен просмотр публичного каталога.`
          );
        }
      } catch (err) {
        console.error('Auth verification failed:', err);
        setIsAdmin(false);
        setPendingCount(null);
      } finally {
        setAuthLoading(false);
      }
    });

    return unsubscribe;
  }, [refreshPendingCount]);

  async function handleSignIn() {
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось выполнить вход через Google.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthNotice(message);
      }
    }
  }

  async function handleSignOut() {
    setAuthNotice(null);
    await logOut();
  }

  function handleDataMutated() {
    setRefreshTrigger((prev) => prev + 1);
    if (isAdmin && idToken) {
      void refreshPendingCount(idToken);
    }
  }

  async function handleApproveFromModal(id: string) {
    if (!idToken) return;
    await approveRun(id, idToken);
    handleDataMutated();
  }

  async function handleRejectFromModal(id: string, reason: string) {
    if (!idToken) return;
    await rejectRun(id, idToken, reason);
    handleDataMutated();
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        userEmail={user?.email ?? null}
        isAdmin={isAdmin}
        authLoading={authLoading}
        pendingCount={pendingCount}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-7">
        {authNotice && (
          <div
            role="status"
            className="mb-5 px-4 py-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 flex items-center justify-between gap-4"
          >
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-slate-500 hover:text-slate-900 font-medium shrink-0"
            >
              Скрыть
            </button>
          </div>
        )}

        {activeTab === 'catalog' && (
          <CatalogView onInspectRun={setSelectedRun} refreshTrigger={refreshTrigger} />
        )}

        {activeTab === 'api' && <ApiDocsView onRunSubmitted={handleDataMutated} />}

        {activeTab === 'moderation' && isAdmin && idToken && (
          <ModerationView
            idToken={idToken}
            onInspectRun={setSelectedRun}
            onModerationChanged={handleDataMutated}
            refreshTrigger={refreshTrigger}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>Облако замеров 1С · Формат обмена BenchmarkRun/1</span>
          <span>1C Bottleneck Benchmark</span>
        </div>
      </footer>

      <RunDetailModal
        run={selectedRun}
        idToken={idToken}
        canModerate={isAdmin}
        onClose={() => setSelectedRun(null)}
        onApprove={handleApproveFromModal}
        onReject={handleRejectFromModal}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
