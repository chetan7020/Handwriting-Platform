"""Machine-readable readiness entry point for local development."""

import json
import sys


def main() -> int:
    if sys.argv[1:] == ["--health"]:
        print(
            json.dumps({"status": "ok", "service": "font-generator", "milestone": "M0"})
        )
        return 0
    print(
        "Usage: font-generator --health. Font generation is planned for M3.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
