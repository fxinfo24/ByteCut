import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import GENERAL_OUTLINE, generate, generate_openrouter, get_sections, infer_title, slugify


class JsonResponse:
    def __init__(self, value):
        self.value = value

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None

    def read(self):
        return json.dumps(self.value).encode()


class EngineTests(unittest.TestCase):
    def test_slugify(self):
        self.assertEqual(slugify("Why Your 'Nice' Personality!"), "why-your-nice-personality")

    def test_infer_title(self):
        self.assertEqual(infer_title("# Hidden Fear\n\nSome notes", None), "Hidden Fear")

    def test_generate_package(self):
        with TemporaryDirectory() as temp:
            result = generate(
                "Why Sleep Matters",
                "Health / Performance",
                "Late nights reduce focus. The body struggles when habits stay inconsistent.",
                Path(temp),
            )
            folder = Path(result["folder"])
            self.assertEqual(len(result["files"]), 6)
            self.assertTrue((folder / "script.md").exists())
            self.assertTrue((folder / "storyboard.md").exists())
            self.assertTrue((folder / "metadata.md").exists())
            project = json.loads((folder / "project.json").read_text())
            self.assertEqual(len(project["sections"]), len(GENERAL_OUTLINE))
            self.assertEqual(project["sections"][0]["title"], "Hook")
            self.assertNotIn("Dark Psychology", (folder / "master-package.md").read_text())

    def test_custom_outline_is_not_locked_to_the_seed_shape(self):
        outline = ["Question", "Evidence", "Next step"]
        sections = get_sections(
            "Why Sleep Matters",
            "Sleep affects focus. Consistent routines can help.",
            outline,
        )
        self.assertEqual([heading for heading, _ in sections], outline)

    def test_cli_cost_ceiling_blocks_before_chat_completion(self):
        with TemporaryDirectory() as temp:
            with patch.dict("os.environ", {"BYTECUT_MAX_COST_USD": "0.001"}):
                with patch("urllib.request.urlopen") as urlopen:
                    urlopen.return_value = JsonResponse({
                        "data": [{
                            "id": "model/paid",
                            "pricing": {"prompt": "0.00001", "completion": "0.00001"},
                        }],
                    })
                    with self.assertRaisesRegex(RuntimeError, "blocked before sending"):
                        generate_openrouter(
                            "A topic",
                            "General",
                            "Source notes",
                            Path(temp),
                            "model/paid",
                            "test-key",
                        )
                    self.assertEqual(urlopen.call_count, 1)


if __name__ == "__main__":
    unittest.main()
