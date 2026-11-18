"""Build a local, unapproved print-review packet from synthetic A4 fixtures."""

import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ("demo", "short", "boundary", "missing")


def run(*args):
    return subprocess.check_output(
        args, cwd=ROOT, env={**os.environ, "LC_ALL": "C"}, encoding="utf-8", timeout=180
    )


def inspect_fixture(directory):
    pdf = directory / "export.pdf"
    data = pdf.read_bytes()
    manifest = json.loads(
        (directory / "preview/manifest.json").read_text(encoding="utf-8")
    )
    digest = hashlib.sha256(data).hexdigest()
    if digest != manifest["pdfSha256"]:
        raise ValueError(f"Preview source mismatch in {directory.name}")
    count = int(run("qpdf", "--show-npages", pdf))
    pages = manifest["pages"]
    if len(pages) != count or [page["number"] for page in pages] != list(
        range(1, count + 1)
    ):
        raise ValueError(f"Preview page coverage mismatch in {directory.name}")
    if any(not (directory / "preview" / page["file"]).is_file() for page in pages):
        raise ValueError(f"Missing preview PNG in {directory.name}")
    fonts = run("pdffonts", pdf).splitlines()[2:]
    if not fonts or not all(
        re.search(r"\byes\s+(?:yes|no)\s+yes\s+\d+\s+\d+\s*$", f) for f in fonts
    ):
        raise ValueError(
            f"Expected embedded fonts with Unicode maps in {directory.name}"
        )
    return {
        "id": directory.name,
        "pdf": f"{directory.name}/export.pdf",
        "pageCount": count,
        "pdfSha256": digest,
        "bytes": len(data),
        "preview": f"{directory.name}/preview/manifest.json",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("renderer", type=Path)
    parser.add_argument("output", type=Path, help="a new local artifact directory")
    parser.add_argument(
        "--capture-pdf", type=Path, help="optional synthetic capture export"
    )
    args = parser.parse_args()
    output = args.output.resolve()
    renderer = args.renderer.resolve()
    start = time.perf_counter()
    print(
        run(sys.executable, ROOT / "scripts/verify-layout.py", renderer, output), end=""
    )
    fixtures = list(FIXTURES)
    if args.capture_pdf:
        capture = output / "capture"
        capture.mkdir()
        pdf = capture / "export.pdf"
        shutil.copyfile(args.capture_pdf, pdf)
        print(run("qpdf", "--check", pdf), end="")
        run(
            sys.executable, ROOT / "scripts/render_preview.py", pdf, capture / "preview"
        )
        fixtures.append("capture")
    results = [inspect_fixture(output / name) for name in fixtures]
    review = {
        "version": 1,
        "approval": "pending",
        "revision": run("git", "rev-parse", "HEAD").strip(),
        "rendererSha256": hashlib.sha256(renderer.read_bytes()).hexdigest(),
        "platform": platform.platform(),
        "qpdf": run("qpdf", "--version").splitlines()[0],
        "seconds": round(time.perf_counter() - start, 3),
        "fixtures": results,
    }
    (output / "review.json").write_text(
        json.dumps(review, indent=2) + "\n", encoding="utf-8"
    )
    (output / "PRINT-REVIEW.md").write_text(
        "# Print review\n\nApproval pending. Print each relevant PDF at actual size on A4. "
        "Check legibility, margins, line spacing, punctuation, fallback and page order. "
        "Record printer, paper, physical dimensions and reviewer decision separately.\n\n"
        + "\n".join(
            f"- [{item['id']}]({item['pdf']}) · {item['pageCount']} pages"
            for item in results
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        f"Print packet ready: {sum(item['pageCount'] for item in results)} pages. Approval pending."
    )


if __name__ == "__main__":
    main()
