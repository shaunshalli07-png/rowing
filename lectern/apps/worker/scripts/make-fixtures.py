"""Builds the conversion fixtures in apps/worker/fixtures.

Run from apps/worker: python3 scripts/make-fixtures.py
Needs python-pptx and LibreOffice (soffice). The outputs are committed, so
this only needs running when a fixture has to change.
"""

import pathlib
import shutil
import subprocess
import tempfile

from pptx import Presentation
from pptx.util import Inches, Pt

OUT = pathlib.Path(__file__).resolve().parent.parent / "fixtures"


def deck(slides):
    """slides: list of (title, body, notes or None, hidden)."""
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    for title, body, notes, hidden in slides:
        slide = prs.slides.add_slide(prs.slide_layouts[5])
        slide.shapes.title.text = title
        box = slide.shapes.add_textbox(Inches(1), Inches(2), Inches(11), Inches(3))
        box.text_frame.text = body
        box.text_frame.paragraphs[0].font.size = Pt(28)
        if notes is not None:
            slide.notes_slide.notes_text_frame.text = notes
        if hidden:
            slide._element.set("show", "0")
    return prs


def main():
    OUT.mkdir(exist_ok=True)

    deck(
        [
            ("Cell structure", "Alpha content", "Notes for alpha.\nSecond line.", False),
            ("Membranes", "Bravo content", None, False),
            ("Respiration", "Charlie content", "Notes for charlie.", False),
            ("Summary", "Delta content", "Notes for delta.", False),
        ]
    ).save(OUT / "with-notes.pptx")

    deck(
        [
            ("Visible one", "Alpha content", "Notes for alpha.", False),
            ("Hidden two", "Bravo content", "Notes for the hidden slide.", True),
            ("Visible three", "Charlie content", "Notes for charlie.", False),
            ("Visible four", "Delta content", "Notes for delta.", False),
        ]
    ).save(OUT / "hidden-slide.pptx")

    deck(
        [(f"Slide {n}", f"Body text for slide {n}", f"Notes {n}", False) for n in range(1, 51)]
    ).save(OUT / "fifty-slides.pptx")

    # Ten page PDF, made by LibreOffice from a ten slide deck.
    with tempfile.TemporaryDirectory() as tmp:
        source = pathlib.Path(tmp) / "ten-pages.pptx"
        deck([(f"Page {n}", f"Text on page {n}", None, False) for n in range(1, 11)]).save(source)
        subprocess.run(
            [
                "soffice",
                "--headless",
                "--norestore",
                f"-env:UserInstallation=file://{tmp}/profile",
                "--convert-to",
                "pdf",
                "--outdir",
                tmp,
                str(source),
            ],
            check=True,
            capture_output=True,
        )
        shutil.copy(pathlib.Path(tmp) / "ten-pages.pdf", OUT / "ten-pages.pdf")

    # Corrupt: a real PPTX cut off part way through. The first bytes still
    # look right, so it passes the type check and fails in conversion.
    whole = (OUT / "with-notes.pptx").read_bytes()
    (OUT / "corrupt.pptx").write_bytes(whole[: len(whole) // 3])

    # Corrupt PDF: a valid header followed by rubbish.
    (OUT / "corrupt.pdf").write_bytes(b"%PDF-1.7\n" + bytes(range(256)) * 40)

    # Wrong extension: a PNG image named as a PDF, and a PDF named as a PPTX.
    png = bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
        "0000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082"
    )
    (OUT / "wrong-extension.pdf").write_bytes(png)
    shutil.copy(OUT / "ten-pages.pdf", OUT / "wrong-extension.pptx")


if __name__ == "__main__":
    main()
