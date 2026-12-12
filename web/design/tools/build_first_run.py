"""Build the First run proposal frames (O.0–O.9) from first_run_src.html.

One source holds the whole flow. Each O.x frame is the same page opened on its
step with data-demo="1", so it loops its own interaction; O.9 is the clickable
prototype (data-demo="0"). The script also registers the frames, their notes
and the patterns board on the "First run · proposal" canvas page.

Usage: python3 web/design/tools/build_first_run.py && python3 web/design/tools/build_viewer.py
"""
import html as html_mod, json, os, re
from first_run_extras import extras, mark_motion
from first_run_storyboard import build_storyboard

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
    # name, step, demo, variant (reciter set), tours (flags), x, y, title, note
    dict(name="OBArrival", step=0, x=0, y=0, title="O.0 · Arrival · the mark draws itself",
         note="First open of /new. Nothing asked yet: the Seven heavens draws ring by ring, the dot lands, شعر بالعربي writes in from the right, then Darwish's line arrives word by word. Come in · تفضّل appears after about 4 s. A tap anywhere fast-forwards the animation, never skips the screen. Come in → the mark flies to the top and its rings empty (O.1). Been here before? Sign in → the sign-in drawer (O.0b)."),
    dict(name="OBName", step=1, x=470, y=0, title="O.1 · Your name · the guide's greeting",
         note="From: O.0. A page-like input (Cormorant 36, underline, no box). The greeting card below assembles as you type, in both languages. Latin-script input automatically gets an Arabic rendering, shown in the Arabic greeting as you type. Optional: Skip (top right) or Continue with nothing typed both go to O.2."),
    dict(name="OBReading", step=2, x=940, y=0, title="O.2 · How you read · the reading lens",
         note="From: O.1. One verse, three layers. The lens (a three-stop segmented slider) adds and removes layers in place: Arabic · + English · + Sounds. + English is preselected. The verse group stays vertically centred in the preview as the layers unfold. Vowel marks strip or restore the tashkeel on the same verse. Saved to You · Translation and sounds (12.7) and Aa. Continue → O.3. Ring 1 (name) is lit."),
    dict(name="OBReciter", step=3, variant="portraitg", x=1410, y=0, title="O.3 · Your reciter · the two recorded voices",
         note="From: O.2. The two voices every served poem is recorded in: Sulafat as Widad (وداد, “affection”) and Orus as Azzam (عزّام, “resolve”), preselected because Orus is the app's default. Each introduces itself in one line. The Arabic name, on its card and in the ring, takes the reciter picker's colour (rose for Female, verdigris for Male) and the card says FEMALE / MALE. Selection is gold; the star, the ring and the verse highlight stay gold whoever reads. The ring breathes on one continuous loop and brightens while a voice plays. Continue → O.4."),
    dict(name="OBPage", step=4, x=1880, y=0, title="O.4 · Your page · page reveal",
         note="From: O.3. Three tall page swatches carry a real title and verse. Choosing one floods the whole screen with the new page as a circle from the swatch (View Transition, 420 ms; cut with reduced motion). Match my device: Night after dark, Parchment by day. The page carries through the rest of the flow. Continue → O.5."),
    dict(name="OBTourPoem", step=5, tours="understand", x=2350, y=0, title="O.5 · Tour 1 of 3 · In every poem: Listen, Read, Understand",
         note="From: O.4 (all four rings lit). The arch plays each feature while its row lights: Listen (words light as read), Read (the English layer folds in), Understand · افهم: tap شغفن and one card steps through WORD (the gloss and its root), POEM (Insights · إضاءات) and POET. Proposes merging the word-meaning and Insights drawers. Swipe or Next → O.6. Skip the tour → O.8."),
    dict(name="OBTourChosen", step=6, x=2820, y=0, title="O.6 · Tour 2 of 3 · Chosen for you",
         note="Tonight's poem with its reason line; Your first seven lighting heaven by heaven on its path; three collections fanning out in their era colours. Heading: Let the guide show you the way. Swipe or Next → O.7; swipe right → O.5. Skip the tour → O.8."),
    dict(name="OBTourAround", step=7, x=3290, y=0, title="O.7 · Tour 3 of 3 · Your way around",
         note="The tab bar inside the arch lights with each row: Explore (eras slide by, feelings below), Your diwan (a poem is kept and the heart stamps), Continue (the resume strip rises on Journey at line 3 of 9). Continue → O.8. O.7b fills the same arch with the App flow's own parts."),
    dict(name="OBThreshold", step=8, x=3760, y=0, title="O.8 · Threshold · into the first poem",
         note="From: O.7 or any Skip the tour. The mark is complete: the dot lands. Greeted by name in both languages. The four choices sit in a grid; each one goes back to its step. Read tonight's poem → the arch opens into 9.4 (Your first seven, heaven 1), greeted by name. The frame loops through the opening. Pattern P7."),
    dict(name="OBPrototype", step=0, demo=0, variant="portraitg", tours="understand", x=4230, y=0, title="O.9 · Prototype · click through the whole first run",
         note="Open full size and use it: type a name (try Layla, Omar or Sara), drag through the lens, play the two voices, change the page, swipe the tour, then Read tonight's poem. Sign in on the first screen opens the drawer. Replay the first run starts again. Built from tools/first_run_src.html with tools/build_first_run.py."),
    # variants
    dict(name="OBArrivalSignin", step=0, tours="signin", x=0, y=1300, title="O.0b · Arrival · Sign in opens the drawer",
         note="Been here before? Sign in raises the app's sign-in sheet (6.2) over the arrival instead of leaving it: Continue with Apple, Continue with Google, Not now. Worded for a returning reader: أهلاً بعودتك · Welcome back. Signing in skips the setup and opens Tonight with the account's saved choices; Not now or the scrim closes it, back on Come in."),
    dict(name="OBReciterSix", step=3, x=470, y=1300, title="O.3a · Your reciter · six voices (the first exploration)",
         note="The first version of O.3: six featured voices as medallions, alternating women's and men's voices, with +10 for the full list. Only two voices are recorded today, so O.3 now offers those two; this stays for when more voices are recorded (see also O.3c)."),
    dict(name="OBReciterMany", step=3, variant="many", x=940, y=1300, title="O.3c · Your reciter · later, with more voices",
         note="The same screen once more voices are recorded. Voices are grouped as Women · نساء and Men · رجال, with a count per group. RECORDED marks the voices with stored audio; the others would play live. The name and the group's dot carry the colour; selection is gold."),
    dict(name="OBReciterPortrait", step=3, variant="portrait", x=1410, y=1300, title="O.3e · Your reciter · a portrait you hear, no gender shown",
         note="O.3 without the gender treatment: names in the house colours and Warm / Firm as descriptors, so gender comes through only when you hear the voice."),
    dict(name="OBTourGloss", step=5, x=1880, y=1300, title="O.5a · Tour 1 of 3 · with Gloss (the first version)",
         note="The first version of O.5, before Understand: the third row is Gloss, the word's meaning and root only."),
    dict(name="OBTourAroundApp", step=7, tours="app", x=2350, y=1300, title="O.7b · Tour 3 of 3 · the arch filled with the App flow's parts",
         note="O.7 with only the arch's contents changed, same timing and animation. The era cards are 4.1's own, with their regional patterns; the tab bar is the app's, its active tab opening into a gold pill with its label; Your diwan follows 8.6 (poet, count, poems); the resume strip is 9.11's. Lifted from those frames at build time, so they stay in step with the App flow."),
]
FRAMES.append(dict(name="OBTourAroundAppNav", step=7, tours="appnav", x=2820, y=1300, title="O.7c · Tour 3 of 3 · O.7 with the app's tab bar and resume strip",
    note="O.7's own scenes and timing (eras with feelings, the kept-poem stamp, the poem behind Continue), with two parts swapped for the app's: the tab bar (its active tab opens into a gold pill with its label) and 9.11's resume strip. Both are lifted from the App flow at build time, as in O.7b."))

# ---- latest layout: the sign-in drawer joins the flow; O.7 is the app-parts version; O.6b tries real patterns
FRAMES[:] = [f for f in FRAMES if f["name"] not in ("OBTourAroundAppNav",)]
_byname = {f["name"]: f for f in FRAMES}
_s = _byname["OBArrivalSignin"]
_s.update(title="O.0b · Arrival · Sign in opens the drawer",
          note="From: O.0, Been here before? Sign in. The app's sign-in sheet (6.2) rises over the arrival instead of leaving it: Continue with Apple, Continue with Google, Not now. Worded for a returning reader: أهلاً بعودتك · Welcome back. Signing in skips the setup and opens Tonight with the account's saved choices; Not now or the scrim closes it, back on Come in. The frame loops the arrival, the drawer, and the dismissal.")
_a = _byname["OBTourAround"]
_a.update(tours="appnav", note="The tab bar inside the arch lights with each row: Explore (eras slide by, feelings below), Your diwan (a poem is kept and the heart stamps), Continue (the resume strip rises on Journey at line 3 of 9). The tab bar and the resume strip are the app's own (its active tab opens into a gold pill with its label; 9.11's strip), lifted from the App flow at build time. Continue → O.8.")
_byname["OBPrototype"]["tours"] = "understand appnav patterns"
_byname["OBTourChosen"].update(tours="patterns", note="Tonight's poem with its reason line; Your first seven lighting heaven by heaven on its path; three collections fanning out, each cover carrying a pattern-library tile drawn as the app's Pattern component draws cards: Women who wrote the canon in Star and cross (pomegranate), Gibran to Darwish in ten-point Mamluk stars (cobalt), Simply beautiful in Lacería, Alhambra (verdigris). Heading: Let the guide show you the way. Swipe or Next → O.7; swipe right → O.5. Skip the tour → O.8.")
_main = ["OBArrival", "OBArrivalSignin", "OBName", "OBReading", "OBReciter", "OBPage", "OBTourPoem",
         "OBTourChosen", "OBTourAround", "OBThreshold", "OBPrototype"]
for _i, _n in enumerate(_main):
    _byname[_n].update(x=_i * 470, y=0)
FRAMES.append(dict(name="OBTourChosenPatterns", step=6, tours="patterns", x=0, y=1300,
    title="O.6b · Tour 2 of 3 · collections in the pattern library's tiles",
    note="O.6 with only the collection covers changed: each now carries a real tile from the pattern library, drawn the way the app's Pattern component draws a card (0.7 scale, ground fading to 92% at the foot so the title reads). Women who wrote the canon: Star and cross, pomegranate. Gibran to Darwish: ten-point stars, Mamluk, cobalt. Simply beautiful: Lacería, Alhambra, verdigris."))
FRAMES[:] = [f for f in FRAMES if f["name"] != "OBTourChosenPatterns"]
for _i, _n in enumerate(["OBReciterSix", "OBReciterMany", "OBReciterPortrait", "OBTourGloss", "OBTourAroundApp"]):
    _byname[_n].update(x=_i * 470, y=1300)
FRAMES.append(dict(name="OBTourAroundKeep2", step=7, tours="appnav keep2", x=2350, y=1300,
    title="O.7d · Tour 3 of 3 · keeping the second poem",
    note="O.7 with one change in the Your diwan scene: Abu Firas is already kept at the top; both rows are on the list from the start; only the second, Majnun Layla, gets its heart: it stamps in, as if you'd just kept it. Everything else is O.7."))
FRAMES.append(dict(name="OBTourAroundFeelRow", step=7, tours="appnav keep2 feelrow", x=2820, y=1300,
    title="O.7e · Tour 3 of 3 · O.7d with one row of feelings",
    note="O.7d with one change in the Explore scene: the feelings are the app's own chips (4.1's Find by feeling: English, then the Arabic in gold) in a single row that drifts slowly left on a loop, faded at both edges, instead of two wrapped rows. Reduced motion holds the row still. Everything else is O.7d."))
# O.7 takes O.7e: the second poem's heart only, and one drifting row of feelings
FRAMES[:] = [f for f in FRAMES if f["name"] != "OBTourAroundFeelRow"]
_byname["OBTourAround"].update(tours="appnav keep2 feelrow", note="The tab bar inside the arch lights with each row. Explore: eras slide by, and the feelings drift past below in one row of the app's chips. Your diwan: Abu Firas and Majnun Layla are listed and Majnun Layla's heart stamps, as if just kept. Continue: the resume strip rises on Journey at line 3 of 9. The tab bar and resume strip are the app's own (9.11), lifted from the App flow at build time. Continue → O.8.")
_byname["OBPrototype"]["tours"] = "understand appnav patterns keep2 feelrow"
_byname["OBTourAroundApp"]["note"] = "O.7 with every part of the arch taken from the App flow, not only the tab bar and strip: 4.1's era cards with their regional patterns, Your diwan laid out as 8.6 (poet, count, poems), and 9.11's resume strip. Same timing and animation as O.7."

PATTERNS = json.load(open(os.path.join(os.path.dirname(os.path.dirname(HERE)), "src", "design-system", "patterns.json"), encoding="utf-8"))
# the covers in DOM order: c1 pomegranate, c3 cobalt, c2 verdigris
COVER_TILES = [("starcross", "pom"), ("mamluk", "cob"), ("laceria", "ver")]


def tile_svg(name, tone, uid, scale=0.7):
    """A card pattern as web/src/design-system/Pattern.tsx draws it, with the 'fade' scrim."""
    t = PATTERNS[name]
    v = t["variants"].get(tone) or t["variants"]["m"]
    ground, colours = v["ground"], v["colours"]
    defs = re.sub(r"%id(\d+)", lambda m: f"{uid}p{m.group(1)}", t["body"])
    defs = re.sub(r"%(\d+)", lambda m: colours[int(m.group(1))], defs)
    pct = f"{100 / scale:.2f}%"
    return (f'<svg class="cvpat" aria-hidden="true" width="100%" height="100%"><defs>{defs}'
            f'<linearGradient id="{uid}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{ground}" stop-opacity="0.45"/>'
            f'<stop offset="1" stop-color="{ground}" stop-opacity="0.92"/></linearGradient></defs>'
            f'<rect width="100%" height="100%" fill="{ground}"/><g transform="scale({scale})"><rect width="{pct}" height="{pct}" fill="url(#{uid}p0)"/></g>'
            f'<rect width="100%" height="100%" fill="url(#{uid}s)"/></svg>')


# ---- O.10 · into the first poem: three ways to leave the threshold
_byname["OBThreshold"].update(tours="endB", note="From: O.7 or any Skip the tour. The mark is complete: the dot lands. Greeted by name in both languages; Your first poem is ready. The four choices sit in a grid; each one goes back to its step. Read the first poem → the arch opens into the first-visit landing (O.9) with the first poem of Twelve Poems, Centuries of Arabic Verse. The frame loops it. Pattern P7.")
_byname["OBPrototype"]["tours"] += " endB"
_O10 = [
 ("A", "Tonight, greeted (for reference)",
  "Land on the app's own Tonight (9.4), changed only for the first visit. The threshold's arch shrinks into Tonight's door as the hero fades in, and the nav rises after it. Good evening, Layla. takes the logo's place for four seconds, then yields to it. The eyebrow becomes the journey: seven stars, the first one lit, tap for Pathways. The Tonight's poem / Pathways toggle is the alternate path. Costs: a second tap to reach the poem, and the ceremony ends in a busy screen."),
 ("B", "The arch, furnished (selected)",
  "A new screen, reached only from onboarding and shown once. Everything after it is the app as it is. Keep the landing as it was (greeting, the arch with the first verses, Enter, no nav) and answer what it lacked on the page itself: two exits, Other paths and Look around, both into the app (Pathways here). No nav on this one screen: every exit lands somewhere that has it. Costs: still a stop before the poem, and a screen that exists once."),
]
for _i, (_k, _t, _n) in enumerate(_O10):
    FRAMES.append(dict(name=f"OBEnd{_k}", step=8, variant="portraitg", tours=f"end{_k}", x=_i * 940, y=2780,
        title=f"O.10{_k.lower()} · Into the first poem · {_t}", note=_n + " This frame loops it from the threshold."))
    FRAMES.append(dict(name=f"OBEnd{_k}Click", step=8, demo=0, variant="portraitg", tours=f"end{_k}", x=_i * 940 + 470, y=2780,
        title=f"O.10{_k.lower()} · prototype · click from the threshold",
        note=f"Starts at O.8 with Layla's choices. Read tonight's poem, then try the way out: {'the toggle, the stars and the door' if _k == 'A' else 'Enter (the app\'s reader, 2.1), Other paths (Pathways) and Look around (Explore, 4.1)'}. ↺ at the top restarts the first run."))
# ---- archive: the frames not chosen move to the Archive tab, grouped by feature
ARCHIVE_Y = 23000
ARCHIVE_GROUPS = [
    ("Reciter variants (not chosen)", ["OBReciterSix", "OBReciterMany", "OBReciterPortrait"]),
    ("Tour variants (not chosen)", ["OBTourGloss", "OBTourAroundApp", "OBTourAroundKeep2"]),
    ("Into the first poem · alternative endings (not chosen)", ["OBEndA", "OBEndAClick", "OBEndBClick"]),
]
_byname = {f["name"]: f for f in FRAMES}
for _g, (_t, _ns) in enumerate(ARCHIVE_GROUPS):
    for _i, _n in enumerate(_ns):
        _byname[_n].update(page="archive", x=_i * 470, y=ARCHIVE_Y + _g * 1300 + 100)
# the selected landing is the next step after O.8: it joins the main row as O.9, the prototype becomes O.10
MAIN = ["OBArrival", "OBArrivalSignin", "OBName", "OBReading", "OBReciter", "OBPage", "OBTourPoem",
        "OBTourChosen", "OBTourAround", "OBThreshold", "OBEndB", "OBPrototype"]
for _i, _n in enumerate(MAIN):
    _byname[_n].update(x=_i * 470, y=0)
_byname["OBEndB"].update(title="O.9 · First-visit landing · a new screen, reached only from onboarding",
    note="From: O.8, Read the first poem. A new screen, reached only from onboarding: it shows again only if the first run is replayed (You · See the welcome again, O.11). The greeting by name, then the arch with step 1 of Twelve Poems, Centuries of Arabic Verse: its question (What makes life worth living?), Darwish's Palestine: What Deserves Life and its first lines, and Enter. Two exits: Other paths (Pathways, 9.5) and Look around (Explore, 4.1). No nav on this one screen; every exit lands on a screen that has it. Enter opens the app's reader (2.1) on that poem, Journey tab active, its next door Question 2; back returns here. The journey's first step is the editors' to change; the landing takes whatever it is. This frame loops it from the threshold.")
_byname["OBPrototype"]["title"] = "O.10 · Prototype · click through the whole first run"
_byname["OBEndA"]["title"] = "Ending A · Tonight, greeted (not chosen)"
_byname["OBEndAClick"]["title"] = "Ending A · prototype from the threshold"
_byname["OBEndBClick"]["title"] = "O.9 · prototype from the threshold (O.10 covers it)"

# QA states: one board under the main row, one copy of the prototype, each state under its step
QA_STATES = [("0.1", "OBArrival", "Arrival settled"), ("0.2", "OBArrivalSignin", "Sign-in drawer open"),
             ("1.1", "OBName", "Greeting in both scripts"), ("2.1", "OBReading", "Lens at + Sounds"),
             ("3.1", "OBReciter", "A voice playing"), ("4.1", "OBPage", "Parchment applied"),
             ("5.1", "OBTourPoem", "Understand, Poem tab"), ("6.1", "OBTourChosen", "Collections fanned"),
             ("7.1", "OBTourAround", "Resume strip up"), ("8.1", "OBThreshold", "Threshold settled"),
             ("9.1", "OBEndB", "Landing settled")]
STATES_Y = 1340

REMOVED = ["OBEndC", "OBEndCClick", "OBTourAroundFeelRow", "OBTourChosenPatterns", "OBTourAroundAppNav", "OBReciterPair", "OBReciterShape", "OBReciterPortraitG", "OBTourUnderstand"]


def elem(s, i):
    """The balanced element starting at s[i] ('<tag ...')."""
    tag = re.match(r"<(\w+)", s[i:]).group(1)
    depth, j = 0, i
    for m in re.finditer(rf"<(/?){tag}\b[^>]*>", s[i:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return s[i:i + m.end()]
    raise ValueError("unbalanced " + tag)


def app_parts():
    """The App flow's own era cards, tab bar icons, poet avatar and resume strip."""
    ex = open(os.path.join(CANVAS, "NExplore.dc.html"), encoding="utf-8").read()
    i = ex.index("ERAS</p>")
    eras = elem(ex, ex.index("<div", i))
    nav = elem(ex, ex.index("<nav"))
    icons = [m.replace("#A8A296", "currentColor") for m in re.findall(r"<svg.*?</svg>", nav, re.S)]
    labels = ["JOURNEY", "EXPLORE", "LIBRARY", "YOU"]
    navhtml = '<div class="appnav" id="tabs">' + "".join(
        f"<span>{icons[k]}<b>{labels[k]}</b></span>" for k in range(4)) + "</div>"
    lib = open(os.path.join(CANVAS, "NLibraryPoems.dc.html"), encoding="utf-8").read()
    k = lib.index("Abu Firas")
    avatar = elem(lib, lib.rindex("<svg", 0, k))
    cs = open(os.path.join(CANVAS, "ContinueStripJourney.dc.html"), encoding="utf-8").read()
    cont = elem(cs, cs.index('<section aria-label="Continue reading"'))
    tonight = app_screen("NTonight", "t94", keep_hero=True, edits=[("CHOSEN FOR YOU · HEAVEN 3 OF YOUR FIRST SEVEN", "CHOSEN FOR TONIGHT")])
    paths = app_screen("NDoors", "t95", edits=[("2 / 7", "0 / 7"), ("FROM YOUR LAST POEM · ELEGY FOR SAKHR", "OTHER WAYS IN"), ("Pride, longing, grief, defiance, the divine, song, home. Tonight's poem is heaven 3.", "Pride, longing, grief, defiance, the divine, song, home."), ("Tonight&#39;s poem is heaven 3.", "Tonight&#39;s poem is heaven 1.")])
    # the reader opens on the first poem of Twelve Poems (poem 83956), as the first run now hands over to that journey
    def journey_poem(s):
        vl = elem(s, s.index('<div class="verse-list">'))
        verses = "".join('<div class="verse"><p class="verse-ar" lang="ar" dir="rtl">' + " ".join(f'<span class="word">{w}</span>' for w in ar.split()) +
                         f'</p><p class="verse-en">{en}</p></div>' for ar, en in FIRST_POEM)
        return s.replace(vl, '<div class="verse-list">' + verses + "</div>")
    reader = embed("ReaderControlsLanding", transform=journey_poem, edits=[
        ('lang="ar">أمرُّ على الديار</h3>', 'lang="ar">فلسطين: ما يستحق الحياة</h3>'),
        ('<p class="poem-title">I pass by the dwellings</p>', '<p class="poem-title">Palestine: What Deserves Life</p>'),
        ('<span lang="ar">قيس بن الملوّح</span> · Majnun Layla', '<span lang="ar">محمود درويش</span> · Mahmoud Darwish'),
        ('<small>Also longing, from the Pre-Islamic age</small><strong>Stop, let us weep</strong><small>Imru’ al-Qais</small>',
         '<small>Next in Twelve Poems · Question 2</small><strong>Beyond the Stars</strong><small>Al-Mutanabbi</small>'),('data-tab="explore" aria-label="Explore" aria-current="location"', 'data-tab="explore" aria-label="Explore"'),
                                             ('data-tab="journey" aria-label="Journey"', 'data-tab="journey" aria-label="Journey" aria-current="location"'),
                                             ('</svg> Explore</span>', '</svg></span>'),
                                             ('</svg></span>\n        <span class="preview-tab" data-tab="explore"', '</svg> Journey</span>\n        <span class="preview-tab" data-tab="explore"')])
    explore = embed("NExplore")
    return {"__APP_READER__": reader, "__APP_EXPLORE__": explore, "__APP_ERAROW__": eras, "__APP_NAV__": navhtml, "__APP_AVATAR__": avatar, "__APP_CONT__": cont,
            "__APP_TONIGHT__": tonight, "__APP_PATHWAYS__": paths}


# the App flow's colours, as the first run's theme variables, so its screens follow the chosen page
COLORMAP = {"#0A0A0D": "var(--bg)", "#F2EEE6": "var(--text)", "#E4DED2": "var(--text3)", "#D4B36A": "var(--acc)",
            "#E8CC8A": "var(--acchi)", "#A8A296": "var(--muted)", "#8F8778": "var(--faint)", "#16151B": "var(--surf2)",
            "#111015": "var(--surf)", "#2E2A22": "var(--bord)", "#2A2722": "var(--bord)", "#17140D": "var(--onacc)", "#8A7442": "var(--accline)"}


FIRST_POEM = [("عَلَى هَذِهِ الْأَرْضِ مَا يَسْتَحِقُّ الْحَيَاةْ:", "On this earth, there is that which makes life worth living:"),
           ("تَرَدُّدُ إِبْرِيلَ،", "April’s hesitation,"),
           ("رَائِحَةُ الْخُبْزِ فِي الْفَجْرِ،", "the scent of bread at dawn,"),
           ("آرَاءُ امْرَأَةٍ فِي الرِّجَالِ،", "a woman’s opinions about men,"),
           ("كِتَابَاتُ أَسْخِيلِيُوس،", "the writings of Aeschylus,"),
           ("أَوَّلُ الْحُبِّ،", "the beginning of love,")]


def embed(name, edits=(), transform=None):
    """A whole App flow frame as an iframe, as the viewer serves it (support.js and the x-dc logic stripped)."""
    s = open(os.path.join(CANVAS, name + ".dc.html"), encoding="utf-8").read()
    for a, b in edits:
        assert s.count(a) == 1, (name, a)
        s = s.replace(a, b)
    if transform:
        s = transform(s)
    s = s.replace('<script src="./support.js"></script>', "")
    s = re.sub(r'<script type="text/x-dc".*?</script>', "", s, flags=re.S)
    return f'<iframe class="appframe" title="{name}" srcdoc="{html_mod.escape(s, quote=True)}"></iframe>'


def themify(h):
    def one(m):
        st = m.group(1)
        for k, v in COLORMAP.items():
            st = re.sub(re.escape(k), v, st, flags=re.I)
        return f'style="{st}"'
    return re.sub(r'style="([^"]*)"', one, h)


def app_screen(name, prefix, keep_hero=False, edits=()):
    """A whole App flow screen's contents (inside its 390 x 844 root), ids prefixed, colours themed."""
    s = open(os.path.join(CANVAS, name + ".dc.html"), encoding="utf-8").read()
    root = elem(s, s.index('<div style="width:390px;height:844px'))
    inner = root[root.index(">") + 1:-len("</div>")]
    for a, b in edits:
        inner = inner.replace(a, b)
    inner = inner.replace('id="', f'id="{prefix}-').replace("url(#", f"url(#{prefix}-")
    if keep_hero:  # the patterned hero keeps its own light-on-colour text
        hero = elem(inner, inner.index("<div"))
        return hero + themify(inner[len(hero):])
    return themify(inner)


def page(src, f):
    html = src.replace("__TITLE__", f["title"]).replace(
        '<html lang="en" data-step="0" data-demo="0" data-variant="" data-tour="">',
        f'<html lang="en" data-step="{f["step"]}" data-demo="{f.get("demo", 1)}" '
        f'data-variant="{f.get("variant", "")}" data-tour="{f.get("tours", "")}">')
    if "patterns" in f.get("tours", ""):
        for n, (name, tone) in enumerate(COVER_TILES):
            html = html.replace("__COVERPAT__", tile_svg(name, tone, f"cv{n}"), 1)
    html = html.replace("__COVERPAT__", COVERPAT)
    if f["step"] < 8 and f.get("demo", 1):  # only frames that reach the end carry the app's Tonight and Pathways
        html = re.sub(r'<template id="(tApp9|tApp11|tReader|tExplore)">.*?</template>\n?', "", html, flags=re.S)
    if "app" not in f.get("tours", ""):  # only O.7b carries the App flow's parts
        html = re.sub(r'<template id="t3app">.*?</template>\n?', "", html, flags=re.S)
    return html


def place_validated_boards(canvas, notes, storyboards):
    """Place the boards validated on preview f803811. Keep the OAuth sheet in proposal."""
    boards = canvas["boards"]
    screen_names = ("OBArrival", "OBName", "OBReading", "OBReciter", "OBPage", "OBTourPoem",
                    "OBTourChosen", "OBTourAround", "OBThreshold", "OBEndB")
    left, top = 0, 34600
    for index, name in enumerate(screen_names):
        x = left + index * 470
        boards[name + ".dc.html"].update(page="bottom", x=x, y=top)
        notes["fl_" + name].update(page="bottom", x=x, y=top + 884)

    x, y = 0, top + 1320
    for name, layout in storyboards.items():
        if name in ("OBStoryboardSignIn.dc.html", "OBStoryboardReplay.dc.html"):
            continue
        if x and x + layout["w"] > 6500:
            x, y = 0, y + layout["h"] + 150
        layout.update(page="bottom", x=x, y=y)
        x += layout["w"] + 60

    storyboards["OBStoryboardSignIn.dc.html"].update(x=0, y=4900)
    storyboards["OBStoryboardReplay.dc.html"].update(page="bottom", x=3290, y=31024)
    for index, name in enumerate(("OBYouReplay", "OBYouReplayConfirm")):
        x = 2350 + index * 470
        boards[name + ".dc.html"].update(page="bottom", x=x, y=31024)
        notes["fl_" + name].update(page="bottom", x=x, y=31908)

    notes["fr_storyboard_app"] = {
        "kind": "title1", "maxW": 4400, "page": "bottom", "x": 0, "y": top - 150,
        "text": "9 · First Run · implemented and preview-validated",
    }
    notes["fr_welcome_replacement"] = {
        "fill": "gray", "w": 1100, "page": "bottom", "x": 0, "y": 25552,
        "text": "The implemented welcome is in the First Run section. Use Storyboard in this tab to jump there.",
    }
    notes["fr_storyboard"]["text"] = "Returning-reader sign-in · live callback validation pending"
    notes["fr_brief"]["text"] = (
        "The validated First Run screens and storyboard are in App flow. "
        "The returning-reader sign-in sheet remains here pending a successful live account return. "
        "O.10 is the interactive prototype, with QA states and shared motion references below."
    )
    notes["fr_retired_welcome"] = {
        "kind": "title1", "maxW": 3200, "page": "archive", "x": 0, "y": 27600,
        "text": "Previous First Run · 9.1–9.3",
    }
    for index, name in enumerate(("NWelcome", "NWelcomeRead", "NWelcomeFirst")):
        x = index * 470
        boards[name + ".dc.html"].update(page="archive", x=x, y=27800)
        canvas["notes"]["fl_" + name].update(page="archive", x=x, y=28684)


def build():
    src = open(os.path.join(HERE, "first_run_src.html"), encoding="utf-8").read()
    for k, v in ICONS.items():
        src = src.replace(k, v)
    src = src.replace("__NODES__", NODES)
    for k, v in app_parts().items():
        src = src.replace(k, v)
    assert not set(re.findall(r"__[A-Z0-9_]+__", src)) - {"__TITLE__", "__COVERPAT__"}, "unfilled placeholder"
    pages = {}
    for f in FRAMES:
        pages[f["name"]] = page(src, f)
        open(os.path.join(CANVAS, f["name"] + ".dc.html"), "w", encoding="utf-8").write(pages[f["name"]])
    for n in REMOVED:
        p = os.path.join(CANVAS, n + ".dc.html")
        if os.path.exists(p):
            os.remove(p)

    # P7 on the patterns board is O.8 itself, embedded, so it is always the exact animation
    pb = os.path.join(CANVAS, "OBPatterns.dc.html")
    board = open(pb, encoding="utf-8").read()
    o8 = pages["OBThreshold"].replace('<script src="./support.js"></script>', "")
    o8 = re.sub(r'<script type="text/x-dc".*?</script>', "", o8, flags=re.S)
    frame = f'<iframe class="p7f" title="O.8 threshold, looping" srcdoc="{html_mod.escape(o8, quote=True)}"></iframe>'
    board = re.sub(r"<!--P7-->.*?<!--/P7-->", lambda m: "<!--P7-->" + frame + "<!--/P7-->", board, flags=re.S)
    open(pb, "w", encoding="utf-8").write(board)

    cpath = os.path.join(CANVAS, "canvas.json")
    c = json.load(open(cpath, encoding="utf-8"))
    if not any(p["id"] == PAGE for p in c["pages"]):
        i = next(i for i, p in enumerate(c["pages"]) if p["id"] == "bottom")
        c["pages"].insert(i + 1, {"id": PAGE, "name": "First run · proposal"})
    EXTRA = extras()
    storyboards = dict(build_storyboard(CANVAS, {**pages, **{n: h for n, _, h, *_ in EXTRA}}))
    live = {name[:-8] for name in storyboards} | {f["name"] for f in FRAMES} | {e[0] for e in EXTRA} | {"OBMarkMotion"}
    for k in [k for k, b in c["boards"].items() if b.get("page") == PAGE and k.startswith("OB")
              and k != "OBPatterns.dc.html" and k[:-8] not in live]:
        del c["boards"][k]
    for k in [k for k, n in c["notes"].items() if n.get("page") == PAGE and k.startswith("fl_OB") and k[3:] not in live]:
        del c["notes"][k]
    c["order"] = [k for k in c["order"] if not (k.startswith("OB") and k != "OBPatterns.dc.html" and k[:-8] not in live)]
    c["noteOrder"] = [k for k in c["noteOrder"] if k in c["notes"] or not k.startswith("fl_OB")]
    notes = {
        "fr_title": {"kind": "title1", "maxW": 4600, "page": PAGE, "text": "First run at /new · proposal", "w": 240, "x": 0, "y": -300},
        "fr_brief": {"fill": "blue", "page": PAGE, "w": 860, "x": 0, "y": -200,
                     "text": "Built from the design prompt in web/design/prompts/first-run.md, working only from Brand · final. Arrival lets the mark draw before anything is asked; then four optional setup steps (name, reading, reciter, page), a three-screen tour, and a threshold into tonight's poem. The small mark at the top is the progress bar: one ring pair per setup step, the dot at the threshold. Every frame loops its own interaction; O.10 is clickable. The QA strip freezes key resting states. The storyboard below New patterns expands the tour scenes and setup choices into labelled stills, with motion beneath. Proposes replacing 9.1–9.3."},
        "fr_title2": {"kind": "title1", "maxW": 2400, "page": PAGE, "text": "New patterns", "w": 240, "x": 0, "y": 2560},
    }
    notes["fr_storyboard"] = {"kind": "title1", "maxW": 4000, "page": PAGE,
                              "text": "First run storyboard · stills and motion", "x": 0, "y": 4730}
    c["boards"].update(storyboards)
    for board in storyboards:
        if board not in c["order"]:
            c["order"].append(board)
    for f in FRAMES:
        c["boards"][f["name"] + ".dc.html"] = {"h": 844, "page": f.get("page", PAGE), "radius": 44, "title": f["title"], "w": 390, "x": f["x"], "y": f["y"]}
        notes["fl_" + f["name"]] = {"fill": "gray", "page": f.get("page", PAGE), "text": f["note"], "w": 390, "x": f["x"], "y": f["y"] + 884}
    # replay from You (O.11) at the end of the main row; the Understand sheet options in their own section
    for n, t, h, note, x, y in EXTRA:
        open(os.path.join(CANVAS, n + ".dc.html"), "w", encoding="utf-8").write(h)
        c["boards"][n + ".dc.html"] = {"h": 844, "page": PAGE, "radius": 44, "title": t, "w": 390, "x": x, "y": y}
        notes["fl_" + n] = {"fill": "gray", "page": PAGE, "text": note, "w": 390, "x": x, "y": y + 884}
        if n + ".dc.html" not in c["order"]:
            c["order"].append(n + ".dc.html")
    # the mark in motion, a reference to choose from for new screens, beside the patterns
    open(os.path.join(CANVAS, "OBMarkMotion.dc.html"), "w", encoding="utf-8").write(mark_motion(src))
    c["boards"]["OBMarkMotion.dc.html"] = {"h": 900, "page": PAGE, "title": "First run · the mark in motion: M.1–M.3", "w": 1450, "x": 2100, "y": 2860}
    if "OBMarkMotion.dc.html" not in c["order"]:
        c["order"].append("OBMarkMotion.dc.html")
    c["boards"]["OBPatterns.dc.html"] = {"h": 1624, "page": PAGE, "title": "First run · new patterns: P1–P7", "w": 2000, "x": 0, "y": 2860}
    for g, (t, _ns) in enumerate(ARCHIVE_GROUPS):
        notes[f"fr_arch{g}"] = {"kind": "title1", "maxW": 2400, "page": "archive", "text": "First run · " + t, "w": 240, "x": 0, "y": ARCHIVE_Y + g * 1300}
    for k in ("fr_title3", "fr_title4", "fr_brief4", "fr_title5", "fr_brief5"):
        c["notes"].pop(k, None)
    c["noteOrder"] = [k for k in c["noteOrder"] if k not in ("fr_title4", "fr_brief4", "fr_title5", "fr_brief5")]
    # the QA states strip
    proto = pages["OBPrototype"].replace('<script src="./support.js"></script>', "")
    proto = re.sub(r'<script type="text/x-dc".*?</script>', "", proto, flags=re.S)
    xs = {f["name"]: f["x"] for f in FRAMES}
    width = max(xs.values()) + 390
    cells = "".join(f'<figure style="left:{xs[n]}px"><figcaption><b>O.{k}</b> {html_mod.escape(t)}</figcaption>'
                    f'<iframe data-state="{k}" title="O.{k} · {html_mod.escape(t)}"></iframe></figure>' for k, n, t in QA_STATES)
    strip = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>First run · QA states</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Josefin+Sans:wght@300;400;600&display=swap">
<style>html,body{{margin:0;background:#0A0A0D;color:#F2EEE6;font-family:'Josefin Sans',sans-serif}}
.bd{{position:relative;width:{width}px;height:900px}}
figure{{position:absolute;top:0;margin:0;width:390px}}
figcaption{{height:40px;display:flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.06em;color:#A8A296}}
figcaption b{{font-weight:600;color:#D4B36A;letter-spacing:.1em}}
iframe{{display:block;width:390px;height:844px;border:0;border-radius:44px;background:#0A0A0D}}</style></head>
<body><div class="bd">{cells}</div>
<script type="application/json" id="proto">{json.dumps(proto).replace("</", "<\\/")}</script>
<script>
/* one copy of the O.10 prototype, opened once per state, frozen there */
const src=JSON.parse(document.getElementById('proto').textContent);
document.querySelectorAll('iframe[data-state]').forEach(f=>{{f.srcdoc=src.replace('data-demo="0"','data-demo="0" data-state="'+f.dataset.state+'"')}});
</script></body></html>
"""
    open(os.path.join(CANVAS, "OBStates.dc.html"), "w", encoding="utf-8").write(strip)
    c["boards"]["OBStates.dc.html"] = {"h": 900, "page": PAGE, "title": "First run · QA states, each under its step", "w": width, "x": 0, "y": STATES_Y}
    if "OBStates.dc.html" not in c["order"]:
        c["order"].append("OBStates.dc.html")
    c["noteOrder"] = [k for k in c["noteOrder"] if k != "fr_title3"]
    place_validated_boards(c, notes, storyboards)
    c["notes"].update(notes)
    for k in [f["name"] + ".dc.html" for f in FRAMES] + ["OBPatterns.dc.html"]:
        if k not in c["order"]:
            c["order"].append(k)
    for k in notes:
        if k not in c["noteOrder"]:
            c["noteOrder"].append(k)
    open(cpath, "w", encoding="utf-8").write(json.dumps(c, ensure_ascii=False, indent=2) + "\n")
    print("wrote", len(FRAMES), "frames and updated canvas.json")


if __name__ == "__main__":
    build()
