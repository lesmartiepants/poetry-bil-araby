import { create } from 'zustand';
import { readJSON, writeJSON } from '@core/storage';

import { setDevLogOpen } from '@components/devlog';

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
  useDevPanel.setState({ tabVisible: readJSON<unknown>('dev.tabVisible', false) === true });
}
