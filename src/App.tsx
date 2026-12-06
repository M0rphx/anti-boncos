import { useEffect, useState } from 'react';
import { activePeriod, formatPeriod } from './domain/period';
import { useStore } from './store';
import { useTheme } from './hooks/useTheme';
import { useToday } from './hooks/useToday';
import { Icon } from './components/icons';
import { AccountMenu } from './features/auth/AccountMenu';
import { LoginScreen } from './features/auth/LoginScreen';
import { useSync } from './store/sync';
import { Toast } from './components/Toast';
import { IconButton } from './components/ui';
import { CatatPage } from './features/catat/CatatPage';
import { Onboarding } from './features/onboarding/Onboarding';
import { Recovery } from './features/recovery/Recovery';
import { RincianPage } from './features/rincian/RincianPage';
import { RiwayatPage } from './features/riwayat/RiwayatPage';
import { TabunganPage } from './features/tabungan/TabunganPage';

const TABS = [
  ['catat', 'Catat'],
  ['rincian', 'Rincian'],
  ['tabungan', 'Tabungan'],
  ['riwayat', 'Riwayat'],
] as const;
type Tab = (typeof TABS)[number][0];

const readTab = (): Tab => TABS.find(([id]) => `#${id}` === window.location.hash)?.[0] ?? 'catat';

function useHashTab(): Tab {
  const [tab, setTab] = useState(readTab);
  useEffect(() => {
    const onChange = () => {
      setTab(readTab());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return tab;
}

export default function App() {
  const loadError = useStore((s) => s.loadError);
  const period = useStore((s) => activePeriod(s.data));
  const today = useToday();
  const tab = useHashTab();
  const { dark, toggle } = useTheme();
  const themeButton = <IconButton icon={dark ? 'sun' : 'moon'} label={dark ? 'Pakai tema terang' : 'Pakai tema gelap'} aria-pressed={dark} onClick={toggle} />;

  const cloud = useSync();
  useEffect(() => useSync.getState().init(), []);
  useEffect(() => {
    if (cloud.notice) useStore.getState().notify(cloud.notice.text);
  }, [cloud.notice]);

  if (loadError) return <Recovery />;
  if (cloud.configured && !cloud.ready) return <p className="grid min-h-dvh place-items-center text-sm text-muted">Memuat…</p>;
  if (cloud.configured && !cloud.email && !cloud.localOnly) return <LoginScreen />;
  if (!period && cloud.status === 'checking') return <p className="grid min-h-dvh place-items-center text-sm text-muted">Menyinkronkan data…</p>;
  if (!period) {
    return (
      <>
        <div className="fixed top-2 right-2 flex items-center gap-1">
          <AccountMenu />
          {themeButton}
        </div>
        <Onboarding today={today} />
        <Toast />
      </>
    );
  }

  const title = TABS.find(([id]) => id === tab)![1];

  return (
    <div className="min-h-dvh lg:pl-60">
      {/* Satu nav: bar bawah di mobile, sidebar di desktop. */}
      <nav
        aria-label="Menu utama"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:top-0 lg:right-auto lg:w-60 lg:border-t-0 lg:border-r lg:p-3"
      >
        <p className="hidden px-3 py-3 text-xl font-extrabold tracking-tight lg:block">Anti-Boncos</p>
        <ul className="grid grid-cols-4 lg:flex lg:flex-col lg:gap-1">
          {TABS.map(([id, label]) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={tab === id ? 'page' : undefined}
                className="flex h-16 flex-col items-center justify-center gap-1 text-xs font-semibold text-muted transition-colors duration-150 hover:text-ink aria-[current=page]:text-accent lg:h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-md lg:px-3 lg:text-sm lg:aria-[current=page]:bg-accent-soft"
              >
                <Icon name={id} />
                {label}
              </a>
            </li>
          ))}
        </ul>
        <div className="absolute inset-x-3 bottom-3 hidden items-center justify-between border-t border-line pt-2 lg:flex">
          <span className="pl-3 text-sm text-muted">{dark ? 'Tema gelap' : 'Tema terang'}</span>
          {themeButton}
        </div>
      </nav>

      <div className={`mx-auto max-w-6xl px-4 lg:px-8 lg:pb-8 ${tab === 'catat' ? 'pb-40' : 'pb-24'}`}>
        <header className="flex items-center justify-between gap-3 py-3 lg:py-6">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight lg:text-2xl">{title}</h1>
            <p className="text-sm text-muted">{formatPeriod(period)}</p>
          </div>
          <div className="flex items-center gap-1">
            <AccountMenu />
            <div className="lg:hidden">{themeButton}</div>
          </div>
        </header>
        <main>
          {tab === 'catat' && <CatatPage today={today} />}
          {tab === 'rincian' && <RincianPage today={today} />}
          {tab === 'tabungan' && <TabunganPage />}
          {tab === 'riwayat' && <RiwayatPage today={today} />}
        </main>
        <footer className="pt-6 pb-2 text-xs text-muted">Data tersimpan di browser ini saja. Export backup secara rutin.</footer>
      </div>
      <Toast />
    </div>
  );
}
