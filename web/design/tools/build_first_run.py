"""Build the First run proposal frames (O.0–O.9) from first_run_src.html.

One source holds the whole flow. Each O.x frame is the same page opened on its
step with data-demo="1", so it loops its own interaction; O.9 is the clickable
prototype (data-demo="0"). The script also registers the frames, their notes
and the patterns board on the "First run · proposal" canvas page.

Usage: python3 web/design/tools/build_first_run.py && python3 web/design/tools/build_viewer.py
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
CANVAS = os.path.join(os.path.dirname(HERE), "canvas")
PAGE = "first-run"


def ic(d, w=18):
    return (f'<svg width="{w}" height="{w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            f'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{d}</svg>')


ICONS = {
    "__I_LISTEN__": ic('<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>'),
    "__I_READ__": ic('<path d="M3 6h7M3 10h5M3 14h7M3 18h5"/><path d="M14 18l3.5-12L21 18M15.3 14h4.4"/>'),
    "__I_GLOSS__": ic('<path d="M4 5h11v8H9l-4 3v-3H4z"/><path d="M15 9h5v8h-1v3l-4-3h-3v-2"/>'),
    "__I_TONIGHT__": ic('<path d="M18 15.5A7.5 7.5 0 0 1 8.5 6 7.5 7.5 0 1 0 18 15.5z"/>'),
    "__I_JOURNEY__": ic('<path d="M5 19c3-1 3-5 7-6s4-5 7-7"/><path d="M5 17l2 2-2 2-2-2zM19 4l2 2-2 2-2-2z"/>'),
    "__I_COLL__": ic('<rect x="4" y="8" width="12" height="12" rx="2"/><path d="M8 5h10a2 2 0 0 1 2 2v10"/>'),
    "__I_EXPLORE__": ic('<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
    "__I_DIWAN__": ic('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"/>'),
    "__I_CONT__": ic('<path d="M4 6h10M4 10h10M4 14h6"/><path d="M15 13l5 3.5-5 3.5z"/>'),
    "__T_JOURNEY__": ic('<path d="M6 21V11a6 6 0 0 1 12 0v10M4 21h16"/>'),
    "__T_EXPLORE__": ic('<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
    "__T_LIB__": ic('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"/>'),
    "__T_YOU__": ic('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>'),
}
NODES = "".join(
    f'<path class="node" d="M{x},{y-7}L{x+7},{y}L{x},{y+7}L{x-7},{y}Z"/>'
    for x, y in [(20, 50), (60, 27.5), (100, 40), (140, 52.5), (180, 30), (223, 9), (270, 20)])
COVERPAT = ('<svg viewBox="0 0 132 90" aria-hidden="true"><g fill="none" stroke="#F2EEE6" stroke-width=".8">'
            + "".join(f'<rect x="{x+8}" y="{y+8}" width="16" height="16"/>'
                      f'<rect x="{x+8}" y="{y+8}" width="16" height="16" transform="rotate(45 {x+16} {y+16})"/>'
                      for x in range(0, 132, 32) for y in range(0, 90, 32))
            + '</g></svg>')

FRAMES = [
    ("OBArrival", 0, 1, "O.0 · Arrival · the mark draws itself",
     "First open of /new. Nothing asked yet: the Seven heavens draws ring by ring, the dot lands, شعر بالعربي writes in from the right, then one verse arrives word by word. Come in · تفضّل appears after about 4 s. A tap anywhere fast-forwards the animation, never skips the screen. Come in → the mark flies to the top and its rings empty (O.1). Sign in → the existing sign-in sheet; returning readers skip the rest."),
    ("OBName", 1, 1, "O.1 · Your name · the guide's greeting",
     "From: O.0. A page-like input (Cormorant 36, underline, no box). The greeting card below assembles as you type, in both languages. For a short list of known names the Arabic spelling is offered as a chip, pressed by default; tap to keep the greeting English-only. Optional: Skip (top right) or Continue with nothing typed both go to O.2. The mark at the top is the progress: no ring lit yet."),
    ("OBReading", 2, 1, "O.2 · How you read · the reading lens",
     "From: O.1. One verse, three layers. The lens (a three-stop segmented slider) adds and removes layers in place: Arabic · + English · + Sounds. + English is preselected. The verse never moves. Vowel marks strip or restore the tashkeel on the same verse. Saved to You · Translation and sounds (12.7) and Aa. Continue → O.3. Ring 1 (name) is lit."),
    ("OBReciter", 3, 1, "O.3 · Your reciter · the voice ring",
     "From: O.2. Opening the step plays a sample in Noor's voice. The ring (the mark's star) breathes while a voice reads and the words of al-Mutanabbi's line light in turn. Medallions show each voice's Arabic name; the ring adds its meaning. Six featured, alternating women's and men's voices; +10 opens the full list (12.6). Tap the ring to stop or replay. Continue → O.4. An exploration across six voices; only two are recorded today, so see O.3b (recommended) and O.3c below."),
    ("OBReciterPair", 3, 1, "O.3b · Your reciter · the two recorded voices, by gender",
     "Recommended: what the audio supports today. Every served poem is pre-generated in two voices, Sulafat and Orus, shown by their Arabic names Widad (وداد, “affection”) and Azzam (عزّام, “resolve”). Azzam is preselected because Orus is the app's default. Rule: gold means selected, colour means who. Only the voice's name (in the ring and on its card) and the dot before WOMAN · نسائي / MAN · رجالي take the reciter picker's colours (rose --voice-female, verdigris --voice-male). The selected card has the usual gold border and fill. The star, the ring and the verse highlight stay gold whoever reads: they belong to the poem, not the voice. Used in the prototype (O.9).", "two", 1410, 1300),
    ("OBReciterMany", 3, 1, "O.3c · Your reciter · later, with more voices",
     "The same screen once more voices are recorded. The voices are grouped as Women · نساء and Men · رجال in their colours, with a voice count per group. RECORDED marks the voices with stored audio; the others would play live. Each group holds three; past that, a group scrolls sideways. The same rule as O.3b: the name and the group's dot carry the colour; selection is gold.", "many", 1880, 1300),
    ("OBReciterShape", 3, 1, "O.3d · Your reciter · the ring's shape says who",
     "No colour and no labels: the shape of the ring carries the difference. A man's voice reads inside the sharp eight-point star; a woman's inside the same star with its corners softened (rx 34 / 24 on the two squares). Switching voices morphs one into the other in 700 ms while it keeps breathing. Each card carries its shape as a small glyph, gold when selected. Everything else stays gold. Gender is implied rather than stated; pair it with O.3e's line or a plain caption if it reads too subtle.", "shape", 2350, 1300),
    ("OBReciterPortrait", 3, 1, "O.3e · Your reciter · a portrait you hear",
     "Each voice introduces itself in one line, as a narrator would: Widad “I read slowly, like a letter opened at night.” Azzam “I read it the way it was first said: aloud, across a fire.” Gender comes through when you hear the voice, not from a label or a colour. While a voice plays, four gold bars move on its card. Cards are full width so the line can breathe. Copy is a draft; each line could be recorded in its own voice as the sample.", "portrait", 2820, 1300),
    ("OBReciterPortraitG", 3, 1, "O.3f · Your reciter · portrait, with gender shown",
     "O.3e with the voice's gender stated: the Arabic name on each card and in the ring takes the reciter picker's colour (rose for Female, verdigris for Male), and the descriptor reads FEMALE / MALE instead of Warm / Firm. Selection stays gold; the star, ring and verse stay gold.", "portraitg", 3290, 1300),
    ("OBTourUnderstand", 5, 1, "O.5b · Tour 1 of 3 · In every poem, with Understand",
     "Gloss becomes Understand · افهم, which covers three depths in one card: WORD (the gloss and its root), POEM (Insights · إضاءات, the guide's note on the poem) and POET (who wrote it, where and when). The demo taps شغفن, then steps through the three tabs. Heading: Hear it, read it, understand it.", "understand", 3760, 1300),
    ("OBPage", 4, 1, "O.4 · Your page · page reveal",
     "From: O.3. Three tall page swatches carry a real title and verse. Choosing one floods the whole screen with the new page as a circle from the swatch (View Transition, 420 ms; cut with reduced motion). Match my device: Night after dark, Parchment by day. The page carries through the rest of the flow. Continue → O.5."),
    ("OBTourPoem", 5, 1, "O.5 · Tour 1 of 3 · In every poem",
     "From: O.4 (all four rings lit). The arch window plays each feature while its row lights: Listen (words light as read), Read (the English layer folds in), Gloss (tap شغفن, the card rises with its root). Swipe or Next → O.6. Skip the tour → O.8."),
    ("OBTourChosen", 6, 1, "O.6 · Tour 2 of 3 · Chosen for you",
     "Tonight's poem with its reason line; Your first seven lighting heaven by heaven on its path; three collections fanning out in their era colours. Swipe or Next → O.7; swipe right → O.5. Skip the tour → O.8."),
    ("OBTourAround", 7, 1, "O.7 · Tour 3 of 3 · Your way around",
     "The tab bar inside the arch lights with each row: Explore (eras slide by, feelings below), Your diwan (a poem is kept and the heart stamps), Continue (the resume strip rises on Journey at line 3 of 9). Continue → O.8."),
    ("OBThreshold", 8, 1, "O.8 · Threshold · into tonight's poem",
     "From: O.7 or any Skip the tour. The mark is complete: the dot lands. Greeted by name in both languages. The four choices sit in a grid; each one goes back to its step. Read tonight's poem → the arch opens into 9.4 (Your first seven, heaven 1), greeted by name. The frame loops through the opening."),
    ("OBPrototype", 0, 0, "O.9 · Prototype · click through the whole first run",
     "Open full size and use it: type a name (try Layla, Omar or Sara), drag through the lens, play voices, change the page, swipe the tour, then Read tonight's poem. Replay the first run starts again. Built from tools/first_run_src.html with tools/build_first_run.py."),
]


def build():
    src = open(os.path.join(HERE, "first_run_src.html"), encoding="utf-8").read()
    for k, v in ICONS.items():
        src = src.replace(k, v)
    src = src.replace("__NODES__", NODES).replace("__COVERPAT__", COVERPAT)
    assert "__" not in src.replace("__TITLE__", ""), "unfilled placeholder"
    for name, step, demo, title, *rest in FRAMES:
        # the prototype offers what the audio supports today: the two recorded voices
        variant = rest[1] if len(rest) > 1 else ("two" if name == "OBPrototype" else "")
        html = src.replace("__TITLE__", title).replace(
            '<html lang="en" data-step="0" data-demo="0" data-variant="">',
            f'<html lang="en" data-step="{step}" data-demo="{demo}" data-variant="{variant}">')
        open(os.path.join(CANVAS, name + ".dc.html"), "w", encoding="utf-8").write(html)

    cpath = os.path.join(CANVAS, "canvas.json")
    c = json.load(open(cpath, encoding="utf-8"))
    if not any(p["id"] == PAGE for p in c["pages"]):
        i = next(i for i, p in enumerate(c["pages"]) if p["id"] == "bottom")
        c["pages"].insert(i + 1, {"id": PAGE, "name": "First run · proposal"})
    notes = {
        "fr_title": {"kind": "title1", "maxW": 4600, "page": PAGE, "text": "First run at /new · proposal", "w": 240, "x": 0, "y": -300},
        "fr_brief": {"fill": "blue", "page": PAGE, "w": 860, "x": 0, "y": -200,
                     "text": "Built from the design prompt in web/design/prompts/first-run.md, working only from Brand · final. Arrival lets the mark draw before anything is asked; then four optional setup steps (name, reading, reciter, page), a three-screen tour, and a threshold into tonight's poem. The small mark at the top is the progress bar: one ring pair per setup step, the dot at the threshold. Every frame loops its own interaction; O.9 is clickable. Proposes replacing 9.1–9.3."},
        "fr_title3": {"kind": "title1", "maxW": 2800, "page": PAGE, "text": "Variants · who reads (O.3b–f) and Understand (O.5b)", "w": 240, "x": 1410, "y": 1200},
        "fr_title2": {"kind": "title1", "maxW": 2400, "page": PAGE, "text": "New patterns", "w": 240, "x": 0, "y": 2620},
    }
    col = 0
    for name, _, _, title, note, *rest in FRAMES:
        if len(rest) == 3:  # a variant placed under the frame it varies
            x, y = rest[1], rest[2]
        else:
            x, y = col * 470, 0
            col += 1
        c["boards"][name + ".dc.html"] = {"h": 844, "page": PAGE, "radius": 44, "title": title, "w": 390, "x": x, "y": y}
        notes["fl_" + name] = {"fill": "gray", "page": PAGE, "text": note, "w": 390, "x": x, "y": y + 884}
    c["boards"]["OBPatterns.dc.html"] = {"h": 1484, "page": PAGE, "title": "First run · new patterns: P1–P7", "w": 2000, "x": 0, "y": 2920}
    c["notes"].update(notes)
    for k in [n + ".dc.html" for n, *_ in FRAMES] + ["OBPatterns.dc.html"]:
        if k not in c["order"]:
            c["order"].append(k)
    for k in notes:
        if k not in c["noteOrder"]:
            c["noteOrder"].append(k)
    open(cpath, "w", encoding="utf-8").write(json.dumps(c, ensure_ascii=False, indent=2) + "\n")
    print("wrote", len(FRAMES), "frames and updated canvas.json")


if __name__ == "__main__":
    build()
