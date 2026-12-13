"""Regression tests for the offline source-first merge and linter."""

import importlib.util
import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from tashkeel_common import lint_line, rhyme_profile

spec = importlib.util.spec_from_file_location(
    "tashkeel_merge", SCRIPTS / "tashkeel-merge.py"
)
merge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(merge)

screen_spec = importlib.util.spec_from_file_location(
    "screen_tashkeel_edits", SCRIPTS / "screen-tashkeel-edits.py"
)
screen = importlib.util.module_from_spec(screen_spec)
screen_spec.loader.exec_module(screen)

SOURCE_5499 = (
    "قُل لأُمِّ البنَينِ إن حانَ مَوتي*تَبكِني لِلنِّزالِ تَحتَ العَجاجِ"
    "*وَللبس الدِّلاَص يَغشَى ثيابي*فَوقَها بَيضَةٌ كضَوءِ السِّراجِ"
    "*وَلِرفعي على الرَّبَاوَةِ ناري*عَلَماً لِلمُضلِّ واللَّيلُ داجِ"
    "*وَلِكَرِّي الكُمَيتَ في حَوَمةش ال*مَوتِ مَكاناً أَقلُّهُم فيهِ ناجِ"
)
STORED_5499 = (
    "قُلْ لِأُمِّ الْبُنَّيْنِ إِن حَانَ مَوْتُيٌّ* تَبْكِنِي لِلنِّزَالِ تَحُتَّ الْعَجَاجِ"
    " * وَلِلَبْسَ الدِّلاَص يَغْشَى ثِيَابُيٌّ* فَوَّقَهَا بَيْضَةٌ كَضَوْءِ السِّرَاجِ"
    " * وَلِرَفْعِي عَلَى الرَّبَاوَةِ نَارَيٌّ* عَلَمًا لِلْمُضِلِّ وَاللَّيْلُ دَاجِ"
    " * وَلِكَرِّي الْكُمَيْتَ فِي حَوَمةش الَ * مَوْتِ مَكَاِنَا أَقَلُّهُمْ فيهِ نَاجِ"
)


class TashkeelTests(unittest.TestCase):
    def merge(self, source, stored):
        return merge.merge_poem(
            {"id": 5499, "content": source, "diacritized_content": stored}
        )

    def test_poem_5499_recovers_source_without_inventing_a_reading(self):
        candidate, _, audit, notes = self.merge(SOURCE_5499, STORED_5499)
        lines = candidate["lines"]
        self.assertEqual(len(lines), 8)
        self.assertIn("مَوتِي", lines[0])
        self.assertIn("البنَينِ", lines[0])
        self.assertIn("تَحتَ", lines[1])
        self.assertIn("ثِيَابِي", lines[2])
        self.assertIn("نَارِي", lines[4])
        self.assertIn("مَكَاناً", lines[7])
        self.assertIn("حَوَمةش", lines[6])
        self.assertEqual(
            {note["issue"] for note in notes},
            {"suspected_stray_letter", "check_connected_hemistich"},
        )
        self.assertGreater(audit["added_on_bare_source"], 0)
        self.assertFalse(any(list(lint_line(line)) for line in lines))

    def test_preserves_explicit_nisba_and_geminate_tanween(self):
        candidate, *_ = self.merge("طَبِيبٌ عَرَبِيٌّ وحَيٌّ", "طَبِيبٌ عَرَبِيّ وحَيُّ")
        self.assertEqual(candidate["lines"], ["طَبِيبٌ عَرَبِيٌّ وحَيٌّ"])

    def test_contextual_possessives_restore_the_attested_reading(self):
        for source, donor, expected in (
            ("وَسِرُّ قَلبي", "وَسِرُّ قَلْبِيٌّ", "وَسِرُّ قَلْبِي"),
            ("حَشوَ قَلبي", "حَشوَ قَلْبِيٌّ", "حَشوَ قَلْبِي"),
            (
                "في عَيني ونَشرُكِ في يَدي",
                "في عَيني ونَشرُكِ في يَدِيٌّ",
                "في عَيني ونَشرُكِ في يَدِي",
            ),
            ("عِقْدِ ثَغْرِ حبيبي", "عِقْدِ ثَغْرِ حَبيبِيٌّ", "عِقْدِ ثَغْرِ حَبِيبِي"),
            ("بَقاءَ أَيّامِ عُمري", "بَقاءَ أَيّامِ عُمَرِيٌّ", "بَقاءَ أَيّامِ عُمْرِي"),
        ):
            with self.subTest(source=source):
                candidate, *_ = self.merge(source, donor)
                self.assertEqual(candidate["lines"], [expected])
                self.assertEqual(
                    candidate["rule_hits"]["contextual_possessive_ending"], 1
                )
                self.assertEqual(list(lint_line(expected)), [])

    def test_contextual_possessives_abstain_without_continuous_source_evidence(self):
        for source, donor, expected in (
            ("دَوَاءٌ قلبي", "دَوَاءٌ قَلْبِيٌّ", "دَوَاءٌ قَلْبِيٌّ"),
            ("وَسِرُّ، قلبي", "وَسِرُّ، قَلْبِيٌّ", "وَسِرُّ، قَلْبِيٌّ"),
            ("وَسِرٌّ قلبي", "وَسِرٌّ قَلْبِيٌّ", "وَسِرٌّ قَلْبِيٌّ"),
            ("وَسِرُّ قلبي مَكْنُونٌ", "وَسِرُّ قَلْبِيٌّ مَكْنُونٌ", "وَسِرُّ قَلْبِيٌّ مَكْنُونٌ"),
            ("وَسِرُّ قَلْبِيٍّ", "وَسِرُّ قَلْبِيٌّ", "وَسِرُّ قَلْبِيٍّ"),
            ("وَسِرُّ قُلبِي", "وَسِرُّ قَلْبِيٌّ", "وَسِرُّ قُلبِي"),
            ("وَسِرُّ قلبي", "وَسِرُّ قَلْبِيٍّ", "وَسِرُّ قَلْبِيٍّ"),
            ("جاعلاً قبرَه قلبي", "جاعلاً قبرَه قَلْبِيٌّ", "جاعلاً قبرَه قَلْبِيٌّ"),
        ):
            with self.subTest(source=source, donor=donor):
                candidate, *_ = self.merge(source, donor)
                self.assertEqual(candidate["lines"], [expected])
                self.assertNotIn("contextual_possessive_ending", candidate["rule_hits"])

    def test_conflicting_donor_does_not_round_out_another_reading(self):
        candidate, *_ = self.merge("تَكونوا", "تَكَوَّنُوا")
        self.assertEqual(candidate["lines"], ["تَكونوا"])

    def test_clean_source_orthographic_variants_and_homographs(self):
        self.assertEqual(list(lint_line("رَأَيْتُ خَيْلَاً وعَنَّ حَادِثٌ فِيَّ فِي الْبِلاْدِ")), [])
        self.assertEqual(list(lint_line("دَوَاءٌ قَلْبِيٌّ")), [])
        self.assertEqual(next(lint_line("حَانَ مَوْتُيٌّ"))[1], "possessive_ending")

    def test_rejects_impossible_marks(self):
        findings = list(lint_line("مَكَاِنَا وَمُِدُنٌ َ"))
        self.assertEqual(
            {rule for _, rule in findings},
            {"medial_alef_mark", "stacked_marks", "unattached_mark"},
        )

    def test_rhyme_requires_majority_and_does_not_touch_pause(self):
        self.assertIsNone(rhyme_profile(["دَاجِ", "نَاجُ", "العَجَاج"]))
        candidate, *_ = self.merge(
            "موتي*العَجاجِ*ثيابي*السِّراجِ*ناري*داج*نهاري*ناجْ",
            "مَوْتُيٌّ*الْعَجَاجِ*ثِيَابُيٌّ*السِّرَاجِ*نَارَيٌّ*دَاجُ*نهاري*ناجْ",
        )
        self.assertTrue(candidate["lines"][5].endswith("جِ"))
        self.assertTrue(candidate["lines"][7].endswith("جْ"))

    def test_reads_source_supported_temporal_adverbs(self):
        for source, donor, expected in (
            ("قَبلَ ذاكَ", "قَبَلَ ذَاكَ", "قَبْلَ ذَاكَ"),
            ("بَعدَ عِزٍّ", "بَعُدَ عِزٍّ", "بَعْدَ عِزٍّ"),
            ("مِن قَبلِ الهِجاءِ", "مِنْ قِبَلِ الهِجَاءِ", "مِنْ قَبلِ الهِجَاءِ"),
        ):
            with self.subTest(source=source):
                candidate, *_ = self.merge(source, donor)
                self.assertEqual(candidate["lines"], [expected])

    def test_temporal_rule_leaves_verbs_other_senses_and_ambiguous_text(self):
        for source, donor, expected in (
            ("بَعُدَ دَارُهُ", "بَعُدَ دَارُهُ", "بَعُدَ دَارُهُ"),
            ("قَبِلَ ذَاكَ", "قَبِلَ ذَاكَ", "قَبِلَ ذَاكَ"),
            ("مِن قِبَلِ الأَميرِ", "مِنْ قِبَلِ الأَمِيرِ", "مِنْ قِبَلِ الأَمِيرِ"),
            ("قَبلَ، ذاكَ", "قَبَلَ، ذَاكَ", "قَبَلَ، ذَاكَ"),
            ("بَعدَ أمر", "بَعُدَ أَمْرٌ", "بَعُدَ أَمْرٌ"),
        ):
            with self.subTest(source=source):
                candidate, *_ = self.merge(source, donor)
                self.assertEqual(candidate["lines"], [expected])
                self.assertNotIn("temporal_adverb_sukun", candidate["rule_hits"])

    def test_source_supported_internal_sukun(self):
        for source, donor, expected, changed in (
            ("أَنتَ حاضرٌ", "أَنَتَ حاضرٌ", "أَنْتَ حاضرٌ", True),
            ("وَأَنتِ التي", "وَأَنَتِ التي", "وَأَنْتِ التي", True),
            ("فَلَيسَ جوابٌ", "فَلَيِسَ جوابٌ", "فَلَيْسَ جوابٌ", True),
            ("أَنَّتْ ألماً", "أَنَّتْ ألماً", "أَنَّتْ ألماً", False),
            ("أنت حاضرٌ", "أَنَتَ حاضرٌ", "أَنَتَ حاضرٌ", False),
            ("لَيسَ جوابٌ", "لَيْسَ جوابٌ", "لَيْسَ جوابٌ", False),
        ):
            with self.subTest(source=source, donor=donor):
                candidate, *_ = self.merge(source, donor)
                self.assertEqual(candidate["lines"], [expected])
                self.assertEqual(
                    bool(candidate["rule_hits"].get("source_supported_sukun")), changed
                )

    def test_letter_mismatch_is_not_auto_corrected(self):
        with self.assertRaisesRegex(ValueError, "different_line_skeleton"):
            self.merge("قَلْبِي", "كَلْبِي")

    def test_second_judge_receives_only_source_preserving_and_lint_clean_edits(self):
        self.assertEqual(
            screen.check_edit("تَحتَ العَجاجِ", "تَحُتَ العَجاجِ", "تَحْتَ العَجاجِ"),
            "independent_judge",
        )
        self.assertEqual(
            screen.check_edit("تَحتَ العَجاجِ", "تَحُتَ العَجاجِ", "تَحْتَ العَجاجُ"),
            "source_mark_conflict",
        )
        self.assertEqual(
            screen.check_edit("حَوَمةش", "حَوَمةش", "حَوْمَةِ"), "letter_or_layout_change"
        )
        self.assertEqual(screen.check_edit("مَكاناً", "مَكاناً", "مَكَاِنَاً"), "lint")

    def test_groups_review_leads_without_treating_them_as_verified(self):
        self.assertEqual(
            screen.error_families("بَعُدَ عِزٍّ", "بَعْدَ عِزٍّ", "independent_judge"),
            ("temporal_adverb_sukun",),
        )
        self.assertEqual(
            screen.error_families("هَذَا مَرْأَى", "هَذَا مَآبٌ", "letter_or_layout_change"),
            ("letter_or_layout_change",),
        )
        self.assertEqual(screen.error_families("عَرَبِيٌّ", "عَرَبِيٌّ", "no_edit"), ("no_edit",))

    def test_cli_is_repeatable_and_accounts_for_withheld_rows(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            snapshot, output, report = (
                root / file for file in ("in.jsonl", "out.jsonl", "report.json")
            )
            rows = [
                {
                    "id": 5499,
                    "content": SOURCE_5499,
                    "diacritized_content": STORED_5499,
                },
                {"id": 2, "content": "بُِيتٌ", "diacritized_content": None},
            ]
            snapshot.write_text(
                "".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8"
            )
            command = [
                sys.executable,
                "-B",
                SCRIPTS / "tashkeel-merge.py",
                snapshot,
                "--output",
                output,
                "--report",
                report,
            ]
            subprocess.run(command, check=True)
            first = output.read_bytes(), report.read_bytes()
            subprocess.run(command, check=True)
            self.assertEqual(first, (output.read_bytes(), report.read_bytes()))
            audit = json.loads(report.read_text(encoding="utf-8"))
            self.assertEqual(
                (audit["rows"], audit["eligible"], audit["withheld_by_lint"]), (2, 1, 1)
            )
            subprocess.run(
                [sys.executable, "-B", SCRIPTS / "tashkeel-lint.py", output], check=True
            )


if __name__ == "__main__":
    unittest.main()
