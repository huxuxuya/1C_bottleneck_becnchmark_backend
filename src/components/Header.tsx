import { GitCompareArrows, LogOut, ShieldCheck } from 'lucide-react';

export type ActiveTab = 'catalog' | 'compare' | 'api' | 'moderation';

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  userEmail: string | null;
  isAdmin: boolean;
  authLoading: boolean;
  pendingCount: number | null;
  compareCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Header({
  activeTab,
  onSelectTab,
  userEmail,
  isAdmin,
  authLoading,
  pendingCount,
  compareCount,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  return (
    <header className="bg-white border-b border-slate-200">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('catalog')}
          className="text-lg font-bold tracking-tight text-slate-900 hover:text-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Облако замеров 1С
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Основная навигация" className="hidden md:flex items-center gap-6">
          <button
            type="button"
            onClick={() => onSelectTab('catalog')}
            aria-current={activeTab === 'catalog' ? 'page' : undefined}
            className={`py-5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              activeTab === 'catalog'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            Каталог замеров
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('compare')}
            aria-current={activeTab === 'compare' ? 'page' : undefined}
            className={`py-5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              activeTab === 'compare'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <GitCompareArrows className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <span>
              Сравнение{compareCount > 0 ? ` (${compareCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('api')}
            aria-current={activeTab === 'api' ? 'page' : undefined}
            className={`py-5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              activeTab === 'api'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            HTTP API и 1С
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => onSelectTab('moderation')}
              aria-current={activeTab === 'moderation' ? 'page' : undefined}
              className={`py-5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                activeTab === 'moderation'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
              <span>
                На модерации
                {pendingCount !== null ? ` (${pendingCount})` : ''}
              </span>
            </button>
          )}
        </nav>

        {/* Zone 3: Single primary auth action */}
        <div className="flex items-center gap-3 shrink-0">
          {authLoading ? (
            <span className="text-xs text-slate-500 whitespace-nowrap">Проверка входа…</span>
          ) : userEmail ? (
            <div className="flex items-center gap-3">
              <span
                className="hidden sm:inline text-xs text-slate-600 truncate max-w-[180px]"
                title={userEmail}
              >
                {userEmail}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Выйти</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
            >
              Войти через Google
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden border-t border-slate-100 px-4 flex items-center gap-5 overflow-x-auto"
      >
        <button
          type="button"
          onClick={() => onSelectTab('catalog')}
          className={`py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            activeTab === 'catalog'
              ? 'border-blue-700 text-slate-900'
              : 'border-transparent text-slate-600'
          }`}
        >
          Каталог замеров
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('compare')}
          className={`py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            activeTab === 'compare'
              ? 'border-blue-700 text-slate-900'
              : 'border-transparent text-slate-600'
          }`}
        >
          Сравнение{compareCount > 0 ? ` (${compareCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('api')}
          className={`py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
            activeTab === 'api'
              ? 'border-blue-700 text-slate-900'
              : 'border-transparent text-slate-600'
          }`}
        >
          HTTP API и 1С
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => onSelectTab('moderation')}
            className={`py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'moderation'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600'
            }`}
          >
            На модерации{pendingCount !== null ? ` (${pendingCount})` : ''}
          </button>
        )}
      </nav>
    </header>
  );
}
