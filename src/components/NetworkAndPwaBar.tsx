import { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { isMedianApp } from '../services/medianBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function NetworkAndPwaBar() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);

  const runningInsideMedian = isMedianApp();

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      await installEvent.userChoice;
    } finally {
      setInstallEvent(null);
    }
  };

  return (
    <>
      {isOffline && (
        <div
          role="alert"
          className="bg-amber-600 text-white px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Sem conexão com a internet. Algumas atualizações de corrida serão retomadas ao reconectar.</span>
        </div>
      )}

      {!runningInsideMedian && installEvent && !dismissedInstall && (
        <div className="bg-[#0A0D14] text-white px-4 py-2.5 text-xs flex items-center justify-between gap-3 border-b border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="truncate">
              Instale o <strong>PiraMobi Beta</strong> na tela inicial do seu celular.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8]"
            >
              Instalar
            </button>
            <button
              type="button"
              aria-label="Dispensar instalação"
              onClick={() => setDismissedInstall(true)}
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
