import { Link, useLocation, useSearch } from 'wouter';
import { activeTab, useTabPress } from '@components/navigation';
import { MainTabs } from '@components/mainTabs';

/** In the reader the bar follows the scroll (readerVisible); raised lifts it over the fan's scrim. */
export function TabBar({ readerVisible, raised }: { readerVisible?: boolean; raised?: boolean } = {}) {
  const inReader = readerVisible !== undefined;
  const classes = ['tabbar', inReader && 'tabbar--reader', readerVisible && 'tabbar--reader-visible', raised && 'tabbar--raised'];
  const inert = readerVisible === false ? { inert: '' } : {};
  const [loc] = useLocation();
  const query = useSearch();
  const lit = activeTab(loc, query);
  const press = useTabPress();
  return (
    <nav aria-label="Main" aria-hidden={readerVisible === false || undefined} className={classes.filter(Boolean).join(' ')} {...inert} data-testid="tabbar">
      <MainTabs selected={lit} renderTab={(key, label, on, children) => (
        <Link key={key} href={`/${key}`} className="main-tabs__item tabbar__tab" data-selection-item data-current={on}
          aria-label={label} aria-current={on ? (inReader ? 'location' : 'page') : undefined}
          onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); press(key); }}>
          {children}
        </Link>
      )} />
    </nav>
  );
}
