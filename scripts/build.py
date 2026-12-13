#!/usr/bin/env python3
"""Build the Classcollect notes website into _site/.

Copies the static site files from site/ and the Markdown notes from courses/,
then writes _site/notes.json: the list of courses and notes the site reads.

Usage:
    python3 scripts/build.py            # build into _site/
    python3 -m http.server -d _site     # preview at http://localhost:8000
"""

import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE_SRC = ROOT / "site"
COURSES = ROOT / "courses"
OUT = ROOT / "_site"

# Order and labels for the sections inside a course folder.
SECTIONS = {"notes": "Notes", "exercises": "Exercises", "": "Resources"}


def pretty(name: str) -> str:
    """Turn a file or folder name like 'intro-to-ledgers' into 'Intro To Ledgers'."""
    name = re.sub(r"^\d+[-_ ]*", "", name)  # drop ordering prefixes like '01-'
    return re.sub(r"[-_]+", " ", name).strip().title() or name


def title_of(text: str, fallback: str) -> str:
    """Use the first Markdown heading as the note's title."""
    for line in text.splitlines():
        m = re.match(r"^#\s+(.+?)\s*#*\s*$", line)
        if m:
            return m.group(1)
    return fallback


def build() -> dict:
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(SITE_SRC, OUT)

    courses = []
    if COURSES.is_dir():
        for course_dir in sorted(p for p in COURSES.iterdir() if p.is_dir()):
            notes = []
            for md in sorted(course_dir.rglob("*.md")):
                rel = md.relative_to(course_dir)
                section = rel.parts[0] if len(rel.parts) > 1 else ""
                text = md.read_text(encoding="utf-8")
                notes.append(
                    {
                        "path": md.relative_to(ROOT).as_posix(),
                        "title": title_of(text, pretty(md.stem)),
                        "section": SECTIONS.get(section, pretty(section)),
                        "text": text,
                    }
                )
            if not notes:
                continue
            order = list(SECTIONS.values())
            notes.sort(
                key=lambda n: (
                    order.index(n["section"]) if n["section"] in order else len(order),
                    n["path"],
                )
            )
            courses.append(
                {"id": course_dir.name, "name": pretty(course_dir.name), "notes": notes}
            )
        shutil.copytree(COURSES, OUT / "courses")

    index = {"courses": courses}
    (OUT / "notes.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    return index


if __name__ == "__main__":
    result = build()
    total = sum(len(c["notes"]) for c in result["courses"])
    print(f"Built {OUT.relative_to(ROOT)}/ with {len(result['courses'])} course(s), {total} note(s).")
