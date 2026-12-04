"""Bundle the public preview and standalone app for static hosting."""
from pathlib import Path
from shutil import copy2
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "preview-dist"

subprocess.run([sys.executable, str(ROOT / "build-standalone.py")], check=True)
(OUTPUT / "assets").mkdir(parents=True, exist_ok=True)
for name in ("index.html", "style.css", "atlas-preview.webp"):
    copy2(ROOT / "landing" / name, OUTPUT / name)
for name in ("atlas-icon.svg", "geist-latin.woff2", "Geist-LICENSE.txt"):
    copy2(ROOT / "assets" / name, OUTPUT / "assets" / name)
copy2(ROOT / "Atlas.html", OUTPUT / "Atlas.html")
print(f"Preview built at {OUTPUT / 'index.html'}")
