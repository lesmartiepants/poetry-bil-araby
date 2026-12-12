import { useEffect, useState } from 'react';
import { resolvePage } from '@core/logic/prefs';
import type { Prefs } from '@core/types';

export function useResolvedPage(choices?: Pick<Prefs, 'page' | 'autoPage'>) {
  const [, setNow] = useState(() => new Date());
  const auto = choices?.autoPage;
  useEffect(() => {
    if (!auto) return;
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const time = new Date();
      setNow(time);
      const boundary = new Date(time);
      const hour = time.getHours();
      if (hour >= 18) boundary.setDate(time.getDate() + 1);
      boundary.setHours(hour >= 6 && hour < 18 ? 18 : 6, 0, 0, 0);
      timer = window.setTimeout(refresh, boundary.getTime() - time.getTime());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [auto]);
  return choices ? resolvePage(choices) : 'night';
}
