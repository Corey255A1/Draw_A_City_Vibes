import argparse
import importlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib  # noqa: E402
import sheet  # noqa: E402

IDS = ['car', 'truck', 'bus', 'plane', 'heli', 'balloon']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--only', default='')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    for vid in (a.only.split(',') if a.only else IDS):
        if vid not in IDS:
            raise SystemExit('unknown vehicle: ' + vid)
        lib.reset()
        m = importlib.import_module('vehicles.' + vid)
        m.build()
        sheet.build(vid, m.TITLE, m.LAYOUT, m.COLORS, a.out)
        print('built', vid, flush=True)


main()
