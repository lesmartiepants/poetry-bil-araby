const NAME_SPELLINGS: Record<string, string> = {
  nour: 'نور', noor: 'نور', layla: 'ليلى', leila: 'ليلى', laila: 'ليلى',
  sara: 'سارة', sarah: 'سارة', omar: 'عمر', umar: 'عمر', adam: 'آدم',
  yusuf: 'يوسف', yousef: 'يوسف', youssef: 'يوسف', maryam: 'مريم', mariam: 'مريم',
  ali: 'علي', sami: 'سامي', maya: 'مايا', rami: 'رامي', amira: 'أميرة',
  karim: 'كريم', kareem: 'كريم', zayn: 'زين', zain: 'زين', salma: 'سلمى',
  khalid: 'خالد', huda: 'هدى', rania: 'رانيا', tariq: 'طارق', nadia: 'نادية',
  fatima: 'فاطمة', ahmed: 'أحمد', ahmad: 'أحمد', hassan: 'حسن', lina: 'لينا',
  dina: 'دينا', hana: 'هناء', yasmin: 'ياسمين', jamal: 'جمال',
  siraj: 'سراج', muhamad: 'محمد', muhammad: 'محمد', mohammed: 'محمد', mohamed: 'محمد',
  abdelrahman: 'عبد الرحمن', abdulrahman: 'عبد الرحمن', abdullah: 'عبد الله',
  ibrahim: 'إبراهيم', ismail: 'إسماعيل', aisha: 'عائشة', ayesha: 'عائشة', amina: 'أمينة',
  abdulaziz: 'عبد العزيز', abdulazeez: 'عبد العزيز', saleh: 'صالح', saif: 'سيف', bilal: 'بلال',
  kevin: 'كيفن', brian: 'براين', bryan: 'براين', ryan: 'رايان', sean: 'شون', shawn: 'شون',
  shane: 'شين', siobhan: 'شيفون', aisling: 'آشلينغ', niamh: 'نيف', aoife: 'إيفا',
  stephen: 'ستيفن', steven: 'ستيفن', stephanie: 'ستيفاني', joseph: 'جوزيف',
  george: 'جورج', geoff: 'جيف', jeff: 'جيف', jeffrey: 'جيفري', geoffrey: 'جيفري',
  michael: 'مايكل', michelle: 'ميشيل', rachel: 'ريتشل', charlotte: 'شارلوت',
  chloe: 'كلوي', daphne: 'دافني', phoebe: 'فيبي', ashley: 'آشلي', avery: 'أيفري',
  thomas: 'توماس', anthony: 'أنتوني', matthew: 'ماثيو', nathan: 'نيثن',
  olivia: 'أوليفيا', emelia: 'إميليا', amelia: 'أميليا', eleanor: 'إلينور',
  william: 'ويليام', liam: 'ليام', noah: 'نوح', jacob: 'جيكوب',
  leo: 'ليو', luke: 'لوك', lucas: 'لوكاس', oliver: 'أوليفر', henry: 'هنري',
  sofia: 'صوفيا', sophia: 'صوفيا', elizabeth: 'إليزابيث', isabella: 'إيزابيلا',
  daniel: 'دانيال', david: 'ديفيد', jack: 'جاك', samuel: 'صامويل',
  jordan: 'جوردن', taylor: 'تايلور', brennan: 'برينان', rose: 'روز',
  john: 'جون', emily: 'إميلي', emma: 'إيما', alex: 'أليكس', james: 'جيمس', morgan: 'مورغان',
};

// Sound tokens (uppercase) preserve the result of contextual spelling rules.
const RENDERS: Record<string, string> = {
  AY: 'اي', EY: 'ي', EE: 'ي', OH: 'و', OO: 'و', AW: 'او', SH: 'ش',
  CH: 'تش', TH: 'ث', DH: 'ذ', F: 'ف', J: 'ج', ZH: 'ج', K: 'ك', NG: 'نغ',
  S: 'س', N: 'ن', R: 'ر', L: 'ل',
  a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي', f: 'ف', g: 'غ', h: 'ه', i: 'ي',
  j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب', q: 'ك', r: 'ر',
  s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس', y: 'ي', z: 'ز',
};

function renderPronunciation(word: string) {
  const spelling = word
    .replace(/^(?:kn|gn)/, 'n')
    .replace(/^wr/, 'r')
    .replace(/augh(t|n)/g, 'OH$1')
    .replace(/dge|g(?=[eiy])/g, 'J')
    .replace(/c(?=[eiy])/g, 'S')
    .replace(/([aiou])([^aeiouy])e$/, (_, vowel: string, consonant: string) =>
      ({ a: 'EY', i: 'AY', o: 'OH', u: 'OO' }[vowel] ?? vowel) + consonant)
    .replace(/([bcdfghjklmnpqrstvwxyz])e$/, '$1')
    .replace(/(?:tion|sion)$/g, 'SHN')
    .replace(/(?:ck|qu)/g, 'K')
    .replace(/tch|ch/g, 'CH')
    .replace(/sh/g, 'SH')
    .replace(/ph/g, 'F')
    .replace(/th/g, 'TH')
    .replace(/dh/g, 'DH')
    .replace(/ng/g, 'NG')
    .replace(/(?:ai|ay)/g, 'EY')
    .replace(/(?:ee|ea|ie)/g, 'EE')
    .replace(/(?:oo|ew)/g, 'OO')
    .replace(/(?:oa|ow|au|aw)/g, 'OH')
    .replace(/ou/g, 'AW')
    .replace(/(?:er|or)$/g, 'R')
    .replace(/[ae]n$/g, 'N')
    .replace(/([^aeiouy\W])\1+/gi, '$1');
  const sounds = spelling.match(/AY|EY|EE|OH|OO|AW|SH|CH|TH|DH|ZH|NG|[A-Za-z]/g) ?? [];
  return sounds.map((sound, index) => {
    if (index > 0) return RENDERS[sound] ?? '';
    if (sound === 'a') return 'أ';
    if (/[ei]/.test(sound) || ['EY', 'EE'].includes(sound)) return 'إي';
    if (['o', 'u', 'OH', 'OO', 'AW'].includes(sound)) return 'أو';
    if (sound === 'AY') return 'آي';
    return RENDERS[sound] ?? '';
  }).join('');
}

/** Prefer familiar spellings. Infer common English sound patterns for unfamiliar Latin names. */
export function arabicName(name: string) {
  return name.trim().replace(/(?:\p{Script=Latin}\p{Mark}*)+/gu, (word) => {
    const key = word.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase();
    return Object.hasOwn(NAME_SPELLINGS, key) ? NAME_SPELLINGS[key] : renderPronunciation(key) || word;
  });
}
