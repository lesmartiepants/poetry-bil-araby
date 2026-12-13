import importlib.util
import sys
import unittest
import unicodedata
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("tashkeel_vote", SCRIPTS / "tashkeel-vote.py")
vote = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vote)
import tashkeel_common as tc  # noqa: E402


def nfd(t):
    return unicodedata.normalize("NFD", t)


def v(src, catt, v3):
    return vote.vote_line(src, catt, v3)


def confs(res):
    return [c for c in res["letter_confs"] if c]


class VoteRules(unittest.TestCase):
    def test_agreeing_engines_fill_bare_source(self):
        r = v("كتب", "كَتَبَ", "كَتَبَ")
        self.assertEqual(r["text"], "كَتَبَ")
        self.assertEqual(set(confs(r)), {"agree"})
        self.assertEqual(r["disputed"], [])

    def test_source_breaks_tie_toward_one_engine(self):
        r = v("قال", "قَالَ", "قَالُ")
        self.assertEqual(r["text"], "قَالَ")  # source bare, catt wins, flagged
        r = v("قالُ", "قَالَ", "قَالُ")
        self.assertEqual(r["text"], "قَالُ")  # line-final source mark wins
        r = v("قالُ شيئا", "قَالَ شَيْئًا", "قَالُ شَيْئًا")
        self.assertEqual(r["text"], "قَالُ شَيْئًا")
        self.assertIn("source-tiebreak", confs(r))
        self.assertEqual(r["disputed"], [])

    def test_disputed_takes_catt_and_flags(self):
        r = v("كتب هذا", "كَتَبَ هَذَا", "كُتِبَ هَذَا")
        self.assertEqual(r["text"], "كَتَبَ هَذَا")
        self.assertEqual(len(r["disputed"]), 1)
        d = r["disputed"][0]
        self.assertEqual((d["word_index"], d["word_catt"], d["word_v3"], d["word_source"]), (0, "كَتَبَ", "كُتِبَ", "كتب"))

    def test_source_matching_neither_is_disputed_catt_wins(self):
        r = v("كتبَ هذا", "كُتِبَ هَذَا", "كُتِبَ هَذَا")  # agree beats source
        self.assertEqual(r["text"], "كُتِبَ هَذَا")
        r = v("كَتبَ هذا", "كُتِبَ هَذَا", "كِتْبَ هَذَا")
        self.assertEqual(r["text"].split()[0], "كُتِبَ")
        self.assertEqual(len(r["disputed"]), 1)

    def test_letters_spaces_asterisks_and_newlines_unchanged(self):
        src = "أَلَا يا ليتَ*  قد  كان"
        r = v(src, "أَلَا يَا لَيْتَ", "أَلَا يَا لَيْتَ")
        self.assertEqual(tc.unmarked(r["text"]), tc.unmarked(src))
        self.assertEqual(r["text"].count(" "), src.count(" "))

    def test_engine_never_deletes_source_mark(self):
        r = v("كَتب", "كتب", "كتب")
        self.assertEqual(r["text"], "كَتب")

    def test_unavailable_engine_is_flagged_not_trusted(self):
        r = v("كتب", "كَتَبَ", None)
        self.assertEqual(r["text"], "كَتَبَ")
        self.assertTrue(r["disputed"])
        r = v("كَتَبَ", "كَتَبَ", None)
        self.assertEqual(r["disputed"], [])


class PoetryOverrides(unittest.TestCase):
    def test_line_final_source_sukun_wins(self):
        r = v("يا عمرُ دارْ", "يَا عُمَرُ دَارِ", "يَا عُمَرُ دَارِ")
        self.assertEqual(r["text"].split()[-1], "دَارْ")

    def test_line_final_pausal_ha_wins(self):
        r = v("غيمة عائدهْ", "غَيْمَةٌ عَائِدِهِ", "غَيْمَةٌ عَائِدِهِ")
        self.assertTrue(r["text"].endswith("هْ"))

    def test_line_final_bare_with_disagreement_is_flagged(self):
        r = v("كتب", "كَتَبَ", "كَتَبُ")
        self.assertEqual(len(r["disputed"]), 1)

    def test_connecting_kasra_on_an_before_al(self):
        r = v("عن العراق", "عَنْ الْعِرَاقِ", "عَنْ الْعِرَاقِ")
        self.assertTrue(r["text"].startswith("عَنِ"))
        r = v("من الناس", "مِنْ النَّاسِ", "مِنْ النَّاسِ")
        self.assertTrue(r["text"].startswith("مِنَ"))

    def test_source_connecting_mark_kept(self):
        r = v("عَنِ العراق", "عَنْ الْعِرَاقِ", "عَنْ الْعِرَاقِ")
        self.assertTrue(r["text"].startswith("عَنِ"))

    def test_an_before_non_article_stays_with_engines(self):
        r = v("عن زيد", "عَنْ زَيْدٍ", "عَنْ زَيْدٍ")
        self.assertTrue(r["text"].startswith("عَنْ"))

    def test_metrical_wahwa_and_fahya_sukun_kept(self):
        r = v("وَهْوَ بشيرها", "وَهُوَ بَشِيرُهَا", "وَهُوَ بَشِيرُهَا")
        self.assertTrue(r["text"].startswith("وَهْوَ"))
        r = v("فهْيَ ممحلة", "فَهُيَ مُمْحِلَةٌ", "فَهُيَ مُمْحِلَةٌ")
        self.assertTrue(r["text"].startswith("فَهْيَ"))

    def test_wahwa_without_source_sukun_follows_engines(self):
        r = v("وهو بشيرها", "وَهُوَ بَشِيرُهَا", "وَهُوَ بَشِيرُهَا")
        self.assertTrue(r["text"].startswith("وَهُوَ"))


class Poem5499(unittest.TestCase):
    """Known cases from docs/tashkeel/5499-REVIEW.md."""

    def test_possessive_endings(self):
        for bare, good in (("موتي", "مَوْتِي"), ("ثيابي", "ثِيَابِي"), ("ناري", "نَارِي")):
            r = v(bare, good, good)
            self.assertEqual(r["text"], good)
            self.assertEqual(list(tc.lint_line(r["text"])), [], good)

    def test_possessive_beats_shadda_tanween_when_engines_split(self):
        bad = "مَوْتِيٌّ"
        r = v("موتي", "مَوْتِي", bad)
        self.assertEqual(r["text"], "مَوْتِي")  # catt wins, flagged
        self.assertEqual(len(r["disputed"]), 1)
        self.assertEqual(list(tc.lint_line(r["text"])), [])

    def test_tahta_and_fawqaha(self):
        r = v("تحت العجاج", "تَحْتَ الْعَجَاجِ", "تَحْتَ الْعَجَاجِ")
        self.assertEqual(r["text"].split()[0], "تَحْتَ")
        r = v("فوقها بيضة", "فَوْقَهَا بَيْضَةٌ", "فَوْقَهَا بَيْضَةٌ")
        self.assertEqual(r["text"].split()[0], "فَوْقَهَا")

    def test_makanan_with_source_tanween_on_alef(self):
        src = "مكاناً أقلهم"
        r = v(src, "مَكَانًا أَقَلُّهُمْ", "مَكَانًا أَقَلُّهُمْ")
        self.assertEqual(r["text"].split()[0], "مَكَاناً")  # source's alef-tanween spelling kept
        self.assertEqual(tc.unmarked(r["text"]), tc.unmarked(src))
        self.assertEqual(r["disputed"], [])


class SunLetterShadda(unittest.TestCase):
    def test_shadda_kept_when_source_has_it_and_mark_changes(self):
        r = v("وَالسّلْوَانُ", "وَالسُّلْوَانُ", "وَالسُّلْوَانُ")
        self.assertEqual(nfd(r["text"]), nfd("وَالسُّلْوَانُ"))

    def test_shadda_added_when_both_engines_agree(self):
        r = v("الناس", "النَّاسِ", "النَّاسِ")
        self.assertEqual(nfd(r["text"]), nfd("النَّاسِ"))


class HistoricalSpelling(unittest.TestCase):
    def test_shadda_written_on_alef_is_not_doubled(self):
        r = v("وما إلاّ", "وَمَا إِلَّا", "وَمَا إِلَّا")
        self.assertEqual(list(tc.lint_line(r["text"])), [])
        self.assertEqual(r["text"].count("\u0651"), 1)

    def test_alef_shadda_moves_to_consonant_when_engines_lack_it(self):
        r = v("وما إلاّ", "وَمَا إِلَا", "وَمَا إِلَا")
        self.assertEqual(list(tc.lint_line(r["text"])), [])
        self.assertEqual(r["text"].count("\u0651"), 1)


class PoemLevel(unittest.TestCase):
    def test_vote_poem_preserves_layout_and_reports_change(self):
        row = {"id": 1, "content": "كتب*  قال\nعن الناس", "diacritized_content": None, "served": True}
        eng = {}
        for line, out in (("كتب", "كَتَبَ"), ("قال", "قَالَ"), ("عن الناس", "عَنْ النَّاسِ")):
            eng[line] = (out, out)
        rec = vote.vote_poem(row, eng)
        self.assertTrue(rec["_invariant_ok"])
        self.assertEqual(rec["text"].count("*"), 1)
        self.assertEqual(rec["text"].count("\n"), 1)
        self.assertTrue(rec["changed_vs_production"])
        self.assertEqual(tc.unmarked(rec["text"]), tc.unmarked(row["content"]))
        self.assertEqual(rec["letters_disputed"], 0)


if __name__ == "__main__":
    unittest.main()
