"""Produce a private reading draft and a source record. Never grant review."""
import hashlib
import html
import json
import logging
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from importlib.metadata import version
from pathlib import Path

from page_text import read_pages

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "93a0303"
END_MATTER = {"references": 138, "illustrations": 299}


def encoded(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def source_page(name):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "show", f"{SOURCE}:src/pages/{name}.jsx"],
        cwd=ROOT, stderr=subprocess.PIPE).decode("utf-8")


def record(section, mapping, reviews, **source):
    # Any change to the proposed reading or original evidence invalidates
    # existing decision IDs, even if page counts and coordinates still match.
    evidence = {"section": section, "mapping": mapping, **source}
    digest = hashlib.sha256(encoded(evidence)).digest()
    for item in reviews:
        item["id"] = hashlib.sha256(digest + encoded(item)).hexdigest()
    return {**evidence, "reviews": reviews}


def introduction():
    markup = source_page("index")
    blocks, mapping, reviews = [], [], []
    for i, match in enumerate(re.finditer(r"<(h1|p)(?: [^>]*)?>(.*?)</\1>", markup, re.S), 1):
        text = html.unescape(" ".join(match[2].split()))
        block_id = f"introduction-b{i}"
        if match[1] == "h1":
            blocks.append({"id": block_id, "type": "heading", "text": text})
        else:
            italic = "italic" in match[0].split(">", 1)[0]
            runs = [{"em": part} if italic or j % 2 else part
                    for j, part in enumerate(re.split(r"</?i>", text)) if part]
            blocks.append({"id": block_id, "type": "paragraph", "runs": runs})
        line = markup.count("\n", 0, match.start()) + 1
        mapping.append({"id": block_id, "lines": [line]})
        reviews.append({"kind": "introduction", "line": line})
    if len(blocks) != 8 or markup.count("<p") != 6:
        raise ValueError("Unexpected introduction")
    return record({"id": "introduction", "title": "Introduction", "blocks": blocks},
                  mapping, reviews, revision=SOURCE)


def append_run(runs, text, emphasis):
    if not text:
        return
    if runs and isinstance(runs[-1], dict) == emphasis:
        if emphasis:
            runs[-1]["em"] += text
        else:
            runs[-1] += text
    else:
        runs.append({"em": text} if emphasis else text)


def emphasised(run):
    return run["underline"] or bool(re.search(r"italic|oblique|bold", run["font"], re.I))


def joined(group, reviews):
    runs = []
    for i, line in enumerate(group):
        if i:
            previous = group[i - 1]
            hyphen = previous["text"].endswith(("-", "‐", "\u00ad"))
            reviews.append({"kind": "hyphen" if hyphen else "join",
                            "lines": [previous["id"], line["id"]]})
            if not hyphen:
                append_run(runs, " ", False)
        for run in line["runs"]:
            append_run(runs, run["text"], emphasised(run))
    # A space between two emphasised runs belongs inside the emphasis.
    for i in range(len(runs) - 2, 0, -1):
        if runs[i] == " ":
            runs[i - 1]["em"] += " " + runs[i + 1]["em"]
            del runs[i:i + 2]
    return runs


def prose(group, reviews):
    texts = [line["text"] for line in group]
    if max(run["size"] for run in group[0]["runs"]) >= 13.5 and len(group) == 1:
        return {"type": "heading", "text": texts[0]}
    lines = [line["id"] for line in group]
    one_page = len({line["id"].split("-")[0] for line in group}) == 1
    # Short lines alone cannot justify discarding a prose join or emphasis.
    contiguous = all(b["box"][1] - a["box"][3] <= 9 for a, b in zip(group, group[1:]))
    if (one_page and contiguous and len(group) >= 2
            and all(line["box"][2] - line["box"][0] < 320 for line in group)
            and not any(emphasised(run) for line in group for run in line["runs"])):
        reviews.append({"kind": "verse", "lines": lines})
        return {"type": "verse", "lines": texts}
    runs = joined(group, reviews)
    if len(runs) == 1 and isinstance(runs[0], str):
        quote = re.fullmatch(r"""(['"“‘].+?['"”“’]\.?) (.+)""", runs[0])
        if (quote and len(quote[2].split()) <= 12 and
                (quote[2][0].isupper() or quote[2][0] in "\"“'‘")):
            reviews.append({"kind": "quotation", "lines": lines})
            return {"type": "quote", "text": quote[1], "cite": quote[2]}
    return {"type": "paragraph", "runs": runs}


def groups(lines, reviews):
    group = []
    for line in lines:
        if group:
            prev = group[-1]
            if prev["id"].split("-")[0] != line["id"].split("-")[0]:
                # Keep both sides of a possible page break individually
                # addressable even when the draft reads as a single sentence.
                reviews.append({"kind": "page-break", "lines": [prev["id"], line["id"]]})
                separate = (not line["text"][0].islower() and
                            prev["text"].endswith((".", "!", "?", "”")))
            else:
                gap = line["box"][1] - prev["box"][3]
                separate = gap > 9
                if gap > 40 and line["text"][0].islower() and not prev["text"].endswith((".", "!", "?")):
                    reviews.append({"kind": "interruption", "lines": [prev["id"], line["id"]]})
                    separate = False
            if (separate or max(r["size"] for r in prev["runs"]) >= 13.5
                    or max(r["size"] for r in line["runs"]) >= 13.5):
                yield group
                group = []
        group.append(line)
    if group:
        yield group


def end_matter(section_id, lines):
    next_number = 1
    group = []
    for line in lines:
        number = re.match(r"^(\d+)\.\s*", line["text"])
        heading = line is lines[0] or re.fullmatch(r"chapter\s+[\w -]+\.?", line["text"], re.I)
        if heading or number:
            if group:
                yield group
                group = []
            if heading:
                yield [line]
                continue
            if int(number[1]) != next_number:
                raise ValueError("Non-sequential list")
            next_number += 1
        if not (number or group):
            raise ValueError("Unexpected list continuation")
        group.append(line)
    if group:
        yield group
    if next_number != END_MATTER[section_id] + 1:
        raise ValueError("Incomplete list")


def convert_pdf(source, section_id, title, proof):
    pages = read_pages(source, proof)
    lines, reviews, mapping, blocks = [], [], [], []
    for page in pages:
        for kind in ["page", *page["flags"]]:
            reviews.append({"kind": kind, "page": page["number"]})
        for line in page["lines"]:
            if line.get("footer"):
                reviews.append({"kind": "running-number", "lines": [line["id"]]})
            else:
                lines.append(line)
    is_list = section_id in END_MATTER
    ordered = end_matter(section_id, lines) if is_list else groups(lines, reviews)
    for group in ordered:
        ids = [line["id"] for line in group]
        if not is_list:
            block = prose(group, reviews)
        elif number := re.match(r"^(\d+)\.\s*", group[0]["text"]):
            runs = joined(group, reviews)
            text = "".join(run if isinstance(run, str) else run["em"] for run in runs)
            item = text[number.end():]
            if blocks and blocks[-1]["type"] == "list":
                blocks[-1]["items"].append(item)
                mapping[-1]["lines"].extend(ids)
                continue
            block = {"type": "list", "start": int(number[1]), "items": [item]}
        else:
            block = {"type": "heading", "text": group[0]["text"]}
        block_id = f"{section_id}-b{len(blocks) + 1}"
        blocks.append({"id": block_id, **block})
        mapping.append({"id": block_id, "lines": ids})
    mapped = [line for entry in mapping for line in entry["lines"]]
    if mapped != [line["id"] for line in lines]:
        raise ValueError("Source text unaccounted for")
    section = {"id": section_id, "title": title, "blocks": blocks}
    return record(section, mapping, reviews, pages=pages)


def tools():
    pins = {}
    for line in Path(__file__).with_name("requirements.txt").read_text().splitlines():
        name, expected = line.split("==")
        if version(name) != expected:
            raise ValueError("Unpinned Python package")
        pins[name] = expected
    poppler = subprocess.run(["pdftoppm", "-v"], capture_output=True, check=True)
    if sys.version_info[:3] != (3, 12, 16) or poppler.stderr.splitlines()[0] != b"pdftoppm version 26.11.0":
        raise ValueError("Unpinned conversion environment")
    return {"python": "3.12.16", "pdftoppm": "26.11.0", **pins}


def convert_one(job):
    source, entry, title, proof = job
    logging.disable(logging.CRITICAL)
    section_id = title.lower().replace(" ", "-")
    result = convert_pdf(source, section_id, title, proof / section_id)
    if len(result["pages"]) != entry["pages"]:
        raise ValueError("Page inventory changed")
    result["source"] = entry
    return result


def convert(originals, inventory, work):
    tools_used = tools()
    if (work.exists() or not work.parent.is_dir() or work.is_relative_to(ROOT)
            or work.is_relative_to(originals) or any((p / ".git").exists() for p in work.parents)):
        raise ValueError("Expected new private workspace")
    subprocess.run(["node", "scripts/source-custody.mjs", "originals", str(originals), str(inventory)],
                   cwd=ROOT, capture_output=True, check=True)
    entries = json.loads(inventory.read_text("utf-8-sig"))
    names = re.findall(r"/([^/\s'\"]+\.pdf)", source_page("the-meeting-of-the-waters"))
    if [entry["name"] for entry in entries] != names:
        raise ValueError("Different book or order")
    front = introduction()
    titles = [f"Chapter {i}" for i in range(1, 19)] + ["References", "Illustrations"]
    work.mkdir(mode=0o700)
    jobs = [(originals / entry["name"], entry, title, work / "proof")
            for entry, title in zip(entries, titles, strict=True)]
    with ProcessPoolExecutor(max_workers=3) as pool:
        records = [front, *pool.map(convert_one, jobs)]
    if any(hashlib.sha256((originals / entry["name"]).read_bytes()).hexdigest()
           != entry["sha256"].lower() for entry in entries):
        raise ValueError("Original changed during conversion")
    sections = [item["section"] for item in records]
    data = {"tools": tools_used, "revision": SOURCE, "text": records, "approvals": []}
    (work / "converted").mkdir()
    (work / "converted/sections.json").write_bytes(encoded(sections) + b"\n")
    (work / "reconciliation.json").write_bytes(encoded(data) + b"\n")
    print(f"Private draft only. {len(sections)} sections, "
          f"{sum(len(item['reviews']) for item in records)} pending checks.")


if __name__ == "__main__":
    try:
        if len(sys.argv) != 4:
            raise ValueError("Expected originals, inventory and output")
        convert(*(Path(arg).resolve() for arg in sys.argv[1:]))
    except Exception as error:
        sys.exit(f"Conversion stopped ({type(error).__name__}). Hold the draft for private inspection.")
