"""Extra frames on the First run page that are not steps of the flow:
the Understand sheet options (#873) and the replay entry on You (O.11).
build_first_run.py writes them and registers their boards."""
import html as html_mod
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
CANVAS = os.path.join(HERE, "..", "canvas")
# the Understand sheet options have their own canvas tab (work parked for later; see #873)
SHEET_PAGE = "understand"

FONTS = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Aref+Ruqaa:wght@700'
         '&family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Josefin+Sans:wght@300;400;600&display=swap">')

CSS = """
*{box-sizing:border-box}html,body{margin:0;background:#0A0A0D}
.ph{width:390px;height:844px;position:relative;overflow:hidden;background:#0A0A0D;color:#F2EEE6;font-family:'Josefin Sans',sans-serif}
.rd{position:absolute;inset:0;padding:66px 26px 0;text-align:center}
.rd .t{font-family:'Aref Ruqaa',serif;font-weight:700;font-size:30px;color:#D4B36A}
.rd .s{font-size:11px;letter-spacing:.18em;color:#A8A296;margin-top:6px}
.rd .v{font-family:Amiri,serif;font-size:26px;line-height:1.7;margin-top:22px;direction:rtl}
.rd .e{font-family:'Cormorant Garamond',serif;font-style:italic;font-size:16px;color:#A8A296}
.rd .hit{color:#D4B36A;border-bottom:1.5px solid #D4B36A}
.hd{position:absolute;top:18px;left:18px;width:40px;height:40px;border-radius:20px;border:1px solid #2A2722;display:flex;align-items:center;justify-content:center;color:#A8A296}
.scrim{position:absolute;inset:0;background:rgba(5,5,8,.55)}
.sh{position:absolute;left:0;right:0;bottom:0;background:#141318;border-top:1px solid #2A2722;border-radius:28px 28px 0 0;padding:12px 22px 28px;overflow:hidden}
.grab{width:40px;height:4px;border-radius:2px;background:#3A362F;margin:0 auto 14px}
.k{font-size:10px;letter-spacing:.2em;color:#D4B36A;margin:0 0 6px}
.w{display:flex;align-items:flex-start;gap:12px}
.w .ar{font-family:Amiri,serif;font-weight:700;font-size:40px;line-height:1.45;color:#D4B36A}
.w .tr{font-family:'Cormorant Garamond',serif;font-style:italic;font-size:15px;color:#A8A296}
.w .sp{flex:1}
.btnc{width:40px;height:40px;border-radius:20px;border:1px solid #D4B36A;color:#D4B36A;display:flex;align-items:center;justify-content:center}
.x{width:40px;height:40px;display:flex;align-items:center;justify-content:center;color:#A8A296}
.gl{font-family:'Cormorant Garamond',serif;font-style:italic;font-size:30px;margin:8px 0 12px}
.p{font-family:'Cormorant Garamond',serif;font-size:19px;line-height:1.4;margin:0 0 12px}
.p2{color:#A8A296}
.root{border-radius:16px;background:#1B1A20;padding:14px}
.root .rl{display:flex;justify-content:center;gap:26px;font-family:Amiri,serif;font-size:40px;color:#D4B36A;direction:rtl;margin:2px 0 10px}
.root .fm{display:flex;gap:8px;direction:rtl}
.root .fm span{flex:1;border:1px solid #2A2722;border-radius:12px;padding:8px 4px;text-align:center;font-family:Amiri,serif;font-size:20px}
.root .fm small{display:block;direction:ltr;font-family:'Josefin Sans',sans-serif;font-size:11px;color:#A8A296;margin-top:2px}
.root .fm .on{border-color:#D4B36A;color:#D4B36A}
.tabs{display:flex;background:#0E0D11;border-radius:22px;padding:4px;margin:0 0 16px}
.tabs span{flex:1;height:34px;border-radius:18px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;letter-spacing:.16em;color:#A8A296}
.tabs .on{background:#D4B36A;color:#141318}
.sec{border-top:1px solid #24222A;margin-top:16px;padding-top:14px}
.door{display:flex;align-items:center;gap:12px;border:1px solid #2A2722;border-radius:14px;padding:12px 14px;margin-top:10px}
.door div{flex:1}.door b{display:block;font-weight:400;font-size:14px}.door small{font-size:12px;color:#A8A296}
.door i{font-style:normal;font-family:Amiri,serif;font-size:15px;color:#D4B36A;margin-left:6px}
.fade{position:absolute;left:0;right:0;bottom:0;height:90px;background:linear-gradient(transparent,#141318)}
"""

CHEV_L = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>'
CHEV_R = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg>'
CLOSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'

# one word, one poem, one poet: Majnun, as in the tour (O.5)
READER = f"""<div class="rd"><div class="hd">{CHEV_L}</div>
<div class="t" lang="ar">أمرُّ على الديار</div><div class="s">I PASS BY THE DWELLINGS · MAJNUN LAYLA</div>
<div class="v" lang="ar">أَمُرُّ عَلى <span class="hit">الدِيارِ</span> دِيارِ لَيلى</div><div class="e">I pass by the dwellings, Layla’s dwellings,</div>
<div class="v" lang="ar">أُقَبِّلُ ذا الجِدارَ وَذا الجِدارا</div><div class="e">and kiss this wall, and then that wall.</div></div>"""

WORD_HEAD = f"""<div class="w"><div><div class="ar" lang="ar">الدِيارِ</div><div class="tr">ad-diyār</div></div><span class="sp"></span>
<span class="btnc" role="button" aria-label="Hear the word">{PLAY}</span><span class="x" role="button" aria-label="Close">{CLOSE}</span></div>"""
WORD_GLOSS = '<div class="gl">the dwellings</div>'
WORD_LINE = ('<p class="k">IN THIS LINE</p><p class="p">The houses of Layla’s people, empty now. The plural matters: '
             'he passes one, then the next.</p>')
WORD_ROOT = """<div class="root"><p class="k">THE ROOT · TURNING</p><div class="rl" lang="ar"><span>د</span><span>و</span><span>ر</span></div>
<div class="fm" lang="ar"><span>دَوْر<small>a turn</small></span><span>دائِرة<small>a circle</small></span><span class="on">دِيار<small>dwellings</small></span></div></div>"""
POEM = ('<p class="p">He walks past the empty houses and kisses one wall, then the next. Then the turn: it was never the walls. '
        'Every brick he touches is a way of touching her.</p><p class="p p2">Poets before him stopped at ruined camps to weep. Majnun keeps walking.</p>')
POET = ('<p class="p">Qays ibn al-Mulawwah, Najd, the 7th century. When Layla’s family married her to another man, he took to the desert, '
        'and the tribes called him Majnun, possessed.</p><p class="p p2">His love became the pattern for devoted love in Arabic, Persian and Urdu poetry.</p>')


def doc(title, body):
    return (f'<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>{html_mod.escape(title)}</title>{FONTS}'
            f'<style>{CSS}</style></head><body><div class="ph">{body}</div></body></html>\n')


def sheet(top, inner, fade=False):
    return READER + f'<div class="scrim"></div><div class="sh" style="top:{top}px"><div class="grab"></div>{inner}' + ('<div class="fade"></div>' if fade else "") + "</div>"


def sheets():
    tabs = lambda on: '<div class="tabs" role="tablist">' + "".join(
        f'<span role="tab" aria-selected="{str(i == on).lower()}"{" class=on" if i == on else ""}>{t}</span>' for i, t in enumerate(("WORD", "POEM", "POET"))) + "</div>"
    u1 = sheet(118, tabs(0) + WORD_HEAD + WORD_GLOSS + WORD_LINE + WORD_ROOT)
    u2 = sheet(118, WORD_HEAD + WORD_GLOSS + WORD_LINE + WORD_ROOT +
               '<div class="sec"><p class="k">THIS POEM</p>' + POEM + '</div><div class="sec"><p class="k">THE POET · MAJNUN LAYLA</p>' + POET + "</div>", fade=True)
    u3 = sheet(330, WORD_HEAD + WORD_GLOSS + WORD_LINE +
               f'<div class="door"><div><b>This poem<i lang="ar">القصيدة</i></b><small>What the turn in line 3 does</small></div>{CHEV_R}</div>'
               f'<div class="door"><div><b>The poet<i lang="ar">الشاعر</i></b><small>Majnun Layla, the 7th century</small></div>{CHEV_R}</div>')
    return [
        ("OBSheetTabs", "U.1 · Tabs: Word · Poem · Poet · one sheet, three tabs (#873)", u1,
         "The #873 proposal and what O.5 shows. One sheet, opened from a word (on Word) or from Insights (on Poem); the tabs swap the body. Familiar, and the poem and the poet are one tap away. Cost: a full sheet and a tab bar for every word tap, the most frequent tap in the reader."),
        ("OBSheetScroll", "U.2 · One scroll, word first · no tabs", u2,
         "One continuous sheet: the word, then This poem, then The poet, each under a small kicker. Nothing to choose; reading on is the way deeper. Opened from Insights it scrolls to This poem. Cost: the word sheet gets long, and the poet is a long way down."),
        ("OBSheetPeek", "U.3 · Word card, then deeper · recommended", u3,
         "A half sheet with just the word: Arabic, sounds, meaning, play. Two doors below: This poem and The poet; either one lifts the sheet to full height on that section (U.2's body). Insights opens it straight at This poem. The word tap stays fast, and depth is one tap further on. Recommended. If chosen, O.5's card shows the word card and its two doors instead of tabs."),
    ]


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
    ref = [("FRWordGloss", "U.0a · Today · the word sheet (reference)"), ("NInsights", "U.0b · Today · the Insights sheet (reference)")]
    for i, (src, t) in enumerate(ref):
        s = open(os.path.join(CANVAS, src + ".dc.html"), encoding="utf-8").read()
        out.append(("OBSheetRef" + "ab"[i], t, s, "The app as it is: two sheets. App flow · " + src + ".", i * 470, 0, SHEET_PAGE))
    for i, (n, t, body, note) in enumerate(sheets()):
        out.append((n, t, doc(t, body), note, (2 + i) * 470, 0, SHEET_PAGE))
    return out
