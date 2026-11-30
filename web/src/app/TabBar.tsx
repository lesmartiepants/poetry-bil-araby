import { Link, useLocation, useSearch } from 'wouter';
import { Bookmark, Compass, Mark, Person } from '@ds/icons';
import { activeTab, useTabPress, type TabKey } from '@components/navigation';
import { useLongPress } from './useLongPress';
import { DEV_PANEL_ENABLED } from '@components/devlog';
import { useDevPanel } from '../features/shell/devPanelState';

const TABS: { key: TabKey; href: string; label: string; icon: (on: boolean) => JSX.Element }[] = [
  { key: 'journey', href: '/journey', label: 'Journey', icon: (on: boolean) => <Mark size={22} colour={on ? '#17140D' : 'currentColor'} weight={1.1} /> },
  { key: 'explore', href: '/explore', label: 'Explore', icon: () => <Compass /> },
  { key: 'library', href: '/library', label: 'Library', icon: () => <Bookmark /> },
  { key: 'you', href: '/you', label: 'You', icon: () => <Person /> },
];

/** In the reader the bar follows the scroll (readerVisible); `raised` lifts it over the fan's scrim so it stays the way out. */
export function TabBar({ readerVisible, raised }: { readerVisible?: boolean; raised?: boolean } = {}) {
  const inReader = readerVisible !== undefined;
  const classes = ['tabbar', inReader && 'tabbar--reader', readerVisible && 'tabbar--reader-visible', raised && 'tabbar--raised'];
  const inert = readerVisible === false ? { inert: '' } : {};
  const [loc] = useLocation();
  // The tab a place lights: the reader belongs to the tab that opened it; Search from the Library is the Library's (11.1).
  const query = useSearch();
  const lit = activeTab(loc, query);
  const press = useTabPress();
  const toggle = useDevPanel((s) => s.toggleTab);
  const longPress = useLongPress(toggle, 800);
  return (
    <nav aria-label="Main" aria-hidden={readerVisible === false || undefined} className={classes.filter(Boolean).join(' ')} {...inert} {...(DEV_PANEL_ENABLED ? longPress : undefined)} data-testid="tabbar">
      {TABS.map((t) => {
        const on = lit === t.key;
        const current = on ? (inReader ? 'location' : 'page') : undefined;
        return (
          <Link key={t.key} href={t.href} className="tabbar__tab" aria-label={t.label} aria-current={current}
            onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); press(t.key); }}>
            {t.icon(on)}{on && t.label.toUpperCase()}
          </Link>
        );
      })}
    </nav>
  );
}
