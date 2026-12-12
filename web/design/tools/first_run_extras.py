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
