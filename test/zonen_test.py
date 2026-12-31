"""Berechnete Außengrenze: python3 test/zonen_test.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'zonen')); sys.dont_write_bytecode = True
import zonen
# Offene See bei 45 N, 10 W. Trennzone 1 sm breit mit Lücke, Pfeilwege 1 sm neben ihrem Rand, Ost- und Westweg
Y, X, E = 45, -10, 60 * math.cos(math.radians(45))
at = lambda e, n: (X + e / E, Y + n / 60)
box = lambda a, b: (2, [at(a, -.5), at(b, -.5), at(b, .5), at(a, .5), at(a, -.5)])
east, west = [at(0, -1.5), at(20, -1.5)], [at(20, 1.5), at(0, 1.5)]
marks = [box(0, 8), box(12, 20)]
out = zonen.measure([east, west], marks)[0]
assert len(out) == 2, out                                                     # je Weg eine durchgehende Linie, auch über die Lücke
for line, n in zip(out, (-2.8, 2.8)):                                         # 1,5 + 1 + 30 %
    assert all(abs((y - Y) * 60 - n) < .01 for _, y in line) and abs(abs(line[0][0] - line[-1][0]) * E - 20) < .1, line
real = (0, [at(-1, -2.5), at(21, -2.5)])
assert len(zonen.measure([east, west], marks + [real])[0]) == 1                    # eingetragene Grenze hat Vorrang
assert zonen.measure([east], []) == ([], [])                                            # ohne Trennzone keine Schätzung
print('ok     Berechnete Außengrenzen')
