"""Keep physical evidence separate from the proposed reading order."""
import hashlib
import re
import subprocess
from pathlib import Path

import pdfplumber
from PIL import Image
from pypdf import PdfReader


def coordinate(value):
    # Keep integral JSON numbers stable when read back by JavaScript.
    value = round(float(value), 2)
    return int(value) if value.is_integer() else value


def box(item):
    return [coordinate(item[k]) for k in ("x0", "top", "x1", "bottom")]


def read_line(line, number, index, rules):
    # pdfplumber inserts physical spacing between the extracted glyphs.
    # Keep that spacing even where adjacent glyphs differ in style.
    text = line["text"]
    runs = []
    offset = 0
    for char in line["chars"]:
        start = text.find(char["text"], offset)
        if start < 0 or text[offset:start].strip():
            raise ValueError("Cannot map line to glyphs")
        end = start + len(char["text"])
        middle = (char["x0"] + char["x1"]) / 2
        style = {
            "font": char["fontname"],
            "size": coordinate(char["size"]),
            "underline": any(r["x0"] <= middle <= r["x1"] and
                             abs(r["top"] - char["bottom"]) < 3 for r in rules),
        }
        if not runs or any(runs[-1][k] != v for k, v in style.items()):
            runs.append({**style, "text": ""})
        runs[-1]["text"] += text[offset:end]
        offset = end
    if not runs or offset != len(text):
        raise ValueError("Incomplete glyph mapping")
    result = {"id": f"p{number}-l{index}", "box": box(line), "text": text, "runs": runs}
    return result


def check_render(path, page, lines):
    # A pixel check can identify missing ink. It cannot approve the words.
    with Image.open(path) as image:
        grey = image.convert("L")
    width, height = grey.size
    ink = grey.point(lambda value: 255 if value < 220 else 0)
    for line in lines:
        x, y, right, bottom = line["box"]
        region = (int(width * x / page.width), int(height * y / page.height),
                  int(width * right / page.width) + 1, int(height * bottom / page.height) + 1)
        line["visible"] = ink.crop(region).getbbox() is not None
    return {"width": width, "height": height, "ink": ink.histogram()[255],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def read_pages(source, proof):
    proof = Path(proof)
    proof.mkdir(parents=True)
    subprocess.run(["pdftoppm", "-scale-to", "300", "-gray", str(source), str(proof / "page")],
                   capture_output=True, check=True, timeout=180)
    rasters = {int(file.stem.split("-")[1]): file for file in proof.glob("page-*.pgm")}
    pages = []
    with pdfplumber.open(source) as pdf, PdfReader(source) as second:
        if len(pdf.pages) != len(second.pages) or set(rasters) != set(range(1, len(pdf.pages) + 1)):
            raise ValueError("Page inventories disagree")
        for number, page in enumerate(pdf.pages, 1):
            rules = [r for r in page.rects if 0 < r["height"] <= 1.25]
            lines = [read_line(line, number, i, rules) for i, line in enumerate(
                page.extract_text_lines(expand_ligatures=False), 1)]
            flags = []
            render = check_render(rasters[number], page, lines)
            primary = " ".join(line["text"] for line in lines)
            alternate = second.pages[number - 1].extract_text()
            comparison = " ".join(alternate.split())
            # This edition sometimes stores the printed footer before the body.
            # Normalise only that identical token, retaining both raw readings.
            if lines:
                last = lines[-1]
                token = last["text"]
                if (token.isdecimal() and last["box"][1] > page.height * .9
                        and last["box"][0] > page.width * .7):
                    last["footer"] = True
                    if comparison.startswith(token + " "):
                        comparison = comparison[len(token) + 1:] + " " + token
            if not primary:
                flags.append("blank")
            elif len(primary) < 80:
                flags.append("low-text")
            if (" ".join(primary.split()) != comparison or
                    re.search(r"\ufffd|\(cid:\d+\)", primary)):
                flags.append("conflict")
            if any(not line["visible"] for line in lines):
                flags.append("missing-ink")
            images = [{"name": image["name"], "box": box(image)} for image in page.images]
            pages.append({"number": number, "width": coordinate(page.width), "height": coordinate(page.height),
                          "lines": lines, "alternate": alternate, "images": images,
                          "render": render, "flags": flags})
            page.close()
    return pages
