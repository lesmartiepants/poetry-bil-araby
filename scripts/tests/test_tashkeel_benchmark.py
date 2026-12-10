"""Tests for frozen selection, split isolation and benchmark scoring."""

import importlib.util
import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
SPEC = importlib.util.spec_from_file_location(
    "evaluate_tashkeel", SCRIPTS / "evaluate-tashkeel.py"
)
benchmark = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(benchmark)


def snapshot(text, era="abbasid"):
    return {"content": text, "diacritized_content": text, "era": era}


class TashkeelBenchmarkTests(unittest.TestCase):
    def test_duplicate_groups_link_exact_copies_and_overlapping_excerpts(self):
        sources = {
            40: snapshot("إلى شجر يلوح على ثرى نجد فوق رمل"),
            10: snapshot("إِلَى شَجَرٍ يَلُوحُ*عَلَى ثَرَى نَجْدٍ فَوْقَ رَمْلٍ"),
            20: snapshot("ذهب رفيقي إلى شجر يلوح على ثرى نجد فوق رمل واسع"),
            30: snapshot("لعل زهور النهر تفتح عند الصباح وتطيب الربوع"),
        }
        expected = {40: 10, 10: 10, 20: 10, 30: 30}
        self.assertEqual(benchmark.duplicate_groups(sources), expected)
        self.assertEqual(
            benchmark.duplicate_groups(dict(reversed(list(sources.items())))), expected
        )

    def test_balanced_selection_reserves_entire_groups_and_excludes_known_ids(self):
        sources = {
            1: snapshot("أقبل زيد فوق الرملة قبل الصباح والمدى"),
            2: snapshot("اقبل زيد فوق الرملة قبل الصباح والمدى"),
            3: snapshot("أشرق القمر"),
            4: snapshot("عبر السيل", "modern"),
            5: snapshot("أَمْطَرَتِ الدِّيَارُ"),
            6: snapshot("طاب الوصل", "modern"),
            7: snapshot("أظل النخيل أمام الدار"),
            8: snapshot("أَظَلَّ النَّخِيلُ أَمَامَ الدَّارِ"),
        }
        texts = {
            1: "أَقْبل زيد فوق الرملة قبل الصباح والمدى",
            3: "أَشْرَقَ القمر",
            4: "عبر السيل",
            5: "أَمْطَرَتِ الدِّيَارُ",
            6: "طَابَ الوصل",
            7: "أظَلَّ النخيل أمام الدار",
            8: "أَظَلَّ النَّخِيلُ أَمَامَ الدَّارِ",
        }
        baseline = {poem_id: {"lines": [text]} for poem_id, text in texts.items()}
        args = (sources, baseline, ("served", "old"), "fixed-seed", [7])
        manifest = benchmark.freeze(*args, count=2)
        self.assertEqual(manifest, benchmark.freeze(*args, count=2))
        self.assertEqual(sum(item["changed"] for item in manifest["sample"]), 2)
        self.assertEqual(
            len({item["duplicate_group"] for item in manifest["sample"]}), 4
        )
        self.assertEqual(manifest["excluded_duplicate_ids"], [7, 8])
        self.assertNotIn(7, manifest["holdout_ids"])
        self.assertNotIn(8, manifest["holdout_ids"])
        self.assertEqual(1 in manifest["holdout_ids"], 2 in manifest["holdout_ids"])

    def test_manifest_is_write_once_and_bound_to_input_hashes(self):
        payload = {
            "schema_version": 1,
            "snapshot_sha256": "source",
            "baseline_sha256": "baseline",
        }
        manifest = {**payload, "freeze_sha256": benchmark.digest(payload)}
        with TemporaryDirectory() as folder:
            path = Path(folder) / "freeze.json"
            benchmark.write_json(path, manifest)
            self.assertEqual(
                benchmark.read_frozen(path, "source", "baseline"), manifest
            )
            with self.assertRaises(FileExistsError):
                benchmark.write_json(path, manifest)
            with self.assertRaisesRegex(ValueError, "differs from the frozen"):
                benchmark.read_frozen(path, "source", "new-baseline")
            path.write_text(json.dumps({**manifest, "baseline_sha256": "new-baseline"}))
            with self.assertRaisesRegex(ValueError, "integrity check failed"):
                benchmark.read_frozen(path, "source", "new-baseline")

    def test_annotation_outcomes_and_corpus_stats_keep_unknowns_visible(self):
        served = {
            1: ["هَذَا قَلْبُيٌّ"],
            2: ["طَبِيبٌ عَرَبِيٌّ"],
            3: ["قَبْلَ الصباح"],
        }
        baseline = {
            1: ["هَذَا قَلْبُيٌّ"],
            2: ["طَبِيبٌ عَرَبِيٌّ"],
            3: ["قَبْلَ الصباح"],
        }
        new = {1: ["هَذَا قَلْبِي"], 2: ["طَبِيبٌ عَرَبِي"], 3: ["قُبُلَ الصباح"]}
        manifest = {
            "sample": [{"id": poem_id} for poem_id in served],
            "holdout_ids": [*served, 4],
        }
        variants = [
            (1, 2, "possessive", "positive", "قَلْبِي", "قَلْبُيٌّ"),
            (2, 2, "possessive", "control", "عَرَبِيٌّ", "عَرَبِي"),
            (3, 1, "temporal", "control", "قَبْلَ", "قِبَلَ"),
        ]
        records = [
            {
                "id": poem_id,
                "line": 1,
                "word": word,
                "issue": issue,
                "case": case,
                "accepted": [accepted],
                "rejected": [rejected],
            }
            for poem_id, word, issue, case, accepted, rejected in variants
        ]
        with TemporaryDirectory() as folder:
            path = Path(folder) / "annotations.jsonl"
            path.write_text("\n".join(map(json.dumps, records)))
            annotations = benchmark.read_annotations(path, manifest, served)
            output = benchmark.evaluate_annotations(
                annotations, served, baseline, new, manifest["sample"]
            )
            stats = output["summary"]["holdout"]
            self.assertEqual(
                stats["baseline_to_new"],
                {
                    "fixed": 1,
                    "regressed": 1,
                    "retained": 0,
                    "unresolved": 0,
                "unverified_change": 1,
                    "accepted_unverified_before": 0,
                },
            )
            self.assertEqual(stats["unannotated_sample_poems"], 0)
            self.assertEqual(len(stats["by_issue_and_case"]), 3)
            path.write_text(json.dumps({**records[0], "id": 4, "split": "development"}))
            with self.assertRaisesRegex(ValueError, "mixes the holdout"):
                list(
                    benchmark.read_annotations(path, manifest, {**served, 4: served[1]})
                )
        diff = benchmark.corpus_diff(served, new)
        self.assertEqual(diff["poems_changed"], 3)
        self.assertEqual(diff["skeleton_changed_ids"], [])
        self.assertEqual(diff["change_size_histogram"], {1: 3})

    def test_whole_poem_gate_requires_completeness_95_percent_and_no_regressions(self):
        candidates = {poem_id: ["أَشْرَقَ القَمَرُ", "وطَابَ الوَصْلُ"] for poem_id in range(1, 61)}
        sample = [{"id": poem_id} for poem_id in candidates]
        reviews = {
            poem_id: {
                "text_sha256": benchmark.digest(lines),
                "lines": [
                    {"line": 1, "status": "clean"},
                    {"line": 2, "status": "clean"},
                ],
            }
            for poem_id, lines in candidates.items()
        }
        reviewed_all = benchmark.evaluate_whole_poems(reviews, sample, candidates, [])
        self.assertTrue(reviewed_all["gate_passed"])
        self.assertEqual(reviewed_all["minimum_clean_poems"], 57)
        no_last_review = {
            poem_id: review for poem_id, review in reviews.items() if poem_id != 60
        }
        incomplete = benchmark.evaluate_whole_poems(
            no_last_review, sample, candidates, []
        )
        self.assertEqual(incomplete["missing_review_ids"], [60])
        self.assertFalse(incomplete["gate_passed"])

        reviews[1]["lines"][0].update(status="issue", evidence="End vowel breaks rhyme")
        for poem_id in (2, 3):
            reviews[poem_id]["lines"][1].update(
                status="uncertain", evidence="Reading unresolved"
            )
        threshold = benchmark.evaluate_whole_poems(reviews, sample, candidates, [])
        self.assertEqual(
            (
                threshold["clean_poems"],
                threshold["issue_poems"],
                threshold["uncertain_poems"],
            ),
            (57, 1, 2),
        )
        self.assertTrue(threshold["gate_passed"])
        controls = [
            {
                "case": "control",
                "served_to_new": "retained",
                "baseline_to_new": "regressed",
            }
        ]
        regression = benchmark.evaluate_whole_poems(
            reviews, sample, candidates, controls
        )
        self.assertEqual(regression["verified_control_regressions"], 1)
        self.assertFalse(regression["gate_passed"])

        controls[0]["baseline_to_new"] = "unverified_change"
        unknown = benchmark.evaluate_whole_poems(reviews, sample, candidates, controls)
        self.assertEqual(unknown["unverified_control_changes"], 1)
        self.assertFalse(unknown["gate_passed"])

        reviews[4]["lines"][0].update(status="issue", evidence="Meter mismatch")
        self.assertFalse(
            benchmark.evaluate_whole_poems(reviews, sample, candidates, [])[
                "gate_passed"
            ]
        )

    def test_whole_poem_reviews_reject_stale_text_bad_positions_and_missing_evidence(
        self,
    ):
        candidates = {1: ["أَشْرَقَ القَمَرُ", "وطَابَ الوَصْلُ"]}
        sample = [{"id": 1}]
        text_hash = benchmark.digest(candidates[1])
        clean = [{"line": 1, "status": "clean"}, {"line": 2, "status": "clean"}]
        review = {"text_sha256": text_hash, "lines": clean}
        with self.assertRaisesRegex(ValueError, "exact candidate text"):
            benchmark.evaluate_whole_poems(
                {1: {**review, "text_sha256": "stale"}}, sample, candidates, []
            )
        with self.assertRaisesRegex(ValueError, "outside the frozen sample"):
            benchmark.evaluate_whole_poems({2: review}, sample, candidates, [])
        with self.assertRaisesRegex(ValueError, "one verdict for every"):
            benchmark.evaluate_whole_poems(
                {1: {**review, "lines": clean[:1]}}, sample, candidates, []
            )
        with self.assertRaisesRegex(ValueError, "number each line in order"):
            benchmark.evaluate_whole_poems(
                {1: {**review, "lines": [clean[0], clean[0]]}}, sample, candidates, []
            )
        with self.assertRaisesRegex(ValueError, "requires evidence"):
            benchmark.evaluate_whole_poems(
                {
                    1: {
                        **review,
                        "lines": [clean[0], {"line": 2, "status": "uncertain"}],
                    }
                },
                sample,
                candidates,
                [],
            )


if __name__ == "__main__":
    unittest.main()
