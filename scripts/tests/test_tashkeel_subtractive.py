"""Tests for the subtractive option-2 tashkeel candidate (never adds a mark)."""

import importlib.util
import json
import os
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from tashkeel_common import MARKS, lint_line, split_lines  # noqa: E402

SPEC = importlib.util.spec_from_file_location(
    "tashkeel_subtractive", SCRIPTS / "tashkeel-subtractive.py"
)
sub = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sub)

SOURCE_5499 = (
    "قُل لأُمِّ البنَينِ إن حانَ مَوتي*تَبكِني لِلنِّزالِ تَحتَ العَجاجِ*"
    "وَللبس الدِّلاَص يَغشَى ثيابي*فَوقَها بَيضَةٌ كضَوءِ السِّراجِ*"
    "وَلِرفعي على الرَّبَاوَةِ ناري*عَلَماً لِلمُضلِّ واللَّيلُ داجِ*"
    "وَلِكَرِّي الكُمَيتَ في حَوَمةش ال*مَوتِ مَكاناً أَقلُّهُم فيهِ ناجِ"
)
PROD_5499 = (
    "قُلْ لِأُمِّ الْبُنَّيْنِ إِن حَانَ مَوْتُيٌّ* تَبْكِنِي لِلنِّزَالِ تَحُتَّ الْعَجَاجِ * "
    "وَلِلَبْسَ الدِّلاَص يَغْشَى ثِيَابُيٌّ* فَوَّقَهَا بَيْضَةٌ كَضَوْءِ السِّرَاجِ * "
    "وَلِرَفْعِي عَلَى الرَّبَاوَةِ نَارَيٌّ* عَلَمًا لِلْمُضِلِّ وَاللَّيْلُ دَاجِ * "
    "وَلِكَرِّي الْكُمَيْتَ فِي حَوَمةش الَ * مَوْتِ مَكَاِنَا أَقَلُّهُمْ فيهِ نَاجِ"
)


def out(production, source):
    return sub.process(production, source)[0]


def strip(text):
    return "".join(c for c in text if c not in MARKS)


class Poem5499Tests(unittest.TestCase):
    def setUp(self):
        self.text, self.info = sub.process(PROD_5499, SOURCE_5499)

    def test_possessive_endings_restored(self):
        for word in ("مَوْتي", "ثِيَابي", "نَاري"):
            self.assertIn(word, self.text)
        for bad in ("مَوْتُيٌّ", "ثِيَابُيٌّ", "نَارَيٌّ"):
            self.assertNotIn(bad, self.text)

    def test_tahta_fawqa_makanan(self):
        self.assertIn("تَحتَ", self.text)
        self.assertIn("مَكَانًا", self.text)
        self.assertNotIn("مَكَاِنَا", self.text)

    def test_source_marked_letters_restored(self):
        # source marks only the first ن (fatha) and the last ن; the shadda is contradicted.
        self.assertIn("الْبنَيْنِ", self.text)
        self.assertNotIn("الْبُنَّيْنِ", self.text)

    def test_fawqaha_source_marked_letters(self):
        self.assertIn("فَوقَها", self.text)
        self.assertNotIn("فَوَّقَهَا", self.text)

    def test_layout_and_skeleton_identical(self):
        self.assertEqual(strip(self.text), strip(PROD_5499))

    def test_idempotent(self):
        self.assertEqual(out(self.text, SOURCE_5499), self.text)


class RuleTests(unittest.TestCase):
    def test_nisba_controls_untouched(self):
        for word in ("عَدُوٌّ", "حَيٌّ", "عَرَبِيٌّ", "إِلَيَّ", "ثُمَّ", "قُوَّةٌ"):
            self.assertEqual(out(word, strip(word)), word)

    def test_nisba_with_kasra_not_treated_as_possessive(self):
        self.assertEqual(out("قَلْبِيٌّ", "قلبي"), "قَلْبِيٌّ")

    def test_function_word_shadda_removed(self):
        self.assertEqual(out("عَلَّى لَمَّ", "على لم"), "عَلى لَم")

    def test_function_word_shadda_deletes_every_mark_on_the_letter(self):
        self.assertEqual(out("لَمَّ يَزُرْهَا", "لَم يَزُرها"), "لَم يَزُرْهَا")
        self.assertEqual(out("لَمَّ", "لم"), "لَم")
        self.assertEqual(out("قَدَّ", "قَد"), "قَد")
        self.assertEqual(out("مِنَّ", "مِن"), "مِن")
        self.assertEqual(out("عَنِّ", "عَن"), "عَن")

    def test_inna_is_a_real_shadda_and_kept(self):
        self.assertEqual(out("إِنَّ", "إِن"), "إِنَّ")

    def test_verb_homograph_kept_when_source_is_silent(self):
        self.assertEqual(out("مَنَّ", "من"), "مَنَّ")

    def test_sun_letter_shadda_kept_after_article(self):
        cases = [
            ("لِلنِّسَاءِ", "لِلنِساءِ"),
            ("النِّسَاءِ", "النِساءِ"),
            ("بِالنَّهَارِ", "بِالنَهارِ"),
            ("النَّهَارِ", "النَهارِ"),
            ("التَّشْبِيهُ", "التَشبيهُ"),
            ("وَالتَّشْبِيهُ", "وَالتَشبيهُ"),
            ("فَالنَّهَارِ", "فَالنَهارِ"),
            ("كَالنَّهَارِ", "كَالنَهارِ"),
            ("وَبِالنَّهَارِ", "وَبِالنَهارِ"),
            ("اللَّيْلُ", "الليلُ"),
            ("النَّهَارِ", "النهارِ"),
        ]
        for production, source in cases:
            self.assertEqual(out(production, source), production, source)

    def test_sun_letter_exemption_does_not_fire_contradicted_rule(self):
        # other vowels in the word must survive; ه keeps its fatha
        text = out("النَّهَارِ", "النَهارِ")
        self.assertIn("هَ", text)

    def test_sun_letter_exemption_needs_matching_vowel(self):
        # source gives a different vowel: source wins as before
        self.assertEqual(out("النَّهَارِ", "النُهارِ"), "النُهارِ")

    def test_function_word_shadda_kept_when_source_marks_it(self):
        self.assertEqual(out("لَمَّ", "لَمَّ"), "لَمَّ")

    def test_thumma_and_verb_homographs_kept(self):
        self.assertEqual(out("ثُمَّ مَنَّ", "ثم من"), "ثُمَّ مَنَّ")

    def test_medial_alef_mark_removed(self):
        self.assertEqual(out("نَاِصِرٌ", "ناصر"), "نَاصِرٌ")

    def test_stacked_vowels_removed_not_guessed(self):
        self.assertEqual(out("قَدَِ", "قد"), "قَد")

    def test_alef_shadda_removed(self):
        self.assertEqual(out("سَمَاّءِ", "سماء"), "سَمَاءِ")

    def test_nonfinal_tanween_removed(self):
        self.assertEqual(out("كِتَابٌُ", "كتاب"), "كِتَابُ".replace("ُ", ""))

    def test_source_wins_where_it_marks(self):
        self.assertEqual(out("جَبَلٌ", "جَبَلِ"), "جَبَلِ")

    def test_fathatan_spelling_equivalent(self):
        self.assertEqual(out("مَكَانًا", "مكاناً"), "مَكَانًا")
        self.assertEqual(out("مَكَاناً", "مكانًا"), "مَكَاناً")

    def test_skeleton_mismatch_left_unchanged(self):
        text, info = sub.process("كِتَابُّ", "كتب")
        self.assertEqual(text, "كِتَابُّ")
        self.assertFalse(info["skeleton_ok"])

    def test_layout_preserved(self):
        production = "قَدَِ  لَمَّ*\nعَلَّى * هَلَّ"
        text = out(production, "قد لم*\nعلى * هل")
        self.assertEqual(strip(text), strip(production))
        self.assertNotEqual(text, production)


class CorpusPropertyTests(unittest.TestCase):
    SERVED = Path(os.environ.get("TASHKEEL_SERVED", "/private/tmp/pba-tashkeel.UMj1UBEs/served.jsonl"))

    @unittest.skipUnless(SERVED.exists(), "served.jsonl not available")
    def test_never_adds_a_mark_and_preserves_layout(self):
        checked = 0
        with open(self.SERVED, encoding="utf-8") as handle:
            lines = handle.readlines()
        for line in lines:
            row = json.loads(line)
            production = row.get("diacritized_content") or row["content"]
            text, info = sub.process(production, row["content"])
            self.assertEqual(strip(text), strip(production), row["id"])
            if not info["skeleton_ok"]:
                self.assertEqual(text, production)
                continue
            prod = sub.Parsed(production)
            src = sub.Parsed(row["content"])
            new = sub.Parsed(text)
            self.assertEqual(new.letters, prod.letters)
            for i, mark in enumerate(new.marks):
                if set(mark) <= set(prod.marks[i]):
                    continue
                # a new mark may only appear where the human source put it
                self.assertTrue(
                    src.marks[i] and set(mark) == set(src.marks[i]),
                    (row["id"], i, mark, prod.marks[i], src.marks[i]),
                )
            for ln in split_lines(text):
                list(lint_line(ln))
            checked += 1
        self.assertGreater(checked, 4000)


if __name__ == "__main__":
    unittest.main()
