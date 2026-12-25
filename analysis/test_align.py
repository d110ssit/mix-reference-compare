"""ずれが分かっている合成音で、計算を確かめる"""

import unittest

import numpy as np
from scipy.signal import lfilter

from align import SAMPLE_RATE, align


def song(seed, seconds=20.0):
    """打つ間隔と強さが不ぞろいな、打楽器のような音"""
    rng = np.random.default_rng(seed)
    x = np.zeros(int(SAMPLE_RATE * seconds))
    position = 0.05

    while position < seconds - 0.3:
        start = int(position * SAMPLE_RATE)
        length = int(0.2 * SAMPLE_RATE)
        x[start:start + length] += (
            rng.uniform(0.2, 0.8) * rng.standard_normal(length) * np.exp(-np.arange(length) / 2500)
        )
        position += rng.choice([0.17, 0.25, 0.33, 0.5])

    return (x + 0.002 * rng.standard_normal(len(x))).astype(np.float32)


def delayed(x, seconds):
    """サンプルより細かいずれも作れるよう、周波数の側でずらす"""
    pad = SAMPLE_RATE
    size = len(x) + 2 * pad
    shifted = np.fft.irfft(
        np.fft.rfft(np.pad(x, pad)) * np.exp(-2j * np.pi * np.fft.rfftfreq(size) * seconds * SAMPLE_RATE), size
    )

    return shifted[pad:pad + len(x)].astype(np.float32)


class AlignTest(unittest.TestCase):
    def test_ずれを求める(self):
        x = song(1)

        for seconds in (0, 0.5, -0.5, 0.0123, 100.3 / SAMPLE_RATE):
            with self.subTest(seconds=seconds):
                result = align(x, delayed(x, seconds))

                self.assertAlmostEqual(result["offset"], seconds, delta=0.0001)
                self.assertGreater(result["confidence"], 7)

    def test_音量と音色が違っても求まる(self):
        x = song(2)
        darker = lfilter([0.3], [1, -0.7], delayed(x, 0.25)).astype(np.float32) * 0.2

        result = align(x, darker)

        # 音色を変えるフィルターで、1ミリ秒より小さいずれは増える
        self.assertAlmostEqual(result["offset"], 0.25, delta=0.001)
        self.assertGreater(result["confidence"], 7)

    def test_長さが違っても求まる(self):
        x = song(3, 40)

        self.assertAlmostEqual(align(x, x[int(12.5 * SAMPLE_RATE):])["offset"], -12.5, delta=0.0001)

    def test_共通点のない音は信頼度が低い(self):
        rng = np.random.default_rng(0)

        for _ in range(5):
            a, b = 0.1 * rng.standard_normal((2, SAMPLE_RATE * 20)).astype(np.float32)

            self.assertLessEqual(align(a, b)["confidence"], 7)

    def test_とても短い曲でも落ちない(self):
        result = align(song(4, 0.5), song(5, 20))

        self.assertTrue(np.isfinite([result["offset"], result["confidence"]]).all())


if __name__ == "__main__":
    unittest.main()
