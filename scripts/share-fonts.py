"""Cut the three fonts the share images are set in from Geist's variable fonts.

    pip install fonttools brotli && python3 scripts/share-fonts.py

The renderer (resvg) needs plain .ttf files at one weight. The result is in
site/fonts and is committed, so this only runs again when a font changes.
"""
from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = Path(__file__).resolve().parent.parent
chars = [*range(0x20, 0x7F), 0xB7, 0x2013, 0x2014, 0x2019, 0x2026]
for package, file, family, weight in [
    ("geist", "geist", "Geist", 500),
    ("geist", "geist", "Geist", 600),
    ("geist-mono", "geist-mono", "Geist Mono", 500),
]:
    font = TTFont(root / f"node_modules/@fontsource-variable/{package}/files/{file}-latin-wght-normal.woff2")
    font = instantiateVariableFont(font, {"wght": weight})
    options = Options()
    options.layout_features = ["kern", "ccmp"]
    cut = Subsetter(options)
    cut.populate(unicodes=chars)
    cut.subset(font)
    for record in font["name"].names:
        if record.nameID in (1, 16):
            record.string = family
    font["OS/2"].usWeightClass = weight
    font.flavor = None
    out = root / f"site/fonts/{file}-{weight}.ttf"
    font.save(out)
    print(out.name, out.stat().st_size)
