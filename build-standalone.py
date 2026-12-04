"""Bundle Atlas into one HTML file that can be opened locally."""
from base64 import b64encode
from pathlib import Path
import re

root = Path(__file__).resolve().parent


def asset(name, mime):
    data = b64encode((root / "assets" / name).read_bytes()).decode("ascii")
    return f"data:{mime};base64,{data}"


html = (root / "index.html").read_text()
css = (root / "style.css").read_text().replace(
    "assets/geist-latin.woff2", asset("geist-latin.woff2", "font/woff2")
)
analysis = (root / "analysis.js").read_text().replace("export function ", "function ").replace(
    "export async function ", "async function "
)
app = (root / "app.js").read_text().split("\n", 1)[1]
html = re.sub(r"assets/atlas-icon\.svg(?:\?v=\d+)?", asset("atlas-icon.svg", "image/svg+xml"), html)
html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>\n{css}</style>")
html = html.replace('<script type="module" src="app.js"></script>', f'<script type="module">\n{analysis}\n{app}</script>')
(root / "Atlas.html").write_text(html)
