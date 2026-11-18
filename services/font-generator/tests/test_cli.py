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


def test_incomplete_command_fails():
    result = subprocess.run(
        [sys.executable, "-m", "font_generator", "build"],
        capture_output=True,
        text=True,
    )
    assert result.returncode != 0
    assert "usage:" in result.stderr.lower()
