"""Command-line interface for printable templates and local font preparation."""

import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    if sys.argv[1:] == ["--health"]:
        print(
            json.dumps({"status": "ok", "service": "font-generator", "milestone": "M0"})
        )
        return 0
    parser = argparse.ArgumentParser(description="M3 controlled handwriting capture")
    commands = parser.add_subparsers(dest="command", required=True)
    template = commands.add_parser("template")
    template.add_argument("output", type=Path)
    capture = commands.add_parser("capture")
    capture.add_argument("image", type=Path)
    capture.add_argument("output", type=Path)
    capture.add_argument("--base", type=Path)
    capture.add_argument("--characters")
    build = commands.add_parser("build")
    build.add_argument("input", type=Path)
    build.add_argument("output", type=Path)
    build.add_argument("--name", required=True)
    build.add_argument("--alternates", type=Path)
    try:
        args = parser.parse_args()
        if args.command == "template":
            from .template import write_template

            write_template(args.output)
        elif args.command == "capture":
            from .capture import capture as extract

            extract(args.image, args.output, args.base, args.characters)
        else:
            from .build_font import build as generate

            generate(args.input, args.output, args.name, args.alternates)
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
