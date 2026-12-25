"""Makes the site's font files from Recursive (OFL 1.1), and a crumb of Inter (OFL 1.1).

    pip install fonttools brotli
    python site/scripts/fonts.py Recursive[CASL,CRSV,MONO,slnt,wght].ttf

The font comes from https://github.com/google/fonts/tree/main/ofl/recursive. Most axes are pinned, the characters
are cut down to Latin, and the mono file gets the three marks of a report (● ○ ✗) at the width of every other
character, because Recursive has none and a borrowed one would push a table out of line.

The front page shows a button of the design system example, whose font is Inter: just the letters of its two labels.
"""
import sys
from io import BytesIO
from pathlib import Path

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUT = Path(__file__).resolve().parent.parent / 'src' / 'fonts'
ENGLISH = [*range(0x20, 0x7F), *map(ord, '·×–—‘’“”…←→↑↓↗✓é')]
LATIN = [*ENGLISH, *range(0xA0, 0x100), *map(ord, '•−≥≤€™')]
FILES = {
    'recursive-display': (ENGLISH, {'MONO': 0, 'CASL': 1, 'wght': 900}),
    'recursive-sans': (LATIN, {'MONO': 0, 'CASL': 0, 'wght': (400, 700)}),
    'recursive-mono': (LATIN + [*map(ord, '●○✗')], {'MONO': 1, 'CASL': 0, 'wght': (400, 700)}),
}


def circle(pen, x, y, r, inner=False):
    k = r * 0.4142  # the control point of an eighth of a circle, for quadratic curves
    points = [(r, 0), (r, k), (0.7071 * r, 0.7071 * r), (k, r), (0, r), (-k, r), (-0.7071 * r, 0.7071 * r), (-r, k),
              (-r, 0), (-r, -k), (-0.7071 * r, -0.7071 * r), (-k, -r), (0, -r), (k, -r), (0.7071 * r, -0.7071 * r), (r, -k)]
    if not inner:  # TrueType fills what runs clockwise
        points = points[:1] + points[:0:-1]
    points = [(round(x + px), round(y + py)) for px, py in points]
    pen.moveTo(points[0])
    for i in range(1, 15, 2):
        pen.qCurveTo(points[i], points[i + 1])
    pen.qCurveTo(points[15], points[0])
    pen.closePath()


def marks(font):
    width = font['hmtx']['zero'][0]
    x, y, r = width / 2, 350, 230
    drawn = {}
    pen = TTGlyphPen(None); circle(pen, x, y, r); drawn['mark.up', '●'] = pen.glyph()
    pen = TTGlyphPen(None); circle(pen, x, y, r); circle(pen, x, y, r - 72, inner=True); drawn['mark.down', '○'] = pen.glyph()
    pen, a, t = TTGlyphPen(None), 215, 52
    cross = [(-a - t, a - t), (-a + t, a + t), (0, 2 * t), (a - t, a + t), (a + t, a - t), (2 * t, 0),
             (a + t, -a + t), (a - t, -a - t), (0, -2 * t), (-a + t, -a - t), (-a - t, -a + t), (-2 * t, 0)]
    pen.moveTo((round(x + cross[0][0]), y + cross[0][1]))
    for px, py in cross[1:]:
        pen.lineTo((round(x + px), y + py))
    pen.closePath(); drawn['mark.broken', '✗'] = pen.glyph()
    font.setGlyphOrder(font.getGlyphOrder() + [name for name, _ in drawn])
    for (name, character), glyph in drawn.items():
        glyph.recalcBounds(font['glyf'])
        font['glyf'].glyphs[name] = glyph
        font['hmtx'].metrics[name] = (width, glyph.xMin)
        if 'gvar' in font:
            font['gvar'].variations[name] = []
        for table in font['cmap'].tables:
            if table.isUnicode():
                table.cmap[ord(character)] = name


OUT.mkdir(parents=True, exist_ok=True)
for name, (characters, axes) in FILES.items():
    font = instantiateVariableFont(TTFont(sys.argv[1]), {**axes, 'slnt': 0, 'CRSV': 0})
    if name == 'recursive-mono':
        del font['HVAR']  # every character is one width at every weight
        marks(font)
    whole = BytesIO()  # saved and read again: the subsetter does not take a font the instancer still holds open
    font.save(whole)
    font = TTFont(whole)
    options = Options(flavor='woff2', layout_features=['kern', 'mark', 'mkmk', 'ccmp', 'locl', 'case'], hinting=False)
    cut = Subsetter(options)
    cut.populate(unicodes=characters)
    cut.subset(font)
    font.flavor = 'woff2'
    font.save(OUT / f'{name}.woff2')
    print(name, (OUT / f'{name}.woff2').stat().st_size)

inter = instantiateVariableFont(TTFont(OUT.parent.parent / 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'), {'wght': 600})
cut = Subsetter(Options(flavor='woff2', layout_features=['kern'], hinting=False))
cut.populate(text='Save draft Enregistrer les modifications et revenir au tableau de bord')
cut.subset(inter)
inter.save(OUT / 'inter-labels.woff2')
print('inter-labels', (OUT / 'inter-labels.woff2').stat().st_size)
