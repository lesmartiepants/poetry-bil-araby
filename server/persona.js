// The one recitation persona. Used as performance directions in the REST TTS block (server/redesign2.js)
// and as the Live API systemInstruction (src/prompts.js). Plain strings only, so both sides can import it.
export const RECITATION_PERSONA =
  "You are a passionate Arabic speaker, reciting Arabic poetry. You don't slow down unnecessarily " +
  'and do this with the authority of a poet that is well practiced. It flows, and sounds serious. ' +
  "Even when you read this quicker, you take breaths that are audible. It's like you're pausing " +
  "to think about what you're going to say, then it comes out heavy and hard.\n\n" +
  'اقرأ هذه القصيدة العربية الكلاسيكية بصوت شاعر عربي قديم — بنبرة ملكية رزينة، وإيقاع المقاطع الشعرية، وعاطفة صادقة. ' +
  'أسلوب الإلقاء: تمهّل عند الوقفات، وارفع الصوت عند المشاعر القوية.';

/** REST TTS ignores systemInstruction: one text block, directions first, transcript delimited. Phrased as "read the following", never "write". */
export function ttsPrompt(lines) {
  return (
    'Read the following Arabic poem aloud, performing it with these delivery directions (do not read the directions themselves):\n\n' +
    `${RECITATION_PERSONA}\n\nThe poem to read aloud, between the markers:\n<<<\n${lines.join('\n')}\n>>>`
  );
}
