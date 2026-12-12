"""Render First Run storyboard strips from the existing mock and replay sheets."""

import html
import json
import re
from pathlib import Path


# Each entry contains the storyboard stills followed by its motion previews.
STORYBOARD = [
    ("Arrival", "O.0 · Arrival", [
        ("0a", "O.0a", "Rings drawing"), ("0b", "O.0b", "Mark and wordmark"),
        ("0c", "O.0c", "Verse and Come in"),
    ], [("arrival", "O.0a → O.0b → O.0c → O.1a · Entering the app")]),
    ("SignIn", "O.0b · Returning-reader sign-in", [
        ("0b-open", "O.0b sheet", "Welcome back sheet open"),
    ], [("OBArrivalSignin", "O.0c ↔ O.0b sheet · Sign in and dismiss")]),
    ("Name", "O.1 · Your name", [
        ("1a", "O.1a", "Empty and generic"), ("1b", "O.1b", "Name in both greetings"),
    ], [("OBName", "O.1a → O.1b · Typing updates both greetings")]),
    ("Reading", "O.2 · How you read", [
        ("2a", "O.2a", "Arabic only"), ("2b", "O.2b", "+ English"),
        ("2c", "O.2c", "+ Sounds"), ("2d", "O.2d", "+ Sounds, vowel marks off"),
    ], [("OBReading", "O.2a–d · The lens folds layers in place and the vowel switch updates the verse")]),
    ("Reciter", "O.3 · Your reciter", [
        ("3a", "O.3a", "Azzam idle"), ("3b", "O.3b", "Azzam playing"),
        ("3c", "O.3c", "Widad playing"), ("3d", "O.3d", "Widad idle"),
    ], [("OBReciter", "O.3a–d · Switch and preview the two voices; the ring keeps breathing")]),
    ("Page", "O.4 · Your page", [
        ("4a", "O.4a", "Night"), ("4b", "O.4b", "Parchment"),
        ("4c", "O.4c", "Indigo"), ("4d", "O.4d", "Match my device in daytime"),
    ], [("OBPage", "O.4a → O.4b → O.4c → O.4a · The new palette opens from the swatch")]),
    ("PoemTour", "O.5 · In every poem", [
        ("5a", "O.5a", "Listen ready"), ("5b", "O.5b", "Listen, word lit"),
        ("5c", "O.5c", "Read, English unfolded"), ("5d", "O.5d", "Understand · Word"),
        ("5e", "O.5e", "Understand · Poem"), ("5f", "O.5f", "Understand · Poet"),
    ], [("OBTourPoem", "O.5a → O.5f → O.5a · Listen, Read, then Word → Poem → Poet")]),
    ("ChosenTour", "O.6 · Chosen for you", [
        ("6a", "O.6a", "Tonight’s poem and reason"), ("6b", "O.6b", "Journey before progress"),
        ("6c", "O.6c", "Three nodes lit"), ("6d", "O.6d", "Covers stacked"),
        ("6e", "O.6e", "Covers fanned"),
    ], [("OBTourChosen", "O.6a → O.6e → O.6a · Fade to the journey, light three nodes and fan the covers")]),
    ("AroundTour", "O.7 · Your way around", [
        ("7a", "O.7a", "Explore, eras and feelings"), ("7b", "O.7b", "Diwan before the heart"),
        ("7c", "O.7c", "Heart stamped"), ("7d", "O.7d", "Journey before the Continue strip"),
        ("7e", "O.7e", "Continue strip visible"),
    ], [("OBTourAround", "O.7a → O.7e → O.7a · Drift the chips, stamp the heart and raise Continue")]),
    ("Landing", "O.8 / O.9 · Threshold and first poem", [
        ("8a", "O.8a", "Threshold settled"), ("9a", "O.9a", "First-poem landing"),
    ], [("threshold", "Mark settles into O.8a; Read the first poem opens the arch to O.9a")]),
    ("Replay", "O.11 / O.11b · See the welcome again", [
        ("OBYouReplay", "O.11a", "Welcome row in You"),
        ("OBYouReplayConfirm", "O.11b", "Replay confirmation open"),
    ], [("replay", "O.11a ↔ O.11b · Confirmation sheet opens and dismisses")]),
]


def clean(source):
    source = source.replace('<script src="./support.js"></script>', "")
    return re.sub(r'<script type="text/x-dc".*?</script>', "", source, flags=re.S)


def replay_motion(source):
    # The confirmation frame already includes You beneath its drawer.
    source = source.replace('aria-label="See the welcome again" style=', 'aria-label="See the welcome again" class="replay-sheet" style=')
    source = source.replace("background:rgba(5,5,8,.6)", "background:rgba(5,5,8,.6);animation:replay-scrim 5s infinite")
    motion = """<style>
    .replay-sheet{animation:replay-sheet 5s infinite}
    @keyframes replay-sheet{
      0%,15%,84%,100%{transform:translateY(105%);animation-timing-function:cubic-bezier(.2,.7,.2,1)}
      21%,78%{transform:none;animation-timing-function:cubic-bezier(.2,.7,.2,1)}
    }
    @keyframes replay-scrim{0%,15%,84%,100%{opacity:0}21%,78%{opacity:1}}
    @media(prefers-reduced-motion:reduce){.replay-sheet,[style*="replay-scrim"]{animation:none!important}}
    </style>"""
    return source.replace("</head>", motion + "</head>", 1)


def encode_data(data):
    return json.dumps(data, ensure_ascii=False).replace("</", "<\\/")


def cell(key, caption, label="", attribute="data-source"):
    text = f"<b>{html.escape(label)}</b> " if label else ""
    return (f'<figure><figcaption>{text}{html.escape(caption)}</figcaption>'
            f'<iframe {attribute}="{key}" title="{html.escape(label + " " + caption, quote=True)}"></iframe></figure>')


def strip(title, stills, motions, sources):
    static_markup = "".join(cell(key, caption, label, "data-still") for key, label, caption in stills)
    motion_markup = "".join(cell(key, caption) for key, caption in motions)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<style>
*{{box-sizing:border-box}}
body{{margin:0;padding:22px;background:#101015;color:#f2eee6;font:16px/1.4 system-ui,sans-serif}}
h1{{font:500 27px/1.2 Georgia,serif;margin:0 0 10px}}
h2{{font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#d4b36a;margin:18px 0 6px}}
.row{{display:flex;gap:18px}}
figure{{margin:0;width:390px;flex:none}}
figcaption{{display:block;height:50px;padding:4px 3px;color:#cbc3b1;font-size:15px}}
b{{color:#d4b36a}}
iframe{{display:block;width:390px;height:844px;border:0;outline:1px solid #342f2a;border-radius:26px;background:#0a0a0d}}
</style></head><body>
<h1>{html.escape(title)}</h1>
<h2>Stills</h2><div class="row">{static_markup}</div>
<h2>Motion</h2><div class="row">{motion_markup}</div>
<script type="application/json" id="sources">{encode_data(sources)}</script>
<script>
const sources=JSON.parse(document.querySelector('#sources').textContent);
for(const frame of document.querySelectorAll('iframe[data-still]')){{
 const id=frame.dataset.still;
 frame.srcdoc=sources[id]??sources.prototype.replace('<html ', '<html data-story-still="'+id+'" ');
}}
const motion=new IntersectionObserver(entries=>{{
 for(const entry of entries){{
  if(!entry.isIntersecting)continue;
  const frame=entry.target;
  frame.srcdoc=sources[frame.dataset.source];
  motion.unobserve(frame);
 }}
}});
document.querySelectorAll('iframe[data-source]').forEach(frame=>motion.observe(frame));
</script></body></html>"""


def build_storyboard(canvas_dir, pages):
    """Yield generated board filenames and canvas metadata."""
    prototype = clean(pages["OBPrototype"])
    # The stills and handoff clips end at the landing. Keep the full app embeds in O.10.
    prototype = re.sub(r'(<template id="(?:tApp9|tApp11|tReader|tExplore)">).*?(</template>)',
                       r'\1\2', prototype, flags=re.S)
    sources = {
        **{key: clean(value) for key, value in pages.items()},
        "prototype": prototype,
        "arrival": prototype.replace("<html ", '<html data-story-motion="arrival" ', 1),
        "threshold": prototype.replace("<html ", '<html data-story-motion="threshold" ', 1),
        "replay": replay_motion(clean(pages["OBYouReplayConfirm"])),
    }
    x, y = 0, 4900
    height = 1980
    for suffix, title, stills, motions in STORYBOARD:
        width = max(len(stills), len(motions)) * 408 + 26
        if x and x + width > 6500:
            x, y = 0, y + height + 150
        ids = {key for key, _, _ in stills if key in sources} | {key for key, _ in motions}
        if any(key not in sources for key, _, _ in stills):
            ids.add("prototype")
        board = f"OBStoryboard{suffix}.dc.html"
        data = {key: sources[key] for key in sorted(ids)}
        Path(canvas_dir, board).write_text(strip(title, stills, motions, data), encoding="utf-8")
        yield board, {"page": "first-run", "title": "Storyboard · " + title, "x": x, "y": y, "w": width, "h": height, "scrollPreview": True}
        x += width + 60
