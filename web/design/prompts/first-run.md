# Design prompt · First run at `/new`

The brief the First run mocks (frames O.0–O.9 on the **First run · proposal** page) were built from. This replaces the earlier 9.1–9.3 frames as a proposal. Re-use it to iterate: hand this file to a designer or to Claude together with the `canvas/` folder.

## The prompt

> You are the product designer for **Poetry بالعربي**, an app that brings fourteen centuries of classical Arabic poetry to people who may not read Arabic yet. Design the first run at `/new`: the minute between opening the app for the first time and reading tonight's poem.
>
> Ignore any earlier onboarding. Work only from the brand on the **Brand · final** page (S1–S8), and hold to it:
>
> - **The brand is the house, the poem is the guest.** The house (Reem Kufi + Josefin Sans) runs the first run; a verse (Amiri + Cormorant italic) is the most beautiful thing on every screen. Ruq'ah stays reserved for poem titles.
> - **The verse speaks first, the interface whispers.** Every choice is made on a real verse, not on a description of one. Show what a choice means; don't explain it.
> - **Never rush the reader.** Nothing is required. Every screen has a quiet way out, the defaults are good, and there are no streaks, scores, levels or "unlock" language.
> - **Explain like a friend in the majlis.** Short, warm, specific copy. Say "read", "keep", "your diwan", "the guide". Never "start", "begin", "AI", "content".
> - **Motion is calm and meaningful.** Taps 200 ms, sheets 280 ms, heroes 400 ms, ease `cubic-bezier(.2,.7,.2,1)`. The mark is the animated character of the brand: it draws, folds, fans and stamps. With reduced motion everything is still.
> - **One gold primary per screen**, a 22 px side margin, a 390 × 844 frame, 44 px touch targets, Arabic tagged `lang=ar dir=rtl`, each language aligned to its own edge, Arabic-Indic numbers beside Arabic.
>
> The flow, in order:
>
> 1. **Arrival.** The person should *experience* the mark before anything is asked of them. Let the Seven heavens draw itself, the Kufi wordmark arrive, and one verse land, then offer a way in. Returning readers can sign in from here.
> 2. **Name.** What should the guide call you? Optional. Make it feel like writing your name on the first page of a book, and show the payoff: how the guide will greet you.
> 3. **How you read.** Arabic only, with English, or with sounds (transliteration). Design this as one verse whose layers you add and remove, not three cards that repeat it. Vowel marks are a separate, smaller choice.
> 4. **Your reciter.** Pick the voice that reads poems aloud. Voices have Arabic names with meanings (نور Noor, "light"); let people hear each one on the verse, with the words lighting as they're read.
> 5. **Your page.** Night, Parchment or Indigo. Choosing one should re-colour the whole screen, right there.
> 6. **A short tour (three screens, skippable).** *In every poem:* Listen, Read, Gloss. *Chosen for you:* Tonight's poem, Journeys, Collections. *Your way around:* Explore, your diwan, Continue. Each screen shows the feature moving rather than describing it.
> 7. **The threshold.** Setup is complete; the guide greets them by name and opens tonight's poem.
>
> Invent where it helps. Proposals that extend the design system are welcome, as long as they're named, reusable and specified in the same terms as S6. Deliver: one frame per step, each showing its animation looping; a clickable prototype of the whole flow; a board of the new patterns; and a gray note under each frame saying where it comes from and where each tap goes.

## What the mocks propose

| Frame | Step | The idea |
| --- | --- | --- |
| O.0 | Arrival | The mark draws itself ring by ring, outside in; the dot lands; شعر بالعربي writes in from the right; one verse arrives. **Come in** appears only after the verse has landed (about 3 s). A tap anywhere skips the animation, never the screen. |
| O.1 | Name | A page-like input (Cormorant 34, underline instead of a box). As you type, the guide's greeting assembles below in both languages: *مساء الخير يا نور · Good evening, Nour.* Known names are offered in Arabic script as a suggestion, never imposed. |
| O.2 | How you read | **Reading lens.** One verse, three layers. A three-stop slider (Arabic · + English · + Sounds) adds and removes layers as the verse group recenters inside the fixed-height preview. A separate switch strips or restores the vowel marks on the same verse. |
| O.3 | Reciter | **Voice ring.** A ring around the voice's Arabic name breathes with the recitation while the words of the verse light in turn. Voices sit in a snapping row of letter-medallions (ن و ح ع ن ص), each with its meaning. The other ten are behind **All 16 voices**. |
| O.4 | Your page | **Page reveal.** Three tall page swatches. Choosing one floods the screen in the new page colour as a circle from the swatch (280 ms). *Match my device* pairs Night with Parchment. |
| O.5–O.7 | Tour | **Arch window.** Each tour screen frames a live demo inside the arch from the brand, with three short rows under it. Swipe or tap Next; **Skip the tour** at the top. |
| O.8 | Threshold | The progress mark completes, the dot lights, and a summary of the choices (each tappable to go back) sits above **Read tonight's poem**. The arch opens into 9.4. |
| O.9 | Prototype | The whole flow, clickable, with working choices and transitions. |

**Progress (new pattern: Mark progress).** The small mark at the top left is the progress bar. It has four ring pairs, one per setup step (name, reading, reciter, page); each lights and draws in gold as its step is done. The tour doesn't count. The dot in the middle lights at the threshold. It replaces the dot pager and makes the logo itself the thing you complete.

## Open questions for the owner

1. Arabic greeting by time of day (صباح الخير / مساء الخير) or always مساء الخير, since the app is built around "tonight"?
2. Is offering a name in Arabic script welcome or presumptuous? The mock keeps it a dismissible suggestion for a short list of known names only.
3. Should picking a reciter download a short sample per voice (about 40 KB each), or play from a single pre-cached verse?
4. Should the tour come back as a "How it works" entry in You?
