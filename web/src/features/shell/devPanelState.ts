import { create } from 'zustand';
import { readJSON, writeJSON } from '@core/storage';

import { setDevLogEnabled, setDevLogOpen } from '@components/devlog';

interface S {
  tabVisible: boolean;
  open: 'none' | 'events' | 'report';
  setTabVisible: (visible: boolean) => void;
  setOpen: (o: S['open']) => void;
}
export const useDevPanel = create<S>((set) => ({
  tabVisible: false,
  open: 'none',
  setTabVisible: (visible) => {
    writeJSON('dev.tabVisible', visible);
    setDevLogEnabled(visible);
    if (!visible) {
      setDevLogOpen(false);
      set({ tabVisible: false, open: 'none' });
    } else {
      set({ tabVisible: true });
    }
  },
  setOpen: (open) => {
    setDevLogOpen(open !== 'none');
    set({ open });
  },
}));

export function restoreDevTab() {
  const tabVisible = readJSON<unknown>('dev.tabVisible', false) === true;
  setDevLogEnabled(tabVisible);
  useDevPanel.setState({ tabVisible });
}
