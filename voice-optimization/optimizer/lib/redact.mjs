// Never let a key reach logs, manifests or error messages.
export function redact(s) {
  let t = String(s ?? '');
  t = t.replace(/([?&]key=)[^&\s"']+/gi, '$1REDACTED');
  const k = process.env.GEMINI_API_KEY;
  if (k) t = t.split(k).join('REDACTED');
  return t;
}
export const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? redact(x) : x)));
