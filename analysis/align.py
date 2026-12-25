"""2曲の同じ場所がどれだけずれているかを、JSONで出力する(Laravelから呼び出す)

自作のC#版と結果をそろえるため、細かい計算のしかたも合わせている。
"""

import json
import math
import sys

import numpy as np
import soundfile as sf

SAMPLE_RATE = 48000
ONSET_HOP = 256
SEGMENT = 32768  # 約0.7秒。FFTを速く計算できる、2の累乗にする
SEGMENT_COUNT = 5


def onsets(samples):
    """音の立ち上がりの強さを出す。音量や音色が違っても、リズムは比べられる"""
    count = len(samples) // ONSET_HOP
    blocks = samples[:count * ONSET_HOP].reshape(count, ONSET_HOP).astype(np.float64)
    level = np.log((blocks * blocks).sum(axis=1) + 1e-8)
    rise = np.maximum(0, np.diff(level, prepend=level[:1]))

    return rise - rise.mean()


def coarse_lag(mix, reference):
    """曲全体のリズムを重ね、いちばん合うずれ(サンプル数)と信頼度を出す"""
    a, b = onsets(mix), onsets(reference)
    size = 1

    while size < len(a) + len(b):
        size *= 2

    match = np.fft.irfft(np.conj(np.fft.rfft(a, size)) * np.fft.rfft(b, size), size)
    best = int(np.argmax(match))
    deviation = math.sqrt(max(1e-30, float((match * match).mean() - match.mean() ** 2)))
    confidence = float(match[best] - match.mean()) / deviation

    return (best - size if best > size // 2 else best) * ONSET_HOP, confidence


def loud_segments(mix, reference, lag):
    starts = [
        start for start in range(0, len(mix) - SEGMENT + 1, SEGMENT)
        if start + lag >= 0 and start + lag + SEGMENT <= len(reference)
    ]

    def energy(start):
        part = mix[start:start + SEGMENT:4].astype(np.float64)

        return float(part @ part)

    return sorted(starts, key=energy, reverse=True)[:SEGMENT_COUNT]


def fine_lag(mix, reference, lag):
    """大きい音の区間で波形の位相を比べ、1サンプルより細かいずれを出す(GCC-PHAT)"""
    size = 2 * SEGMENT
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(SEGMENT) / SEGMENT)
    bins = np.arange(size // 2 + 1)
    # 低すぎる音と高すぎる音は、位相が当てにならない
    used = (bins >= math.floor(60 * size / SAMPLE_RATE)) & (bins <= math.ceil(10000 * size / SAMPLE_RATE))
    search = np.arange(-ONSET_HOP * 3, ONSET_HOP * 3 + 1)
    lags = []

    for start in loud_segments(mix, reference, lag):
        a = np.fft.rfft(mix[start:start + SEGMENT] * window, size)
        b = np.fft.rfft(reference[start + lag:start + lag + SEGMENT] * window, size)
        cross = np.conj(a) * b
        match = np.fft.irfft(np.where(used, cross / (np.abs(cross) + 1e-20), 0), size)

        best = int(search[np.argmax(match[search])])
        before, peak, after = match[best - 1], match[best], match[best + 1]
        curve = before - 2 * peak + after
        lags.append(best + (0.5 * (before - after) / curve if curve != 0 else 0))

    return float(sorted(lags)[len(lags) // 2]) if lags else 0.0


def align(mix, reference):
    """お手本の中の時刻 = MIXの中の時刻 + offset"""
    lag, confidence = coarse_lag(mix, reference)

    return {"offset": (lag + fine_lag(mix, reference, lag)) / SAMPLE_RATE, "confidence": confidence}


def read_mono(path):
    # 左右の和しか使わないので、少しずつ読んでメモリを抑える
    with sf.SoundFile(path) as file:
        if file.samplerate != SAMPLE_RATE or file.channels != 2:
            raise ValueError("48kHzステレオのWAVを渡してください")

        blocks = [block.sum(axis=1) for block in file.blocks(SAMPLE_RATE, dtype="float32", always_2d=True)]

    return np.concatenate(blocks)


def main():
    result = align(read_mono(sys.argv[1]), read_mono(sys.argv[2]))
    # NaNはJSONとして正しくないため、混ざったら失敗させる
    print(json.dumps({"offset": round(result["offset"], 7), "confidence": round(result["confidence"], 3)}, allow_nan=False))


if __name__ == "__main__":
    main()
