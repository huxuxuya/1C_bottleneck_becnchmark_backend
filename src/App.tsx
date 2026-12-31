import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { approveRun, deleteRun, fetchAuthMe, fetchRuns, rejectRun } from './api/client';
import { ApiDocsView } from './components/ApiDocsView';
import { CatalogView } from './components/CatalogView';
import { CompareView } from './components/CompareView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type ActiveTab } from './components/Header';
import { ModerationView } from './components/ModerationView';
import { RunDetailModal } from './components/RunDetailModal';
import { auth, logOut, signInWithGoogle } from './firebase';
import type { BenchmarkRunCard } from './shared/types';

function readCompareIdsFromUrl(): string[] {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('compare');
    if (!raw) return [];
    const unique: string[] = [];
    for (const part of raw.split(',')) {
      const id = part.trim();
      if (id && !unique.includes(id) && unique.length < 4) {
        unique.push(id);
      }
    }
    return unique;
  } catch {
    return [];
  }
}

function AppShell() {
  const [compareIds, setCompareIds] = useState<string[]>(() => readCompareIdsFromUrl());
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    readCompareIdsFromUrl().length >= 2 ? 'compare' : 'catalog'
  );
  const [catalogRuns, setCatalogRuns] = useState<BenchmarkRunCard[]>([]);

  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<BenchmarkRunCard | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Sync ?compare=id1,id2 into browser URL without reloading
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (compareIds.length > 0) {
        url.searchParams.set('compare', compareIds.join(','));
      } else {
        url.searchParams.delete('compare');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore in restricted environments
    }
  }, [compareIds]);

  // Preload approved catalog runs if user lands directly on ?compare=... so quick-add dropdown works
  useEffect(() => {
    if (catalogRuns.length > 0 || activeTab !== 'compare') return;
    fetchRuns({ status: 'approved', limit: 100 })
      .then((data) => setCatalogRuns(data.items))
      .catch(() => {
        // non-critical
      });
  }, [activeTab, catalogRuns.length]);

  const handleToggleCompare = useCallback((id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  }, []);

  const handleAddCompare = useCallback((id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id) || prev.length >= 4) return prev;
      return [...prev, id];
    });
  }, []);

  const handleRemoveCompare = useCallback((id: string) => {
    setCompareIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const handleClearCompare = useCallback(() => {
    setCompareIds([]);
  }, []);

  const handleSelectRuns = useCallback((ids: string[]) => {
    setCompareIds(ids.slice(0, 4));
  }, []);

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

  const handleRunsDeleted = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    setCompareIds((prev) => prev.filter((item) => !idSet.has(item)));
    setCatalogRuns((prev) => prev.filter((item) => !idSet.has(item.id)));
    setSelectedRun((prev) => (prev && idSet.has(prev.id) ? null : prev));
  }, []);

  async function handleDeleteFromModal(id: string) {
    if (!idToken) return;
    await deleteRun(id, idToken);
    handleRunsDeleted([id]);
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
        compareCount={compareIds.length}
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
          <CatalogView
            onInspectRun={setSelectedRun}
            refreshTrigger={refreshTrigger}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            onClearCompare={handleClearCompare}
            onOpenCompare={() => setActiveTab('compare')}
            onRunsLoaded={setCatalogRuns}
          />
        )}

        {activeTab === 'compare' && (
          <CompareView
            selectedIds={compareIds}
            allRuns={catalogRuns}
            idToken={idToken}
            onAddRun={handleAddCompare}
            onRemoveRun={handleRemoveCompare}
            onClearAll={handleClearCompare}
            onSelectRuns={handleSelectRuns}
            onInspectRun={setSelectedRun}
            onGoToCatalog={() => setActiveTab('catalog')}
          />
        )}

        {activeTab === 'api' && <ApiDocsView onRunSubmitted={handleDataMutated} />}

        {activeTab === 'moderation' && isAdmin && idToken && (
          <ModerationView
            idToken={idToken}
            onInspectRun={setSelectedRun}
            onModerationChanged={handleDataMutated}
            onRunsDeleted={handleRunsDeleted}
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
        isCompared={selectedRun ? compareIds.includes(selectedRun.id) : false}
        compareFull={compareIds.length >= 4}
        onToggleCompare={handleToggleCompare}
        onClose={() => setSelectedRun(null)}
        onApprove={handleApproveFromModal}
        onReject={handleRejectFromModal}
        onDelete={handleDeleteFromModal}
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
