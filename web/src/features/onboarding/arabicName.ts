import { useEffect, useState } from 'react';
import { needsNameLookup, resolveArabicName } from '@core/logic/namePronunciation';

type NameLookup = Record<string, string>;

function localLookup(file: string) {
  let entries: NameLookup | undefined;
  let loading: Promise<NameLookup> | undefined;
  return {
    get entries() { return entries; },
    load() {
      loading ??= fetch(`${import.meta.env.BASE_URL}names/${file}`)
        .then((response) => {
          if (!response.ok) throw Error('Name lookup unavailable');
          return response.json() as Promise<NameLookup>;
        })
        .catch((): NameLookup => ({}))
        .then((data) => { entries = data; return data; });
      return loading;
    },
  };
}

// Shipped as fixed local assets. The typed name is never used in the request URL.
const pairs = localLookup('arabic-pairs.v1.json');
const pronunciations = localLookup('cmu-pronunciations.v1.json');
// TODO: Evaluate the full offline arabnamer model for names missing from both lookups.
// Benchmark accuracy and mobile cold start separately from this live greeting path.

export function prefetchArabicNames() {
  void pairs.load();
}

export function useArabicName(name: string) {
  const [resolved, setResolved] = useState({ input: '', arabic: '' });
  const ready = resolveArabicName(name, pairs.entries, pronunciations.entries);
  useEffect(() => {
    if (ready || pronunciations.entries || !needsNameLookup(name, pairs.entries)) return;
    let current = true;
    // Avoid loading the larger dictionary for incomplete input while the reader types.
    const timer = window.setTimeout(async () => {
      const namePairs = await pairs.load();
      if (!current) return;
      if (needsNameLookup(name, namePairs)) await pronunciations.load();
      if (current) setResolved({ input: name, arabic: resolveArabicName(name, namePairs, pronunciations.entries) });
    }, 240);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [name, ready]);
  return ready || (resolved.input === name ? resolved.arabic : '');
}
