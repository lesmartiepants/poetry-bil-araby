"""Extra frames on the First run page that are not steps of the flow:
the replay entry on You (O.11). The Understand sheet options live on branch design/understand-sheet.
build_first_run.py writes them and registers their boards."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
CANVAS = os.path.join(HERE, "..", "canvas")

CHEV_R = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
YOU_ROW = ('<p style="margin:10px 0 4px;font-size:10px;letter-spacing:0.2em;color:#D4B36A">THE WELCOME</p>'
           '<div style="border-radius:14px;background:#111015;border:1px solid #2A2722"><a href="#" style="text-decoration:none;display:flex;align-items:center;gap:12px;padding:11px 14px;color:#A8A296">'
           '<div style="flex:1"><p style="margin:0;font-size:14px;color:#F2EEE6">See the welcome again</p>'
           '<p style="margin:2px 0 0;font-size:12px;color:#A8A296">The first run, from the door to the first poem</p></div>'
           f'{CHEV_R}</a></div>')
ACCOUNT = '<p style="margin:10px 0 4px;font-size:10px;letter-spacing:0.2em;color:#D4B36A">ACCOUNT</p>'
CONFIRM = """<div style="position:absolute;inset:0;background:rgba(5,5,8,.6)"></div>
<div role="dialog" aria-label="See the welcome again" style="position:absolute;left:0;right:0;bottom:0;background:#141318;border-top:1px solid #2A2722;border-radius:28px 28px 0 0;padding:12px 26px 40px;text-align:center">
<div style="width:40px;height:4px;border-radius:2px;background:#3A362F;margin:0 auto 22px"></div>
<p style="margin:0;font-family:'Cormorant Garamond',serif;font-size:28px;color:#F2EEE6">See the welcome again?</p>
<p style="margin:10px 0 24px;font-family:'Cormorant Garamond',serif;font-size:17px;line-height:1.4;color:#A8A296">The four choices start from your settings now; change any or skip. Your diwan stays as it is. It ends on the first poem.</p>
<a href="#" style="display:flex;align-items:center;justify-content:center;height:52px;border-radius:26px;background:#D4B36A;color:#141318;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:.2em">SEE IT AGAIN</a>
<a href="#" style="display:block;margin-top:16px;color:#A8A296;text-decoration:none;font-size:12px;letter-spacing:.2em">NOT NOW</a></div>"""


def you():
    s = open(os.path.join(CANVAS, "NYou.dc.html"), encoding="utf-8").read()
    assert s.count(ACCOUNT) == 1
    a = s.replace(ACCOUNT, YOU_ROW + ACCOUNT)
    i = a.rindex("</nav>") + len("</nav>")
    b = a[:i] + CONFIRM + a[i:]
    return [
        ("OBYouReplay", "O.11 · You · See the welcome again", a,
         "The only way back into the first run. A new section on You, above Account: See the welcome again. The landing (O.9) is shown only from here or on a first visit, never otherwise."),
        ("OBYouReplayConfirm", "O.11b · You · replay confirm", b,
         "A short confirm, because replaying takes over the screen. The four setup steps start from the current settings, so nothing changes unless the reader changes it. See it again opens O.0 Arrival; the run ends on the landing (O.9) and the first poem."),
    ]


def extras():
    """[(name, title, html, note, x, y)]"""
    out = []
    for i, (n, t, h, note) in enumerate(you()):
        out.append((n, t, h, note, (12 + i) * 470, 0))
    # the Understand sheet options (#873) are parked on branch design/understand-sheet
    return out


def mark_motion(src):
    """The mark in motion: M.1 arrival, M.2 threshold, M.3 progress. CSS and the mark are lifted from first_run_src.html."""
    import re
    def one(pat):
        m = re.findall(pat, src, flags=re.S | re.M)
        assert len(m) == 1, pat
        return m[0]
    tokens = one(r"^\.ph\{(--bg:[^\n]*)\n")
    root = one(r"^:root\{--e:[^\n]*\}$")
    svg = one(r"^svg \.base\{[^\n]*\}$") + "\n" + one(r"^svg \.lit\{[^\n]*\}$")
    arrival = src[src.index("/* ---------- O.0 arrival ---------- */"):src.index("\n.av{")]
    threshold = "\n".join(re.findall(r"^\.s8(?:\.on)? \.bm[^\n]*$", src, flags=re.M)) + "\n" + one(r"^@keyframes settle[^\n]*$")
    progress = "\n".join(re.findall(r"^\.pm[^\n]*$", src, flags=re.M))
    markjs = src[src.index("const P=[["):src.index("$$('[data-mark]')")]
    lattice = one(r'<svg class="lattice".*?</svg>')
    wordmark = one(r'<div class="wm">.*?</div>')
    cards = [
        ("M.1", "Arrival · the mark draws, then the wordmark writes",
         "From O.0. First contact: a first open, a splash, a return after a long time away. Once per visit, never on every screen.",
         [("Lattice", "fade to 32%", "0", "1.6s", "ease-out"), ("Rings 1–4", "draw", "0.10 / 0.32 / 0.54 / 0.76s", "0.8s each", "brand ease"),
          ("Dot", "pop", "1.4s", "0.45s", "brand ease"), ("Halo", "ripple", "1.5s", "1.3s", "ease-out"),
          ("شعر بالعربي", "write, right to left", "1.55s", "0.9s", "brand ease"), ("poetry in Arabic", "rise", "2.25s", "0.6s", "brand ease")],
         f'<div class="stage s0" data-loop="6000">{lattice}<div class="am" data-mark="big"></div>{wordmark}</div>',
         "the finished mark and wordmark, lattice at 32%."),
        ("M.2", "Threshold · the finished mark settles",
         "From O.8. Arrival at an end state: done, ready, welcome. The mark is already whole; it turns into place and the dot lands.",
         [("Mark", "settle from −22.5°, 90%, 40% opacity", "0", "1.0s", "brand ease"), ("Dot", "pop", "0.55s", "0.5s", "brand ease"),
          ("Halo", "ripple", "0.65s", "1.4s", "ease-out")],
         '<div class="stage s8" data-loop="3600" style="padding-top:90px;box-sizing:border-box"><div class="bm" data-mark="done"></div></div>',
         "the whole mark, dot in place."),
        ("M.3", "Progress · one ring per step, the dot at the end",
         "From the first run's top bar (P1). Progress through a short, fixed sequence: each finished step lights a ring; the last step lands the dot.",
         [("Ring n", "draws when step n is done", "on step change", "0.7s", "brand ease"), ("Dot", "fills gold", "at the last step", "0.3s", "ease")],
         '<div class="stage" style="display:flex;align-items:center;justify-content:center"><div class="pm" id="pm" style="position:static;margin:0;width:120px;height:120px"></div></div>',
         "the rings lit so far; nothing moves."),
    ]
    body = ""
    for k, t, use, rows, stage, still in cards:
        trs = "".join(f"<tr><td>{a}</td><td>{b}</td><td>{c}</td><td>{d}</td><td>{e}</td></tr>" for a, b, c, d, e in rows)
        body += (f'<section class="card"><p class="k">{k}</p><h2>{t}</h2><p class="use">{use}</p>{stage}'
                 f'<table><tr><th>Part</th><th>Motion</th><th>Delay</th><th>Duration</th><th>Easing</th></tr>{trs}</table>'
                 f'<p class="rm"><b>Reduced motion</b> · still end frame: {still}</p></section>')
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>First run · the mark in motion</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Reem+Kufi:wght@500;700&family=Josefin+Sans:wght@200;300;400;600&display=swap">
<style>
{root}
html,body{{margin:0;background:#0A0A0D}}
.bd{{{tokens} display:flex;gap:40px;padding:32px;color:var(--text);font-family:'Josefin Sans',sans-serif;width:max-content}}
{svg}
{arrival}
{threshold}
{progress}
.pm svg{{width:120px;height:120px}}
.card{{width:430px}}
.k{{margin:0;font-size:11px;letter-spacing:.2em;color:var(--acc)}}
h2{{margin:6px 0 8px;font-weight:400;font-size:20px}}
.use{{margin:0 0 16px;font-size:13px;line-height:1.5;color:var(--muted);min-height:58px}}
.stage{{position:relative;width:390px;height:400px;margin:0 20px;overflow:hidden;border:1px solid var(--hair);border-radius:28px;background:var(--bg)}}
.stage.s0 .am{{top:86px}}.stage.s0 .wm{{top:220px}}
table{{width:100%;margin-top:18px;border-collapse:collapse;font-size:12px}}
th{{text-align:left;font-weight:400;font-size:10px;letter-spacing:.14em;color:var(--faint);padding:0 6px 6px 0;text-transform:uppercase}}
td{{padding:7px 6px 7px 0;border-top:1px solid var(--hair);color:var(--text3);vertical-align:top}}
td:first-child{{color:var(--text)}}
.rm{{margin:14px 0 0;font-size:12px;color:var(--muted)}}.rm b{{font-weight:600;color:var(--text3)}}
</style></head><body><div class="bd">{body}</div>
<script>
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
{markjs}
$$('[data-mark]').forEach(e=>e.innerHTML=mark(1));$('#pm').innerHTML=mark(1);
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
/* M.1, M.2: replay the CSS on a loop */
$$('[data-loop]').forEach(s=>{{const run=()=>{{s.classList.remove('on');void s.offsetWidth;s.classList.add('on')}};run();if(!still)setInterval(run,+s.dataset.loop)}});
/* M.3: light one ring per step, then the dot, then start over */
const rings=$$('#pm .r'),dot=$('#pm .dot');
function prog(){{rings.forEach(r=>r.classList.remove('on'));dot.style.fill='';
 rings.forEach((r,i)=>setTimeout(()=>r.classList.add('on'),700+i*900));setTimeout(()=>dot.style.fill='var(--acc)',700+4*900+300)}}
if(still){{rings.forEach(r=>r.classList.add('on'));dot.style.fill='var(--acc)'}}else{{prog();setInterval(prog,6500)}}
</script></body></html>
"""
