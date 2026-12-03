"""Bundle styles.css + app.js into one HTML file for publishing as a shareable claude.ai link.
Run:  python build_artifact.py   ->  dist/trashtrack.html
"""
from pathlib import Path

root = Path(__file__).parent
css = (root / "styles.css").read_text(encoding="utf-8")
js = (root / "app.js").read_text(encoding="utf-8")

page = f"""<title>TrashTrack</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="theme-color" content="#16a34a">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Inter:wght@400;500;600;700&display=swap">
<style>
{css}
</style>
<script src="https://cdn.tailwindcss.com/3.4.17"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://unpkg.com/htm@3.1.1/dist/htm.umd.js"></script>
<script>window.react = window.React;</script>
<script src="https://unpkg.com/lucide-react@0.454.0/dist/umd/lucide-react.min.js"></script>
<div id="root"></div>
<script>
{js}
</script>
"""
out = root / "dist" / "trashtrack.html"
out.parent.mkdir(exist_ok=True)
out.write_text(page, encoding="utf-8")
print("wrote", out)
