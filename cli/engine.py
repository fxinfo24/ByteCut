#!/usr/bin/env python3
"""Offline YouTube Content Engine CLI."""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import time
import urllib.request
import urllib.error
from pathlib import Path


GENERAL_OUTLINE = [
    "Hook",
    "Question or promise",
    "Context",
    "Core explanation",
    "Evidence or example",
    "Practical takeaway",
    "Closing",
]

PSYCHOLOGY_SEED_OUTLINE = [
    "Hook",
    "The visible pattern",
    "What may drive it",
    "Evidence and uncertainty",
    "The cost",
    "Common interpretations",
    "A useful distinction",
    "Practical response",
    "Example in context",
    "Closing reflection",
]


def slugify(value: str) -> str:
    value = re.sub(r"[^\w\s-]", "", value.lower())
    return re.sub(r"[-\s]+", "-", value).strip("-") or "untitled-video"


def clean_sentences(text: str) -> list[str]:
    if text.lstrip().startswith("---"):
        parts = text.lstrip().split("---", 2)
        if len(parts) == 3:
            text = parts[2]
    text = re.sub(r"[#*_`\[\]()>]", " ", text)
    text = re.sub(r"\s+", " ", text)
    sentences = re.findall(r"[^.!?\u0964]+[.!?\u0964]?", text)
    return [sentence.strip() for sentence in sentences if len(sentence.strip()) > 20][:12]


def first_source_line(text: str) -> str:
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            return line
    return ""


def infer_title(text: str, supplied: str | None) -> str:
    if supplied:
        return supplied.strip()
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("# "):
            title = line.removeprefix("# ").strip()
            title = re.sub(r"^[^\w]*\s*", "", title)
            return title.strip()
    return first_source_line(text).strip()[:100] or "Untitled YouTube Video"


def get_sections(
    title: str,
    notes: str,
    outline: list[str] | None = None,
) -> list[tuple[str, str]]:
    source = clean_sentences(notes)
    titles = outline or GENERAL_OUTLINE
    sections = []
    for index, heading in enumerate(titles):
        if index == 0:
            body = f"Open with a specific question, tension, or promise relevant to {title}."
        elif index == len(titles) - 1:
            body = f"Close by summarizing the main idea and offering one practical next step related to {title}."
        elif index - 1 < len(source):
            body = source[index - 1]
        else:
            body = f"Develop {heading.lower()} with clear reasoning, concrete examples, and the source material provided."
        sections.append((heading, body))
    return sections


def create_script(title: str, niche: str, sections: list[tuple[str, str]]) -> str:
    lines = [
        f"# {title}",
        "",
        f"* **Niche:** {niche}",
        f"* **Estimated length:** 6-7 minutes",
        "",
        "## Video Script",
        "",
    ]
    total = 350
    for index, (heading, body) in enumerate(sections):
        start = index * total // max(len(sections), 1)
        minutes, seconds = divmod(start, 60)
        lines += [f"### [{minutes:02d}:{seconds:02d}] {heading}", "", body, ""]
    return "\n".join(lines)


def create_storyboard(title: str, sections: list[tuple[str, str]]) -> str:
    lines = [
        f"# Storyboard: {title}",
        "",
        "**Canvas:** Warm yellow",
        "**Style:** 2D flat-vector, thick black outlines",
        "",
    ]
    for index, (heading, body) in enumerate(sections, start=1):
        lines += [
            f"## Scene {index}",
            f"* **Section:** {heading}",
            f"* **Prompt:** A clear flat-vector scene illustrating {heading.lower()}: {body}",
            "* **Camera:** Medium centered shot with a slow push-in",
            "* **Motion:** One clear visual action, 6-second loop",
            "* **Text:** Short on-screen phrase highlighting the key idea",
            "",
        ]
    return "\n".join(lines)


def create_thumbnail(title: str) -> str:
    return f"""# Thumbnail Concepts: {title}

## Concept 1: Clear Promise
- Pure white background
- Giant centered title: **{title.upper()}**
- Highlight the key phrase with one contrasting color
- Use one simple visual tied to the topic
- Flat vector style with thick black outlines

## Concept 2: Before and After
- Show a clear contrast related to the topic
- Keep each side visually distinct
- Bold split contrast and low text density

## Concept 3: Simple Metaphor
- One central object or character
- A simple metaphor for the main idea
- Use a restrained, high-contrast palette
"""


def create_metadata(title: str, niche: str, sections: list[tuple[str, str]]) -> str:
    keywords = [
        niche.lower().replace("&", " "),
        title.lower(),
        "guide",
        "education",
    ]
    headings = [heading.lower() for heading, _ in sections]
    return f"""# Metadata: {title}

## Title options
1. {title}
2. A Practical Guide to {title}
3. What to Know About {title}

## Description
Explore {title.lower()} with a clear explanation, useful examples, and practical next steps.

## Timestamps
{chr(10).join(f"- {(i * 350 // max(len(sections),1)) // 60:02d}:{(i * 350 // max(len(sections),1)) % 60:02d} - {heading}" for i, (heading, _) in enumerate(sections))}

## Keywords
{", ".join(dict.fromkeys(keywords))}

## Comment prompt
What is one question or experience this topic brings up for you?

## Hashtags
#{" #".join(k.replace(" ", "") for k in dict.fromkeys(keywords))}
"""


def generate(
    title: str | None,
    niche: str,
    notes: str,
    output: Path,
    outline: list[str] | None = None,
    force: bool = False,
) -> dict:
    resolved_title = infer_title(notes, title)
    sections = get_sections(resolved_title, notes, outline)
    folder = output / slugify(resolved_title)
    folder.mkdir(parents=True, exist_ok=True)

    files = {
        "master-package.md": f"""# Master Content Package

**Title:** {resolved_title}
**Niche:** {niche}
**Target length:** 6-7 minutes

## Production checklist
- [ ] Record voiceover
- [ ] Create {len(sections)} storyboard scenes
- [ ] Generate thumbnail
- [ ] Align ambient music and SFX
- [ ] Export 4K
- [ ] Publish metadata
""",
        "script.md": create_script(resolved_title, niche, sections),
        "storyboard.md": create_storyboard(resolved_title, sections),
        "thumbnail.md": create_thumbnail(resolved_title),
        "metadata.md": create_metadata(resolved_title, niche, sections),
        "project.json": json.dumps({
            "title": resolved_title,
            "niche": niche,
            "sections": [{"title": name, "summary": body} for name, body in sections],
        }, indent=2, ensure_ascii=False),
    }
    if not force:
        for filename, content in files.items():
            target = folder / filename
            if target.exists() and target.read_text(encoding="utf-8") != content:
                raise RuntimeError(f"Refusing to overwrite modified file {target}; pass --force to overwrite.")
    for filename, content in files.items():
        (folder / filename).write_text(content, encoding="utf-8")
    return {"title": resolved_title, "folder": str(folder), "files": sorted(files)}


def generate_openrouter(
    title: str | None,
    niche: str,
    notes: str,
    output: Path,
    model: str,
    api_key: str,
    outline: list[str] | None = None,
    force: bool = False,
) -> dict:
    resolved_title = infer_title(notes, title)
    section_titles = outline or GENERAL_OUTLINE
    prompt = f"""Create a rigorous YouTube video outline.

Title: {resolved_title}
Niche: {niche}
Source notes:
{notes}

Return only valid JSON in this exact shape:
{{"sections":[{{"title":"...","body":"..."}}]}}

Use exactly these section titles in this order:
{chr(10).join(f"{index + 1}. {heading}" for index, heading in enumerate(section_titles))}

Make each body 2-4 grounded sentences."""

    messages = [
        {
            "role": "system",
            "content": "You are a rigorous YouTube editor. Avoid unsupported facts.",
        },
        {"role": "user", "content": prompt},
    ]
    request_payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.6,
        "max_tokens": 3500,
        "usage": {"include": True},
    }

    raw_budget = os.getenv("BYTECUT_MAX_COST_USD", "").strip()
    try:
        budget = float(raw_budget)
    except ValueError as error:
        raise RuntimeError("Set BYTECUT_MAX_COST_USD to a non-negative amount before OpenRouter generation.") from error
    if not math.isfinite(budget) or budget < 0:
        raise RuntimeError("BYTECUT_MAX_COST_USD must be a non-negative number.")

    model_request = urllib.request.Request(
        f"{os.getenv('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1').rstrip('/')}/models",
        headers={"Authorization": f"Bearer {api_key}"},
    )
    try:
        with urllib.request.urlopen(model_request, timeout=30) as response:
            catalog = json.loads(response.read().decode("utf-8"))
    except (urllib.error.HTTPError, urllib.error.URLError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Could not load OpenRouter pricing for the hard cost preflight: {error}") from error
    model_data = next(
        (item for item in catalog.get("data", []) if item.get("id") == model),
        None,
    )
    pricing = model_data.get("pricing", {}) if model_data else {}
    if model == "openrouter/free" and not model_data:
        prompt_price = completion_price = 0.0
    else:
        try:
            prompt_price = float(pricing["prompt"])
            completion_price = float(pricing["completion"])
        except (KeyError, TypeError, ValueError) as error:
            raise RuntimeError(f"Cannot enforce BYTECUT_MAX_COST_USD: pricing for {model} is unavailable.") from error
    if not all(math.isfinite(value) and value >= 0 for value in (prompt_price, completion_price)):
        raise RuntimeError(f"Cannot enforce BYTECUT_MAX_COST_USD: pricing for {model} is invalid.")

    prompt_token_upper_bound = (
        len(json.dumps(messages).encode("utf-8"))
        + len(messages) * 16
        + 64
    )
    maximum_cost = prompt_token_upper_bound * prompt_price + request_payload["max_tokens"] * completion_price
    if maximum_cost > budget:
        raise RuntimeError(
            f"Request blocked before sending: worst-case estimated cost ${maximum_cost:.6f} exceeds "
            f"the ${budget:.6f} hard ceiling."
        )

    payload = json.dumps(request_payload).encode("utf-8")

    request = urllib.request.Request(
        f"{os.getenv('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1').rstrip('/')}/chat/completions",
        data=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": os.getenv("OPENROUTER_SITE_URL", "http://localhost"),
            "X-Title": os.getenv("OPENROUTER_APP_NAME", "ByteCut YouTube Content Engine"),
        },
        method="POST",
    )
    raw_text = ""
    last_error = None
    for attempt in range(2):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                raw_text = response.read().decode("utf-8")
            result = json.loads(raw_text)
            last_error = None
            break
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            if error.code in (429, 500, 502, 503, 504) and attempt == 0:
                last_error = RuntimeError(f"OpenRouter HTTP {error.code}: {detail}")
                time.sleep(1)
                continue
            raise RuntimeError(f"OpenRouter HTTP {error.code}: {detail}") from error
        except urllib.error.URLError as error:
            if attempt == 0:
                last_error = RuntimeError(f"OpenRouter request failed: {error.reason}")
                time.sleep(1)
                continue
            raise RuntimeError(f"OpenRouter request failed: {error.reason}") from error
    if last_error is not None and not raw_text:
        raise last_error

    usage = result.get("usage")
    try:
        actual_cost = float(usage["cost"])
    except (KeyError, TypeError, ValueError) as error:
        raise RuntimeError(
            "OpenRouter did not return a provider-reported cost; generation output was not saved. "
            "Configure a provider-side spending limit as a billing-side safeguard."
        ) from error
    if not math.isfinite(actual_cost) or actual_cost < 0:
        raise RuntimeError("OpenRouter returned an invalid provider-reported cost.")
    if actual_cost > budget:
        raise RuntimeError(
            f"Provider-reported cost ${actual_cost:.6f} exceeded the ${budget:.6f} ceiling after the request completed. "
            "Configure a provider-side spending limit as a billing-side safeguard."
        )

    # Save raw response first so paid output survives a parse failure.
    raw_dir = output / slugify(resolved_title)
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / "raw-response.json").write_text(raw_text, encoding="utf-8")
    content = result["choices"][0]["message"]["content"]
    content = re.sub(r"^```(?:json)?\s*", "", content.strip(), flags=re.I)
    content = re.sub(r"\s*```$", "", content)
    parsed = json.loads(content)
    sections = [(item["title"], item["body"]) for item in parsed["sections"]]
    if (
        len(sections) != len(section_titles)
        or any(name != expected for (name, _), expected in zip(sections, section_titles))
        or any(not body.strip() for _, body in sections)
    ):
        raise RuntimeError("OpenRouter output did not match the selected editable section outline.")

    folder = output / slugify(resolved_title)
    folder.mkdir(parents=True, exist_ok=True)
    files = {
        "master-package.md": f"# Master Content Package\n\n**Title:** {resolved_title}\n**Niche:** {niche}\n",
        "script.md": create_script(resolved_title, niche, sections),
        "storyboard.md": create_storyboard(resolved_title, sections),
        "thumbnail.md": create_thumbnail(resolved_title),
        "metadata.md": create_metadata(resolved_title, niche, sections),
        "project.json": json.dumps({
            "title": resolved_title,
            "niche": niche,
            "model": model,
            "usage": result.get("usage"),
            "cost": {"totalUsd": actual_cost},
            "budget": {"limitUsd": budget, "remainingUsd": budget - actual_cost},
            "sections": [{"title": name, "summary": body} for name, body in sections],
        }, indent=2, ensure_ascii=False),
    }
    if not force:
        for filename, text in files.items():
            target = folder / filename
            if target.exists() and target.read_text(encoding="utf-8") != text:
                raise RuntimeError(f"Refusing to overwrite modified file {target}; pass --force to overwrite.")
    for filename, text in files.items():
        (folder / filename).write_text(text, encoding="utf-8")
    return {
        "title": resolved_title,
        "folder": str(folder),
        "model": model,
        "usage": result.get("usage"),
        "cost": {"totalUsd": actual_cost},
        "budget": {"limitUsd": budget, "remainingUsd": budget - actual_cost},
        "files": sorted(files),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Generate a local YouTube production package")
    sub = parser.add_subparsers(dest="command", required=True)

    generate_parser = sub.add_parser("generate", help="Generate from a topic and optional notes")
    generate_parser.add_argument("topic", nargs="?", help="Video topic")
    generate_parser.add_argument("--notes", help="Raw notes or Markdown text")
    generate_parser.add_argument("--from-file", type=Path, help="Read topic and notes from a Markdown file")
    generate_parser.add_argument("--niche", default="Practical education")
    generate_parser.add_argument("--output", type=Path, default=Path("generated"))
    generate_parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    generate_parser.add_argument("--provider", choices=["template", "openrouter"], default="template")
    generate_parser.add_argument("--model", default="openrouter/free")
    generate_parser.add_argument(
        "--outline-preset",
        choices=["general", "behavioral-psychology"],
        default="general",
        help="Choose the general default or the behavioral-psychology seed example.",
    )
    generate_parser.add_argument("--outline", nargs="+", help="Override the outline with section titles")
    generate_parser.add_argument("--force", action="store_true", help="Overwrite existing generated files")
    return parser


def main() -> None:
    args = build_parser().parse_args()
    if args.command == "generate":
        notes = args.notes or ""
        title = args.topic
        if args.from_file:
            source = args.from_file.read_text(encoding="utf-8")
            notes = f"{notes}\n{source}".strip()
        elif not notes:
            notes = title or ""
        outline = args.outline or (
            PSYCHOLOGY_SEED_OUTLINE if args.outline_preset == "behavioral-psychology"
            else GENERAL_OUTLINE
        )
        normalized_outline = [title.strip().casefold() for title in outline]
        if (
            len(outline) < 2
            or len(outline) > 20
            or any(not title for title in normalized_outline)
            or len(set(normalized_outline)) != len(normalized_outline)
        ):
            raise SystemExit("The outline must contain 2-20 unique section titles.")
        if args.provider == "openrouter":
            api_key = os.getenv("OPENROUTER_API_KEY")
            if not api_key:
                raise SystemExit("Set OPENROUTER_API_KEY in the environment.")
            result = generate_openrouter(
                title,
                args.niche,
                notes,
                args.output,
                args.model,
                api_key,
                outline,
                force=args.force,
            )
        else:
            result = generate(title, args.niche, notes, args.output, outline, force=args.force)
        if args.json:
            print(json.dumps(result, indent=2, ensure_ascii=False))
        else:
            print(f"Generated: {result['title']}")
            print(f"Folder: {result['folder']}")
            for filename in result["files"]:
                print(f"  - {filename}")


if __name__ == "__main__":
    main()
