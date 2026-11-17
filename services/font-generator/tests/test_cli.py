import json
import subprocess
import sys


def test_health():
    result = subprocess.run(
        [sys.executable, "-m", "font_generator", "--health"],
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0
    assert json.loads(result.stdout) == {
        "status": "ok",
        "service": "font-generator",
        "milestone": "M0",
    }


def test_unsupported_generation_fails():
    result = subprocess.run(
        [sys.executable, "-m", "font_generator", "generate"],
        capture_output=True,
        text=True,
    )
    assert result.returncode != 0
    assert "M3" in result.stderr
