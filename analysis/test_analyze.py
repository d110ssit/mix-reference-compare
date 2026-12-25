"""答えが分かる合成音で、計算を確かめる"""

import unittest

import numpy as np

from analyze import SAMPLE_RATE, analyze


def sine(freq, db, seconds=5, phase=0.0):
    t = np.arange(int(SAMPLE_RATE * seconds)) / SAMPLE_RATE

    return 10 ** (db / 20) * np.sin(2 * np.pi * freq * t + phase)


def stereo(left, right=None):
    return np.column_stack([left, left if right is None else right]).astype(np.float32)


class AnalyzeTest(unittest.TestCase):
    def test_左右同じ正弦波のラウドネス(self):
        result = analyze(stereo(sine(997, -14)))

        self.assertAlmostEqual(result["lufs"], -14, delta=0.05)
        self.assertAlmostEqual(result["true_peak"], -14, delta=0.05)
        self.assertAlmostEqual(result["plr"], 0, delta=0.1)
        self.assertAlmostEqual(result["lra"], 0, delta=0.05)

    def test_サンプルの間にある山を拾う(self):
        # サンプルが山をよけて並ぶため、サンプルの最大値は約-9dBになる
        x = sine(12000, -6, phase=np.pi / 4)
        self.assertAlmostEqual(20 * np.log10(np.abs(x).max()), -9.01, delta=0.01)

        self.assertAlmostEqual(analyze(stereo(x))["true_peak"], -6, delta=0.1)

    def test_音量が10dB違う区間のLRA(self):
        x = np.concatenate([sine(997, -20, 20), sine(997, -30, 20)])

        self.assertAlmostEqual(analyze(stereo(x))["lra"], 10, delta=0.1)

    def test_短い曲はLRAを出さない(self):
        self.assertIsNone(analyze(stereo(sine(997, -14, 1)))["lra"])

    def test_相関と広がり(self):
        x = sine(997, -14)

        same = analyze(stereo(x))
        self.assertAlmostEqual(same["correlation"], 1, places=3)
        self.assertLess(same["width"], -100)
        self.assertAlmostEqual(analyze(stereo(x, -x))["correlation"], -1, places=3)
        one_side = analyze(stereo(x, 0 * x))
        self.assertAlmostEqual(one_side["correlation"], 0, places=3)
        self.assertAlmostEqual(one_side["width"], 0, places=3)

    def test_帯域の差と周波数カーブの山(self):
        result = analyze(stereo(sine(100, -12) + sine(2000, -24)))
        bands = result["bands"]

        self.assertAlmostEqual(bands[1] - bands[4], 12, delta=0.05)
        self.assertLess(bands[6], bands[4] - 40)

        freqs = 20 * 1000 ** (np.arange(480) / 479)
        peak = freqs[int(np.argmax(result["curve"]))]
        self.assertTrue(100 * 2 ** (-1 / 12) < peak < 100 * 2 ** (1 / 12))

    def test_音量が違っても帯域の値は同じ(self):
        loud, quiet = analyze(stereo(sine(997, -6))), analyze(stereo(sine(997, -26)))

        np.testing.assert_allclose(loud["bands"][4], quiet["bands"][4], atol=0.01)

    def test_波形は1000点の最大値になる(self):
        x = np.concatenate([sine(997, -40, 5), sine(997, -6, 5)])
        waveform = analyze(stereo(x))["waveform"]

        self.assertEqual(len(waveform), 1000)
        self.assertAlmostEqual(waveform[100], 10 ** (-40 / 20), places=3)
        self.assertAlmostEqual(waveform[900], 10 ** (-6 / 20), places=2)

    def test_無音は計算しない(self):
        self.assertIsNone(analyze(stereo(np.zeros(SAMPLE_RATE))))


if __name__ == "__main__":
    unittest.main()
