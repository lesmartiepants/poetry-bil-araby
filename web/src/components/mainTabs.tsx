import type { ReactNode } from 'react';
import { Bookmark, Compass, Mark, Person } from '@ds/icons';
import { SelectionInk, useSlidingSelection } from '@ds/selection';
import type { TabKey } from './navigation';

const tabs = [
  { key: 'journey', label: 'Journey', icon: Mark },
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'library', label: 'Library', icon: Bookmark },
  { key: 'you', label: 'You', icon: Person },
] as const;

type RenderTab = (tab: TabKey, label: string, selected: boolean, children: ReactNode) => ReactNode;

export function MainTabs({ selected, renderTab }: { selected: TabKey | null; renderTab?: RenderTab }) {
  const index = tabs.findIndex(tab => tab.key === selected);
  const rail = useSlidingSelection<HTMLDivElement>(index, true);

  return (
    <div ref={rail} className="main-tabs selection selection--fit" data-no-selection={index < 0 ? '' : undefined}>
      <SelectionInk label={tabs[index]?.label}>
        {tabs.map(({ key, label, icon: Icon }, i) => (
          <span key={key} className="main-tabs__item" data-selection-ink data-current={index === i}>
            <Icon size={22} />
            <span className="selection__label">{label}</span>
          </span>
        ))}
      </SelectionInk>
      {tabs.map(({ key, label, icon: Icon }, i) => {
        const children = <><Icon size={22} /><span className="selection__label">{label}</span></>;
        return renderTab
          ? renderTab(key, label, i === index, children)
          : <span key={key} className="main-tabs__item" data-selection-item data-current={i === index}>{children}</span>;
      })}
    </div>
  );
}
