"""Bundle the existing game and the native dungeon modules into one offline page."""
from pathlib import Path
import base64
import json

root = Path(__file__).resolve().parent
src = root / "src"


def read(name):
    return (src / name).read_text(encoding="utf-8")


# Node resolves #dungeon/* via package.json. The browser resolves the same
# specifiers to embedded sources, including when opening dist/index.html on disk.
imports = {}
for path in sorted((src / "dungeon").glob("*.js")):
    payload = base64.b64encode(path.read_bytes()).decode("ascii")
    imports["#dungeon/" + path.name] = "data:text/javascript;base64," + payload
import_map = '<script type="importmap">' + json.dumps({"imports": imports}) + '</script>'

scripts = ["world", "mine-art", "sprites", "model", "expedition", "mining",
           "dungeon-ui", "play", "mine-ui", "ui"]
source = "\n".join(read(name + ".js") for name in scripts)
page = read("page.html").replace("/*STYLES*/", read("game.css"))
page = page.replace("<!--MODULES-->", import_map).replace("/*SCRIPTS*/", source)
out = root / "dist"
out.mkdir(exist_ok=True)
(out / "index.html").write_bytes(page.encode("utf-8"))
