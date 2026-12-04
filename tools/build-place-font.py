"""Build the map label webfont from LXGWWenKai-Regular.ttf (fontTools and Brotli)."""

import argparse
import json
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

MEDIA = Path(__file__).resolve().parents[1] / "media"


def build(source):
    cities = json.loads((MEDIA / "china-cities.json").read_text(encoding="utf-8"))
    names = {feature["properties"]["name"] for feature in cities["features"]}
    names.update(["台湾", "南海诸岛"])
    points = {ord(char) for name in names for char in name}
    with TTFont(source, recalcTimestamp=False) as font:
        missing = points - font.getBestCmap().keys()
        if missing:
            raise ValueError("Missing glyphs: " + "".join(map(chr, sorted(missing))))
        subsetter = subset.Subsetter()
        subsetter.populate(unicodes=points)
        subsetter.subset(font)
        font.flavor = "woff2"
        font.save(MEDIA / "fonts" / "place-names.woff2")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    build(parser.parse_args().source)
