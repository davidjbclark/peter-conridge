"""Extract the photographed page placements and original homepage images."""
import hashlib
import io
import json
import logging
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageCms, ImageOps
from pypdf import PdfReader

from convert_text import ROOT, SOURCE, encoded, tools
from page_text import coordinate

FRONT = ("avatar", "cover", "history", "humble", "insta", "ladder", "upstream")


def check(ok):
    if not ok:
        raise ValueError("Unverified image evidence")


def clean(image):
    # Rebuild from pixels only. image.info.clear() alone can leave EXIF loaded.
    return Image.frombytes(image.mode, image.size, image.tobytes())


def upright(data):
    with Image.open(io.BytesIO(data)) as source:
        photo = ImageOps.exif_transpose(source)
        if profile := photo.info.get("icc_profile"):
            photo = ImageCms.profileToProfile(photo, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                                              ImageCms.createProfile("sRGB"), outputMode="RGB")
        return clean(photo.convert("RGBA" if "A" in photo.getbands() else "RGB"))


def pixels(obj):
    check(obj["/ColorSpace"] == "/DeviceRGB" and obj["/BitsPerComponent"] == 8
          and "/Decode" not in obj and "/Mask" not in obj)
    size = (int(obj["/Width"]), int(obj["/Height"]))
    if obj.get("/Filter") == "/DCTDecode":
        # Embedded EXIF does not govern PDF orientation. The page matrix does.
        with Image.open(io.BytesIO(obj.get_data())) as jpeg:
            check(jpeg.size == size)
            rgb = jpeg.convert("RGB")
    else:
        rgb = Image.frombytes("RGB", size, obj.get_data())
    if "/SMask" not in obj:
        return clean(rgb)
    mask = obj["/SMask"]
    check((mask["/Width"], mask["/Height"]) == size and mask["/BitsPerComponent"] == 8
          and mask["/ColorSpace"] == "/DeviceGray" and mask.get("/Decode", [0, 1]) == [0, 1])
    alpha = Image.frombytes("L", size, mask.get_data())
    if "/Matte" in mask:
        # A black matte means RGB already contains the alpha multiplication.
        # Undo it once, or browser compositing produces a dark fringe.
        check(mask["/Matte"] == [0, 0, 0])
        return Image.merge("RGBa", (*rgb.split(), alpha)).convert("RGBA")
    rgb.putalpha(alpha)
    return clean(rgb)


def oriented(bitmap, a, b, c, d):
    if abs(b) < .001 and abs(c) < .001:
        horizontal, vertical = a, d
    else:
        check(abs(a) < .001 and abs(d) < .001)
        bitmap = bitmap.transpose(Image.Transpose.TRANSPOSE)
        horizontal, vertical = -c, -b
    check(horizontal and vertical)
    if horizontal < 0:
        bitmap = ImageOps.mirror(bitmap)
    if vertical < 0:
        bitmap = ImageOps.flip(bitmap)
    return bitmap


def extract_page(page):
    check(not page.rotation and page.mediabox.left == 0 and page.mediabox.bottom == 0)
    height = float(page.mediabox.height)
    frames = []

    def paint(operator, operands, matrix, _text):
        if operator != b"Do":
            return
        name = operands[0]
        obj = page["/Resources"]["/XObject"][name]
        check(obj["/Subtype"] == "/Image")
        a, b, c, d, x, y = matrix
        xs = [x, x + a, x + c, x + a + c]
        ys = [y, y + b, y + d, y + b + d]
        box = [coordinate(v) for v in (min(xs), height - max(ys), max(xs), height - min(ys))]
        frames.append({"name": str(name)[1:], "box": box, "mask": "/SMask" in obj,
                       "matrix": matrix[:], "image": oriented(pixels(obj), a, b, c, d)})

    # Visit every paint operation, including repeated uses of one XObject.
    page.extract_text(visitor_operand_before=paint)
    return sorted(frames, key=lambda frame: (frame["box"][1], frame["box"][0]))


def save(image, identifier, target):
    file = target / (identifier + ".png")
    with file.open("xb") as output:
        image.save(output, format="PNG", compress_level=1)
    return {"id": identifier, "width": image.width, "height": image.height,
            "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}


def chapter(job):
    logging.disable(logging.CRITICAL)
    number, source, entry, target = job
    records = []
    check(hashlib.sha256(source.read_bytes()).hexdigest() == entry["sha256"].lower())
    with PdfReader(source) as pdf:
        check(len(pdf.pages) == entry["pages"])
        for page, sheet in enumerate(pdf.pages, 1):
            for index, frame in enumerate(extract_page(sheet), 1):
                image = frame.pop("image")
                identifier = f"chapter-{number}-p{page}-i{index}"
                meta = save(image, identifier, target)
                records.append({**meta, "chapter": number, "page": page, "index": index, **frame})
    return records


def homepage(target):
    records = []
    for name in FRONT:
        path = "avatar.jpg" if name == "avatar" else "photos/" + name + (".png" if name == "cover" else ".jpg")
        data = subprocess.check_output(["git", "--no-replace-objects", "show",
                                        f"{SOURCE}:src/images/{path}"], cwd=ROOT, stderr=subprocess.PIPE)
        with Image.open(io.BytesIO(data)) as source:
            orientation = source.getexif().get(274, 1)
        master = save(upright(data), "home-" + name, target)
        records.append({**master, "name": name, "orientation": orientation,
                        "original": hashlib.sha256(data).hexdigest()})
    return records


def extract(originals, inventory, text, work):
    tools()
    check(not work.exists() and work.parent.is_dir() and not work.is_relative_to(ROOT)
          and not work.is_relative_to(originals) and not work.is_relative_to(text)
          and not any((parent / ".git").exists() for parent in work.parents))
    subprocess.run(["node", "scripts/source-custody.mjs", "originals", str(originals), str(inventory)],
                   cwd=ROOT, capture_output=True, check=True)
    subprocess.run(["node", "scripts/text-fidelity.mjs", "draft", str(text), str(inventory)],
                   cwd=ROOT, capture_output=True, check=True)
    entries = json.loads(inventory.read_text("utf-8-sig"))
    check(all("/" not in item["name"] and "\\" not in item["name"] for item in entries))
    work.mkdir(mode=0o700)
    target = work / "image-masters"
    target.mkdir()
    jobs = [(i, originals / item["name"], item, target) for i, item in enumerate(entries[:18], 1)]
    with ProcessPoolExecutor(max_workers=3) as pool:
        front = homepage(target)
        photos = [image for group in pool.map(chapter, jobs) for image in group]
    check(len(photos) == 305 and sum(image["mask"] for image in photos) == 295)
    (work / "converted").mkdir()
    (work / "converted/images.json").write_bytes(encoded({"front": front, "photos": photos}) + b"\n")
    print("Private masters extracted. Check placements against the text record before use.")


if __name__ == "__main__":
    try:
        check(len(sys.argv) == 5)
        extract(*(Path(arg).resolve() for arg in sys.argv[1:]))
    except Exception as error:
        sys.exit(f"Image extraction stopped ({type(error).__name__}). Inspect the private evidence.")
