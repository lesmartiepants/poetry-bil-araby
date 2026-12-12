type NameLookup = Readonly<Record<string, string>>;

// Established spellings for gaps or known pronunciation errors in the source data.
const overrides: NameLookup = {
  siraj: 'سراج', nour: 'نور', noor: 'نور', layla: 'ليلى', leila: 'ليلى', laila: 'ليلى',
  niamh: 'نيف', neev: 'نيف', siobhan: 'شيفون', rhys: 'ريس', aoife: 'إيفا',
  joaquin: 'خواكين', michael: 'مايكل', rachel: 'ريتشل', sofia: 'صوفيا',
  sophia: 'صوفيا', george: 'جورج',
};

const phones: NameLookup = {
  B: 'ب', CH: 'تش', D: 'د', DH: 'ذ', F: 'ف', G: 'غ', HH: 'ه', JH: 'ج',
  K: 'ك', L: 'ل', M: 'م', N: 'ن', NG: 'نغ', P: 'ب', R: 'ر', S: 'س',
  SH: 'ش', T: 'ت', TH: 'ث', V: 'ف', W: 'و', Y: 'ي', Z: 'ز', ZH: 'ج',
  AA: 'ا', AE: 'ا', AH: 'ا', AO: 'و', AW: 'او', AY: 'اي', EH: 'ي',
  ER: 'ر', EY: 'ي', IH: 'ي', IY: 'ي', OW: 'و', OY: 'وي', UH: 'و', UW: 'و',
};
const startingVowels: NameLookup = {
  AA: 'آ', AE: 'أ', AH: 'أ', AO: 'أو', AW: 'آو', AY: 'آي', EH: 'إ',
  ER: 'أر', EY: 'أي', IH: 'إ', IY: 'إي', OW: 'أو', OY: 'أوي', UH: 'أو', UW: 'أو',
};
const latinWord = /^(?:\p{Script=Latin}\p{Mark}*)+(?:['’](?:\p{Script=Latin}\p{Mark}*)+)*$/u;
const arabicWord = /^[\p{Script=Arabic}\p{Mark}]+$/u;
const separator = /([\s–-]+)/u;
const keyFor = (word: string) => word.normalize('NFKD').replace(/\p{Mark}/gu, '').replaceAll('’', "'").toLowerCase();
const lookup = (entries: NameLookup, key: string) => Object.hasOwn(entries, key) ? entries[key] : '';

function renderPhones(pronunciation: string) {
  const tokens = pronunciation.split(' ');
  return tokens.map((token, index) => {
    const phone = token.replace(/[012]$/, '');
    if (index === 0) return lookup(startingVowels, phone) || lookup(phones, phone);
    if (token === 'AH0' && index !== tokens.length - 1) return '';
    if (token === 'IH0' && index !== tokens.length - 1) return '';
    return lookup(phones, phone);
  }).join('');
}

export function needsNameLookup(name: string, pairs: NameLookup = {}) {
  return name.trim().split(separator).some((word) => latinWord.test(word) &&
    !lookup(overrides, keyFor(word)) && !lookup(pairs, keyFor(word)));
}

/** Return no Arabic name if any part has no supported spelling or pronunciation. */
export function resolveArabicName(name: string, pairs: NameLookup = {}, pronunciations: NameLookup = {}) {
  const words = name.trim().split(separator);
  const rendered = words.map((word, index) => {
    if (!word || index % 2 || arabicWord.test(word)) return word;
    if (!latinWord.test(word)) return '';
    const key = keyFor(word);
    return lookup(overrides, key) || lookup(pairs, key) || renderPhones(lookup(pronunciations, key));
  });
  return rendered.some((word, index) => !word && words[index]) ? '' : rendered.join('');
}
